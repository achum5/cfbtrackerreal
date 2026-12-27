import { describe, it, expect, vi, afterEach } from 'vitest'
import { mountDynasty } from './helpers/providerHarness'
import { buildPlayersLeavingSave } from '../../api/playersLeaving'
import { buildTrainingResultsSave } from '../../api/trainingResults'
import { buildPositionChangesSave } from '../../api/positionChanges'

const UK = 109, OSU = 79, ECU = 28
const Y = 2028
const controlled = (cid, controlledBy, teamTid) => ({
  cid, name: cid, controlledBy, status: 'active', departedYear: null, byYear: { [Y]: { teamTid, role: 'HC' } },
})
const dynasty = (over = {}) => ({
  currentPhase: 'offseason', currentWeek: 5, currentYear: Y, startYear: 2026,
  currentTid: UK, teamName: 'Kentucky Wildcats', coachPosition: 'HC',
  teams: {
    [UK]: { tid: UK, abbr: 'UK', name: 'Kentucky Wildcats', userId: 'currentUser', coachPosition: 'HC', byYear: {} },
    [OSU]: { tid: OSU, abbr: 'OSU', name: 'Ohio State Buckeyes', byYear: {} },
    [ECU]: { tid: ECU, abbr: 'ECU', name: 'East Carolina Pirates', byYear: {} },
  },
  coachTeamByYear: { [Y]: { tid: UK, team: 'UK', position: 'HC' } },
  ...over,
})
const twoTeams = (over = {}) => dynasty({
  coaches: { c_uk: controlled('c_uk', 'owner', UK), c_ecu: controlled('c_ecu', 'owner', ECU) },
  memberTeams: { owner: [UK, ECU] },
  ...over,
})
const player = (pid, tid, over = {}) => ({
  pid, id: `player-${pid}`, name: `Player ${pid}`, position: 'QB', team: tid, year: 'So', overall: 70,
  teamsByYear: { [Y]: tid }, classByYear: { [Y]: 'So' }, movementByYear: {}, statsByYear: { [Y]: { gamesPlayed: 12 } },
  ...over,
})
const byPid = (d, pid) => d.players.find(p => p.pid === pid)
const flaggedTeams = (d) => Object.keys(d.teams).filter(t => d.teams[t].userId === 'currentUser').map(Number)
const STORAGE = [['device', { cloud: false }], ['cloud', { cloud: true }]]

afterEach(() => vi.restoreAllMocks())

describe.each(STORAGE)('the end of the regular season (%s)', (_name, opts) => {
  // 2030 has a Week 15 for Army–Navy; 2028 ends at Week 14.
  it.each([[2028, [14]], [2030, [14, 15]]])('%i goes through its last week to championship week and back', async (year, weeks) => {
    const m = await mountDynasty(dynasty({ currentPhase: 'regular_season', currentWeek: 14, currentYear: year, startYear: year, coachTeamByYear: { [year]: { tid: UK, team: 'UK', position: 'HC' } } }), opts)
    const at = () => { const d = m.stored(); return d.currentPhase === 'regular_season' ? d.currentWeek : d.currentPhase }
    const seen = [at()]
    while (seen.at(-1) !== 'conference_championship') { await m.value().advanceWeek(m.id); seen.push(at()) }
    expect(seen).toEqual([...weeks, 'conference_championship'])
    await m.value().revertWeek(m.id)
    expect(at()).toBe(weeks.at(-1))
  })
})

