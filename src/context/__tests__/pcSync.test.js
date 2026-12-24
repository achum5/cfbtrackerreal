import { describe, it, expect, vi } from 'vitest'

vi.mock('../../services/storage', async () => (await import('./pcSyncHarness')).storageMock)
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: null, isPremium: false, subscription: null }) }))
vi.mock('../../components/ui/Toast', () => ({ useToast: () => ({ toast: { error() {}, success() {}, info() {}, warning() {} } }) }))

import { DynastyProvider, createOrUpdateCFPGameShells } from '../DynastyContext'
import { currentRecruitingYear } from '../../editions'
import { openDynasty, pcDynasty, saveAt, played, game, bowl, bracket, oneEach, player, passing, recruit, statsFor, TID, USER, ARMY, NAVY } from './pcSyncHarness'

const open = (over) => openDynasty(DynastyProvider, pcDynasty(over))
const mine = (d) => d.games.filter(g => [g.team1Tid, g.team2Tid].includes(USER))

describe('conference championships', () => {
  const season = [played(14, 0, 1, 20, 10), played(15, 0, 3, 31, 7), played(15, 4, 5, 21, 20)]

  it("saves the user's own title game as a conference championship", async () => {
    const { sync } = open({ currentPhase: 'regular_season', currentWeek: 14 })
    const d = await sync(saveAt([2026, 'bowl', 1], { games: season }))
    const title = mine(d).filter(g => g.gameType === 'conference_championship')
    expect(title).toHaveLength(1)
    expect(title[0]).toMatchObject({ isConferenceChampionship: true, isPlayed: true, team1Score: 31, team2Score: 7, userTid: USER, opponentTid: TID[3] })
    expect(mine(d).filter(g => g.gameType === 'regular').map(g => g.week)).toEqual([14])
    expect(d.teams[USER].byYear[2026].schedule.map(e => e.week)).toEqual([14])
  })

  it('retags one stored as an ordinary Week 16 game, and never doubles it', async () => {
    const old = { id: 'game-1', year: 2026, week: 16, gameType: 'regular', team1Tid: USER, team2Tid: TID[3], team1Score: 0, team2Score: 0, homeTeamTid: USER, isPlayed: false, userTid: USER }
    const { sync } = open({ currentPhase: 'conference_championship', currentWeek: 1, games: [old] })
    const d = await sync(saveAt([2026, 'bowl', 1], { games: season }))
    const title = mine(d).filter(g => g.week === 16)
    expect(title.map(g => [g.id, g.gameType, g.team1Score])).toEqual([['game-1', 'conference_championship', 31]])
  })

  it('finds a title game whose week was rewritten to CCG on load', async () => {
    const loaded = { id: 'game-1', year: 2026, week: 'CCG', gameType: 'conference_championship', isConferenceChampionship: true, team1Tid: USER, team2Tid: TID[3], team1Score: 0, team2Score: 0, isPlayed: false, userTid: USER }
    const { sync } = open({ currentPhase: 'conference_championship', currentWeek: 1, games: [loaded] })
    const d = await sync(saveAt([2026, 'bowl', 1], { games: season }))
    expect(mine(d).filter(g => g.gameType === 'conference_championship').map(g => [g.id, g.team1Score])).toEqual([['game-1', 31]])
  })

  it('keeps Army-Navy a regular game when the user coaches Army', async () => {
    const { sync } = open({ currentTid: TID[ARMY], currentPhase: 'regular_season', currentWeek: 14 })
    const d = await sync(saveAt([2026, 'bowl', 1], { games: [game(14, ARMY, 1), played(15, ARMY, NAVY, 17, 14)] }))
    const g = d.games.find(x => [x.team1Tid, x.team2Tid].includes(TID[NAVY]))
    expect(g).toMatchObject({ gameType: 'regular', week: 15, isPlayed: true, team1Score: 17 })
  })

  it('gives every title game its box score when the save numbers that week 15', async () => {
    const { sync } = open({ currentPhase: 'conference_championship', currentWeek: 1 })
    const d = await sync(saveAt([2026, 'bowl', 1], {
      games: season, gameStats: statsFor(15, [0, 3, 4, 5].map(t => passing(t, 'Q', `B${t}`, 200))),
    }))
    const titles = d.games.filter(g => g.gameType === 'conference_championship')
    expect(titles.map(g => g.boxScore?.byTid[g.team1Tid].passing[0].yards)).toEqual([200, 200])
  })
})

