import { describe, it, expect } from 'vitest'
import { getScheduleWithGameData } from '../DynastyContext'

// Teams: 128 Virginia Tech (user), 56 Miami, 18 California.
const dynasty = (games, entry = {}) => ({
  currentTid: 128,
  currentYear: 2033,
  teams: {},
  schedulesByTeamYear: { 128: { 2033: [{ week: 8, opponentTid: 56, opponent: 'MIA', location: 'away', gameId: 'own', ...entry }] } },
  games,
})
const game = (id, oppTid, us, them, extra = {}) => ({ id, year: 2033, week: 8, gameType: 'regular', team1Tid: 128, team2Tid: oppTid, team1Score: us, team2Score: them, ...extra })
const row = (...args) => getScheduleWithGameData(dynasty(...args))[0]

describe('schedule rows show the game against that opponent', () => {
  it("ignores last week's result pasted into this week", () => {
    const r = row([game('own', 56, 52, 14, { isPlayed: false }), game('weekly', 18, 41, 7, { isPlayed: true })])
    expect(r.game.id).toBe('own')
    expect([r.perspective.userScore, r.perspective.opponentScore]).toEqual([52, 14])
    expect(r.isPlayed).toBe(true)
  })

  it('does not show a stray result on a game that has not been played', () => {
    const r = row([game('own', 56, null, null, { isPlayed: false }), game('weekly', 18, 41, 7, { isPlayed: true })])
    expect(r.game.id).toBe('own')
    expect(r.isPlayed).toBeFalsy()
  })

  it('still prefers the finished copy of the same matchup', () => {
    const r = row([game('own', 56, 0, 0, { isPlayed: false }), game('weekly', 56, 52, 14, { isPlayed: true })])
    expect(r.game.id).toBe('weekly')
  })

  it('still shows the only game on file when the schedule names another opponent', () => {
    const r = row([game('replaced', 18, 41, 7, { isPlayed: true })])
    expect(r.game.id).toBe('replaced')
  })

  it('follows a link to the right opponent when the linked game is another matchup', () => {
    const r = row([game('own', 18, 41, 7, { isPlayed: true }), game('real', 56, 52, 14, { isPlayed: true })])
    expect(r.game.id).toBe('real')
  })
})
