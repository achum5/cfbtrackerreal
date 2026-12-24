import { describe, it, expect } from 'vitest'
import { parsePastedGrid, serializeGrid, isHeaderRow } from '../pasteGrid'
import { AWARDS_LIST } from '../../services/sheetsService'

const AWARDS = { rowLabels: AWARDS_LIST, rowLabelHeader: 'Award', columns: ['Player', 'Position', 'Team', 'Class'] }
const winners = AWARDS_LIST.map((_, i) => `Winner ${i}\tQB\tAlabama\tJr`)
const players = (grid) => grid.map((r) => r[0] ?? '')
const WEEKS = { rowLabels: Array.from({ length: 15 }, (_, i) => `Week ${i}`), rowLabelHeader: 'Week', columns: ['Opponent', 'Site'] }

describe('fixed-slot grids', () => {
  it('a blank line holds its slot, wherever it is', () => {
    for (const unknown of [0, 1, AWARDS_LIST.length - 1]) {
      const lines = [...winners]
      lines[unknown] = '\t\t\t'
      const got = players(parsePastedGrid(['```tsv', ...lines, '```'].join('\n'), AWARDS))
      expect(got).toEqual(winners.map((_, i) => (i === unknown ? '' : `Winner ${i}`)))
    }
  })

  it('blank lines between every row are only spacing', () => {
    expect(players(parsePastedGrid(winners.join('\n\n'), AWARDS))).toEqual(winners.map((_, i) => `Winner ${i}`))
  })

  it('places lines that lead with the award name, in any order and with some left out', () => {
    const got = parsePastedGrid('Rimington Trophy\tCy Center\tC\tIowa\tSr\nHeisman\tAl Roy\tQB\tTexas\tJr\nDavey O’Brien\tBo Roy\tQB\tTexas\tJr', AWARDS)
    expect([got[0][0], got[4][0], got[17][0]]).toEqual(['Al Roy', 'Bo Roy', 'Cy Center'])
    expect(players(got).filter(Boolean)).toHaveLength(3)
  })

  it('a line for a week past the last one is ignored, not read as an opponent', () => {
    const reply = Array.from({ length: 16 }, (_, i) => (i === 15 ? '15\t\t' : `${i}\tGeorgia\tHome`)).join('\n')
    const got = parsePastedGrid(`Week\tOpponent\tSite\n${reply}`, WEEKS)
    expect(got).toHaveLength(15)
    expect(got.every((r) => r[0] === 'Georgia' && r[1] === 'Home')).toBe(true)
  })

  it('numbers from 1 when the grid does', () => {
    const seeds = { rowLabels: ['#1', '#2', '#3'], firstRowNumber: 1, columns: ['Team'] }
    for (const reply of ['1\tGeorgia\n2\tTexas\n3\tIowa', '1. Georgia\n2. Texas\n3. Iowa', 'Georgia\nTexas\nIowa']) {
      expect(players(parsePastedGrid(reply, seeds))).toEqual(['Georgia', 'Texas', 'Iowa'])
    }
    expect(players(parsePastedGrid('Georgia\n\nIowa', seeds))).toEqual(['Georgia', '', 'Iowa'])
  })

  it('round-trips its own text, blank slots included', () => {
    const grid = [['Georgia'], [], ['Iowa']]
    const text = serializeGrid(grid, { labeled: true, firstRowNumber: 1 })
    expect(parsePastedGrid(text, { rowLabels: ['#1', '#2', '#3'], firstRowNumber: 1 })).toEqual(grid)
  })
})

describe('free grids', () => {
  const columns = ['Player', 'Games Played', 'Snaps Played']

  it('reads a Markdown table and a reply whose tabs became spaces', () => {
    const want = [['Al Roy', '12', '500'], ['Bo Roy', '11', '400']]
    expect(parsePastedGrid('| Player | Games Played | Snaps Played |\n|---|---|---|\n| Al Roy | 12 | 500 |\n| Bo Roy | 11 | 400 |', { columns })).toEqual(want)
    expect(parsePastedGrid('Al Roy    12    500\nBo Roy    11    400', { columns })).toEqual(want)
  })

  it('drops a header line and nothing that only looks a little like one', () => {
    expect(isHeaderRow(['Player', 'Games Played', 'Snaps'], columns)).toBe(true)
    expect(isHeaderRow(['OFFENSE', 'Points', '456'], ['Section', 'Stat', 'Value'])).toBe(false)
    expect(isHeaderRow(['Player', '12', '500'], columns)).toBe(false)
  })
})
