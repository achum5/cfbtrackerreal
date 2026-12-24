import { describe, it, expect } from 'vitest'
import { findGhostYears, removeRosterYears } from '../ghostYears'

const US = 42
const THEM = 7
const toTid = (v) => (v == null ? null : Number(v))
const find = (players, games = []) => findGhostYears({ players, games, teams: {} }, new Set([US]), toTid)
const P = (over) => ({ pid: 1, name: 'Test Player', ...over })
const left = { type: 'departure', departure: 'transfer_out', toTid: null }

describe('findGhostYears', () => {
  it('finds the seasons carried forward after a departure', () => {
    const p = P({
      teamsByYear: { 2028: US, 2029: US, 2030: US },
      movementByYear: { 2028: { type: 'departure', departure: 'graduated' } },
      statsByYear: { 2029: { gamesPlayed: 0 } },
    })
    expect(find([p])).toEqual([{ pid: 1, name: 'Test Player', years: [2029, 2030] }])
  })

  it('keeps a portal pickup whose only movement is leaving his old school', () => {
    expect(find([P({ teamsByYear: { 2028: THEM, 2029: US, 2030: US }, movementByYear: { 2028: left } })])).toEqual([])
  })

  it('keeps a player who left, played elsewhere and came back', () => {
    expect(find([P({ teamsByYear: { 2027: US, 2028: THEM, 2029: US }, movementByYear: { 2027: left } })])).toEqual([])
  })

  it('keeps a player with a recorded return', () => {
    const p = P({ teamsByYear: { 2028: US, 2029: US }, movementByYear: { 2028: left, 2029: { type: 'arrival', arrival: 'transfer_in' } } })
    expect(find([p])).toEqual([])
  })

  it('keeps a player with stats, an award or a box score line in one of those seasons', () => {
    const base = { teamsByYear: { 2028: US, 2029: US, 2030: US }, movementByYear: { 2028: left } }
    expect(find([P({ ...base, statsByYear: { 2029: { rushing: { yards: 12 } } } })])).toEqual([])
    expect(find([P({ ...base, accolades: [{ year: 2029, award: 'heisman' }] })])).toEqual([])
    const game = { year: 2029, boxScore: { byTid: { [US]: { rushing: [{ playerName: 'test  player', yards: 3 }] } } } }
    expect(find([P(base)], [game])).toEqual([])
    expect(find([P(base)], [{ ...game, year: 2027 }])).toHaveLength(1)
  })
})

it('removeRosterYears only touches the given seasons', () => {
  const p = P({ teamsByYear: { 2028: US, 2029: US }, classByYear: { 2028: 'Sr', 2029: 'Sr' }, overallByYear: { 2028: 80 } })
  expect(removeRosterYears(p, [2029])).toEqual(P({ teamsByYear: { 2028: US }, classByYear: { 2028: 'Sr' }, overallByYear: { 2028: 80 } }))
})
