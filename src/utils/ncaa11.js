import { TEAMS, getUserTeamTid, getTidFromAbbr, addCareerEntry } from '../data/teamRegistry'
import { isPlayerOnRoster } from '../context/DynastyContext'
import { applyControlledCoachTeam, getActiveCoachForTeam } from '../data/coachModel'

// The 2010 season's conferences, for dynasties built from NCAA 11 rosters.
// Schools are named by the registry's own abbreviations (TEAMS), never the
// dynasty's: CFB 27 renames about 26 of them. Programs that were not FBS in
// 2010 are left out on purpose.
const NCAA11_CONFERENCES = {
  'ACC': ['BC', 'CLEM', 'DUKE', 'FSU', 'GT', 'UMD', 'MIA', 'UNC', 'NCST', 'UVA', 'VT', 'WAKE'],
  'Big East': ['UC', 'CONN', 'LOU', 'PITT', 'RUTG', 'USF', 'SYR', 'WVU'],
  'Big 12': ['BU', 'COLO', 'ISU', 'KU', 'KSU', 'MIZ', 'NEB', 'OU', 'OKST', 'TEX', 'TAMU', 'TTU'],
  'Big Ten': ['ILL', 'IU', 'IOWA', 'MICH', 'MSU', 'MINN', 'NU', 'OSU', 'PSU', 'PUR', 'WIS'],
  'Conference USA': ['ECU', 'UAB', 'UCF', 'UH', 'MRSH', 'MEM', 'RICE', 'SMU', 'USM', 'TULN', 'TLSA', 'UTEP'],
  'Independent': ['ND', 'NAVY', 'ARMY'],
  'MAC': ['AKR', 'BALL', 'BGSU', 'BUFF', 'CMU', 'EMU', 'KENT', 'M-OH', 'NIU', 'OHIO', 'TEM', 'TOL', 'WMU'],
  'Mountain West': ['AFA', 'BYU', 'CSU', 'UNM', 'SDSU', 'TCU', 'UTAH', 'WYO', 'UNLV'],
  'Pac-12': ['ARIZ', 'ASU', 'CAL', 'ORE', 'ORST', 'STAN', 'UCLA', 'USC', 'WASH', 'WSU'],
  'SEC': ['BAMA', 'ARK', 'AUB', 'FLA', 'UGA', 'UK', 'LSU', 'MISS', 'MSST', 'SCAR', 'UT', 'VAN'],
  'Sun Belt': ['ARST', 'FAU', 'FIU', 'MTSU', 'UNT', 'TROY', 'UL', 'ULM', 'WKU'],
  'WAC': ['BOIS', 'FRES', 'HAW', 'IDHO', 'LT', 'NEV', 'NMSU', 'SJSU', 'USU'],
}

// Idaho dropped to FCS after the NCAA 11 era, so the registry has no slot for it.
const IDAHO_TEAM = {
  abbr: 'IDHO',
  name: 'Idaho Vandals',
  primaryColor: '#B3A369',
  secondaryColor: '#000000',
  logo: 'https://i.imgur.com/Fk9sVs0.png',
}

const CONFERENCE_BY_TID = Object.fromEntries(Object.entries(NCAA11_CONFERENCES).flatMap(([conf, abbrs]) =>
  Object.keys(TEAMS).filter(tid => abbrs.includes(TEAMS[tid].abbr)).map(tid => [tid, conf])))

/**
 * The updateDynasty call that turns a dynasty into a 2010 one: every season
 * re-aligned, programs that weren't FBS then removed, Idaho added to the WAC,
 * and the user's seeded roster cleared for a fresh import.
 */
