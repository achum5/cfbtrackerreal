// Pure mutation builder for the National Board save (Recruiting page and the
// Signing Day to-do). Pinned by __tests__/nationalBoard.test.js.

import { getRosterYears } from '../data/rosterModel'
import { normalizePlayerName } from '../utils/playerMatching'
import { isMyTarget, resolveTargetCommitment, takeBackCommitment, buildCommitmentRecord } from '../utils/recruitingTargets'
import { splitUnlisted } from '../utils/importRows'
import { boardClassYear, boardOwnedPids, playerFinder, resolveSchool } from '../utils/nationalBoard'
import { isPcAutoDynasty } from '../editions'
import { nextFreePid } from './pids'

// Typed in the Committed To column to take a commitment back.
const UNCOMMITTED = 'uncommitted'

// A signee somewhere in the league, in the shape every other commitment uses.
// He plays next year as a freshman and ages from there like anyone else.
const newSignee = (pid, row, tid, year) => ({
  pid, id: `player-${pid}`, name: row.name, position: row.position || '', year: 'Fr', jerseyNumber: '',
  devTrait: '', archetype: '', overall: null, height: '', weight: 0, hometown: '', state: '',
  team: tid, isRecruit: true, recruitYear: year,
  teamsByYear: { [year + 1]: tid }, classByYear: { [year + 1]: 'Fr' }, devTraitByYear: {},
  movementByYear: { [year]: { type: 'arrival', arrival: 'recruit' } },
  stars: row.stars || 0, nationalRank: row.nationalRank ?? null, stateRank: null, positionRank: null,
  gemBust: '', previousTeam: '', isPortal: false,
})

/**
 * Save an import onto one class's board. Recruits it doesn't name stay, unless
 * `removedNames` says the user removed them; a blank cell keeps what was saved.
 * `myClass` = the user's own commitments that year.
 *
 * @returns {{ updates, changedPids, removedPids, committedToUs, unresolved }}
 *   `committedToUs` = the user's own targets this import signed to them; the
 *   caller adds those to the class's commitments.
 */
export function buildNationalBoardSave(dynasty, rows, { year, myTid, myClass = [], removedNames = null }) {
  const classYear = Number(year)
  const enrolls = classYear + 1
  const players = [...(dynasty.players || [])]
  const saved = dynasty.nationalCommitsByYear?.[classYear] || []
  const savedByPid = new Map(saved.filter((r) => r.pid != null).map((r) => [String(r.pid), r]))
  const savedByName = new Map(saved.map((r) => [normalizePlayerName(r.name), r]))
  const find = playerFinder(players, classYear, myTid)
  const owned = boardOwnedPids(dynasty, classYear, myClass)
  const at = new Map(players.map((p, i) => [p?.pid, i]))
  const changed = new Set()
  const removed = new Set()
  const committedToUs = []
  let nextPID = nextFreePid(dynasty, players)
  let unresolved = 0

  const put = (player) => { players[at.get(player.pid)] = player; changed.add(player.pid) }
  // Off next season's roster again; the record goes only if this signing is all it was.
  const unsign = (player) => {
    const after = takeBackCommitment(player, { tid: player.teamsByYear?.[enrolls], classYear, currentYear: Math.min(Number(dynasty.currentYear), boardClassYear(dynasty)) })
    if (after === 'delete') removed.add(player.pid)
    else if (after) put(after)
    return after
  }

  const { kept, dropped } = splitUnlisted(saved, rows, removedNames)
  const ledger = [...kept]

  for (const row of rows) {
    const prior = (row.pid != null && savedByPid.get(String(row.pid))) || savedByName.get(normalizePlayerName(row.name)) || {}
    const cleared = row.committedTo.toLowerCase() === UNCOMMITTED
    const committedTo = cleared ? '' : row.committedTo || prior.committedTo || ''
    const tid = resolveSchool(committedTo, dynasty)
    if (committedTo && tid == null) unresolved++
    const entry = {
      pid: null, name: row.name,
      position: row.position || prior.position || '',
      stars: row.stars ?? prior.stars ?? null,
      nationalRank: row.nationalRank ?? prior.nationalRank ?? null,
      offers: row.offers.length ? row.offers.map((o) => resolveSchool(o, dynasty) ?? o) : prior.offers || [],
      committedTo,
    }

    const player = find({ ...entry, pid: prior.pid ?? null })
    if (player && owned.has(player.pid)) {
      entry.pid = player.pid
      if (cleared && unsign(player) === 'delete') entry.pid = null
      else if (!cleared) {
        // His later seasons (a transfer, a new class) are his own; only the signing is this row's.
        const moved = tid != null && Number(player.teamsByYear?.[enrolls]) !== tid
        const next = {
          ...player, name: entry.name, position: entry.position || player.position || '',
          stars: entry.stars || player.stars || 0, nationalRank: entry.nationalRank ?? player.nationalRank ?? null,
          ...(moved ? { teamsByYear: { ...player.teamsByYear, [enrolls]: tid } } : {}),
          ...(moved && !getRosterYears(player).some((y) => y > enrolls) ? { team: tid } : {}),
        }
        if (moved || ['name', 'position', 'stars', 'nationalRank'].some((k) => next[k] !== player[k])) put(next)
      }
    } else if (player) {
      // Already in the dynasty through the user's own recruiting: one record, shared.
      entry.pid = player.pid
      entry.linked = true
      const open = player.isTarget && player.commitmentTid == null && isMyTarget(player, myTid)
      let next = player
      if (open && tid != null && !isPcAutoDynasty(dynasty)) {
        next = resolveTargetCommitment(player, { commitmentTid: tid, classYear })
        if (tid === Number(myTid)) committedToUs.push(buildCommitmentRecord(next))
      }
      const facts = Object.fromEntries(['position', 'stars', 'nationalRank'].filter((k) => !player[k] && entry[k]).map((k) => [k, entry[k]]))
      if (next !== player || Object.keys(facts).length) put({ ...next, ...facts })
    } else if (tid != null) {
      entry.pid = nextPID++
      at.set(entry.pid, players.length)
      players.push(newSignee(entry.pid, entry, tid, classYear))
      changed.add(entry.pid)
    }
    ledger.push(entry)
  }

  for (const row of dropped) {
    const player = row.pid != null && owned.has(row.pid) ? players[at.get(row.pid)] : null
    if (player) unsign(player)
  }

  return {
    updates: {
      players: removed.size ? players.filter((p) => !removed.has(p?.pid)) : players,
      nextPID,
      nationalCommitsByYear: { ...(dynasty.nationalCommitsByYear || {}), [classYear]: ledger },
    },
    changedPids: [...changed].filter((pid) => !removed.has(pid)),
    removedPids: [...removed],
    committedToUs,
    unresolved,
  }
}
