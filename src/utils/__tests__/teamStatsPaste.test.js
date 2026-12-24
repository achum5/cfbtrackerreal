import { describe, it, expect } from 'vitest'
import { TEAM_STATS_ROWS } from '../../services/sheetsService'
import { mergeTeamStatRows, parseTeamStatRows, serializeTeamStatRows } from '../teamStatsPaste'

const row = (rows, label) => rows[TEAM_STATS_ROWS.indexOf(label)]
const values = TEAM_STATS_ROWS.map((_, i) => `${i + 1}\t${i + 101}`)

describe('team stats paste', () => {
  it('places labelled lines by stat name, in any order and with lines missing', () => {
    const rows = parseTeamStatRows('Here you go!\nTotal Yards\t343\t575\nFirst Downs\t12\t27\nPunt Avg\t\t41.5')
    expect(row(rows, 'First Downs')).toEqual({ away: '12', home: '27' })
    expect(row(rows, 'Total Yards')).toEqual({ away: '343', home: '575' })
    expect(row(rows, 'Punt Avg')).toEqual({ away: '', home: '41.5' })
    expect(row(rows, 'Total Offense')).toEqual({ away: '', home: '' })
  })

  it('places value-only lines by order', () => {
    const rows = parseTeamStatRows(`Sure:\n${values.join('\n')}`)
    expect(rows[0]).toEqual({ away: '1', home: '101' })
    expect(rows[29]).toEqual({ away: '30', home: '130' })
  })

  it('does not shift the rows below a blank line', () => {
    const rows = parseTeamStatRows([...values.slice(0, 4), '', ...values.slice(5)].join('\n'))
    expect(rows[4]).toEqual({ away: '', home: '' })
    expect(rows[5]).toEqual({ away: '6', home: '106' })
    expect(rows[29]).toEqual({ away: '30', home: '130' })
  })

  it('reads back what it wrote and keeps values a paste left blank', () => {
    const current = parseTeamStatRows(values.join('\n'))
    expect(parseTeamStatRows(serializeTeamStatRows(current))).toEqual(current)
    const merged = mergeTeamStatRows(current, parseTeamStatRows('First Downs\t99\t'))
    expect(merged[0]).toEqual({ away: '99', home: '101' })
    expect(merged[1]).toEqual(current[1])
  })
})
