import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { CLOUD_ID, cloud, inCloud, makeDynasty, openApp, putInCloud, resetStores, settle, signIn } from './providerHarness'

const player = (pid, over) => ({ pid, name: `Player ${pid}`, position: 'QB', overall: 70, teamsByYear: { 2027: 2 }, ...over })

beforeEach(async () => {
  await resetStores()
  signIn({ premium: true })
  putInCloud(CLOUD_ID, makeDynasty(), { players: { 1: player(1), 2: player(2) } })
})
afterEach(() => vi.unstubAllGlobals())

const goOffline = () => {
  cloud.offline = true
  vi.stubGlobal('navigator', { onLine: false })
}

// What Firestore has been given is on the device and syncs after a restart.
describe('saves made without a connection', () => {
  it('all reach Firestore, not just the first three', async () => {
    const app = await openApp(CLOUD_ID)
    goOffline()
    for (let i = 1; i <= 6; i++) {
      app.v.addGame(CLOUD_ID, { id: `g${i}`, year: 2027, week: i, team1Tid: 2, team2Tid: 1, team1Score: 20, team2Score: i })
      await settle(20)
    }
    cloud.goOnline()
    await settle(30)
    expect([1, 2, 3, 4, 5, 6].filter(i => inCloud(`${CLOUD_ID}/games/g${i}`))).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('a new week reaches Firestore together with what was entered', async () => {
    const app = await openApp(CLOUD_ID)
    goOffline()
    app.v.updateDynasty(CLOUD_ID, { currentWeek: 4, awardsByYear: { 2027: { heisman: { player: 'X' } } } })
    await settle(20)
    cloud.goOnline()
    await settle(30)
    expect(inCloud(CLOUD_ID).currentWeek).toBe(4)
    expect(inCloud(`${CLOUD_ID}/seasons/2027`).awards).toEqual({ heisman: { player: 'X' } })
  })

  it('a roster save that removes one player and changes another reaches it whole', async () => {
    const app = await openApp(CLOUD_ID)
    goOffline()
    app.v.updateDynasty(CLOUD_ID, { players: [player(2, { overall: 90 })] })
    await settle(20)
    cloud.goOnline()
    await settle(30)
    expect(inCloud(`${CLOUD_ID}/players/1`)).toBeUndefined()
    expect(inCloud(`${CLOUD_ID}/players/2`).overall).toBe(90)
  })
})

it('online, a new week still waits for the season data saved with it', async () => {
  const app = await openApp(CLOUD_ID)
  cloud.commits = []
  await app.v.updateDynasty(CLOUD_ID, { currentWeek: 4, awardsByYear: { 2027: { heisman: { player: 'X' } } } })
  const at = (test) => cloud.commits.findIndex(ops => ops.some(test))
  expect(at(o => o.path.includes('/seasons/'))).toBeLessThan(at(o => o.data?.currentWeek === 4))
})
