import { describe, it, expect, beforeEach } from 'vitest'
import { CLOUD_ID, auth, cloud, inCloud, makeDynasty, openApp, putInCloud, putOnDevice, resetStores, settle, signIn, toasts } from './providerHarness'

const player = (pid) => ({ pid, name: `Player ${pid}`, position: 'WR', team: 2, year: 'So', teamsByYear: { 2027: 2 }, classByYear: { 2027: 'So' } })
const game = (id, week) => ({ id, year: 2027, week, gameType: 'regular', team1Tid: 2, team2Tid: 1, team1Score: 20, team2Score: 10 })

beforeEach(async () => {
  await resetStores()
  signIn({ premium: true })
})

const seed = (over) => putInCloud(CLOUD_ID, makeDynasty(over), {
  players: { 1: player(1), 2: player(2) },
  games: { g1: game('g1', 1) },
  seasons: { 2026: { year: 2026, awards: { heisman: { player: 'Old' } } } },
})

/** Open the dynasty with slow reads and act before they answer. */
const openSlowly = async (act) => {
  const app = await openApp()
  cloud.readDelay = 150
  const opening = app.v.selectDynasty(CLOUD_ID)
  await settle(30)
  await act(app)
  cloud.readDelay = 0
  await opening
  await settle(200)
  return app
}

describe('while a cloud dynasty is loading', () => {
  it('a roster or a whole list of players is refused, so nobody is added twice', async () => {
    seed()
    await openSlowly(async ({ v }) => {
      const row = { firstName: 'Player', lastName: '1', name: 'Player 1', position: 'WR', year: 'So', overall: 80 }
      await expect(v.saveRoster(CLOUD_ID, [row])).rejects.toThrow('still loading')
      await expect(v.updateDynasty(CLOUD_ID, { players: [player(7)] })).rejects.toThrow('still loading')
      await expect(v.updateDynasty(CLOUD_ID, { games: [game('g7', 2)] })).rejects.toThrow('still loading')
    })
    const stored = [...cloud.docs.keys()].filter(path => /\/(players|games)\//.test(path)).map(path => path.split('/').pop())
    expect(stored.sort()).toEqual(['1', '2', 'g1'])
  })

  it('the week does not move; afterwards a season change takes the roster along', async () => {
    seed({ currentPhase: 'offseason', currentWeek: 5 })
    const app = await openSlowly(async ({ v }) => {
      await v.advanceWeek(CLOUD_ID)
      await v.revertWeek(CLOUD_ID)
    })
    expect(toasts.map(t => t[1])).toEqual(Array(2).fill(expect.stringContaining('still loading')))
    expect(inCloud(CLOUD_ID)).toMatchObject({ currentWeek: 5, currentYear: 2027 })

    await app.v.advanceWeek(CLOUD_ID)
    await settle(30)
    expect(inCloud(CLOUD_ID)).toMatchObject({ currentWeek: 6, currentYear: 2028 })
    expect(inCloud(`${CLOUD_ID}/players/1`)).toMatchObject({ teamsByYear: { 2028: 2 }, classByYear: { 2028: 'Jr' } })
  })

  it('a save is not undone on screen, and does not hide what was loaded', async () => {
    seed()
    const app = await openSlowly(({ v }) => v.updateDynasty(CLOUD_ID, {
      nickname: 'new', awardsByYear: { 2027: { heisman: { player: 'New' } } },
    }))
    expect(app.v.currentDynasty.nickname).toBe('new')
    expect(app.v.currentDynasty.awardsByYear).toEqual({ 2026: { heisman: { player: 'Old' } }, 2027: { heisman: { player: 'New' } } })
    expect(app.v.currentDynasty.players).toHaveLength(2)
  })

  it('a game added then is shown with the ones that were loaded', async () => {
    seed()
    const app = await openSlowly(({ v }) => v.addGame(CLOUD_ID, game('g2', 2)))
    expect(app.v.currentDynasty.games.map(g => g.id).sort()).toEqual(['g1', 'g2'])
  })
})

it('after a load that failed, pressing Advance loads it so the next press works', async () => {
  seed()
  const app = await openApp()
  cloud.failReads = true
  await app.v.selectDynasty(CLOUD_ID)
  cloud.failReads = false
  await app.v.advanceWeek(CLOUD_ID)
  await settle(100)
  expect(inCloud(CLOUD_ID).currentWeek).toBe(3)
  await app.v.advanceWeek(CLOUD_ID)
  expect(inCloud(CLOUD_ID).currentWeek).toBe(4)
})

it('a co-commissioner can still advance after their own premium changes', async () => {
  seed({ editors: ['owner-uid', 'co-uid'], coCommishes: ['co-uid'] })
  signIn({ user: { uid: 'co-uid' } })
  cloud.premium.add('owner-uid')
  const app = await openApp(CLOUD_ID)
  signIn({ user: auth.user, premium: true })
  app.rerender()
  await settle(60)
  await app.v.advanceWeek(CLOUD_ID)
  expect(inCloud(CLOUD_ID).currentWeek).toBe(4)
})

it('a dynasty on this device can advance right away', async () => {
  putOnDevice(makeDynasty({ id: '1' }))
  const app = await openApp('1')
  await app.v.advanceWeek('1')
  expect(app.v.currentDynasty.currentWeek).toBe(4)
})

it('a new cloud dynasty can advance', async () => {
  const app = await openApp()
  const { id } = await app.v.createDynasty({ name: 'New', teamName: 'Akron Zips', startYear: 2027, gameEdition: 'cfb26', storageType: 'cloud' })
  await settle(100)
  await app.v.advanceWeek(id)
  await settle(30)
  expect(toasts.filter(t => t[1].includes('still loading'))).toEqual([])
  expect(inCloud(id).currentPhase).toBe('regular_season')
}, 15000)
