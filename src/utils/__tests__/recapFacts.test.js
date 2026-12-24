import { describe, it, expect } from 'vitest'
import { buildWeekRecapPrompt, conferenceAlignmentBlock } from '../recapPrompts'
import { getCoachContext } from '../../services/geminiService'
import { TEAMS, initializeDynastyTeams } from '../../data/teamRegistry'
import { CFB27_TEAM_ABBRS } from '../../data/cfb27TeamAbbrs'
import { CFB27_CONFERENCES } from '../../data/cfb27Conferences'

const MICH = 57
const OSU = 79
const league = (extraByYear = {}) => {
  const teams = initializeDynastyTeams('cfb26')
  for (const [tid, byYear] of Object.entries(extraByYear)) teams[tid] = { ...teams[tid], byYear }
  return teams
}
const game = (over = {}) => ({
  id: 'g', year: 2027, week: 5, gameType: 'regular', isPlayed: true,
  team1Tid: MICH, team2Tid: OSU, team1Score: 31, team2Score: 28, team1Rank: null, team2Rank: null, ...over,
})
const recap = (teams, games, week = 5) => buildWeekRecapPrompt({ startYear: 2026, currentYear: 2027, teams, games }, 2027, week)

describe('week recap facts', () => {
  it('ranks come from the poll of that week when the game has none', () => {
    const teams = league({ [MICH]: { 2027: { rankByWeek: { 5: 1 } } }, [OSU]: { 2027: { rankByWeek: { 5: 4 } } } })
    const p = recap(teams, [game()])
    expect(p).toContain('HEADLINE GAMES — RANKED vs RANKED')
    expect(p).toMatch(/#1 Michigan.*#4 Ohio State/)
    expect(recap(teams, [game({ team1Rank: 7 })])).toMatch(/#7 Michigan/)
  })

  it('lists box score lines and season totals', () => {
    const box = (yards) => ({ byTid: {
      [MICH]: {
        passing: [{ playerName: 'Backup Arm', yards: 12, tD: 0, iNT: 0 }, { playerName: 'Pat Passer', yards, tD: 3, iNT: 1 }],
        rushing: [{ playerName: 'Pat Passer', carries: 4, yards: 21, tD: 0 }],
        defense: [{ playerName: 'Dan Defender', solo: 5, assists: 2, sack: 1.5, iNT: 0 }],
      },
    } })
    const p = recap(league(), [game({ boxScore: box(300) }), game({ id: 'f', week: 4, boxScore: box(200) })])
    expect(p).toMatch(/Pat Passer \(Michigan Wolverines\) — 300 pass yds, 3 TD, 1 INT/)
    expect(p).toMatch(/Dan Defender \(Michigan Wolverines\) — 7 tackles, 1.5 sacks/)
    expect(p).toMatch(/Pat Passer \(Michigan Wolverines\) — 500 yds, 6 TD, 2 INT in 2 games/)
    // Two teams with box scores say nothing about the rest of the country.
    expect(p).toContain('NOT national leaders')
    expect(p).not.toContain('HEISMAN WATCH')
  })

  it('lists a moved CFB 27 team once, in its new conference', () => {
    const teams = initializeDynastyTeams('cfb27')
    for (const [tid, abbr] of Object.entries(CFB27_TEAM_ABBRS)) if (teams[tid]) teams[tid].abbr = abbr
    for (const [tid, conference] of Object.entries(CFB27_CONFERENCES)) if (teams[tid]) teams[tid] = { ...teams[tid], byYear: { 2026: { conference } } }
    const florida = Object.keys(TEAMS).find(tid => TEAMS[tid].abbr === 'FLA')
    teams[florida].byYear[2027] = { conference: 'ACC' }
    const lines = conferenceAlignmentBlock({ startYear: 2026, currentYear: 2027, teams }, 2027).split('\n')
    expect(lines.filter(l => l.includes('Florida Gators')).map(l => l.split(':')[0])).toEqual(['ACC'])
    const names = lines.flatMap(l => l.slice(l.indexOf(': ') + 2).split(', '))
    expect(new Set(names).size).toBe(names.length)
  })

  it('falls back to the default conferences when none are stored', () => {
    expect(conferenceAlignmentBlock({ startYear: 2026, teams: league() }, 2026)).toMatch(/^SEC: .*Alabama Crimson Tide/m)
  })
})

describe('coach tenure', () => {
  const staff = (hcName) => ({ coachingStaff: { hcName } })
  const ctx = (byYear, extra = {}, year = 2028) =>
    getCoachContext({ startYear: 2026, currentYear: year, games: [], teams: league({ [MICH]: byYear }), ...extra }, 'MICH', year)

  it("counts from the user's first season, never from before the dynasty", () => {
    const coachTeamByYear = { 2026: { tid: MICH }, 2027: { tid: MICH }, 2028: { tid: MICH } }
    const all = { 2026: staff('A'), 2027: staff('A'), 2028: staff('A') }
    expect(ctx(all, { coachTeamByYear })).toMatchObject({ yearAtSchool: 3, stintStartYear: 2026, tenureKnown: true })
    expect(ctx(all, { coachTeamByYear }, 2026)).toMatchObject({ yearAtSchool: 1, framingCue: 'first season as MICH head coach' })
  })

  it('counts from the season he replaced someone, across a season with no staff entered', () => {
    expect(ctx({ 2026: staff('B'), 2028: staff('A') })).toMatchObject({ yearAtSchool: 1, tenureKnown: true })
    expect(ctx({ 2026: staff('A'), 2028: staff('A') })).toMatchObject({ yearAtSchool: 3, stintStartYear: 2026 })
  })

  it("does not call a coach new just because the records start there", () => {
    expect(ctx({ 2026: staff('A') }, {}, 2026)).toMatchObject({ tenureKnown: false, framingCue: null })
  })
})
