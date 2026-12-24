import { describe, it, expect } from 'vitest'
import { buildNcaa11Migration } from '../ncaa11'
import { TEAMS, initializeDynastyTeams } from '../../data/teamRegistry'
import { CFB27_TEAM_ABBRS } from '../../data/cfb27TeamAbbrs'
import { CFB27_CONFERENCES } from '../../data/cfb27Conferences'
import { getCustomConferencesForYear } from '../../context/DynastyContext'

const tidOf = (abbr) => Object.keys(TEAMS).find(tid => TEAMS[tid].abbr === abbr)
const MICH = Number(tidOf('MICH'))
const ME = 'uid1'

function dynasty(edition, over = {}) {
  const teams = initializeDynastyTeams(edition)
  if (edition === 'cfb27') {
    for (const [tid, abbr] of Object.entries(CFB27_TEAM_ABBRS)) teams[tid] = { ...teams[tid], abbr }
  }
  for (const [tid, conference] of Object.entries(CFB27_CONFERENCES)) {
    if (teams[tid]) teams[tid] = { ...teams[tid], byYear: { 2026: { conference } } }
  }
  teams[MICH] = { ...teams[MICH], userId: 'currentUser', coachPosition: 'HC' }
  return {
    startYear: 2026, currentYear: 2027, currentTid: MICH, teams, players: [],
    customConferencesByYear: { 2026: { SEC: ['BAMA', 'TEX'], American: ['MEM'] } }, ...over,
  }
}
const migrate = (d, opts) => {
  const { updates, options } = buildNcaa11Migration(d, opts)
  return { d: { ...d, ...updates }, options }
}

describe.each(['cfb26', 'cfb27'])('Migrate to NCAA 11 on a %s dynasty', (edition) => {
  it('gives every season the 2010 conferences and removes only programs that were not FBS', () => {
    const { d } = migrate(dynasty(edition))
    for (const year of [2026, 2027]) {
      const conf = getCustomConferencesForYear(d, year)
      expect(Object.fromEntries(Object.entries(conf).map(([k, v]) => [k, v.length]))).toEqual({
        'ACC': 12, 'Big East': 8, 'Big 12': 12, 'Big Ten': 11, 'Conference USA': 12, 'Independent': 3,
        'MAC': 13, 'Mountain West': 9, 'Pac-12': 10, 'SEC': 12, 'Sun Belt': 9, 'WAC': 9,
      })
      for (const [school, conference] of [['FLA', 'SEC'], ['TEX', 'Big 12'], ['SYR', 'Big East'], ['BOIS', 'WAC'], ['MICH', 'Big Ten']]) {
        expect(conf[conference]).toContain(d.teams[tidOf(school)].abbr)
      }
    }
    expect(d.teams[tidOf('APP')]).toBeUndefined()
    // Emptied, because a cloud save merges this map.
    expect(d.customConferencesByYear[2026].American).toEqual([])
  })

  it('adds Idaho on a slot of its own', () => {
    const { d } = migrate(dynasty(edition))
    const idaho = Object.keys(d.teams).find(tid => d.teams[tid].abbr === 'IDHO')
    expect(TEAMS[idaho]).toBeUndefined()
    expect(migrate(d).d.teams[idaho]).toEqual(d.teams[idaho])
  })
})

it('keeps teams people play as and teams they built', () => {
  const app = tidOf('APP')
  const jmu = tidOf('JMU')
  const base = dynasty('cfb27', { memberTeams: { friend: [Number(app)] } })
  base.teams[jmu] = { ...base.teams[jmu], abbr: 'MYU', name: 'My University', isCustom: true }
  const { d } = migrate(base)
  expect(d.teams[app].name).toContain('Appalachian')
  expect(d.teams[jmu].name).toBe('My University')
})

it("clears the user's roster and players of removed teams, by exact id", () => {
  const player = (pid, team, over) => ({ pid, name: `P${pid}`, team, teamsByYear: { 2027: team }, ...over })
  const players = [player(1, MICH), player(2, Number(tidOf('APP'))), player(3, Number(tidOf('FLA'))), player(4, MICH, { isHonorOnly: true })]
  const { d, options } = migrate(dynasty('cfb27', { players }))
  expect(d.players.map(p => p.pid)).toEqual([3, 4])
  expect(options.confirmedRemovals).toEqual({ pids: [1, 2] })
})

it('playing as Idaho moves the signed-in coach there', () => {
  const coaches = { c_1: { cid: 'c_1', controlledBy: ME, byYear: { 2027: { teamTid: MICH, role: 'HC' } } } }
  const { d } = migrate(dynasty('cfb27', { coaches }), { playAsIdaho: true, uid: ME })
  expect(d.teams[d.currentTid]).toMatchObject({ abbr: 'IDHO', userId: 'currentUser' })
  expect(d.coaches.c_1.byYear[2027].teamTid).toBe(d.currentTid)
  expect(d.memberTeams).toEqual({ [ME]: [d.currentTid] })
  expect(d.teams[MICH].userId).toBeUndefined()
  expect(d.conference).toBe('WAC')
})
