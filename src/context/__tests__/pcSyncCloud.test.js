import { describe, it, expect, vi, beforeEach } from 'vitest'

// What the cloud holds, written the way the endpoint and Firestore do it.
const cloud = vi.hoisted(() => ({ players: new Map(), games: new Map(), saves: [] }))
const clone = (x) => JSON.parse(JSON.stringify(x))

vi.mock('../../services/storage', async () => (await import('./pcSyncHarness')).storageMock)
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { uid: 'u1' }, isPremium: true, subscription: null }) }))
vi.mock('../../components/ui/Toast', () => ({ useToast: () => ({ toast: { error() {}, success() {}, info() {}, warning() {} } }) }))
vi.mock('../../services/dynastyService', async (original) => ({
  ...(await original()),
  getPlayersSubcollection: async () => clone([...cloud.players.values()]),
  getGamesSubcollection: async () => clone([...cloud.games.values()]),
  getDynastyFromServer: async () => null,
  updateDynasty: async (_id, updates) => { cloud.saves.push(clone(updates)) },
  saveGamesToSubcollection: async (_id, games) => { for (const g of games) cloud.games.set(g.id, clone(g)) },
  saveTeamFutureSubcollection: async () => {},
  saveRecruitingClassesSubcollection: async () => {},
}))
vi.mock('../../services/seasonSubcollection', async (original) => ({ ...(await original()), writeSeasonalUpdate: async () => {} }))
vi.mock('../../utils/cfb27SyncPlayers', async (original) => ({
  ...(await original()),
  syncPlayersToSubcollection: async (_id, creates, patches) => {
    for (const p of creates) cloud.players.set(p.pid, clone(p))
    for (const { pid, patch, replace = [] } of clone(patches)) {
      const doc = mergeInto(cloud.players.get(pid) || {}, patch)
      for (const field of replace) doc[field] = patch[field]
      cloud.players.set(pid, doc)
    }
  },
}))

// Firestore's merge: maps merge key by key, except that an empty one replaces.
function mergeInto(doc, patch) {
  const isMap = (v) => v != null && typeof v === 'object' && !Array.isArray(v)
  const out = { ...doc }
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isMap(v) && Object.keys(v).length && isMap(out[k]) ? mergeInto(out[k], v) : v
  }
  return out
}

import { DynastyProvider } from '../DynastyContext'
import { openDynasty, pcDynasty, saveAt, oneEach, player, recruit, bowl, TID, USER } from './pcSyncHarness'

const open = (over) => openDynasty(DynastyProvider, pcDynasty({
  id: 'abcdefghijklmnopqrstuvwx', storageType: 'cloud', _subcollectionsMigrated: true, userId: 'u1', editors: ['u1'], ...over,
}))

beforeEach(() => { cloud.players.clear(); cloud.games.clear(); cloud.saves.length = 0 })

describe('a PC sync on a cloud dynasty', () => {
  it('shows the synced players right away, the same ones it saved', async () => {
    const { sync } = open()
    const d = await sync(saveAt([2026, 'preseason']))
    expect(d.players.length).toBeGreaterThan(0)
    expect(d.players.map(p => [p.pid, p.name, p.overall])).toEqual([...cloud.players.values()].map(p => [p.pid, p.name, p.overall]))
  })

  it('keeps the same record on the cloud as on screen when seasons are taken off it', async () => {
    const { sync } = open()
    const moves = player(4, 'Port', 'Al')
    const portal = { ...moves, team_id: 255, team: 'FCS West', team_nick: null }
    const board = (stage, to) => ({ recruitingBoard: [recruit('Flip', stage, { committed_team_id: to }), recruit('Stay', 'HardCommitted')] })
    await sync(saveAt([2026, 'regular', 9], { players: [...oneEach(), moves], ...board('SoftCommitted', 0) }))
    await sync(saveAt([2027, 'offseason', 3], { players: [...oneEach(), portal], leavingPlayers: [{ assetName: moves.asset_name, category: 'transfer', reason: 'Playing Time' }], ...board('HardCommitted', 3) }))
    const d = await sync(saveAt([2027, 'offseason', 6], { players: [...oneEach(), { ...moves, team_id: 0, team: 'Ohio State', team_nick: 'Buckeyes' }] }))

    const stored = (name) => [...cloud.players.values()].find(p => p.name === name)
    expect(stored('Port Al').movementByYear[2027]).toEqual({ type: 'arrival', arrival: 'transfer_in', fromTid: TID[4] })
    expect(stored('Port Al').teamsByYear).toEqual({ 2026: TID[4], 2027: USER })
    expect(stored('Flip Recruit').teamsByYear).toEqual({})
    for (const p of d.players) {
      for (const field of ['teamsByYear', 'classByYear', 'movementByYear']) expect(cloud.players.get(p.pid)[field]).toEqual(p[field])
    }
  })

  it('moves the dynasty and its team marker to the new school after a job change', async () => {
    const NEW = TID[4]
    const inSave = (team) => {
      const coach = { rawTid: team, position: 'HC', name: 'Pat Coach', careerStats: {} }
      return { userCoachInfo: coach, userCoaches: [coach] }
    }
    const { sync } = open({
      teamName: pcDynasty().teams[USER].name, currentPhase: 'postseason', currentWeek: 4,
      memberTeams: { u1: [USER] }, userCoachPortrait: { name: 'Pat Coach' },
    })
    await sync(saveAt([2026, 'bowl', 4], { games: [bowl(17, 0, 5)], ...inSave(0) }))
    // The team marker and currentTid are saved in separate pieces.
    const d = await sync(saveAt([2027, 'offseason', 2], inSave(4)))
    expect(d).toMatchObject({ currentTid: NEW, teamName: d.teams[NEW].name })
    const saved = cloud.saves.findLast(u => u.teams).teams
    for (const teams of [d.teams, saved]) {
      expect([teams[NEW].userId, teams[USER].userId ?? null]).toEqual(['currentUser', null])
    }
  })
})
