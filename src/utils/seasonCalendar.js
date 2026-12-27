// The in-season calendar, matching EA's: numbered regular-season weeks from
// Week 0, then a dedicated Conference Championship week, then bowls / CFP.
//
// How many weeks there are depends on the year, as in real life. The rivalry
// games are the weekend after Thanksgiving: 13 weeks after Week 0 in most years,
// 14 when Labor Day falls on September 1 or 2 (2024, 2025, 2030, 2031, 2036…).
// Army–Navy has the week after them to itself, and that is the last one:
// Week 14, or Week 15 in a long year.

/** The last regular-season week (Army–Navy) of a season. */
export function lastRegularSeasonWeek(year) {
  // EA's seasons start at 2024; an NCAA 11 dynasty keeps the 14 weeks it had.
  if (!(Number(year) >= 2024)) return 14
  // Labor Day is the first Monday, so it is the 1st or 2nd when September
  // starts on a Monday or a Sunday.
  return new Date(Date.UTC(Number(year), 8, 1)).getUTCDay() <= 1 ? 15 : 14
}

/** The regular-season weeks of a season, from Week 0. */
export const regularSeasonWeeks = (year) =>
  Array.from({ length: lastRegularSeasonWeek(year) + 1 }, (_, i) => i)

/**
 * Regular-season weeks to offer in a picker. `extra` = weeks already in use (the
 * game being edited, this year's games): earlier builds gave every season a
 * Week 15, and what was filed there stays reachable.
 */
export function regularSeasonWeekOptions(year, extra = []) {
  const weeks = regularSeasonWeeks(year)
  const uses15 = (Array.isArray(extra) ? extra : [extra]).some(w => Number(w) === 15)
  return uses15 && !weeks.includes(15) ? [...weeks, 15] : weeks
}

/** Weeks used by regular-season games/schedule rows for a year (numeric only). */
export function weeksInUse(rows, year) {
  const out = new Set()
  for (const r of rows || []) {
    if (!r) continue
    if (year != null && Number(r.year) !== Number(year)) continue
    const w = Number(r.week)
    if (Number.isInteger(w)) out.add(w)
  }
  return [...out]
}

/** Recap / weekly-scores slots for the weeks after the regular season. */
export const CONF_CHAMP_WEEK_SLOT = 16
export const BOWL_WEEK_SLOT = Object.freeze({ 1: 17, 2: 18, 3: 19, 4: 20 })

/** The slot after a regular-season week: the next week, or championship week. */
export const slotAfterWeek = (week, year) =>
  (Number(week) >= lastRegularSeasonWeek(year) ? CONF_CHAMP_WEEK_SLOT : Number(week) + 1)

/**
 * The slot of the week that JUST completed — the recap the dashboard should
 * surface and the one its "last week" to-do generates:
 *   regular season week N  -> N-1  (Week 1 shows the Week 0 recap)
 *   conference championship -> 14 or 15 (the last regular-season week)
 *   postseason week N       -> 16 for Bowl Week 1 (CCG week), then 17, 18, 19,
 *                              20 for the Recap week (National Championship)
 * Returns null when there is no completed week (preseason, Week 0, offseason).
 */
export function lastCompletedWeekSlot(phase, currentWeek, year) {
  const cw = Number(currentWeek)
  if (!Number.isFinite(cw)) return null
  if (phase === 'regular_season') return cw >= 1 ? cw - 1 : null
  if (phase === 'conference_championship') return lastRegularSeasonWeek(year)
  if (phase === 'postseason') return Math.max(CONF_CHAMP_WEEK_SLOT, CONF_CHAMP_WEEK_SLOT - 1 + cw)
  return null
}

/** Human label for a recap / weekly-scores slot. */
export function weekSlotLabel(slot) {
  const n = Number(slot)
  if (n === -1) return 'Preseason'
  if (n === CONF_CHAMP_WEEK_SLOT) return 'Conference Championship Week'
  if (n === BOWL_WEEK_SLOT[1]) return 'Bowl Week 1'
  if (n === BOWL_WEEK_SLOT[2]) return 'Bowl Week 2'
  if (n === BOWL_WEEK_SLOT[3]) return 'Bowl Week 3 / CFP Semifinals'
  if (n === BOWL_WEEK_SLOT[4]) return 'National Championship'
  return `Week ${slot}`
}

