/**
 * Strip teams[tid].byYear[year].recruitingClassRoster OUT of a teams object,
 * returning both the stripped copy and the extracted values as
 * { [tidKey]: { [yearKey]: roster } } — the shape
 * saveRecruitingClassesSubcollection expects. Same job as
 * stripTeamsByYearFlatFields (seasonSubcollection.js) but for this one field,
 * which deliberately ISN'T in that shared registry — see
 * getRecruitingClassesSubcollection's own header comment for why this field
 * needs its own (tid, year)-granular subcollection instead of the shared
 * per-YEAR seasons doc every other teams[].byYear[] field routes through.
 */
export function stripRecruitingClassRosterFromTeams(teams) {
  const extracted = {}
  if (!teams || typeof teams !== 'object') return { strippedTeams: teams, extracted }
  let stripped = teams
  let teamsTouched = false
  for (const [tidKey, team] of Object.entries(teams)) {
    const byYear = team?.byYear
    if (!byYear || typeof byYear !== 'object') continue
    let byYearTouched = false
    let nextByYear = byYear
    for (const [yearKey, yearData] of Object.entries(byYear)) {
      if (!yearData || typeof yearData !== 'object' || !('recruitingClassRoster' in yearData)) continue
      if (!extracted[tidKey]) extracted[tidKey] = {}
      extracted[tidKey][yearKey] = yearData.recruitingClassRoster
      if (!byYearTouched) { nextByYear = { ...byYear }; byYearTouched = true }
      const { recruitingClassRoster, ...restYearData } = nextByYear[yearKey]
      nextByYear[yearKey] = restYearData
    }
    if (byYearTouched) {
      if (!teamsTouched) { stripped = { ...teams }; teamsTouched = true }
      stripped[tidKey] = { ...team, byYear: nextByYear }
    }
  }
  return { strippedTeams: stripped, extracted }
}

/**
 * Inverse of stripRecruitingClassRosterFromTeams: fold the recruitingClasses
 * subcollection's `{ [tidKey]: { [yearKey]: roster } }` shape (see
 * getRecruitingClassesSubcollection) back onto teams[tid].byYear[year].
 * recruitingClassRoster, so every existing reader (Recruiting.jsx,
 * TeamYear.jsx) keeps working unchanged — they only ever read that inline
 * path, never call this subcollection directly.
 */
export function foldRecruitingClassesIntoTeams(teams, recruitingClasses) {
  if (!teams || typeof teams !== 'object' || !recruitingClasses) return teams
  let next = teams
  let touched = false
  for (const [tidKey, byYearMap] of Object.entries(recruitingClasses)) {
    if (!byYearMap || typeof byYearMap !== 'object' || !next[tidKey]) continue
    for (const [yearKey, roster] of Object.entries(byYearMap)) {
      if (!touched) { next = { ...teams }; touched = true }
      const team = next[tidKey]
      const byYear = team.byYear || {}
      const yearData = byYear[yearKey] || {}
      next[tidKey] = { ...team, byYear: { ...byYear, [yearKey]: { ...yearData, recruitingClassRoster: roster } } }
    }
  }
  return next
}
