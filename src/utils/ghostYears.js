import { getPlayerStatsForTid } from './boxScoreHelpers'
import { normalizePlayerName } from './playerMatching'

// "Ghost" roster years: older versions carried a player forward onto the next
// season's roster even though his departure was recorded. They sit in an
// unbroken run on the same team straight after the departure, and he never
// played in any of them.

const DEP_TYPES = new Set(['departure', 'entered_portal', 'transferred_out', 'graduated', 'declared_for_draft', 'encouraged_to_transfer'])
const ARR_TYPES = new Set(['arrival', 'recommit', 'recommitted', 'recruited', 'transfer', 'portal_in', 'added'])
const V2_DEP_SHAPES = new Set(['transfer_out', 'graduated', 'pro_draft'])
const V2_ARR_SHAPES = new Set(['recruit', 'transfer_in', 'walk_on', 'juco'])

const hasNumbers = (v) => (v && typeof v === 'object' ? Object.values(v).some(hasNumbers) : Number(v) > 0)

/**
 * Find the ghost roster years on the given teams.
 * @returns {Array<{ pid, name, years: number[] }>}
 */
export function findGhostYears(dynasty, memberTids, toTid) {
  const games = dynasty?.games || []
  const inBoxScore = (name, tid, year) => {
    const key = normalizePlayerName(name)
    return !!key && games.some(g => g?.boxScore && Number(g.year) === year &&
      Object.values(getPlayerStatsForTid(g, tid, dynasty.teams) || {}).some(rows =>
        Array.isArray(rows) && rows.some(r => normalizePlayerName(r?.playerName) === key)))
  }
  const played = (player, tid, year) => {
    if (hasNumbers(player.statsByYear?.[year])) return true
    const honors = [player.accolades, player.allAmericans, player.allConference, player.honors]
    if (honors.some(list => Array.isArray(list) && list.some(h => Number(h?.year) === year))) return true
    return inBoxScore(player.name, tid, year)
  }

  const found = []
  for (const player of dynasty?.players || []) {
    if (!player || player.isHonorOnly || player.isRecruit) continue
    const teamIn = (y) => toTid(player.teamsByYear?.[y])
    const moves = [
      ...Object.entries(player.movementByYear || {}).map(([y, m]) => [Number(y), m]),
      ...(Array.isArray(player.movements) ? player.movements : []).map(m => [Number(m?.year), m]),
    ].filter(([y]) => Number.isFinite(y))

    for (const tid of memberTids) {
      const departures = moves
        .filter(([y, m]) => {
          if (!(DEP_TYPES.has(m?.type) || V2_DEP_SHAPES.has(m?.departure))) return false
          // A transfer_out TO this team is an arrival an import stored wrongly.
          if (m.departure === 'transfer_out' && toTid(m.toTid) === tid) return false
          // Leaving some other school says nothing about this one.
          return teamIn(y) === tid
        })
        .map(([y]) => y)
      if (departures.length === 0) continue
      const dep = Math.min(...departures)
      if (moves.some(([y, m]) => y > dep && (ARR_TYPES.has(m?.type) || V2_ARR_SHAPES.has(m?.arrival)))) continue

      const years = []
      for (let y = dep + 1; teamIn(y) === tid; y++) years.push(y)
      if (years.length === 0 || years.some(y => played(player, tid, y))) continue
      found.push({ pid: player.pid, name: player.name || 'Unknown player', years })
    }
  }
  return found
}

/** Drop those seasons, and what the season advance filled in with them. */
export function removeRosterYears(player, years) {
  const next = { ...player }
  for (const field of ['teamsByYear', 'classByYear', 'overallByYear', 'devTraitByYear']) {
    if (!player[field]) continue
    next[field] = { ...player[field] }
    for (const y of years) delete next[field][y]
  }
  return next
}
