// Runs the real DynastyProvider and storage code against an in-memory
// Firestore, an in-memory IndexedDB and a minimal React hook runtime, so a test
// can do what a person does (open, save, reload) and look at what was stored.
// Import this file before anything that touches storage: it installs the mocks.
import React from 'react'
import { vi } from 'vitest'
import { firestoreDocSize } from '../../utils/firestoreSize'
import { TEAMS } from '../../data/teamRegistry'

vi.mock('firebase/firestore', () => fsMock)
vi.mock('localforage', () => lfMock)
vi.mock('../../config/firebase', () => ({ db: {}, auth: {}, googleProvider: {} }))
vi.mock('../AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../../components/ui/Toast', () => ({ useToast: () => ({ toast: makeToast() }) }))

const {
  fsMock, lfMock, cloud, device, auth, toasts, makeToast, clone, settle, plain,
} = await vi.hoisted(async () => {
  const tick = (ms = 0) => new Promise(r => setTimeout(r, ms))
  const plain = (v) => v && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v))
  const clone = (v) => {
    if (Array.isArray(v)) return v.map(clone)
    if (plain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]))
    return v
  }

  const auth = { user: null, isPremium: false, subscription: null }
  const toasts = []
  // A new object each time, like the real provider hands out on every message.
  const makeToast = () => Object.fromEntries(
    ['error', 'info', 'success', 'warning'].map(kind => [kind, (text) => { toasts.push([kind, text]) }])
  )

  // ── Firestore ──
  class FieldValue { constructor(kind, args) { this.kind = kind; this.args = args } }
  class Timestamp {
    constructor(ms) { this.ms = ms }
    toMillis() { return this.ms }
    toDate() { return new Date(this.ms) }
    static fromMillis(ms) { return new Timestamp(ms) }
  }
  // offline: commits wait in `queued` for goOnline(). readDelay: ms per read.
  const cloud = {
    docs: new Map(), listeners: new Set(), commits: [], queued: [],
    premium: new Set(), uid: null, offline: false, readDelay: 0, failReads: false,
  }
  const fail = (code, text) => { throw Object.assign(new Error(text), { code }) }
  const isDelete = (v) => v instanceof FieldValue && v.kind === 'delete'

  const checkValue = (v, path, inArray = false) => {
    if (v === undefined) fail('invalid-argument', `Unsupported field value: undefined (${path})`)
    if (Array.isArray(v)) {
      if (inArray) fail('invalid-argument', `Nested arrays are not supported (${path})`)
      v.forEach((x, i) => checkValue(x, `${path}[${i}]`, true))
    } else if (plain(v)) {
      for (const [k, x] of Object.entries(v)) checkValue(x, `${path}.${k}`)
    }
  }
  const resolved = (v, old) => {
    if (!(v instanceof FieldValue)) return clone(v)
    if (v.kind === 'now') return new Timestamp(Date.now())
    const list = Array.isArray(old) ? old : []
    if (v.kind === 'union') return [...list, ...v.args.filter(x => !list.includes(x))]
    return list.filter(x => !v.args.includes(x))
  }
  const merged = (target, data) => {
    for (const [k, v] of Object.entries(data)) {
      if (isDelete(v)) delete target[k]
      else if (plain(v) && Object.keys(v).length > 0) target[k] = merged(plain(target[k]) ? target[k] : {}, v)
      else target[k] = resolved(v, target[k])
    }
    return target
  }
  const updated = (target, data) => {
    for (const [key, v] of Object.entries(data)) {
      const parts = key.split('.')
      const leaf = parts.pop()
      let at = target
      for (const p of parts) { if (!plain(at[p])) at[p] = {}; at = at[p] }
      if (isDelete(v)) delete at[leaf]
      else at[leaf] = resolved(v, at[leaf])
    }
    return target
  }
  // The part of the rules that matters here: an owner needs premium to write.
  const authorize = (op, path) => {
    const [top, id, sub] = path.split('/')
    if (top !== 'dynasties' || (!sub && op === 'create')) return
    const owner = cloud.docs.get(`dynasties/${id}`)
    if (!owner && !sub) return
    const isOwner = owner?.userId === cloud.uid
    if (isOwner && (cloud.premium.has(cloud.uid) || op === 'delete')) return
    if (owner && !isOwner && (owner.editors || []).includes(cloud.uid)) return
    fail('permission-denied', 'Missing or insufficient permissions.')
  }
  const apply = (ops) => {
    const next = new Map()
    for (const { op, path, data, merge } of ops) {
      const now = next.has(path) ? next.get(path) : clone(cloud.docs.get(path))
      if (op === 'delete') { authorize('delete', path); next.set(path, null); continue }
      if (op === 'update' && !now) fail('not-found', `No document to update: ${path}`)
      checkValue(data, path)
      authorize(now ? 'update' : 'create', path)
      next.set(path, op === 'update' ? updated(now, data) : merged(merge && now ? now : {}, data))
      if (firestoreDocSize(next.get(path)) > 1048576) fail('invalid-argument', `Document '${path}' exceeds the maximum allowed size of 1,048,576 bytes.`)
    }
    for (const [path, doc] of next) doc === null ? cloud.docs.delete(path) : cloud.docs.set(path, doc)
    cloud.commits.push(ops)
    if ([...next.keys()].some(p => /^dynasties\/[^/]+$/.test(p))) for (const fire of [...cloud.listeners]) fire()
  }
  const commit = async (ops) => {
    if (cloud.offline) return new Promise((resolve, reject) => cloud.queued.push({ ops, resolve, reject }))
    await tick()
    apply(ops)
  }
  cloud.goOnline = () => {
    cloud.offline = false
    for (const { ops, resolve, reject } of cloud.queued.splice(0)) {
      try { apply(ops); resolve() } catch (e) { reject(e) }
    }
  }
  const ref = (path) => ({ path, id: path.split('/').pop(), isDoc: true })
  const docSnap = (path) => {
    const data = clone(cloud.docs.get(path))
    return { id: path.split('/').pop(), ref: ref(path), exists: () => !!data, data: () => data }
  }
  const querySnap = ({ path, constraints = [] }) => {
    const depth = path.split('/').length + 1
    let paths = [...cloud.docs.keys()].filter(p => p.startsWith(`${path}/`) && p.split('/').length === depth).sort()
    for (const c of constraints) {
      if (c.after) paths = paths.filter(p => p.split('/').pop() > c.after.id)
      if (c.field) {
        paths = paths.filter(p => {
          const v = cloud.docs.get(p)[c.field]
          return c.op === 'array-contains' ? (v || []).includes(c.value) : c.op === 'in' ? c.value.includes(v) : v === c.value
        })
      }
    }
    const max = constraints.find(c => c.max)?.max
    const docs = (max ? paths.slice(0, max) : paths).map(docSnap)
    return { docs, empty: !docs.length, size: docs.length, metadata: { fromCache: false } }
  }
  const read = (get) => async (q) => {
    const snap = get(q)
    await tick(cloud.readDelay)
    if (cloud.failReads) fail('unavailable', 'The service is currently unavailable.')
    return snap
  }
  const fsMock = {
    Timestamp,
    collection: (_db, ...parts) => ({ path: parts.join('/') }),
    doc: (_db, ...parts) => ref(parts.join('/')),
    query: (c, ...more) => ({ path: c.path, constraints: [...(c.constraints || []), ...more] }),
    where: (field, op, value) => ({ field, op, value }),
    orderBy: () => ({}),
    limit: (max) => ({ max }),
    startAfter: (after) => ({ after }),
    documentId: () => '__name__',
    getDoc: read(r => docSnap(r.path)),
    getDocFromServer: read(r => docSnap(r.path)),
    getDocs: read(querySnap),
    getDocsFromServer: read(querySnap),
    getDocsFromCache: async () => { await tick(); return querySnap({ path: 'nothing-cached' }) },
    getCountFromServer: async (q) => ({ data: () => ({ count: querySnap(q).size }) }),
    addDoc: async (c, data) => {
      const path = `${c.path}/FsAutoId${String(cloud.docs.size + cloud.commits.length).padStart(12, '0')}`
      await commit([{ op: 'set', path, data }])
      return ref(path)
    },
    updateDoc: (r, data) => commit([{ op: 'update', path: r.path, data }]),
    setDoc: (r, data, o) => commit([{ op: 'set', path: r.path, data, merge: o?.merge }]),
    deleteDoc: (r) => commit([{ op: 'delete', path: r.path }]),
    writeBatch: () => {
      const ops = []
      return {
        set(r, data, o) { ops.push({ op: 'set', path: r.path, data, merge: o?.merge }) },
        update(r, data) { ops.push({ op: 'update', path: r.path, data }) },
        delete(r) { ops.push({ op: 'delete', path: r.path }) },
        commit: () => commit(ops),
      }
    },
    onSnapshot: (q, onNext) => {
      let last
      const fire = () => {
        const snap = q.isDoc ? docSnap(q.path) : querySnap(q)
        const now = JSON.stringify(q.isDoc ? snap.data() : snap.docs.map(d => [d.id, d.data()]))
        if (now === last) return
        last = now
        setTimeout(() => { if (cloud.listeners.has(fire)) onNext(snap) })
      }
      cloud.listeners.add(fire)
      fire()
      return () => cloud.listeners.delete(fire)
    },
    serverTimestamp: () => new FieldValue('now'),
    deleteField: () => new FieldValue('delete'),
    arrayUnion: (...args) => new FieldValue('union', args),
    arrayRemove: (...args) => new FieldValue('remove', args),
    waitForPendingWrites: async () => { if (cloud.offline) await new Promise(() => {}) },
  }

  // ── IndexedDB (through localforage) ──
  const device = { stored: {}, readDelay: 0, writeDelay: 0, failReads: false }
  const lfMock = { default: { createInstance: () => ({
    getItem: async (key) => {
      const v = structuredClone(device.stored[key] ?? null)
      await tick(device.readDelay)
      if (device.failReads) throw new Error('read failed')
      return v
    },
    setItem: async (key, value) => {
      const v = structuredClone(value)
      await tick(device.writeDelay)
      device.stored[key] = v
      return value
    },
    removeItem: async (key) => { delete device.stored[key] },
  }) } }

  // ── Browser globals ──
  const kept = new Map()
  globalThis.localStorage = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => { kept.set(k, String(v)) },
    removeItem: (k) => { kept.delete(k) },
    clear: () => kept.clear(),
  }
  globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} }
  const withEvents = (extra) => {
    const events = new globalThis.EventTarget()
    const bound = ['addEventListener', 'removeEventListener', 'dispatchEvent'].map(k => [k, events[k].bind(events)])
    return { ...Object.fromEntries(bound), ...extra }
  }
  globalThis.window = withEvents({ location: { pathname: '/' } })
  globalThis.document = withEvents({ hidden: false, querySelector: () => null })

  return { fsMock, lfMock, cloud, device, auth, toasts, makeToast, clone, settle: tick, plain }
})
export { cloud, device, auth, toasts, clone, settle }

