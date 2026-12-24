import { describe, it, expect } from 'vitest'
import { buildDetailedStatsSave, buildGpSnapsSave, foldStatTitles } from '../seasonStats'

const UK = 109, OSU = 79, YEAR = 2030
const player = (pid, name, team, more = {}) => ({ pid, name, team, position: 'CB', teamsByYear: { [YEAR]: team }, ...more })
const dynasty = {
  currentYear: YEAR, currentTid: UK,
  teams: { [UK]: { abbr: 'UK' }, [OSU]: { abbr: 'OSU' } },
  players: [
    player(1, 'Jordan Miles', OSU),
    player(2, 'Jordan Miles', UK, { statsByYear: { [YEAR]: { gamesPlayed: 12, snapsPlayed: 300, defense: { soloTkl: 9 } } } }),
    player(3, "D\u2019Andre Guess Jr.", UK),
    player(4, 'Old Grad', UK, { teamsByYear: { [YEAR - 4]: UK } }),
  ],
}
const stats = (res, pid) => res.players.find((p) => p.pid === pid).statsByYear?.[YEAR]
const opts = { tid: UK, year: YEAR }

describe('buildGpSnapsSave', () => {
  it("updates this team's player, not a namesake elsewhere, and keeps a value the import left blank", () => {
    const res = buildGpSnapsSave(dynasty, [{ name: 'Jordan Miles', gamesPlayed: null, snapsPlayed: 450 }], opts)
    expect(stats(res, 2)).toMatchObject({ gamesPlayed: 12, snapsPlayed: 450, defense: { soloTkl: 9 } })
    expect(stats(res, 1)).toBeUndefined()
  })

  it('matches punctuation variants and an abbreviated first name', () => {
    const res = buildGpSnapsSave(dynasty, [{ name: "D'Andre Guess Jr", gamesPlayed: 4, snapsPlayed: 40 }], opts)
    expect(stats(res, 3).gamesPlayed).toBe(4)
    expect(stats(buildGpSnapsSave(dynasty, [{ name: 'D. Guess', gamesPlayed: 5, snapsPlayed: 1 }], opts), 3).gamesPlayed).toBe(5)
  })

  it('reports a name nobody on the roster has', () => {
    const res = buildGpSnapsSave(dynasty, [{ name: 'No Body', gamesPlayed: 1, snapsPlayed: 1 }], opts)
    expect(res.unmatchedNames).toEqual(['No Body'])
    expect(res.players).toEqual(dynasty.players)
  })
})

describe('buildDetailedStatsSave', () => {
  const imported = { Defensive: [{ name: 'Jordan Miles', 'Solo Tackles': 11, 'Catches Allowed': 6, 'INT Long': 40, Blocks: null }] }

  it('saves every column under the key the app reads', () => {
    const res = buildDetailedStatsSave(dynasty, imported, opts)
    expect(stats(res, 2).defense).toEqual({ soloTkl: 11, catchesAllowed: 6, intLng: 40 })
    expect(stats(res, 2).gamesPlayed).toBe(12)
    expect(stats(res, 1)).toBeUndefined()
  })

  it('merges several categories of one player and writes one year key', () => {
    const numeric = { ...dynasty, players: [player(5, 'Two Way', UK, { statsByYear: { [YEAR]: { rushing: { car: 3 } } } })] }
    const res = buildDetailedStatsSave(numeric, {
      Rushing: [{ name: 'Two Way', Yards: 55 }],
      Receiving: [{ name: 'Two Way', Receptions: 2 }],
    }, opts)
    expect(stats(res, 5)).toEqual({ rushing: { car: 3, yds: 55 }, receiving: { rec: 2 } })
  })
})

describe('foldStatTitles', () => {
  it('moves a value saved under a column title to its empty key', () => {
    expect(foldStatTitles({ defense: { 'Catches Allowed': 6, soloTkl: 1 } })).toEqual({ defense: { catchesAllowed: 6, soloTkl: 1 } })
  })
  it('never replaces a value already under the key, and returns clean stats as they are', () => {
    const both = { defense: { 'Catches Allowed': 6, catchesAllowed: 4 } }
    expect(foldStatTitles(both)).toBe(both)
    expect(foldStatTitles(undefined)).toBeUndefined()
  })
})
