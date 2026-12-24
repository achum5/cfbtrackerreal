import { describe, it, expect } from 'vitest'
import { syncDerivedFieldsFromV2 } from '../rosterModel'
import { getPlayerOverallForYear } from '../../context/DynastyContext'

describe('a season with no overall', () => {
  it('is left out when the player is saved, never written as 0', () => {
    const saved = syncDerivedFieldsFromV2({ pid: 1, overall: 80, teamsByYear: { 2024: 20, 2025: 20, 2026: 10 }, overallByYear: { 2023: 0, 2024: '', 2025: null, 2026: 80 } }, 2026)
    expect(saved.overallByYear).toEqual({ 2026: 80 })
    expect(saved.overall).toBe(80)
    expect(syncDerivedFieldsFromV2({ pid: 1, overall: 0, overallByYear: { 2026: 0 } }, 2026).overall).toBeNull()
  })

  it('reads as unknown, whether it was saved as 0 or is missing', () => {
    const player = { overall: 80, overallByYear: { 2025: 0, 2026: 80, 2027: 0 } }
    expect([2024, 2025, 2026].map(y => getPlayerOverallForYear(player, y))).toEqual([null, null, 80])
    expect(getPlayerOverallForYear({ overall: 0 }, 2026)).toBeNull()
  })

  it('still falls back to the current overall for players with no yearly record', () => {
    expect(getPlayerOverallForYear({ overall: 77 }, 2025)).toBe(77)
    expect(getPlayerOverallForYear({ overall: 84, overallByYear: { 2025: 80 } }, 2026)).toBe(84)
  })
})
