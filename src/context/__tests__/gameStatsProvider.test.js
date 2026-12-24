import { describe, it, expect, vi } from 'vitest'
vi.mock('../../services/storage', async () => (await import('./providerHarness.js')).storageMock)
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: null, isPremium: false, subscription: null }) }))
vi.mock('../../components/ui/Toast', async () => (await import('./providerHarness.js')).toastMock)
import { mountProvider, stubBrowser, store } from './providerHarness.js'
import { DynastyProvider } from '../DynastyContext'

stubBrowser()

const box = (tid, playerName, yards) => ({ byTid: { [tid]: { rushing: [{ playerName, carries: 10, yards, tD: 1, long: 20, fumbles: 0 }] } } })
const line = (yds) => ({ car: 10, yds, td: 1, lng: 20, fum: 0 })
const game = (id, week, yards) => ({
  id, year: 2026, week, team1Tid: 10, team2Tid: 20, team1Score: 7, team2Score: 0,
  boxScore: box(10, 'Joe Back', yards), statsContributed: { 'joe back': { _hadStats: true, rushing: line(yards) } },
})
const back = (rushing, gamesPlayed) => ({ pid: 1, name: 'Joe Back', position: 'HB', teamsByYear: { 2026: 10 }, statsByYear: { 2026: { gamesPlayed, rushing } } })
const dynasty = (over) => ({
  id: '1', storageType: 'local', currentYear: 2026, startYear: 2025, currentWeek: 2, currentPhase: 'regular_season', currentTid: 10,
  teams: { 10: { tid: 10, abbr: 'AAA', name: 'Alpha', userId: 'currentUser', byYear: {} }, 20: { tid: 20, abbr: 'BBB', name: 'Beta', byYear: {} } },
  players: [back({ car: 20, yds: 250, td: 2, lng: 20, fum: 0 }, 2)],
  games: [game('g1', 1, 100), game('g2', 2, 150)],
  ...over,
})

describe('season totals follow the games that are left', () => {
  it('deleting a game takes its stats out', async () => {
    const app = mountProvider(DynastyProvider, dynasty())
    await app.render().deleteGame('1', 'g2')
    expect(app.current().games.map(g => g.id)).toEqual(['g1'])
    expect(app.current().players[0].statsByYear[2026]).toMatchObject({ gamesPlayed: 1, rushing: { car: 10, yds: 100 } })
    expect(store.dynasties[0].players[0].statsByYear[2026].rushing.yds).toBe(100)
  })

  it('going back a week takes the removed game out', async () => {
    const app = mountProvider(DynastyProvider, dynasty())
    await app.render().revertWeek('1')
    expect(app.current().currentWeek).toBe(1)
    expect(app.current().players[0].statsByYear[2026].rushing.yds).toBe(100)
  })

  it('going back a week keeps season totals that were entered by hand', async () => {
    const players = [
      back({ car: 250, yds: 1400, td: 15, lng: 77 }, 13),
      { pid: 2, name: 'Joe Wide', position: 'WR', teamsByYear: { 2026: 10 }, statsByYear: { 2026: { gamesPlayed: 13, receiving: { rec: 80, yds: 1100, td: 9 } } } },
    ]
    const app = mountProvider(DynastyProvider, dynasty({ currentPhase: 'postseason', currentWeek: 5, players, games: [game('g1', 1, 100)] }))
    await app.render().revertWeek('1')
    expect(app.current().players).toEqual(players)
  })

  it('going back over the year change puts the roster back', async () => {
    const players = [{ pid: 1, name: 'Joe Back', position: 'HB', year: 'So', team: 10, overall: 80, teamsByYear: { 2026: 10 }, classByYear: { 2026: 'So' }, overallByYear: { 2026: 80 } }]
    const app = mountProvider(DynastyProvider, dynasty({ currentPhase: 'offseason', currentWeek: 5, players }))
    await app.render().advanceWeek('1')
    expect(app.current().players[0].teamsByYear).toEqual({ 2026: 10, 2027: 10 })
    await app.render().revertWeek('1')
    expect(app.current().currentYear).toBe(2026)
    expect(app.current().players[0].teamsByYear).toEqual({ 2026: 10 })
    expect(store.dynasties[0].players[0].classByYear).toEqual({ 2026: 'So' })
  })
})

describe('renaming a player', () => {
  it('does not count his games twice when a box score is saved again', async () => {
    const app = mountProvider(DynastyProvider, dynasty())
    await app.render().updatePlayer('1', { ...dynasty().players[0], name: 'Joey Back' })
    await app.render().addGame('1', { ...app.current().games[1] })
    expect(app.current().games[1].boxScore.byTid[10].rushing[0].playerName).toBe('Joey Back')
    expect(app.current().players[0].statsByYear[2026]).toMatchObject({ gamesPlayed: 2, rushing: { yds: 250 } })
  })

  it('repairs itself on a game whose record still has the old name', async () => {
    const d = dynasty()
    const games = d.games.map(g => ({ ...g, boxScore: box(10, 'Joey Back', g.boxScore.byTid[10].rushing[0].yards) }))
    const app = mountProvider(DynastyProvider, { ...d, games, players: [{ ...d.players[0], name: 'Joey Back' }] })
    await app.render().addGame('1', { ...games[1] })
    expect(app.current().players[0].statsByYear[2026].rushing.yds).toBe(250)
  })
})
