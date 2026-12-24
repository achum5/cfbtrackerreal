// Reading a pasted Top 25, for every place one can be entered (the Top 25 page,
// the Preseason Top 25 and the Final Poll).
import { splitLooseLine } from './tsvParse'

export const POLL_COLUMNS = ['Rank', 'Team']

// "7", "#7", "7.", "7)", "T-7" -> 7
const rankOf = (v) => {
  const m = String(v ?? '').trim().match(/^(?:t-?)?#?(\d{1,2})[.):]?$/i)
  return m ? Number(m[1]) : null
}
const clean = (v) => String(v ?? '').replace(/\*+/g, '').trim()
const isPollRank = (n) => n != null && n >= 1 && n <= 25

/**
 * Pasted rows -> [rank, team] rows. Takes what AIs actually answer with: tabs,
 * a table, "1. Georgia", "#1 Georgia", "Georgia<tab>1", or names in order.
 * Also runs on the grid's own rows, so a rank with no team is kept.
 */
export function normalizePollRows(rows) {
  const parsed = []
  for (const row of rows || []) {
    const cells = (row.length === 1 ? splitLooseLine(row[0]) : row)?.map(clean)
    if (!cells) continue // a table's divider line
    const filled = cells.filter(Boolean)
    if (filled.length === 0) continue
    const [first, second] = filled
    if (/^(rank|rk|#|team|school)$/i.test(first)) continue // header row
    const lead = rankOf(first)
    if (lead != null) {
      parsed.push({ rank: lead, team: second || '' })
      continue
    }
    const inline = first.match(/^(?:t-?)?#?(\d{1,2})(?:[.):]\s*|\s+[-–—]?\s*)(\S.*)$/i)
    if (inline) {
      parsed.push({ rank: Number(inline[1]), team: inline[2] })
      continue
    }
    if (filled.length === 1 && (/[:.!?]$/.test(first) || first.length > 45)) continue // a sentence, not a team
    parsed.push({ rank: null, team: first, after: rankOf(second) })
  }
  // "Georgia<tab>1": the second column is the rank only if it reads as one all
  // the way down. A column of wins or votes repeats or runs past 25.
  const named = parsed.filter((p) => p.rank == null)
  const afters = named.map((p) => p.after)
  const rankAfter = named.length > 1 && afters.every(isPollRank) && new Set(afters).size === afters.length
  let last = 0
  const out = []
  for (const p of parsed) {
    const rank = p.rank ?? (rankAfter ? p.after : last + 1)
    if (!isPollRank(rank)) continue
    last = Math.max(last, rank)
    out.push([String(rank), p.team])
  }
  return out
}

/** A saved poll as grid text: one row for each rank 1–25, blank where empty. */
export function pollGridText(nameAtRank) {
  return Array.from({ length: 25 }, (_, i) => `${i + 1}\t${nameAtRank(i + 1) || ''}`).join('\n')
}

/** The AI instructions for one poll. */
export function pollPromptStructure(what) {
  return `Output the Top 25 poll for ONE week: ${what}.

═══════════════════════════════════════════════════════════
CRITICAL RULES — read before anything else
═══════════════════════════════════════════════════════════
1. EXACTLY 2 tab-separated fields per line: Rank<TAB>Team name.
2. Rank is an integer 1–25, in ascending order (1 first). Output at most 25 lines.
3. Team is a team name copied exactly from the list at the bottom — NEVER an abbreviation, nickname or mascot.
4. Each team name appears AT MOST ONCE. Omit any rank you cannot see — never guess.
5. NO header row, NO commentary inside the data, NO commas.

═══════════════════════════════════════════════════════════
REQUIRED OUTPUT FORMAT
═══════════════════════════════════════════════════════════
=== TOP 25 ===
1\\t<Rank 1 name>
2\\t<Rank 2 name>
…
25\\t<Rank 25 name>`
}
