// Recruiting Targets — pure reconciliation + classification logic.
//
// A "target" is a real player record (lives in dynasty.players / the players
// subcollection) that is being TRACKED but not necessarily committed yet. It is
// the same record type as a commitment, one stage earlier in the funnel:
//
//   SCOUTED/UNSCOUTED TARGET  (isTarget, teamsByYear empty)
//        │  Commitment resolves to a tid (blank = your team)
//        ▼
//   NORMAL RECRUIT at that tid (teamsByYear[year+1]=tid, isRecruit, freshman next season)
//
// This module is intentionally UI-free and side-effect-free so it can be unit
// tested and reused by the sheet reader, the in-app resolution modal, and the
// dashboard. See docs/RECRUITING_TARGETS_SPEC.md (esp. §13) for the design and
// the simulation findings this implementation is built to avoid:
//   B1 — never global-name auto-merge / never auto-transfer a rostered player.
//   B2 — open targets are NOT marked isRecruit / are NOT enrolled.
//   B3 — "commits elsewhere" enrolls at the OTHER tid with no portal/movement.
//   M1 — only committed-TO-YOU records are returned for recruitingCommitments.
//   M3 — the committed school is resolved to a numeric tid once, dynasty-aware.

import { normalizePlayerName } from './playerMatching'
import { getTidFromTeamName, resolveTid } from '../data/teamRegistry'
import { carryRecruitingNilForward } from '../data/playerNilModel'
import { applyPreviousSchool } from './previousSchool'

// Sentinel the Targets sheet/prompt uses in the Commitment column for an
// uncommitted prospect. Blank is reserved for "committed to your team" so the
// commit-only (today's) flow is unchanged.
export const PURSUING = 'Uncommitted'

const CLASS_TO_YEAR = {
  HS: 'Fr', 'JUCO Fr': 'So', 'JUCO So': 'Jr', 'JUCO Jr': 'Sr',
  Fr: 'Fr', 'RS Fr': 'RS Fr', So: 'So', 'RS So': 'RS So',
  Jr: 'Jr', 'RS Jr': 'RS Jr', Sr: 'Sr', 'RS Sr': 'RS Sr',
}

// ── Commitment classification ──────────────────────────────────────────────

// Resolve a Commitment-cell value to a destination tid, dynasty-aware (M3).
// Order: explicit numeric tid → full team name → abbr/tid registry. Returns a
// number or null. Never re-resolve from text on render — call this once at
// entry and persist the numeric tid.
export function resolveCommittedTid(text, dynastyTeams = null) {
  if (text == null) return null
  const s = String(text).trim()
  if (!s) return null
  if (/^-?\d+$/.test(s)) return Number(s)
  const byName = getTidFromTeamName(s, dynastyTeams)
  if (byName != null) return Number(byName)
  const byAbbr = resolveTid(s, dynastyTeams)
  if (byAbbr != null && Number.isFinite(Number(byAbbr))) return Number(byAbbr)
  return null
}

// Classify a Commitment cell into { status, commitmentTid }:
//   ''            → committed to YOU      (back-compat: today's sheet has no col)
//   'Uncommitted' → open target (also accepts legacy 'Pursuing'/'(Pursuing)')
//   team text/tid → committed there (resolved tid)
//   unresolvable  → 'unresolved' (kept open; UI should surface a picker)
export function classifyCommitment(cell, userTid, dynastyTeams = null) {
  const s = (cell == null ? '' : String(cell)).trim()
  if (s === '') return { status: 'committed', commitmentTid: Number(userTid) }
  const low = s.toLowerCase()
  if (low === PURSUING.toLowerCase() || low === 'pursuing' || low === '(pursuing)') {
    return { status: 'open', commitmentTid: null }
  }
  const tid = resolveCommittedTid(s, dynastyTeams)
  if (tid == null) return { status: 'unresolved', commitmentTid: null, raw: s }
  return { status: 'committed', commitmentTid: tid }
}

// ── Target predicates (used by guards in other phases) ─────────────────────

export const isTargetPlayer = (p) => !!p?.isTarget

/**
 * A committed target whose class has joined its team. The year flips at
 * Signing Day (offseason week 6) but signees enroll going into preseason.
 */
