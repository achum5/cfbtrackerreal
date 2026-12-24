// Pure mutation builders for Training Results (offseason week 7) — the
// overall-only sheet and the full-attribute (CFB 27) import. Extracted
// verbatim from Dashboard.jsx; pinned by __tests__/trainingResults.test.js.

import { getCurrentTeamTid, getUserTeamTid } from '../data/teamRegistry'
import { setPlayerNil } from '../data/playerNilModel'
import { splitByTeam, splitUnlisted } from '../utils/importRows'
import { teamPlayerFinder, withRowPid } from '../utils/playerMatching'
import { getTrainingResults, isPlayerOnRoster } from '../context/DynastyContext'

const thisSeasonsRoster = (dynasty) => {
  const tid = getCurrentTeamTid(dynasty)
  const year = dynasty.currentYear
  return { onTeam: (p) => isPlayerOnRoster(p, tid, year, dynasty), year }
}

// The season's ledger: by year for every team, and this team's own rows.
function trainingLedger(dynasty, importedRows, removedNames) {
  const year = dynasty.currentYear
  const byYear = dynasty.trainingResultsByYear || {}
  const roster = thisSeasonsRoster(dynasty)
  const { others } = splitByTeam(byYear[year], dynasty.players, roster)
  const { own } = splitByTeam(getTrainingResults(dynasty, getCurrentTeamTid(dynasty), year), dynasty.players, roster)
  const teamRows = [...splitUnlisted(own, importedRows, removedNames).kept, ...importedRows]
  const updates = { trainingResultsByYear: { ...byYear, [year]: [...others, ...teamRows] } }
  const userTid = getUserTeamTid(dynasty)
  const team = dynasty.teams?.[userTid] || {}
  if (userTid && dynasty.teams) {
    updates.teams = {
      ...dynasty.teams,
      [userTid]: {
        ...team,
        byYear: { ...(team.byYear || {}), [year]: { ...(team.byYear?.[year] || {}), trainingResults: teamRows } },
      },
    }
  }
  return updates
}

/**
 * `removedNames`: see splitUnlisted. Null when `results` is the whole list.
 */
export function buildTrainingResultsSave(dynasty, results, { removedNames = null } = {}) {
  const year = dynasty.currentYear
  const prevYear = year - 1
  const updatedPlayers = [...(dynasty.players || [])]
  let updatedCount = 0
  const rows = results || []
  const importedRows = [...rows]
  const findPlayer = teamPlayerFinder(dynasty.players, thisSeasonsRoster(dynasty))
  const unmatchedRows = []

  for (let i = 0; i < rows.length; i++) {
    const result = rows[i]
    const playerIndex = findPlayer(result)
    if (playerIndex === -1) { unmatchedRows.push(result.playerName ?? result.name); continue }
    importedRows[i] = withRowPid(result, updatedPlayers[playerIndex])
    const card = cardFields(result)
    if (!result.newOverall && result.pastOverall == null && !card.any) continue

    const player = updatedPlayers[playerIndex]
    const nextOverallByYear = { ...(player.overallByYear || {}) }
    if (result.newOverall) nextOverallByYear[year] = result.newOverall
    // Back-fill the prior year only when empty — fills the gap for a portal
    // arrival whose old-team OVR was never recorded here, never overwrites.
    if (
      result.pastOverall != null &&
      nextOverallByYear[prevYear] == null &&
      nextOverallByYear[String(prevYear)] == null
    ) {
      nextOverallByYear[prevYear] = result.pastOverall
    }

    // The four player-card fields go through the same helpers the
    // full-attribute path uses, so the two entry routes write them identically.
    const next = applyCardFields({
      ...player,
      ...(result.newOverall ? { overall: result.newOverall } : {}),
      overallByYear: nextOverallByYear,
    }, card, year)
    updatedPlayers[playerIndex] = card.nil != null ? setPlayerNil(next, year, card.nil) : next
    updatedCount++
  }

  const updates = { players: updatedPlayers, ...trainingLedger(dynasty, importedRows, removedNames) }
  return { updates, updatedCount, unmatchedRows, year }
}

