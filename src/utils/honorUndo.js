import { getTidFromAbbr } from '../data/teamRegistry'
import { normalizeAwardName } from './playerHeal'
import { normalizePlayerName } from './playerMatching'

const FIELD = { awards: 'accolades', allAmericans: 'allAmericans', allConference: 'allConference' }

/**
 * Take a season's honors off the players the previous list named and the new
 * one doesn't. Honors added by hand in the player editor aren't on the previous
 * list, so they stay.
 *
 * @param {Array|Object} previous the saved list (awards: { [award]: winner })
 * @param {Array} entries the new list, as processHonorPlayers takes it
 */
export function withoutDroppedHonors(players, { honorType, previous, entries, year, dynastyTeams }) {
  const field = FIELD[honorType]
  const tidOf = (e) => e.schoolTid ?? e.tid ?? getTidFromAbbr(e.school || e.team, dynastyTeams)
  const honorOf = (e) => (honorType === 'awards' ? normalizeAwardName(e.award || e.awardKey) : `${e.designation}|${e.position}`)
  const sameTeam = (a, b) => a == null || b == null || Number(a) === Number(b)
  const describe = (e) => ({ name: normalizePlayerName(e.player || e.name), honor: honorOf(e), tid: tidOf(e) })

  const before = Array.isArray(previous) ? previous : Object.entries(previous || {}).map(([award, e]) => ({ ...e, award }))
  const now = (entries || []).map(describe)
  const dropped = before.map(describe).filter((old) =>
    old.name && old.honor && !now.some((e) => e.name === old.name && e.honor === old.honor && sameTeam(e.tid, old.tid)))
  if (dropped.length === 0) return players

  return players.map((p) => {
    const mine = dropped.filter((d) => d.name === normalizePlayerName(p?.name))
    if (mine.length === 0 || !Array.isArray(p[field])) return p
    const kept = p[field].filter((h) =>
      !(Number(h.year) === Number(year) && mine.some((d) => d.honor === honorOf(h) && sameTeam(d.tid, tidOf(h)))))
    return kept.length === p[field].length ? p : { ...p, [field]: kept }
  })
}
