import { snapshotAllMembersForYear } from '../data/leagueModel'
import { deriveMemberTeamsIndex, getActiveCoachForTeam, getCoaches, getCoachesControlledBy, setCoachSeason } from '../data/coachModel'
import { getAbbrFromTid } from '../data/teamRegistry'
import { getTeamConference } from '../data/conferenceTeams'

/**
 * The member and coach records once the owner takes over another team after
 * `endedSeason`: that season stays with the old one, the new one starts the
 * season after. Returns the fields to save.
 */
export function moveOwnerToTeam(dynasty, newTid, role, endedSeason) {
  const ownerUid = dynasty.userId
  if (!ownerUid || !Number.isFinite(endedSeason)) return {}
  // Legacy mirror (kept for fallback / read-compat), from the teams everyone
  // had before the move.
  const memberTeamHistory = snapshotAllMembersForYear(dynasty, endedSeason)

  // Coach entity (source of truth): advance the owner's ACTIVE coach onto the
  // new team for the UPCOMING season. The ended season's byYear stays on the
  // old team so its games keep attributing there.
  const activeCoach =
    getActiveCoachForTeam(dynasty, ownerUid, Number(dynasty.currentTid), endedSeason) ||
    getCoachesControlledBy(dynasty, ownerUid)[0] || null
  if (activeCoach) {
    const coaches = {
      ...getCoaches(dynasty),
      [activeCoach.cid]: setCoachSeason(activeCoach, endedSeason + 1, { teamTid: newTid, role, hiredVia: 'carousel' }),
    }
    return {
      memberTeamHistory,
      coaches,
      // Re-derive the security index from the updated coaches, merged over the
      // existing index so no member is dropped.
      memberTeams: {
        ...(dynasty.memberTeams || {}),
        ...deriveMemberTeamsIndex({ ...dynasty, currentYear: endedSeason, coaches }),
      },
    }
  }

  // Fallback memberTeams swap when there was no coach to advance (un-migrated
  // edge) — keeps the live team correct regardless.
  const memberTeams = dynasty.memberTeams || {}
  const ownerTeams = Array.isArray(memberTeams[ownerUid]) ? memberTeams[ownerUid].map(Number) : []
  return {
    memberTeamHistory,
    memberTeams: { ...memberTeams, [ownerUid]: [newTid, ...ownerTeams.slice(1).filter((t) => t !== newTid)] },
  }
}

/**
 * Everything but `teams` that changes when the owner coaches `tid` as
 * `position` from season `year` on. Seasons before it with no team on record
 * were coached at the old one.
 */
export function startNewJob(dynasty, { tid, position }, year) {
  const seasonAt = (teamTid, role, conference) => ({
    tid: teamTid,
    team: getAbbrFromTid(dynasty.teams, teamTid),
    teamName: dynasty.teams?.[teamTid]?.name,
    position: role,
    conference,
  })
  const conference = getTeamConference(getAbbrFromTid(dynasty.teams, tid), null, dynasty.teams) || ''
  const coachTeamByYear = { ...(dynasty.coachTeamByYear || {}) }
  for (let y = Number(dynasty.startYear); y < year; y++) {
    coachTeamByYear[y] ??= seasonAt(Number(dynasty.currentTid), dynasty.coachPosition || 'HC', dynasty.conference ?? '')
  }
  coachTeamByYear[year] = seasonAt(tid, position, conference)
  return {
    currentTid: tid,
    teamName: dynasty.teams?.[tid]?.name,
    coachPosition: position,
    conference,
    coachTeamByYear,
    ...moveOwnerToTeam(dynasty, tid, position, year - 1),
  }
}