export const { DynastyProvider } = await import('../DynastyContext')

export const DEVICE_KEY = 'cfb-dynasties'
export const CLOUD_ID = 'AbCdEfGhIjKlMnOpQrSt'
export const USER = { uid: 'owner-uid' }

const open = new Set()

/** Close every app, let its last saves finish, and start with empty stores. */
export async function resetStores() {
  for (const app of open) app.close()
  await settle(30)
  Object.assign(cloud, {
    docs: new Map(), listeners: new Set(), commits: [], queued: [],
    premium: new Set(), uid: USER.uid, offline: false, readDelay: 0, failReads: false,
  })
  Object.assign(device, { stored: {}, readDelay: 0, writeDelay: 0, failReads: false })
  Object.assign(auth, { user: null, isPremium: false, subscription: null })
  toasts.length = 0
  localStorage.clear()
  Object.assign(document, { hidden: false, querySelector: () => null })
  window.location.pathname = '/'
}

export function signIn({ premium = false, user = USER, subscription = null } = {}) {
  cloud.uid = user.uid
  premium ? cloud.premium.add(user.uid) : cloud.premium.delete(user.uid)
  Object.assign(auth, { user, isPremium: premium, subscription: subscription || { tier: premium ? 'premium' : 'free' } })
}

/** A small dynasty with every one-time clean-up already done. */
export const makeDynasty = (over = {}) => ({
  name: 'Test', currentTid: 2, currentYear: 2027, startYear: 2025, currentWeek: 3, currentPhase: 'regular_season',
  gameEdition: 'cfb26',
  teams: clone({ 1: { ...TEAMS[1], byYear: {} }, 2: { ...TEAMS[2], userId: 'currentUser', byYear: {} } }),
  userId: USER.uid, editors: [USER.uid],
  _gamesMigrated: true, _statsMigrated: true, _movementsMigrated: true, _tidMigrated: true, _tidFullyMigrated: true,
  _coachTeamByYearMigrated: true, _userTeamSystemMigrated: true, _coachAwardGhostsCleanedAt: 1,
  _recruitingWeekExpandV1: true, _offseasonWeekCollapseV1: true, schemaVersion: 1,
  lastModified: 1,
  ...over,
})

