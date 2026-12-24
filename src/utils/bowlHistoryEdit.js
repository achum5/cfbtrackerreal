import { GAME_TYPES, detectGameType, upsertGames } from '../context/DynastyContext'
import { getTidFromAbbr } from '../data/teamRegistry'
import { SEED_TO_SLOT, CFP_BRACKET_SLOTS, getCFPGameId } from '../data/cfpConstants'
import { isBowlInWeek2 } from '../services/sheetsService'

// The Bowl History editor's rows, and what saving them changes. One row per
// GAME, keyed by its id: a season can hold two games at one bowl (a
// quarterfinal and a semifinal, or two playoff games left on the default bowl).

const FIELDS = ['team1', 'team2', 'team1Score', 'team2Score']
const BLANK = Object.freeze({ team1: '', team2: '', team1Score: '', team2Score: '' })
const isBlank = (row) => FIELDS.every((f) => String(row[f] ?? '').trim() === '')

const isBowlHistoryGame = (game) => [
  GAME_TYPES.BOWL,
  GAME_TYPES.CFP_QUARTERFINAL,
  GAME_TYPES.CFP_SEMIFINAL,
  GAME_TYPES.CFP_CHAMPIONSHIP,
].includes(detectGameType(game))

const teamText = (dynasty, tid, fallback) =>
  (tid != null && dynasty?.teams?.[tid]?.abbr) || fallback || ''

/** { [rowKey]: { key, year, bowlName, gameType, team1, team2, team1Score, team2Score } } for every saved bowl game. */
export function bowlHistoryRows(dynasty) {
  const rows = {}
  for (const game of dynasty?.games || []) {
    if (game?.id == null || !game.bowlName || !game.year || !isBowlHistoryGame(game)) continue
    const key = String(game.id)
    rows[key] = {
      key,
      year: Number(game.year),
      bowlName: game.bowlName,
      gameType: detectGameType(game),
      team1: teamText(dynasty, game.team1Tid, game.team1 || game.userTeam),
      team2: teamText(dynasty, game.team2Tid, game.team2 || game.opponent),
      team1Score: game.team1Score ?? '',
      team2Score: game.team2Score ?? '',
    }
  }
  return rows
}

/** The empty row for a bowl with no game that season. */
export const newBowlRow = (year, bowlName) => ({ key: `new|${year}|${bowlName}`, year, bowlName, ...BLANK })

// The bracket slot a bowl hosts that season, when it is a playoff game.
function bracketSlotForBowl(dynasty, year, bowlName) {
  if (bowlName === 'National Championship') return 'cfpnc'
  const config = dynasty?.cfpBowlConfigByYear?.[year]
  const key = Object.keys(config || {}).find((k) => config[k] === bowlName)
  if (!key) return null
  return key.startsWith('sf') ? `cfp${key}` : SEED_TO_SLOT[key.replace('seed', '')] || null
}

const ROUND_FIELDS = {
  quarterfinal: { gameType: GAME_TYPES.CFP_QUARTERFINAL, isCFPQuarterfinal: true },
  semifinal: { gameType: GAME_TYPES.CFP_SEMIFINAL, isCFPSemifinal: true },
  championship: { gameType: GAME_TYPES.CFP_CHAMPIONSHIP, isCFPChampionship: true },
}

function newBowlGame(dynasty, year, bowlName) {
  const taken = new Set((dynasty.games || []).map((g) => String(g?.id)))
  const slot = bracketSlotForBowl(dynasty, year, bowlName)
  const slotId = slot && getCFPGameId(slot, year)
  if (slot && !taken.has(slotId) && !(dynasty.games || []).some((g) => g?.cfpSlot === slot && Number(g.year) === year)) {
    const { round, week } = CFP_BRACKET_SLOTS[slot]
    return { id: slotId, year, week: `Bowl ${week}`, cfpSlot: slot, cfpRound: round, ...ROUND_FIELDS[round], bowlName, homeTeamTid: null }
  }
  const base = `bowl-${year}-${bowlName.toLowerCase().replace(/\s+/g, '-')}`
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
  return {
    id, year, week: 'Bowl', gameType: GAME_TYPES.BOWL, isBowlGame: true, bowlName,
    bowlWeek: isBowlInWeek2(bowlName, dynasty) ? 'week2' : 'week1',
    homeTeamTid: null, createdAt: new Date().toISOString(),
  }
}

/**
 * What saving the edited `rows` does. Only rows the user changed count: a
 * cleared row removes its game, any other change is laid over the saved game.
 * Returns { gamesToSet, gameIdsToDelete, games, problems }; with `problems`
 * (one sentence each) nothing should be saved. `saved` is the rows the editor
 * opened with, so a game that changed elsewhere meanwhile isn't put back.
 */
export function buildBowlHistoryChanges(dynasty, rows, saved = bowlHistoryRows(dynasty)) {
  const gamesById = new Map((dynasty?.games || []).filter(Boolean).map((g) => [String(g.id), g]))
  const gamesToSet = []
  const gameIdsToDelete = []
  const problems = []

  for (const row of Object.values(rows || {})) {
    const before = saved[row.key] || BLANK
    const changed = (f) => String(row[f] ?? '').trim() !== String(before[f] ?? '').trim()
    if (!FIELDS.some(changed)) continue
    const existing = gamesById.get(row.key)
    if (isBlank(row)) {
      if (existing) gameIdsToDelete.push(existing.id)
      continue
    }

    const label = `${row.year} ${row.bowlName}`
    if (!String(row.team1).trim() || !String(row.team2).trim()) {
      problems.push(`${label} needs both teams.`)
      continue
    }
    const resolve = (f) => (existing && !changed(f) ? existing[`${f}Tid`] ?? null : getTidFromAbbr(String(row[f]).trim(), dynasty))
    const tids = { team1: resolve('team1'), team2: resolve('team2') }
    const unknown = ['team1', 'team2'].find((f) => (changed(f) || !existing) && tids[f] == null)
    if (unknown) {
      problems.push(`${label}: "${row[unknown]}" isn't a team in this dynasty.`)
      continue
    }
    const scores = [row.team1Score, row.team2Score].map((s) => (String(s ?? '').trim() === '' ? null : Number(s)))
    const scoreCount = scores.filter((s) => s != null).length
    if (scoreCount === 1 || (scoreCount === 0 && !existing)) {
      problems.push(`${label} needs a score for both teams.`)
      continue
    }

    const [team1Score, team2Score] = scores
    const winnerTid = scoreCount === 2 && team1Score !== team2Score
      ? (team1Score > team2Score ? tids.team1 : tids.team2)
      : null
    const base = existing || newBowlGame(dynasty, row.year, row.bowlName)
    gamesToSet.push({
      ...base,
      team1Tid: tids.team1,
      team2Tid: tids.team2,
      team1Score,
      team2Score,
      winnerTid,
      // Older games also carry their teams and winner as text, which some
      // pages read first.
      ...(base.team1 ? { team1: teamText(dynasty, tids.team1, base.team1) } : {}),
      ...(base.team2 ? { team2: teamText(dynasty, tids.team2, base.team2) } : {}),
      ...(base.winner ? { winner: null } : {}),
      ...(base.isPlayed != null ? { isPlayed: scoreCount === 2 } : {}),
    })
  }

  const removed = new Set(gameIdsToDelete.map(String))
  const kept = (dynasty?.games || []).filter((g) => !removed.has(String(g?.id)))
  return { gamesToSet, gameIdsToDelete, games: upsertGames(kept, gamesToSet), problems }
}
