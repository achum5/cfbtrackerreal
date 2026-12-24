import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('firebase/firestore', async () => (await import('./saveHarness')).firestoreMock)
vi.mock('../../config/firebase', () => ({ db: {}, auth: {}, storage: {} }))
vi.mock('../../services/storage', async () => (await import('./saveHarness')).storageMock)
vi.mock('../AuthContext', async () => (await import('./saveHarness')).authMock)
vi.mock('../../components/ui/Toast', async () => (await import('./saveHarness')).toastMock)
import { DynastyProvider } from '../DynastyContext'
import { cloud, deletedFrom, device, DELETE, open, session } from './saveHarness'
import { buildCfb27Reset } from '../../utils/cfb27Reset'

const ME = 'ownerUid0000000000000001'
const CLOUD_ID = 'cloudDynastyId0000001'
const ids = (n) => Array.from({ length: n }, (_, i) => i + 1)
const dynasty = (over = {}) => ({
  id: CLOUD_ID, storageType: 'cloud', userId: ME, editors: [ME], _subcollectionsMigrated: true,
  startYear: 2026, currentYear: 2026, currentWeek: 3, currentPhase: 'regular_season', currentTid: 57,
  teams: { 57: { tid: 57, abbr: 'MICH', name: 'Michigan Wolverines', userId: 'currentUser', byYear: { 2026: { conference: 'Big Ten', rankByWeek: { 3: 4 }, schedule: [{ week: 1 }] } } } },
  players: ids(85).map(pid => ({ pid, name: `P${pid}`, teamsByYear: { 2026: 57 } })),
  games: ids(60).map(n => ({ id: `g${n}`, year: 2026, week: 1 })),
  ...over,
})
beforeEach(() => { session.user = { uid: ME }; session.isPremium = true; cloud.docs = {} })

describe('confirmed removals on a cloud dynasty', () => {
  it('deletes exactly the confirmed players, however many', async () => {
    const d = dynasty()
    const pids = ids(80)
    const app = open(DynastyProvider, d)
    await app.value().updateDynasty(d.id, { players: d.players.slice(80) }, { confirmedRemovals: { pids } })
    expect(deletedFrom('players').map(Number).sort((a, b) => a - b)).toEqual(pids)
    expect(app.current().players).toHaveLength(5)
  })

  it('an ordinary save still never mass-deletes', async () => {
    const d = dynasty()
    for (const p of d.players) cloud.docs[`dynasties/${d.id}/players/${p.pid}`] = p
    await open(DynastyProvider, d).value().updateDynasty(d.id, { players: d.players.slice(80) })
    expect(deletedFrom('players')).toEqual([])
  })

  it('refuses before the dynasty has fully loaded, instead of reporting success', async () => {
    const d = dynasty()
    const app = open(DynastyProvider, d)
    app.fullyLoaded(false)
    await expect(app.value().updateDynasty(d.id, { players: [] }, { confirmedRemovals: { pids: ids(85) } })).rejects.toThrow('still loading')
    expect(cloud.writes).toEqual([])
  })
})

describe('Reset CFB27 Sync Data', () => {
  const synced = (over) => dynasty({
    awardsByYear: { 2026: { heisman: { player: 'X' } } },
    rankByWeekByTeamYear: { 57: { 2026: { 3: 4 } } },
    ...over,
  })
  const check = (d) => {
    expect(d.players).toEqual([])
    expect(d.games).toEqual([])
    expect(d.awardsByYear).toEqual({})
    expect(d.teams[57].byYear).toEqual({ 2026: { conference: 'Big Ten' } })
    expect(d).toMatchObject({ currentWeek: 0, currentPhase: 'preseason' })
  }

  it('clears the cloud records, not just the screen', async () => {
    const d = synced()
    const app = open(DynastyProvider, d)
    const { updates, options } = buildCfb27Reset(d)
    await app.value().updateDynasty(d.id, updates, options)
    expect(deletedFrom('players')).toHaveLength(85)
    expect(deletedFrom('games')).toHaveLength(60)
    const season = cloud.writes.find(w => w.path.endsWith('/seasons/2026')).data
    expect(season.awards).toBe(DELETE)
    const teamCells = Object.assign({}, ...cloud.writes.filter(w => w.path.includes('/teamShards/')).map(w => w.data))
    expect(teamCells.rankByWeekByTeam[57]).toBe(DELETE)
    // The schedule was saved this session, so it is only on the team itself.
    expect(teamCells.schedulesByTeam[57]).toBe(DELETE)
    expect(teamCells.conferenceByTeam).toEqual({ 57: 'Big Ten' })
    check(app.current())
  })

  it('clears an on-device dynasty', async () => {
    const d = synced({ id: '1', storageType: 'local' })
    const app = open(DynastyProvider, d)
    const { updates, options } = buildCfb27Reset(d)
    await app.value().updateDynasty(d.id, updates, options)
    check(device.dynasties[0])
  })
})
