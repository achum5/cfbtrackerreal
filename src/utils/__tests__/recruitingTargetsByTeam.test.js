import { describe, it, expect } from 'vitest'
import { reconcileRecruitingRows, partitionRecruitingRows, isMyTarget } from '../recruitingTargets'

// One user running two teams (or two members of a shared league): both teams'
// targets live in the same players array, tagged by targetTid.
const TEAM_A = 10
const TEAM_B = 20
const YEAR = 2026
const target = (pid, name, targetTid, extra = {}) => ({
  pid, id: `player-${pid}`, name, isTarget: true, targetYear: YEAR, targetTid, team: -1, teamsByYear: {}, position: 'QB', ...extra,
})

describe('targets are kept per team', () => {
  const players = [target(1, 'Arch Manning Jr', TEAM_A, { stars: 5 }), target(2, 'Team A Only', TEAM_A)]

  it("never merges another team's target by name: team B gets its own record", () => {
    const { players: out } = reconcileRecruitingRows({
      rows: [{ name: 'Arch Manning Jr', position: 'QB', stars: 4, commitment: 'Uncommitted' }],
      players, userTid: TEAM_B, classYear: YEAR, startPID: 3,
    })
    const archs = out.filter((p) => p.name === 'Arch Manning Jr')
    expect(archs).toHaveLength(2)
    // Team A's record is untouched.
    expect(archs.find((p) => p.pid === 1)).toEqual(players[0])
    expect(archs.find((p) => p.pid !== 1)).toMatchObject({ targetTid: TEAM_B, stars: 4 })
  })

  it("never merges another team's target by pid either", () => {
    const { players: out } = reconcileRecruitingRows({
      rows: [{ pid: 1, name: 'Arch Manning Jr', position: 'QB', stars: 3, commitment: 'Uncommitted' }],
      players, userTid: TEAM_B, classYear: YEAR, startPID: 3,
    })
    expect(out.find((p) => p.pid === 1)).toEqual(players[0])
    expect(out.filter((p) => p.targetTid === TEAM_B)).toHaveLength(1)
  })

  it("still updates the team's own target in place", () => {
    const { players: out } = reconcileRecruitingRows({
      rows: [{ name: 'Arch Manning Jr', position: 'QB', stars: 3, commitment: 'Uncommitted' }],
      players, userTid: TEAM_A, classYear: YEAR, startPID: 3,
    })
    expect(out).toHaveLength(2)
    expect(out.find((p) => p.pid === 1)).toMatchObject({ stars: 3, targetTid: TEAM_A })
  })

  it("only counts the team's own targets when routing rows", () => {
    const rows = [{ name: 'Team A Only', commitment: '' }]
    // For team B this name is not a tracked target, so a blank (your team)
    // commitment is a plain commit row, not a target concern.
    expect(partitionRecruitingRows(rows, { players, userTid: TEAM_B, classYear: YEAR }).commitRows).toHaveLength(1)
    expect(partitionRecruitingRows(rows, { players, userTid: TEAM_A, classYear: YEAR }).targetRows).toHaveLength(1)
  })

  it('treats untagged (older) targets as every team\u2019s, as before', () => {
    expect(isMyTarget({ isTarget: true }, TEAM_B)).toBe(true)
  })
})
