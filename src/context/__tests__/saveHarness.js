// Runs the real DynastyProvider save handlers without a DOM: a hook runtime
// just big enough to call them, an in-memory device store, and a Firestore that
// records what it is asked to write. Effects don't run.
import React from 'react'

const clone = (x) => JSON.parse(JSON.stringify(x))
export const DELETE = '__deleteField__'
export const device = { dynasties: [] }
// writes: [{ op: 'set' | 'update' | 'delete', path, data }], docs: path → data for reads
export const cloud = { writes: [], docs: {} }
export const session = { user: null, isPremium: false }

export const storageMock = {
  indexedDBStorage: {
    getDynasties: async () => clone(device.dynasties),
    saveDynasties: async (list) => { device.dynasties = clone(list) },
  },
  storageService: { isPremium: () => session.isPremium },
}
export const authMock = { useAuth: () => ({ ...session, subscription: null }) }
export const toastMock = { useToast: () => ({ toast: { error() {}, success() {}, info() {}, warning() {} } }) }

const ref = (...seg) => ({ path: seg.join('/'), id: String(seg.at(-1)) })
const write = (op, r, data) => { cloud.writes.push({ op, path: r.path, data }) }
const read = async (r) => {
  const rows = Object.entries(cloud.docs).filter(([p]) => p.startsWith(`${r.path}/`) && !p.slice(r.path.length + 1).includes('/'))
  const docs = rows.map(([p, data]) => ({ id: p.split('/').pop(), data: () => data, exists: () => true }))
  return { docs, empty: docs.length === 0 }
}
const readDoc = async (r) => ({ exists: () => r.path in cloud.docs, data: () => cloud.docs[r.path], id: r.id })
export const firestoreMock = {
  collection: (_db, ...seg) => ref(...seg),
  doc: (parent, ...seg) => (parent?.path ? ref(parent.path, ...seg) : ref(...seg)),
  addDoc: async (c, data) => { const r = ref(c.path, 'newDynastyCloudId12345'); write('set', r, data); return r },
  setDoc: async (r, data) => write('set', r, data),
  updateDoc: async (r, data) => write('update', r, data),
  deleteDoc: async (r) => write('delete', r),
  writeBatch: () => ({
    set: (r, data) => write('set', r, data),
    update: (r, data) => write('update', r, data),
    delete: (r) => write('delete', r),
    commit: async () => {},
  }),
  getDocs: read, getDocsFromServer: read, getDocsFromCache: read,
  getDoc: readDoc, getDocFromServer: readDoc, getDocFromCache: readDoc,
  query: (r) => r, where() {}, orderBy() {}, limit() {}, startAfter() {}, documentId() {}, onSnapshot() {},
  deleteField: () => DELETE, serverTimestamp: () => 'now', waitForPendingWrites: async () => {},
  arrayUnion: (...v) => v, arrayRemove: (...v) => v, getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
}

/** ids deleted from one of a dynasty's collections */
export const deletedFrom = (name) => cloud.writes
  .filter(w => w.op === 'delete' && w.path.split('/').at(-2) === name).map(w => w.path.split('/').at(-1))

/** Open a dynasty. `owned: false` opens it the way a league member sees it. */
export function open(DynastyProvider, dynasty, { owned = true } = {}) {
  device.dynasties = dynasty && dynasty.storageType !== 'cloud' ? [clone(dynasty)] : []
  cloud.writes = []
  // The provider's first two states are `dynasties` and `currentDynasty`.
  const seeds = [dynasty && owned ? [dynasty] : [], dynasty]
  const cells = []
  let i = 0
  const cell = (make) => { cells[i] ||= make(); return cells[i++] }
  const hooks = {
    useState(init) {
      const c = cell(() => ({ value: seeds.length ? seeds.shift() : (typeof init === 'function' ? init() : init) }))
      return [c.value, (next) => { c.value = typeof next === 'function' ? next(c.value) : next }]
    },
    useRef: (initial) => cell(() => ({ current: initial })),
    useEffect() { i++ },
    useMemo(fn) { i++; return fn() },
    useCallback(fn) { i++; return fn },
    useContext: (context) => context._currentValue,
  }
  const dispatcher = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher
  const value = () => {
    i = 0
    const previous = dispatcher.current
    dispatcher.current = hooks
    try { return DynastyProvider({ children: null }).props.value } finally { dispatcher.current = previous }
  }
  value()
  const fullyLoaded = (yes) => {
    for (const c of cells) if (c?.current instanceof Set) yes ? c.current.add(dynasty.id) : c.current.delete(dynasty.id)
  }
  if (dynasty) fullyLoaded(true)
  return { value, fullyLoaded, current: () => value().currentDynasty }
}
