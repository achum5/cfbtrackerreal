import { describe, it, expect } from 'vitest'
import {
  lastRegularSeasonWeek, regularSeasonWeeks, regularSeasonWeekOptions, slotAfterWeek, weeksInUse,
} from '../seasonCalendar'

// The last regular-season week is Army–Navy's own: Week 14 in most years, 15
// when the season is a week longer.

describe('season calendar', () => {
  it('ends the regular season at Week 14, or 15 in a long year', () => {
    const long = Array.from({ length: 24 }, (_, i) => 2024 + i).filter((y) => lastRegularSeasonWeek(y) === 15)
    expect(long).toEqual([2024, 2025, 2030, 2031, 2036, 2041, 2042, 2047])
    expect(lastRegularSeasonWeek('2030')).toBe(15)
    // The NCAA 11 dynasties and anything without a year stay at 14.
    for (const year of [2013, 2019, undefined, null, '']) expect(lastRegularSeasonWeek(year)).toBe(14)
    expect(regularSeasonWeeks(2026)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
  })

  it('goes from the last week into championship week', () => {
    expect([slotAfterWeek(13, 2026), slotAfterWeek(14, 2026)]).toEqual([14, 16])
    expect([slotAfterWeek(14, 2030), slotAfterWeek(15, 2030)]).toEqual([15, 16])
  })

  it('offers Week 15 in a short year only when something was filed there', () => {
    const weeks = regularSeasonWeeks(2026)
    expect(regularSeasonWeekOptions(2026)).toEqual(weeks)
    expect(regularSeasonWeekOptions(2026, [3, 'CCG', undefined])).toEqual(weeks)
    expect(regularSeasonWeekOptions(2026, ['15'])).toEqual([...weeks, 15])
    expect(regularSeasonWeekOptions(2030, [15])).toEqual(regularSeasonWeeks(2030))
  })

  it('collects the numeric weeks a year of games uses, ignoring other years and CCG strings', () => {
    const games = [
      { year: 2030, week: 0 }, { year: 2030, week: '15' }, { year: 2030, week: 'CCG' },
      { year: 2029, week: 15 }, null,
    ]
    expect(weeksInUse(games, 2030).sort((a, b) => a - b)).toEqual([0, 15])
    expect(weeksInUse(games, 2031)).toEqual([])
    expect(weeksInUse(undefined, 2030)).toEqual([])
  })
})

import { lastCompletedWeekSlot, weekSlotLabel, CONF_CHAMP_WEEK_SLOT, BOWL_WEEK_SLOT } from '../seasonCalendar'

describe('lastCompletedWeekSlot — the recap the dashboard surfaces', () => {
  it('regular season: the previous week, including Week 0 at Week 1', () => {
    expect(lastCompletedWeekSlot('regular_season', 0)).toBeNull()
    expect(lastCompletedWeekSlot('regular_season', 1)).toBe(0)
    expect(lastCompletedWeekSlot('regular_season', 14)).toBe(13)
  })
  it('conference championship week: Week 14, never the phantom Week 15', () => {
    expect(lastCompletedWeekSlot('conference_championship', 1, 2026)).toBe(14)
    expect(lastCompletedWeekSlot('conference_championship', 1, 2030)).toBe(15)
  })
  it('postseason: CCG week at Bowl Week 1, then each bowl week, then the title game at the recap week', () => {
    expect(lastCompletedWeekSlot('postseason', 1)).toBe(CONF_CHAMP_WEEK_SLOT)
    expect(lastCompletedWeekSlot('postseason', 2)).toBe(BOWL_WEEK_SLOT[1])
    expect(lastCompletedWeekSlot('postseason', 3)).toBe(BOWL_WEEK_SLOT[2])
    expect(lastCompletedWeekSlot('postseason', 4)).toBe(BOWL_WEEK_SLOT[3])
    expect(lastCompletedWeekSlot('postseason', 5)).toBe(BOWL_WEEK_SLOT[4])
  })
  it('nothing to surface in preseason / offseason or with a bad week', () => {
    expect(lastCompletedWeekSlot('preseason', 0)).toBeNull()
    expect(lastCompletedWeekSlot('offseason', 3)).toBeNull()
    expect(lastCompletedWeekSlot('regular_season', 'x')).toBeNull()
  })
})

describe('weekSlotLabel', () => {
  it('names every slot the way the recap modal and prompts do', () => {
    expect(weekSlotLabel(-1)).toBe('Preseason')
    expect(weekSlotLabel(0)).toBe('Week 0')
    expect(weekSlotLabel(14)).toBe('Week 14')
    expect(weekSlotLabel(16)).toBe('Conference Championship Week')
    expect(weekSlotLabel(17)).toBe('Bowl Week 1')
    expect(weekSlotLabel(19)).toBe('Bowl Week 3 / CFP Semifinals')
    expect(weekSlotLabel(20)).toBe('National Championship')
  })
})
