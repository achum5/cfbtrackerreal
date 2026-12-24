import { describe, it, expect, vi, beforeEach } from 'vitest'
const saves = vi.hoisted(() => ({ players: [], removed: [] }))
vi.mock('../../services/storage', async () => (await import('./providerHarness.js')).storageMock)
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { uid: 'u1' }, isPremium: true, subscription: null }) }))
vi.mock('../../components/ui/Toast', async () => (await import('./providerHarness.js')).toastMock)
vi.mock('../../config/firebase', async () => (await import('./providerHarness.js')).firebaseConfigMock)
vi.mock('firebase/firestore', async (original) => (await import('./providerHarness.js')).firestoreMock(await original()))
vi.mock('../../services/dynastyService', async (original) => {
  const real = await original()
  const stub = {}
  for (const [name, value] of Object.entries(real)) {
    stub[name] = typeof value === 'function' && name !== 'stableStringify' ? async () => ({}) : value
  }
  stub.savePlayersToSubcollection = async (id, players, options) => {
    saves.players.push(...JSON.parse(JSON.stringify(players)))
    saves.removed.push(...(options?.removePids || []).map(Number))
  }
  stub.deletePlayerFromSubcollection = async (id, pid) => { saves.removed.push(Number(pid)) }
  return stub
})
import { mountProvider, stubBrowser } from './providerHarness.js'
import { DynastyProvider, buildRecruitingCommitmentRemoval, getRecruitingCommitments } from '../DynastyContext'

stubBrowser()
beforeEach(() => { saves.players = []; saves.removed = [] })

const ID = 'AbCdEfGhIjKlMnOpQrSt' // cloud dynasties are told apart by their long id
const player = (pid, name, over) => ({ pid, name, position: 'QB', year: 'Jr', overall: 80, team: 10, teamsByYear: { 2026: 10 }, classByYear: { 2026: 'Jr' }, overallByYear: { 2026: 80 }, accolades: [], allAmericans: [], allConference: [], ...over })
const dynasty = (over) => ({
  id: ID, userId: 'u1', storageType: 'cloud', _subcollectionsMigrated: true,
  currentYear: 2026, startYear: 2025, currentWeek: 5, currentPhase: 'postseason', currentTid: 10,
  teams: { 10: { tid: 10, abbr: 'AAA', name: 'Alpha', userId: 'currentUser', byYear: {} }, 20: { tid: 20, abbr: 'BBB', name: 'Beta', byYear: {} } },
  memberTeams: { u1: [10] }, games: [], players: [player(1, 'Joe Star')],
  ...over,
})
const honor = (over) => ({ player: 'Joe Star', name: 'Joe Star', school: 'AAA', schoolTid: 10, position: 'QB', designation: 'first', class: 'Jr', ...over })

describe('honors on a cloud dynasty', () => {
  it('saves an honor for a player who already has an honors list', async () => {
    const start = dynasty()
    const app = mountProvider(DynastyProvider, start)
    await app.render().processHonorPlayers(ID, 'allConference', [honor()], 2026, [])
    expect(app.current().players[0].allConference).toHaveLength(1)
    expect(saves.players.find(p => p.pid === 1)?.allConference).toHaveLength(1)
    expect(start.players[0].allConference).toEqual([])
  })
})

describe('taking back a commitment on a cloud dynasty', () => {
  it('deletes the saved record and keeps the rest', async () => {
    const recruit = player(2, 'New Kid', { isRecruit: true, recruitYear: 2026, teamsByYear: { 2027: 10 } })
    const app = mountProvider(DynastyProvider, dynasty({
      players: [player(1, 'Joe Star'), recruit],
      recruitingCommitmentsByTeamYear: { 10: { 2026: { edit: [{ pid: 2, name: 'New Kid' }, { pid: 3, name: 'Other Kid' }] } } },
    }))
    const page = app.render()
    await page.deletePlayer(ID, 2)
    await page.updateDynasty(ID, buildRecruitingCommitmentRemoval(page.currentDynasty, { tid: 10, year: 2026, pid: 2, name: 'New Kid' }))
    expect(saves.removed).toEqual([2])
    expect(app.current().players.map(p => p.pid)).toEqual([1])
    expect(getRecruitingCommitments(app.current(), 10, 2026).edit.map(r => r.pid)).toEqual([3])
  })
})
