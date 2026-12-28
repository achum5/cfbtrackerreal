import { describe, it, expect } from 'vitest'
import { buildNationalBoardSave } from '../nationalBoard'
import { boardRecruitsElsewhere, boardRowCells, nationalBoardRows, parseBoardRows, recruitCareer } from '../../utils/nationalBoard'
import { partitionRecruitingRows, reconcileRecruitingRows } from '../../utils/recruitingTargets'
import { TEAMS } from '../../data/teamRegistry'

const ME = 128, MIAMI = 56, TEXAS = 96
const YEAR = 2033
const base = (over = {}) => ({ currentTid: ME, currentYear: YEAR, currentPhase: 'regular_season', currentWeek: 5, teams: TEAMS, players: [], ...over })
const row = (cells, d) => parseBoardRows([cells], d?.nationalCommitsByYear?.[YEAR])
const save = (d, rows, opts = {}) => {
  const out = buildNationalBoardSave(d, rows, { year: YEAR, myTid: ME, ...opts })
  return { ...out, next: { ...d, ...out.updates } }
}
const target = (over = {}) => ({ pid: 7, name: 'Marcus Vaughn', position: 'QB', stars: 5, isTarget: true, targetYear: YEAR, targetTid: ME, commitmentTid: null, team: -1, teamsByYear: {}, isRecruit: false, ...over })

describe('parseBoardRows', () => {
  it('reads a full row', () => {
    expect(row(['Dane Rios', 'wr', '4★', '#12', 'Miami, Texas', 'Ohio State'])).toEqual([
      { pid: null, name: 'Dane Rios', position: 'WR', stars: 4, nationalRank: 12, offers: ['Miami', 'Texas'], committedTo: 'Ohio State' },
    ])
  })
  it('lists a recruit shown in two screenshots once, and skips nameless rows', () => {
    expect(parseBoardRows([['Dane Rios', 'WR'], ['dane  rios', 'WR', '4'], ['', 'QB']], [])).toHaveLength(1)
  })
  it('rejects a star count that is not 1-5', () => {
    expect(row(['A B', 'S', '9'])[0].stars).toBeNull()
  })
})

