// The player editor's season stat boxes. Each box is one field of the saved
// season: [category, field, ...older names the same number was saved under].
// Games and snaps sit on the season itself, so they have no category.
const BOXES = {
  passComp: ['passing', 'cmp', 'comp'],
  passAtt: ['passing', 'att'],
  passYds: ['passing', 'yds'],
  passTD: ['passing', 'td'],
  passInt: ['passing', 'int'],
  passLong: ['passing', 'lng', 'long'],
  sacked: ['passing', 'sacks', 'sacked'],
  rushAtt: ['rushing', 'car', 'att', 'carries'],
  rushYds: ['rushing', 'yds'],
  rushTD: ['rushing', 'td'],
  rushLong: ['rushing', 'lng', 'long'],
  fumbles: ['rushing', 'fum', 'fumbles'],
  receptions: ['receiving', 'rec', 'receptions'],
  recYds: ['receiving', 'yds'],
  recTD: ['receiving', 'td'],
  recLong: ['receiving', 'lng', 'long'],
  drops: ['receiving', 'drops'],
  tfl: ['defense', 'tfl'],
  sacks: ['defense', 'sacks'],
  ints: ['defense', 'int', 'ints'],
  pd: ['defense', 'pd', 'passDeflections'],
  ff: ['defense', 'ff', 'forcedFumbles'],
  fr: ['defense', 'fr', 'fumbleRecoveries'],
  defTD: ['defense', 'td', 'defTD'],
  fgm: ['kicking', 'fgm'],
  fga: ['kicking', 'fga'],
  fgLong: ['kicking', 'lng', 'long'],
  xpm: ['kicking', 'xpm'],
  xpa: ['kicking', 'xpa'],
  punts: ['punting', 'punts'],
  puntYds: ['punting', 'yds'],
  puntLong: ['punting', 'lng', 'long'],
  puntIn20: ['punting', 'in20'],
  touchbacks: ['punting', 'tb', 'touchbacks'],
  krRet: ['kickReturn', 'ret'],
  krYds: ['kickReturn', 'yds'],
  krTD: ['kickReturn', 'td'],
  krLong: ['kickReturn', 'lng', 'long'],
  prRet: ['puntReturn', 'ret'],
  prYds: ['puntReturn', 'yds'],
  prTD: ['puntReturn', 'td'],
  prLong: ['puntReturn', 'lng', 'long'],
  pancakes: ['blocking', 'pancakes'],
  sacksAllowed: ['blocking', 'sacksAllowed'],
  gamesPlayed: [null, 'gamesPlayed', 'games'],
  snapsPlayed: [null, 'snapsPlayed', 'snaps'],
}
const HALVES = new Set(['tfl', 'sacks'])
const TACKLE_FIELDS = ['soloTkl', 'astTkl', 'tackles', 'tkl']

const firstOf = (from, fields) => fields.map(f => from?.[f]).find(v => v != null) ?? ''

/** A saved season as box values. Tackles are one combined number; `assists` has no box of its own. */
export function statsToBoxes(season) {
  const boxes = {}
  for (const [key, [category, ...fields]] of Object.entries(BOXES)) {
    boxes[key] = firstOf(category ? season?.[category] : season, fields)
  }
  const { soloTkl, astTkl } = season?.defense || {}
  boxes.tackles = soloTkl != null || astTkl != null
    ? (soloTkl || 0) + (astTkl || 0)
    : firstOf(season?.defense, ['tackles', 'tkl'])
  boxes.assists = astTkl ?? ''
  return boxes
}

/** What the user typed as a number, or '' for a cleared box. */
export function parseBox(key, text) {
  const n = HALVES.has(key) ? Math.round(parseFloat(text) * 10) / 10 : parseInt(text, 10)
  return Number.isFinite(n) ? n : ''
}

/**
 * Apply the boxes the user changed to a saved season. Everything they did not
 * change stays, including numbers the form has no box for; a cleared box is
 * removed, and a category goes once its last box is cleared.
 */
export function applyBoxEdits(season, edits) {
  const next = { ...(season || {}) }
  const touched = new Set()
  const write = (category, fields, values) => {
    const target = category ? { ...(next[category] || {}) } : next
    for (const field of fields) delete target[field]
    for (const [field, value] of Object.entries(values)) if (value !== '') target[field] = value
    if (category) {
      next[category] = target
      touched.add(category)
    }
  }

  for (const [key, value] of Object.entries(edits)) {
    if (BOXES[key]) {
      const [category, field, ...older] = BOXES[key]
      write(category, [field, ...older], { [field]: value })
    }
  }
  if ('tackles' in edits) {
    const total = edits.tackles
    const assists = total === '' ? '' : Math.min(Number(edits.assists ?? next.defense?.astTkl) || 0, total)
    write('defense', TACKLE_FIELDS, { soloTkl: total === '' ? '' : total - assists, astTkl: assists })
  }

  for (const category of touched) {
    const boxed = Object.values(BOXES).filter(([c]) => c === category).flatMap(([, ...fields]) => fields)
    if (category === 'defense') boxed.push(...TACKLE_FIELDS)
    if (!boxed.some(field => next[category][field] != null)) delete next[category]
  }
  return next
}
