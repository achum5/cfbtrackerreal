import { describe, it, expect } from 'vitest'
import { loadDefaultRosterRows, buildDefaultRosterPlayers } from '../defaultRosterLoader'

const TEMPLE = 95

describe('loadDefaultRosterRows', () => {
  it("gives a team's bundled roster as roster-sheet rows for the chosen week", async () => {
    const rows = await loadDefaultRosterRows(TEMPLE, 'cfb27', { rosterWeek: '1-base' })
    expect(rows).toHaveLength(85)
    const wallace = rows.find((r) => r.name === 'Bryant Wallace')
    expect(wallace).toMatchObject({ position: 'FB', overall: 61 })
    // Sheet rows, not dynasty players: no ids or per-year history yet.
    expect(wallace.pid).toBeUndefined()
    expect(wallace.teamsByYear).toBeUndefined()
    // Class in `year`, like a roster import, and the attribute map when the file has one.
    expect(typeof wallace.year).toBe('string')
    expect(rows.some((r) => r.attributes && Object.keys(r.attributes).length > 0)).toBe(true)
  })

  it('matches the players dynasty creation seeds for the same week', async () => {
    const rows = await loadDefaultRosterRows(TEMPLE, 'cfb27', { rosterWeek: '1-base' })
    const seeded = await buildDefaultRosterPlayers(TEMPLE, 2026, 1, 'cfb27', { rosterWeek: '1-base' })
    expect(rows.map((r) => [r.name, r.position, r.overall, r.year])).toEqual(seeded.map((p) => [p.name, p.position, p.overall, p.year]))
  })

  it('returns nothing for a team with no bundled roster', async () => {
    expect(await loadDefaultRosterRows(999999, 'cfb27')).toEqual([])
    expect(await loadDefaultRosterRows('not-a-tid', 'cfb27')).toEqual([])
  })
})
