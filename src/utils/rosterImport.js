// Matching imported roster rows to players, and folding a row into the player
// it names. Used by the roster windows (who is missing from this import?) and
// by saveRoster (who does each row update?), so both give the same answer.

import { normalizePlayerName } from './playerMatching'

const has = (v) => v != null && v !== ''
const at = (map, year) => map?.[year] ?? map?.[String(year)]
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase()

/** The roster grid's columns, in order, as the player fields they fill. */
const ROSTER_FIELDS = [
  'firstName', 'lastName', 'position', 'year', 'devTrait', 'jerseyNumber', 'archetype', 'overall',
  'height', 'weight', 'hometown', 'state', 'pictureUrl', 'nil', 'attributes',
]

/**
 * What the user did by hand to a pre-filled row: `typed` = the fields whose cell
 * they changed, `cleared` = the ones they emptied. (A pasted row has neither:
 * its blank cells only mean "not on screen".)
 */
function handEdits(cells, seed) {
  const typed = []
  const cleared = []
  ROSTER_FIELDS.forEach((field, i) => {
    const now = String(cells?.[i] ?? '').trim()
    const was = String(seed[i] ?? '').trim()
    if (now === was) return
    typed.push(field)
    if (now === '') cleared.push(field)
  })
  return { typed, cleared }
}

/** The grid's rows (LocalDataEntry's meta.rows, keyed by pid) as roster rows. */
export function rosterRowsFromGrid(gridRows, parseRow) {
  return (gridRows || []).map(({ cells, seed, key }) => {
    const row = parseRow(cells)
    return row && key != null ? { ...row, pid: key, ...handEdits(cells, seed) } : row
  }).filter(Boolean)
}

const SUFFIX = /\s+(jr|sr|ii|iii|iv|v)$/
const nameParts = (p) => {
  const full = normalizePlayerName(p?.name || `${p?.firstName || ''} ${p?.lastName || ''}`)
  const [first = '', ...rest] = full.replace(SUFFIX, '').split(' ')
  return { full, first, last: rest.join(' ') }
}

// Equal, or one is an initial of the other ("B. Hubbard" / "Bray Hubbard").
// Two different first names are two different people.
const firstNamesFit = (a, b) => !a || !b || a === b
  || (a.length <= 2 && b.startsWith(a[0])) || (b.length <= 2 && a.startsWith(b[0]))

const namesFit = (a, b) => {
  const x = nameParts(a)
  const y = nameParts(b)
  return x.full === y.full || (x.last !== '' && x.last === y.last && firstNamesFit(x.first, y.first))
}

// The same player listed twice (overlapping screenshots): the names fit, no
// field disagrees, and at least two confirm it.
const isRepeat = (a, b) => {
  if (a.pid != null || b.pid != null || !namesFit(a, b)) return false
  let agree = 0
  for (const f of ['position', 'jerseyNumber', 'year', 'overall', 'height', 'weight']) {
    if (!has(a[f]) || !has(b[f])) continue
    if (!same(a[f], b[f])) return false
    agree++
  }
  return agree >= 2
}

const likeness = (row, p, year) =>
  (has(row.position) && has(p.position) && same(row.position, p.position) ? 2 : 0) +
  (has(row.jerseyNumber) && has(p.jerseyNumber) && same(row.jerseyNumber, p.jerseyNumber) ? 2 : 0) +
  (has(row.year) && has(at(p.classByYear, year)) && same(row.year, at(p.classByYear, year)) ? 1 : 0)

/**
 * @param {Array}    rows      readRosterFromRosterSheet rows (`pid` on a pre-filled row)
 * @param {Array}    players   every player in the dynasty
 * @param {object}   team      { teamTid, teamAbbr, year, onRoster(player) } — the roster being entered
 * @returns {{ rows: Array, matches: Array, missing: Array }} the rows without
 *   repeats, the player each one names (null = new), and the players on that
 *   roster no row names
 */
