// Pure mutation builder for the Draft Results save (offseason, recruiting
// week 1). Extracted verbatim from Dashboard.jsx; behavior pinned by
// __tests__/draftResults.test.js. See transferDestinations.js for rationale.

import { getCurrentTeamAbbr, getTidFromAbbr } from '../data/teamRegistry'
import { splitUnlisted } from '../utils/importRows'
import { teamPlayerFinder } from '../utils/playerMatching'
import { getDraftResults, isPlayerOnRoster } from '../context/DynastyContext'
import { leavingMovement } from './playersLeaving'

// A player taken off the draft list goes back to how Players Leaving had him.
function withoutDraft(player, year, leavingRow) {
  const movement = player.movementByYear?.[year] ?? player.movementByYear?.[String(year)]
  const next = { ...player }
  if (Number(player.draftYear) === Number(year)) {
    delete next.draftYear
    delete next.draftRound
  }
  if (movement?.departure === 'pro_draft') {
    next.movementByYear = { ...player.movementByYear }
    delete next.movementByYear[String(year)]
    if (leavingRow?.reason) next.movementByYear[year] = leavingMovement(leavingRow.reason)
  }
  return next
}

/**
 * @param {object} dynasty
 * @param {Array<{playerName:string, position?:string, overall?:number, draftRound?:string}>} draftResults
 * @param {{removedNames?: string[]|null}} [options] see splitUnlisted: names the
 *   user removed; null when `draftResults` is the whole list
 * @returns {{ updates: object, unmatchedRows: string[], year: number }}
 */
export function buildDraftResultsSave(dynasty, draftResults, { removedNames = null } = {}) {
  const year = dynasty.currentYear
  const teamAbbr = getCurrentTeamAbbr(dynasty) || dynasty.teamName
  const existingByTeamYear = dynasty.draftResultsByTeamYear || {}
  const tid = getTidFromAbbr(teamAbbr, dynasty)

  // One resolution per row. The stored row's pid is the player this save
  // actually updated, so later readers (advanceToNewSeason's draft info)
  // never have to re-match by name.
  const players = dynasty.players || []
  const rows = draftResults || []
  const findPlayer = teamPlayerFinder(players, { onTeam: (p) => isPlayerOnRoster(p, tid ?? teamAbbr, year, dynasty), year })
  const resolvedIdx = rows.map(findPlayer)
  const unmatchedRows = rows.filter((_, i) => resolvedIdx[i] === -1).map((entry) => entry.playerName)
  const imported = rows.map((entry, i) => {
    const player = resolvedIdx[i] >= 0 ? players[resolvedIdx[i]] : null
    return {
      playerName: entry.playerName,
      pid: player?.pid ?? null,
      position: entry.position,
      overall: entry.overall,
      draftRound: entry.draftRound,
    }
  })

  const { kept, dropped } = splitUnlisted(getDraftResults(dynasty, teamAbbr, year), imported, removedNames)
  const resultsWithPids = [...kept, ...imported]

  const updatedPlayers = [...players]
  for (const row of dropped) {
    const i = row.pid == null ? -1 : players.findIndex((p) => p && String(p.pid) === String(row.pid))
    const leavingRow = (dynasty.playersLeavingByYear?.[year] || []).find((l) => l.pid != null && String(l.pid) === String(row.pid))
    if (i !== -1) updatedPlayers[i] = withoutDraft(players[i], year, leavingRow)
  }
  for (let i = 0; i < rows.length; i++) {
    const entry = rows[i]
    const playerIndex = resolvedIdx[i]
    if (playerIndex === -1) continue
    const player = updatedPlayers[playerIndex]
    updatedPlayers[playerIndex] = {
      ...player,
      draftYear: year,
      draftRound: entry.draftRound,
      movementByYear: {
        ...(player.movementByYear || {}),
        [year]: { type: 'departure', departure: 'pro_draft', draftRound: entry.draftRound || null },
      },
    }
  }

  const updates = {
    players: updatedPlayers,
    draftResultsByTeamYear: {
      ...existingByTeamYear,
      [teamAbbr]: { ...(existingByTeamYear[teamAbbr] || {}), [year]: resultsWithPids },
      ...(tid ? { [tid]: { ...(existingByTeamYear[tid] || {}), [year]: resultsWithPids } } : {}),
    },
  }

  if (tid && dynasty.teams) {
    const existingTeams = dynasty.teams
    const existingTeamData = existingTeams[tid] || {}
    const existingByYear = existingTeamData.byYear || {}
    const existingYearData = existingByYear[year] || {}
    updates.teams = {
      ...existingTeams,
      [tid]: {
        ...existingTeamData,
        byYear: { ...existingByYear, [year]: { ...existingYearData, draftResults: resultsWithPids } },
      },
    }
  }

  return { updates, unmatchedRows, year }
}