/**
 * The four fields that come off the in-game player card, shared by the
 * overall-only and full-attribute paths so both write them identically.
 * A null means "not captured" and leaves the player's existing value alone.
 */
export function cardFields(row) {
  const jerseyNumber = row?.jerseyNumber != null && row.jerseyNumber !== '' ? row.jerseyNumber : null
  const devTrait = row?.devTrait || null
  const archetype = row?.archetype || null
  const nil = row?.nil != null && row.nil !== '' ? row.nil : null
  return {
    jerseyNumber, devTrait, archetype, nil,
    any: jerseyNumber != null || !!devTrait || !!archetype || nil != null,
  }
}

/** Mutate `next` (already a copy) with whatever the card supplied. */
export function applyCardFields(next, card, year) {
  if (card.jerseyNumber != null) next.jerseyNumber = String(card.jerseyNumber)
  if (card.devTrait) {
    next.devTrait = card.devTrait
    next.devTraitByYear = { ...(next.devTraitByYear || {}), [year]: card.devTrait }
  }
  if (card.archetype) next.archetype = card.archetype
  return next
}

export function buildTrainingResultsAttributesSave(dynasty, entries) {
  const year = dynasty.currentYear
  const updatedPlayers = [...(dynasty.players || [])]
  // Same ledger the overall-only path writes, and the same reason: the week-7
  // to-do reads trainingResultsByYear to decide whether Training Results is
  // done, so without it a Full Attributes import left the task red.
  const importedRows = []
  const findPlayer = teamPlayerFinder(dynasty.players, thisSeasonsRoster(dynasty))
  const unmatchedRows = []
  for (const entry of entries || []) {
    const playerIndex = findPlayer(entry)
    if (playerIndex === -1) { unmatchedRows.push(entry.playerName ?? entry.name); continue }
    const player = updatedPlayers[playerIndex]
    const hasAttrs = entry.attributes && Object.keys(entry.attributes).length > 0
    const card = cardFields(entry)
    if (entry.overall == null && !hasAttrs && !card.any) continue
    const next = { ...player }
    if (entry.overall != null) {
      next.overall = entry.overall
      next.overallByYear = { ...(player.overallByYear || {}), [year]: entry.overall }
    }
    // Past OVR (the overall before the "+N") back-fills the prior year only
    // when empty — same rule as the overall-only path: fills a portal
    // arrival's old-team overall, never overwrites a recorded one.
    const prevYear = year - 1
    const past = Number(entry.pastOverall)
    if (Number.isFinite(past) && entry.pastOverall != null && entry.pastOverall !== '') {
      const oby = next.overallByYear || player.overallByYear || {}
      if (oby[prevYear] == null && oby[String(prevYear)] == null) {
        next.overallByYear = { ...oby, [prevYear]: past }
      }
    }
    if (hasAttrs) {
      const existingAttrs = player.attributesByYear?.[year] || player.attributesByYear?.[String(year)] || {}
      next.attributesByYear = { ...(player.attributesByYear || {}), [year]: { ...existingAttrs, ...entry.attributes } }
    }
    applyCardFields(next, card, year)
    updatedPlayers[playerIndex] = card.nil != null ? setPlayerNil(next, year, card.nil) : next
    // Ratings stay on the player; the ledger row keeps only identity + the new
    // overall, under the same key name the sheet path stores.
    importedRows.push(withRowPid({
      playerName: entry.playerName ?? entry.name ?? player.name,
      position: entry.position ?? player.position ?? '',
      newOverall: entry.overall ?? null,
      ...(Number.isFinite(past) && entry.pastOverall != null && entry.pastOverall !== '' ? { pastOverall: past } : {}),
    }, player))
  }
  // An import that matched nobody leaves the ledger alone: writing [] would
  // un-complete a task the user had already finished the other way. Both
  // copies move together — getTrainingResults reads the team-year mirror
  // FIRST, so writing one without the other would serve a stale list.
  const updates = { players: updatedPlayers, ...(importedRows.length > 0 ? trainingLedger(dynasty, importedRows, []) : {}) }
  return { updates, unmatchedRows, year }
}
