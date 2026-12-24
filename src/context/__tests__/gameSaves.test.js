import { describe, it, expect, vi } from 'vitest'
vi.mock('react', async (o) => (await import('./gameSavesHarness')).reactMock(o))
vi.mock('../AuthContext', async () => (await import('./gameSavesHarness')).authMock())
vi.mock('../../components/ui/Toast', async () => (await import('./gameSavesHarness')).toastMock())
vi.mock('../../services/storage', async () => (await import('./gameSavesHarness')).storageMock())
vi.mock('../../services/dynastyService', async (o) => (await import('./gameSavesHarness')).dynastyServiceMock(o))
vi.mock('../../services/seasonSubcollection', async (o) => (await import('./gameSavesHarness')).seasonalMock(o))
vi.mock('../../config/firebase', async () => (await import('./gameSavesHarness')).firebaseConfigMock())
vi.mock('firebase/firestore', async (o) => (await import('./gameSavesHarness')).firestoreMock(o))
import { DynastyProvider, getTeamRecord, buildRecordUpdatePayload, createOrUpdateCFPGameShells } from '../DynastyContext'
import { openDynasty, deviceDynasty, cloudDynasty, cloud } from './gameSavesHarness'
import { initializeDynastyTeams } from '../../data/teamRegistry'

const YEAR = 2030
const teams = (byTid = {}) => {
  const map = initializeDynastyTeams()
  for (const [tid, data] of Object.entries(byTid)) map[tid] = { ...map[tid], byYear: { [YEAR]: data } }
  return map
}
const game = (id, week, team1Tid, team2Tid, team1Score, team2Score, over = {}) => ({
  id, year: YEAR, week, gameType: 'regular', team1Tid, team2Tid, team1Score, team2Score, homeTeamTid: team1Tid, isPlayed: true, ...over,
})
// What the game editor sends: the game plus both teams' records.
const saveFromEditor = (app, edited) => {
  const saved = { ...app.dynasty.games.find((g) => g.id === edited.id), ...edited }
  const next = { ...app.dynasty, games: app.dynasty.games.map((g) => (g.id === saved.id ? saved : g)) }
  return app.call('updateGame', saved, {
    recordUpdates: { ...buildRecordUpdatePayload(next, saved.team1Tid, YEAR), ...buildRecordUpdatePayload(next, saved.team2Tid, YEAR) },
  })
}
const record = (app, tid) => { const r = getTeamRecord(app.dynasty, tid, YEAR); return [r.wins, r.losses] }
const rank = (app, tid, week) => app.dynasty.teams[tid].byYear?.[YEAR]?.rankByWeek?.[week]

