import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('firebase/firestore', async () => (await import('./saveHarness')).firestoreMock)
vi.mock('../../config/firebase', () => ({ db: {}, auth: {}, storage: {} }))
vi.mock('../../services/storage', async () => (await import('./saveHarness')).storageMock)
vi.mock('../AuthContext', async () => (await import('./saveHarness')).authMock)
vi.mock('../../components/ui/Toast', async () => (await import('./saveHarness')).toastMock)
import { DynastyProvider } from '../DynastyContext'
import { cloud, deletedFrom, DELETE, device, open, session } from './saveHarness'
import { migrateSocialFeedToSubcollection } from '../../services/dynastyService'

const ME = 'ownerUid0000000000000001'
const ID = 'cloudDynastyId0000001'
const base = (over = {}) => ({
  id: ID, storageType: 'cloud', userId: ME, editors: [ME], _subcollectionsMigrated: true, gameEdition: 'cfb27', platform: 'pc',
  startYear: 2026, currentYear: 2027, currentTid: 57, teams: { 57: { tid: 57, abbr: 'MICH', name: 'Michigan Wolverines', byYear: {} } },
  players: [{ pid: 1, name: 'Kept' }], games: [{ id: 'g1', year: 2027, week: 1 }], ...over,
})
const post = (id) => ({ id, text: id })
const backup = () => base({
  players: [{ pid: 1, name: 'Old name' }, { pid: 2, name: 'Lost' }],
  socialFeedByYear: { 2027: { 1: [post('old')], 2: [post('missing')], Bowl: [post('bowl')] } },
  weekRecapsByYear: { 2027: { 1: { text: 'old recap' }, 2: { text: 'missing recap' } } },
  recruitingDatabasePlayers: [{ pid: 'r1', name: 'Recruit' }],
  socialCharacters: { a: { id: 'a' } },
})
const file = (d) => ({ text: async () => JSON.stringify(d) })
const setPaths = (name) => cloud.writes.filter(w => w.op === 'set' && w.path.includes(`/${name}/`)).map(w => w.path.split('/').pop()).sort()
const mainDocKeys = () => cloud.writes.filter(w => w.path === `dynasties/${ID}`).flatMap(w => Object.keys(w.data))

beforeEach(() => {
  session.user = { uid: ME }
  session.isPremium = true
  cloud.docs = {
    [`dynasties/${ID}/players/1`]: { pid: 1, name: 'Kept' },
    [`dynasties/${ID}/games/g1`]: { id: 'g1', year: 2027, week: 1 },
    [`dynasties/${ID}/socialFeed/2027-1`]: { year: 2027, week: 1, posts: [post('live')] },
    [`dynasties/${ID}/weekRecaps/2027-1`]: { year: 2027, week: 1, text: 'live recap' },
  }
})

describe('restoring a backup into a cloud dynasty', () => {
  it('fills in missing recaps and posts in their own collections, not the main record', async () => {
    const app = open(DynastyProvider, base())
    const result = await app.value().restoreDynastyFromBackup(ID, file(backup()))
    expect(result).toMatchObject({ success: true, playersAdded: 1 })
    expect(setPaths('socialFeed')).toEqual(['2027-2', '2027-Bowl'])
    expect(setPaths('weekRecaps')).toEqual(['2027-2'])
    expect(mainDocKeys()).not.toContain('socialFeedByYear')
    expect(mainDocKeys()).not.toContain('weekRecapsByYear')
  })

  it('has nothing to do when nothing is missing', async () => {
    const same = base({ socialFeedByYear: { 2027: { 1: [post('old')] } } })
    const result = await open(DynastyProvider, base()).value().restoreDynastyFromBackup(ID, file(same))
    expect(result.message).toContain('nothing to restore')
    expect(cloud.writes).toEqual([])
  })

  it('Replace with Backup keeps big fields off the main record and removes later games', async () => {
    const d = base({ games: Array.from({ length: 10 }, (_, i) => ({ id: `g${i + 1}`, year: 2027, week: i + 1 })) })
    for (const g of d.games) cloud.docs[`dynasties/${ID}/games/${g.id}`] = g
    const result = await open(DynastyProvider, d).value().restoreDynastyFromBackupReplace(ID, file(backup()))
    expect(result.success).toBe(true)
    expect(deletedFrom('games')).toHaveLength(9)
    expect(setPaths('socialFeed')).toEqual(['2027-1', '2027-2', '2027-Bowl'])
    expect(setPaths('recruitingDatabase')).toEqual(['r1'])
    for (const field of ['socialFeedByYear', 'weekRecapsByYear', 'socialCharacters', 'recruitingDatabasePlayers']) {
      expect(mainDocKeys()).not.toContain(field)
    }
  })

  it('an on-device dynasty keeps them inside the dynasty', async () => {
    const app = open(DynastyProvider, base({ id: '1', storageType: 'local', weekRecapsByYear: { 2027: { 1: { text: 'live recap' } } } }))
    await app.value().restoreDynastyFromBackup('1', file(backup()))
    expect(device.dynasties[0].weekRecapsByYear[2027]).toEqual({ 1: { text: 'live recap' }, 2: { text: 'missing recap' } })
    expect(Object.keys(device.dynasties[0].socialFeedByYear[2027])).toEqual(['1', '2', 'Bowl'])
  })
})

it('a feed left on the main record moves to its collection, keeping newer weeks', async () => {
  cloud.writes = []
  await migrateSocialFeedToSubcollection(ID, backup().socialFeedByYear)
  expect(setPaths('socialFeed')).toEqual(['2027-2', '2027-Bowl'])
  expect(cloud.writes.at(-1)).toMatchObject({ op: 'update', path: `dynasties/${ID}`, data: { socialFeedByYear: DELETE } })
})
