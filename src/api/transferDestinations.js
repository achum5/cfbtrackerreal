// Pure mutation builder for the Transfer Destinations save (Signing Day).
//
// Extracted verbatim from Dashboard.jsx's handleTransferDestinationsSave as the
// first step of moving every write out of components and behind one boundary
// (zengm's worker/api: the UI calls a typed function, it never assembles a
// write itself). This function takes the dynasty and the parsed sheet rows and
// returns the exact `updates` object the handler used to pass to
// updateDynasty, plus the rows it could not apply. The component keeps only
// the I/O: await updateDynasty(...), then toast.
//
// Behavior is pinned by __tests__/transferDestinations.test.js. Change the
// tests deliberately when changing behavior; do not let them drift.

import { getCurrentTeamTid, getCurrentTeamAbbr, getTidFromAbbr } from '../data/teamRegistry'
import { getPlayerClassForYear, getTransferDestinations, isPlayerOnRoster, CLASS_PROGRESSION } from '../context/DynastyContext'
import { splitUnlisted } from '../utils/importRows'
import { teamPlayerFinder, withRowPid } from '../utils/playerMatching'

/**
 * @param {object} dynasty
 * @param {Array<{playerName:string, newTeam?:string, newTeamTid?:number|null}>} destinations
 * @param {{removedNames?: string[]|null}} [options] see splitUnlisted: names the
 *   user removed; null when `destinations` is the whole list
 * @returns {{ updates: object, skippedRows: string[], unmatchedRows: string[], year: number }}
 */
export function buildTransferDestinationsSave(dynasty, destinations, { removedNames = null } = {}) {
  // On Signing Day (week 6) or later, the year has already flipped, so use previous year
  const isAfterYearFlip = dynasty.currentPhase === 'offseason' && dynasty.currentWeek >= 6
  const year = isAfterYearFlip ? dynasty.currentYear - 1 : dynasty.currentYear
  const nextYear = year + 1
  const teamTid = getCurrentTeamTid(dynasty)
  const teamAbbr = getCurrentTeamAbbr(dynasty) || dynasty.teamName
  const existingByTeamYear = dynasty.transferDestinationsByTeamYear || {}

  const updatedPlayers = [...(dynasty.players || [])]
  const skippedRows = []
  const unmatchedRows = []
  // Stored rows carry the resolved pid (id-anchored for re-saves and heals).
  const rows = destinations || []
  const importedRows = [...rows]
  const findPlayer = teamPlayerFinder(dynasty.players, { onTeam: (p) => isPlayerOnRoster(p, teamTid ?? teamAbbr, year, dynasty), year })

  for (let i = 0; i < rows.length; i++) {
    const dest = rows[i]
    const playerIndex = findPlayer(dest)
    if (playerIndex === -1) {
      if (dest.playerName) {
        unmatchedRows.push(dest.playerName)
        skippedRows.push(dest.playerName + ' (no matching player on the roster)')
      }
      continue
    }
    importedRows[i] = withRowPid(dest, updatedPlayers[playerIndex])
    if (!dest.newTeam) continue

    const player = updatedPlayers[playerIndex]
    // The team he left. player.team already names the new school once his
    // destination has been saved.
    let oldTeamTid = player.teamsByYear?.[year] ?? player.teamsByYear?.[String(year)] ?? player.team
    if (typeof oldTeamTid === 'string') {
      oldTeamTid = getTidFromAbbr(oldTeamTid, dynasty) || teamTid
    }
    if (!oldTeamTid) oldTeamTid = teamTid

    let newTeamTid = dest.newTeamTid ?? dest.newTeam
    if (typeof newTeamTid === 'string') {
      newTeamTid = getTidFromAbbr(newTeamTid, dynasty)
    }
    if (newTeamTid == null) {
      skippedRows.push(dest.playerName + ' (could not match team "' + dest.newTeam + '")')
      continue
    }

    const isRecommit = Number(newTeamTid) === Number(oldTeamTid) || Number(newTeamTid) === Number(teamTid)
    const recorded = player.movementByYear?.[Number(year)] ?? player.movementByYear?.[String(year)]
    const nextTeam = player.teamsByYear?.[nextYear] ?? player.teamsByYear?.[String(nextYear)]
    const alreadySaved = isRecommit
      ? recorded?.type === 'recommit' && Number(nextTeam) === Number(oldTeamTid)
      : recorded?.departure === 'transfer_out' && Number(recorded.toTid) === Number(newTeamTid) && Number(nextTeam) === Number(newTeamTid)
    if (alreadySaved) continue

    const priorClass = getPlayerClassForYear(player, Number(year)) || player.year
    const advancedClass = CLASS_PROGRESSION[priorClass] || priorClass
    const carriedOverall = player.overallByYear?.[String(year)] ?? player.overallByYear?.[Number(year)] ?? player.overall
    const carriedDev = player.devTraitByYear?.[String(year)] ?? player.devTraitByYear?.[Number(year)] ?? player.devTrait
    // Next season's values start from this one's, unless it already has its own.
    const startNextYear = (map, value) =>
      (value == null || value === '' || player[map]?.[String(nextYear)] != null
        ? {}
        : { [map]: { ...(player[map] || {}), [String(nextYear)]: value } })
    const advanceByYear = {
      ...startNextYear('classByYear', advancedClass),
      ...startNextYear('overallByYear', carriedOverall),
      ...startNextYear('devTraitByYear', carriedDev),
    }

    if (isRecommit) {
      const updatedMovementByYear = { ...(player.movementByYear || {}) }
      // Keep the portal reason he left with — it's part of the recommit.
      const priorReason = (player.movementByYear?.[Number(year)] ?? player.movementByYear?.[String(year)])?.reason
      updatedMovementByYear[Number(year)] = { type: 'recommit', ...(priorReason ? { reason: priorReason } : {}) }
      updatedPlayers[playerIndex] = {
        ...player,
        team: oldTeamTid,
        movementByYear: updatedMovementByYear,
        teamsByYear: { ...(player.teamsByYear || {}), [String(nextYear)]: oldTeamTid },
        ...advanceByYear,
      }
    } else {
      updatedPlayers[playerIndex] = {
        ...player,
        team: newTeamTid,
        movementByYear: {
          ...(player.movementByYear || {}),
          [Number(year)]: { type: 'departure', departure: 'transfer_out', toTid: newTeamTid },
        },
        teamsByYear: { ...(player.teamsByYear || {}), [String(nextYear)]: newTeamTid },
        ...advanceByYear,
      }
    }
  }

  const tid = getTidFromAbbr(teamAbbr, dynasty)
  const saved = getTransferDestinations(dynasty, teamAbbr, year)
  const storedRows = [...splitUnlisted(Array.isArray(saved) ? saved : [], importedRows, removedNames).kept, ...importedRows]

  const updates = {
    transferDestinationsByTeamYear: {
      ...existingByTeamYear,
      [teamAbbr]: { ...(existingByTeamYear[teamAbbr] || {}), [year]: storedRows },
      ...(tid ? { [tid]: { ...(existingByTeamYear[tid] || {}), [year]: storedRows } } : {}),
    },
    players: updatedPlayers,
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
        byYear: { ...existingByYear, [year]: { ...existingYearData, transferDestinations: storedRows } },
      },
    }
  }

  return { updates, skippedRows, unmatchedRows, year }
}
