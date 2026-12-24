const clone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)))

/** The device's list of dynasties, kept in `store.dynasties`. `store.unreadable` makes reads fail. */
export const deviceStoreMock = (store) => {
  const read = () => {
    if (store.unreadable) throw new Error('The device storage could not be read')
    return clone(store.dynasties)
  }
  const api = {
    getDynasties: async () => { try { return read() } catch { return [] } },
    readDynasties: async () => read(),
    saveDynasties: async (list) => { store.dynasties = clone(list) },
    changeDynasties: async (change) => {
      const next = change(read())
      store.dynasties = clone(next)
      return next
    },
    createDynasty: async (dynasty) => {
      await api.changeDynasties((list) => [...list, dynasty])
      return dynasty
    },
  }
  return api
}