/** @param {Object} [sub] - { players: { 7: {...} }, games: {...}, ... } */
export function putInCloud(id, dynasty, sub = {}) {
  cloud.docs.set(`dynasties/${id}`, clone({ storageType: 'cloud', _subcollectionsMigrated: true, updatedAt: 1, ...dynasty }))
  for (const [name, docs] of Object.entries(sub)) {
    for (const [key, doc] of Object.entries(docs)) cloud.docs.set(`dynasties/${id}/${name}/${key}`, clone(doc))
  }
}
export const putOnDevice = (...dynasties) => {
  device.stored[DEVICE_KEY] = clone(dynasties.map(d => ({ storageType: 'local', players: [], games: [], ...d })))
}
export const onDevice = () => device.stored[DEVICE_KEY] || []
export const inCloud = (path) => cloud.docs.get(`dynasties/${path}`)

/** Store these the way another tab would, and tell this one about it. */
export function saveInAnotherTab(...dynasties) {
  putOnDevice(...dynasties)
  localStorage.setItem('cfb-dynasties-changed', `other tab ${Math.random()}`)
  window.dispatchEvent(Object.assign(new globalThis.Event('storage'), { key: 'cfb-dynasties-changed' }))
}

/** A teammate, or this user on another device, saves: putInCloud on top of what is there. */
export function saveFromElsewhere(id, main = {}, sub = {}) {
  putInCloud(id, { ...inCloud(id), lastModified: Date.now() + 0.5, ...main }, sub)
  for (const fire of [...cloud.listeners]) fire()
}

