import { describe, it, expect } from 'vitest'
import { createOrUpdateCFPGameShells, propagateCFPWinner, rebuildCFPBracket } from '../DynastyContext'

const YEAR = 2030
const seeds = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 101 + i])) // seed n -> tid 100 + n
const shells = () => createOrUpdateCFPGameShells([], seeds, YEAR)
const enter = (games, slot, a, b, sa, sb) => games.map(g => (g.cfpSlot === slot
  ? { ...g, team1Tid: a && 100 + a, team2Tid: b && 100 + b, team1Score: sa, team2Score: sb } : g))
const enterAndAdvance = (games, slot, ...rest) => {
  const next = enter(games, slot, ...rest)
  return propagateCFPWinner(next, next.find(g => g.cfpSlot === slot))
}
const slot = (games, id) => {
  const g = games.find(x => x.cfpSlot === id)
  return [g.team1Tid && g.team1Tid - 100, g.team2Tid && g.team2Tid - 100, g.team1Score, g.team2Score]
}

describe('rebuildCFPBracket', () => {
  it('returns the same games when nothing is missing', () => {
    const games = shells()
    expect(rebuildCFPBracket(games, seeds, YEAR)).toBe(games)
  })

  it('leaves scored games with their own teams while it fills in the rest', () => {
    let games = shells()
    // Entered lower seed first, and a quarterfinal entered first-round winner first.
    games = enterAndAdvance(games, 'cfpfr1', 12, 5, 31, 10)
    games = enter(games, 'cfpqf1', 8, 1, 14, 35)
    const out = rebuildCFPBracket(games.filter(g => g.cfpSlot !== 'cfpfr2'), seeds, YEAR)
    expect(slot(out, 'cfpfr1')).toEqual([12, 5, 31, 10])
    expect(slot(out, 'cfpqf2')).toEqual([4, 12, null, null])
    expect(slot(out, 'cfpqf1')).toEqual([8, 1, 14, 35])
    expect(slot(out, 'cfpfr2')).toEqual([8, 9, null, null])
    expect(slot(out, 'cfpsf1')[0]).toBe(1) // the quarterfinal winner moved on
  })

  it('rebuilds an unplayed quarterfinal that has its bye seed on both sides', () => {
    let games = enterAndAdvance(shells(), 'cfpfr2', 8, 9, 20, 27)
    games = enter(games, 'cfpqf1', 1, 1, null, null)
    expect(slot(rebuildCFPBracket(games, seeds, YEAR), 'cfpqf1')).toEqual([1, 9, null, null])
    const scored = enter(games, 'cfpqf1', 1, 1, 14, 35)
    expect(slot(rebuildCFPBracket(scored, seeds, YEAR), 'cfpqf1')).toEqual([1, 1, 14, 35])
  })

  it('follows changed seeds until a game has scores', () => {
    const swapped = { ...seeds, 1: seeds[2], 2: seeds[1] }
    const games = enter(shells(), 'cfpqf4', 2, 7, 21, 20)
    const out = createOrUpdateCFPGameShells(games, swapped, YEAR)
    expect(slot(out, 'cfpqf1')).toEqual([2, null, null, null])
    expect(slot(out, 'cfpqf4')).toEqual([2, 7, 21, 20])
  })
})

describe('propagateCFPWinner — next game saved in the other order', () => {
  it('swaps in the corrected first-round winner and keeps the bye seed', () => {
    const games = enter(shells(), 'cfpqf1', 8, 1, null, null)
    expect(slot(enterAndAdvance(games, 'cfpfr2', 8, 9, 20, 27), 'cfpqf1')).toEqual([9, 1, null, null])
    expect(slot(enterAndAdvance(games, 'cfpfr2', 8, 9, 27, 20), 'cfpqf1')).toEqual([8, 1, null, null])
  })

  it('does the same for a semifinal', () => {
    let games = enter(shells(), 'cfpqf2', 4, 5, 30, 3)
    games = enter(games, 'cfpsf1', 4, 1, null, null)
    expect(slot(enterAndAdvance(games, 'cfpqf1', 1, 8, 10, 24), 'cfpsf1')).toEqual([4, 8, null, null])
  })

  it('fills an empty bracket in the usual order', () => {
    let games = shells()
    games = enterAndAdvance(games, 'cfpfr2', 8, 9, 30, 3)
    games = enterAndAdvance(games, 'cfpqf1', 1, 8, 30, 3)
    games = enterAndAdvance(games, 'cfpqf2', 4, 5, 3, 30)
    games = enterAndAdvance(games, 'cfpsf1', 1, 5, 30, 3)
    expect(slot(games, 'cfpqf1')).toEqual([1, 8, 30, 3])
    expect(slot(games, 'cfpsf1')).toEqual([1, 5, 30, 3])
    expect(slot(games, 'cfpnc')).toEqual([1, null, null, null])
  })
})