describe('buildNationalBoardSave', () => {
  it('keeps an uncommitted recruit as a row, with no player', () => {
    const { next } = save(base(), row(['Dane Rios', 'WR', '4', '12', 'Miami, Nowhere Tech', '']))
    expect(next.players).toEqual([])
    expect(next.nationalCommitsByYear[YEAR][0]).toMatchObject({ pid: null, offers: [MIAMI, 'Nowhere Tech'], nationalRank: 12 })
  })

  it('makes one player when he signs, and edits him after that', () => {
    let d = save(base(), row(['Dane Rios', 'WR', '4', '12', 'Miami', ''])).next
    d = save(d, row(['Dane Rios', 'WR', '', '', '', 'Miami'], d)).next
    expect(d.players).toHaveLength(1)
    expect(d.players[0]).toMatchObject({ team: MIAMI, stars: 4, nationalRank: 12, teamsByYear: { 2034: MIAMI }, recruitYear: YEAR })
    expect(d.nationalCommitsByYear[YEAR][0].offers).toEqual([MIAMI])
    d = save(d, row(['Dane Rios', 'WR', '5', '', '', 'Texas'], d)).next
    expect(d.players).toHaveLength(1)
    expect(d.players[0]).toMatchObject({ team: TEXAS, stars: 5, teamsByYear: { 2034: TEXAS } })
  })

  it("links a recruit on the user's own board instead of adding him twice", () => {
    const d = base({ players: [target()] })
    const { next, committedToUs } = save(d, row(['Marcus Vaughn', 'QB', '5', '3', 'Miami', 'Miami']))
    expect(next.players).toHaveLength(1)
    expect(next.players[0]).toMatchObject({ pid: 7, isTarget: true, commitmentTid: MIAMI, teamsByYear: { 2034: MIAMI }, nationalRank: 3 })
    expect(next.nationalCommitsByYear[YEAR][0]).toMatchObject({ pid: 7, linked: true })
    expect(committedToUs).toEqual([])
    expect(nationalBoardRows(next, YEAR, ME)[0]).toMatchObject({ onMyBoard: true, landedTid: MIAMI })
  })

  it("hands back the user's own target that signed with them", () => {
    const { committedToUs } = save(base({ players: [target()] }), row(['Marcus Vaughn', 'QB', '5', '', '', 'Virginia Tech']))
    expect(committedToUs.map((c) => c.pid)).toEqual([7])
  })

  it('links a signee already in the class, and never deletes him', () => {
    const signee = { pid: 9, name: 'Dane Rios', position: 'WR', recruitYear: YEAR, isRecruit: true, team: ME, teamsByYear: { 2034: ME } }
    let d = save(base({ players: [signee] }), row(['Dane Rios', 'WR', '4', '12', '', 'Virginia Tech'])).next
    expect(d.players).toHaveLength(1)
    d = save(d, [], { removedNames: ['Dane Rios'] }).next
    expect(d.players).toHaveLength(1)
    expect(d.nationalCommitsByYear[YEAR]).toEqual([])
  })

  it('leaves a veteran who shares the name alone', () => {
    const veteran = { pid: 2, name: 'Dane Rios', position: 'WR', recruitYear: 2030, team: TEXAS, teamsByYear: { 2031: TEXAS, 2032: TEXAS, 2033: TEXAS } }
    const { next } = save(base({ players: [veteran] }), row(['Dane Rios', 'WR', '4', '', '', 'Miami']))
    expect(next.players).toHaveLength(2)
    expect(next.players[0]).toBe(veteran)
  })

  it("leaves another team's target in a shared league alone", () => {
    const theirs = target({ targetTid: TEXAS })
    const { next } = save(base({ players: [theirs] }), row(['Marcus Vaughn', 'QB', '5', '', '', 'Miami']))
    expect(next.players[0]).toBe(theirs)
    expect(nationalBoardRows(next, YEAR, ME)[0]).toMatchObject({ onMyBoard: false, landedTid: MIAMI })
  })

  it('keeps recruits a paste does not name, and removes the ones the user deleted', () => {
    let d = save(base(), parseBoardRows([['A One', 'QB', '', '', '', 'Miami'], ['B Two', 'WR', '', '', '', 'Texas']], [])).next
    d = save(d, row(['C Three', 'S'], d), { removedNames: [] }).next
    expect(d.nationalCommitsByYear[YEAR].map((r) => r.name)).toEqual(['A One', 'B Two', 'C Three'])
    const out = save(d, [], { removedNames: ['A One'] })
    expect(out.next.players.map((p) => p.name)).toEqual(['B Two'])
    expect(out.removedPids).toHaveLength(1)
  })

  it('takes a commitment back when he backs out', () => {
    let d = save(base(), row(['A One', 'QB', '5', '', '', 'Miami'])).next
    d = save(d, row(['A One', 'QB', '', '', '', 'Uncommitted'], d)).next
    expect(d.players).toEqual([])
    expect(nationalBoardRows(d, YEAR, ME)[0]).toMatchObject({ landedTid: null, landedText: '' })
  })

  it('still takes one back on Signing Day, after the year has flipped', () => {
    let d = save(base({ currentYear: 2034, currentPhase: 'offseason', currentWeek: 6 }), row(['A One', 'QB', '', '', '', 'Miami'])).next
    d = save(d, [], { removedNames: ['A One'] }).next
    expect(d.players).toEqual([])
  })

  it('does not undo a transfer when an old class is saved again', () => {
    let d = save(base(), row(['A One', 'QB', '5', '', '', 'Miami'])).next
    d = { ...d, currentYear: 2036, players: [{ ...d.players[0], team: TEXAS, teamsByYear: { 2034: MIAMI, 2035: TEXAS, 2036: TEXAS } }] }
    const again = save(d, parseBoardRows(nationalBoardRows(d, YEAR, ME).map((r) => boardRowCells(r, d)), d.nationalCommitsByYear[YEAR]))
    expect(again.changedPids).toEqual([])
    expect(again.next.players[0]).toMatchObject({ team: TEXAS, teamsByYear: { 2034: MIAMI, 2035: TEXAS } })
    expect(save(d, [], { removedNames: ['A One'] }).next.players).toHaveLength(1)
  })

  it('counts schools it does not know', () => {
    expect(save(base(), row(['A One', 'QB', '', '', '', 'Nowhere Tech'])).unresolved).toBe(1)
  })
})

