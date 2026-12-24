import { describe, it, expect } from 'vitest'
import { parseTeamStatRows } from '../teamStatsPaste'
import { splitTsv } from '../tsvParse'
import {
  TEAM_STATS_ROWS, parseGameTeamStatsTsv, parseUnifiedBoxScoreRows, readScoringSummaryFromSheet,
} from '../../services/sheetsService'

describe('parseTeamStatRows', () => {
  const rows = TEAM_STATS_ROWS.map((_, i) => ({ away: String(i + 1), home: String(i + 101) }))
  const text = (list) => list.map((r) => `${r.away}\t${r.home}`).join('\n')

  it('reads one line per stat, with or without wrapping text and a header', () => {
    expect(parseTeamStatRows(text(rows))).toEqual(rows)
    expect(parseTeamStatRows(`Here you go!\n\n${text(rows)}\n\nLet me know.`)).toEqual(rows)
    expect(parseTeamStatRows(`Here you go!\nBAMA\tUGA\n${text(rows)}`)).toEqual(rows)
  })
  it('keeps every later stat on its row when a stat is blank for both teams', () => {
    const blank = rows.map((r, i) => (i === 14 || i === 15 ? { away: '', home: '' } : r))
    expect(parseTeamStatRows(text(blank))).toEqual(blank)
    expect(parseTeamStatRows(text(blank).replace(/\n/g, '\r\n'))).toEqual(blank)
    expect(parseTeamStatRows(text(rows.map((r, i) => (i === 0 ? { away: 'N/A', home: '-' } : r))))[0]).toEqual({ away: '', home: '' })
  })
  it('keeps a value given for one team only on its side', () => {
    const out = parseTeamStatRows('7\t\n\t9\n1\t2')
    expect(out.slice(0, 3)).toEqual([{ away: '7', home: '' }, { away: '', home: '9' }, { away: '1', home: '2' }])
  })
  it('goes by the stat names when they are included', () => {
    const out = parseTeamStatRows('Rush Yards\t120\t88\nFirst Downs\t18\t21\nTurnovers\t0\t2\nPenalties\t3\t4\nTotal Plays\t60\t61')
    expect(out[0]).toEqual({ away: '18', home: '21' })
    expect(out[4]).toEqual({ away: '120', home: '88' })
  })
})

it('files team stats under the game\'s teams when two teams share an abbreviation', () => {
  const dynastyTeams = { 5: { abbr: 'USC' }, 200: { abbr: 'USC' } }
  const out = parseGameTeamStatsTsv([['18', '21']], { awayAbbr: 'USC', homeAbbr: 'USC', awayTid: 200, homeTid: 5, dynastyTeams })
  expect(out[200].firstDowns).toBe(18)
  expect(out[5].firstDowns).toBe(21)
})

it('reads player stats by category, and the first copy of one that appears twice', () => {
  const rushing = (name) => `═══ RUSHING ═══\nPlayer Name\tCarries\tYards\n${name}\t12\t80`
  const out = parseUnifiedBoxScoreRows(splitTsv(`${rushing('Sam Back')}\n═══ PUNTING ═══\n${rushing('Tim Twice')}`))
  expect(out.rushing.map((r) => r.playerName)).toEqual(['Sam Back'])
  expect(out.punting).toEqual([])
})

it('does not read a pasted header row as a scoring play', async () => {
  const rows = [
    ['Team', 'Scorer', 'Passer', 'Yards', 'Score Type'],
    ['BAMA', 'Sam Back', '', '4', 'Rushing TD'],
  ]
  expect((await readScoringSummaryFromSheet(null, null, { rows })).map((p) => p.team)).toEqual(['BAMA'])
})
