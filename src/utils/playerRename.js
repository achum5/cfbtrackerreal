// Carries a player's new name into the places that store him by name only: box
// score rows, scoring plays, Player of the Week, and the award and honor lists.
//
// When someone else in the dynasty has the old name too, only the team tells
// the two apart, so only entries for a team this player was on that year, and
// the other wasn't, change.

import { normalizePlayerName } from './playerMatching'
import { COACH_AWARD_KEYS } from './playerHeal'
import { getPlayerTid } from '../data/rosterModel'
import { getTidFromAbbr } from '../data/teamRegistry'

const POTW_FIELDS = ['conferencePOW', 'confDefensePOW', 'nationalPOW', 'natlDefensePOW']

// Array.map that hands back the same array when nothing in it changed.
const mapChanged = (list, fn) => {
  let changed = false
  const out = list.map(item => {
    const next = fn(item)
    if (next !== item) changed = true
    return next
  })
  return changed ? out : list
}

const mapChangedValues = (obj, fn) => {
  let out = obj
  for (const [key, value] of Object.entries(obj || {})) {
    const next = fn(value, key)
    if (next !== value) out = { ...out, [key]: next }
  }
  return out
}

/**
 * @param {object} dynasty - before the rename
 * @param {object} player  - the player with his new name
 * @param {string} oldName
 * @returns {{ games: object[], changedGames: object[], honorUpdates: object }}
 *   honorUpdates holds dot-path updates, one per season that changed.
 */
export function renamePlayerReferences(dynasty, player, oldName) {
  const oldKey = normalizePlayerName(oldName)
  const isOldName = (name) => typeof name === 'string' && normalizePlayerName(name) === oldKey
  const namesakes = (dynasty?.players || []).filter(p => p && String(p.pid) !== String(player.pid) && isOldName(p.name))
  const wasOn = (p, tid, year) => tid != null && tid !== '' && Number(getPlayerTid(p, year)) === Number(tid)
  const isHis = (tid, year) => namesakes.length === 0
    || (wasOn(player, tid, year) && !namesakes.some(p => wasOn(p, tid, year)))
  const renameField = (row, field) =>
    (row && isOldName(row[field]) && row[field] !== player.name ? { ...row, [field]: player.name } : row)

  const renameInGame = (game) => {
    const year = game.year
    const teams = [game.team1Tid, game.team2Tid]
    const renameSide = (side, tid) => (side && isHis(tid, year)
      ? mapChangedValues(side, rows => (Array.isArray(rows) ? mapChanged(rows, row => renameField(row, 'playerName')) : rows))
      : side)

    // Plays and Player of the Week carry no team of their own.
    const onlyHimInGame = teams.some(tid => isHis(tid, year))
      && !teams.some(tid => namesakes.some(p => wasOn(p, tid, year)))

    let next = game
    if (game.boxScore) {
      const homeTid = game.homeTeamTid ?? game.team1Tid
      const awayTid = Number(game.team1Tid) === Number(homeTid) ? game.team2Tid : game.team1Tid
      const boxScore = mapChangedValues(game.boxScore, (value, key) => {
        if (key === 'byTid') return mapChangedValues(value, renameSide)
        if (key === 'home') return renameSide(value, homeTid)
        if (key === 'away') return renameSide(value, awayTid)
        if (key === 'scoringSummary' && onlyHimInGame && Array.isArray(value)) {
          return mapChanged(value, play => renameField(renameField(play, 'scorer'), 'passer'))
        }
        return value
      })
      if (boxScore !== game.boxScore) next = { ...game, boxScore }
    }
    return onlyHimInGame ? POTW_FIELDS.reduce(renameField, next) : next
  }

  const renameHonor = (entry, year) => {
    const tid = entry?.schoolTid ?? entry?.tid ?? getTidFromAbbr(entry?.school || entry?.team, dynasty)
    return isHis(tid, year) ? renameField(entry, 'player') : entry
  }
  const renameHonors = (value, year) => (Array.isArray(value)
    ? mapChanged(value, entry => renameHonor(entry, year))
    : value && typeof value === 'object' ? mapChangedValues(value, list => renameHonors(list, year)) : value)

  const honorUpdates = {}
  for (const [year, awards] of Object.entries(dynasty?.awardsByYear || {})) {
    const next = mapChangedValues(awards, (entry, key) => (COACH_AWARD_KEYS.has(key) ? entry : renameHonor(entry, year)))
    if (next !== awards) honorUpdates[`awardsByYear.${year}`] = next
  }
  for (const [year, lists] of Object.entries(dynasty?.allAmericansByYear || {})) {
    const next = renameHonors(lists, year)
    if (next !== lists) honorUpdates[`allAmericansByYear.${year}`] = next
  }

  const games = mapChanged(dynasty?.games || [], renameInGame)
  return { games, changedGames: games.filter((g, i) => g !== dynasty?.games?.[i]), honorUpdates }
}
