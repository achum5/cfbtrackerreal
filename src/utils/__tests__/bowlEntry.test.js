import { describe, it, expect } from 'vitest'
import { splitTsv } from '../tsvParse'
import {
  BOWL_ENTRY_COLUMNS, canonicalBowlName, normalizeBowlRows, readBowlEntry,
  describeBowlProblems, splitBowlWeek1Games, splitBowlWeek2Games,
} from '../bowlEntry'
import { getBowlGamesList, getBowlGamesWeek2, readBowlGamesFromSheet } from '../../services/sheetsService'
import { initializeDynastyTeams, getTidFromAbbr } from '../../data/teamRegistry'

const teams = initializeDynastyTeams('cfb27')
const dynasty = { gameEdition: 'cfb27', teams }
const week1 = getBowlGamesList(dynasty)
const week2 = getBowlGamesWeek2(null, dynasty)
const read = (rows, bowlNames = week1) => readBowlEntry(rows, { bowlNames, weekLabel: 'Bowl Week 1', teams })

const cells = [
  ['Alamo Bowl', 'Texas Longhorns', '12', 'Ohio State Buckeyes', '', '31', '24'],
  ['Boca Raton Bowl', 'Memphis Tigers', '', 'Toledo Rockets', '', '20', '17'],
  ['CFP First Round (#8 vs #9)', 'Alabama Crimson Tide', '8', 'Georgia Bulldogs', '9', '28', '14'],
]
const pasted = (text) => normalizeBowlRows(splitTsv(text), week1)

describe('canonicalBowlName', () => {
  it('keeps every bowl name of both weeks as it is', () => {
    const cfb26 = { gameEdition: 'cfb26' }
    for (const list of [week1, week2, getBowlGamesList(cfb26), getBowlGamesWeek2(null, cfb26)]) for (const name of list) expect(canonicalBowlName(name, list)).toBe(name)
  })
  it.each([
    ['alamo bowl', 'Alamo Bowl'],
    ['Valero Alamo Bowl', 'Alamo Bowl'],
    ['GAME: Alamo Bowl', 'Alamo Bowl'],
    ['Pop Tarts Bowl', 'Pop-Tarts Bowl'],
    ['Idaho Potato Bowl', 'Famous Idaho Potato Bowl'],
    ['Guaranteed Rate Bowl', 'Rate Bowl'],
    ['CFP First Round 8 vs 9', 'CFP First Round (#8 vs #9)'],
    ['CFP First Round (#9 vs #8)', 'CFP First Round (#8 vs #9)'],
  ])('reads %s as %s', (given, expected) => expect(canonicalBowlName(given, week1)).toBe(expected))
  it.each([
    ['Sugar Bowl', 'Sugar Bowl (CFP QF)'],
    ['Allstate Sugar Bowl (CFP Quarterfinal)', 'Sugar Bowl (CFP QF)'],
    ['Dukes Mayo Bowl', "Duke's Mayo Bowl"],
  ])('reads %s as %s in week 2', (given, expected) => expect(canonicalBowlName(given, week2)).toBe(expected))
  it('does not take a team for a bowl named after a place', () => {
    for (const team of ['Hawaii', 'New Mexico', 'Arizona', 'Hawaii Rainbow Warriors']) expect(canonicalBowlName(team, week1)).toBeNull()
    expect(canonicalBowlName('Texas', week2)).toBeNull()
  })
  it('does not guess', () => {
    for (const name of ['', 'Bowl', 'Some Other Bowl', 'Sun Bowl', 'CFP First Round (#1 vs #16)']) expect(canonicalBowlName(name, week1)).toBeNull()
  })
})

describe('normalizeBowlRows', () => {
  const line = (sep) => cells.map((r) => r.join(sep)).join('\n')
  it.each([
    ['tabs', line('\t')],
    ['tabs with a leading space', cells.map((r) => ` ${r.join('\t')}`).join('\n')],
    ['tabs written as \\t', line('\\t')],
    ['tabs turned into spaces', cells.map((r) => r.map((c) => c || ' ').join('    ')).join('\n')],
    ['commas', line(',')],
    ['a Markdown table', `| Bowl | Team 1 | Rank | Team 2 | Rank | S1 | S2 |\n|---|---|---|---|---|---|---|\n${cells.map((r) => `| ${r.join(' | ')} |`).join('\n')}`],
    ['a header row', `Bowl Game\tTeam 1\tRank\tTeam 2\tRank\tScore\tScore\n${line('\t')}`],
    ['dropped blank cells', cells.map((r) => r.filter(Boolean).join('\t')).join('\n')],
    ['NR and dashes for unranked', cells.map((r) => r.map((c, i) => c || (i === 2 ? 'NR' : '-')).join('\t')).join('\n')],
  ])('reads %s', (_, text) => expect(pasted(text)).toEqual(cells))

  it('gives the same rows when run on its own output', () => {
    const rows = pasted(line('\t'))
    expect(pasted(rows.map((r) => r.join('\t')).join('\n'))).toEqual(rows)
  })
  it('leaves games without scores alone', () => {
    const rows = [['Alamo Bowl'], ['Cure Bowl', 'Texas Longhorns', '12', 'Ohio State Buckeyes', '3'], ['Rate Bowl', 'Texas Longhorns', '', 'Ohio State Buckeyes']]
    expect(normalizeBowlRows(rows, week1)).toEqual(rows)
  })
  it('puts a rankings row under the right columns, in either order', () => {
    expect(pasted('POLL\t4\tGeorgia Bulldogs')).toEqual([['POLL', 'Georgia Bulldogs', '4']])
    expect(pasted('POLL\tGeorgia Bulldogs\t4')).toEqual([['POLL', 'Georgia Bulldogs', '4']])
  })
})