describe('weeks of a season', () => {
  // Weeks 1-8: the user against a new opponent, and one game between others.
  const slate = (playedThrough) => Array.from({ length: 8 }, (_, i) => i + 1).flatMap((w) => {
    const row = w <= playedThrough ? played : game
    return [row(w, 0, w, 20 + w, 10), row(w, 9, 9 + w, 30, 3)]
  })
  const weeksPlayed = (d) => ({
    mine: mine(d).filter(g => g.isPlayed).map(g => g.week).sort(),
    others: d.games.filter(g => g.isPlayed && ![g.team1Tid, g.team2Tid].includes(USER)).map(g => g.week).sort(),
  })
  const SYNCED = { cfb27SyncCompletedOnce: true }

  it.each([['bowls', 'postseason', 4, 2026], ['offseason', 'offseason', 8, 2027]])(
    'records every week when the last sync was in the %s', async (_, currentPhase, currentWeek, currentYear) => {
      const { sync } = open({ ...SYNCED, currentPhase, currentWeek, currentYear })
      const d = await sync(saveAt([2027, 'regular', 6], { games: slate(5) }))
      expect(weeksPlayed(d)).toEqual({ mine: [1, 2, 3, 4, 5], others: [1, 2, 3, 4, 5] })
      expect(d.teams[USER].byYear[2027].schedule.some(e => e.isBye)).toBe(false)
    })

  it('has the new schedule after a preseason sync', async () => {
    const { sync } = open({ ...SYNCED, currentPhase: 'offseason', currentWeek: 8, currentYear: 2027 })
    const d = await sync(saveAt([2027, 'preseason'], { games: slate(0) }))
    expect(d.teams[USER].byYear[2027].schedule.map(e => e.isBye)).toEqual(Array(8).fill(false))
  })

  it("brings in other teams' earlier games on the first sync of a dynasty started mid-season", async () => {
    const { sync } = open({ currentPhase: 'regular_season', currentWeek: 8 })
    const d = await sync(saveAt([2026, 'regular', 8], { games: slate(7) }))
    expect(weeksPlayed(d).others).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('fills in weeks an earlier sync never recorded, and leaves recorded ones alone', async () => {
    const onFile = (id, week, a, b, over) => ({ id, year: 2026, week, gameType: 'regular', team1Tid: a, team2Tid: b, team1Score: 1, team2Score: 0, isPlayed: true, ...over })
    const games = [onFile('mine-5', 5, USER, TID[5], { userTid: USER }), onFile('theirs-5', 5, TID[9], TID[14])]
    const { sync } = open({ ...SYNCED, currentPhase: 'regular_season', currentWeek: 6, games })
    const d = await sync(saveAt([2026, 'regular', 7], { games: slate(6) }))
    expect(weeksPlayed(d)).toEqual({ mine: [1, 2, 3, 4, 5, 6], others: [1, 2, 3, 4, 5, 6] })
    expect(d.games.find(g => g.id === 'theirs-5').team1Score).toBe(1)
  })
})

describe('the playoff bracket', () => {
  const FIELD_2026 = [null, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
  const FIELD_2027 = [null, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]

  it('ignores a bracket projected mid-season', async () => {
    const { sync } = open({ currentPhase: 'postseason', currentWeek: 1 })
    let d = await sync(saveAt([2026, 'bowl', 3], { games: bracket(FIELD_2026) }))
    const before = d.games
    d = await sync(saveAt([2027, 'preseason']))
    d = await sync(saveAt([2027, 'regular', 12], { games: bracket(FIELD_2027, { finished: false }) }))
    expect(d.games).toEqual(before)
    expect(d.cfpSeedsByYear[2027]).toBeUndefined()
  })

  it('files the seeds under the season they were for', async () => {
    const { sync } = open({ currentPhase: 'postseason', currentWeek: 4 })
    const d = await sync(saveAt([2027, 'preseason'], { games: bracket(FIELD_2026) }))
    expect(Object.keys(d.cfpSeedsByYear)).toEqual(['2026'])
    expect(d.cfpSeedsByYear[2026][0]).toEqual({ seed: 1, tid: TID[1] })
    expect(d.games.every(g => g.year === 2026)).toBe(true)
  })

  it("puts this year's teams in a bracket set up with last year's", async () => {
    const lastYear = createOrUpdateCFPGameShells([], Object.fromEntries(FIELD_2026.map((raw, s) => [s, TID[raw]]).slice(1)), 2027)
    const { sync } = open({ currentYear: 2027, currentPhase: 'conference_championship', currentWeek: 1, games: lastYear })
    const d = await sync(saveAt([2027, 'bowl', 3], { games: bracket(FIELD_2027) }))
    const byId = Object.fromEntries(d.games.map(g => [g.id, g]))
    expect(byId['cfpfr1-2027']).toMatchObject({ team1Tid: TID[17], team2Tid: TID[24], team1Score: 30, winnerTid: TID[17] })
    expect(byId['cfpqf1-2027']).toMatchObject({ team1Tid: TID[13], team2Tid: TID[20], team1Score: 30 })
  })

  it("keeps a playoff game's team order, with the score and winner on the right team", async () => {
    const mirrored = { id: 'cfpfr1-2026', year: 2026, cfpSlot: 'cfpfr1', gameType: 'cfp_first_round', team1Tid: TID[12], team2Tid: TID[5], team1Score: null, team2Score: null }
    const { sync } = open({ currentPhase: 'postseason', currentWeek: 1, games: [mirrored] })
    const d = await sync(saveAt([2026, 'bowl', 3], { games: bracket(FIELD_2026) }))
    expect(d.games.find(g => g.id === 'cfpfr1-2026')).toMatchObject({ team1Tid: TID[12], team1Score: 10, team2Score: 30, winnerTid: TID[5] })
  })

  it('never replaces a result with an unplayed game', async () => {
    const { sync } = open({ currentPhase: 'postseason', currentWeek: 1 })
    const before = (await sync(saveAt([2026, 'bowl', 3], { games: bracket(FIELD_2026) }))).games
    const d = await sync(saveAt([2026, 'bowl', 1], { games: bracket(FIELD_2026, { finished: false }) }))
    expect(d.games).toEqual(before)
  })
})

// EA may roll the save's year over as the offseason starts or only at Signing
// Day, so everything about the season just played is checked both ways.
const OFFSEASON_YEAR = [['already the new year', 2027], ['still the old year', 2026]]

describe.each(OFFSEASON_YEAR)('the season just played, with the offseason save on %s', (_, year) => {
  it('counts a title game first seen in the offseason in that season', async () => {
    const { sync } = open({ currentPhase: 'postseason', currentWeek: 4 })
    const save = saveAt([year, 'offseason', 1], { games: [bowl(19, 0, 5)], gameStats: statsFor(19, [passing(0, 'AlA', 'Starter', 250)]) })
    let d = await sync(save)
    d = await sync({ ...save, season: { ...save.season, week: 2 } })
    expect(d.games.map(g => [g.year, g.team1Score])).toEqual([[2026, 30]])
    const p = d.players.find(x => x.name === 'AlA Starter')
    expect(p.statsByYear[2026].passing.yds).toBe(250)
    expect(p.statsByYear[2027]).toBeUndefined()
  })

  it("keeps a bowl's box score once its players start leaving", async () => {
    const senior = player(0, 'Old', 'Senior', { year: 'Senior' })
    const lines = [passing(0, 'Old', 'Senior', 300), passing(0, 'AlA', 'Starter', 50)]
    const { sync } = open({ currentPhase: 'postseason', currentWeek: 1 })
    await sync(saveAt([2026, 'bowl', 2], { players: [...oneEach(), senior], games: [bowl(17, 0, 5)], gameStats: statsFor(17, lines) }))
    const d = await sync(saveAt([year, 'offseason', 4], { games: [bowl(17, 0, 5)], gameStats: statsFor(17, lines.slice(1)) }))
    expect(d.games[0].boxScore.byTid[USER].passing).toHaveLength(2)
    expect(d.players.find(x => x.name === 'Old Senior').statsByYear[2026].passing.yds).toBe(300)
  })

  it('keeps draft picks and leavers through the offseason and the next season', async () => {
    const [star, other] = [player(0, 'Top', 'Pick'), player(7, 'Second', 'Rounder')]
    const homesick = player(0, 'Home', 'Sick')
    const leaving = (p, over) => ({ assetName: p.asset_name, category: 'draft', reason: null, projectRound: 1, ...over })
    const lists = [leaving(star), leaving(other, { projectRound: 2 }), leaving(homesick, { category: 'transfer', reason: 'Playing Time' })]
    const { sync } = open({ currentPhase: 'postseason', currentWeek: 4, games: [{ id: 'g', year: 2026, week: 1, gameType: 'regular', isPlayed: true, team1Tid: USER, team2Tid: TID[1], team1Score: 1, team2Score: 0 }] })
    let d = await sync(saveAt([year, 'offseason', 1], { players: [...oneEach(), star, other, homesick], leavingPlayers: lists }))
    expect(d.playersLeavingByYear[year].map(e => [e.playerName, e.reason])).toEqual([['Top Pick', 'Pro Draft'], ['Home Sick', 'Playing Time']])
    const nflTeam = d.leagueDraftResultsByYear[year][0].team

    // The picks are gone from the save, and the transfer was talked out of it.
    d = await sync(saveAt([year, 'offseason', 3], { players: [...oneEach(), homesick], leavingPlayers: lists.slice(0, 2) }))
    d = await sync(saveAt([2027, 'preseason']))
    d = await sync(saveAt([2027, 'regular', 1]))
    expect(d.playersLeavingByYear[year].map(e => e.playerName)).toEqual(['Top Pick'])
    expect(d.leagueDraftResultsByYear[year].map(r => r.playerName)).toEqual(['Top Pick', 'Second Rounder'])
    expect(d.leagueDraftResultsByYear[year][0].team).toBe(nflTeam)
  })

  it("files the offseason poll as that season's Final Poll and touches no week", async () => {
    const poll = (from) => Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + from, i + 1]))
    const teams = pcDynasty().teams
    teams[USER].byYear = { 2026: { rankByWeek: { 3: 12 } } }
    const { sync } = open({ teams, currentPhase: 'postseason', currentWeek: 4 })
    let d = await sync(saveAt([year, 'offseason', 3], { teamRankings: poll(0), cfpRankings: poll(0) }))
    expect(d.teams[USER].byYear[2026].rankByWeek).toEqual({ 3: 12, 105: 1 })
    expect(d.teams[USER].byYear[2026].cfpRankByWeek).toBeUndefined()

    d = await sync(saveAt([2027, 'preseason'], { teamRankings: poll(0) }))
    d = await sync(saveAt([2027, 'regular', 3], { teamRankings: poll(3) }))
    const first = Object.entries(d.teams).filter(([, t]) => t.byYear?.[2027]?.rankByWeek?.[3] === 1)
    expect(first.map(([tid]) => Number(tid))).toEqual([TID[3]])
  })

  it("never puts the season's games under another year", async () => {
    const games = [played(13, 0, 1, 20, 10), played(13, 9, 10, 30, 3)]
    const { sync } = open({ cfb27SyncCompletedOnce: true, currentPhase: 'postseason', currentWeek: 4 })
    let d = await sync(saveAt([year, 'offseason', 1], { games }))
    d = await sync(saveAt([2027, 'preseason'], { games }))
    d = await sync(saveAt([2027, 'preseason'], { games }))
    expect(d.games.filter(g => g.year !== 2026)).toEqual([])
    expect(d.teams[USER].byYear[2027]?.schedule).toBeUndefined()
  })

  it('files the signing class under it, enrolled for the season that follows', async () => {
    const league = (stage) => ({ leagueRecruitingClasses: { 1: [{ stars: 'FIVE_STAR', recruit_stage: stage, first_name: 'Rival', last_name: 'Signee' }] } })
    const board = (d, y) => (d.teams[USER].byYear[y]?.recruitingCommitments?.edit || []).map(r => r.name)
    const { sync } = open()
    await sync(saveAt([2026, 'regular', 10], { recruitingBoard: [recruit('Early', 'HardCommitted'), recruit('Late', 'Top5')], ...league('HardCommitted') }))
    let d = await sync(saveAt([year, 'offseason', 4], { recruitingBoard: [recruit('Early', 'HardCommitted'), recruit('Late', 'HardCommitted')], ...league('HardCommitted') }))
    expect(currentRecruitingYear(d)).toBe(2026)

    // Signing Day: both have joined the roster and are still on the board.
    const signees = ['Early', 'Late'].map(n => player(0, n, 'Recruit', { position: 'WR', year: 'Freshman', height: 72, weight: 30 }))
    d = await sync(saveAt([2027, 'offseason', 6], { players: [...oneEach(), ...signees], recruitingBoard: [recruit('Early', 'Signed'), recruit('Late', 'Signed')], ...league('Signed') }))
    const late = d.players.filter(p => p.name === 'Late Recruit')
    expect(late).toHaveLength(1)
    expect(late[0]).toMatchObject({ targetYear: 2026, recruitYear: 2026, teamsByYear: { 2027: USER } })
    expect(board(d, 2026)).toEqual(['Early Recruit', 'Late Recruit'])
    expect(d.teams[TID[1]].byYear[2026].recruitingClassStats.fiveStars).toBe(1)

    // The next class starts; the one that signed stays put.
    d = await sync(saveAt([2027, 'offseason', 8], { players: [...oneEach(), ...signees] }))
    d = await sync(saveAt([2027, 'regular', 3], { players: [...oneEach(), ...signees], recruitingBoard: [recruit('Next', 'HardCommitted')] }))
    expect(board(d, 2026)).toEqual(['Early Recruit', 'Late Recruit'])
    expect(board(d, 2027)).toEqual(['Next Recruit'])
    expect(currentRecruitingYear(d)).toBe(2027)
    expect(d.players.find(p => p.name === 'Next Recruit').teamsByYear).toEqual({ 2028: USER })
  })

  it("takes players who left off the coming season's roster", async () => {
    const [senior, pick, cut] = [player(0, 'Old', 'Senior', { year: 'Senior' }), player(0, 'Top', 'Pick'), player(0, 'Late', 'Cut')]
    const leavingPlayers = [{ assetName: pick.asset_name, category: 'draft', reason: null, projectRound: 1 }]
    const { sync } = open()
    await sync(saveAt([2026, 'bowl', 4], { players: [...oneEach(), senior, pick, cut], games: [bowl(17, 0, 5)] }))
    await sync(saveAt([year, 'offseason', 1], { players: [...oneEach(), senior, pick, cut], leavingPlayers }))
    await sync(saveAt([year, 'offseason', 3], { players: [...oneEach(), cut], leavingPlayers }))
    await sync(saveAt([2027, 'offseason', 7], { players: [...oneEach(), cut] }))
    const d = await sync(saveAt([2027, 'preseason']))

    const find = (name) => d.players.find(p => p.name === name)
    for (const name of ['Old Senior', 'Top Pick', 'Late Cut']) expect(find(name).teamsByYear).toEqual({ 2026: USER })
    expect(find('Old Senior').movementByYear).toEqual({ 2026: { type: 'departure', departure: 'graduated', toTid: null } })
    expect(find('Top Pick')).toMatchObject({ draftYear: 2026, movementByYear: { 2026: { departure: 'pro_draft' } } })
    expect(d.teams[USER].byYear[2026].draftResults.map(r => r.playerName)).toEqual(['Top Pick'])
    expect(find('AlA Starter')).toMatchObject({ teamsByYear: { 2026: USER, 2027: USER }, movementByYear: { 2026: { type: 'arrival' } } })
  })

  it('leaves players who left in earlier seasons, and recruits yet to join, as they were', async () => {
    const gone = { pid: 900, name: 'Long Gone', cfb27AssetName: 'GoneLong_1', team: USER, teamsByYear: { 2024: USER }, classByYear: { 2024: 'Jr' }, movementByYear: { 2024: { type: 'departure', departure: 'transfer_out', toTid: 5 } } }
    const signee = { pid: 901, name: 'New Signee', cfb27AssetName: 'SigneeNew_1', team: USER, isRecruit: true, targetYear: 2026, teamsByYear: { 2027: USER }, classByYear: { 2027: 'Fr' }, movementByYear: {} }
    const missed = { pid: 902, name: 'Signed Elsewhere', cfb27AssetName: 'ElseSigned_1', team: -1, isRecruit: true, targetYear: 2026, teamsByYear: {}, movementByYear: {} }
    const { sync } = open({ currentPhase: 'postseason', currentWeek: 4, players: [gone, signee, missed] })
    const d = await sync(saveAt([year, 'offseason', 2], { recruitingBoard: [recruit('New', 'HardCommitted', { last_name: 'Signee', asset_name: 'SigneeNew_1' })] }))
    const find = (pid) => d.players.find(p => p.pid === pid)
    expect(find(900).movementByYear).toEqual(gone.movementByYear)
    expect(find(901).teamsByYear).toEqual({ 2027: USER })
    expect(find(901).movementByYear[2026]).toBeUndefined()
    expect(find(902).movementByYear).toEqual({})
  })

  it('leaves the reason open when the save gives none, and picks the player up again at a new school', async () => {
    const junior = player(0, 'Mystery', 'Man')
    const { sync } = open()
    await sync(saveAt([2026, 'bowl', 4], { players: [...oneEach(), junior], games: [bowl(17, 0, 5)] }))
    let d = await sync(saveAt([year, 'offseason', 3]))
    const find = () => d.players.filter(p => p.name === 'Mystery Man')
    expect(find()[0].movementByYear[2026]).toEqual({ type: 'departure', toTid: null })

    d = await sync(saveAt([2027, 'preseason'], { players: [...oneEach(), { ...junior, team_id: 4, team: 'Georgia', team_nick: 'Bulldogs', year: 'Senior' }] }))
    expect(find()).toHaveLength(1)
    expect(find()[0]).toMatchObject({
      teamsByYear: { 2026: USER, 2027: TID[4] },
      movementByYear: { 2026: { type: 'departure', departure: 'transfer_out', toTid: TID[4] }, 2027: { type: 'arrival', arrival: 'transfer_in', fromTid: USER } },
    })
  })
})