/** Mount a component with working hooks. `app.v` is its context value. */
export function mount(Component = DynastyProvider, props = {}) {
  const cells = []
  let at = 0, queued = false, closed = false, out, renders = 0, effects = []
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]))
  const cell = (make) => cells[at++] || (cells[at - 1] = make())
  const memo = (make, deps) => {
    const c = cell(() => ({}))
    if (!same(c.deps, deps)) Object.assign(c, { v: make(), deps })
    return c.v
  }
  const useEffect = (run, deps) => {
    const c = cell(() => ({}))
    if (c.ran && deps && same(c.deps, deps)) return
    Object.assign(c, { ran: true, deps })
    effects.push(() => { c.cleanup?.(); c.cleanup = run() })
  }
  const hooks = {
    useState(init) {
      const c = cell(() => {
        const made = { v: typeof init === 'function' ? init() : init }
        made.set = (next) => {
          const v = typeof next === 'function' ? next(made.v) : next
          if (!Object.is(v, made.v)) { made.v = v; rerender() }
        }
        return made
      })
      return [c.v, c.set]
    },
    useRef: (v) => cell(() => ({ current: v })),
    useMemo: memo,
    useCallback: (f, deps) => memo(() => f, deps),
    useContext: (c) => c._currentValue,
    useEffect, useLayoutEffect: useEffect, useInsertionEffect: useEffect,
    useDebugValue() {},
  }
  const internals = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED
  const render = () => {
    if (closed) return
    if (++renders > 3000) throw new Error('render loop')
    at = 0
    effects = []
    const before = internals.ReactCurrentDispatcher.current
    internals.ReactCurrentDispatcher.current = hooks
    try { out = Component({ children: null, ...props }) } finally { internals.ReactCurrentDispatcher.current = before }
    for (const run of effects.splice(0)) run()
  }
  const rerender = () => {
    if (queued || closed) return
    queued = true
    queueMicrotask(() => { queued = false; render() })
  }
  const app = {
    get v() { return out?.props?.value ?? out },
    rerender,
    close() {
      closed = true
      open.delete(app)
      for (const c of cells) if (typeof c?.cleanup === 'function') c.cleanup()
    },
  }
  open.add(app)
  render()
  return app
}

/** Start the app, and open a dynasty when given its id. */
export async function openApp(dynastyId) {
  const app = mount()
  await settle(60)
  if (dynastyId) {
    await app.v.selectDynasty(dynastyId)
    await settle(60)
  }
  return app
}
