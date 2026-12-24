import { describe, it, expect, vi, beforeEach } from 'vitest'

// What the cloud holds, written the way the endpoint and Firestore do it.
const cloud = vi.hoisted(() => ({ players: new Map(), games: new Map() }))
const clone = (x) => JSON.parse(JSON.stringify(x))

vi.mock('../../services/storage', async () => (await import('./pcSyncHarness')).storageMock)
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { uid: 'u1' }, isPremium: true, subscription: null }) }))
vi.mock('../../components/ui/Toast', () => ({ useToast: () => ({ toast: { error() {}, success() {}, info() {}, warning() {} } }) }))
vi.mock('../../services/dynastyService', async (original) => ({
  ...(await original()),
  getPlayersSubcollection: async () => clone([...cloud.players.values()]),
  getGamesSubcollection: async () => clone([...cloud.games.values()]),
  getDynastyFromServer: async () => null,
  updateDynasty: async () => {},
  saveGamesToSubcollection: async (_id, games) => { for (const g of games) cloud.games.set(g.id, clone(g)) },
  saveTeamFutureSubcollection: async () => {},
  saveRecruitingClassesSubcollection: async () => {},
}))
vi.mock('../../services/seasonSubcollection', async (original) => ({ ...(await original()), writeSeasonalUpdate: async () => {} }))
vi.mock('../../utils/cfb27SyncPlayers', () => ({
  syncPlayersToSubcollection: async (_id, creates, patches) => {
    for (const p of creates) cloud.players.set(p.pid, clone(p))
    for (const { pid, patch } of patches) cloud.players.set(pid, mergeInto(cloud.players.get(pid) || {}, clone(patch)))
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
import { openDynasty, pcDynasty, saveAt } from './pcSyncHarness'

const open = (over) => openDynasty(DynastyProvider, pcDynasty({
  id: 'abcdefghijklmnopqrstuvwx', storageType: 'cloud', _subcollectionsMigrated: true, userId: 'u1', editors: ['u1'], ...over,
}))

beforeEach(() => { cloud.players.clear(); cloud.games.clear() })

describe('a PC sync on a cloud dynasty', () => {
  it('shows the synced players right away, the same ones it saved', async () => {
    const { sync } = open()
    const d = await sync(saveAt([2026, 'preseason']))
    expect(d.players.length).toBeGreaterThan(0)
    expect(d.players.map(p => [p.pid, p.name, p.overall])).toEqual([...cloud.players.values()].map(p => [p.pid, p.name, p.overall]))
  })
})
