// National Board: recruits from around the country the user follows, whether or
// not they are on the user's own Targets board. Stored league-wide as
//
//   nationalCommitsByYear[classYear] = [{ pid, name, position, stars,
//     nationalRank, offers: [tid | text], committedTo, linked? }]
//
// `pid` points at the recruit's one player record. The board makes that record
// once he has picked a school, unless he already has one (he is a target, or
// signed with the user): then the row is `linked` to it and the board never
// deletes it. A recruit with no school yet and no record is a row on its own.

import { getTidFromTeamName, getTidFromAbbr, resolveTid, TEAMS } from '../data/teamRegistry'
import { getAllMovements, getPlayerClass, getPlayerOverall, getPlayerTid, getRosterYears } from '../data/rosterModel'
import { normalizePlayerName } from './playerMatching'
import { isMyTarget } from './recruitingTargets'
import { currentRecruitingYear } from '../editions'

export const BOARD_COLUMNS = ['Recruit', 'Pos', 'Stars', 'Rank', 'Offers', 'Committed To']

/** The class being recruited now: the year flips entering Signing Day (offseason week 6). */
export function boardClassYear(dynasty) {
  const flipped = dynasty?.currentPhase === 'offseason' && Number(dynasty.currentWeek) >= 6
  return flipped ? Number(dynasty.currentYear) - 1 : currentRecruitingYear(dynasty)
}

export function resolveSchool(value, dynasty) {
  if (typeof value === 'number') return value
  const text = String(value ?? '').trim()
  if (!text) return null
  return getTidFromTeamName(text, dynasty?.teams) || getTidFromAbbr(text, dynasty) || resolveTid(text, dynasty?.teams || TEAMS) || null
}

/** A school as text that reads back as the same school. */
export function schoolText(value, dynasty) {
  if (typeof value !== 'number') return String(value ?? '')
  const team = { ...TEAMS[value], ...dynasty?.teams?.[value] }
  return [team.teamName, team.name, team.abbr].find((t) => t && resolveSchool(t, dynasty) === value) || team.name || String(value)
}

const num = (text) => {
  const digits = String(text ?? '').replace(/[^0-9]/g, '')
  return digits === '' ? null : Number(digits)
}

/** Grid cells → rows, each carrying the pid its recruit is already tracked under. */
export function parseBoardRows(cellRows, savedRows) {
  const byName = new Map((savedRows || []).filter((r) => r?.name).map((r) => [normalizePlayerName(r.name), r]))
  const rows = new Map()
  for (const cells of cellRows || []) {
    const name = String(cells[0] ?? '').trim()
    if (!name) continue
    const stars = num(cells[2])
    const rank = num(cells[3])
    // Listed twice in one paste (two screenshots overlapping) is still one recruit.
    rows.set(`${normalizePlayerName(name)}|${String(cells[1] ?? '').trim().toUpperCase()}`, {
      pid: byName.get(normalizePlayerName(name))?.pid ?? null,
      name,
      position: String(cells[1] ?? '').trim().toUpperCase(),
      stars: stars >= 1 && stars <= 5 ? stars : null,
      nationalRank: rank >= 1 ? rank : null,
      offers: String(cells[4] ?? '').split(/[,;]/).map((s) => s.trim()).filter(Boolean),
      committedTo: String(cells[5] ?? '').trim(),
    })
  }
  return [...rows.values()]
}

const inClass = (p, year) =>
  (p?.isTarget && Number(p.targetYear) === Number(year)) || (p?.recruitYear != null && Number(p.recruitYear) === Number(year))

/**
 * The player record a board row belongs to: its pid, else the one recruit of
 * that class with that name. Never a player outside the class, so a veteran who
 * shares the name is left alone.
 */
export function playerFinder(players, year, myTid) {
  const byPid = new Map()
  const byName = new Map()
  for (const p of players || []) {
    if (p?.pid == null) continue
    byPid.set(String(p.pid), p)
    if (!inClass(p, year)) continue
    const key = normalizePlayerName(p.name)
    byName.set(key, [...(byName.get(key) || []), p])
  }
  return (row) => {
    const linked = row?.pid == null ? null : byPid.get(String(row.pid))
    if (linked) return linked
    const all = byName.get(normalizePlayerName(row?.name)) || []
    // In a shared league two teams can each keep a target record for him: use ours.
    const mine = all.filter((p) => !p.isTarget || isMyTarget(p, myTid))
    const named = mine.length ? mine : all
    if (named.length < 2) return named[0] || null
    const samePosition = named.filter((p) => p.position === row.position)
    return samePosition.length === 1 ? samePosition[0] : null
  }
}

/** Where he signed: his own record knows best, the row's text is the fallback. */
function landedTid(row, player, year, dynasty) {
  const tid = player?.commitmentTid ?? player?.teamsByYear?.[Number(year) + 1]
  return tid != null && tid !== '' && Number(tid) > 0 ? Number(tid) : resolveSchool(row.committedTo, dynasty)
}