export function matchRosterRows(rows, players, { teamTid, teamAbbr, year, onRoster }) {
  const list = []
  for (const row of rows || []) if (!list.some((r) => isRepeat(r, row))) list.push(row)

  const matches = list.map(() => null)
  const used = new Set()
  const take = (i, player) => { matches[i] = player; used.add(player) }
  const open = () => list.map((_, i) => i).filter((i) => !matches[i])

  list.forEach((row, i) => {
    if (row.pid == null) return
    const player = (players || []).find((p) => p && !used.has(p) && String(p.pid) === String(row.pid))
    if (player) take(i, player)
  })

  const roster = (players || []).filter((p) => p && onRoster(p))
  // Not on this season's roster but still this team's: someone wrongly marked as
  // gone, whom the user is putting back. Only with a season close to this one
  // on record — a graduate from years ago who shares a name is someone else.
  const former = (players || []).filter((p) => {
    if (!p || onRoster(p) || !(Number(p.team) === Number(teamTid) || (teamAbbr && p.team === teamAbbr))) return false
    if (p.isRecruit && Number(p.recruitYear) >= Number(year)) return false
    const seasons = [...Object.keys(p.teamsByYear || {}), ...Object.keys(p.classByYear || {})].map(Number).filter(Number.isFinite)
    return seasons.length === 0 || seasons.some((y) => Math.abs(y - Number(year)) <= 2)
  })

  for (const pool of [roster, former]) {
    // Same name; when several share it, whoever's position or number agrees.
    for (const sure of [true, false]) {
      for (const i of open()) {
        const name = nameParts(list[i]).full
        if (!name) continue
        const best = pool
          .filter((p) => !used.has(p) && nameParts(p).full === name)
          .sort((a, b) => likeness(list[i], b, year) - likeness(list[i], a, year))[0]
        if (best && (!sure || likeness(list[i], best, year) >= 2)) take(i, best)
      }
    }
    // Abbreviated first name or a missing suffix: last name plus number or
    // position, and only when that points at exactly one player.
    for (const i of open()) {
      const fits = pool.filter((p) => !used.has(p) && nameParts(list[i]).last && namesFit(list[i], p))
      for (const f of ['jerseyNumber', 'position']) {
        const hits = has(list[i][f]) ? fits.filter((p) => has(p[f]) && same(p[f], list[i][f])) : []
        if (hits.length === 1) { take(i, hits[0]); break }
      }
    }
  }

  return { rows: list, matches, missing: roster.filter((p) => !used.has(p)) }
}

/**
 * The player after a roster row. A blank cell keeps what he has unless the user
 * emptied it by hand, and a pre-filled row (`typed` set) changes only the cells
 * the user changed. `isCurrent` = this season is the one his headline fields
 * (class, overall, position, team…) describe; for an older season only that
 * season's own entries change.
 */
export function applyRosterRow(existing, row, { teamTid, year, isCurrent }) {
  const typed = new Set(row.typed || [])
  const cleared = new Set(row.cleared || [])
  const given = (f) => (row.typed && !typed.has(f) ? null : row[f])
  const next = { ...existing, teamsByYear: { ...(existing.teamsByYear || {}), [year]: teamTid } }
  if (existing.isHonorOnly) next.isHonorOnly = false
  const set = (f) => {
    if (cleared.has(f)) next[f] = ''
    else if (has(given(f))) next[f] = given(f)
  }

  if (typed.has('firstName') || typed.has('lastName') || !existing.name) {
    next.firstName = row.firstName
    next.lastName = row.lastName
    next.name = row.name
  }
  for (const f of ['height', 'hometown', 'state', 'pictureUrl']) set(f)
  for (const f of ['jerseyNumber', 'archetype', 'weight']) {
    if (isCurrent || typed.has(f) || !has(existing[f])) set(f)
  }
  if (isCurrent) {
    next.team = teamTid
    for (const f of ['position', 'year', 'overall']) if (given(f)) next[f] = given(f)
    set('devTrait')
  } else if (has(given('position')) && !same(given('position'), at(existing.positionByYear, year) || existing.position || '')) {
    next.positionByYear = { ...(existing.positionByYear || {}), [year]: given('position') }
  }

  const stamp = (map, v) => { next[map] = { ...(existing[map] || {}), [year]: v } }
  for (const [map, f] of [['classByYear', 'year'], ['overallByYear', 'overall'], ['devTraitByYear', 'devTrait']]) {
    const v = given(f) || at(existing[map], year) || (isCurrent && existing[f])
    if (v) stamp(map, v)
  }
  if (cleared.has('devTrait')) stamp('devTraitByYear', '')
  if (given('nil') != null) stamp('nilByYear', given('nil'))
  const ratings = given('attributes')
  if (ratings && Object.keys(ratings).length) {
    // A screenshot shows some of the ratings; a cell edited by hand is the whole set.
    stamp('attributesByYear', typed.has('attributes') ? ratings : { ...(at(existing.attributesByYear, year) || {}), ...ratings })
  }
  return next
}

/**
 * Ask about roster players the import leaves out, then save. Resolves false
 * when the user backs out (nothing saved).
 */
export async function saveRosterImport({ rows, removedPids = [], players, team, confirm, onSave }) {
  const { missing } = matchRosterRows(rows, players, team)
  const removed = new Set(removedPids.filter((p) => p != null).map(String))
  const unmentioned = missing.filter((p) => !removed.has(String(p.pid)))
  const removePids = missing.filter((p) => removed.has(String(p.pid))).map((p) => p.pid)
  if (unmentioned.length > 0) {
    const n = unmentioned.length
    const names = unmentioned.slice(0, 5).map((p) => p.name).join(', ')
    const answer = await confirm({
      title: n === 1 ? "1 player on this roster isn't in the import" : `${n} players on this roster aren't in the import`,
      message: `${names}${n > 5 ? ` and ${n - 5} more` : ''}. Keep them on the ${team.year} roster, or take them off? Their stats and history stay either way.`,
      confirmLabel: n === 1 ? 'Keep' : 'Keep them',
      extraLabel: n === 1 ? 'Remove' : 'Remove them',
    })
    if (!answer) return false
    if (answer === 'extra') removePids.push(...unmentioned.map((p) => p.pid))
  }
  await onSave(rows, { removePids })
  return true
}