describe("adding a board recruit to the user's own board later", () => {
  const signed = () => save(base(), row(['A One', 'QB', '5', '1', '', 'Miami'])).next
  const add = (commitment) => {
    const d = signed()
    const args = { players: d.players, userTid: ME, classYear: YEAR, dynastyTeams: TEAMS, boardPids: boardRecruitsElsewhere(d, YEAR, ME) }
    const { targetRows, commitRows } = partitionRecruitingRows([{ name: 'A One', position: 'QB', commitment }], args)
    expect(commitRows).toEqual([])
    return { d, rec: reconcileRecruitingRows({ ...args, rows: targetRows }) }
  }

  it('uses the record he already has', () => {
    const { d, rec } = add('Uncommitted')
    expect(rec.players).toHaveLength(1)
    expect(rec.players[0]).toMatchObject({ pid: d.players[0].pid, isTarget: true, commitmentTid: null, nationalRank: 1 })
  })

  it("signs him to the user without calling it a transfer from the other school", () => {
    const { rec } = add('')
    expect(rec.players).toHaveLength(1)
    expect(rec.players[0]).toMatchObject({ commitmentTid: ME, team: ME, teamsByYear: { 2034: ME } })
    expect(rec.players[0].previousTeam).toBeFalsy()
    expect(rec.committedToUs).toHaveLength(1)
  })
})

describe('every school name the grid shows reads back as the same school', () => {
  it('round-trips', () => {
    const d = base()
    const wrong = Object.keys(TEAMS).map(Number).filter((tid) => {
      const cells = boardRowCells({ name: 'X', offers: [tid], landedTid: tid }, d)
      const { next } = save(d, parseBoardRows([cells], []))
      return next.nationalCommitsByYear[YEAR][0].offers[0] !== tid
    })
    expect(wrong).toEqual([])
  })
})

describe('recruitCareer', () => {
  const player = (over) => ({ pid: 1, teamsByYear: { 2034: MIAMI, 2035: TEXAS }, classByYear: { 2034: 'Fr', 2035: 'So' }, ...over })
  const at = (currentYear) => ({ currentYear, currentPhase: 'regular_season' })
  it('says when he enrolls, how he is doing, and how it ended', () => {
    expect(recruitCareer(player(), YEAR, at(2033))).toMatchObject({ stage: 'signed', text: 'Enrolls in 2034' })
    expect(recruitCareer(player({ overallByYear: { 2035: 88 } }), YEAR, at(2035))).toMatchObject({ stage: 'playing', text: 'So, 88 OVR', path: [MIAMI, TEXAS] })
    expect(recruitCareer(player({ draftRound: '1st Round', movementByYear: { 2035: { type: 'departure', departure: 'pro_draft', draftRound: '1st Round' } } }), YEAR, at(2036)).text).toBe('Drafted 2035, 1st round')
    expect(recruitCareer(player({ movementByYear: { 2035: { type: 'departure', departure: 'graduated' } } }), YEAR, at(2036)).text).toBe('Graduated 2035')
    expect(recruitCareer(player(), YEAR, at(2038)).text).toBe('Last season 2035')
  })
  it('counts his honors', () => {
    expect(recruitCareer(player({ allAmericans: [{}, {}], accolades: [{}] }), YEAR, at(2035)).honors).toEqual(['1 award', '2× All-American'])
  })
})
