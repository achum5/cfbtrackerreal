import { describe, it, expect } from 'vitest'
import { awardGridRows, awardKey, mergeSeasonAwards } from '../awardRows'

const saved = {
  heisman: { player: 'Pat Arm', position: 'QB', team: 'UK', tid: 1, class: 'Jr', note: 'kept' },
  daveyObrien: { player: 'Pat Arm', position: 'QB', team: 'UK', tid: 1, class: 'Jr' },
}

describe('season awards import', () => {
  it('opens the grid on the saved winners', () => {
    const rows = awardGridRows(saved, ['Heisman', 'Maxwell', "Davey O'Brien"], {})
    expect(rows[0].slice(0, 2)).toEqual(['Pat Arm', 'QB'])
    expect(rows[1]).toEqual([])
    expect(rows[2][0]).toBe('Pat Arm')
  })

  it('changes only the awards the import mentions', () => {
    const next = mergeSeasonAwards(saved, { heisman: { player: 'Sam Legs', position: 'HB', class: '' } })
    expect(next.heisman).toEqual({ player: 'Sam Legs', position: 'HB', class: '' })
    expect(next.daveyObrien).toEqual(saved.daveyObrien)
  })

  it('keeps saved details of the same winner when the reply left them blank', () => {
    const next = mergeSeasonAwards(saved, { heisman: { player: 'Pat Arm', position: 'QB', class: '' } })
    expect(next.heisman).toMatchObject({ class: 'Jr', note: 'kept' })
  })

  it('removes an award the user emptied', () => {
    expect(mergeSeasonAwards(saved, {}, [awardKey('Heisman')])).toEqual({ daveyObrien: saved.daveyObrien })
  })
})
