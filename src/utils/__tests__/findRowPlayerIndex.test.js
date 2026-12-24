import { describe, it, expect } from 'vitest'
import { findRowPlayerIndex, teamPlayerFinder, withRowPid, normalizePlayerName } from '../playerMatching'

const nameEq = (a, b) => normalizePlayerName(a) === normalizePlayerName(b)
const players = [
  { pid: 1, name: 'Alpha One' },
  { pid: 2, name: 'Twin Name' },
  { pid: 3, name: 'Twin Name' },
  { pid: 4, name: 'Recruit', isRecruit: true },
]

describe('findRowPlayerIndex', () => {
  it('a unique name match wins, even over a different pid on the row', () => {
    expect(findRowPlayerIndex(players, { playerName: 'alpha one' }, { nameEq })).toBe(0)
    expect(findRowPlayerIndex(players, { playerName: 'Alpha One', pid: 2 }, { nameEq })).toBe(0)
  })
  it('falls back to the pid when the name matches nobody', () => {
    expect(findRowPlayerIndex(players, { playerName: 'Renamed', pid: 1 }, { nameEq })).toBe(0)
    expect(findRowPlayerIndex(players, { name: 'Renamed', pid: '1' }, { nameEq })).toBe(0)
  })
  it('uses the pid to disambiguate duplicate names, else the first match', () => {
    expect(findRowPlayerIndex(players, { playerName: 'Twin Name', pid: 3 }, { nameEq })).toBe(2)
    expect(findRowPlayerIndex(players, { playerName: 'Twin Name' }, { nameEq })).toBe(1)
    expect(findRowPlayerIndex(players, { playerName: 'Twin Name', pid: 999 }, { nameEq })).toBe(1)
  })
  it('applies the predicate to both name and pid lookups', () => {
    const predicate = (p) => !!p.isRecruit
    expect(findRowPlayerIndex(players, { playerName: 'Alpha One' }, { nameEq, predicate })).toBe(-1)
    expect(findRowPlayerIndex(players, { playerName: 'x', pid: 1 }, { nameEq, predicate })).toBe(-1)
    expect(findRowPlayerIndex(players, { playerName: 'x', pid: 4 }, { nameEq, predicate })).toBe(3)
  })
  it('returns -1 for nothing, and tolerates bad input', () => {
    expect(findRowPlayerIndex(players, { playerName: 'Nobody' }, { nameEq })).toBe(-1)
    expect(findRowPlayerIndex(players, {}, { nameEq })).toBe(-1)
    expect(findRowPlayerIndex(null, { playerName: 'Alpha One' }, { nameEq })).toBe(-1)
    expect(findRowPlayerIndex([null, ...players], { playerName: 'Alpha One' }, { nameEq })).toBe(1)
  })
})

describe('withRowPid', () => {
  it('stamps the pid, and returns the same row when it is already right or there is no player', () => {
    const row = { playerName: 'A' }
    expect(withRowPid(row, { pid: 1 })).toEqual({ playerName: 'A', pid: 1 })
    const stamped = { playerName: 'A', pid: 1 }
    expect(withRowPid(stamped, { pid: 1 })).toBe(stamped)
    expect(withRowPid(stamped, { pid: '1' })).toBe(stamped)
    expect(withRowPid(row, null)).toBe(row)
    expect(withRowPid(row, { pid: null })).toBe(row)
  })
})

describe('teamPlayerFinder', () => {
  const YEAR = 2030
  const on = (pid, name, team, more) => ({ pid, name, teamsByYear: { [YEAR]: team }, ...more })
  const list = [
    on(1, 'Same Name', 'B'),
    on(2, 'Same Name', 'A', { position: 'QB' }),
    on(3, 'Same Name', 'A', { position: 'WR' }),
    on(4, 'Bray Hubbard', 'A'),
    on(5, 'Blake Hubbard Jr.', 'A'),
    on(6, 'Other School', 'B'),
    { pid: 7, name: 'No Season' },
    { pid: 8, name: 'Honor Only', isHonorOnly: true },
  ]
  const finder = () => teamPlayerFinder(list, { onTeam: (p) => p.teamsByYear?.[YEAR] === 'A', year: YEAR })
  const pidOf = (row) => list[finder()(row)]?.pid

  it('looks at the roster first and tells namesakes apart by position, then one row each', () => {
    expect(pidOf({ playerName: 'Same Name', position: 'WR' })).toBe(3)
    const find = finder()
    expect([1, 2].map(() => list[find({ name: 'Same Name' })].pid)).toEqual([2, 3])
  })
  it('accepts an abbreviation or missing suffix only when one player fits', () => {
    expect(pidOf({ name: 'Blake Hubbard' })).toBe(5)
    expect(pidOf({ name: 'B. Hubbard' })).toBeUndefined()
  })
  it('never picks a player who was on another team that season, or an honor-only record', () => {
    expect(pidOf({ name: 'Other School' })).toBeUndefined()
    expect(pidOf({ name: 'Honor Only' })).toBeUndefined()
    expect(pidOf({ name: 'No Season' })).toBe(7)
  })
  it('follows the pid of a row whose player was renamed', () => {
    expect(pidOf({ name: 'Old Spelling', pid: 4 })).toBe(4)
    expect(pidOf({ name: 'Same Name', pid: 3 })).toBe(3)
  })
})
