import { describe, it, expect } from 'vitest'
import { processBoxScoreSave, removeGameStats, withSeasonStats } from '../DynastyContext'

const box = (tid, playerName, { carries = 10, yards = 100, long = 20 } = {}) =>
  ({ byTid: { [tid]: { rushing: [{ playerName, carries, yards, tD: 1, long, fumbles: 0 }] } } })
const back = (over) => ({ pid: 1, name: 'Joe Back', position: 'HB', teamsByYear: { 2026: 10 }, ...over })
const game = (id, boxScore, over) => ({ id, year: 2026, team1Tid: 10, team2Tid: 20, team1Score: 7, team2Score: 0, boxScore, ...over })
const saved = (players, g) => {
  const { updatedPlayers, statsContributed } = processBoxScoreSave(players, g.boxScore, null, 2026, [g])
  return { players: updatedPlayers, game: { ...g, statsContributed } }
}
const rushing = (players, i = 0) => players[i].statsByYear?.[2026]?.rushing

describe('removeGameStats', () => {
  it("subtracts the season's only box score", () => {
    const { players, game: g } = saved([back()], game('g1', box(10, 'Joe Back')))
    const out = removeGameStats(players, [g], [])
    expect(rushing(out)).toMatchObject({ car: 0, yds: 0, lng: 0 })
    expect(out[0].statsByYear[2026].gamesPlayed).toBe(0)
  })

  it('leaves a player who was added after the game was saved', () => {
    const { game: g } = saved([], game('g1', box(10, 'Joe Back')))
    const added = [back(), back({ pid: 2, statsByYear: { 2026: { gamesPlayed: 1, rushing: { car: 4, yds: 11, td: 0 } } } })]
    expect(removeGameStats(added, [g], [])).toEqual(added)
  })

  it("only touches a CPU game's players when their season contains it", () => {
    // No statsContributed: a CPU game's box score isn't added to the totals.
    const cpu = game('g1', box(10, 'Joe Back'))
    const never = [back({ statsByYear: { 2026: { gamesPlayed: 1, rushing: { car: 5, yds: 30, td: 0 } } } })]
    expect(removeGameStats(never, [cpu], [])).toEqual(never)
    const counted = [back({ statsByYear: { 2026: { gamesPlayed: 1, rushing: { car: 10, yds: 100, td: 1, lng: 20 } } } })]
    expect(rushing(removeGameStats(counted, [cpu], [])).yds).toBe(0)
  })
})

describe('season longs when a box score is edited', () => {
  const resave = (stored, before, after) => {
    const old = saved([back()], game('g1', box(10, 'Joe Back', { long: before }))).game
    const players = [back({ statsByYear: { 2026: { gamesPlayed: 1, rushing: { car: 10, yds: 100, td: 1, lng: stored } } } })]
    const next = game('g1', box(10, 'Joe Back', { long: after }))
    return rushing(processBoxScoreSave(players, next.boxScore, old, 2026, [next]).updatedPlayers).lng
  }
  it('drops a long that came from this game', () => expect(resave(80, 80, 18)).toBe(18))
  it('keeps a longer one entered for the season', () => expect(resave(75, 20, 18)).toBe(75))
})

describe('withSeasonStats', () => {
  const entered = back({ statsByYear: { 2026: { gamesPlayed: 13, rushing: { car: 250, yds: 1400, td: 15, lng: 77 } } } })
  it('shows a season entered by hand when some games have no box score', () => {
    const games = [game('g1', box(10, 'Joe Back')), game('g2', undefined)]
    const [p] = withSeasonStats([entered], games, 2026)
    expect(p.statsByYear[2026]).toMatchObject({ gamesPlayed: 13, rushing: { yds: 1400 } })
  })
  it('shows the box scores when they are ahead of the saved totals', () => {
    const stale = back({ statsByYear: { 2026: { gamesPlayed: 0, rushing: { car: 1, yds: 3 } } } })
    const [p] = withSeasonStats([stale], [game('g1', box(10, 'Joe Back')), game('g2', undefined)], 2026)
    expect(p.statsByYear[2026]).toMatchObject({ gamesPlayed: 1, rushing: { yds: 100 } })
  })
  it('uses the box scores alone when every game has one', () => {
    const [p] = withSeasonStats([entered], [game('g1', box(10, 'Joe Back'))], 2026)
    expect(p.statsByYear[2026].rushing.yds).toBe(100)
  })
})
