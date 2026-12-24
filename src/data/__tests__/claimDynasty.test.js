import { describe, it, expect } from 'vitest'
import { claimDynasty } from '../leagueModel'

const league = (over = {}) => ({
  userId: 'OLD', editors: ['OLD', 'FRIEND'], coCommishes: ['FRIEND'], currentYear: 2027, currentTid: 57,
  memberTeams: { OLD: [57], FRIEND: [79] },
  memberLabels: { OLD: 'Coach Old', FRIEND: 'Coach Friend' },
  memberTeamHistory: { OLD: { 2026: [57] }, FRIEND: { 2026: [79] } },
  coachTeamByYear: { 2026: { tid: 57 }, 2027: { tid: 57 } },
  coaches: {
    a: { cid: 'a', controlledBy: 'OLD', byYear: { 2026: { teamTid: 57 }, 2027: { teamTid: 57 } } },
    b: { cid: 'b', controlledBy: 'FRIEND', byYear: { 2027: { teamTid: 79, role: 'HC' } } },
    npc: { cid: 'npc', controlledBy: null, byYear: {} },
  },
  ...over,
})

describe('claimDynasty', () => {
  it("someone new takes the old owner's place, and nobody else has access", () => {
    const d = claimDynasty(league(), 'ME')
    expect(d).toMatchObject({ userId: 'ME', editors: ['ME'] })
    expect(d).not.toHaveProperty('coCommishes')
    expect(d.memberTeams).toEqual({ ME: [57], FRIEND: [79] })
    expect(d.memberLabels).toEqual({ ME: 'Coach Old', FRIEND: 'Coach Friend' })
    expect(Object.values(d.coaches).map(c => c.controlledBy)).toEqual(['ME', 'FRIEND', null])
    expect(d.coachTeamByYear).toEqual(league().coachTeamByYear)
  })

  it('the owner importing their own backup keeps everything', () => {
    const { coCommishes: _c, ...rest } = league()
    expect(claimDynasty(league(), 'OLD')).toEqual({ ...rest, editors: ['OLD'] })
  })

  it('a member of that league keeps their own team', () => {
    const d = claimDynasty(league(), 'FRIEND')
    expect(d).toMatchObject({ userId: 'FRIEND', editors: ['FRIEND'], memberTeams: league().memberTeams, coaches: league().coaches })
    expect(d.coachTeamByYear).toEqual({ 2026: { tid: 79, position: 'HC' }, 2027: { tid: 79, position: 'HC' } })
  })

  it('works out the owner of a share link, which leaves the ids of people out', () => {
    const { userId: _u, editors: _e, memberTeams: _m, ...shared } = league()
    const d = claimDynasty(shared, 'ME')
    expect(d.coaches.a.controlledBy).toBe('ME')
    expect(d.coaches.b.controlledBy).toBe('FRIEND')
  })

  it('signed out it stays with the old owner until somebody signs in', () => {
    expect(claimDynasty(league(), undefined)).toMatchObject({ userId: 'OLD', editors: ['OLD'], memberTeams: league().memberTeams })
    expect(claimDynasty({ teams: {} }, undefined)).toEqual({ teams: {}, userId: null, editors: [] })
    expect(claimDynasty({ teams: {} }, 'ME')).toEqual({ teams: {}, userId: 'ME', editors: ['ME'] })
  })

  it('claiming twice changes nothing more', () => {
    const once = claimDynasty(league(), 'ME')
    expect(claimDynasty(once, 'ME')).toEqual(once)
  })
})
