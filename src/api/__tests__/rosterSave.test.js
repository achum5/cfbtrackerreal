import { describe, it, expect } from 'vitest'
import { buildRosterSave } from '../rosterSave'
import { parseRosterRow, serializeRosterToTsv } from '../../services/sheetsService'
import { matchRosterRows, rosterRowsFromGrid, saveRosterImport } from '../../utils/rosterImport'
import { TEAMS } from '../../data/teamRegistry'

const T = 128
const OTHER = 107
const player = (pid, name, position, extra = {}) => ({
  pid, id: `player-${pid}`, name, firstName: name.split(' ')[0], lastName: name.split(' ').slice(1).join(' '),
  position, year: 'So', devTrait: 'Star', jerseyNumber: String(pid), archetype: 'Zone', overall: 80,
  height: `6'1"`, weight: 200, hometown: 'Waco', state: 'TX', pictureUrl: `https://img/${pid}.png`, team: T,
  teamsByYear: { 2030: T }, classByYear: { 2030: 'So' }, overallByYear: { 2030: 80 }, devTraitByYear: { 2030: 'Star' },
  ...extra,
})
const dynasty = (players) => ({ currentYear: 2030, currentTid: T, teams: TEAMS, players })
const paste = (...lines) => lines.map((l) => parseRosterRow(l.split('\t'))).filter(Boolean)
const save = (players, rows, { year = 2030, ...options } = {}) =>
  buildRosterSave(dynasty(players), rows, { teamTid: T, teamAbbr: 'VT', year, ...options })
const pids = (r) => r.players.map((p) => p.pid).sort((a, b) => a - b)
// The grid exactly as it opens, for one season's roster.
const openGrid = (players, year = 2030) => {
  const roster = players.filter((p) => p.teamsByYear[year] === T)
  return serializeRosterToTsv(roster, { year }).split('\n').map((line, i) => {
    const cells = line.split('\t')
    return { cells, seed: [...cells], key: roster[i].pid }
  })
}
const grid = (rows) => rosterRowsFromGrid(rows, parseRosterRow)

describe('what a roster row changes', () => {
  it('a blank cell keeps what the player has', () => {
    const before = player(1, 'Al Roy', 'CB', { attributesByYear: { 2030: { Awareness: 80, Speed: 90, Strength: 60 } } })
    const { players } = save([before], paste('Al\tRoy\t\t\t\t\t\t82\t\t\t\t\t\t\tSPD 91'))
    expect(players[0]).toEqual({
      ...before, overall: 82, overallByYear: { 2030: 82 }, movementByYear: {},
      attributesByYear: { 2030: { Awareness: 80, Speed: 91, Strength: 60 } },
    })
  })

  it('a blank overall keeps the overall', () => {
    expect(save([player(1, 'Al Roy', 'CB')], paste('Al\tRoy\tCB')).players[0].overall).toBe(80)
  })

  it('a cell the user emptied by hand is cleared, the untouched ones are not', () => {
    const rows = openGrid([player(1, 'Al Roy', 'CB')])
    rows[0].cells[12] = ''
    const [p] = save([player(1, 'Al Roy', 'CB')], grid(rows)).players
    expect([p.pictureUrl, p.hometown]).toEqual(['', 'Waco'])
  })

  it('importing the pre-filled grid untouched changes nobody', () => {
    const players = [player(1, 'Chris Smith', 'QB'), player(2, 'Chris Smith', 'CB'), player(3, "Dee O'Neal", 'WR')]
    const r = save(players, grid(openGrid(players)))
    expect(r.changedPids).toEqual([])
    expect(pids(r)).toEqual([1, 2, 3])
  })

  it('a renamed grid row renames that player instead of adding one', () => {
    const players = [player(1, 'Al Roy', 'CB')]
    const rows = openGrid(players)
    rows[0].cells[1] = 'Royce'
    const r = save(players, grid(rows))
    expect(r.players.map((p) => [p.pid, p.name])).toEqual([[1, 'Al Royce']])
  })

  it('a new player gets the usual defaults and an arrival', () => {
    const r = save([], paste('Al\tRoy'))
    expect(r.players[0]).toMatchObject({
      pid: 1, name: 'Al Roy', position: 'QB', year: 'Fr', overall: 0, team: T, pictureUrl: '',
      teamsByYear: { 2030: T }, classByYear: { 2030: 'Fr' }, movementByYear: { 2030: { arrival: 'transfer_in' } },
    })
  })
})

