// The team stats grid of one game <-> text. Every line leads with its stat
// name so a missing or moved line can't shift the rest; a reply that only
// lists values is placed by order.

import { TEAM_STATS_ROWS } from '../services/sheetsService'
import { splitFixedOrder, splitTsvTolerant } from './tsvParse'

// "First Downs" -> "firstDowns" — the camelCase key team-stats values are
// stored under in teamStatsByTid. Matches the sheet reader + paste parser
// exactly, so existing data round-trips back into the grid by the same key.
export const teamStatKey = (label) => label
  .toLowerCase()
  .replace(/[^a-z0-9]+(.)/g, (_, c) => c.toUpperCase())
  .replace(/^./, (c) => c.toLowerCase())

const squash = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const LABELS = TEAM_STATS_ROWS.map(squash)
// "-" and "N/A" are how a reply writes a stat that isn't on screen.
const value = (v) => {
  const s = String(v ?? '').trim()
  return /^([-–—]+|n\/?a)$/i.test(s) ? '' : s
}
const statRow = (cells, from) => ({ away: value(cells?.[from]), home: value(cells?.[from + 1]) })

// "<away>\t<home>". A lone number is a line whose blank home value was
// trimmed off; a lone sentence is the AI talking.
// A word in both cells is a "BAMA\tUGA" header.
const isValueRow = (cells) => (cells.length >= 2
  ? !cells.slice(0, 2).every((c) => /[a-z]/i.test(value(c)))
  : !Number.isNaN(Number(cells[0])))

export const emptyStatRows = () => TEAM_STATS_ROWS.map(() => ({ away: '', home: '' }))

export function parseTeamStatRows(text) {
  const named = splitTsvTolerant(text).filter((cells) => LABELS.includes(squash(cells[0])))
  if (named.length === 0) {
    const rows = splitFixedOrder(text, TEAM_STATS_ROWS.length, isValueRow)
    return TEAM_STATS_ROWS.map((_, i) => statRow(rows[i], 0))
  }
  const out = emptyStatRows()
  for (const cells of named) out[LABELS.indexOf(squash(cells[0]))] = statRow(cells, 1)
  return out
}

export const serializeTeamStatRows = (rows) =>
  rows.map((r, i) => `${TEAM_STATS_ROWS[i]}\t${r.away}\t${r.home}`).join('\n')

/** A pasted reply over the grid: a value the reply left blank keeps what's there. */
export const mergeTeamStatRows = (current, pasted) =>
  pasted.map((r, i) => ({ away: r.away || current[i]?.away || '', home: r.home || current[i]?.home || '' }))
