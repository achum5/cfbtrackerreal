import { describe, it, expect } from 'vitest'
import { applyPoll } from '../cfb27SaveSync'

const teams = {
  1: { byYear: { 2026: { rankByWeek: { 3: 10, 105: 7 } } } },
  2: { byYear: { 2026: { rankByWeek: { 3: 4 } } } },
  3: {},
}

describe('applyPoll', () => {
  it('writes the new ranks and keeps every other slot', () => {
    const out = applyPoll(teams, teams, 'rankByWeek', 2026, 4, [{ tid: 1, rank: 5 }, { tid: 3, rank: 6 }])
    expect(out[1].byYear[2026].rankByWeek).toEqual({ 3: 10, 4: 5, 105: 7 })
    expect(out[3].byYear[2026].rankByWeek).toEqual({ 4: 6 })
    expect(out[2]).toBe(teams[2])
  })

  it('unranks a team that held a number in that slot and is no longer in the poll', () => {
    const out = applyPoll(teams, teams, 'rankByWeek', 2026, 3, [{ tid: 1, rank: 4 }])
    expect(out[1].byYear[2026].rankByWeek[3]).toBe(4)
    expect(out[2].byYear[2026].rankByWeek[3]).toBeNull()
  })

  it('sees who held a number when the teams being written carry no polls', () => {
    const bare = { 1: { byYear: { 2026: {} } }, 2: { byYear: {} } }
    const out = applyPoll(bare, teams, 'rankByWeek', 2026, 3, [{ tid: 1, rank: 4 }])
    expect(out[2].byYear[2026].rankByWeek).toEqual({ 3: null })
  })

  it('leaves everything alone when the save has no poll', () => {
    expect(applyPoll(teams, teams, 'rankByWeek', 2026, 3, [])).toBe(teams)
  })
})
