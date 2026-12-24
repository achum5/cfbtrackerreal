import { describe, it, expect } from 'vitest'
import {
  rollOverRosterAtYearFlip,
  revertRosterYearFlip,
  appendAutoGraduatedToLeavingStores,
  removeAutoGraduatedFromLeavingStores,
} from '../seasonRollover'

// Round trip: the offseason wk5→6 year flip followed by revertWeek's wk6→5
// inverse must land every player back where they started. This runs the
// REAL pair over a fixture.

const USER = 42
const CPU = 77
const PREV = 2030
const NEXT = 2031

const mk = (pid, name, cls, extra = {}) => ({
  pid, name, position: 'WR', year: cls, team: USER,
  teamsByYear: { [PREV]: USER }, classByYear: { [PREV]: cls }, ...extra,
})
const games = (n) => ({ statsByYear: { [PREV]: { gamesPlayed: n } } })

const fixture = () => ({
  id: 'd1', currentYear: PREV, currentPhase: 'offseason', currentWeek: 5,
  currentTid: USER, teamName: 'Indiana Hoosiers',
  teams: {
    [USER]: { tid: USER, abbr: 'IU', name: 'Indiana Hoosiers', byYear: {} },
    [CPU]: { tid: CPU, abbr: 'CPU', name: 'Cpu Team', byYear: {} },
  },
  playersLeavingByYear: { [PREV]: [{ pid: 5, playerName: 'Listed Leaver', reason: 'Pro Draft' }] },
  players: [
    mk(1, 'Fr Starter', 'Fr', { overall: 70, devTrait: 'Normal', overallByYear: { [PREV]: 70 }, devTraitByYear: { [PREV]: 'Normal' }, ...games(12) }),
    mk(2, 'Fr Redshirt', 'Fr', games(2)),
    mk(3, 'Senior Played', 'Sr', games(11)),
    mk(4, 'Rs Senior', 'RS Sr', games(12)),
    mk(5, 'Listed Leaver', 'Jr', games(12)),
    { pid: 6, name: 'Cpu Junior', position: 'QB', year: 'Jr', team: CPU, teamsByYear: { [PREV]: CPU }, classByYear: { [PREV]: 'Jr' } },
    { pid: 7, name: 'Cpu Senior', position: 'QB', year: 'Sr', team: CPU, teamsByYear: { [PREV]: CPU }, classByYear: { [PREV]: 'Sr' } },
    { pid: 8, name: 'New Recruit', position: 'RB', year: 'Fr', isRecruit: true, recruitYear: PREV, team: USER },
    { pid: 9, name: 'Honor Only', isHonorOnly: true, year: 'Sr' },
    { pid: 10, name: 'Stale Flag', position: 'OL', year: 'So', isRecruit: true, team: USER,
      teamsByYear: { 2029: USER, [PREV]: USER }, classByYear: { 2029: 'Fr', [PREV]: 'So' }, ...games(9) },
    { pid: 11, name: 'Transfer Out', position: 'CB', year: 'Jr', team: CPU,
      teamsByYear: { [PREV]: USER, [NEXT]: CPU }, classByYear: { [PREV]: 'Jr', [NEXT]: 'Sr' },
      movementByYear: { [PREV]: { type: 'departure', departure: 'transfer_out', toTid: CPU } } },
  ],
})

// Compare only what the pair is responsible for, and treat an empty map the
// same as an absent one (the revert deletes keys; it does not delete maps).
const view = (p) => {
  const map = (m) => (m && Object.keys(m).length ? m : undefined)
  return {
    year: p.year,
    teamsByYear: map(p.teamsByYear),
    classByYear: map(p.classByYear),
    overallByYear: map(p.overallByYear),
    devTraitByYear: map(p.devTraitByYear),
    movementByYear: map(p.movementByYear),
    isRecruit: p.isRecruit,
  }
}
const byPid = (ps, pid) => ps.find(p => p.pid === pid)

