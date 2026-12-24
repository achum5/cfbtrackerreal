// Pure mutation builder for the Players Leaving save (offseason week 1).
// Extracted verbatim from Dashboard.jsx's handlePlayersLeavingSave; the
// component keeps only the I/O (updateDynasty + toast). See
// transferDestinations.js for the rationale. Behavior is pinned by
// __tests__/playersLeaving.test.js.

import { getCurrentTeamTid, getCurrentTeamAbbr, getTidFromAbbr } from '../data/teamRegistry'
import { normalizeLeavingReason } from '../utils/leavingReason'
import { splitByTeam, splitUnlisted } from '../utils/importRows'
import { teamPlayerFinder } from '../utils/playerMatching'
import { getPlayersLeaving, isPlayerOnRoster } from '../context/DynastyContext'

/** What a leaving reason puts on the player. Every reason but the first two means the portal. */
export const leavingMovement = (reason) => (
  reason === 'Pro Draft'
    ? { type: 'departure', departure: 'pro_draft' }
    : reason === 'Graduating'
      ? { type: 'departure', departure: 'graduated' }
      // Destination unknown until Transfer Destinations fills it in.
      : { type: 'departure', departure: 'transfer_out', toTid: null, reason }
)

/**
 * @param {object} dynasty
 * @param {Array<{playerName:string, reason:string}>} playersLeaving
 * @param {{removedNames?: string[]|null}} [options] see splitUnlisted: names the
 *   user removed; null when `playersLeaving` is the whole list
 * @returns {{ updates: object, unmatchedRows: string[], year: number }}
 */
export function buildPlayersLeavingSave(dynasty, playersLeaving, { removedNames = null } = {}) {
  const year = dynasty.currentYear
  const teamTid = getCurrentTeamTid(dynasty)
  const teamAbbr = getCurrentTeamAbbr(dynasty) || dynasty.teamName
  const roster = { onTeam: (p) => isPlayerOnRoster(p, teamTid ?? teamAbbr, year, dynasty), year }
  const findPlayer = teamPlayerFinder(dynasty.players, roster)

  const unmatchedRows = []
  const imported = (playersLeaving || []).map(entry => {
    const player = dynasty.players?.[findPlayer(entry)]
    if (!player && entry.playerName) unmatchedRows.push(entry.playerName)
    return {
      playerName: entry.playerName,
      pid: player?.pid || null,
      reason: normalizeLeavingReason(entry.reason),
    }
  })

  const leavingPids = new Set(imported.map(p => p.pid).filter(Boolean))
  const reasonByPid = {}
  for (const p of imported) if (p.pid) reasonByPid[p.pid] = p.reason

  // The by-year list holds the rows of every controlled team.
  const { others } = splitByTeam(dynasty.playersLeavingByYear?.[year], dynasty.players, roster)
  const { own } = splitByTeam(getPlayersLeaving(dynasty, teamTid ?? teamAbbr, year), dynasty.players, roster)
  const { kept, dropped } = splitUnlisted(own, imported, removedNames)
  const playersWithPids = [...kept, ...imported]
  const savedReasonByPid = new Map(own.map(p => [p.pid, normalizeLeavingReason(p.reason)]))
  const droppedPids = new Set(dropped.map(p => p.pid).filter(Boolean))

  const updatedPlayers = (dynasty.players || []).map(player => {
    if (leavingPids.has(player.pid)) {
      const reason = reasonByPid[player.pid] || 'Unknown'
      const existingMovement = player.movementByYear?.[Number(year)] ?? player.movementByYear?.[String(year)]
      // An unchanged row (the window opens on the saved list) leaves what has
      // been recorded since: a draft round, a destination, a recommitment.
      if (existingMovement && savedReasonByPid.get(player.pid) === reason) return player
      const movementByYearEntry = leavingMovement(reason)

      // Preserve a more specific recorded outcome (drafted / graduated) —
      // re-saving the sheet must not knock a drafted player back into the
      // portal.
      const isMoreSpecific = existingMovement
        && existingMovement.type === 'departure'
        && (existingMovement.departure === 'pro_draft' || existingMovement.departure === 'graduated')
      const isWritingGenericTransferOut = movementByYearEntry.departure === 'transfer_out' && movementByYearEntry.toTid == null
      if (isMoreSpecific && isWritingGenericTransferOut) return player
      // Same kind of departure: keep the draft round or destination already on it.
      const alreadyRecorded = existingMovement?.type === 'departure' && existingMovement.departure === movementByYearEntry.departure
      const { reason: newReason } = movementByYearEntry

      return {
        ...player,
        movementByYear: {
          ...(player.movementByYear || {}),
          [Number(year)]: alreadyRecorded ? { ...existingMovement, ...(newReason ? { reason: newReason } : {}) } : movementByYearEntry,
        },
      }
    }
    if (droppedPids.has(player.pid)) {
      // Previously marked leaving this year, not any more: clear the entry.
      const updatedMovementByYear = { ...(player.movementByYear || {}) }
      delete updatedMovementByYear[Number(year)]
      delete updatedMovementByYear[String(year)]
      return { ...player, movementByYear: updatedMovementByYear }
    }
    return player
  })

  const existingByTeamYear = dynasty.playersLeavingByTeamYear || {}
  const existingByYear = dynasty.playersLeavingByYear || {}
  const tid = getTidFromAbbr(teamAbbr, dynasty)

  const updates = {
    playersLeavingByYear: { ...existingByYear, [year]: [...others, ...playersWithPids] },
    playersLeavingByTeamYear: {
      ...existingByTeamYear,
      [teamAbbr]: { ...(existingByTeamYear[teamAbbr] || {}), [year]: playersWithPids },
      ...(tid ? { [tid]: { ...(existingByTeamYear[tid] || {}), [year]: playersWithPids } } : {}),
    },
    players: updatedPlayers,
  }

  if (tid && dynasty.teams) {
    const existingTeams = dynasty.teams
    const existingTeamData = existingTeams[tid] || {}
    const existingTeamByYear = existingTeamData.byYear || {}
    const existingYearData = existingTeamByYear[year] || {}
    updates.teams = {
      ...existingTeams,
      [tid]: {
        ...existingTeamData,
        byYear: { ...existingTeamByYear, [year]: { ...existingYearData, playersLeaving: playersWithPids } },
      },
    }
  }

  return { updates, unmatchedRows, year }
}
