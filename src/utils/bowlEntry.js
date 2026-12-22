// Shared logic for the two bowl-score entry grids (Bowl Week 1 / Bowl Week 2)
// and the pages that save what they return.
//
// A grid row is: Bowl Game | Team 1 | Rank 1 | Team 2 | Rank 2 | Score 1 | Score 2
// and a rankings row is: POLL | Team | Rank.
import { getTidFromAbbr } from '../data/teamRegistry'
import { DEFAULT_BOWL_CONFIG } from '../data/cfpConstants'
import { splitLooseLine } from './tsvParse'

// Always pass these to the grid. Without fixed columns it sizes itself to the
// widest row, and a year with no results yet is a list of bare bowl names: the
// grid came up one column wide, with nowhere to type a team or a score.
export const BOWL_ENTRY_COLUMNS = ['Bowl Game', 'Team 1', 'Rank 1', 'Team 2', 'Rank 2', 'Score 1', 'Score 2']

const FIRST_ROUND = /^CFP First Round \(#(\d+) vs #(\d+)\)$/
const isQuarterfinal = (name) => /CFP (QF|Quarterfinal)/i.test(name || '')
const isNum = (v) => /^\d{1,3}$/.test(v)
const isPollLabel = (v) => /^poll:?$/i.test(v)

// Trimmed cells, with the ways an AI writes "nothing here" turned into a blank.
const cleanCells = (row) => row.map((c) => {
  const v = String(c ?? '').trim()
  return /^([-–—]+|n\/?a|nr|unranked|tbd)$/i.test(v) ? '' : v
})

const words = (s) => String(s ?? '').toLowerCase().replace(/[’'.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

// The entry in `bowlNames` that a typed or pasted name means, or null. Accepts
// different case and punctuation, sponsor names ("Valero Alamo Bowl"), a
// shortened name ("Idaho Potato Bowl"), quarterfinals without their "(CFP QF)"
// suffix, and first-round games by their two seeds. Saved bowls are matched by
// exact name, so anything else would never show up in its slot.
export function canonicalBowlName(raw, bowlNames) {
  const name = String(raw ?? '').trim().replace(/^game\s*:\s*/i, '')
  if (!name) return null
  if (bowlNames.includes(name)) return name
  const given = words(name)
  if (/\b(cfp|first round|playoff)\b/.test(given)) {
    const seeds = (given.match(/\d+/g) || []).map(Number)
    const hit = seeds.length === 2 && bowlNames.find((b) => {
      const m = b.match(FIRST_ROUND)
      return m && seeds.includes(Number(m[1])) && seeds.includes(Number(m[2]))
    })
    if (hit) return hit
  }
  const has = (outer, inner) => ` ${outer} `.includes(` ${inner} `)
  const bowls = bowlNames.filter((b) => !FIRST_ROUND.test(b))
    .map((b) => ({ name: b, key: words(b.replace(/\s*\(CFP QF\)\s*$/i, '')) }))
  const inside = bowls.filter((b) => has(given, b.key)).sort((a, b) => b.key.length - a.key.length)
  if (inside.length) return inside[0].name
  // Must end in "bowl": a row with its bowl name missing starts with a team,
  // and "Texas" or "Hawaii" is not the Texas Bowl or the Hawaii Bowl.
  const partial = / bowl$/.test(given) ? bowls.filter((b) => has(b.key, given)) : []
  return partial.length === 1 ? partial[0].name : null
}

// Put a pasted game's cells (everything after the bowl name) back under their
// columns when blank rank cells were dropped on the way. A row that already
// fits is returned as it is, and so is one that can't be read with certainty.
function alignGameCells(cells) {
  const c = [...cells]
  while (c.length && c[c.length - 1] === '') c.pop()
  const at = (i) => c[i] ?? ''
  const isText = (v) => v !== '' && !isNum(v)
  const fits = c.length <= 6 && !isNum(at(0)) && !isNum(at(2)) && ![1, 3, 4, 5].some((i) => isText(at(i)))
  // "Texas 12 Ohio State 31 24": two numbers and an empty last cell are the
  // two scores with the rank missing, never a rank and half a score.
  const oneShort = isNum(at(3)) && isNum(at(4)) && at(5) === ''
  if (fits && !oneShort) return c
  const vals = c.filter((v) => v !== '')
  const teams = vals.map((v, i) => (isNum(v) ? -1 : i)).filter((i) => i >= 0)
  if (teams.length !== 2 || teams[0] !== 0) return c
  const between = vals.slice(1, teams[1])
  const after = vals.slice(teams[1] + 1)
  if (between.length > 1 || after.length < 2 || after.length > 3) return c
  return [vals[0], between[0] || '', vals[teams[1]], after.length === 3 ? after[0] : '', ...after.slice(-2)]
}

// LocalDataEntry `normalizeRows`: turns pasted rows into grid rows, so what the
// user sees in the grid is what will be saved.
export function normalizeBowlRows(rows, bowlNames) {
  const out = []
  for (const row of rows || []) {
    let cells = row
    if (row.length === 1) {
      cells = splitLooseLine(row[0])
      if (!cells) continue
      if (cells.length === 1 && cells[0].split(',').length >= 5) cells = cells[0].split(',')
    }
    cells = cleanCells(cells)
    if (cells.every((c) => c === '')) continue
    if (/^bowl( game| name)?s?$/i.test(cells[0])) continue // header row
    if (isPollLabel(cells[0])) {
      const [a = '', b = ''] = cells.slice(1)
      out.push(isNum(a) ? ['POLL', b, a] : ['POLL', a, b]) // the prompt asks for rank first
      continue
    }
    out.push([canonicalBowlName(cells[0], bowlNames) || cells[0], ...alignGameCells(cells.slice(1))])
  }
  return out
}

// Sort the grid's rows into what can be saved and what can't.
//   rows     — for readBowlGamesFromSheet / readBowlWeek2GamesFromSheet
//              (a rankings row has a blank first cell there)
//   scored   — how many games have two known teams and two scores
//   polls    — how many rankings rows
//   problems — one sentence per row the user filled in that can't be saved
// Rows without scores are fine: that game just hasn't been entered yet.
export function readBowlEntry(rows, { bowlNames, weekLabel, teams }) {
  const games = new Map()
  const polls = []
  const problems = []
  const hasScores = (row) => !!row && row[5] !== '' && row[6] !== ''
  for (const raw of rows || []) {
    const cells = cleanCells(raw)
    const [bowl, team1, rank1, team2, rank2, score1, score2] = BOWL_ENTRY_COLUMNS.map((_, i) => cells[i] ?? '')
    if (isPollLabel(bowl) || (!bowl && team1 && isNum(rank1) && !team2)) {
      const [team, rank] = isNum(team1) ? [rank1, team1] : [team1, rank1]
      if (team && rank) polls.push(['', team, rank])
      continue
    }
    if (!team1 && !team2 && !score1 && !score2) continue
    const name = canonicalBowlName(bowl, bowlNames)
    if (!name) {
      problems.push(bowl ? `"${bowl}" isn't a ${weekLabel} game` : `The row with ${team1 || team2 || 'only scores'} has no bowl name`)
      continue
    }
    if (score1 || score2) {
      const unknown = [team1, team2].find((t) => t && getTidFromAbbr(t.toUpperCase(), teams) == null)
      if (!isNum(score1) || !isNum(score2)) {
        problems.push(`${name} needs a score for both teams`)
        continue
      }
      if (!team1 || !team2) {
        problems.push(`${name} needs both teams`)
        continue
      }
      if (unknown) {
        problems.push(`${name}: "${unknown}" isn't a team in this dynasty`)
        continue
      }
    }
    // The same bowl twice (rows added below the current ones): the later row
    // wins, unless it has no scores and the earlier one does.
    const next = [name, team1, rank1, team2, rank2, score1, score2]
    if (hasScores(games.get(name)) && !hasScores(next)) continue
    games.set(name, next)
  }
  return {
    rows: [...games.values(), ...polls],
    scored: [...games.values()].filter(hasScores).length,
    polls: polls.length,
    problems,
  }
}

// "A; B; C; and 4 more" for a message.
export function describeBowlProblems(problems, max = 3) {
  const rest = problems.length - max
  return [...problems.slice(0, max), ...(rest > 0 ? [`and ${rest} more`] : [])].join('; ')
}

const hasBothScores = (g) => g.team1Score != null && g.team2Score != null

const toSavedShape = (g) => ({
  bowlName: g.bowlName || '',
  team1: g.team1 || '',
  team2: g.team2 || '',
  team1Tid: g.team1Tid ?? null,
  team2Tid: g.team2Tid ?? null,
  team1Score: g.team1Score,
  team2Score: g.team2Score,
  winner: g.winner || null,
})

// Split a Bowl Week 1 entry into what saveCPUBowlGames and saveCFPGames take.
export function splitBowlWeek1Games(bowlGames) {
  const bowls = []
  const firstRound = []
  for (const g of bowlGames.filter(hasBothScores)) {
    if (!g.bowlName?.startsWith('CFP First Round')) {
      bowls.push(toSavedShape(g))
      continue
    }
    const { bowlName, ...rest } = toSavedShape(g)
    const seeds = bowlName.match(/#(\d+) vs #(\d+)/)
    firstRound.push({ ...rest, seed1: seeds ? Number(seeds[1]) : null, seed2: seeds ? Number(seeds[2]) : null })
  }
  return { bowls, firstRound }
}

// Same for Bowl Week 2. A quarterfinal is tied to its bracket slot by BOWL
// (each bye seed 1-4 hosts one), not by the teams in the row: a wrong team used
// to create a stray quarterfinal instead of filling in the right one.
export function splitBowlWeek2Games(bowlGames, dynasty, year) {
  const config = dynasty?.cfpBowlConfigByYear?.[year] || {}
  const seedByBowl = {}
  for (const source of [config, DEFAULT_BOWL_CONFIG]) {
    for (const seed of [1, 2, 3, 4]) {
      const bowl = source[`seed${seed}`]?.toLowerCase()
      if (bowl && !(bowl in seedByBowl)) seedByBowl[bowl] = seed
    }
  }
  const seeds = dynasty?.cfpSeedsByYear?.[year] || []
  const bowls = []
  const quarterfinals = []
  for (const g of bowlGames.filter(hasBothScores)) {
    if (!isQuarterfinal(g.bowlName)) {
      bowls.push(toSavedShape(g))
      continue
    }
    const bowlName = g.bowlName.replace(/\s*\(CFP.*$/i, '').trim()
    // A bowl that isn't in the config falls back to the bye seed in Team 2.
    const byTeam = () => {
      const tid = g.team2Tid ?? getTidFromAbbr(g.team2, dynasty)
      return seeds.find((s) => (tid != null && Number(s.tid) === Number(tid)) || (s.team && s.team === g.team2))?.seed
    }
    quarterfinals.push({ ...toSavedShape(g), bowlName, seed1: seedByBowl[bowlName.toLowerCase()] ?? byTeam() })
  }
  return { bowls, quarterfinals }
}
