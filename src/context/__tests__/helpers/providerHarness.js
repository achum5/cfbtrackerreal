// Runs the real DynastyProvider without a DOM: React's hooks are replaced with
// plain slots, and IndexedDB / Firestore with in-memory stand-ins. Each
// `value()` call is one render; the functions it returns close over the state
// of that render, exactly as a component's handlers do.
import { vi } from 'vitest'

const h = vi.hoisted(() => ({ slots: [], next: 0, user: null, stored: [], seasonWrites: [], serverPlayers: {} }))
const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)))

vi.mock('react', async (importOriginal) => {
  const React = await importOriginal()
  const slot = (init) => { const i = h.next++; if (!(i in h.slots)) h.slots[i] = init(); return i }
  const hooks = {
    useState: (init) => {
      const i = slot(() => (typeof init === 'function' ? init() : init))
      return [h.slots[i], (v) => { h.slots[i] = typeof v === 'function' ? v(h.slots[i]) : v }]
    },
    useRef: (init) => h.slots[slot(() => ({ current: init }))],
    useEffect: () => { slot(() => null) },
  }
  return { ...React, ...hooks, default: { ...React.default, ...hooks } }
})
vi.mock('../../AuthContext', () => ({ useAuth: () => ({ user: h.user, isPremium: true, subscription: null }) }))
vi.mock('../../../components/ui/Toast', () => ({
  useToast: () => ({ toast: { error() {}, success() {}, info() {}, warning() {} } }),
}))
vi.mock('../../../config/firebase', () => ({ db: {}, auth: {} }))
vi.mock('../../../services/storage', () => ({
  indexedDBStorage: {
    getDynasties: async () => copy(h.stored),
    saveDynasties: async (list) => { h.stored = copy(list) },
  },
  storageService: {},
}))
vi.mock('../../../services/dynastyService', async (importOriginal) => {
  const real = await importOriginal()
  const store = async (_id, players, { removePids = [] } = {}) => {
    for (const p of players) h.serverPlayers[p.pid] = copy(p)
    for (const pid of removePids) delete h.serverPlayers[pid]
  }
  return {
    ...Object.fromEntries(Object.entries(real).map(([k, v]) => [k, typeof v === 'function' ? async () => undefined : v])),
    stableStringify: real.stableStringify,
    savePlayersToSubcollection: store,
    saveChangedPlayers: store,
  }
})
vi.mock('../../../services/seasonSubcollection', async (importOriginal) => ({
  ...(await importOriginal()),
  writeSeasonalUpdate: async (_id, byYear) => { h.seasonWrites.push(byYear) },
}))

/**
 * @param {object} dynasty
 * @param {{ cloud?: boolean, uid?: string, shared?: boolean }} options
 *   shared: the dynasty belongs to someone else, so it isn't in `dynasties`
 */
export async function mountDynasty(dynasty, { cloud = false, uid = 'owner', shared = false } = {}) {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  const { DynastyProvider } = await import('../../DynastyContext')
  const start = {
    id: cloud ? 'cloudDynastyId0123456789' : '1700000000000',
    storageType: cloud ? 'cloud' : 'local',
    userId: 'owner', editors: ['owner'], _subcollectionsMigrated: true, games: [], players: [],
    ...copy(dynasty),
  }
  Object.assign(h, {
    slots: [shared ? [] : [start], start], next: 0, user: { uid },
    stored: cloud ? [] : [copy(start)], seasonWrites: [],
    serverPlayers: Object.fromEntries(start.players.map(p => [p.pid, copy(p)])),
  })
  const value = () => { h.next = 0; return DynastyProvider({ children: null }).props.value }
  if (cloud) {
    // Mark the dynasty as fully loaded, so saves diff against it
    value()
    for (const s of h.slots) if (s?.current instanceof Set) s.current.add(start.id)
  }
  return {
    id: start.id,
    value,
    /** The provider's own state, without the active-team overlay */
    stored: () => h.slots[1],
    serverPlayer: (pid) => h.serverPlayers[pid],
    seasonWrites: () => h.seasonWrites,
  }
}