describe('readBowlEntry', () => {
  it('ignores the bowls that have not been filled in', () => {
    const out = read([...week1.map((b) => [b]), cells[0]])
    expect(out).toEqual({ rows: [cells[0]], scored: 1, polls: 0, problems: [] })
  })
  it('finds nothing in an untouched grid', () => {
    expect(read(week1.map((b) => [b]))).toEqual({ rows: [], scored: 0, polls: 0, problems: [] })
  })
  it('says why a row cannot be saved', () => {
    const out = read([
      ['Alamo Bowl', 'Texas Longhorns', '', 'Ohio Stat', '', '31', '24'],
      ['Cure Bowl', 'Texas Longhorns', '', 'Ohio State Buckeyes', '', '31'],
      ['Rate Bowl', '', '', '', '', '31', '24'],
      ['Sun Bowl', 'Texas Longhorns', '', 'Ohio State Buckeyes', '', '31', '24'],
      ['', 'Texas Longhorns', '', 'Ohio State Buckeyes', '', '31', '24'],
    ])
    expect(out.scored).toBe(0)
    expect(out.problems).toEqual([
      'Alamo Bowl: "Ohio Stat" isn\'t a team in this dynasty',
      'Cure Bowl needs a score for both teams',
      'Rate Bowl needs both teams',
      '"Sun Bowl" isn\'t a Bowl Week 1 game',
      'The row with Texas Longhorns has no bowl name',
    ])
    expect(describeBowlProblems(out.problems, 1)).toBe('Alamo Bowl: "Ohio Stat" isn\'t a team in this dynasty; and 4 more')
  })
  it('keeps a typed rank with only one score as a missing score', () => {
    expect(read([['Alamo Bowl', 'Texas Longhorns', '', 'Ohio State Buckeyes', '5', '31', '']]).problems).toHaveLength(1)
  })
  it('accepts abbreviations', () => {
    expect(read([['Alamo Bowl', 'TEX', '', 'OSU', '', '31', '24']]).scored).toBe(1)
  })
  it('saves a bowl once when its row appears twice', () => {
    const later = [...cells[0].slice(0, 5), '40', '10']
    expect(read([cells[0], later]).rows).toEqual([later])
    expect(read([cells[0], cells[0].slice(0, 4)]).rows).toEqual([cells[0]])
  })
  it('reaches the row reader with both teams, scores and the poll intact', async () => {
    const entry = read([...cells, ['POLL', 'Oregon Ducks', '1']])
    const games = await readBowlGamesFromSheet(null, teams, { rows: entry.rows })
    expect(games.map((g) => [g.bowlName, g.team1Score, g.team2Score])).toEqual(cells.map((r) => [r[0], Number(r[5]), Number(r[6])]))
    expect(games.every((g) => g.team1Tid && g.team2Tid)).toBe(true)
    expect(games.pollEntries.map((e) => e.rank).sort((a, b) => a - b)).toEqual([1, 12])
  })
})

describe('splitting an entry for saving', () => {
  const tid = (name) => getTidFromAbbr(name.toUpperCase(), teams)
  const game = (bowlName, team1, team2, team1Score = 28, team2Score = 14) =>
    ({ bowlName, team1, team2, team1Tid: tid(team1), team2Tid: tid(team2), team1Score, team2Score, winner: team1 })

  it('separates first-round games by seed and drops unplayed games', () => {
    const out = splitBowlWeek1Games([
      game('Alamo Bowl', 'Texas Longhorns', 'Ohio State Buckeyes'),
      game('CFP First Round (#8 vs #9)', 'Alabama Crimson Tide', 'Georgia Bulldogs'),
      game('Cure Bowl', 'Memphis Tigers', 'Toledo Rockets', null, null),
    ])
    expect(out.bowls.map((g) => g.bowlName)).toEqual(['Alamo Bowl'])
    expect(out.firstRound.map((g) => [g.seed1, g.seed2])).toEqual([[8, 9]])
  })
  it('ties a quarterfinal to its slot by bowl, whatever teams are in the row', () => {
    const config = { seed1: 'Cotton Bowl', seed2: 'Sugar Bowl', seed3: 'Rose Bowl', seed4: 'Orange Bowl' }
    const withConfig = { ...dynasty, cfpBowlConfigByYear: { 2033: config } }
    const rows = [game('Sugar Bowl (CFP QF)', 'Texas Longhorns', 'Ohio State Buckeyes'), game('Sun Bowl', 'Memphis Tigers', 'Toledo Rockets')]
    const out = splitBowlWeek2Games(rows, withConfig, 2033)
    expect(out.quarterfinals.map((g) => [g.bowlName, g.seed1])).toEqual([['Sugar Bowl', 2]])
    expect(out.bowls.map((g) => g.bowlName)).toEqual(['Sun Bowl'])
    // Default bowls when none are set, or only the semifinals are.
    expect(splitBowlWeek2Games(rows, dynasty, 2033).quarterfinals[0].seed1).toBe(1)
    expect(getBowlGamesWeek2({ sf1: 'Peach Bowl' }, dynasty)).toEqual(week2)
  })
})

it('has a column for each value in a row', () => {
  for (const row of cells) expect(row).toHaveLength(BOWL_ENTRY_COLUMNS.length)
})