describe.each(STORAGE)('running two teams (%s)', (_name, opts) => {
  it('Players Leaving entered for each team: both players are gone next season', async () => {
    const m = await mountDynasty(twoTeams({ currentWeek: 1, players: [player(1, UK), player(2, ECU), player(3, ECU)] }), opts)
    for (const [tid, name] of [[ECU, 'Player 2'], [UK, 'Player 1']]) {
      m.value().setActiveTeam(tid)
      const { currentDynasty, updateDynasty } = m.value()
      await updateDynasty(m.id, buildPlayersLeavingSave(currentDynasty, [{ playerName: name, reason: 'Playing Time' }]).updates)
    }
    for (let week = 1; week <= 5; week++) await m.value().advanceWeek(m.id)
    const d = m.stored()
    expect(d.currentYear).toBe(Y + 1)
    for (const pid of [1, 2]) {
      expect(byPid(d, pid).movementByYear[Y].departure).toBe('transfer_out')
      expect(byPid(d, pid).teamsByYear[Y + 1]).toBeUndefined()
    }
    expect(byPid(d, 3).teamsByYear[Y + 1]).toBe(ECU)
  })

  it('a save on the second team does not move the dynasty there', async () => {
    const m = await mountDynasty(twoTeams({ currentPhase: 'preseason', currentWeek: 0, coachTeamByYear: {}, players: [player(2, ECU)] }), opts)
    m.value().setActiveTeam(ECU)
    const { currentDynasty, updateDynasty } = m.value()
    expect(flaggedTeams(currentDynasty)).toEqual([ECU])
    await updateDynasty(m.id, buildTrainingResultsSave(currentDynasty, [{ playerName: 'Player 2', newOverall: 80 }]).updates)
    expect(flaggedTeams(m.stored())).toEqual([UK])
    await m.value().advanceWeek(m.id)
    expect(m.stored().coachTeamByYear[Y].tid).toBe(UK)
  })

  it('each team keeps its own coordinators, this season and the next', async () => {
    const m = await mountDynasty(twoTeams(), opts)
    m.value().setActiveTeam(UK)
    await m.value().saveCoachingStaff(m.id, { hcName: 'A', ocName: 'UK OC', dcName: 'UK DC' })
    m.value().setActiveTeam(ECU)
    await m.value().saveCoachingStaff(m.id, { hcName: 'B', ocName: 'ECU OC', dcName: 'ECU DC' })
    expect(m.stored().coachingStaff.ocName).toBe('UK OC')
    expect(m.stored().teams[ECU].byYear[Y].coachingStaff.ocName).toBe('ECU OC')

    for (let week = 5; week <= 7; week++) await m.value().advanceWeek(m.id)
    await m.value().advanceToNewSeason(m.id)
    expect(m.stored().teams[UK].byYear[Y + 1].coachingStaff).toMatchObject({ ocName: 'UK OC', dcName: 'UK DC' })
  })

  it('a job accepted for the second team moves that coach, and going back undoes it', async () => {
    const answer = { takingNewJob: true, team: 'Ohio State Buckeyes', teamTid: OSU, position: 'OC', uid: 'owner', fromTid: ECU }
    const m = await mountDynasty(twoTeams({ currentPhase: 'postseason', currentWeek: 5, newJobDataByUser: { owner: answer } }), opts)
    await m.value().advanceWeek(m.id)
    let d = m.stored()
    expect(d.currentTid).toBe(UK)
    expect(d.coaches.c_uk.byYear[Y + 1]).toBeUndefined()
    expect(d.coaches.c_ecu.byYear[Y + 1]).toMatchObject({ teamTid: OSU, role: 'OC' })
    expect(d.coaches.c_ecu.byYear[Y].teamTid).toBe(ECU)
    expect(d.memberTeams.owner).toEqual([UK, OSU])
    expect(d.newJobDataByUser.owner).toBeNull()

    await m.value().revertWeek(m.id)
    d = m.stored()
    expect(d.coaches.c_ecu.byYear[Y + 1]).toBeUndefined()
    expect(d.memberTeams.owner).toEqual([UK, ECU])
    expect(d.newJobDataByUser.owner).toEqual(answer)
  })

  it('a job accepted for the main team still moves the dynasty', async () => {
    const m = await mountDynasty(twoTeams({
      currentPhase: 'postseason', currentWeek: 5,
      newJobData: { takingNewJob: true, team: 'Ohio State Buckeyes', teamTid: OSU, position: 'HC', uid: 'owner' },
    }), opts)
    await m.value().advanceWeek(m.id)
    let d = m.stored()
    expect([d.currentTid, d.teamName, flaggedTeams(d)]).toEqual([OSU, 'Ohio State Buckeyes', [OSU]])
    expect(d.coaches.c_uk.byYear[Y + 1].teamTid).toBe(OSU)
    expect(d.coaches.c_ecu.byYear[Y + 1]).toBeUndefined()

    await m.value().revertWeek(m.id)
    d = m.stored()
    expect([d.currentTid, d.teamName, flaggedTeams(d)]).toEqual([UK, 'Kentucky Wildcats', [UK]])
    expect(d.memberTeams.owner).toEqual([UK, ECU])
  })
})

