import { describe, it, expect } from 'vitest'
import { backfillBowlGameShell } from '../DynastyContext'

const answer = { eligible: true, bowlGame: 'Sun Bowl', opponentTid: 20 }
const dynasty = (over = {}) => ({
  currentYear: 2030,
  currentTid: 10,
  coachTeamByYear: { 2029: { tid: 5 }, 2030: { tid: 10 } },
  bowlEligibilityDataByYear: { 2030: answer },
  games: [{ id: 'g1', year: 2030, week: 1, team1Tid: 10, team2Tid: 11, team1Score: 21, team2Score: 7 }],
  ...over,
})
const bowl = (over) => ({ id: 'x', year: 2030, isBowlGame: true, bowlName: 'Sun Bowl', team1Tid: 20, team2Tid: 10, team1Score: 30, team2Score: 3, ...over })

describe('backfillBowlGameShell', () => {
  it("adds this season's missing bowl game next to the other games", () => {
    const d = dynasty()
    const { shell, games } = backfillBowlGameShell(d)
    expect(shell).toMatchObject({ year: 2030, bowlName: 'Sun Bowl', team1Tid: 10, team2Tid: 20, team1Score: null })
    expect(games).toEqual([...d.games, shell])
  })
  it('leaves past seasons alone', () => {
    expect(backfillBowlGameShell(dynasty({ bowlEligibilityDataByYear: { 2029: answer } }))).toBeNull()
  })
  it('adds nothing when that bowl, or a bowl for that team, is already there', () => {
    for (const g of [bowl(), bowl({ team2Tid: 12 }), bowl({ bowlName: 'Cure Bowl' })]) {
      expect(backfillBowlGameShell(dynasty({ games: [g] }))).toBeNull()
    }
  })
  it("uses the dynasty's own team while another team is being viewed", () => {
    expect(backfillBowlGameShell(dynasty({ currentTid: 77 })).shell.team1Tid).toBe(10)
    expect(backfillBowlGameShell(dynasty({ currentTid: 77, games: [bowl()] }))).toBeNull()
  })
  it('does nothing until the bowl and the opponent are both known', () => {
    for (const a of [undefined, { eligible: false }, { eligible: true, bowlGame: '' }, { eligible: true, bowlGame: 'Sun Bowl', opponentTid: null }]) {
      expect(backfillBowlGameShell(dynasty({ bowlEligibilityDataByYear: { 2030: a } }))).toBeNull()
    }
    expect(backfillBowlGameShell(null)).toBeNull()
  })
})
