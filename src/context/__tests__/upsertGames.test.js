import { describe, it, expect } from 'vitest'
import { upsertGames } from '../DynastyContext'

describe('upsertGames', () => {
  const games = [{ id: 'a', year: 2030 }, { id: 'b', year: 2033, team1Score: null }, { id: 7, year: 2033 }]

  it('replaces games by id, adds new ones and keeps the rest', () => {
    const out = upsertGames(games, [{ id: 'b', year: 2033, team1Score: 28 }, { id: 'c', year: 2033 }])
    expect(out.map((g) => g.id)).toEqual(['a', 'b', 7, 'c'])
    expect(out[1].team1Score).toBe(28)
    expect(out[0]).toBe(games[0])
  })
  it('never drops a game, whatever was saved', () => {
    expect(upsertGames(games, [])).toEqual(games)
    expect(upsertGames(games, undefined)).toEqual(games)
    expect(upsertGames(undefined, [{ id: 'c' }])).toEqual([{ id: 'c' }])
  })
  it('matches a numeric id with the same id as text', () => {
    expect(upsertGames(games, [{ id: '7', year: 2033, team1Score: 3 }])).toHaveLength(3)
  })
})
