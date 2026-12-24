// Pure mutation builders for the conference championship windows (one season,
// and the all-seasons history). Pinned by __tests__/confChamps.test.js.
//
// An imported row carries teams, scores and maybe ranks. The game it names may
// also have a box score, recap, links and notes, so it is updated in place.

import { getTidFromAbbr } from '../data/teamRegistry'
import { canonicalizeConferenceName } from '../data/conferenceTeams'

const confKey = (name) => canonicalizeConferenceName(String(name || '').trim()).toLowerCase()
const sameConf = (a, b) => confKey(a) !== '' && confKey(a) === confKey(b)
const isTitleGame = (g, year) =>
  !!g && Number(g.year) === Number(year) && (g.isConferenceChampionship === true || g.gameType === 'conference_championship')

function teamTids(g, dynasty) {
  const tid = (id, ...names) => {
    const found = id ?? getTidFromAbbr(names.find(Boolean), dynasty)
    return found == null ? null : Number(found)
  }
  return [tid(g.team1Tid, g.team1, g.userTeam), tid(g.team2Tid, g.team2, g.opponent)]
}
const samePair = ([a, b], [c, d]) => a != null && b != null && ((a === c && b === d) || (a === d && b === c))

const score = (v) => (v == null || v === '' ? null : Number(v))
const rank = (v) => (Number(v) >= 1 && Number(v) <= 25 ? Number(v) : null)

// Rows with two known teams and both scores, one per conference; the rest
// describe no result or repeat one.
function resultRows(rows, dynasty) {
  return (rows || []).flatMap((row) => {
    const teams = teamTids(row, dynasty)
    const scores = [score(row.team1Score), score(row.team2Score)]
    if (teams.includes(null) || teams[0] === teams[1] || !scores.every(Number.isFinite) || !scores.some((n) => n > 0)) return []
    return [{ conference: row.conference, teams, scores, ranks: [rank(row.team1Rank), rank(row.team2Rank)] }]
  }).filter((row, i, all) => !all.slice(0, i).some((r) => samePair(r.teams, row.teams) || sameConf(r.conference, row.conference)))
}

function withResult(game, row, dynasty) {
  const before = teamTids(game, dynasty)
  // Keep the game's own team order: its box score and notes were written for it.
  const order = samePair(before, row.teams) && before[0] !== row.teams[0] ? [1, 0] : [0, 1]
  const [team1Tid, team2Tid] = order.map((i) => row.teams[i])
  const [team1Score, team2Score] = order.map((i) => row.scores[i])
  const next = {
    ...game,
    team1Tid,
    team2Tid,
    team1Score,
    team2Score,
    winnerTid: team1Score > team2Score ? team1Tid : team2Tid,
    ...(sameConf(game.conference, row.conference) || !row.conference ? {} : { conference: row.conference }),
    ...(game.isPlayed === false ? { isPlayed: true } : {}),
  }
  order.forEach((i, side) => {
    const field = `team${side + 1}Rank`
    if (row.ranks[i] != null) next[field] = row.ranks[i]
    else if (before[side] !== row.teams[i]) delete next[field] // the rank was another team's
  })
  const keys = new Set([...Object.keys(game), ...Object.keys(next)])
  return [...keys].every((k) => game[k] === next[k]) ? game : next
}

function newTitleGame(row, year, takenIds) {
  const [team1Tid, team2Tid] = row.teams
  const [team1Score, team2Score] = row.scores
  const slug = `cc-${year}-${String(row.conference || '').replace(/\s+/g, '-').toLowerCase() || row.teams.join('-')}`
  return {
    id: takenIds.has(slug) ? `${slug}-${team1Tid}-${team2Tid}` : slug,
    isConferenceChampionship: true,
    conference: row.conference,
    year: Number(year),
    week: 'CCG',
    gameType: 'conference_championship',
    team1Tid,
    team2Tid,
    team1Score,
    team2Score,
    ...(row.ranks[0] != null ? { team1Rank: row.ranks[0] } : {}),
    ...(row.ranks[1] != null ? { team2Rank: row.ranks[1] } : {}),
    homeTeamTid: null, // neutral site
    winnerTid: team1Score > team2Score ? team1Tid : team2Tid,
    gameNote: '',
    links: '',
    createdAt: new Date().toISOString(),
  }
}

/**
 * The dynasty's games after one season's title games are imported. A row
 * updates the game between the same teams, else that conference's game, else
 * adds one. Only `removed` rows (deleted by the user) take a game away.
 * @returns {{ games: Array, saved: number }} `saved` = rows that had a result
 */
export function applyTitleGames(dynasty, games, year, rows, removed = []) {
  let next = [...(games || [])]
  const titleGames = () => next.filter((g) => isTitleGame(g, year))
  const results = resultRows(rows, dynasty)
  const matched = new Set()
  const update = (row, game) => {
    // The same game recorded twice: the copy without a box score goes.
    const copies = titleGames().filter((g) => samePair(teamTids(g, dynasty), row.teams))
    const target = copies.find((g) => g.boxScore) || game
    next = next.filter((g) => g === target || !copies.includes(g) || g.boxScore)
    const updated = withResult(target, row, dynasty)
    next = next.map((g) => (g === target ? updated : g))
    matched.add(updated)
  }

  // Same teams first, over all rows: a row that corrects a game's conference
  // must not be taken for that conference's own game.
  const rest = results.filter((row) => {
    const game = titleGames().find((g) => !matched.has(g) && samePair(teamTids(g, dynasty), row.teams))
    if (game) update(row, game)
    return !game
  })
  for (const row of rest) {
    const game = titleGames().find((g) => !matched.has(g) && sameConf(g.conference, row.conference))
    if (game) { update(row, game); continue }
    const added = newTitleGame(row, year, new Set(next.map((g) => g?.id)))
    next.push(added)
    matched.add(added)
  }

  const gone = titleGames().filter((g) => !matched.has(g) && removed.some((r) => {
    const teams = teamTids(r, dynasty)
    return sameConf(r.conference, g.conference) && (teams.includes(null) || samePair(teams, teamTids(g, dynasty)))
  }))
  return { games: next.filter((g) => !gone.includes(g)), saved: results.length }
}

/** The season's saved result rows after an import: one per conference, others kept. */
export function mergeTitleRows(saved, rows, removed = []) {
  const listed = (rows || []).filter((r) => r?.conference && (r.team1 || r.team2))
  const kept = (Array.isArray(saved) ? saved : []).filter((s) =>
    ![...listed, ...removed].some((r) => sameConf(r.conference, s?.conference)))
  return [...kept, ...listed]
}
