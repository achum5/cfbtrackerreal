import { describe, it, expect, vi } from 'vitest'

vi.mock('../../services/storage', async () => (await import('./pcSyncHarness')).storageMock)
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: null, isPremium: false, subscription: null }) }))
vi.mock('../../components/ui/Toast', () => ({ useToast: () => ({ toast: { error() {}, success() {}, info() {}, warning() {} } }) }))

import { DynastyProvider } from '../DynastyContext'
import { openDynasty, pcDynasty, saveAt, played, game, TID, USER, ARMY, NAVY } from './pcSyncHarness'

const open = (over) => openDynasty(DynastyProvider, pcDynasty(over))
const mine = (d) => d.games.filter(g => [g.team1Tid, g.team2Tid].includes(USER))

describe('conference championships', () => {
  const season = [played(14, 0, 1, 20, 10), played(15, 0, 3, 31, 7), played(15, 4, 5, 21, 20)]

  it("saves the user's own title game as a conference championship", async () => {
    const { sync } = open({ currentPhase: 'regular_season', currentWeek: 14 })
    const d = await sync(saveAt([2026, 'bowl', 1], { games: season }))
    const title = mine(d).filter(g => g.gameType === 'conference_championship')
    expect(title).toHaveLength(1)
    expect(title[0]).toMatchObject({ isConferenceChampionship: true, isPlayed: true, team1Score: 31, team2Score: 7, userTid: USER, opponentTid: TID[3] })
    expect(mine(d).filter(g => g.gameType === 'regular').map(g => g.week)).toEqual([14])
    expect(d.teams[USER].byYear[2026].schedule.map(e => e.week)).toEqual([14])
  })

  it('retags one stored as an ordinary Week 16 game, and never doubles it', async () => {
    const old = { id: 'game-1', year: 2026, week: 16, gameType: 'regular', team1Tid: USER, team2Tid: TID[3], team1Score: 0, team2Score: 0, homeTeamTid: USER, isPlayed: false, userTid: USER }
    const { sync } = open({ currentPhase: 'conference_championship', currentWeek: 1, games: [old] })
    const d = await sync(saveAt([2026, 'bowl', 1], { games: season }))
    const title = mine(d).filter(g => g.week === 16)
    expect(title.map(g => [g.id, g.gameType, g.team1Score])).toEqual([['game-1', 'conference_championship', 31]])
  })

  it('finds a title game whose week was rewritten to CCG on load', async () => {
    const loaded = { id: 'game-1', year: 2026, week: 'CCG', gameType: 'conference_championship', isConferenceChampionship: true, team1Tid: USER, team2Tid: TID[3], team1Score: 0, team2Score: 0, isPlayed: false, userTid: USER }
    const { sync } = open({ currentPhase: 'conference_championship', currentWeek: 1, games: [loaded] })
    const d = await sync(saveAt([2026, 'bowl', 1], { games: season }))
    expect(mine(d).filter(g => g.gameType === 'conference_championship').map(g => [g.id, g.team1Score])).toEqual([['game-1', 31]])
  })

  it('keeps Army-Navy a regular game when the user coaches Army', async () => {
    const { sync } = open({ currentTid: TID[ARMY], currentPhase: 'regular_season', currentWeek: 14 })
    const d = await sync(saveAt([2026, 'bowl', 1], { games: [game(14, ARMY, 1), played(15, ARMY, NAVY, 17, 14)] }))
    const g = d.games.find(x => [x.team1Tid, x.team2Tid].includes(TID[NAVY]))
    expect(g).toMatchObject({ gameType: 'regular', week: 15, isPlayed: true, team1Score: 17 })
  })

  it('gives every title game its box score when the save numbers that week 15', async () => {
    const stats = (tid) => ({ team_id: tid, source: 'offensive', first_name: 'Q', last_name: `B${tid}`, raw: { PASSATTEMPTS: 20, PASSYARDS: 200 } })
    const { sync } = open({ currentPhase: 'conference_championship', currentWeek: 1 })
    const d = await sync(saveAt([2026, 'bowl', 1], {
      games: season, gameStats: { computedWeeks: [15], teamStatsByWeek: { 15: {} }, playerStatsByWeek: { 15: [0, 3, 4, 5].map(stats) } },
    }))
    const titles = d.games.filter(g => g.gameType === 'conference_championship')
    expect(titles.map(g => g.boxScore?.byTid[g.team1Tid].passing[0].yards)).toEqual([200, 200])
  })
})
