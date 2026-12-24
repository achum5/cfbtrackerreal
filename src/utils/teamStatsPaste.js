// Reads a pasted Team Stats reply: one "<away>\t<home>" line per stat, in the
// fixed TEAM_STATS_ROWS order. A stat is placed by its line number, so a line
// lost or added on the way would put every later stat on the wrong row.
import { TEAM_STATS_ROWS } from '../services/sheetsService'
import { splitTsv } from './tsvParse'

// "First Downs" -> "firstDowns" — the camelCase key team-stats values are
// stored under in teamStatsByTid. Matches the sheet reader + paste parser
// exactly, so existing data round-trips back into the grid by the same key.
export const teamStatKey = (label) => label
  .toLowerCase()
  .replace(/[^a-z0-9]+(.)/g, (_, c) => c.toUpperCase())
  .replace(/^./, (c) => c.toLowerCase())

const cellValue = (v) => {
  const s = String(v ?? '').trim()
  return /^([-–—]+|n\/?a)$/i.test(s) ? '' : s
}

// AIs sometimes wrap the data in prose ("Here you go!", a trailing note); those
// survive splitTsv as single non-numeric cells. A lone numeric cell is a real
// "value\t" row whose blank home value collapsed away on trim.
const isDataRow = (cells) => cells.length >= 2 || !Number.isNaN(Number(cells[0]))

/** One { away, home } per TEAM_STATS_ROWS entry, blank where nothing was read. */
export function parseTeamStatsPaste(text) {
  // A stat that isn't on the screenshot is a line with only its tab, which
  // splitTsv takes for an empty line and drops. Mark both cells blank first.
  const marked = String(text ?? '').replace(/^[^\S\n]*\t[^\S\n]*$/gm, '-\t-')
  const parsed = splitTsv(marked).map((cells) => cells.map(cellValue)).filter(isDataRow)
  // A word on both sides of the first line is a "BAMA\tUGA" header.
  if (parsed[0]?.every((c) => /[a-z]/i.test(c))) parsed.shift()
  // If the AI echoed the stat-label column (rows like "First Downs\t18\t21"),
  // key each row to its stat BY LABEL instead of by position — otherwise a
  // label echo, a dropped line, or a reordered line silently shifts every
  // stat onto the wrong row (the same class as the schedule paste bug).
  const labelToIndex = new Map(TEAM_STATS_ROWS.map((label, i) => [teamStatKey(label), i]))
  const labeledCount = parsed.filter((c) => c.length >= 3 && labelToIndex.has(teamStatKey(c[0]))).length
  if (labeledCount > 0 && labeledCount >= Math.min(5, parsed.length)) {
    const out = TEAM_STATS_ROWS.map(() => ({ away: '', home: '' }))
    for (const c of parsed) {
      const idx = labelToIndex.get(teamStatKey(c[0]))
      if (idx != null) out[idx] = { away: c[1] ?? '', home: c[2] ?? '' }
    }
    return out
  }
  return TEAM_STATS_ROWS.map((_, i) => ({ away: parsed[i]?.[0] ?? '', home: parsed[i]?.[1] ?? '' }))
}
