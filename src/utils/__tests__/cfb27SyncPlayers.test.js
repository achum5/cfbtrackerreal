import { describe, it, expect, vi, beforeEach } from 'vitest'

const writes = vi.hoisted(() => [])
vi.mock('../../config/firebase', () => ({ auth: {} }))
vi.mock('../../../api/_verifyAuth.js', () => ({ verifyPremium: async () => ({ uid: 'u1' }) }))
vi.mock('../../../api/_firebaseAdmin.js', () => {
  const players = { doc: (pid) => pid }
  const dynasty = { get: async () => ({ exists: true, data: () => ({ editors: ['u1'] }) }), collection: () => players }
  return {
    initAdmin: () => ({
      collection: () => ({ doc: () => dynasty }),
      bulkWriter: () => ({ onWriteError() {}, set: (pid, data, options) => writes.push({ pid, data, options }), close: async () => {} }),
    }),
  }
})

import { combinePlayerPatches } from '../cfb27SyncPlayers'
import handler from '../../../api/_handlers/cfb27/save-sync-players.js'

const post = async (patches) => {
  const res = { setHeader() {}, status: () => res, json: (body) => { res.body = body }, end() {} }
  await handler({ method: 'POST', headers: {}, body: { dynastyId: 'd1', creates: [], patches } }, res)
  return res.body
}

beforeEach(() => { writes.length = 0 })

describe('combinePlayerPatches', () => {
  const player = { pid: 1, teamsByYear: { 2026: 5, 2027: 5 }, movementByYear: { 2027: { type: 'departure', departure: 'transfer_out' } } }
  const byPid = new Map([[1, player]])

  it('names a map only when the patch takes something out of it', () => {
    const [entry] = combinePlayerPatches(byPid, [{ pid: 1, patch: {
      teamsByYear: { 2026: 5, 2027: 9, 2028: 9 }, movementByYear: { 2027: { type: 'arrival' } },
    } }])
    expect(entry.replace).toEqual(['movementByYear'])
  })

  it('sends one patch per player, later values winning', () => {
    const out = combinePlayerPatches(byPid, [{ pid: 1, patch: { name: 'A', overall: 80 } }, { pid: 1, patch: { overall: 85 } }, { pid: 2, patch: { overall: 70 } }])
    expect(out).toEqual([{ pid: 1, patch: { name: 'A', overall: 85 } }, { pid: 2, patch: { overall: 70 } }])
  })
})

describe('the save-sync-players endpoint', () => {
  it('replaces the named maps and merges the rest', async () => {
    const body = await post([{ pid: 1, patch: { overall: 80, statsByYear: { 2026: {} }, teamsByYear: { 2026: 5 } }, replace: ['teamsByYear'] }])
    expect(writes).toEqual([
      { pid: '1', data: { overall: 80, statsByYear: { 2026: {} } }, options: { merge: true } },
      { pid: '1', data: { teamsByYear: { 2026: 5 } }, options: { mergeFields: ['teamsByYear'] } },
    ])
    expect(body.written).toBe(1)
  })

  it('still merges for a client that names nothing', async () => {
    await post([{ pid: 1, patch: { teamsByYear: { 2026: 5 } } }])
    expect(writes).toEqual([{ pid: '1', data: { teamsByYear: { 2026: 5 } }, options: { merge: true } }])
  })

  it('ignores names it does not know, and maps the patch does not carry', async () => {
    await post([{ pid: 1, patch: { overall: 80, statsByYear: { 2026: {} } }, replace: ['statsByYear', 'teamsByYear'] }])
    expect(writes).toEqual([{ pid: '1', data: { overall: 80, statsByYear: { 2026: {} } }, options: { merge: true } }])
  })
})