describe.each([['device', deviceDynasty], ['cloud', cloudDynasty]])('%s dynasty', (kind, make) => {
  it('takes a deleted game out of both records', async () => {
    const app = openDynasty(DynastyProvider, make({ teams: teams(), games: [game('g1', 1, 1, 2, 30, 10), game('g2', 2, 1, 3, 0, 0)] }))
    await saveFromEditor(app, { id: 'g2', team1Score: 10, team2Score: 24 })
    expect(app.dynasty.teams[1].byYear[YEAR].record).toMatchObject({ wins: 1, losses: 1 })
    await app.call('deleteGame', 'g2')
    expect(record(app, 1)).toEqual([1, 0])
    expect(record(app, 3)).toEqual([0, 0])
    if (kind === 'cloud') expect([...cloud.games.keys()]).toEqual(['g1'])
  })

  it('keeps the entered standings record of a team whose games are not all logged', async () => {
    const app = openDynasty(DynastyProvider, make({
      teams: teams({ 2: { record: { wins: 9, losses: 4 } } }), games: [game('g1', 1, 1, 2, 30, 10)],
    }))
    await app.call('deleteGame', 'g1')
    expect(record(app, 2)).toEqual([9, 4])
  })

  it('takes a deleted playoff result back out of the next round until that is played', async () => {
    const seeds = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 41 + i]))
    const shells = createOrUpdateCFPGameShells([], seeds, YEAR)
    const games = (qfScore) => shells.map((g) => (
      g.cfpSlot === 'cfpfr1' ? { ...g, team1Score: 30, team2Score: 10 }
        : g.cfpSlot === 'cfpqf2' ? { ...g, team2Tid: 45, team1Score: qfScore, team2Score: qfScore && 3 } : g))
    for (const [qfScore, opponent] of [[null, null], [21, 45]]) {
      const app = openDynasty(DynastyProvider, make({ teams: teams(), games: games(qfScore) }))
      await app.call('deleteGame', `cfpfr1-${YEAR}`)
      const next = app.dynasty.games.find((g) => g.cfpSlot === 'cfpqf2')
      expect([next.team1Tid, next.team2Tid]).toEqual([44, opponent])
      if (kind === 'cloud') expect(cloud.games.get(next.id).team2Tid).toBe(opponent)
    }
  })

  it('shows an edited rank in the poll, and the next save does not put the old one back', async () => {
    const app = openDynasty(DynastyProvider, make({
      teams: teams({ 1: { rankByWeek: { 1: 12 } } }),
      games: [game('g1', 1, 1, 2, 30, 10, { team1Rank: 12 }), game('g2', 2, 1, 3, 0, 0)],
    }))
    await saveFromEditor(app, { id: 'g1', team1Rank: 10 })
    expect(rank(app, 1, 1)).toBe(10)
    await saveFromEditor(app, { id: 'g2', team1Rank: 9, team1Score: 20, team2Score: 3 })
    expect([rank(app, 1, 1), rank(app, 1, 2)]).toEqual([10, 9])
    expect(app.dynasty.games.map((g) => g.team1Rank)).toEqual([10, 9])
    if (kind === 'cloud') {
      const written = cloud.seasonal.flatMap((w) => Object.values(w[YEAR].rankByWeekByTeam || {}))
      expect(written).toEqual([{ 1: 10 }, { 2: 9 }])
    }
  })

  it('stores the rank of a newly added game', async () => {
    const app = openDynasty(DynastyProvider, make({ teams: teams() }))
    await app.call('addGame', game('g1', 1, 1, 2, 30, 10, { team1Rank: 12 }))
    expect(rank(app, 1, 1)).toBe(12)
    expect(app.dynasty.games).toHaveLength(1)
  })

  it('keeps a quarterfinal in the order it was entered when it is imported the other way round', async () => {
    const quarters = { team1: { Q1: 21 }, team2: { Q1: 3 } }
    const qf = game('cfpqf1-2030', 'CFP', 41, 49, 21, 3, { gameType: 'cfp_quarterfinal', cfpSlot: 'cfpqf1', isCFPQuarterfinal: true, seed1: 1, seed2: 9, quarters })
    const app = openDynasty(DynastyProvider, make({ teams: teams(), games: [{ ...qf, team1Tid: 49, team2Tid: 41, seed1: 9, seed2: 1 }] }))
    await app.call('saveCFPGames', [{ team1: 'A', team2: 'B', team1Tid: 41, team2Tid: 49, team1Score: 7, team2Score: 24, seed1: 1, seed2: 9 }], YEAR, 'cfp_quarterfinal')
    expect(app.dynasty.games.find((g) => g.id === 'cfpqf1-2030')).toMatchObject({ team1Tid: 49, team2Tid: 41, team1Score: 24, team2Score: 7, seed1: 9, seed2: 1, winnerTid: 49, quarters })
  })

  describe('saving a week of scores', () => {
    const row = (homeTid, awayTid, homeScore, awayScore, over = {}) => ({ homeTid, awayTid, homeScore, awayScore, homeRank: null, awayRank: null, neutral: false, ...over })
    const stored = (app) => (kind === 'cloud' ? [...cloud.games.values()] : app.dynasty.games)

    it('keeps the regular-season game of two teams that met again for the title', async () => {
      const app = openDynasty(DynastyProvider, make({ teams: teams(), games: [
        game('weekly-2030-w3-10-11', 3, 10, 11, 20, 17, { source: 'weekly-scores' }),
        game('ccg', 'CCG', 10, 11, 30, 3, { gameType: 'conference_championship', isConferenceChampionship: true }),
      ] }))
      await app.call('saveWeeklyScores', [row(10, 11, 21, 17)], YEAR, 3)
      expect(stored(app).map((g) => [g.id, g.team1Score]).sort()).toEqual([['ccg', 30], ['weekly-2030-w3-10-11', 21]])
      // The title result pasted into a numbered week is not a second game.
      await app.call('saveWeeklyScores', [row(11, 10, 3, 30), row(12, 13, 7, 0)], YEAR, 14)
      expect(app.dynasty.games).toHaveLength(3)
    })

    it('keeps what the paste does not have, on the side it belongs to', async () => {
      const details = { quarters: { team1: { Q1: 10 }, team2: { Q1: 3 } }, statsContributed: { a: 1 }, scoutingNotes: 'x' }
      const app = openDynasty(DynastyProvider, make({ teams: teams({ 11: { rankByWeek: { 3: 7 } } }), games: [
        game('g1', 3, 10, 11, 20, 17, { ...details, winner: 'OLD', homeTeamTid: 11, team1Rank: 4 }),
      ] }))
      await app.call('saveWeeklyScores', [row(11, 10, 24, 20)], YEAR, 3)
      const [saved] = stored(app)
      expect(saved).toMatchObject({ id: 'g1', team1Tid: 10, team2Tid: 11, team1Score: 20, team2Score: 24, winnerTid: 11, homeTeamTid: 11, team1Rank: 4, team2Rank: 7, ...details })
      expect(saved.winner).toBeUndefined()
      expect(app.dynasty.games).toHaveLength(1)
    })

    it('keeps a finished game whose scores are blank in the paste', async () => {
      const app = openDynasty(DynastyProvider, make({ teams: teams(), games: [game('w', 3, 10, 11, 20, 17, { source: 'weekly-scores' })] }))
      await app.call('saveWeeklyScores', [row(10, 11, null, null), row(12, 13, 7, 0)], YEAR, 3)
      expect(stored(app).map((g) => g.team1Score).sort()).toEqual([20, 7])
    })

    it('does not lose a finished game to an unplayed copy of it', async () => {
      const app = openDynasty(DynastyProvider, make({ teams: teams(), games: [
        game('done', 3, 1, 2, 31, 10, { boxScore: { home: {} } }), game('copy', 3, 2, 1, 0, 0, { isPlayed: false }),
      ] }))
      await app.call('saveWeeklyScores', [row(2, 1, 10, 31), row(12, 13, 7, 0)], YEAR, 3)
      expect(app.dynasty.games.find((g) => g.id === 'done')).toMatchObject({ team1Score: 31, boxScore: { home: {} } })
    })

    it('keeps finished games the paste leaves out unless told to remove them', async () => {
      const games = () => [
        game('kept', 3, 10, 11, 20, 17, { source: 'weekly-scores' }),
        game('unplayed', 3, 14, 15, 0, 0, { source: 'weekly-scores', isPlayed: false }),
      ]
      const app = openDynasty(DynastyProvider, make({ teams: teams(), games: games() }))
      await app.call('saveWeeklyScores', [row(12, 13, 7, 0)], YEAR, 3)
      expect(stored(app).map((g) => g.team1Score).sort((a, b) => a - b)).toEqual([7, 20])

      const other = openDynasty(DynastyProvider, make({ teams: teams(), games: games() }))
      await other.call('saveWeeklyScores', [row(12, 13, 7, 0)], YEAR, 3, null, { removeMissing: true })
      expect(stored(other).map((g) => g.team1Score)).toEqual([7])
    })

    it('keeps the other games of an FCS placeholder, which plays several a week', async () => {
      const FCS_EAST = Number(Object.keys(teams()).find((tid) => teams()[tid].abbr === 'FCSE'))
      const app = openDynasty(DynastyProvider, make({ teams: teams(), games: [
        game('a', 3, 10, FCS_EAST, 45, 0, { source: 'weekly-scores' }), game('b', 3, 11, FCS_EAST, 52, 7, { source: 'weekly-scores' }),
      ] }))
      await app.call('saveWeeklyScores', [row(10, FCS_EAST, 48, 0)], YEAR, 3)
      expect(stored(app).map((g) => g.team1Score).sort()).toEqual([48, 52])
    })

    it('replaces a finished game whose opponent was corrected', async () => {
      const app = openDynasty(DynastyProvider, make({ teams: teams(), games: [game('w', 3, 10, 11, 20, 17, { source: 'weekly-scores' })] }))
      await app.call('saveWeeklyScores', [row(10, 12, 20, 17)], YEAR, 3)
      expect(stored(app).map((g) => [g.team1Tid, g.team2Tid])).toEqual([[10, 12]])
    })

    it('fills in your own scheduled game once, and leaves a finished one alone', async () => {
      const app = openDynasty(DynastyProvider, make({ teams: teams(), games: [
        game('g3', 3, 1, 2, 0, 0, { isPlayed: false, homeTeamTid: null }),
      ] }))
      await app.call('saveWeeklyScores', [row(2, 1, 10, 31)], YEAR, 3)
      expect(app.dynasty.games).toHaveLength(1)
      expect(app.dynasty.games[0]).toMatchObject({ id: 'g3', team1Score: 31, team2Score: 10, homeTeamTid: null, isPlayed: true })
      expect(record(app, 1)).toEqual([1, 0])
      await app.call('saveWeeklyScores', [row(2, 1, 0, 3), row(12, 13, 7, 0)], YEAR, 3)
      expect(app.dynasty.games.map((g) => g.team1Score)).toEqual([31, 7])
    })
  })
})
