import { describe, it, expect } from 'vitest'
import { renamePlayerReferences } from '../playerRename'

const rows = (name) => ({ rushing: [{ playerName: name, yards: 100 }], passing: [] })
const player = (pid, name, tid) => ({ pid, name, teamsByYear: { 2026: tid } })
const teams = { 10: { tid: 10, abbr: 'AAA', name: 'Alpha' }, 20: { tid: 20, abbr: 'BBB', name: 'Beta' } }
const renamed = player(1, 'Johnny Smith', 10)

describe('renamePlayerReferences', () => {
  it('follows the player through games and honors when nobody shares his name', () => {
    const dynasty = {
      teams,
      players: [player(1, 'John Smith', 10)],
      games: [
        { id: 'g1', year: 2025, team1Tid: 30, team2Tid: 40, conferencePOW: 'John Smith', boxScore: { byTid: { 30: rows('John Smith') }, scoringSummary: [{ scorer: 'John Smith', passer: 'Al Pass' }] } },
        { id: 'g2', year: 2026, team1Tid: 10, team2Tid: 20 },
      ],
      awardsByYear: { 2025: { heisman: { player: 'John Smith', team: 'AAA' }, broyles: { player: 'John Smith', team: 'AAA' } } },
      allAmericansByYear: { 2025: { allAmericans: [{ player: 'John Smith', school: 'AAA' }], allConferenceByConference: { ACC: [{ player: 'John Smith', schoolTid: 10 }] } } },
    }
    const { games, changedGames, honorUpdates } = renamePlayerReferences(dynasty, renamed, 'John Smith')
    expect(changedGames.map(g => g.id)).toEqual(['g1'])
    expect(games[1]).toBe(dynasty.games[1])
    expect(games[0].conferencePOW).toBe('Johnny Smith')
    expect(games[0].boxScore.byTid[30].rushing[0]).toEqual({ playerName: 'Johnny Smith', yards: 100 })
    expect(games[0].boxScore.scoringSummary[0]).toEqual({ scorer: 'Johnny Smith', passer: 'Al Pass' })
    expect(honorUpdates['awardsByYear.2025'].heisman.player).toBe('Johnny Smith')
    // A coach award is never a player's.
    expect(honorUpdates['awardsByYear.2025'].broyles.player).toBe('John Smith')
    expect(honorUpdates['allAmericansByYear.2025'].allAmericans[0].player).toBe('Johnny Smith')
    expect(honorUpdates['allAmericansByYear.2025'].allConferenceByConference.ACC[0].player).toBe('Johnny Smith')
  })

  it("leaves another player's entries under the same name alone", () => {
    const dynasty = {
      teams,
      players: [player(1, 'John Smith', 10), player(2, 'John Smith', 20)],
      games: [
        { id: 'his', year: 2026, team1Tid: 10, team2Tid: 30, nationalPOW: 'John Smith', boxScore: { byTid: { 10: rows('John Smith') } } },
        { id: 'theirs', year: 2026, team1Tid: 20, team2Tid: 30, nationalPOW: 'John Smith', boxScore: { byTid: { 20: rows('John Smith') } } },
        { id: 'both', year: 2026, team1Tid: 10, team2Tid: 20, nationalPOW: 'John Smith', boxScore: { byTid: { 10: rows('John Smith'), 20: rows('John Smith') } } },
      ],
      allAmericansByYear: { 2026: { allAmericans: [{ player: 'John Smith', school: 'AAA' }, { player: 'John Smith', school: 'BBB' }] } },
    }
    const { games, changedGames, honorUpdates } = renamePlayerReferences(dynasty, renamed, 'John Smith')
    expect(changedGames.map(g => g.id)).toEqual(['his', 'both'])
    expect(games[0].nationalPOW).toBe('Johnny Smith')
    expect(games[2].nationalPOW).toBe('John Smith')
    expect(games[2].boxScore.byTid[10].rushing[0].playerName).toBe('Johnny Smith')
    expect(games[2].boxScore.byTid[20].rushing[0].playerName).toBe('John Smith')
    expect(honorUpdates['allAmericansByYear.2026'].allAmericans.map(a => a.player)).toEqual(['Johnny Smith', 'John Smith'])
  })
})
