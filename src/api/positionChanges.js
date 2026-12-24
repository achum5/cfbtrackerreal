// Pure part of the Position Changes save (Signing Day / Training Camp).
// Pinned by __tests__/positionChanges.test.js.

import { getCurrentTeamTid } from '../data/teamRegistry'

/** This team's rows of a season's position changes (old rows name no team). */
export const positionChangesForTeam = (dynasty, tid, year) =>
  (dynasty?.positionChangesByYear?.[year] || []).filter(c => c?.team == null || Number(c.team) === Number(tid))

/**
 * @returns {{
 *   year: number,
 *   positionChangesByYear: object,   // full map to persist
 *   changedPlayers: object[],        // only players whose position actually changes, updated
 *   updatedPlayers: object[],        // full roster with changes applied
 * }}
 */
export function buildPositionChangesSave(dynasty, changes) {
  const isAfterYearFlip = dynasty.currentPhase === 'offseason' && dynasty.currentWeek >= 6
  const year = isAfterYearFlip ? dynasty.currentYear - 1 : dynasty.currentYear
  const existingChangesAll = dynasty.positionChangesByYear || {}
  const teamTid = getCurrentTeamTid(dynasty)

  const changesRecord = (changes || []).map(c => ({
    pid: c.playerId,
    playerName: c.playerName,
    oldPosition: c.oldPosition,
    newPosition: c.newPosition,
    team: teamTid,
  }))
  // One list per season for every team: keep the rows other teams entered.
  const otherTeams = (existingChangesAll[year] || []).filter(c => c?.team != null && Number(c.team) !== Number(teamTid))
  const positionChangesByYear = { ...existingChangesAll, [year]: [...otherTeams, ...changesRecord] }

  const players = dynasty.players || []
  // positionByYear lets earlier rosters keep showing the old position
  const changePosition = (p, position) => ({
    ...p, position, archetype: '',
    positionByYear: { ...(p.positionByYear || {}), [dynasty.currentYear]: position },
  })
  const changedPlayers = (changes || [])
    .map(c => {
      const p = players.find(pl => pl.pid === c.playerId)
      if (!p || p.position === c.newPosition) return null
      return changePosition(p, c.newPosition)
    })
    .filter(Boolean)

  const updatedPlayers = players.map(p => {
    const change = (changes || []).find(c => c.playerId === p.pid)
    if (!change || p.position === change.newPosition) return p
    return changePosition(p, change.newPosition)
  })

  return { year, positionChangesByYear, changedPlayers, updatedPlayers }
}
