import { normalizePastedConference } from '../services/sheetsService'

const sameTeam = (a, b) => (a.tid != null && b.tid != null ? Number(a.tid) === Number(b.tid) : a.team === b.team)

/**
 * Conference standings after an import. Both sides are { conference: [team row] }.
 * An imported conference replaces the saved one, under the name it is saved as
 * ("C-USA" and "Conference USA" are one conference). The others stay, minus
 * `removedTeams` and any team the import lists in another conference.
 */
export function mergeStandings(saved, imported, removedTeams = []) {
  const next = {}
  const savedAs = new Map(Object.keys(saved || {}).map((name) => [normalizePastedConference(name), name]))
  const replaced = new Set()
  for (const [name, teams] of Object.entries(imported || {})) {
    const key = savedAs.get(normalizePastedConference(name)) ?? name
    replaced.add(key)
    // Points weren't on screen: a team that has played hasn't scored 0 all season.
    next[key] = teams.map((team) => {
      const before = (Array.isArray(saved?.[key]) ? saved[key] : []).find((t) => sameTeam(t, team))
      return { ...team, pointsFor: team.pointsFor || before?.pointsFor || 0, pointsAgainst: team.pointsAgainst || before?.pointsAgainst || 0 }
    })
  }
  const gone = [...removedTeams, ...Object.values(imported || {}).flat()]
  for (const [name, teams] of Object.entries(saved || {})) {
    if (replaced.has(name)) continue
    const kept = Array.isArray(teams) ? teams.filter((t) => !gone.some((g) => sameTeam(g, t))) : teams
    if (!Array.isArray(teams) || kept.length > 0) next[name] = kept
  }
  return next
}
