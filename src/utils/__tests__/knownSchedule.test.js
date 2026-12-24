import { describe, it, expect } from 'vitest'
import { knownSchedule } from '../knownSchedule'

const teams = { 1: { abbr: 'AAA' }, 2: { abbr: 'BBB' }, 3: { abbr: 'CCC' } }
const game = (id, week, team1Tid, team2Tid, homeTeamTid, more = {}) => ({ id, year: 2030, week, team1Tid, team2Tid, homeTeamTid, ...more })
const dynasty = {
  teams,
  games: [
    game('a', 0, 1, 2, 1),
    game('b', 1, 3, 1, 3),
    game('c', 2, 2, 3, 2),
    game('d', 1, 1, 2, 1, { gameType: 'bowl' }),
    game('e', 3, 1, 2, null, { year: 2029 }),
  ],
}

describe('knownSchedule', () => {
  it("builds a team's schedule from its games when none was saved", () => {
    const rows = knownSchedule([], dynasty, 1, 2030)
    expect(rows.map((r) => [r.week, r.opponentTid, r.location])).toEqual([[0, 2, 'home'], [1, 3, 'away']])
  })

  it('keeps saved weeks and only fills the ones without an opponent', () => {
    const saved = [{ week: 0, opponent: 'CCC', opponentTid: 3, location: 'away' }, { week: 1, isBye: true, opponent: 'BYE' }, { week: 4, isBye: true }]
    const rows = knownSchedule(saved, dynasty, '1', 2030)
    expect(rows[0]).toBe(saved[0])
    expect(rows[1].opponentTid).toBe(3)
    expect(rows[2]).toBe(saved[2])
  })
})