describe('year flip round trip (wk5→6 then wk6→5)', () => {
  const original = fixture()
  const flip = rollOverRosterAtYearFlip(original, { nextYear: NEXT, previousSeasonYear: PREV, teamTid: USER, classConfirmations: {} })
  const flipped = flip.players
  const stores = appendAutoGraduatedToLeavingStores(original, flip.autoGraduated, PREV)
  const reverted = revertRosterYearFlip(
    { ...original, ...stores, currentYear: NEXT, players: flipped },
    { newSeasonYear: NEXT, previousSeasonYear: PREV },
  ).players

  it('keeps array order and length through both passes', () => {
    expect(reverted.map(p => p.pid)).toEqual(original.players.map(p => p.pid))
  })

  it('restores carried-over players (progressed and redshirted) exactly', () => {
    for (const pid of [1, 2]) {
      expect(view(byPid(reverted, pid))).toEqual(view(byPid(original.players, pid)))
    }
  })

  it('restores rule-graduated seniors: departure removed, class restored', () => {
    for (const pid of [3, 4]) {
      expect(view(byPid(reverted, pid))).toEqual(view(byPid(original.players, pid)))
    }
  })

  it('leaves a listed leaver, a CPU senior, a recruit and an honor-only record untouched (same reference)', () => {
    for (const pid of [5, 7, 8, 9]) {
      expect(byPid(reverted, pid)).toBe(byPid(original.players, pid))
    }
  })

  it('restores a CPU-team player the flip aged', () => {
    expect(view(byPid(reverted, 6))).toEqual(view(byPid(original.players, 6)))
  })

  it('restores a roster player who still carries an old recruit flag', () => {
    expect(byPid(flipped, 10).teamsByYear[NEXT]).toBe(USER)
    expect(view(byPid(reverted, 10))).toEqual(view(byPid(original.players, 10)))
  })

  it('keeps a transfer destination the user entered for next season (same reference)', () => {
    expect(byPid(reverted, 11)).toBe(byPid(original.players, 11))
  })

  it('removes the leaving rows the advance added and keeps the user\'s', () => {
    expect(stores.playersLeavingByYear[PREV].map(row => row.pid)).toEqual([5, 3, 4])
    const cloudTeams = { ...original.teams, [USER]: { ...original.teams[USER], byYear: { [PREV]: { playersLeaving: stores.playersLeavingByTeamYear[USER][PREV], schedule: [] } } } }
    const back = removeAutoGraduatedFromLeavingStores({ ...original, ...stores, teams: cloudTeams }, PREV)
    expect(back.playersLeavingByYear).toEqual(original.playersLeavingByYear)
    expect(back.playersLeavingByTeamYear).toEqual({ IU: {}, [USER]: {} })
    expect(back.teams[USER].byYear[PREV]).toEqual({ schedule: [] })
    expect(removeAutoGraduatedFromLeavingStores(original, PREV)).toEqual({})
  })

  it('revert is idempotent and never deletes a user-recorded transfer_out', () => {
    const again = revertRosterYearFlip(
      { ...original, ...stores, currentYear: NEXT, players: reverted },
      { newSeasonYear: NEXT, previousSeasonYear: PREV },
    ).players
    expect(again).toEqual(reverted)
    again.forEach((p, i) => expect(p).toBe(reverted[i]))
    expect(byPid(again, 11).movementByYear[PREV]).toEqual({ type: 'departure', departure: 'transfer_out', toTid: CPU })
  })

  it('a first revert keeps a pre-flip portal entry that had no destination (same reference)', () => {
    // Players Leaving "Transfer" written before the flip (transfer_out,
    // toTid null): the player is not carried and has no next-season stamps.
    // The record is the user's, not the advance's, so the revert leaves it.
    const portal = { pid: 20, name: 'Portal Guy', year: 'Jr', team: USER,
      teamsByYear: { [PREV]: USER }, classByYear: { [PREV]: 'Jr' },
      movementByYear: { [PREV]: { type: 'departure', departure: 'transfer_out', toTid: null } } }
    const d = { ...fixture(), players: [portal] }
    const f = rollOverRosterAtYearFlip(d, { nextYear: NEXT, previousSeasonYear: PREV, teamTid: USER, classConfirmations: {} }).players
    expect(f[0]).toBe(portal)
    const r = revertRosterYearFlip({ ...d, currentYear: NEXT, players: f }, { newSeasonYear: NEXT, previousSeasonYear: PREV }).players
    expect(r[0]).toBe(portal)
  })

  it('keeps departures the user recorded, and clears the encouraged ones the advance will read again', () => {
    const left = (pid, mv) => ({ pid, name: 'P' + pid, year: 'Jr', team: USER, teamsByYear: { [PREV]: USER }, classByYear: { [PREV]: 'Jr' }, movementByYear: { [PREV]: mv } })
    const players = [
      left(21, { type: 'departure', departure: 'graduated' }),
      left(22, { type: 'departure', departure: 'pro_draft', draftRound: '1st Round' }),
      left(23, { type: 'departure', departure: 'transfer_out', toTid: null, reason: 'Encouraged Transfer' }),
      left(24, { type: 'departure', departure: 'transfer_out', toTid: null, reason: 'Encouraged Transfer' }),
    ]
    const base = fixture()
    const d = {
      ...base, players,
      playersLeavingByYear: { [PREV]: [{ pid: 21, playerName: 'P21', reason: 'Graduating' }] },
      teams: { ...base.teams, [USER]: { ...base.teams[USER], byYear: { [NEXT]: { encourageTransfers: [{ name: 'P23', pid: 23 }] } } } },
    }
    const r = revertRosterYearFlip({ ...d, currentYear: NEXT }, { newSeasonYear: NEXT, previousSeasonYear: PREV }).players
    expect(r[0]).toBe(players[0])
    expect(r[1]).toBe(players[1])
    expect(r[2].movementByYear).toEqual({})
    expect(r[3]).toBe(players[3]) // from an earlier year, not on this list
  })
})