describe('who a roster row names', () => {
  it('two teammates with one name stay two players', () => {
    const r = save([player(1, 'Chris Smith', 'QB'), player(2, 'Chris Smith', 'CB')], paste('Chris\tSmith\tCB\t\t\t\t\t85', 'Chris\tSmith\tQB\t\t\t\t\t75'))
    expect(r.players.map((p) => [p.pid, p.overall])).toEqual([[1, 75], [2, 85]])
  })

  it('a graduate who shares the name keeps his own record', () => {
    const grad = player(9, 'Chris Smith', 'QB', { teamsByYear: { 2026: T }, classByYear: { 2026: 'RS Sr' }, statsByYear: { 2026: { passing: { yds: 4000 } } } })
    const r = save([player(1, 'Chris Smith', 'CB'), grad], paste('Chris\tSmith\tCB\tSo\t\t\t\t85'))
    expect(r.players.find((p) => p.pid === 9)).toBe(grad)
    expect(r.players.find((p) => p.pid === 1).overall).toBe(85)
    expect(pids(save([grad], paste('Chris\tSmith\tCB\tFr')))).toEqual([9, 10])
  })

  it.each([
    ['Al Roy Jr.', 'Al\tRoy Jr'], ["Dee O'Neal", 'Dee\tO’Neal'], ['Al Roy Jr.', 'Al\tRoy'], ['Bray Hubbard', 'B.\tHubbard'],
  ])('%s is matched by a pasted "%s"', (name, typed) => {
    const r = save([player(1, name, 'CB')], paste(`${typed}\tCB\t\t\t\t\t85`))
    expect(r.players.map((p) => [p.pid, p.name, p.overall])).toEqual([[1, name, 85]])
  })

  it('a different first name with the same last name and position is a new player', () => {
    expect(pids(save([player(1, 'Noah Rogers', 'WR')], paste('R.J.\tRogers\tWR')))).toEqual([1, 2])
  })

  it('puts back a player marked as gone last season', () => {
    const gone = player(1, 'Al Roy', 'CB', { teamsByYear: { 2029: T }, classByYear: { 2029: 'Fr' }, movementByYear: { 2029: { type: 'departure', departure: 'graduated' } } })
    const [p] = save([gone], paste('Al\tRoy\tCB\tSo')).players
    expect([p.pid, p.teamsByYear[2030], p.movementByYear]).toEqual([1, T, {}])
  })

  it('a player listed twice by overlapping screenshots is one player', () => {
    expect(pids(save([], paste('Al\tRoy\tCB\tSo\t\t4\t\t82', 'A.\tRoy\tCB\tSo\t\t4\t\t82')))).toEqual([1])
  })

  it('skips a header line', () => {
    expect(paste('First Name\tLast Name\tPosition\tClass', 'Al\tRoy\tCB\tSo').map((r) => r.name)).toEqual(['Al Roy'])
  })
})

describe('an older season', () => {
  const vet = player(1, 'Old Vet', 'QB', { year: 'Sr', overall: 95, teamsByYear: { 2027: T, 2030: T }, classByYear: { 2027: 'Fr', 2030: 'Sr' }, overallByYear: { 2027: 70, 2030: 95 }, devTraitByYear: { 2027: 'Normal', 2030: 'Elite' } })
  const gone = player(2, 'Gone Guy', 'WR', { team: OTHER, teamsByYear: { 2027: T, 2030: OTHER }, classByYear: { 2027: 'Fr' }, overallByYear: { 2027: 71 } })

  it('opens on what the players were that season', () => {
    const [a, b] = openGrid([vet, gone], 2027).map((r) => r.cells)
    expect([a[3], a[4], a[7]]).toEqual(['Fr', 'Normal', '70'])
    expect([b[3], b[7]]).toEqual(['Fr', '71'])
  })

  it('changes only that season, and finds a player who later transferred', () => {
    const r = save([vet, gone], paste('Old\tVet\tHB\tFr\t\t\t\t72', 'Gone\tGuy\tWR\tFr\t\t\t\t73'), { year: 2027 })
    expect(pids(r)).toEqual([1, 2])
    expect(r.players[0]).toMatchObject({ overall: 95, year: 'Sr', position: 'QB', positionByYear: { 2027: 'HB' }, overallByYear: { 2027: 72, 2030: 95 } })
    expect(r.players[1]).toMatchObject({ team: OTHER, teamsByYear: { 2027: T, 2030: OTHER }, overallByYear: { 2027: 73 } })
  })

  it('still updates the headline fields of a player whose last season it was', () => {
    const grad = player(3, 'Last Year', 'QB', { overall: 80, teamsByYear: { 2027: T }, classByYear: { 2027: 'Sr' }, overallByYear: { 2027: 80 } })
    expect(save([grad], paste('Last\tYear\tQB\tSr\t\t\t\t84'), { year: 2027 }).players[0].overall).toBe(84)
  })
})

describe('players the import leaves out', () => {
  const roster = Array.from({ length: 40 }, (_, i) => player(i + 1, `First${i} Last${i}`, 'CB'))
  const some = grid(openGrid(roster)).slice(1)

  it('stay on the roster by default', () => {
    expect(save(roster, some).players[0]).toBe(roster[0])
  })

  it('leave this season when the user removes them, and that change is written', () => {
    const r = save(roster, some, { removePids: [1] })
    expect(r.players[0]).toMatchObject({ pid: 1, teamsByYear: {}, classByYear: {} })
    expect(r.changedPids).toEqual([1])
  })

  it('a removed player whose eligibility was used up is recorded as graduated', () => {
    const senior = player(1, 'Done Dan', 'QB', { teamsByYear: { 2029: T, 2030: T }, classByYear: { 2029: 'RS Sr', 2030: 'RS Sr' } })
    expect(save([senior], paste('Al\tRoy'), { removePids: [1] }).players[0].movementByYear).toEqual({ 2029: { type: 'departure', departure: 'graduated' } })
  })

  const team = { teamTid: T, teamAbbr: 'VT', year: 2030, onRoster: (p) => p.teamsByYear[2030] === T }
  const ask = async (answer, removedPids = []) => {
    const calls = { asked: 0, saved: null }
    calls.done = await saveRosterImport({
      rows: some.slice(1), removedPids, players: roster, team,
      confirm: async () => { calls.asked++; return answer },
      onSave: async (_rows, o) => { calls.saved = o.removePids },
    })
    return calls
  }

  it('the window asks, keeps by default, and a row deleted by hand needs no question', async () => {
    expect(await ask(true)).toEqual({ asked: 1, saved: [], done: true })
    expect(await ask('extra', [1])).toEqual({ asked: 1, saved: [1, 2], done: true })
    expect(await ask(false)).toEqual({ asked: 1, saved: null, done: false })
    expect(await ask(false, [1, 2])).toEqual({ asked: 0, saved: [1, 2], done: true })
  })

  it('missing lists exactly the players no row names', () => {
    expect(matchRosterRows(some, roster, team).missing.map((p) => p.pid)).toEqual([1])
  })
})
