import { describe, it, expect } from 'vitest'
import { didCoachSwitchTeams } from '../coachModel'

describe('didCoachSwitchTeams', () => {
  const coach = (cid, uid, seasons) => ({ cid, controlledBy: uid, byYear: Object.fromEntries(Object.entries(seasons).map(([y, tid]) => [y, { teamTid: tid }])) })
  // 2030 just ended. The owner stays at 10 with one coach and moves the other
  // from 20 to 30; the member stays at 40.
  const dynasty = {
    userId: 'owner', currentYear: 2030,
    coachTeamByYear: { 2030: { tid: 10 } },
    memberTeams: { owner: [10, 30], member: [40] },
    coaches: { a: coach('a', 'owner', { 2030: 10 }), b: coach('b', 'owner', { 2030: 20, 2031: 30 }), c: coach('c', 'member', { 2030: 40 }) },
  }

  it("goes by each coach's own seasons, before and after the year flip", () => {
    for (const currentYear of [2030, 2031]) {
      const d = { ...dynasty, currentYear }
      expect(didCoachSwitchTeams(d, 'owner', 10, 2030)).toBe(false)
      expect(didCoachSwitchTeams(d, 'owner', 30, 2030)).toBe(true)
      expect(didCoachSwitchTeams(d, 'member', 40, 2030)).toBe(false)
    }
  })

  it('falls back to the season record for a dynasty without coaches', () => {
    const d = { currentYear: 2030, coachTeamByYear: { 2030: { team: 'OSU' } }, teams: { 70: { abbr: 'OSU' }, 71: { abbr: 'XYZ' } } }
    expect(didCoachSwitchTeams(d, undefined, 70, 2030)).toBe(false)
    expect(didCoachSwitchTeams(d, undefined, 71, 2030)).toBe(true)
    expect(didCoachSwitchTeams(d, undefined, 71, 2029)).toBe(false)
  })

  it("never judges a member by the owner's record", () => {
    expect(didCoachSwitchTeams({ ...dynasty, coaches: {} }, 'member', 40, 2030)).toBe(false)
  })
})
