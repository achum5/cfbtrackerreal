import { describe, it, expect } from 'vitest'
import {
  applyTop25SheetDiff,
  carryPreseasonEdits,
  healPostseasonPollSlots,
  migrateRanksToRankByWeek,
  replacePreseasonPoll,
  syncGameRanksFromRankByWeek,
} from '../DynastyContext'

// The load-time poll clean-ups run on every open (their flags live in memory
// only), so what matters is that they never undo a poll the user entered.

const Y = 2029 // ends at Week 14
const load = (d) => {
  const { _rankByWeekMigratedV5, ...stored } = migrateRanksToRankByWeek(healPostseasonPollSlots(d))
  return stored
}

// Teams 1..n ranked 1..n (plus an offset into the tids) at one slot.
const pollOf = (slot, firstTid, n = 25) =>
  Array.from({ length: n }, (_, i) => [firstTid + i, { [slot]: i + 1 }])
const dynasty = (polls, extra = {}) => {
  const teams = {}
  for (const [tid, slots] of polls) {
    const prev = teams[tid]?.byYear[Y].rankByWeek || {}
    teams[tid] = { tid, abbr: `T${tid}`, byYear: { [Y]: { rankByWeek: { ...prev, ...slots } } } }
  }
  return { teams, games: [], ...extra }
}
const at = (d, slot) => Object.entries(d.teams)
  .map(([tid, t]) => [t.byYear?.[Y]?.rankByWeek?.[slot], Number(tid)])
  .filter(([r]) => typeof r === 'number')
  .sort((a, b) => a[0] - b[0])
  .map(([, tid]) => tid)
const preseason = (firstTid) => ({ [Y]: Array.from({ length: 25 }, (_, i) => ({ rank: i + 1, tid: firstTid + i })) })
const tids = (first, n = 25) => Array.from({ length: n }, (_, i) => first + i)

describe('regular-season polls survive a reload', () => {
  it("Week 1's poll is not replaced by the preseason poll", () => {
    const d = dynasty([...pollOf(0, 1), ...pollOf(1, 11)], { preseasonRankingsByYear: preseason(1) })
    const once = load(d)
    expect(at(once, 1)).toEqual(tids(11))
    expect(at(once, 0)).toEqual(tids(1))
    expect(load(once)).toEqual(once)
  })

  it('a corrected poll beats the old rank still stored on a game', () => {
    const game = { id: 'g', year: Y, week: 5, team1Tid: 3, team2Tid: 60, team1Rank: 9, team2Rank: 4 }
    const out = load(dynasty(pollOf(5, 1), { games: [game] }))
    expect(at(out, 5)).toEqual(tids(1))
    // Team 3 is in the poll at #3; team 60 is not, so its game is left alone.
    expect(out.games[0]).toMatchObject({ team1Rank: 3, team2Rank: 4 })
  })

  it('a team marked as dropped out stays out', () => {
    const d = dynasty([[7, { 5: null }]], { games: [{ year: Y, week: 5, team1Tid: 7, team1Rank: 12 }] })
    const out = load(d)
    expect(out.teams[7].byYear[Y].rankByWeek[5]).toBeNull()
    expect(out.games[0].team1Rank).toBeNull()
  })

  it('an edited Final Poll or preseason poll is kept', () => {
    const d = dynasty([...pollOf(105, 30), ...pollOf(0, 40)], {
      finalPollsByYear: { [Y]: { media: [{ rank: 1, tid: 2 }] } },
      preseasonRankingsByYear: preseason(1),
    })
    const out = load(d)
    expect(at(out, 105)).toEqual(tids(30))
    expect(at(out, 0)).toEqual(tids(40))
  })
})

describe('correcting the preseason poll', () => {
  const corrected = new Map(tids(5).map((tid, i) => [tid, i + 1]))
  const filledIn = load(dynasty(pollOf(0, 1), { preseasonRankingsByYear: preseason(1) }))

  it('also corrects the copy of it standing in for Week 1', () => {
    expect(at(filledIn, 1)).toEqual(tids(1))
    const teams = replacePreseasonPoll(filledIn.teams, Y, corrected)
    expect(at({ teams }, 0)).toEqual(tids(5))
    expect(at({ teams }, 1)).toEqual(tids(5))
  })

  it('leaves an entered Week 1 poll alone', () => {
    const { teams: entered } = dynasty([...pollOf(0, 1), ...pollOf(1, 11)])
    const teams = replacePreseasonPoll(entered, Y, corrected)
    expect(at({ teams }, 0)).toEqual(tids(5))
    expect(at({ teams }, 1)).toEqual(tids(11))
    const diff = { 1: { [Y]: { 0: 2 } }, 2: { [Y]: { 0: 1 } } }
    expect(carryPreseasonEdits(entered, diff)).toBe(diff)
  })

  it('works for an edit on the Top 25 page too', () => {
    const swap = { 1: { [Y]: { 0: 2 } }, 2: { [Y]: { 0: 1 } }, 25: { [Y]: { 0: null } } }
    const teams = applyTop25SheetDiff(filledIn, carryPreseasonEdits(filledIn.teams, swap))
    const want = [2, 1, ...tids(3, 22)]
    expect(at({ teams }, 0)).toEqual(want)
    expect(at({ teams }, 1)).toEqual(want)
  })
})

