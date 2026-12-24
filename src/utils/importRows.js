// Shared rules for turning an imported list into a save.
//
// Pasting replaces the entry grid, so "not in the import" only means "not in
// the reply". A saved row goes away when the user deleted its own pre-filled
// row (LocalDataEntry's `meta.removed`), never because a paste left it out.

import { normalizePlayerName } from './playerMatching'

/** Stop an import that produced nothing, so it can't be saved over real data. */
export function requireImportRows(rows) {
  if (!rows?.length) {
    throw new Error("No rows could be read from that paste, so nothing was saved. Paste the AI's whole reply and try again.")
  }
  return rows
}

/** The pre-filled rows (their original cells + key) the user deleted, or renamed in place. */
export function removedByHand(meta, identityCols = [0]) {
  const id = (cells) => identityCols.map((i) => normalizePlayerName(cells?.[i])).join('|')
  const renamed = (meta?.rows || []).filter((r) => r.seed && id(r.seed) !== id(r.cells))
  return [...(meta?.removed || []), ...renamed.map(({ seed, key }) => ({ seed, key }))]
}

/** True when no pre-filled row is left in the grid: a paste replaced it, or it started empty. */
export const pastedOver = (meta) => !(meta?.rows || []).some((r) => r.seed)

/** The rows that aren't an untouched pre-filled one: pasted, added or edited. */
export const changedRows = (meta) =>
  (meta?.rows || []).filter((r) => !r.seed || r.seed.join('\t') !== r.cells.join('\t')).map((r) => r.cells)

const rowName = (r) => normalizePlayerName(r?.playerName ?? r?.name)

/**
 * Split the saved rows an import doesn't name into the ones to keep and the
 * ones the user removed. `removedNames` null = the import is the whole list
 * (a pre-filled Google Sheet), so everything unlisted was removed.
 */
export function splitUnlisted(savedRows, importedRows, removedNames = null) {
  const listed = new Set((importedRows || []).map(rowName))
  const listedPids = new Set((importedRows || []).map((r) => r?.pid).filter((p) => p != null).map(String))
  const unlisted = (savedRows || []).filter((r) => rowName(r) && !listed.has(rowName(r)) && !(r.pid != null && listedPids.has(String(r.pid))))
  if (removedNames == null) return { kept: [], dropped: unlisted }
  const gone = new Set(removedNames.map(normalizePlayerName))
  return {
    kept: unlisted.filter((r) => !gone.has(rowName(r))),
    dropped: unlisted.filter((r) => gone.has(rowName(r))),
  }
}

/** Stop an import with a team name the app doesn't know ({ team1, team1Tid, … } rows). */
export function requireKnownTeams(rows) {
  const unknown = (rows || []).flatMap((r) => [[r.team1, r.team1Tid], [r.team2, r.team2Tid]])
    .filter(([name, tid]) => name && tid == null).map(([name]) => name)
  if (unknown.length) throw new Error(`Could not match ${listNames(unknown)} to a team. Fix the name and import again.`)
}

/**
 * A by-year ledger holds the rows of every team the dynasty controls. `others`
 * = the ones whose player was on another team that season; an import for this
 * team never touches those.
 */
export function splitByTeam(rows, players, { onTeam, year }) {
  if (!rows?.length) return { own: [], others: [] }
  const byPid = new Map((players || []).map((p) => [String(p?.pid), p]))
  const isOther = (row) => {
    const player = row?.pid == null ? null : byPid.get(String(row.pid))
    return !!player && !onTeam(player) && (player.teamsByYear?.[year] ?? player.teamsByYear?.[String(year)]) != null
  }
  return { own: rows.filter((r) => !isOther(r)), others: rows.filter(isOther) }
}

const listNames = (names) => `${names.slice(0, 8).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}`

/** Stop an import none of whose rows named a player on the roster. */
export function requireMatches(rows, unmatchedNames) {
  if (rows?.length > 0 && unmatchedNames.length === rows.length) {
    throw new Error(`Nobody in this import is on the roster, so nothing was saved: ${listNames(unmatchedNames)}.`)
  }
}

/** "Saved, but 2 names did not match anyone on the roster: …" — null when all matched. */
export function unmatchedNamesMessage(names) {
  if (!names?.length) return null
  return `Saved, but ${names.length} name${names.length === 1 ? '' : 's'} did not match anyone on the roster: ` +
    `${listNames(names)}. Fix the name${names.length === 1 ? '' : 's'} and import again.`
}

const isBlank = (v) => v == null || v === '' || v === 0
const sameCommit = (a, b) => (a?.pid != null && b?.pid != null
  ? String(a.pid) === String(b.pid)
  : rowName(a) !== '' && rowName(a) === rowName(b))

/**
 * Recruiting commitments after an import. `current` holds one list per week;
 * an imported recruit updates his record wherever it already is, a new one
 * joins `bucket`, and only `removed` recruits leave.
 */
export function mergeCommitments(current, incoming, { bucket, removed = [] }) {
  const placed = new Set()
  const next = {}
  for (const [week, commits] of Object.entries(current || {})) {
    if (!Array.isArray(commits)) { next[week] = commits; continue }
    next[week] = commits
      .map((commit) => {
        const i = incoming.findIndex((r) => sameCommit(r, commit))
        if (i === -1) return commit
        placed.add(i)
        const merged = { ...commit }
        // Dev trait is hidden until signing day: a blank clears it, as it does
        // on the player. Any other blank just wasn't on screen.
        for (const [k, v] of Object.entries(incoming[i])) if (k === 'devTrait' || !isBlank(v)) merged[k] = v
        return merged
      })
      .filter((commit) => incoming.some((r) => sameCommit(r, commit)) || !removed.some((r) => sameCommit(r, commit)))
  }
  const fresh = incoming.filter((_, i) => !placed.has(i))
  next[bucket] = [...(Array.isArray(next[bucket]) ? next[bucket] : []), ...fresh]
  return next
}

/** Imported target rows that are open or committed elsewhere, so they can't sit in this team's class. */
export function targetsNotOurs(targetRows, committedToUs) {
  return (targetRows || []).filter((r) => !(committedToUs || []).some((c) => sameCommit(c, r)))
}
