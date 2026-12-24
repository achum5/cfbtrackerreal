import { describe, it, expect, beforeEach } from 'vitest'
import { CLOUD_ID, USER, cloud, inCloud, makeDynasty, openApp, putInCloud, resetStores, saveFromElsewhere, settle, signIn } from './providerHarness'

const player = (pid, over) => ({ pid, name: `Player ${pid}`, position: 'QB', overall: 70, teamsByYear: { 2027: 2 }, ...over })
const game = (id, over) => ({ id, year: 2027, week: 1, gameType: 'regular', team1Tid: 2, team2Tid: 1, team1Score: 20, team2Score: 10, ...over })
const recruit = (pid, over) => ({ pid, name: `Recruit ${pid}`, position: 'WR', stars: 3, ...over })
const MATE = { uid: 'teammate-uid' }

const seed = (over) => putInCloud(
  CLOUD_ID,
  makeDynasty({ editors: [USER.uid, MATE.uid], ...over }),
  { players: { 1: player(1), 2: player(2) }, games: { g1: game('g1') }, recruitingDatabase: { 100: recruit(100), 101: recruit(101) } }
)
const gameIds = (app) => app.v.currentDynasty.games.map(g => g.id).sort()

beforeEach(resetStores)

for (const [who, user, premium] of [['the owner', USER, true], ['an invited member', MATE, false]]) {
  describe(`a save by someone else, seen by ${who}`, () => {
    beforeEach(() => { seed(); signIn({ user, premium }); cloud.premium.add(USER.uid) })

    it('shows up right away', async () => {
      const app = await openApp(CLOUD_ID)
      saveFromElsewhere(CLOUD_ID, { currentWeek: 4 }, { games: { g2: game('g2') } })
      await settle(60)
      expect(gameIds(app)).toEqual(['g1', 'g2'])
      expect(app.v.currentDynasty.currentWeek).toBe(4)
    })

    it('shows up when it lands just after a save of their own, and keeps that save', async () => {
      const app = await openApp(CLOUD_ID)
      await settle(300)
      await app.v.updatePlayer(CLOUD_ID, player(1, { overall: 80 }))
      await settle(30)
      saveFromElsewhere(CLOUD_ID, { currentWeek: 4 }, { games: { g2: game('g2') } })
      await settle(3300)
      expect(gameIds(app)).toEqual(['g1', 'g2'])
      expect(app.v.currentDynasty.currentWeek).toBe(4)
      expect(app.v.currentDynasty.players.find(p => p.pid === 1).overall).toBe(80)
    }, 10000)
  })
}

it('rankings, signing classes and season data stay on screen for a member when someone else saves', async () => {
  seed()
  putInCloud(CLOUD_ID, inCloud(CLOUD_ID), {
    seasons: { 2027: { year: 2027, rankByWeekByTeam: { 2: { 3: 7 } }, awards: { heisman: { player: 'X' } } } },
    recruitingClasses: { '2_2027': { roster: [{ name: 'Signee' }] } },
  })
  signIn({ user: MATE })
  cloud.premium.add(USER.uid)
  const app = await openApp(CLOUD_ID)
  const shown = () => {
    const { rankByWeek, recruitingClassRoster } = app.v.currentDynasty.teams[2].byYear[2027]
    return [rankByWeek, recruitingClassRoster, app.v.currentDynasty.awardsByYear?.[2027]]
  }
  const before = structuredClone(shown())
  expect(before).toEqual([{ 3: 7 }, [{ name: 'Signee' }], { heisman: { player: 'X' } }])

  saveFromElsewhere(CLOUD_ID, { currentWeek: 4 })
  await settle(60)
  expect(app.v.currentDynasty.currentWeek).toBe(4)
  expect(shown()).toEqual(before)

  await app.v.selectDynasty(CLOUD_ID) // from the list, as when coming back from Home
  await settle(30)
  expect(shown()).toEqual(before)
})

it('a save of your own is not read back from the server', async () => {
  seed()
  signIn({ premium: true })
  const app = await openApp(CLOUD_ID)
  let reads = 0
  Object.defineProperty(cloud, 'readDelay', { configurable: true, get() { reads++; return 0 }, set() {} })
  try {
    await app.v.updateDynasty(CLOUD_ID, { nickname: 'mine' })
    await settle(3300)
  } finally {
    Object.defineProperty(cloud, 'readDelay', { configurable: true, writable: true, value: 0 })
  }
  expect(reads).toBe(0)
}, 10000)

it("editing one recruit keeps a teammate's new recruit and their edit of another", async () => {
  seed()
  signIn({ premium: true })
  const app = await openApp(CLOUD_ID)
  const mine = app.v.currentDynasty.recruitingDatabasePlayers.map(r => (r.pid === 100 ? { ...r, stars: 5 } : r))
  saveFromElsewhere(CLOUD_ID, {}, { recruitingDatabase: { 101: recruit(101, { stars: 4 }), 102: recruit(102) } })
  await app.v.updateRecruitingDatabasePlayers(CLOUD_ID, mine)
  await settle(30)
  expect([100, 101, 102].map(pid => inCloud(`${CLOUD_ID}/recruitingDatabase/${pid}`)?.stars)).toEqual([5, 4, 3])
})

it('the dynasties still load when premium changes right after a save', async () => {
  seed()
  signIn({ premium: true })
  const app = await openApp(CLOUD_ID)
  await app.v.addGame(CLOUD_ID, game('g3', { week: 3 }))
  signIn()
  app.rerender()
  await settle(3300)
  expect(app.v.cloudSyncing).toBe(false)
  expect(gameIds(app)).toEqual(['g1', 'g3'])
}, 10000)
