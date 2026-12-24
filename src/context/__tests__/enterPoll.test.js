import { describe, it, expect } from 'vitest'
import { currentPollSlot, derivePollFromTeams, enterPollRanks, getTeamRankForWeek, replacePoll } from '../DynastyContext'

const YEAR = 2027
const teamsWith = (ranks, week = 5) => Object.fromEntries(Array.from({ length: 40 }, (_, i) => i + 1).map((tid) => [tid, {
  tid, abbr: `T${tid}`, byYear: { [YEAR]: { wins: 3, rankByWeek: ranks[tid] ? { 4: 9, [week]: ranks[tid] } : {} } },
}]))
const at = (teams, tid, week = 5) => teams[tid].byYear[YEAR].rankByWeek[week]
const inOrder = (...tids) => new Map(tids.map((tid, i) => [tid, i + 1]))

describe('currentPollSlot', () => {
  it.each([
    ['preseason', 0, 0], ['regular_season', 0, 0], ['regular_season', 9, 9], ['conference_championship', 1, 16],
    ['postseason', 1, 17], ['postseason', 2, 18], ['postseason', 3, 19], ['postseason', 4, 20], ['postseason', 5, 105],
    ['offseason', 3, 105],
  ])('%s week %i is slot %i', (currentPhase, currentWeek, slot) => {
    expect(currentPollSlot({ currentPhase, currentWeek })).toBe(slot)
  })
})

describe('enterPollRanks', () => {
  const before = teamsWith({ 1: 1, 2: 2, 3: 3, 4: 4 })

  it('clears a team whose rank now belongs to another', () => {
    const after = enterPollRanks(before, YEAR, 5, inOrder(2, 1, 9))
    expect([at(after, 2), at(after, 1), at(after, 9), at(after, 3)]).toEqual([1, 2, 3, null])
    expect(derivePollFromTeams(after, YEAR, 5).map((e) => [e.rank, e.tid])).toEqual([[1, 2], [2, 1], [3, 9], [4, 4]])
  })
  it('keeps the rest of the poll, other weeks and other data', () => {
    const after = enterPollRanks(before, YEAR, 5, inOrder(9))
    expect(at(after, 4)).toBe(4)
    expect(after[1].byYear[YEAR]).toMatchObject({ wins: 3, rankByWeek: { 4: 9, 5: null } })
    expect(at(before, 1)).toBe(1)
  })
  it('changes nothing when no ranks came through', () => {
    expect(enterPollRanks(before, YEAR, 5, new Map(), new Set([1, 2, 3]))).toEqual(before)
  })
  it('believes "unranked" only from a whole poll', () => {
    const shown = new Set([4])
    expect(at(enterPollRanks(before, YEAR, 5, inOrder(1, 2, 3), shown), 4)).toBe(4)
    const whole = new Map(Array.from({ length: 12 }, (_, i) => [20 + i, i + 10]))
    expect(at(enterPollRanks(before, YEAR, 5, whole, shown), 4)).toBe(null)
  })
  it('a dropped team is unranked from that week on', () => {
    const teams = enterPollRanks(before, YEAR, 5, inOrder(9))
    expect(getTeamRankForWeek({ teams, currentYear: YEAR, games: [] }, 1, YEAR, 6)).toBe(null)
  })
})

it('replacePoll makes the list the whole poll', () => {
  const after = replacePoll(teamsWith({ 1: 1, 2: 2, 3: 3 }, 105), YEAR, 105, inOrder(3, 8))
  expect(derivePollFromTeams(after, YEAR, 105).map((e) => e.tid)).toEqual([3, 8])
  expect(at(after, 1, 105)).toBe(null)
})
