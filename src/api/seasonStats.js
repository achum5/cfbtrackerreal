// Pure mutation builders for the end-of-season stats windows (GP/Snaps and
// Detailed Stats), shared by the Dashboard and the team page. Pinned by
// __tests__/seasonStats.test.js.

import { isPlayerOnRoster } from '../context/DynastyContext'
import { parseNumberCell } from '../utils/playerFieldNormalize'
import { teamPlayerFinder } from '../utils/playerMatching'

const CATEGORY_KEYS = {
  'Passing': 'passing', 'Rushing': 'rushing', 'Receiving': 'receiving',
  'Blocking': 'blocking', 'Defensive': 'defense', 'Kicking': 'kicking',
  'Punting': 'punting', 'Kick Return': 'kickReturn', 'Punt Return': 'puntReturn',
}

// Sheet column -> the key the app stores it under. Every column in
// DETAILED_STATS_TABS (sheetsService.js) MUST appear here: a missing one is
// saved under its title, which nothing reads.
const STAT_KEYS = {
  passing: {
    Completions: 'cmp', Attempts: 'att', Yards: 'yds', Touchdowns: 'td',
    Interceptions: 'int', 'Passing Long': 'lng', 'Sacks Taken': 'sacks',
    'Net Yards/Attempt': 'nyPerAtt', 'Adjusted Net Yards/Attempt': 'adjNyPerAtt',
  },
  rushing: {
    Carries: 'car', Yards: 'yds', Touchdowns: 'td', 'Rushing Long': 'lng',
    Fumbles: 'fum', 'Broken Tackles': 'bt', 'Yards After Contact': 'yac',
    '20+ Yard Runs': 'twentyPlus',
  },
  receiving: {
    Receptions: 'rec', Yards: 'yds', Touchdowns: 'td', 'Receiving Long': 'lng',
    Drops: 'drops', 'Yards After Catch': 'rac',
  },
  blocking: {
    'Sacks Allowed': 'sacksAllowed', Pancakes: 'pancakes',
  },
  defense: {
    'Solo Tackles': 'soloTkl', 'Assisted Tackles': 'astTkl', 'Tackles for Loss': 'tfl',
    Sacks: 'sacks', Interceptions: 'int', 'INT Return Yards': 'intYds', 'INT Long': 'intLng',
    Deflections: 'pd', 'Catches Allowed': 'catchesAllowed',
    'Forced Fumbles': 'ff', 'Fumble Recoveries': 'fr', 'Fumble Return Yards': 'fumbleYds',
    Blocks: 'blocks', Safeties: 'safeties', 'Defensive TDs': 'td',
  },
  kicking: {
    'FG Made': 'fgm', 'FG Attempted': 'fga', 'FG Long': 'lng',
    'XP Made': 'xpm', 'XP Attempted': 'xpa', Kickoffs: 'kickoffs', Touchbacks: 'touchbacks',
    'FG Blocked': 'fgb', 'XP Blocked': 'xpb',
    'FG Made (0-29)': 'fgm29', 'FG Att (0-29)': 'fga29',
    'FG Made (30-39)': 'fgm39', 'FG Att (30-39)': 'fga39',
    'FG Made (40-49)': 'fgm49', 'FG Att (40-49)': 'fga49',
    'FG Made (50+)': 'fgm50', 'FG Att (50+)': 'fga50',
  },
  punting: {
    Punts: 'punts', 'Punting Yards': 'yds', 'Net Punting Yards': 'netYds',
    'Punts Inside 20': 'in20', 'Punt Long': 'lng', Touchbacks: 'tb',
    'Punts Blocked': 'block',
  },
  kickReturn: {
    'Kickoff Returns': 'ret', 'KR Yardage': 'yds', 'KR Touchdowns': 'td', 'KR Long': 'lng',
  },
  puntReturn: {
    'Punt Returns': 'ret', 'PR Yardage': 'yds', 'PR Touchdowns': 'td', 'PR Long': 'lng',
  },
}

