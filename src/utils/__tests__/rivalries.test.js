import { describe, it, expect } from 'vitest'
import { NAMED_RIVALRIES } from '../../data/rivalries'
import { TROPHIES } from '../../data/trophies'
import { TEAMS, initializeDynastyTeams } from '../../data/teamRegistry'
import { getBuiltInRivalries, getBuiltInRivalsForTeam, getEarnedTrophies, getRivalryGameName, getRivalryTrophyForTeams } from '../trophyEngine'
import { addRivalry, isListedRivalry, listManagedRivalries, removeRivalry, syncTeamRivalries, updateManagedRivalry } from '../rivalryEngine'

const teams = initializeDynastyTeams('cfb27')
const tidOf = (abbr) => Number(Object.values(teams).find((t) => t.abbr === abbr).tid)
const [MIAMI_OH, OHIO, APP, GASO, BAMA, AUB, ARMY, NAVY, RICE, UTEP, AKR, KENT] =
  ['M-OH', 'OHIO', 'APP', 'GASO', 'BAMA', 'AUB', 'ARMY', 'NAVY', 'RICE', 'UTEP', 'AKR', 'KENT'].map(tidOf)
const dynasty = (extra = {}) => ({ teams, currentTid: MIAMI_OH, currentYear: 2027, ...extra })
let n = 0
const newId = () => `new-${++n}`
const listed = (d, tid) => d.rivalries.filter((r) => isListedRivalry(d, r, tid)).map((r) => r.name)

describe('the rivalry list', () => {
  it('names two real, different teams for every entry, once per pairing', () => {
    const ids = NAMED_RIVALRIES.map((r) => r.id)
    expect(new Set([...ids, ...TROPHIES.map((t) => t.id)]).size).toBe(ids.length + TROPHIES.length)
    const pairs = NAMED_RIVALRIES.map((r) => [...r.teamTids].sort((a, b) => a - b).join('-'))
    expect(new Set(pairs).size).toBe(pairs.length)
    for (const r of NAMED_RIVALRIES) {
      expect(new Set(r.teamTids).size).toBe(2)
      for (const tid of r.teamTids) expect(teams[tid]?.isFCS, r.id).toBeFalsy()
      // The id is built from the two abbreviations, so a wrong tid shows up here.
      expect(r.id).toBe(`rivalry-${r.teamTids.map((tid) => teams[tid].abbr.toLowerCase()).join('-')}`)
    }
  })
  it('leaves out a school the edition does not have or a teambuilder team replaced', () => {
    const cfb26 = { teams: initializeDynastyTeams('cfb26') }
    const has = (d, id) => getBuiltInRivalries(d).some((r) => r.id === id)
    expect(has(dynasty(), 'rivalry-ndsu-wyo')).toBe(true)
    expect(has(cfb26, 'rivalry-ndsu-wyo')).toBe(false)
    const takeover = dynasty({ teams: { ...teams, [OHIO]: { ...teams[OHIO], name: 'Springfield Isotopes', isCustom: true } } })
    expect(has(takeover, 'rivalry-m-oh-ohio')).toBe(false)
  })
})