export function hasTargetEnrolled(p, dynasty) {
  if (!p?.isTarget || p.commitmentTid == null) return false
  const enrollYear = Number(p.targetYear) + 1
  const year = Number(dynasty?.currentYear)
  if (!Number.isFinite(enrollYear) || !Number.isFinite(year)) return false
  const signing = dynasty.currentPhase === 'offseason' && Number(dynasty.currentWeek) >= 6
  return year > enrollYear || (year === enrollYear && !signing)
}

// An OPEN target — the only kind that must be hidden from generic all-player
// lists. Committed targets (yours or elsewhere) are real freshmen on a roster
// and should appear normally.
export function isOpenTarget(p) {
  if (!p?.isTarget) return false
  if (p.commitmentTid != null) return false
  const tby = p.teamsByYear || {}
  return Object.keys(tby).length === 0
}

export function getTargetStatus(p, userTid) {
  if (!p?.isTarget) return null
  if (p.commitmentTid == null) return 'open'
  return Number(p.commitmentTid) === Number(userTid) ? 'committed_us' : 'committed_elsewhere'
}

/**
 * Does this target belong on MY board?
 *
 * Shared leagues put every member's targets in one dynasty.players array, so
 * every board must filter by the team that's recruiting the player.
 *
 * A target with NO targetTid is legacy (solo dynasties, and anything entered
 * before targets recorded an owner) and stays visible to everyone — filtering
 * those out would blank the board of every existing solo dynasty, which is
 * the overwhelming majority. They get stamped with an owner the next time
 * their board is saved.
 */
export function isMyTarget(p, myTid) {
  if (p?.targetTid == null) return true
  if (myTid == null) return true
  return Number(p.targetTid) === Number(myTid)
}

// ── Field merge helpers ────────────────────────────────────────────────────

const present = (v) => v !== undefined && v !== null && v !== ''
const pick = (rowVal, baseVal) => (present(rowVal) ? rowVal : baseVal)

function mergeAttributes(baseAttrs, rowAttrs) {
  if (rowAttrs && Object.keys(rowAttrs).length) return { ...(baseAttrs || {}), ...rowAttrs }
  return baseAttrs ?? null
}

// Overlay the standard recruit fields from a parsed sheet row onto a base
// record (existing player or a fresh skeleton). Row wins when it has a value —
// a target sheet is a living board, so the latest paste reflects re-scouting.
function mergeRecruitFields(base, row) {
  return {
    ...base,
    name: row.name || base.name,
    position: pick(row.position, base.position) || '',
    archetype: pick(row.archetype, base.archetype) || '',
    // Dev trait is authoritative from the sheet: a value sets it, a blank
    // CLEARS it (traits are hidden until signing day — never presume Normal).
    // Only fall back to the base record when the row omits the field entirely.
    devTrait: row.devTrait !== undefined ? row.devTrait : (base.devTrait ?? ''),
    height: pick(row.height, base.height) || '',
    weight: pick(row.weight, base.weight) || 0,
    hometown: pick(row.hometown, base.hometown) || '',
    state: pick(row.state, base.state) || '',
    stars: row.stars ?? base.stars ?? 0,
    nationalRank: row.nationalRank ?? base.nationalRank ?? null,
    stateRank: row.stateRank ?? base.stateRank ?? null,
    positionRank: row.positionRank ?? base.positionRank ?? null,
    gemBust: pick(row.gemBust, base.gemBust) || '',
    previousTeam: pick(row.previousTeam, base.previousTeam) || '',
    isPortal: row.isPortal ?? base.isPortal ?? false,
    class: pick(row.class, base.class),
    year: base.year || CLASS_TO_YEAR[row.class] || 'Fr',
    attributes: mergeAttributes(base.attributes, row.attributes),
  }
}

