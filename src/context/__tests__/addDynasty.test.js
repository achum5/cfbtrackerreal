import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('firebase/firestore', async () => (await import('./saveHarness')).firestoreMock)
vi.mock('../../config/firebase', () => ({ db: {}, auth: {}, storage: {} }))
vi.mock('../../services/storage', async () => (await import('./saveHarness')).storageMock)
vi.mock('../AuthContext', async () => (await import('./saveHarness')).authMock)
vi.mock('../../components/ui/Toast', async () => (await import('./saveHarness')).toastMock)
import { DynastyProvider } from '../DynastyContext'
import { cloud, device, open, session } from './saveHarness'

const ME = 'importerUid00000000000001'
const local = (id, over = {}) => ({
  id, storageType: 'local', teamName: 'Michigan Wolverines', startYear: 2026, currentYear: 2026, currentWeek: 1, currentPhase: 'regular_season', currentTid: 57,
  teams: { 57: { tid: 57, abbr: 'MICH', name: 'Michigan Wolverines', byYear: {} } }, players: [], games: [], ...over,
})
const league = () => local('old', {
  storageType: 'cloud', userId: 'OLD', editors: ['OLD', 'FRIEND'], coCommishes: ['FRIEND'], shareCode: 'abc', isPublic: true,
  memberTeams: { OLD: [57], FRIEND: [79] }, memberLabels: { OLD: 'Coach Old' }, currentYear: 2027,
  players: [{ pid: 1, name: 'Kept', teamsByYear: { 2027: 57 } }], games: [{ id: 'g1', year: 2026, week: 3 }],
})
const names = () => device.dynasties.map(d => d.id)

beforeEach(() => { session.user = { uid: ME }; session.isPremium = false; cloud.docs = {}; device.unreadable = false })

describe('adding a dynasty to this device', () => {
  const create = (app) => app.value().createDynasty({ teamName: 'Michigan Wolverines', startYear: 2026, gameEdition: 'cfb26' })

  it('keeps what another tab saved since this one loaded', async () => {
    const app = open(DynastyProvider, local('1'))
    device.dynasties = [local('1', { currentWeek: 9 }), local('2')]
    const created = await create(app)
    expect(names()).toEqual(['1', '2', created.id])
    expect(device.dynasties[0].currentWeek).toBe(9)
  })

  it('saves nothing when the stored dynasties could not be read', async () => {
    const app = open(DynastyProvider, local('1'))
    device.unreadable = true
    await expect(create(app)).rejects.toThrow('could not be read')
    await expect(app.value().importDynastyData(league())).rejects.toThrow('could not be read')
    expect(names()).toEqual(['1'])
  })
})

describe('copying or importing a dynasty', () => {
  it('keeps its whole history and belongs to the importer alone (device)', async () => {
    const app = open(DynastyProvider, local('1'))
    await app.value().importDynastyData(league())
    expect(device.dynasties).toHaveLength(2)
    const copy = device.dynasties[1]
    expect(copy).toMatchObject({ userId: ME, editors: [ME], isPublic: false, storageType: 'local', currentYear: 2027 })
    expect(copy).not.toHaveProperty('coCommishes')
    expect(copy).not.toHaveProperty('shareCode')
    expect(copy.games).toHaveLength(1)
    expect(copy.players[0].name).toBe('Kept')
    expect(copy.memberLabels[ME]).toBe('Coach Old')
  })

  it('gives nobody else access to a cloud import', async () => {
    session.isPremium = true
    await open(DynastyProvider, local('1')).value().importDynastyData(league())
    const main = cloud.writes.find(w => w.path === 'dynasties/newDynastyCloudId12345').data
    expect(main).toMatchObject({ userId: ME, editors: [ME], storageType: 'cloud' })
    expect(main).not.toHaveProperty('coCommishes')
    expect(cloud.writes.some(w => w.path.endsWith('/games/g1'))).toBe(true)
  })
})
