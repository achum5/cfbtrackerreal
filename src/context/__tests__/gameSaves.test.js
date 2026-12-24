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
})
