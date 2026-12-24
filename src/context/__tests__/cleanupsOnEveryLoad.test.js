import { describe, it, expect, beforeEach } from 'vitest'
import { CLOUD_ID, cloud, inCloud, makeDynasty, openApp, putInCloud, resetStores, signIn } from './providerHarness'
import { TEAMS } from '../../data/teamRegistry'
import { migrateToUnifiedGames } from '../DynastyContext'

// The "already done" flags of most clean-ups are not stored for cloud
// dynasties, so each of these has to give the same result on every load.
beforeEach(resetStores)

const open = async (over) => {
  signIn({ premium: true })
  const { _gamesMigrated, _offseasonWeekCollapseV1, ...dynasty } = makeDynasty({ currentPhase: 'offseason', ...over })
  putInCloud(CLOUD_ID, dynasty)
  return openApp(CLOUD_ID)
}

describe('the last offseason week', () => {
  it('stays week 8 after a reload', async () => {
    const app = await open({ currentWeek: 8 })
    expect(app.v.currentDynasty.currentWeek).toBe(8)
    expect(inCloud(CLOUD_ID).currentWeek).toBe(8)
  })

  it('from before the recruiting weeks were added still lands on the same task', async () => {
    let app = await open({ currentWeek: 8, _recruitingWeekExpandV1: undefined })
    expect(app.v.currentDynasty.currentWeek).toBe(8)
    expect(inCloud(CLOUD_ID)).toMatchObject({ currentWeek: 8, _recruitingWeekExpandV1: true })
    app.close()
    app = await openApp(CLOUD_ID)
    expect(app.v.currentDynasty.currentWeek).toBe(8)
    expect(cloud.docs.size).toBe(1)
  })
})

describe('results kept outside the games list', () => {
  const [A, B, C] = [TEAMS[1].abbr, TEAMS[2].abbr, TEAMS[3].abbr]
  const result = (team1, team2, over) => ({ team1, team2, team1Score: 20, team2Score: 10, ...over })
  const ids = (dynasty) => migrateToUnifiedGames({ teams: TEAMS, ...dynasty }).games.map(g => g.id)

  it('become games once', () => {
    const once = migrateToUnifiedGames({
      teams: TEAMS,
      games: [],
      conferenceChampionshipsByYear: { 2026: [result(A, B, { conference: 'SEC' })] },
      bowlGamesByYear: { 2026: { week1: [result(B, C, { bowlName: 'Rose Bowl' })] } },
      cfpResultsByYear: { 2026: { championship: [result(A, C)] } },
    })
    expect(once.games).toHaveLength(3)
    expect(migrateToUnifiedGames(once).games).toHaveLength(3)
  })

  it('are not added again beside a game that names the teams by id', () => {
    expect(ids({
      games: [
        { id: 'title', year: 2026, gameType: 'conference_championship', team1Tid: 2, team2Tid: 1, conference: 'SEC' },
        { id: 'bowl', year: 2026, gameType: 'bowl', team1Tid: 2, team2Tid: 3, bowlName: 'Rose Bowl' },
        { id: 'final', year: 2026, gameType: 'cfp_championship', team1Tid: 3, team2Tid: 1 },
      ],
      conferenceChampionshipsByYear: { 2026: [result(A, B, { conference: 'SEC' })] },
      bowlGamesByYear: { 2026: { week1: [result(B, C, { bowlName: 'Rose Bowl' })] } },
      cfpResultsByYear: { 2026: { championship: [result(A, C)] } },
    })).toEqual(['title', 'bowl', 'final'])
  })

  it('are still added for another season, conference or bowl', () => {
    expect(ids({
      games: [{ id: 'title', year: 2026, gameType: 'conference_championship', team1Tid: 1, team2Tid: 2, conference: 'SEC' }],
      conferenceChampionshipsByYear: { 2026: [result(B, C, { id: 'mac', conference: 'MAC' })], 2027: [result(A, B, { id: 'next', conference: 'SEC' })] },
    })).toEqual(['title', 'mac', 'next'])
  })
})
