import { describe, it, expect } from 'vitest'
import { reconcileRecruitingBoard } from '../cfb27SaveSync'

const USER = 7
const OLD_SCHOOL = 9
const RAW = new Map([[1, USER], [2, OLD_SCHOOL], [3, 30]])

const portalRow = (stage, committedTo = null) => ({
  asset_name: 'AlPort_9', first_name: 'Port', last_name: 'Al', position: 'QB', recruit_class: 'Senior',
  recruit_stage: stage, committed_team_id: committedTo, top_schools: [], ratings: {}, height: 74, weight: 40,
})
const veteran = {
  pid: 5, name: 'Port Al', cfb27AssetName: 'AlPort_9', team: OLD_SCHOOL, devTrait: 'Star',
  teamsByYear: { 2025: OLD_SCHOOL, 2026: OLD_SCHOOL }, classByYear: { 2025: 'So', 2026: 'Jr' },
}
const board = (row, players, opts) => reconcileRecruitingBoard([row], players, { userTid: USER, year: 2026, rawTeamIdMap: RAW, ...opts })
const after = (row, player, opts) => ({ ...player, ...board(row, [player], opts).toUpdate[0]?.patch })

describe('a portal player on the recruiting board', () => {
  it('keeps the seasons, dev trait and school he already has', () => {
    const p = after(portalRow('Top5'), veteran)
    expect(p).toMatchObject({ isTarget: true, targetYear: 2026, team: OLD_SCHOOL, devTrait: 'Star' })
    expect(p.teamsByYear).toEqual({ 2025: OLD_SCHOOL, 2026: OLD_SCHOOL })
  })

  it('adds the coming season when he commits, and drops it if he backs out', () => {
    const committed = after(portalRow('SoftCommitted', 1), veteran)
    expect(committed.teamsByYear).toEqual({ 2025: OLD_SCHOOL, 2026: OLD_SCHOOL, 2027: USER })
    expect(committed.team).toBe(USER)
    const flipped = after(portalRow('SoftCommitted', 3), committed)
    expect(flipped.teamsByYear).toEqual({ 2025: OLD_SCHOOL, 2026: OLD_SCHOOL })
    expect(flipped.team).toBe(OLD_SCHOOL)
  })

  it('leaves where he plays to the roster once he is on one', () => {
    const { patch } = board(portalRow('Signed', 3), [veteran], { rosteredPids: new Set([5]) }).toUpdate[0]
    expect(patch).not.toHaveProperty('teamsByYear')
    expect(patch).not.toHaveProperty('team')
  })
})

describe('a high school recruit on the board', () => {
  const row = (stage, to) => ({ ...portalRow(stage, to), asset_name: '', recruit_class: 'HighSchool' })
  it('is enrolled when he commits and comes off when he flips', () => {
    const target = { pid: 6, name: 'Port Al', isTarget: true, targetYear: 2026, team: -1, teamsByYear: {} }
    const committed = after(row('HardCommitted', 1), target)
    expect(committed.teamsByYear).toEqual({ 2027: USER })
    const flipped = after(row('HardCommitted', 3), committed)
    expect(flipped).toMatchObject({ teamsByYear: {}, team: -1, commitmentTid: 30 })
  })
})
