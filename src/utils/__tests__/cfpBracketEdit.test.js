import { describe, it, expect } from 'vitest'
import { findSlotGameIndex, resolveSlotSides, seedsFromBracketGames } from '../cfpBracketEdit'

const game = (team1Tid, team2Tid, team1Score = null, team2Score = null) => ({ team1Tid, team2Tid, team1Score, team2Score })
const won = (team, out) => ({ team, out })
const BYE = 1

describe('findSlotGameIndex', () => {
  it("finds this season's game, never another season's game in the same slot", () => {
    const games = [{ id: 'cfpfr1-2029', cfpSlot: 'cfpfr1', year: 2029 }, { id: 'cfpfr1-2030', cfpSlot: 'cfpfr1', year: 2030 }]
    expect(findSlotGameIndex(games, 'cfpfr1', 2030)).toBe(1)
    expect(findSlotGameIndex(games, 'cfpfr1', 2031)).toBe(-1)
    expect(findSlotGameIndex([games[0], { id: 'old', cfpSlot: 'cfpfr1', year: '2030' }], 'cfpfr1', 2030)).toBe(1)
  })
})

describe('resolveSlotSides', () => {
  it('puts the first-round winner across from the bye seed, whichever side it is saved on', () => {
    expect(resolveSlotSides(game(BYE, null), [won(8, 9), { team: BYE }])).toEqual([BYE, 8])
    expect(resolveSlotSides(game(null, BYE), [won(8, 9), { team: BYE }])).toEqual([8, BYE])
    expect(resolveSlotSides(game(BYE, null), [null, { team: BYE }])).toEqual([BYE, null])
    expect(resolveSlotSides(null, [won(8, 9), { team: BYE }])).toEqual([8, BYE])
  })

  it('fills a semifinal saved in the opposite order to the bracket drawing', () => {
    expect(resolveSlotSides(game(BYE, null), [won(4, 5), won(BYE, 8)])).toEqual([BYE, 4])
  })

  it('replaces a knocked-out team, and rebuilds the same team twice, while the game is unplayed', () => {
    expect(resolveSlotSides(game(BYE, 9), [won(8, 9), { team: BYE }])).toEqual([BYE, 8])
    expect(resolveSlotSides(game(BYE, BYE, 0, 0), [won(8, 9), { team: BYE }])).toEqual([8, BYE])
  })

  it('never changes the teams of a game with a result', () => {
    expect(resolveSlotSides(game(BYE, 9, 20, 27), [won(8, 9), { team: BYE }])).toEqual([BYE, 9])
    expect(resolveSlotSides(game(BYE, BYE, 14, 35), [won(8, 9), { team: BYE }])).toEqual([BYE, BYE])
  })

  it('uses what the user picked, an emptied side included', () => {
    expect(resolveSlotSides(game(BYE, 8), [won(8, 9), { team: BYE }], [undefined, 12])).toEqual([BYE, 12])
    expect(resolveSlotSides(game(BYE, 8), [won(8, 9), { team: BYE }], [undefined, null])).toEqual([BYE, null])
    expect(resolveSlotSides(null, [won(8, 9), { team: BYE }], [BYE])).toEqual([BYE, 8])
  })
})

describe('seedsFromBracketGames', () => {
  it('reads each seed from its own slot, whichever side the bye seed is on', () => {
    const at = (cfpSlot, team1Tid, team2Tid, over) => ({ cfpSlot, year: 2030, team1Tid, team2Tid, ...over })
    const seeds = seedsFromBracketGames([
      at('cfpqf1', 108, 101), at('cfpqf2', 104, null),
      at('cfpfr1', 105, 112), at('cfpfr2', 109, 108, { homeTeamTid: 108 }), at('cfpfr3', 106, 111), at('cfpfr4', 107, 110),
      at('cfpqf3', 55, 56, { year: 2029 }),
    ], 2030)
    expect(seeds.map((s) => [s.seed, s.tid])).toEqual([1, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => [n, 100 + n]))
  })

  it('has nothing to say without bracket games', () => {
    expect(seedsFromBracketGames([{ id: 'r', year: 2030, week: 1 }], 2030)).toBeNull()
  })
})
