import { describe, it, expect } from 'vitest'
import { savedStandingsAreFuller, isConfRecordUnknown } from '../savedStandings'

const rows = [{ tid: 1, rank: 1, wins: 10, losses: 3 }, { tid: 2, rank: 2, wins: 11, losses: 2 }, { tid: 3, wins: 0, losses: 0 }]
const logged = (byTid) => (row) => byTid[row.tid] || { wins: 0, losses: 0 }

describe('entered conference standings', () => {
  it('decide the order when only some of the games are logged', () => {
    expect(savedStandingsAreFuller(rows, logged({ 1: { wins: 1, losses: 0 } }))).toBe(true)
  })
  it('give way once the games are logged, or when nothing was entered', () => {
    expect(savedStandingsAreFuller(rows, logged({ 1: { wins: 10, losses: 3 }, 2: { wins: 11, losses: 2 } }))).toBe(false)
    expect(savedStandingsAreFuller([{ tid: 1, wins: 0, losses: 0 }], logged({}))).toBe(false)
    expect(savedStandingsAreFuller([], logged({}))).toBe(false)
  })
  it('leave the conference record unknown, unless it was logged or stored', () => {
    expect(isConfRecordUnknown({ wins: 10, losses: 3, confWins: 0, confLosses: 0 }, { wins: 1, losses: 0 })).toBe(true)
    expect(isConfRecordUnknown({ wins: 10, losses: 3, confWins: 6, confLosses: 2 }, { wins: 1, losses: 0 })).toBe(false)
    expect(isConfRecordUnknown({ wins: 2, losses: 0, confWins: 0, confLosses: 0 }, { wins: 2, losses: 0 })).toBe(false)
  })
})
