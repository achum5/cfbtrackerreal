import { describe, it, expect } from 'vitest'
import { mergeEdit } from '../mergeEdit'

const before = {
  currentWeek: 3,
  games: [{ id: 'a', s: 1 }, { id: 'b', s: 1 }],
  teams: { 1: { name: 'A', byYear: { 2027: { rank: 5 } } }, 2: { name: 'B' } },
  tags: ['x'],
}

describe('mergeEdit', () => {
  it('keeps what only the other tab changed, added or removed', () => {
    const theirs = {
      currentWeek: 4,
      games: [{ id: 'b', s: 2 }, { id: 'c', s: 3 }],
      teams: { 1: { name: 'A', byYear: { 2027: { rank: 1 } } }, 2: { name: 'B' }, 3: { name: 'C' } },
      tags: ['x', 'y'],
    }
    expect(mergeEdit(theirs, before, structuredClone(before))).toEqual(theirs)
  })

  it('applies what this tab changed, added or removed', () => {
    const mine = {
      games: [{ id: 'a', s: 9 }, { id: 'd', s: 4 }],
      teams: { 1: { name: 'A2', byYear: { 2027: { rank: 5 } } } },
    }
    const theirs = { ...before, games: [...before.games, { id: 'c', s: 3 }], teams: { ...before.teams, 1: { name: 'A', byYear: { 2027: { rank: 1 } } } } }
    expect(mergeEdit(theirs, before, mine)).toEqual({
      games: [{ id: 'a', s: 9 }, { id: 'c', s: 3 }, { id: 'd', s: 4 }],
      teams: { 1: { name: 'A2', byYear: { 2027: { rank: 1 } } } },
    })
  })

  it('this tab wins when both changed the same value, or a list has no ids', () => {
    const theirs = { ...before, currentWeek: 5, tags: ['y'] }
    expect(mergeEdit(theirs, before, { currentWeek: 4, tags: ['z'] })).toEqual({ currentWeek: 4, tags: ['z'] })
  })

  it('joins two maps made where there was none', () => {
    const made = (year, v) => ({ awardsByYear: { [year]: v } })
    expect(mergeEdit(made(2026, 'x'), {}, made(2027, 'y'))).toEqual({ awardsByYear: { 2026: 'x', 2027: 'y' } })
  })

  it('leaves writes to one nested spot alone', () => {
    expect(mergeEdit(before, before, { 'teams.1.name': 'Z' })).toEqual({ 'teams.1.name': 'Z' })
  })
})