describe('shared leagues', () => {
  const league = (over) => dynasty({
    editors: ['owner', 'buddy'], coCommishes: ['buddy'],
    coaches: { c_uk: controlled('c_uk', 'owner', UK), c_buddy: controlled('c_buddy', 'buddy', ECU) },
    memberTeams: { owner: [UK], buddy: [ECU] },
    ...over,
  })

  it('a member who takes a job is still at the new team once the season starts', async () => {
    const m = await mountDynasty(league({
      currentPhase: 'postseason', currentWeek: 5,
      newJobDataByUser: { buddy: { takingNewJob: true, team: 'Ohio State Buckeyes', teamTid: OSU, position: 'HC', uid: 'buddy', fromTid: ECU } },
    }), { cloud: true })
    for (let i = 0; i < 8; i++) await m.value().advanceWeek(m.id)
    await m.value().advanceToNewSeason(m.id)
    expect(m.stored().memberTeams).toEqual({ owner: [UK], buddy: [OSU] })
  })

  it('a co-commissioner can go back a week', async () => {
    const m = await mountDynasty(league({ currentPhase: 'regular_season', currentWeek: 3 }), { cloud: true, uid: 'buddy', shared: true })
    await m.value().revertWeek(m.id)
    expect(m.stored().currentWeek).toBe(2)
  })
})

describe.each(STORAGE)('offseason steps (%s)', (_name, opts) => {
  it('starting the season keeps both saves: signees enroll, encouraged players stay off', async () => {
    const marker = { type: 'departure', departure: 'transfer_out', toTid: null, reason: 'Encouraged Transfer' }
    const signee = (pid, over) => player(pid, UK, {
      isRecruit: true, recruitYear: Y, year: 'Fr', teamsByYear: { [Y + 1]: UK }, classByYear: { [Y + 1]: 'Fr' },
      movementByYear: { [Y]: { type: 'arrival', arrival: 'recruit' } }, ...over,
    })
    const base = dynasty()
    const m = await mountDynasty(dynasty({
      currentWeek: 8, currentYear: Y + 1,
      teams: { ...base.teams, [UK]: { ...base.teams[UK], byYear: { [Y + 1]: { encourageTransfers: [{ name: 'Player 2', pid: 2 }] } } } },
      players: [
        signee(1),
        signee(2, { teamsByYear: {}, movementByYear: { [Y]: marker } }), // encouraged newcomer
        signee(3, { team: ECU, teamsByYear: { [Y + 1]: ECU } }),
        player(4, UK, { isRecruit: true, recruitYear: Y - 1, teamsByYear: { [Y]: UK, [Y + 1]: UK } }), // old flag
      ],
    }), opts)
    const { advanceToNewSeason, advanceWeek } = m.value() // one render, as in Layout
    await advanceToNewSeason(m.id)
    await advanceWeek(m.id)
    const d = m.stored()
    expect(d.currentPhase).toBe('preseason')
    expect(d.players.map(p => [p.isRecruit, p.teamsByYear[Y + 1]])).toEqual([[false, UK], [false, undefined], [false, ECU], [false, UK]])
    if (opts.cloud) expect(m.serverPlayer(4).isRecruit).toBe(false)
  })

  it('going back from Training Results clears the list along with the ratings', async () => {
    const m = await mountDynasty(dynasty({
      currentWeek: 7, currentYear: Y + 1,
      players: [player(1, UK, { teamsByYear: { [Y]: UK, [Y + 1]: UK }, overallByYear: { [Y]: 70, [Y + 1]: 70 } })],
    }), opts)
    const { currentDynasty, updateDynasty } = m.value()
    await updateDynasty(m.id, buildTrainingResultsSave(currentDynasty, [{ playerName: 'Player 1', pastOverall: 70, newOverall: 78 }]).updates)
    expect(byPid(m.stored(), 1).overall).toBe(78)
    await m.value().revertWeek(m.id)
    expect(byPid(m.stored(), 1).overall).toBe(70)
    expect(m.stored().trainingResultsByYear).toEqual({})
    if (opts.cloud) expect(m.seasonWrites().at(-1)[Y + 1]).toHaveProperty('trainingResults')
  })

  it('several position changes all stick', async () => {
    const m = await mountDynasty(dynasty({ currentWeek: 6, currentYear: Y + 1, players: [player(1, UK), player(2, UK), player(3, UK)] }), opts)
    const { currentDynasty, updateDynasty } = m.value()
    const { positionChangesByYear, changedPlayers, updatedPlayers } = buildPositionChangesSave(currentDynasty,
      [1, 2].map(pid => ({ playerId: pid, playerName: `Player ${pid}`, oldPosition: 'QB', newPosition: 'WR' })))
    await updateDynasty(m.id, { players: updatedPlayers, positionChangesByYear }, { changedPlayerPids: changedPlayers.map(p => p.pid) })
    expect(m.stored().players.map(p => p.position)).toEqual(['WR', 'WR', 'QB'])
    if (opts.cloud) expect([1, 2, 3].map(pid => m.serverPlayer(pid).position)).toEqual(['WR', 'WR', 'QB'])
  })
})
