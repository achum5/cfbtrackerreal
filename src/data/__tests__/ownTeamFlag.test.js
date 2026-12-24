import { describe, it, expect } from 'vitest'
import { withOwnTeamFlag } from '../teamRegistry'

const team = (name, userId) => ({ name, ...(userId ? { userId } : {}) })
const flagged = (teams) => Object.keys(teams).filter(t => teams[t].userId === 'currentUser')

describe('withOwnTeamFlag', () => {
  const stored = { currentTid: 1, teamName: 'A', teams: { 1: team('A', 'currentUser'), 2: team('B') } }

  it('puts the flag back on the own team when a save moved or copied it', () => {
    expect(flagged(withOwnTeamFlag({ 1: team('A'), 2: team('B', 'currentUser') }, stored))).toEqual(['1'])
    expect(flagged(withOwnTeamFlag({ 1: team('A', 'currentUser'), 2: team('B', 'currentUser') }, stored))).toEqual(['1'])
  })
  it('repairs a dynasty whose stored flag already drifted', () => {
    const drifted = { ...stored, teams: { 1: team('A'), 2: team('B', 'currentUser') } }
    expect(flagged(withOwnTeamFlag(drifted.teams, drifted))).toEqual(['1'])
  })
  it('trusts the flagged team when currentTid lags behind the team name', () => {
    const lagging = { currentTid: 1, teamName: 'B', teams: { 1: team('A'), 2: team('B', 'currentUser') } }
    expect(withOwnTeamFlag(lagging.teams, lagging)).toBe(lagging.teams)
  })
  it('returns the same object when nothing is off, or the own team is unknown', () => {
    expect(withOwnTeamFlag(stored.teams, stored)).toBe(stored.teams)
    const teams = { 1: team('A'), 2: team('B') }
    expect(withOwnTeamFlag(teams, { teams })).toBe(teams)
    expect(withOwnTeamFlag(teams, null)).toBe(teams)
  })
})