describe('players an earlier sync marked graduated', () => {
  const stored = (klass) => ({
    pid: 900, name: 'Still Here', cfb27AssetName: player(0, 'Still', 'Here').asset_name, team: USER, year: klass, overall: 70,
    teamsByYear: { 2026: USER }, classByYear: { 2026: klass }, movementByYear: { 2026: { type: 'departure', departure: 'graduated', toTid: null } },
  })
  const syncWith = async (klass, when) => {
    const games = [{ id: 'g', year: 2026, week: 1, gameType: 'regular', isPlayed: true, team1Tid: USER, team2Tid: TID[1], team1Score: 1, team2Score: 0 }]
    const { sync } = open({ currentPhase: 'offseason', currentWeek: 5, players: [stored(klass)], games })
    const d = await sync(saveAt(when, { players: [...oneEach(), player(0, 'Still', 'Here', { ovr: 85, year: 'Senior' })] }))
    return d.players.find(p => p.pid === 900)
  }

  it('come back when a later save still has them on a team', async () => {
    expect(await syncWith('Jr', [2027, 'regular', 2])).toMatchObject({ overall: 85, teamsByYear: { 2026: USER, 2027: USER }, movementByYear: {} })
  })

  it('stay graduated while the save is still in the season a senior left', async () => {
    expect(await syncWith('Sr', [2026, 'offseason', 5])).toMatchObject({ overall: 70, movementByYear: { 2026: { departure: 'graduated' } } })
  })

  it('are not turned into a new player who shares their id in the save', async () => {
    const { sync } = open({ currentPhase: 'offseason', currentWeek: 5, players: [stored('Sr')] })
    const newcomer = player(0, 'Brand', 'New', { asset_name: stored('Sr').cfb27AssetName, year: 'Freshman' })
    const d = await sync(saveAt([2027, 'regular', 2], { players: [...oneEach(), newcomer] }))
    expect(d.players.find(p => p.pid === 900)).toMatchObject({ name: 'Still Here', teamsByYear: { 2026: USER } })
  })

  it('stay drafted whatever a leftover row says', async () => {
    const drafted = { ...stored('Jr'), movementByYear: { 2026: { type: 'departure', departure: 'pro_draft', draftRound: '1st Round' } } }
    const { sync } = open({ currentPhase: 'offseason', currentWeek: 5, players: [drafted] })
    const d = await sync(saveAt([2027, 'regular', 2], { players: [...oneEach(), player(0, 'Still', 'Here')] }))
    expect(d.players.find(p => p.pid === 900).teamsByYear).toEqual({ 2026: USER })
  })
})

