// Pure mutation builder for a roster save: the imported rows of ONE team's
// roster for ONE season, folded into the dynasty's players. saveRoster keeps
// the I/O. Pinned by __tests__/rosterSave.test.js.
//
// Nobody is ever deleted. A player no row names keeps his record, and leaves
// this season's roster only when the user said so (removePids).

import { nextFreePid } from './pids'
import { matchRosterRows, applyRosterRow } from '../utils/rosterImport'
import { isPlayerOnRoster } from '../context/DynastyContext'

const DEPARTURE_TYPES = new Set(['departure', 'transfer', 'entered_portal', 'transferred_out', 'graduated', 'declared_for_draft', 'encouraged_to_transfer'])
const DEPARTURE_SHAPES = new Set(['transfer_out', 'graduated', 'pro_draft'])

const at = (map, year) => map?.[year] ?? map?.[String(year)]
const without = (map, year) => {
  const next = { ...(map || {}) }
  delete next[year]
  delete next[String(year)]
  return next
}

// A player listed this season didn't leave before it. Clearing the older
// departure keeps his timeline right and stops the season advance (see
// hasUnresolvedDeparture) from taking him off again. A departure TO this team
// is how he got here, so it stays.
function withoutEarlierDepartures(movementByYear, year, teamTid) {
  return Object.fromEntries(Object.entries(movementByYear || {}).filter(([y, m]) =>
    !(Number(y) < year && m && Number(m.toTid) !== Number(teamTid) && (DEPARTURE_TYPES.has(m.type) || DEPARTURE_SHAPES.has(m.departure)))))
}

// The record and history stay; this season's membership goes. We know he's off
// the roster, not WHY, so no reason is recorded — unless his eligibility was
// already used up the season before (Sr / RS Sr): he graduated.
function takeOffRoster(p, year) {
  const last = at(p.classByYear, year - 1)
  const graduated = (last === 'Sr' || last === 'RS Sr') && !at(p.movementByYear, year - 1)
  return {
    ...p,
    teamsByYear: without(p.teamsByYear, year),
    classByYear: without(p.classByYear, year),
    ...(graduated ? { movementByYear: { ...(p.movementByYear || {}), [year - 1]: { type: 'departure', departure: 'graduated' } } } : {}),
  }
}

// Every field a roster row can touch. A missed one would show on screen and be
// gone after a reload, because the cloud save writes only changed players.
const PLAIN_FIELDS = ['firstName', 'lastName', 'name', 'position', 'year', 'devTrait', 'archetype', 'overall', 'height', 'weight', 'hometown', 'state', 'pictureUrl', 'isHonorOnly']
const SEASON_MAPS = ['teamsByYear', 'classByYear', 'overallByYear', 'devTraitByYear', 'positionByYear', 'nilByYear']
function rosterPlayerChanged(next, prev, year) {
  if (PLAIN_FIELDS.some((k) => (next[k] || null) !== (prev[k] || null))) return true
  if (['jerseyNumber', 'team'].some((k) => String(next[k] ?? '') !== String(prev[k] ?? ''))) return true
  if (SEASON_MAPS.some((m) => (at(next[m], year) ?? null) !== (at(prev[m], year) ?? null))) return true
  if (Object.keys(next.movementByYear || {}).length !== Object.keys(prev.movementByYear || {}).length) return true
  return JSON.stringify(at(next.attributesByYear, year) ?? null) !== JSON.stringify(at(prev.attributesByYear, year) ?? null)
}

function newRosterPlayer(row, { pid, teamTid, year, startingRoster }) {
  const { typed: _typed, cleared: _cleared, nil, attributes, ...given } = row
  const klass = given.year || 'Fr'
  return {
    ...given,
    position: given.position || 'QB',
    year: klass,
    devTrait: given.devTrait || '',
    jerseyNumber: given.jerseyNumber || '',
    archetype: given.archetype || '',
    overall: given.overall || 0,
    height: given.height || '',
    hometown: given.hometown || '',
    state: given.state || '',
    pictureUrl: given.pictureUrl || '',
    pid,
    id: `player-${pid}`,
    team: teamTid,
    yearStarted: given.yearStarted || year,
    entryReason: 'created',
    teamsByYear: { [year]: teamTid },
    classByYear: { [year]: klass },
    overallByYear: given.overall ? { [year]: given.overall } : {},
    devTraitByYear: given.devTrait ? { [year]: given.devTrait } : {},
    ...(nil != null ? { nilByYear: { [year]: nil } } : {}),
    ...(attributes && Object.keys(attributes).length ? { attributesByYear: { [year]: attributes } } : {}),
    // A team's STARTING roster (the bundled one loaded for a coach's team) gets
    // no arrival: a transfer_in would badge every player "Portal Transfer".
    ...(startingRoster ? {} : { movementByYear: { [year]: { type: 'arrival', arrival: 'transfer_in', fromTid: null } } }),
  }
}

/**
 * @param {object} dynasty
 * @param {Array}  rows     parseRosterRow rows; a pre-filled row carries its
 *                          player's pid plus `typed`/`cleared` (rosterRowsFromGrid)
 * @param {object} options  { teamTid, teamAbbr, year, removePids, startingRoster }
 * @returns {{ players: Array, changedPids: Array, nextPID: number }}
 */
export function buildRosterSave(dynasty, rows, { teamTid, teamAbbr, year, removePids = [], startingRoster = false }) {
  const season = Number(year)
  const currentYear = Number(dynasty.currentYear)
  const existing = dynasty.players || []
  const onRoster = (p) => isPlayerOnRoster(p, teamTid, season, dynasty)
  const { rows: named, matches } = matchRosterRows(rows, existing, { teamTid, teamAbbr, year: season, onRoster })

  // A player's headline fields (class, overall, position, team) describe his
  // latest season, so a row for an older one must not touch them.
  const isHeadlineSeason = (p) => season === currentYear
    || (season < currentYear && !Object.keys(p.teamsByYear || {}).some((y) => Number(y) > season))

  let nextPID = nextFreePid(dynasty, existing)
  const changedPids = new Set()
  const updated = new Map()
  const added = []
  named.forEach((row, i) => {
    const player = matches[i]
    if (!player) {
      const pid = nextPID++
      changedPids.add(pid)
      added.push(newRosterPlayer(row, { pid, teamTid, year: season, startingRoster }))
      return
    }
    if (row.typed?.length === 0 && onRoster(player)) return // pre-filled and untouched
    const next = {
      ...applyRosterRow(player, row, { teamTid, year: season, isCurrent: isHeadlineSeason(player) }),
      movementByYear: withoutEarlierDepartures(player.movementByYear, season, teamTid),
    }
    if (rosterPlayerChanged(next, player, season)) changedPids.add(player.pid)
    updated.set(player, next)
  })

  const removed = new Set((removePids || []).map(String))
  const players = existing.map((p) => {
    if (updated.has(p)) return updated.get(p)
    if (!removed.has(String(p?.pid)) || !onRoster(p)) return p
    changedPids.add(p.pid)
    return takeOffRoster(p, season)
  })

  return { players: [...players, ...added], changedPids: [...changedPids], nextPID }
}