export function buildNcaa11Migration(dynasty, { playAsIdaho = false, uid = null } = {}) {
  const startYear = Number(dynasty.startYear) || 2024
  const currentYear = Number(dynasty.currentYear) || startYear
  const teams = { ...(dynasty.teams || {}) }

  let idahoTid = Object.keys(teams).find(tid => teams[tid]?.abbr === IDAHO_TEAM.abbr)
  if (!idahoTid) {
    // Past the registry too, whose newest slots belong to CFB 27-only teams.
    idahoTid = String(Math.max(...Object.keys({ ...TEAMS, ...teams }).map(Number).filter(Number.isFinite)) + 1)
    teams[idahoTid] = { ...IDAHO_TEAM, tid: Number(idahoTid), byYear: {}, isCustom: true }
  }

  const oldUserTid = getUserTeamTid(dynasty)
  const oldPosition = (oldUserTid && teams[oldUserTid]?.coachPosition) || dynasty.coachPosition || 'HC'
  const controlledTid = playAsIdaho ? idahoTid : (oldUserTid != null ? String(oldUserTid) : null)

  // Never remove a team somebody plays as, or one the user built.
  const played = new Set([controlledTid, ...Object.values(dynasty.memberTeams || {}).flat().map(String)])
  const conferenceOf = (tid) => (tid === idahoTid ? 'WAC' : CONFERENCE_BY_TID[tid])
  const removed = new Set()
  for (const [tid, team] of Object.entries(teams)) {
    if (!team || team.isFCS || !team.abbr) continue
    if (conferenceOf(tid) || played.has(tid) || team.isCustom) continue
    removed.add(tid)
    delete teams[tid]
  }

  // A team's own conference for the season is what every page reads.
  const years = new Set(Object.keys(dynasty.customConferencesByYear || {}).map(Number).filter(Number.isFinite))
  for (let y = startYear; y <= currentYear; y++) years.add(y)
  const alignment = Object.fromEntries(Object.keys(NCAA11_CONFERENCES).map(conf => [conf, []]))
  for (const [tid, team] of Object.entries(teams)) {
    const conference = conferenceOf(tid)
    if (!conference || !team) continue
    alignment[conference].push(team.abbr)
    const byYear = { ...(team.byYear || {}) }
    for (const y of years) byYear[y] = { ...byYear[y], conference }
    teams[tid] = { ...team, conference, byYear }
  }
  // Cloud saves merge this map, so today's conferences have to be emptied.
  const customConferencesByYear = {}
  for (const y of years) {
    const old = Object.keys(dynasty.customConferencesByYear?.[y] || {})
    customConferencesByYear[y] = { ...Object.fromEntries(old.map(conf => [conf, []])), ...alignment }
  }

  const updates = { teams, customConferencesByYear, customConferences: alignment }
  const options = { replaceTeams: true, replaceSeasonal: ['customConferencesByYear'] }

  // Clear the seeded roster of the team being left (or kept) and everyone on a
  // removed team. Honor-only players are preserved.
  const teamOf = (p) => String(typeof p.team === 'number' ? p.team : getTidFromAbbr(p.team, dynasty))
  const cleared = (dynasty.players || []).filter(p => p && !p.isHonorOnly &&
    ((oldUserTid != null && isPlayerOnRoster(p, oldUserTid, currentYear, dynasty)) || (p.team != null && removed.has(teamOf(p)))))
  if (cleared.length > 0) {
    updates.players = dynasty.players.filter(p => !cleared.includes(p))
    options.confirmedRemovals = { pids: cleared.map(p => p.pid) }
  }

  if (playAsIdaho) {
    for (const [tid, team] of Object.entries(teams)) {
      if (team?.userId === 'currentUser' && tid !== idahoTid) {
        const { userId: _userId, ...rest } = team
        teams[tid] = rest
      }
    }
    teams[idahoTid] = { ...teams[idahoTid], userId: 'currentUser', coachPosition: oldPosition }
    updates.currentTid = Number(idahoTid)
    updates.teamName = IDAHO_TEAM.name
    updates.coachTeamByYear = {
      ...(dynasty.coachTeamByYear || {}),
      [currentYear]: { tid: Number(idahoTid), team: IDAHO_TEAM.abbr, teamName: IDAHO_TEAM.name },
    }
    updates.coachCareer = addCareerEntry(dynasty.coachCareer || [], currentYear, Number(idahoTid), oldPosition)
    if (uid) {
      updates.memberTeams = { ...(dynasty.memberTeams || {}), [uid]: [Number(idahoTid)] }
      updates.memberTeamHistory = {
        ...(dynasty.memberTeamHistory || {}),
        [uid]: { ...(dynasty.memberTeamHistory?.[uid] || {}), [currentYear]: [Number(idahoTid)] },
      }
      // The team a signed-in user sees follows their coach.
      const coach = getActiveCoachForTeam(dynasty, uid, oldUserTid, currentYear)
      if (coach) Object.assign(updates, applyControlledCoachTeam(dynasty, coach.cid, currentYear, Number(idahoTid)))
    }
  }

  const controlledConference = controlledTid && conferenceOf(controlledTid)
  if (controlledConference) updates.conference = controlledConference
  return { updates, options }
}
