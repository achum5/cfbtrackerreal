import { describe, it, expect } from 'vitest'
import { computeLeagueTeamStats } from '../leagueTeamStats'

const game = (week, team1Tid, team2Tid, boxScore) => ({ year: 2026, week, team1Tid, team2Tid, team1Score: 20, team2Score: 10, boxScore })
const dynasty = {
  currentYear: 2026,
  teams: { 10: { tid: 10, abbr: 'AAA' }, 20: { tid: 20, abbr: 'BBB' }, 30: { tid: 30, abbr: 'CCC' } },
  players: [
    { pid: 1, name: 'A', teamsByYear: { 2026: 10 }, statsByYear: { 2026: { defense: { sacks: 1.5, tfl: 2.5, int: 1 } } } },
    { pid: 2, name: 'B', teamsByYear: { 2026: 10 }, statsByYear: { 2026: { defense: { sacks: 0.5, tfl: 1 } } } },
  ],
  games: [
    game(1, 10, 20, { byTid: {}, teamStatsByTid: { 10: { totalOffense: 400 }, 20: { totalOffense: 300 } } }),
    game(2, 20, 30), game(3, 20, 30),
  ],
}

describe('computeLeagueTeamStats', () => {
  const totals = computeLeagueTeamStats(dynasty, 2026)

  it('adds up shared sacks and tackles for loss with their halves', () => {
    expect(totals.get(10)).toMatchObject({ sacks: 2, tfl: 3.5, ints: 1 })
  })

  it('counts the games with team stats apart from the games played', () => {
    expect(totals.get(20)).toMatchObject({ gamesPlayed: 3, offGames: 1, totalOffense: 300 })
    expect(totals.get(30)).toMatchObject({ gamesPlayed: 2, offGames: 0 })
  })
})