describe('marking a game as a rivalry', () => {
  it('covers rivalries without a trophy', () => {
    expect(getRivalryTrophyForTeams(dynasty(), OHIO, MIAMI_OH)).toMatchObject({ name: 'Battle of the Bricks', image: null, category: 'rivalry' })
    expect(getRivalryTrophyForTeams(dynasty(), BAMA, AUB)?.name).toBe('Iron Bowl')
    expect(getRivalryTrophyForTeams(dynasty(), RICE, UTEP)).toBeNull()
  })
  it('keeps a trophy ahead of a plain name, and never awards one without a trophy', () => {
    expect(getRivalryTrophyForTeams(dynasty(), ARMY, NAVY)?.id).toBe('commander-in-chiefs')
    const win = (a, b) => [{ teamTid: a, startYear: 2027, endYear: 2027, games: [{ year: 2027, team1Tid: a, team2Tid: b, winnerTid: a }] }]
    expect(Object.keys(getEarnedTrophies(dynasty(), win(MIAMI_OH, OHIO)))).toEqual([])
    expect(Object.keys(getEarnedTrophies(dynasty(), win(ARMY, NAVY)))).toEqual(['commander-in-chiefs'])
  })
  it('follows the edits made on Manage Rivalries', () => {
    const edited = dynasty({ rivalryOverrides: { 'rivalry-m-oh-ohio': { name: 'Brick Fight' } } })
    expect(getRivalryTrophyForTeams(edited, MIAMI_OH, OHIO)?.name).toBe('Brick Fight')
    const hidden = dynasty({ rivalryOverrides: { 'rivalry-m-oh-ohio': { hidden: true } } })
    expect(getRivalryTrophyForTeams(hidden, MIAMI_OH, OHIO)).toBeNull()
    // Nor through the copy the team's tab had already added.
    const copy = { id: 'x', tid: MIAMI_OH, rivalTid: OHIO, name: 'Battle of the Bricks', active: true, manuallyAdded: false }
    expect(getRivalryTrophyForTeams({ ...hidden, rivalries: [copy] }, MIAMI_OH, OHIO)).toBeNull()
  })
  it('counts a rival added by hand on a team page, until it is removed or switched off', () => {
    const mine = { id: 'x', tid: RICE, rivalTid: UTEP, name: 'Texas Two-Step', active: true, manuallyAdded: true }
    const name = (r) => getRivalryTrophyForTeams(dynasty({ rivalries: [r] }), UTEP, RICE)?.name
    expect(name(mine)).toBe('Texas Two-Step')
    expect(name({ ...mine, name: null })).toBe('UTEP–Rice Rivalry')
    expect(name({ ...mine, active: false })).toBeUndefined()
    expect(name({ ...mine, dismissed: true })).toBeUndefined()
    // No tid: from before entries recorded one, so it's the current team's.
    expect(getRivalryTrophyForTeams({ ...dynasty({ rivalries: [{ ...mine, tid: undefined }] }), currentTid: RICE }, UTEP, RICE)?.name).toBe('Texas Two-Step')
  })
  it('does not let an unnamed synced rival hide the real name', () => {
    const synced = { id: `cfb27-rival-${AUB}`, tid: BAMA, rivalTid: AUB, name: null, active: true, manuallyAdded: false }
    expect(getRivalryTrophyForTeams(dynasty({ rivalries: [synced] }), BAMA, AUB)?.name).toBe('Iron Bowl')
  })
  it('gives a recap a name that reads as part of a sentence', () => {
    expect(getRivalryGameName(dynasty(), MIAMI_OH, OHIO)).toBe('the Battle of the Bricks')
    expect(getRivalryGameName(dynasty(), APP, GASO)).toBe('Deeper Than Hate')
    expect(getRivalryGameName(dynasty(), RICE, UTEP)).toBeNull()
  })
})

