// Runs the real DynastyProvider save handlers without a DOM: a minimal hook
// runtime, an in-memory device store, and a seeded dynasty. Effects don't run.
import React from 'react'

const internals = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED
const clone = (x) => JSON.parse(JSON.stringify(x))
export const store = { dynasties: [] }

export const storageMock = {
  indexedDBStorage: {
    getDynasties: async () => clone(store.dynasties),
    saveDynasties: async (list) => { store.dynasties = clone(list) },
  },
  storageService: {},
}

// Cloud tests must mock both of these: nothing may ever reach the live project.
export const firebaseConfigMock = { db: {}, auth: {}, googleProvider: {}, storage: {} }
export const firestoreMock = (real) => Object.fromEntries(Object.entries(real).map(([name, value]) => {
  if (typeof value !== 'function') return [name, value]
  if (name === 'writeBatch') return [name, () => ({ set() {}, update() {}, delete() {}, commit: async () => {} })]
  return [name, () => Object.assign(Promise.resolve({ exists: () => false, data: () => ({}), docs: [] }), { id: 'mock' })]
}))

export const toastMock = { useToast: () => ({ toast: { error() {}, success() {}, info() {}, warning() {} } }) }

export function stubBrowser() {
  globalThis.window ||= { location: { pathname: '/dynasty/1/' }, addEventListener() {}, removeEventListener() {} }
  globalThis.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} }
}

export function mountProvider(DynastyProvider, dynasty) {
  store.dynasties = [clone(dynasty)]
  // The provider's first two states are `dynasties` and `currentDynasty`.
  const seeds = [[dynasty], dynasty]
  const cells = []
  let index = 0
  const dispatcher = {
    useState(init) {
      const i = index++
      cells[i] ||= { value: seeds.length ? seeds.shift() : (typeof init === 'function' ? init() : init) }
      const cell = cells[i]
      return [cell.value, (next) => { cell.value = typeof next === 'function' ? next(cell.value) : next }]
    },
    useRef(initial) { const i = index++; cells[i] ||= { current: initial }; return cells[i] },
    useEffect() { index++ },
    useMemo(fn) { index++; return fn() },
    useCallback(fn) { index++; return fn },
    useContext(context) { return context._currentValue },
  }
  const render = () => {
    index = 0
    const previous = internals.ReactCurrentDispatcher.current
    internals.ReactCurrentDispatcher.current = dispatcher
    try { return DynastyProvider({ children: null }).props.value } finally { internals.ReactCurrentDispatcher.current = previous }
  }
  render()
  // Cloud saves only trust a dynasty that was fully loaded this session.
  for (const cell of cells) if (cell?.current instanceof Set) cell.current.add(dynasty.id)
  return { render, current: () => render().currentDynasty }
}
