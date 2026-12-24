import { TEAMS_BYYEAR_FLAT_FIELDS } from '../services/seasonSubcollection'

// Season maps the CFB 27 save sync writes. Emptied by "Reset CFB27 Sync Data".
const SYNCED_MAPS = [
  'playersOfWeekByYear', 'heismanWatchByYear', 'allAmericansByYear', 'awardsByYear',
  'cfpSeedsByYear', 'cfpSeedsByYearTid', 'cfpBowlConfigByYear', 'leagueDraftResultsByYear',
  'playersLeavingByYear', 'preseasonRankingsByYear', 'finalPollsByYear',
]
// A team's conference is part of its identity, not synced season data.
const KEPT_TEAM_FIELDS = ['conferenceByTeamYear', 'divisionByTeamYear']

/** The updateDynasty call that takes a dynasty back to before its first sync. */
export function buildCfb27Reset(dynasty) {
  const teams = {}
  for (const [tid, team] of Object.entries(dynasty?.teams || {})) {
    const byYear = {}
    for (const [year, yd] of Object.entries(team?.byYear || {})) {
      const kept = {}
      if (yd?.conference) kept.conference = yd.conference
      if (yd?.division) kept.division = yd.division
      // Stored in its own record per team and year, so it has to be emptied.
      if (yd?.recruitingClassRoster) kept.recruitingClassRoster = []
      if (Object.keys(kept).length > 0) byYear[year] = kept
    }
    teams[tid] = {
      ...team,
      byYear,
      pendingUserId: null,
      coachPosition: team?.userId ? team.coachPosition : null,
    }
  }

  const emptied = [
    ...SYNCED_MAPS,
    ...Object.keys(TEAMS_BYYEAR_FLAT_FIELDS).filter(f => !KEPT_TEAM_FIELDS.includes(f)),
  ]
  return {
    updates: {
      players: [],
      games: [],
      teams,
      currentWeek: 0,
      currentPhase: 'preseason',
      coachOffers: [],
      newJobData: null,
      ...Object.fromEntries(emptied.map(field => [field, {}])),
    },
    options: {
      replaceTeams: true,
      replaceSeasonal: emptied,
      confirmedRemovals: {
        pids: (dynasty?.players || []).map(p => p?.pid).filter(pid => pid != null),
        gameIds: (dynasty?.games || []).map(g => g?.id).filter(id => id != null),
      },
    },
  }
}