/**
 * One season's stats with the values the team page used to save under a column
 * title ("Catches Allowed") moved to the key the app reads, where that key is
 * empty. The same object when there are none.
 */
export function foldStatTitles(yearStats) {
  let next = yearStats
  for (const [category, keys] of Object.entries(STAT_KEYS)) {
    const stats = yearStats?.[category]
    if (!stats || typeof stats !== 'object') continue
    const folded = { ...stats }
    for (const [title, key] of Object.entries(keys)) {
      if (folded[title] == null || folded[key] != null) continue
      folded[key] = folded[title]
      delete folded[title]
      if (next === yearStats) next = { ...yearStats }
      next[category] = folded
    }
  }
  return next
}

// The season's stats under one (string) year key, whichever it was saved under.
function withYearStats(player, year, change) {
  const statsByYear = { ...(player.statsByYear || {}) }
  const existing = statsByYear[String(year)] || statsByYear[Number(year)] || {}
  statsByYear[String(year)] = change(foldStatTitles(existing))
  return { ...player, statsByYear }
}

const rosterFinder = (dynasty, tid, year) =>
  teamPlayerFinder(dynasty.players, { onTeam: (p) => isPlayerOnRoster(p, tid, year, dynasty), year })

/**
 * @param {Array<{name, pid?, gamesPlayed, snapsPlayed}>} stats a null value was
 *   blank in the import and keeps what is saved
 * @returns {{ players: Array, unmatchedNames: string[] }}
 */
export function buildGpSnapsSave(dynasty, stats, { tid, year }) {
  const players = [...(dynasty.players || [])]
  const findPlayer = rosterFinder(dynasty, tid, year)
  const unmatchedNames = []
  for (const row of stats || []) {
    const i = findPlayer(row)
    if (i === -1) { unmatchedNames.push(row.name); continue }
    if (row.gamesPlayed == null && row.snapsPlayed == null) continue
    players[i] = withYearStats(players[i], year, (saved) => ({
      ...saved,
      gamesPlayed: row.gamesPlayed ?? saved.gamesPlayed,
      snapsPlayed: row.snapsPlayed ?? saved.snapsPlayed,
    }))
  }
  return { players, unmatchedNames }
}

/**
 * @param {Object} detailedStats { [sheet tab]: [{ name, pid?, [column]: value }] }
 * @returns {{ players: Array, rows: Array, unmatchedNames: string[] }} `rows` =
 *   one per player the import had stats for
 */
export function buildDetailedStatsSave(dynasty, detailedStats, { tid, year }) {
  const players = [...(dynasty.players || [])]
  const rows = new Map()
  for (const [tab, entries] of Object.entries(detailedStats || {})) {
    const category = CATEGORY_KEYS[tab] || tab.toLowerCase()
    for (const { name, pid, ...columns } of Array.isArray(entries) ? entries : []) {
      if (!name) continue
      const values = {}
      for (const [column, value] of Object.entries(columns)) {
        const n = parseNumberCell(value)
        if (n != null) values[STAT_KEYS[category]?.[column] || column] = n
      }
      if (Object.keys(values).length === 0) continue
      const id = pid ?? name.toLowerCase().trim()
      const row = rows.get(id) || { name, pid, stats: {} }
      row.stats[category] = { ...row.stats[category], ...values }
      rows.set(id, row)
    }
  }

  const findPlayer = rosterFinder(dynasty, tid, year)
  const unmatchedNames = []
  for (const row of rows.values()) {
    const i = findPlayer(row)
    if (i === -1) { unmatchedNames.push(row.name); continue }
    players[i] = withYearStats(players[i], year, (saved) => {
      const next = { ...saved }
      for (const [category, values] of Object.entries(row.stats)) next[category] = { ...(saved[category] || {}), ...values }
      return next
    })
  }
  return { players, rows: [...rows.values()], unmatchedNames }
}
