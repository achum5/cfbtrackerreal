import { describe, it, expect } from 'vitest'
import { statsToBoxes, parseBox, applyBoxEdits } from '../playerStatsForm'

const season = {
  gamesPlayed: 13,
  rushing: { car: 200, yds: 1100, td: 9, lng: 60, fum: 1, twentyPlus: 8 },
  defense: { soloTkl: 30, astTkl: 20, sacks: 1.5, int: 0 },
}

describe('player editor stat boxes', () => {
  it('shows saved numbers, zeros included, and older field names', () => {
    expect(statsToBoxes(season)).toMatchObject({ gamesPlayed: 13, rushAtt: 200, rushLong: 60, tackles: 50, sacks: 1.5, ints: 0, passYds: '' })
    expect(statsToBoxes({ rushing: { carries: 12, long: 20 }, defense: { tkl: 40 }, games: 4 }))
      .toMatchObject({ rushAtt: 12, rushLong: 20, tackles: 40, gamesPlayed: 4 })
  })

  it('changes only the boxes that were edited', () => {
    const saved = applyBoxEdits(season, { rushYds: 1200, ints: 0 })
    expect(saved).toEqual({ ...season, rushing: { ...season.rushing, yds: 1200 } })
    expect(applyBoxEdits(season, {})).toEqual(season)
    expect(season.rushing.yds).toBe(1100)
  })

  it('keeps assists when the tackle total changes', () => {
    expect(applyBoxEdits(season, { tackles: 55 }).defense).toMatchObject({ soloTkl: 35, astTkl: 20, sacks: 1.5 })
    expect(applyBoxEdits(season, { tackles: 10 }).defense).toMatchObject({ soloTkl: 0, astTkl: 10 })
    expect(applyBoxEdits(season, { tackles: 12, assists: 4 }).defense).toMatchObject({ soloTkl: 8, astTkl: 4 })
  })

  it('removes a cleared box, and the category once nothing typed is left', () => {
    const cleared = applyBoxEdits(season, { sacks: '', tackles: '', gamesPlayed: '' })
    expect(cleared.defense).toEqual({ int: 0 })
    expect('gamesPlayed' in cleared).toBe(false)
    expect(applyBoxEdits(season, { rushAtt: '', rushYds: '', rushTD: '', rushLong: '', fumbles: '' }).rushing).toBeUndefined()
    expect(applyBoxEdits({ rushing: { carries: 12, yds: 40 } }, { rushAtt: '' }).rushing).toEqual({ yds: 40 })
  })

  it('reads typed text: halves only where the game has them, a typed 0 counts', () => {
    expect([parseBox('sacks', '2.5'), parseBox('rushYds', '2.5'), parseBox('rushTD', '0'), parseBox('rushTD', '')]).toEqual([2.5, 2, 0, ''])
  })
})
