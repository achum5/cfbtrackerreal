// Runs DynastyProvider as a plain function, so tests can call its save functions
// the way a page does: with everything they closed over at the last render.
// Effects never run. Storage and Firestore are plain objects.
//
// In the test file (vi.mock is hoisted, so it can't live here):
//   vi.mock('react', async (o) => (await import('./gameSavesHarness')).reactMock(o))
//   ... see gameSaves.test.js
const runtime = { on: false, slots: [], i: 0 }
const slot = (make) => (runtime.slots[runtime.i++] ??= make())

export const reactMock = async (original) => {
  const R = await original()
  return {
    ...R,
    useState: (init) => {
      if (!runtime.on) return R.useState(init)
      const s = slot(() => ({ value: typeof init === 'function' ? init() : init }))
      return [s.value, (next) => { s.value = typeof next === 'function' ? next(s.value) : next }]
    },
    useRef: (init) => (runtime.on ? slot(() => ({ current: init })) : R.useRef(init)),
    useEffect: (fn, deps) => (runtime.on ? undefined : R.useEffect(fn, deps)),
  }
}

export const authMock = () => ({ useAuth: () => ({ user: { uid: 'u1' }, isPremium: true, subscription: null }) })
export const toastMock = () => ({ useToast: () => ({ toast: { info() {}, success() {}, warning() {}, error() {} } }) })

// Nothing may ever reach the live project.
export const firebaseConfigMock = () => ({ db: {}, auth: {}, googleProvider: {}, storage: {} })
export const firestoreMock = async (original) => Object.fromEntries(Object.entries(await original()).map(([name, value]) => (
  [name, typeof value === 'function' ? () => { throw new Error(`Firestore ${name} reached from a test`) } : value]
)))

const copy = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)))

// What the "device" and the "cloud" hold.
export const device = { dynasties: [] }
export const cloud = { games: new Map(), seasonal: [] }

export const storageMock = () => ({
  indexedDBStorage: {
    getDynasties: async () => copy(device.dynasties),
    saveDynasties: async (list) => { device.dynasties = copy(list) },
  },
  storageService: { initialize() {} },
})

export const dynastyServiceMock = async (original) => {
  const put = (games) => games.forEach((g) => cloud.games.set(String(g.id), copy(g)))
  const drop = (ids) => ids.forEach((id) => cloud.games.delete(String(id)))
  return {
    ...(await original()),
    updateDynasty: async () => {},
    saveGameToSubcollection: async (_, game) => put([game]),
    saveChangedPlayersAndGame: async (_, players, game) => put([game]),
    savePlayersToSubcollection: async () => {},
    saveGamesToSubcollection: async (_, games, { removeIds = [] } = {}) => { put(games); drop(removeIds) },
    saveWeeklyGamesChanges: async (_, games, ids = []) => { drop(ids); put(games) },
    deleteGameFromSubcollection: async (_, id) => drop([id]),
    getGamesSubcollection: async () => copy([...cloud.games.values()]),
    getSeasonGamesFromServer: async (_, year) => copy([...cloud.games.values()].filter((g) => Number(g.year) === Number(year))),
  }
}

export const seasonalMock = async (original) => ({
  ...(await original()),
  writeSeasonalUpdate: async (_, byYear) => { cloud.seasonal.push(copy(byYear)) },
})

/** The app with one dynasty open: `call(name, ...args)` saves, `dynasty` is what the open page has. */
export function openDynasty(Provider, dynasty) {
  runtime.slots = []
  device.dynasties = [copy(dynasty)]
  cloud.games = new Map((dynasty.games || []).map((g) => [String(g.id), copy(g)]))
  cloud.seasonal = []
  const render = () => {
    runtime.on = true
    runtime.i = 0
    try { return Provider({ children: null }).props.value } finally { runtime.on = false }
  }
  render()
  runtime.slots[0].value = [dynasty] // dynasties
  runtime.slots[1].value = dynasty // currentDynasty
  return {
    get dynasty() { return runtime.slots[1].value },
    call: (name, ...args) => render()[name](dynasty.id, ...args),
  }
}

const base = { currentYear: 2030, currentWeek: 5, currentPhase: 'regular_season', startYear: 2028, currentTid: 1, players: [], games: [], userId: 'u1', editors: ['u1'], coachTeamByYear: { 2030: { tid: 1 } } }
export const deviceDynasty = (over) => ({ ...base, id: '1700000000001', storageType: 'local', ...over })
export const cloudDynasty = (over) => ({ ...base, id: 'AbCdEfGhIjKlMnOpQrSt12', storageType: 'cloud', _subcollectionsMigrated: true, ...over })
