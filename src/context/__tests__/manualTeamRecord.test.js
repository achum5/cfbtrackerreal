import { describe, it, expect } from 'vitest'
import { getTeamRecord, getManualTeamRecord } from '../DynastyContext'

const YEAR = 2030
const game = (week, team1Score, team2Score, over = {}) => ({
  id: `g${week}`, year: YEAR, week, gameType: 'regular', team1Tid: 1, team2Tid: 1 + week, team1Score, team2Score, isConferenceGame: week === 1, ...over,
})
// Two wins (one in conference) and a loss are logged.
const dynasty = (yearData = {}, over = {}) => ({
  teams: { 1: { abbr: 'AAA', byYear: { [YEAR]: yearData } } },
  games: [game(1, 20, 10), game(2, 20, 10), game(3, 10, 20)],
  ...over,
})
const record = (d) => { const r = getTeamRecord(d, 1, YEAR); return [r.wins, r.losses, r.confWins, r.confLosses] }

describe('a record typed on the team page', () => {
  it('is used, with the conference record of the logged games', () => {
    expect(record(dynasty())).toEqual([2, 1, 1, 0])
    expect(record(dynasty({ teamRecord: { wins: 3, losses: 0, manual: true } }))).toEqual([3, 0, 1, 0])
    expect(record(dynasty({ teamRecord: { wins: 1, losses: 0, manual: true } }))).toEqual([1, 0, 1, 0])
  })

  it('from an older version counts until more games are logged', () => {
    expect(record(dynasty({ teamRecord: { wins: 3, losses: 0 } }))).toEqual([3, 0, 1, 0])
    expect(record(dynasty({ teamRecord: { wins: 1, losses: 1 } }))).toEqual([2, 1, 1, 0])
  })

  it('is not confused with a calculated record older versions kept in the same place', () => {
    const calculated = { wins: 3, losses: 0, confWins: 0, confLosses: 0 }
    expect(getManualTeamRecord(dynasty({ teamRecord: calculated }), 1, YEAR)).toBeNull()
    expect(record(dynasty({ teamRecord: calculated }))).toEqual([2, 1, 1, 0])
    expect(getManualTeamRecord(dynasty({ teamRecord: null }), 1, YEAR)).toBeNull()
  })
})
