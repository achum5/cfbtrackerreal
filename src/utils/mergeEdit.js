// How the records in a dynasty's saved lists are told apart.
const RECORD_ID = { players: 'pid', recruitingDatabasePlayers: 'pid', games: 'id' }

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)

const byId = (list, idField) => {
  const map = new Map()
  for (const row of list || []) {
    if (row?.[idField] == null || map.has(String(row[idField]))) return null
    map.set(String(row[idField]), row)
  }
  return map
}

// Keys of `before` and `mine` show what the edit changed or removed. Keys only
// `theirs` has were added since and stay.
function mergeEntries(theirs, before, mine) {
  const out = new Map(theirs)
  for (const key of new Set([...before.keys(), ...mine.keys()])) {
    if (!mine.has(key)) out.delete(key)
    else if (theirs.has(key)) out.set(key, mergeValue(theirs.get(key), before.get(key), mine.get(key)))
    else if (!before.has(key) || !same(before.get(key), mine.get(key))) out.set(key, mine.get(key))
  }
  return out
}

function mergeValue(theirs, before, mine, idField) {
  if (same(mine, before) || same(mine, theirs)) return theirs
  if (same(theirs, before)) return mine
  if (isMap(theirs) && isMap(mine) && (before == null || isMap(before))) {
    const entries = [theirs, before || {}, mine].map(v => new Map(Object.entries(v)))
    return Object.fromEntries(mergeEntries(...entries))
  }
  if (idField && Array.isArray(mine)) {
    const rows = [theirs, before, mine].map(list => byId(list, idField))
    if (rows.every(Boolean)) return [...mergeEntries(...rows).values()]
  }
  return mine
}

/**
 * An edit made on a copy of a dynasty that was behind: another tab had saved,
 * or the rest of the dynasty had not loaded yet.
 * @param {Object} theirs - the up-to-date dynasty
 * @param {Object} before - the copy the edit was made on
 * @param {Object} edit - the edited fields
 * @returns {Object} the same fields, with what the edit changed applied to the
 *   up-to-date dynasty. Where both changed the same thing, the edit wins.
 */
export function mergeEdit(theirs, before, edit) {
  return Object.fromEntries(Object.entries(edit).map(([field, mine]) => [
    field,
    // "teams.42.name" writes one spot in what is stored; nothing to merge.
    field.includes('.') ? mine : mergeValue(theirs[field], before[field], mine, RECORD_ID[field]),
  ]))
}
