import { describe, it, expect } from 'vitest'
import { findDuplicateGames } from '../duplicateGames'
import { undoIdClashes, winnerTidByScore } from '../cfpRepair'

const g = (id, over = {}) => ({ id, year: 2027, week: 5, gameType: 'regular', team1Tid: 57, team2Tid: 79, team1Score: 31, team2Score: 28, ...over })
const unplayed = { team1Score: null, team2Score: null }
const find = (...games) => findDuplicateGames(games, { teams: {} }).map(x => x.id)

describe('findDuplicateGames', () => {
  it('finds the emptier copy of a game stored twice, either way round', () => {
    expect(find(g('a'), g('b', { team1Tid: 79, team2Tid: 57, ...unplayed }))).toEqual(['b'])
    expect(find(g('a', unplayed), g('b'))).toEqual(['a'])
    expect(find(g('a'), g('b', { boxScore: { byTid: { 57: {} } } }))).toEqual(['a'])
  })

  it('keeps an unplayed rematch of a regular-season game', () => {
    expect(find(g('reg'), g('ccg', { week: 'CCG', gameType: 'conference_championship', ...unplayed }))).toEqual([])
    expect(find(g('reg'), g('bowl', { week: 'Bowl', gameType: 'bowl', bowlName: 'Rose Bowl', ...unplayed }))).toEqual([])
    expect(find(g('reg'), g('cfpqf1-2027', { cfpSlot: 'cfpqf1', gameType: 'cfp_quarterfinal', ...unplayed }))).toEqual([])
  })

  it('removes an empty bracket shell but never a second played game in the slot', () => {
    const qf = (id, over) => g(id, { cfpSlot: 'cfpqf1', gameType: 'cfp_quarterfinal', ...over })
    expect(find(qf('real'), qf('shell', { team1Tid: null, team2Tid: null, ...unplayed }))).toEqual(['shell'])
    expect(find(qf('one'), qf('two', { team1Tid: 11, team2Tid: 107 }))).toEqual([])
  })

  it('leaves records with no known teams alone', () => {
    const unknown = { team1Tid: null, team2Tid: null }
    expect(find(g('a', unknown), g('b', unknown))).toEqual([])
  })
})

describe('Repair CFP helpers', () => {
  it('names the winner from the scores, and nobody for an unplayed game', () => {
    expect(winnerTidByScore(g('a', { team1: 'OSU', team2: 'MICH' }))).toBe(57)
    expect(winnerTidByScore(g('a', { team1Score: 0, team2Score: 0 }))).toBeNull()
    expect(winnerTidByScore(g('a', { team1Score: undefined, team2Score: undefined }))).toBeNull()
  })

  it('allows a swap of slots but not two games with one id', () => {
    const slot = (id, cfpSlot) => ({ id, cfpSlot, cfpRound: 'quarterfinal' })
    const before = [slot('qf1', 'cfpqf1'), slot('qf2', 'cfpqf2'), slot('qf3', 'cfpqf3')]
    const swapped = [slot('qf2', 'cfpqf2'), slot('qf1', 'cfpqf1'), before[2]]
    expect(undoIdClashes(before, swapped)).toEqual({ games: swapped, undone: 0 })
    expect(undoIdClashes(before, [before[0], slot('qf1', 'cfpqf1'), before[2]])).toEqual({ games: before, undone: 1 })
    // Undoing one move can expose another clash.
    const chain = [slot('qf2', 'cfpqf2'), slot('qf3', 'cfpqf3'), before[2]]
    expect(undoIdClashes(before, chain)).toEqual({ games: before, undone: 2 })
  })
})
