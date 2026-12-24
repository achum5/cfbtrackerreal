import { getTidFromAbbr } from '../data/teamRegistry'

const typeOf = (game) => {
  if (game.isConferenceChampionship || game.gameType === 'conference_championship') return 'ccg'
  if (game.isCFPFirstRound || game.gameType === 'cfp_first_round') return 'cfp_r1'
  if (game.isCFPQuarterfinal || game.gameType === 'cfp_quarterfinal') return 'cfp_qf'
  if (game.isCFPSemifinal || game.gameType === 'cfp_semifinal') return 'cfp_sf'
  if (game.isCFPChampionship || game.gameType === 'cfp_championship') return 'cfp_nc'
  if (game.isBowlGame || game.gameType === 'bowl') return 'bowl'
  return 'regular'
}

const played = (game) => game.team1Score > 0 || game.team2Score > 0

// Higher is better: the copy with a score, then a box score, then team ids,
// then one entered by hand over a weekly-scores row, then the newest.
const quality = (game) => {
  let score = 0
  if (played(game)) score += 100
  if (game.team1Score != null) score += 10
  if (game.boxScore && Object.keys(game.boxScore).length > 0) score += 50
  if (game.team1Tid && game.team2Tid) score += 5
  if (game.source !== 'weekly-scores') score += 3
  const saved = new Date(game.updatedAt || game.createdAt || NaN).getTime()
  if (!isNaN(saved)) score += Math.min(saved / 1e15, 0.9)
  return score
}

/**
 * The spare copies of games stored twice: the same matchup in the same week and round. Two
 * teams meeting again in a title game, bowl or playoff game is not a duplicate,
 * whether or not that game has been played yet.
 */
export function findDuplicateGames(games, dynasty) {
  const pairOf = (game) => {
    const tid = (...abbrs) => abbrs.reduce((found, a) => found || (a ? getTidFromAbbr(a, dynasty) : 0), 0) || 0
    const t1 = Number(game.team1Tid || game.userTid || tid(game.userTeam, game.team1))
    const t2 = Number(game.team2Tid || game.opponentTid || tid(game.opponent, game.team2))
    return t1 < t2 ? `${t1}-${t2}` : `${t2}-${t1}`
  }

  const kept = new Map()
  const duplicates = []
  for (const game of games) {
    const type = typeOf(game)
    const pair = pairOf(game)
    const year = game.year ?? 0
    let key
    if (type === 'bowl') key = `${year}-bowl-${(game.bowlName || '').toLowerCase()}-${pair}`
    else if (type === 'ccg') key = `${year}-ccg-${pair}`
    else if (type.startsWith('cfp_')) key = game.cfpSlot ? `${year}-${game.cfpSlot}` : `${year}-${type}-${pair}`
    else key = `${year}-week${game.week ?? 0}-${pair}`

    // Neither team known: nothing says two such records are the same game.
    if (pair === '0-0' && !(type.startsWith('cfp_') && game.cfpSlot)) continue

    const other = kept.get(key)
    if (!other) {
      kept.set(key, game)
      continue
    }
    // Two played playoff games in one bracket slot between different teams:
    // one is in the wrong slot, neither is a copy.
    if (played(game) && played(other) && pairOf(other) !== pair) continue
    if (quality(game) > quality(other)) {
      duplicates.push(other)
      kept.set(key, game)
    } else {
      duplicates.push(game)
    }
  }
  return duplicates
}