// Apply the funnel status to a record. Committed → enroll at the destination tid
// next season (B2/B3). Open/unresolved → tracked only, never isRecruit, never
// enrolled, team:-1 display sentinel.
function applyStatus(record, { status, commitmentTid, classYear, weekKey, recruitingTid }) {
  const r = { ...record, isTarget: true, targetYear: classYear }
  // OWNING TEAM. An open target has team:-1 and an empty teamsByYear (see
  // below), so before this field there was NOTHING on the record saying whose
  // board it belonged to. In a shared league every member reads the same
  // dynasty.players array, so all 14 users' boards rendered every user's
  // targets — "peoples recruiting class is building into other peoples" —
  // and one member tidying their board deleted everyone else's.
  // Preserved on re-save so a target never changes hands by accident.
  if (record?.targetTid != null) r.targetTid = Number(record.targetTid)
  else if (recruitingTid != null && Number.isFinite(Number(recruitingTid))) r.targetTid = Number(recruitingTid)
  if (status === 'committed') {
    const tid = Number(commitmentTid)
    r.commitmentTid = tid
    r.commitWeekKey = weekKey ?? record.commitWeekKey ?? null
    r.team = tid
    r.teamsByYear = { ...(record.teamsByYear || {}), [classYear + 1]: tid }
    // Class for the season they enroll, written the same way every other
    // commit path writes it.
    const enrollClass = CLASS_TO_YEAR[record.class] || record.year || 'Fr'
    r.classByYear = { ...(record.classByYear || {}), [classYear + 1]: enrollClass }
    r.isRecruit = true
    r.recruitYear = classYear
    delete r.unresolvedCommitment
  } else {
    r.commitmentTid = null
    r.commitWeekKey = null
    r.team = -1
    const tby = { ...(record.teamsByYear || {}) }
    delete tby[classYear + 1]
    r.teamsByYear = tby
    r.isRecruit = false
    delete r.recruitYear
    if (status === 'unresolved') r.unresolvedCommitment = true
    else delete r.unresolvedCommitment
  }
  return r
}

// Public: apply a resolution to a SINGLE target player record (the in-app
// resolution modal, §5). Mirrors exactly what the reconciler does per row, so
// the two entry paths stay interchangeable. `commitmentTid == null` reopens it.
export function resolveTargetCommitment(player, { commitmentTid, classYear, weekKey = null, recruitingTid = null } = {}) {
  const status = commitmentTid == null ? 'open' : 'committed'
  return applyStatus(player, { status, commitmentTid, classYear: Number(classYear), weekKey, recruitingTid })
}

const without = (map, year) => {
  const next = { ...(map || {}) }
  delete next[year]
  return next
}

/**
 * What taking back a commitment to `tid`'s `classYear` class does to the
 * player's own record:
 *   null         he stays exactly as he is: he already enrolled, or he only
 *                shares a name with the commitment
 *   'delete'     he exists only as this commitment
 *   a player     he has another season, stats or honors, so he is kept and only
 *                comes off next season's roster
 */
export function takeBackCommitment(player, { tid, classYear, currentYear }) {
  const signed = Number(classYear)
  const enrolls = signed + 1
  if (!player || !Number.isFinite(signed) || enrolls <= Number(currentYear)) return null

  const nextTid = player.teamsByYear?.[enrolls]
  const isTheirs = nextTid != null && nextTid !== ''
    ? Number(nextTid) === Number(tid)
    : player.isRecruit === true && Number(player.recruitYear) === signed
  if (!isTheirs) return null

  const otherSeasons = [
    ...Object.keys(player.teamsByYear || {}),
    ...(player.teamHistory || []).map(stint => stint?.fromYear),
  ].map(Number).filter(y => Number.isFinite(y) && y !== enrolls)
  const hasStats = Object.values(player.statsByYear || {}).some(s => s && Object.keys(s).length > 0)
  const hasHonors = [player.accolades, player.allAmericans, player.allConference].some(list => list?.length > 0)
  if (!otherSeasons.length && !hasStats && !hasHonors) return 'delete'

  const teamsByYear = without(player.teamsByYear, enrolls)
  const next = {
    ...player,
    teamsByYear,
    classByYear: without(player.classByYear, enrolls),
    isRecruit: false,
    commitmentTid: null,
    commitWeekKey: null,
  }
  if (Number(player.recruitYear) === signed) delete next.recruitYear
  const move = player.movementByYear?.[signed]
  if (move?.type === 'arrival') {
    next.movementByYear = without(player.movementByYear, signed)
  } else if (move?.toTid != null && Number(move.toTid) === Number(tid)) {
    next.movementByYear = { ...player.movementByYear, [signed]: { ...move, toTid: null } }
  }
  const lastSeason = Math.max(...Object.keys(teamsByYear).map(Number))
  if (Number(player.team) === Number(tid) && teamsByYear[lastSeason] != null) next.team = teamsByYear[lastSeason]
  return next
}

// Public wrapper: the recruitingCommitments record for a committed-to-you target.
export function buildCommitmentRecord(player) {
  return toCommitmentRecord(player)
}

