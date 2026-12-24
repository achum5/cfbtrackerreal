import { describe, it, expect } from 'vitest'
import { buildConferenceChampionshipUpdate, getConferenceChampionshipData, getDynastyOwnTid } from '../DynastyContext'

// The dynasty's own team is 10; its owner coaches 20 as well.
const coach = (tid) => ({ controlledBy: 'u', byYear: { 2030: { teamTid: tid } } })
const dynasty = (over = {}) => ({
  userId: 'u',
  coaches: { b: coach(20), a: coach(10) },
  currentYear: 2030,
  currentTid: 10,
  coachTeamByYear: { 2030: { tid: 10 } },
  teams: {
    10: { abbr: 'AAA', name: 'Alpha', byYear: { 2030: { wins: 9 } } },
    20: { abbr: 'BBB', name: 'Beta', byYear: { 2030: { wins: 4 } } },
  },
  ...over,
})
const answer = (d, tid, patch) => ({ ...d, ...buildConferenceChampionshipUpdate(d, tid, 2030, patch) })

describe('conference championship answers', () => {
  it('can be cleared after they were given', () => {
    let d = answer(dynasty(), 10, { madeChampionship: true })
    d = answer(d, 10, { opponentTid: 20, opponent: 'BBB' })
    expect(getConferenceChampionshipData(d, 10, 2030)).toEqual({ madeChampionship: true, opponentTid: 20, opponent: 'BBB' })
    d = answer(d, 10, { madeChampionship: null, opponentTid: null, opponent: null })
    expect(getConferenceChampionshipData(d, 10, 2030).madeChampionship).toBeNull()
    expect(d.conferenceChampionshipDataByYear[2030].madeChampionship).toBeNull()
  })
  it('keeps the other answers and the rest of the team season', () => {
    const d0 = dynasty()
    const d = answer(answer(d0, 10, { pendingFiring: 'oc' }), 10, { madeChampionship: false })
    expect(getConferenceChampionshipData(d, 10, 2030)).toEqual({ pendingFiring: 'oc', madeChampionship: false })
    expect(d.teams[10].byYear[2030].wins).toBe(9)
    expect(d0.teams[10].byYear[2030]).toEqual({ wins: 9 })
  })
  it("keeps a second team's answers apart from the dynasty's own team", () => {
    let d = answer(dynasty(), 10, { madeChampionship: true, pendingFiring: 'none' })
    // Viewing the second team moves currentTid to it.
    d = answer({ ...d, currentTid: 20 }, 20, { madeChampionship: false, pendingFiring: 'oc' })
    expect(getConferenceChampionshipData(d, 10, 2030)).toEqual({ madeChampionship: true, pendingFiring: 'none' })
    expect(getConferenceChampionshipData(d, 20, 2030)).toEqual({ madeChampionship: false, pendingFiring: 'oc' })
    expect(d.conferenceChampionshipDataByYear[2030].pendingFiring).toBe('none')
  })
  it("reads an older season-wide answer as the dynasty's own team's only", () => {
    const d = dynasty({ conferenceChampionshipDataByYear: { 2030: { madeChampionship: true } } })
    expect(getConferenceChampionshipData(d, 10, 2030)).toEqual({ madeChampionship: true })
    expect(getConferenceChampionshipData(d, 'AAA', 2030)).toEqual({ madeChampionship: true })
    expect(getConferenceChampionshipData(d, 20, 2030)).toBeNull()
  })
  it("goes by the coach when an old save's season record names another team, or there is no coach", () => {
    const wrong = dynasty({ coaches: { a: coach(10) }, coachTeamByYear: { 2030: { tid: 33 } } })
    for (const d of [wrong, { ...wrong, coaches: undefined }, { ...wrong, userId: null }]) {
      const saved = answer(d, 10, { pendingFiring: 'oc' })
      expect(saved.conferenceChampionshipDataByYear[2030].pendingFiring).toBe('oc')
      expect(getConferenceChampionshipData(saved, getDynastyOwnTid(saved, 2030), 2030).pendingFiring).toBe('oc')
    }
  })
})
