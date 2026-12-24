import { describe, it, expect } from 'vitest'
import { findMatchingPlayer } from '../playerMatching'

const teams = { 10: { tid: 10, abbr: 'AAA', name: 'Alpha' }, 20: { tid: 20, abbr: 'BBB', name: 'Beta' }, 30: { tid: 30, abbr: 'CCC', name: 'Gamma' } }
const player = (pid, teamsByYear) => ({ pid, name: 'Chris Smith', teamsByYear })
const match = (players, team, year = 2026) => {
  const found = findMatchingPlayer('Chris Smith', team, year, players, teams)
  return [found.player?.pid ?? null, found.matchType]
}

describe('matching a name when several players share it', () => {
  const elsewhere = player(1, { 2026: 20 })
  const here = player(2, { 2026: 10 })

  it('links the one on that team, whatever the order', () => {
    expect(match([elsewhere, here], 10)).toEqual([2, 'exact'])
    expect(match([here, elsewhere], 10)).toEqual([2, 'exact'])
  })
  it('prefers the one on that team that season', () => {
    expect(match([player(1, { 2025: 10, 2026: 20 }), here], 10)).toEqual([2, 'exact'])
  })
  it('still asks about a transfer when nobody is on that team', () => {
    expect(match([elsewhere, here], 30)).toEqual([1, 'transfer'])
  })
  it('treats a player from long ago as a different person', () => {
    expect(match([player(1, { 2015: 10 })], 10)).toEqual([null, 'new'])
  })
})
