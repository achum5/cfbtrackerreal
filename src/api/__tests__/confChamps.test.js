import { describe, it, expect } from 'vitest'
import { TEAMS } from '../../data/teamRegistry'
import { readConferenceChampionshipsFromSheet } from '../../services/sheetsService'
import { splitTsv } from '../../utils/tsvParse'
import { applyTitleGames, mergeTitleRows } from '../confChamps'

const game = (conference, team1Tid, team2Tid, more = {}) => ({
  id: `cc-2030-${conference}`, isConferenceChampionship: true, gameType: 'conference_championship', conference, year: 2030,
  week: 'CCG', team1Tid, team2Tid, team1Score: 30, team2Score: 20, winnerTid: team1Tid, ...more,
})
const mine = game('SEC', 107, 11, { id: 'mine', boxScore: { byTid: {} }, aiRecap: 'recap', links: 'http://v', team1Rank: 1 })
const big = game('Big Ten', 79, 57)
const season = { id: 'reg', year: 2030, week: 3, gameType: 'regular', team1Tid: 107, team2Tid: 11, team1Score: 10, team2Score: 7 }
const dynasty = { teams: TEAMS, games: [season, mine, big] }
const row = (conference, team1Tid, team2Tid, team1Score, team2Score, more = {}) => ({ conference, team1Tid, team2Tid, team1Score, team2Score, ...more })
const byConf = (games, conf) => games.find((g) => g.isConferenceChampionship && g.conference === conf)

describe('applyTitleGames', () => {
  it('adds a new conference and leaves the others as they are', async () => {
    const rows = await readConferenceChampionshipsFromSheet(null, TEAMS, {
      rows: splitTsv('Conference\tTeam 1\tTeam 2\tScore 1\tScore 2\nBig 12\tBYU\tTexas Tech\t31\t28'),
    })
    const { games, saved } = applyTitleGames(dynasty, dynasty.games, 2030, rows)
    expect(saved).toBe(1)
    expect(games.slice(0, 3)).toEqual(dynasty.games)
    expect(games[1]).toBe(mine)
    expect(games).toHaveLength(4)
    expect(byConf(games, 'Big 12')).toMatchObject({ team1Score: 31, team2Score: 28, homeTeamTid: null, week: 'CCG' })
  })

  it('returns the same game for an unchanged row, whichever team is listed first', () => {
    const { games } = applyTitleGames(dynasty, dynasty.games, 2030, [row('SEC', 11, 107, 20, 30), row('Big Ten', 79, 57, 30, 20)])
    expect(games).toEqual(dynasty.games)
    expect(games[1]).toBe(mine)
  })

  it('corrects a score in place, keeping the box score, recap and links', () => {
    const { games } = applyTitleGames(dynasty, dynasty.games, 2030, [row('SEC', 107, 11, 17, 24)])
    expect(byConf(games, 'SEC')).toEqual({ ...mine, team1Score: 17, team2Score: 24, winnerTid: 11 })
  })

  it('corrects a wrong conference without touching the game that really is in it', () => {
    const wrong = { ...big, id: 'wrong', conference: 'SEC' }
    const { games } = applyTitleGames(dynasty, [wrong, mine], 2030, [row('Big Ten', 79, 57, 30, 20), row('SEC', 107, 11, 30, 20)])
    expect(games.map((g) => [g.id, g.conference])).toEqual([['wrong', 'Big Ten'], ['mine', 'SEC']])
  })

  it('replaces a wrong team and drops the rank that was the other team\'s', () => {
    const { games } = applyTitleGames(dynasty, dynasty.games, 2030, [row('SEC', 21, 11, 30, 20)])
    const g = byConf(games, 'SEC')
    expect(g).toMatchObject({ id: 'mine', team1Tid: 21, winnerTid: 21 })
    expect(g.team1Rank).toBeUndefined()
  })

  it('marks a scheduled title game as played once it has a score', () => {
    const shell = game('ACC', 21, 56, { team1Score: null, team2Score: null, winnerTid: null, isPlayed: false })
    const { games } = applyTitleGames(dynasty, [shell], 2030, [row('ACC', 21, 56, 35, 31)])
    expect(games).toEqual([{ ...shell, team1Score: 35, team2Score: 31, winnerTid: 21, isPlayed: true }])
    expect(applyTitleGames(dynasty, [shell], 2030, [row('ACC', 21, 56, 0, 0)]).games[0]).toBe(shell)
  })

  it('removes only the title games the user took out', () => {
    const { games } = applyTitleGames(dynasty, dynasty.games, 2030, [], [row('Big Ten', 79, 57, 30, 20)])
    expect(games.map((g) => g.id)).toEqual(['reg', 'mine'])
    expect(applyTitleGames(dynasty, dynasty.games, 2030, []).games).toEqual(dynasty.games)
  })

  it('saves a line the reply repeats once', () => {
    const line = row('Big 12', 1, 2, 31, 28)
    expect(applyTitleGames(dynasty, dynasty.games, 2030, [line, { ...line }, row('Big 12', 1, 3, 9, 3)]).games).toHaveLength(4)
  })

  it('keeps ids unique when an added game would reuse one', () => {
    const relabeled = game('Big Ten', 79, 57, { id: 'cc-2030-sec' })
    const { games } = applyTitleGames(dynasty, [relabeled], 2030, [row('SEC', 107, 11, 30, 20)])
    expect(new Set(games.map((g) => g.id)).size).toBe(2)
  })
})

describe('mergeTitleRows', () => {
  it('replaces listed conferences, keeps the rest, and drops removed ones', () => {
    const saved = [{ conference: 'SEC', team1: 'A' }, { conference: 'ACC', team1: 'B' }, { conference: 'MAC', team1: 'C' }]
    const next = mergeTitleRows(saved, [{ conference: 'SEC', team1: 'Z' }, { conference: 'Big Ten', team1: '', team2: '' }], [{ conference: 'MAC' }])
    expect(next).toEqual([{ conference: 'ACC', team1: 'B' }, { conference: 'SEC', team1: 'Z' }])
  })
})
