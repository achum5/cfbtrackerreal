import { describe, it, expect } from 'vitest'
import { bowlHistoryRows, newBowlRow, buildBowlHistoryChanges } from '../bowlHistoryEdit'

const bowl = (id, bowlName, a, b, sa, sb, over = {}) => ({
  id, year: 2030, week: 'Bowl', gameType: 'bowl', isBowlGame: true, bowlName, bowlWeek: 'week2',
  team1Tid: a, team2Tid: b, team1Score: sa, team2Score: sb, ...over,
})
const dynasty = () => ({
  // 110 plays under a different abbreviation than the built-in list gives it,
  // and 50 now has the one 110 used to have.
  teams: { 1: { abbr: 'AFA' }, 2: { abbr: 'AKR' }, 50: { abbr: 'UL' }, 110: { abbr: 'ULL' } },
  cfpBowlConfigByYear: { 2030: { seed1: 'Peach Bowl', sf1: 'Peach Bowl', seed2: 'Rose Bowl' } },
  games: [
    bowl('b1', 'Alamo Bowl', 1, 2, 30, 20, { quarters: { team1: { Q1: '7' } } }),
    bowl('b2', 'Citrus Bowl', 110, 2, null, null),
    bowl('cfpqf1-2030', 'Peach Bowl', 110, 1, 30, 20, { gameType: 'cfp_quarterfinal', cfpSlot: 'cfpqf1' }),
    bowl('cfpsf1-2030', 'Peach Bowl', 110, 2, 24, 27, { gameType: 'cfp_semifinal', cfpSlot: 'cfpsf1' }),
    bowl('cfpsf2-2030', null, 1, 2, 24, 20, { gameType: 'cfp_semifinal', cfpSlot: 'cfpsf2' }),
    // Its old text fields are in the opposite order to its team ids.
    bowl('b3', 'Sun Bowl', 1, 2, 10, 40, { year: 2029, team1: 'AKR', team2: 'AFA', winner: 'AKR' }),
    { id: 'r1', year: 2030, week: 3, gameType: 'regular', team1Tid: 1, team2Tid: 2, team1Score: 3, team2Score: 0 },
  ],
})
const edit = (rows, key, fields) => ({ ...rows, [key]: { ...rows[key], ...fields } })

describe('bowl history editor', () => {
  it('changes only the game that was edited', () => {
    const d = dynasty()
    const out = buildBowlHistoryChanges(d, edit(bowlHistoryRows(d), 'b1', { team2Score: '35' }))
    expect(out.problems).toEqual([])
    expect(out.gameIdsToDelete).toEqual([])
    expect(out.gamesToSet).toEqual([{ ...d.games[0], team2Score: 35, winnerTid: 2 }])
    expect(out.games.slice(1)).toEqual(d.games.slice(1))
  })

  it('changes nothing when nothing was edited, and lists both games at one bowl', () => {
    const d = dynasty()
    const rows = bowlHistoryRows(d)
    expect(Object.values(rows).filter(r => r.bowlName === 'Peach Bowl')).toHaveLength(2)
    expect(rows['cfpqf1-2030'].team1).toBe('ULL')
    expect(rows.b3).toMatchObject({ team1: 'AFA', team2: 'AKR', team1Score: 10, team2Score: 40 })
    expect(buildBowlHistoryChanges(d, rows)).toMatchObject({ gamesToSet: [], gameIdsToDelete: [], games: d.games })
  })

  it('removes a game only when its row is cleared', () => {
    const d = dynasty()
    const out = buildBowlHistoryChanges(d, edit(bowlHistoryRows(d), 'cfpsf1-2030', { team1: '', team2: '', team1Score: '', team2Score: '' }))
    expect(out.gameIdsToDelete).toEqual(['cfpsf1-2030'])
    expect(out.games.map(g => g.id)).toEqual(d.games.map(g => g.id).filter(id => id !== 'cfpsf1-2030'))
  })

  it('swaps in a typed team and lines the old text fields up with it', () => {
    const d = dynasty()
    const out = buildBowlHistoryChanges(d, edit(bowlHistoryRows(d), 'b3', { team1: 'UL' }))
    expect(out.gamesToSet[0]).toMatchObject({ team1Tid: 50, team2Tid: 2, team1: 'UL', team2: 'AKR', winner: null, winnerTid: 2 })
  })

  it('adds a typed game, on its bracket slot when that bowl hosts a playoff game', () => {
    const d = dynasty()
    const typed = { team1: 'AFA', team2: 'AKR', team1Score: '21', team2Score: '0' }
    const row = { ...newBowlRow(2030, 'Sun Bowl'), ...typed }
    const rose = { ...newBowlRow(2030, 'Rose Bowl'), ...typed }
    const out = buildBowlHistoryChanges(d, { ...bowlHistoryRows(d), [row.key]: row, [rose.key]: rose })
    expect(out.gamesToSet[0]).toMatchObject({ id: 'bowl-2030-sun-bowl', gameType: 'bowl', isBowlGame: true, team1Tid: 1, team2Score: 0, winnerTid: 1 })
    expect(out.gamesToSet[1]).toMatchObject({ id: 'cfpqf4-2030', cfpSlot: 'cfpqf4', gameType: 'cfp_quarterfinal', year: 2030 })
    expect(out.games).toHaveLength(d.games.length + 2)
  })

  it('says what is missing instead of saving half a result', () => {
    const d = dynasty()
    const rows = bowlHistoryRows(d)
    const problem = (key, fields) => buildBowlHistoryChanges(d, edit(rows, key, fields)).problems
    expect(problem('b1', { team1Score: '' })).toEqual(['2030 Alamo Bowl needs a score for both teams.'])
    expect(problem('b1', { team1: '' })).toEqual(['2030 Alamo Bowl needs both teams.'])
    expect(problem('b1', { team1: 'ZZQ' })).toEqual(['2030 Alamo Bowl: "ZZQ" isn\'t a team in this dynasty.'])
  })
})