describe("a team's Rivalries tab", () => {
  it('starts with every built-in rival, with or without a trophy', () => {
    expect(getBuiltInRivalsForTeam(dynasty(), AKR)).toEqual([{ rivalTid: KENT, name: 'Battle for the Wagon Wheel', trophyName: 'Wagon Wheel Trophy' }])
    expect(getBuiltInRivalsForTeam(dynasty(), OHIO).map((r) => r.trophyName)).toEqual(['The Bell', null])
    const d = dynasty({ rivalries: [] })
    d.rivalries = syncTeamRivalries(d, MIAMI_OH, newId)
    expect(listed(d, MIAMI_OH).sort()).toEqual(['Battle for the Victory Bell', 'Battle of the Bricks', 'Red Bird Rivalry'])
    expect(syncTeamRivalries(d, MIAMI_OH, newId)).toBeNull()
  })
  it('uses the name of the pairing over a trophy three teams share', () => {
    expect(getBuiltInRivalsForTeam(dynasty(), ARMY).find((r) => r.rivalTid === NAVY)?.name).toBe('Army–Navy Game')
  })
  it('keeps a removed rival gone, and brings it back when added again', () => {
    const d = dynasty({ rivalries: [] })
    d.rivalries = syncTeamRivalries(d, MIAMI_OH, newId)
    d.rivalries = removeRivalry(d, d.rivalries.find((r) => r.rivalTid === OHIO).id)
    expect(listed(d, MIAMI_OH)).not.toContain('Battle of the Bricks')
    expect(syncTeamRivalries(d, MIAMI_OH, newId)).toBeNull()
    const size = d.rivalries.length
    d.rivalries = addRivalry(d, MIAMI_OH, OHIO, { id: 'again', year: 2027 })
    expect(listed(d, MIAMI_OH)).toContain('Battle of the Bricks')
    expect(d.rivalries).toHaveLength(size)
  })
  it('really deletes a rival that would not come back', () => {
    const d = dynasty({ rivalries: [] })
    d.rivalries = addRivalry(d, RICE, UTEP, { id: 'mine', year: 2027 })
    expect(removeRivalry(d, 'mine')).toEqual([])
  })
  it('takes in a rivalry made on Manage Rivalries once, keeping its name', () => {
    const d = dynasty({ rivalries: [{ id: 'cr', name: 'My Brick Game', teamTids: [MIAMI_OH, OHIO], imageUrl: '' }] })
    d.rivalries = syncTeamRivalries(d, MIAMI_OH, newId)
    expect(d.rivalries.filter((r) => r.rivalTid === OHIO).map((r) => r.name)).toEqual(['My Brick Game'])
    expect(getRivalryTrophyForTeams(d, MIAMI_OH, OHIO)?.name).toBe('My Brick Game')
  })
  it("leaves other teams' entries alone", () => {
    const other = { id: 'o', tid: BAMA, rivalTid: AUB, name: 'Iron Bowl', manuallyAdded: false }
    expect(syncTeamRivalries(dynasty({ rivalries: [other] }), MIAMI_OH, newId)).toContain(other)
  })
})

describe('Manage Rivalries', () => {
  const auto = { id: 'a', tid: MIAMI_OH, rivalTid: OHIO, name: 'Battle of the Bricks', manuallyAdded: false }
  const byHand = { id: 'b', tid: RICE, rivalTid: UTEP, name: 'Texas Two-Step', trophyImageUrl: 'x.png', formedYear: 2026, manuallyAdded: true }
  const group = { id: 'c', name: 'Triangle', teamTids: [RICE, UTEP, APP], imageUrl: '' }
  const d = dynasty({ rivalries: [auto, byHand, group] })

  it("lists the user's own with their teams, and not the ones added automatically", () => {
    expect(listManagedRivalries(d)).toEqual([
      { id: 'b', name: 'Texas Two-Step', teamTids: [RICE, UTEP], imageUrl: 'x.png' },
      { id: 'c', name: 'Triangle', teamTids: [RICE, UTEP, APP], imageUrl: '' },
    ])
  })
  it('saves an edit without losing how the entry is stored', () => {
    const edit = (id, data) => updateManagedRivalry(d, id, { name: 'New', imageUrl: '', ...data }).find((r) => r.id === id)
    expect(edit('b', { teamTids: [RICE, UTEP] })).toEqual({ ...byHand, name: 'New', trophyImageUrl: null })
    expect(edit('b', { teamTids: [RICE, UTEP, APP] })).toEqual({ id: 'b', name: 'New', teamTids: [RICE, UTEP, APP], imageUrl: '' })
    expect(edit('c', { teamTids: [RICE, APP] })).toEqual({ ...group, name: 'New', teamTids: [RICE, APP] })
  })
})

it('works with no teams loaded', () => {
  expect(getRivalryTrophyForTeams({}, MIAMI_OH, OHIO)?.name).toBe('Battle of the Bricks')
  expect(TEAMS[OHIO]).toBeTruthy()
})
