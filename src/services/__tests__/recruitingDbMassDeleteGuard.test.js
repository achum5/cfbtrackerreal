import { describe, it, expect, vi, beforeEach } from 'vitest'

// Every caller sends "the complete current board" from React state. That list
// can be behind: a teammate added a recruit meanwhile, or the board failed to
// load and is treated as empty. So a recruit is only deleted or written when it
// differs from the list the user started from, never for being absent.

vi.mock('../../config/firebase', () => ({ db: {}, auth: {}, storage: {} }))

const state = { existingDocs: [], deletes: [], sets: [] }

vi.mock('firebase/firestore', () => {
  const fakeRef = (path) => ({ path, id: String(path).split('/').pop() })
  return {
    collection: (_db, ...seg) => fakeRef(seg.join('/')),
    doc: (_db, ...seg) => fakeRef(seg.join('/')),
    getDocs: vi.fn(async () => ({
      docs: state.existingDocs.map((d) => ({ id: d.id, data: () => d.data })),
    })),
    writeBatch: vi.fn(() => ({
      set: (ref, data) => state.sets.push({ path: ref.path, data }),
      delete: (ref) => state.deletes.push(ref.id),
      update: () => {},
      commit: async () => {},
    })),
    getDoc: vi.fn(async () => ({ exists: () => false, data: () => null })),
    getDocFromServer: vi.fn(), getDocsFromServer: vi.fn(), getDocsFromCache: vi.fn(),
    addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), setDoc: vi.fn(),
    query: vi.fn(), where: vi.fn(), onSnapshot: vi.fn(),
    serverTimestamp: vi.fn(), deleteField: vi.fn(), arrayUnion: vi.fn(), arrayRemove: vi.fn(),
    waitForPendingWrites: vi.fn(async () => {}), getCountFromServer: vi.fn(),
    orderBy: vi.fn(), startAfter: vi.fn(), limit: vi.fn(), documentId: vi.fn(),
  }
})

const { saveRecruitingDatabaseSubcollection } = await import('../dynastyService')

const recruit = (pid) => ({ pid, name: `Recruit ${pid}`, position: 'QB', stars: 3 })
const seedExisting = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), data: recruit(i + 1) }))

beforeEach(() => {
  state.existingDocs = []
  state.deletes = []
  state.sets = []
})

const board = (n) => Array.from({ length: n }, (_, i) => recruit(i + 1))
const written = () => state.sets.map((w) => w.path.split('/').pop())

describe('saveRecruitingDatabaseSubcollection', () => {
  it('writes only what changed and deletes only what was removed', async () => {
    const before = board(100)
    const next = [...before.slice(0, 95).map((r) => (r.pid === 3 ? { ...r, stars: 5 } : { ...r })), recruit(101)]
    await saveRecruitingDatabaseSubcollection('dyn-1', next, { before })
    expect(written()).toEqual(['3', '101'])
    expect(state.deletes.sort()).toEqual(['100', '96', '97', '98', '99'])
  })

  it('leaves recruits alone that this page never had', async () => {
    state.existingDocs = seedExisting(100)
    const before = board(3) // the rest failed to load, or were just added by a teammate
    await saveRecruitingDatabaseSubcollection('dyn-1', [before[0], before[1], { ...before[2], stars: 5 }], { before })
    expect(written()).toEqual(['3'])
    expect(state.deletes).toEqual([])
  })

  it('removes most of a board when the user did', async () => {
    const before = board(100)
    await saveRecruitingDatabaseSubcollection('dyn-1', before.slice(0, 2), { before })
    expect(state.deletes).toHaveLength(98)
  })

  it('without the earlier list, fills in what is not stored and deletes nothing', async () => {
    state.existingDocs = seedExisting(100)
    await saveRecruitingDatabaseSubcollection('dyn-1', [recruit(1), recruit(101)])
    expect(written()).toEqual(['101'])
    expect(state.deletes).toEqual([])
  })
})