// The shape stored in recruitingCommitments for a committed-to-you record (M1).
function toCommitmentRecord(p) {
  return {
    pid: p.pid, name: p.name, class: p.class, position: p.position,
    archetype: p.archetype, stars: p.stars, devTrait: p.devTrait,
    nationalRank: p.nationalRank, stateRank: p.stateRank, positionRank: p.positionRank,
    height: p.height, weight: p.weight, hometown: p.hometown, state: p.state,
    gemBust: p.gemBust, previousTeam: p.previousTeam, isPortal: p.isPortal,
    // Carry NIL so a committed recruit round-trips its offer back into the sheet.
    ...(p.nilByYear ? { nilByYear: p.nilByYear } : {}),
  }
}

// ── The reconciler ─────────────────────────────────────────────────────────

/**
 * Reconcile parsed recruiting-sheet rows into the players list.
 *
 * Matching is pid-first; the name fallback is scoped ONLY to existing target
 * records in this class year (B1) — it will NEVER match or auto-transfer a
 * rostered player who happens to share a name. Unmatched rows become new
 * records.
 *
 * @param {Object}   args
 * @param {Array}    args.rows         parsed rows: { name, position, archetype, class,
 *                                     stars, devTrait, gemBust, ranks, height, weight,
 *                                     hometown, state, previousTeam, isPortal,
 *                                     pid?, commitment, attributes? }
 * @param {Array}    args.players      current dynasty.players (not mutated)
 * @param {number}   args.userTid      the user's team tid (blank Commitment ⇒ this)
 * @param {Object}   [args.dynastyTeams]
 * @param {number}   args.classYear    the recruiting class year
 * @param {string}   [args.weekKey]    commit-week key stamped on resolutions
 * @param {number}   [args.startPID]
 * @param {Set}      [args.boardPids] National Board recruits signed elsewhere (boardRecruitsElsewhere):
 *                                     this class's recruits too, so a name match is him
 * @returns {{ players: Array, nextPID: number, committedToUs: Array }}
 */
export function reconcileRecruitingRows({
  rows = [], players = [], userTid, dynastyTeams = null,
  classYear, weekKey = null, startPID, boardPids = null,
}) {
  const yearN = Number(classYear)
  const maxPID = players.reduce((m, p) => Math.max(m, p.pid || 0), 0)
  let nextPID = Math.max(Number(startPID) || 0, maxPID + 1)

  const next = players.map((p) => ({ ...p }))
  const byPid = new Map(next.map((p, i) => [p.pid, i]))

  // Name fallback index: ONLY target records in THIS class year on THIS team's
  // board. Never global, never rostered players — this is the B1 guard against
  // name-hijack merges. Another team's target (a shared league member's, or a
  // second team the same user runs) is never matched: both teams can chase the
  // same recruit, and merging would overwrite that team's record.
  const targetNameIndex = new Map()
  next.forEach((p, i) => {
    const onBoard = !!boardPids?.has(p.pid) && !targetNameIndex.has(normalizePlayerName(p.name))
    if (p.name && (onBoard || (p.isTarget && Number(p.targetYear) === yearN && isMyTarget(p, userTid)))) {
      targetNameIndex.set(normalizePlayerName(p.name), i)
    }
  })

  const committedToUs = []

  // Counts brand-new records created by this call, so each gets a strictly
  // increasing scoutedAt (see below) instead of colliding on the same
  // millisecond when a whole board is pasted in at once.
  let newRecordCount = 0

  for (const row of rows) {
    if (!row?.name) continue
    const { status, commitmentTid } = classifyCommitment(row.commitment, userTid, dynastyTeams)

    let idx = -1
    // A pid match on another team's target is not this row's record (same
    // reason as the name index above); it becomes this team's own target.
    if (row.pid != null && byPid.has(row.pid)) {
      const hit = next[byPid.get(row.pid)]
      if (!(hit?.isTarget && !isMyTarget(hit, userTid))) idx = byPid.get(row.pid)
    }
    if (idx === -1) {
      const key = normalizePlayerName(row.name)
      if (targetNameIndex.has(key)) idx = targetNameIndex.get(key)
    }

    let record
    if (idx !== -1) {
      record = mergeRecruitFields(next[idx], row)
    } else {
      const pid = nextPID++
      record = mergeRecruitFields(
        // scoutedAt stamps the real wall-clock moment this target was first added —
        // unlike pid (a small per-dynasty counter), it's comparable across dynasties,
        // which is what lets the shared Recruiting Database show true add order.
        // The `+ newRecordCount++` offset (same pattern as the Recruiting
        // Database's own local-paste import — see mergeRecruitingDatabaseRows
        // in recruitingDatabaseSync.js) keeps every row in THIS paste from
        // colliding on the exact same millisecond: a synchronous loop over a
        // whole pasted board runs in well under 1ms, so without the offset
        // most/all new rows would tie on scoutedAt and fall back to a
        // tiebreak that doesn't reliably preserve paste order.
        { pid, id: `player-${pid}`, name: row.name, jerseyNumber: '', overall: null, scoutedAt: Date.now() + newRecordCount++ },
        row,
      )
    }

    record = applyStatus(record, { status, commitmentTid, classYear: yearN, weekKey, recruitingTid: userTid })

    // This row is landing in the app right now (paste/AI-fill/import), so it's
    // the freshest version of this recruit — same field the Recruiting
    // Database's Google Sheet sync uses for most-recent-wins conflict resolution.
    record.updatedAt = Date.now()

    // Recruiting NIL offer (CFB 27+): stamp this class year's nilByYear from the
    // sheet's NIL column. Absence-safe — a blank cell never creates the map.
    if (row.nil != null && !isNaN(Number(row.nil))) {
      record = { ...record, nilByYear: { ...(record.nilByYear || {}), [yearN]: Number(row.nil) } }
    }
    // Signing with YOU carries the offer forward as next season's roster-NIL floor.
    if (status === 'committed' && Number(commitmentTid) === Number(userTid)) {
      record = carryRecruitingNilForward(record, yearN)
    }
    // A committed transfer's previous school lands on the durable fields too
    // (previousTeam tid mirror + arrival fromTid), same as the plain commit path.
    if (status === 'committed' && record.isPortal) {
      record = applyPreviousSchool(record, { previousTeam: row.previousTeam, classYear: yearN, teams: dynastyTeams, joiningTid: commitmentTid })
    }

    if (idx !== -1) {
      next[idx] = record
    } else {
      next.push(record)
      byPid.set(record.pid, next.length - 1)
      if (record.isTarget && Number(record.targetYear) === yearN) {
        targetNameIndex.set(normalizePlayerName(record.name), next.length - 1)
      }
    }

    if (status === 'committed' && Number(commitmentTid) === Number(userTid)) {
      committedToUs.push(toCommitmentRecord(record))
    }
  }

  return { players: next, nextPID, committedToUs }
}

