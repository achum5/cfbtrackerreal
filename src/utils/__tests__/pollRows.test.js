import { describe, it, expect } from 'vitest'
import { splitTsv } from '../tsvParse'
import { normalizePollRows, pollGridText } from '../pollRows'
import { initializeDynastyTeams, getTeamNameLabel } from '../../data/teamRegistry'
import { parseTop25WeekLocal } from '../../services/sheetsService'

const teams = initializeDynastyTeams('cfb27')
const poll = Object.values(teams).filter((t) => !t.isFCS).slice(0, 25)
const names = poll.map((t) => getTeamNameLabel(teams, t.tid))
const lines = (f) => names.map((n, i) => f(i + 1, n)).join('\n')
const read = (text) => normalizePollRows(splitTsv(text))
const expected = names.map((n, i) => [String(i + 1), n])

describe('normalizePollRows', () => {
  it.each([
    ['tabs', lines((r, t) => `${r}\t${t}`)],
    ['a tsv block with a label and header', `\`\`\`tsv\n=== TOP 25 ===\nRank\tTeam\n${lines((r, t) => `${r}\t${t}`)}\n\`\`\``],
    ['"1. Georgia"', lines((r, t) => `${r}. ${t}`)],
    ['"1) Georgia"', lines((r, t) => `${r}) ${t}`)],
    ['"1 Georgia"', lines((r, t) => `${r} ${t}`)],
    ['"#1 Georgia"', lines((r, t) => `#${r} ${t}`)],
    ['"1 - Georgia"', lines((r, t) => `${r} - ${t}`)],
    ['"#1<tab>Georgia"', lines((r, t) => `#${r}\t${t}`)],
    ['"1.<tab>Georgia"', lines((r, t) => `${r}.\t${t}`)],
    ['tabs turned into spaces', lines((r, t) => `${r}    ${t}`)],
    ['tabs written as \\t', lines((r, t) => `${r}\\t${t}`)],
    ['a table', `| Rank | Team |\n|---|---|\n${lines((r, t) => `| ${r} | **${t}** |`)}`],
    ['team then rank', lines((r, t) => `${t}\t${r}`)],
    ['names in order', names.join('\n')],
    ['an introduction above names in order', `Here is the poll you asked for:\n${names.join('\n')}`],
  ])('reads %s', (_, text) => {
    expect(read(text)).toEqual(expected)
    const { teamUpdates, unknownAbbrs } = parseTop25WeekLocal(read(text), { teams, currentYear: 2027 }, 2027, 5)
    expect(unknownAbbrs).toEqual([])
    expect(poll.map((t) => teamUpdates[t.tid]['2027'][5])).toEqual(poll.map((_t, i) => i + 1))
  })
  it('keeps the ranks around one the AI left out', () => {
    expect(read('1. Georgia\n2. Texas\n4. Oregon')).toEqual([['1', 'Georgia'], ['2', 'Texas'], ['4', 'Oregon']])
  })
  it('does not take wins or votes for a rank', () => {
    expect(read('Georgia\t8\nTexas\t8\nOregon\t7')).toEqual([['1', 'Georgia'], ['2', 'Texas'], ['3', 'Oregon']])
    expect(read('Georgia\t1550\nTexas\t1490')).toEqual([['1', 'Georgia'], ['2', 'Texas']])
  })
  it('leaves the grid as it is, empty ranks included', () => {
    const grid = pollGridText((r) => ({ 1: 'Georgia', 3: 'Miami (OH)' })[r])
    const rows = read(grid)
    expect(rows).toHaveLength(25)
    expect(rows[0]).toEqual(['1', 'Georgia'])
    expect(rows[1]).toEqual(['2', ''])
    expect(rows[2]).toEqual(['3', 'Miami (OH)'])
    expect(normalizePollRows(rows)).toEqual(rows)
  })
  it('ignores teams past 25', () => {
    expect(read('25. Iowa\n26. Kansas')).toEqual([['25', 'Iowa']])
  })
})
