import { getAbbrFromTid } from '../data/teamRegistry'

/**
 * A team's schedule as far as the dynasty knows it: the saved schedule, plus
 * the regular-season games of weeks the schedule has empty or as a bye. Teams
 * the user doesn't control usually have no saved schedule, only games entered
 * through weekly scores.
 */
export function knownSchedule(savedSchedule, dynasty, tid, year) {
  const me = Number(tid)
  const saved = new Map((savedSchedule || []).map((e) => [Number(e?.week), e]))
  const byWeek = new Map(saved)
  const isOpenWeek = (e) => !e || e.isBye || (!e.opponentTid && (!e.opponent || e.opponent.toUpperCase() === 'BYE'))
  for (const g of dynasty?.games || []) {
    if (!g || Number(g.year) !== Number(year) || (g.gameType && g.gameType !== 'regular')) continue
    const t1 = Number(g.team1Tid)
    const t2 = Number(g.team2Tid)
    if (t1 !== me && t2 !== me) continue
    const opponentTid = t1 === me ? t2 : t1
    const week = Number(g.week)
    if (!opponentTid || !Number.isFinite(week) || !isOpenWeek(saved.get(week))) continue
    const homeTid = g.homeTeamTid == null ? null : Number(g.homeTeamTid)
    byWeek.set(week, {
      week,
      userTeam: getAbbrFromTid(dynasty.teams, me) || '',
      opponent: getAbbrFromTid(dynasty.teams, opponentTid) || '',
      opponentTid,
      location: homeTid === me ? 'home' : homeTid === opponentTid ? 'away' : 'neutral',
      gameId: g.id,
    })
  }
  return [...byWeek.values()].sort((a, b) => Number(a.week) - Number(b.week))
}