describe('polls stored only in the old places are still filled in', () => {
  it('fills the preseason, Week 1, game-week and final polls when empty', () => {
    const d = dynasty([[1, {}], [80, {}]], {
      preseasonRankingsByYear: preseason(1),
      finalPollsByYear: { [Y]: { media: [{ rank: 1, team: 'T80' }] } },
      games: [{ year: Y, week: 6, team1Tid: 80, team1Rank: 14, team2Tid: 81, team2Rank: null }],
    })
    const out = load(d)
    expect(at(out, 0)).toEqual(tids(1))
    expect(at(out, 1)).toEqual(tids(1))
    expect(out.teams[80].byYear[Y].rankByWeek).toEqual({ 6: 14, 105: 1 })
    expect(load(out)).toEqual(out)
  })

  it('fills the rest of a week that only has a couple of ranks, without doubling one up', () => {
    const d = dynasty([[50, { 6: 14 }]], {
      games: [
        { year: Y, week: 6, team1Tid: 80, team1Rank: 14 },
        { year: Y, week: 6, team1Tid: 81, team1Rank: 15 },
      ],
    })
    const out = load(d)
    expect(at(out, 6)).toEqual([50, 81])
    expect(out.games[0].team1Rank).toBe(14)
  })
})

describe('postseason polls stay in their week', () => {
  const ccg = (a, ra, b, rb) => ({ year: Y, week: 'CCG', isConferenceChampionship: true, team1Tid: a, team1Rank: ra, team2Tid: b, team2Rank: rb })
  const bowl = (a, ra, b, rb) => ({ year: Y, week: 'Bowl', isBowlGame: true, bowlWeek: 'week1', team1Tid: a, team1Rank: ra, team2Tid: b, team2Rank: rb })

  it('Conf Champ and bowl polls do not move, however often it reloads', () => {
    const d = dynasty([...pollOf(16, 1), ...pollOf(17, 5), ...pollOf(18, 9)])
    expect(healPostseasonPollSlots(d)).toBe(d)
    const withGames = { ...d, games: [ccg(1, 1, 2, 2), bowl(5, 1, 6, 2)] }
    expect(healPostseasonPollSlots(withGames)).toBe(withGames)
    expect(load(load(withGames)).teams).toEqual(withGames.teams)
  })

  it('the old numbering moves up one when the games prove it, once', () => {
    const d = dynasty([...pollOf(15, 1), ...pollOf(16, 5)], { games: [ccg(1, 1, 2, 2), bowl(5, 1, 6, 2)] })
    const once = healPostseasonPollSlots(d)
    expect(at(once, 15)).toEqual([])
    expect(at(once, 16)).toEqual(tids(1))
    expect(at(once, 17)).toEqual(tids(5))
    expect(healPostseasonPollSlots(once)).toBe(once)
  })

  it('a lone poll at 15 or 100 becomes the Conf Champ poll', () => {
    for (const slot of [15, 100]) {
      const out = healPostseasonPollSlots(dynasty([...pollOf(slot, 1), ...pollOf(17, 5)]))
      expect(at(out, 16)).toEqual(tids(1))
      expect(at(out, 17)).toEqual(tids(5))
      expect(at(out, slot)).toEqual([])
      expect(healPostseasonPollSlots(out)).toBe(out)
    }
  })

  it("leaves a long season's Week 15 poll in Week 15", () => {
    const teams = Object.fromEntries(tids(1).map((tid, i) => [tid, { tid, abbr: `T${tid}`, byYear: { 2030: { rankByWeek: { 14: i + 1, 15: i + 1 } } } }]))
    const inWeek15 = { teams, games: [], currentYear: 2030, currentPhase: 'regular_season', currentWeek: 15 }
    expect(healPostseasonPollSlots(inWeek15)).toBe(inWeek15)
  })

  it('leaves 15 alone when the season has Week 15 games or a Conf Champ poll', () => {
    const wk15 = dynasty(pollOf(15, 1), { games: [{ year: Y, week: 15, team1Tid: 1, team1Rank: 1 }] })
    expect(healPostseasonPollSlots(wk15)).toBe(wk15)
    const both = dynasty([...pollOf(15, 1), ...pollOf(16, 5)])
    expect(healPostseasonPollSlots(both)).toBe(both)
  })
})

describe('game ranks follow an edited poll', () => {
  it('reaches bowl games, whose own week is text', () => {
    const { teams } = dynasty(pollOf(17, 1))
    const games = [{ year: Y, week: 'Bowl', isBowlGame: true, bowlWeek: 'week1', team1Tid: 3, team1Rank: 20, team2Tid: 90, team2Rank: 8 }]
    const out = syncGameRanksFromRankByWeek(games, teams, { [Y]: new Set([17]) })
    expect(out[0]).toMatchObject({ team1Rank: 3, team2Rank: null })
    expect(syncGameRanksFromRankByWeek(games, teams, { [Y]: new Set([18]) })).toBe(games)
  })
})
