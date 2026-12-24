import { describe, it, expect } from 'vitest'
import { readConferenceStandingsFromSheet } from '../../services/sheetsService'
import { mergeStandings } from '../standingsImport'

const row = (tid, wins, more = {}) => ({ tid, team: `T${tid}`, rank: 1, wins, losses: 0, pointsFor: 100, pointsAgainst: 50, ...more })
const saved = { SEC: [row(1, 9), row(2, 8)], 'C-USA': [row(3, 7)], 'Big Ten': [row(4, 6)] }

describe('mergeStandings', () => {
  it('replaces only the conferences the import lists', () => {
    const next = mergeStandings(saved, { SEC: [row(1, 10)] })
    expect(next.SEC.map((t) => t.wins)).toEqual([10])
    expect(next['C-USA']).toEqual(saved['C-USA'])
    expect(next['Big Ten']).toEqual(saved['Big Ten'])
  })
  it('treats two names of one conference as the same, and keeps points left blank', () => {
    const next = mergeStandings(saved, { 'Conference USA': [row(3, 11, { pointsFor: 0, pointsAgainst: 0 })] })
    expect(Object.keys(next).sort()).toEqual(['Big Ten', 'C-USA', 'SEC'])
    expect(next['C-USA'][0]).toMatchObject({ wins: 11, pointsFor: 100, pointsAgainst: 50 })
  })
  it('drops removed teams, and a team that moved to an imported conference', () => {
    const next = mergeStandings(saved, { SEC: [row(1, 9), row(4, 9)] }, [row(3, 7)])
    expect(Object.keys(next)).toEqual(['SEC'])
  })
})

describe('readConferenceStandingsFromSheet', () => {
  it('reads points written with a thousands comma', async () => {
    const standings = await readConferenceStandingsFromSheet(null, null, { rows: [['SEC', '1', 'Alabama', '12', '1', '1,024', '310']] })
    expect(standings.SEC[0]).toMatchObject({ wins: 12, losses: 1, pointsFor: 1024, pointsAgainst: 310 })
  })
})