describe('taking a new job', () => {
  const NEW = TID[4]
  const coach = (team, name = 'Pat Coach', position = 'HC') => ({ rawTid: team, position, name, careerStats: {} })
  const inSave = (...coaches) => ({ userCoachInfo: coaches[0], userCoaches: coaches })
  // One finished season, with the coach's name already known from a sync.
  const season = { currentPhase: 'postseason', currentWeek: 4, userId: 'me', memberTeams: { me: [USER] }, userCoachPortrait: { name: 'Pat Coach' } }
  const withCoach = (over) => open({
    ...season, coaches: { c_1: { cid: 'c_1', name: 'Pat', controlledBy: 'me', status: 'active', byYear: { 2026: { teamTid: USER, role: 'HC' } } } }, ...over,
  })
  const lastWeek = { games: [bowl(17, 0, 5)], ...inSave(coach(0)) }

  it.each(OFFSEASON_YEAR)('moves the dynasty to the new school once the next season starts, with the offseason save on %s', async (_, year) => {
    const { sync } = withCoach()
    await sync(saveAt([2026, 'bowl', 4], lastWeek))
    let d = await sync(saveAt([year, 'offseason', 2], inSave(coach(4, 'Pat Coach', 'OC'))))
    if (year === 2026) expect(d).toMatchObject({ currentTid: USER, newJobData: { teamTid: NEW } })

    d = await sync(saveAt([2027, 'preseason'], { games: [game(1, 4, 1), game(1, 0, 2)], ...inSave(coach(4, 'Pat Coach', 'OC')) }))
    expect(d).toMatchObject({ currentTid: NEW, teamName: d.teams[NEW].name, coachPosition: 'OC', memberTeams: { me: [NEW] } })
    expect(d.newJobData ?? null).toBeNull()
    expect([d.teams[NEW].userId, d.teams[USER].userId]).toEqual(['currentUser', null])
    expect([2026, 2027].map(y => d.coachTeamByYear[y].tid)).toEqual([USER, NEW])
    expect([2026, 2027].map(y => d.coaches.c_1.byYear[y].teamTid)).toEqual([USER, NEW])
    expect(d.teams[NEW].byYear[2027].schedule.map(g => g.opponentTid)).toEqual([TID[1]])
  })

  it('catches up mid-season without doubling a game', async () => {
    const { sync } = withCoach({ currentYear: 2027, currentPhase: 'preseason', currentWeek: 0 })
    const slate = [played(1, 4, 1, 20, 10), played(1, 0, 2, 7, 3), game(2, 4, 3), game(2, 5, 0)]
    await sync(saveAt([2027, 'regular', 2], { games: slate, ...inSave(coach(0)) }))
    const d = await sync(saveAt([2027, 'regular', 2], { games: slate, ...inSave(coach(4)) }))
    expect(d.currentTid).toBe(NEW)
    expect(d.games).toHaveLength(4)
    expect(d.teams[NEW].byYear[2027].schedule.map(g => [g.week, g.opponentTid])).toEqual([[1, TID[1]], [2, TID[3]]])
  })

  it('follows the owner in a save shared by several people, and nobody else', async () => {
    const { sync } = withCoach()
    let d = await sync(saveAt([2026, 'bowl', 4], { ...lastWeek, ...inSave(coach(7, 'Friend'), coach(0)) }))
    expect(d.newJobData).toBeUndefined()
    d = await sync(saveAt([2027, 'preseason'], inSave(coach(8, 'Friend'), coach(4))))
    expect(d.currentTid).toBe(NEW)
  })

  it("leaves the dynasty alone when it can't tell which coach is the owner's", async () => {
    // Older syncs kept the first human's name, which here is the friend's.
    const { sync } = withCoach({ userCoachPortrait: { name: 'Friend' } })
    const d = await sync(saveAt([2027, 'preseason'], inSave(coach(8, 'Friend'), coach(4))))
    expect(d).toMatchObject({ currentTid: USER, userCoachPortrait: { name: 'Friend' } })
    expect(d.newJobData).toBeUndefined()
  })

  it("doesn't move for one sync of somebody else's save", async () => {
    const { sync } = withCoach()
    await sync(saveAt([2026, 'bowl', 4], lastWeek))
    let d = await sync(saveAt([2027, 'preseason'], inSave(coach(4, 'Stranger'))))
    expect(d.currentTid).toBe(USER)
    d = await sync(saveAt([2027, 'preseason'], inSave(coach(0))))
    expect(d.currentTid).toBe(USER)
    expect(d.newJobData).toBeNull()
  })
})