/**
 * Split parsed sheet rows into target-concern rows (→ the safe reconciler) and
 * plain commit rows (→ the existing commit logic, which preserves portal /
 * returning-player handling). A row is a target concern when it is:
 *   - Pursuing / unresolved, OR
 *   - committed to a team OTHER than the user (commit-elsewhere), OR
 *   - a match for an existing tracked target (so a target→commit transition
 *     flips the same record instead of being mis-tagged a cross-team transfer), OR
 *   - a match for a National Board recruit (`boardPids`), for the same reason.
 *
 * KEY SAFETY PROPERTY: when every row is a blank/your-team commitment and no
 * tracked targets exist, ALL rows go to `commitRows` in order — the commit-only
 * flow is byte-for-byte unchanged.
 */
export function partitionRecruitingRows(rows, { players = [], userTid, classYear, dynastyTeams = null, boardPids = null }) {
  const yearN = Number(classYear)
  const targetNames = new Set()
  const targetPids = new Set()
  for (const p of players) {
    if (boardPids?.has(p.pid) || (p.isTarget && Number(p.targetYear) === yearN && isMyTarget(p, userTid))) {
      if (p.name) targetNames.add(normalizePlayerName(p.name))
      if (p.pid != null) targetPids.add(p.pid)
    }
  }

  const targetRows = []
  const commitRows = []
  for (const row of rows) {
    const { status, commitmentTid } = classifyCommitment(row.commitment, userTid, dynastyTeams)
    const matchesTarget =
      (row.pid != null && targetPids.has(row.pid)) ||
      (row.name && targetNames.has(normalizePlayerName(row.name)))
    const isTargetConcern =
      status === 'open' ||
      status === 'unresolved' ||
      (status === 'committed' && Number(commitmentTid) !== Number(userTid)) ||
      matchesTarget
    ;(isTargetConcern ? targetRows : commitRows).push(row)
  }
  return { targetRows, commitRows }
}
