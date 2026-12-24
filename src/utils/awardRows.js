// Season awards between the saved { [awardKey]: { player, position, team, tid,
// class } } object and the entry grid's one row per award.

import { getTeamNameLabel } from '../data/teamRegistry'
import { normalizeAwardName } from './playerHeal'
import { normalizePlayerName } from './playerMatching'

/** "Davey O'Brien" -> "daveyObrien", the key an award is saved under. */
export const awardKey = (label) => String(label || '')
  .toLowerCase()
  .replace(/['\u2019]/g, '')
  .replace(/[^a-z0-9]+(.)/g, (_, chr) => chr.toUpperCase())

const savedByKey = (saved) => new Map(Object.entries(saved || {}).map(([key, row]) => [normalizeAwardName(key), row]))

/** The saved awards as the grid's rows: [Player, Position, Team, Class] per label. */
export function awardGridRows(saved, labels, teams) {
  const byKey = savedByKey(saved)
  return labels.map((label) => {
    const row = byKey.get(awardKey(label))
    if (!row?.player) return []
    return [row.player, row.position || '', (row.tid != null && getTeamNameLabel(teams, row.tid)) || row.team || '', row.class || '']
  })
}

/** Imported winners over the saved ones. An award the import doesn't mention stays. */
export function mergeSeasonAwards(saved, imported, removedKeys = []) {
  const removed = new Set(removedKeys)
  const byKey = savedByKey(saved)
  const next = {}
  for (const [key, row] of Object.entries(saved || {})) {
    const canonical = normalizeAwardName(key)
    if (!removed.has(canonical) && !imported[canonical]) next[key] = row
  }
  for (const [key, row] of Object.entries(imported)) {
    const before = byKey.get(key)
    const sameWinner = before && normalizePlayerName(before.player) === normalizePlayerName(row.player)
    const known = Object.entries(row).filter(([, v]) => v != null && v !== '')
    next[key] = sameWinner ? { ...row, ...before, ...Object.fromEntries(known) } : row
  }
  return next
}