const honorText = (player) => {
  const count = (list) => (Array.isArray(list) ? list.length : 0)
  const parts = [[count(player.accolades), 'award'], [count(player.allAmericans), 'All-American'], [count(player.allConference), 'All-Conference']]
  return parts.filter(([n]) => n > 0).map(([n, label]) => (label === 'award' ? `${n} award${n > 1 ? 's' : ''}` : `${n > 1 ? `${n}× ` : ''}${label}`))
}

const roundText = (round) => (round == null || round === '' ? '' : `, ${/^\d+$/.test(String(round)) ? `round ${round}` : String(round).toLowerCase()}`)

/**
 * What became of a signed recruit.
 * stage: 'open' | 'signed' (not enrolled yet) | 'playing' | 'done'
 */
export function recruitCareer(player, year, dynasty) {
  const now = Number(dynasty?.currentYear)
  const enrolls = Number(year) + 1
  const seasons = getRosterYears(player).filter((y) => y >= enrolls)
  const path = seasons.map((y) => Number(getPlayerTid(player, y))).filter((t) => t > 0).filter((t, i, all) => t !== all[i - 1])
  if (!seasons.length) return { stage: 'open', text: '', path, honors: [] }
  const honors = honorText(player)
  const last = seasons[seasons.length - 1]
  const exit = Object.entries(getAllMovements(player)).map(([y, m]) => [Number(y), m])
    .filter(([y, m]) => y >= last && (m?.departure === 'pro_draft' || m?.departure === 'graduated')).pop()
  if (exit || player.draftRound) {
    const [exitYear, move] = exit || [Number(player.draftYear) || last, {}]
    const drafted = move.departure === 'pro_draft' || !!player.draftRound
    return { stage: 'done', text: drafted ? `Drafted ${exitYear}${roundText(move.draftRound || player.draftRound)}` : `Graduated ${exitYear}`, path, honors }
  }
  if (now < enrolls || (now === enrolls && dynasty?.currentPhase === 'offseason')) return { stage: 'signed', text: `Enrolls in ${enrolls}`, path, honors }
  if (last < now) return { stage: 'done', text: `Last season ${last}`, path, honors }
  const overall = getPlayerOverall(player, now, { currentYear: now })
  return { stage: 'playing', text: [getPlayerClass(player, now, { currentYear: now }), overall ? `${overall} OVR` : ''].filter(Boolean).join(', '), path, honors }
}

/** Board rows ready to show, best rank first. */
export function nationalBoardRows(dynasty, year, myTid) {
  const find = playerFinder(dynasty?.players, year, myTid)
  return (dynasty?.nationalCommitsByYear?.[year] || []).filter((r) => r?.name).map((row) => {
    const player = find(row)
    const tid = landedTid(row, player, year, dynasty)
    return {
      ...row,
      year: Number(year),
      player,
      position: row.position || player?.position || '',
      stars: row.stars || player?.stars || null,
      nationalRank: row.nationalRank ?? player?.nationalRank ?? null,
      offers: (row.offers || []).map((o) => resolveSchool(o, dynasty) ?? o),
      landedTid: tid,
      landedText: tid == null ? row.committedTo || '' : '',
      onMyBoard: !!player?.isTarget && isMyTarget(player, myTid),
      career: player ? recruitCareer(player, year, dynasty) : { stage: 'open', text: '', path: [], honors: [] },
    }
  }).sort((a, b) => (a.nationalRank ?? Infinity) - (b.nationalRank ?? Infinity) || (b.stars || 0) - (a.stars || 0) || a.name.localeCompare(b.name))
}

/** A shown row as the entry grid's cells. */
export const boardRowCells = (row, dynasty) => [
  row.name, row.position, row.stars ? String(row.stars) : '', row.nationalRank ? String(row.nationalRank) : '',
  row.offers.map((o) => schoolText(o, dynasty)).join(', '),
  row.landedTid != null ? schoolText(row.landedTid, dynasty) : row.landedText,
]

/**
 * Pids of the recruits this board made a record for and still speaks for: not
 * someone's target, not in the user's own class (`myClass` = its commitments).
 */
export function boardOwnedPids(dynasty, year, myClass = []) {
  const pids = new Set((dynasty?.nationalCommitsByYear?.[year] || []).filter((r) => r?.pid != null && !r.linked).map((r) => String(r.pid)))
  const classPids = new Set(myClass.filter((c) => c?.pid != null).map((c) => String(c.pid)))
  const classNames = new Set(myClass.map((c) => normalizePlayerName(c?.name)))
  return new Set((dynasty?.players || []).filter((p) => pids.has(String(p?.pid)) && !p.isTarget
    && !classPids.has(String(p.pid)) && !classNames.has(normalizePlayerName(p.name))).map((p) => p.pid))
}

/**
 * Board recruits signed to another school who can still join the user's board
 * or class. Adding one there has to use this record, not start a second one
 * (or read as a transfer from the school he never played for).
 */
export function boardRecruitsElsewhere(dynasty, year, myTid) {
  const enrolls = Number(year) + 1
  const owned = boardOwnedPids(dynasty, year)
  return new Set((dynasty?.players || []).filter((p) => owned.has(p.pid) && Number(p.teamsByYear?.[enrolls]) !== Number(myTid)
    && !getRosterYears(p).some((y) => y > enrolls)).map((p) => p.pid))
}
