// A season's honors lists after an import that may cover only part of them.

import { normalizePastedConference } from '../services/sheetsService'
import { normalizePlayerName } from './playerMatching'

const nameSet = (names) => new Set(names.map(normalizePlayerName))
const schoolOf = (e) => (e.schoolTid != null ? Number(e.schoolTid) : String(e.school || '').toUpperCase())

/**
 * All-Americans after an import. A paste replaces the grid, so a team (first,
 * second, freshman) it has nobody for wasn't in the reply and stays.
 * `pasted` false = the grid was edited in place and is the whole list.
 */
export function mergeAllAmericans(saved, imported, { pasted, removedNames = [] }) {
  if (!pasted) return imported
  const listed = new Set(imported.map((e) => e.designation))
  const gone = nameSet(removedNames)
  return [...imported, ...(saved || []).filter((e) => !listed.has(e.designation) && !gone.has(normalizePlayerName(e.player)))]
}

/** The same for All-Conference, by conference. `saved` = the season's honors record. */
export function mergeAllConference(saved, data, { pasted, removedNames = [] }) {
  const imported = data.allConferenceByConference || {}
  if (!pasted) return data
  const listed = new Set(Object.keys(imported).map(normalizePastedConference))
  const schools = new Set((data.allConference || []).map(schoolOf))
  const gone = nameSet(removedNames)
  const byConference = { ...imported }
  const grouped = new Set()
  for (const [conference, list] of Object.entries(saved?.allConferenceByConference || {})) {
    for (const e of list || []) grouped.add(`${e.designation}|${normalizePlayerName(e.player)}`)
    if (listed.has(normalizePastedConference(conference))) continue
    const kept = (list || []).filter((e) => !gone.has(normalizePlayerName(e.player)))
    if (kept.length > 0) byConference[conference] = kept
  }
  // Older lists have entries that were never grouped by conference.
  const loose = (saved?.allConference || []).filter((e) =>
    !grouped.has(`${e.designation}|${normalizePlayerName(e.player)}`) && !schools.has(schoolOf(e)) && !gone.has(normalizePlayerName(e.player)))
  return { ...data, allConferenceByConference: byConference, allConference: [...Object.values(byConference).flat(), ...loose] }
}
