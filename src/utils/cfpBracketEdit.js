import { getCFPGameId } from '../data/cfpConstants'

/** Where a season's game for a bracket slot sits in `games`, or -1. */
export function findSlotGameIndex(games, slotId, year) {
  const id = getCFPGameId(slotId, year)
  const byId = (games || []).findIndex((g) => g?.id === id)
  if (byId !== -1) return byId
  return (games || []).findIndex((g) => g?.cfpSlot === slotId && Number(g.year) === Number(year))
}

const toTid = (t) => (t == null || t === '' || !Number.isFinite(Number(t)) ? null : Number(t))

/** Both scores are in. A 0-0 placeholder has none yet. */
export function hasScores(game) {
  return game?.team1Score != null && game?.team2Score != null &&
    (Number(game.team1Score) !== 0 || Number(game.team2Score) !== 0)
}

/** An unplayed game with the same team on both sides: not a real matchup. */
export function isDoubledSlot(game) {
  return !hasScores(game) && toTid(game?.team1Tid) != null && toTid(game.team1Tid) === toTid(game.team2Tid)
}

/**
 * The two teams of one bracket slot, as [top, bottom].
 *
 * `draft` is what the user picked for each side (undefined = untouched) and
 * always wins. Then the saved game's own teams. An empty side gets the team due
 * there, from `feeds`: { team, out } per side, the team due to arrive and the
 * one its feeder game knocked out. A saved game can hold its teams in either
 * order, so the team due is always the one that isn't on the other side yet;
 * filling by position put the bye seed on both sides.
 *
 * Only a game without scores is corrected: a team its feeder game knocked
 * out, or the same team on both sides, counts as empty.
 */
export function resolveSlotSides(game, feeds, draft = []) {
  const picked = [0, 1].map((i) => draft[i] !== undefined)
  const sides = [toTid(game?.team1Tid), toTid(game?.team2Tid)]
  if (!hasScores(game)) {
    const out = feeds.map((f) => toTid(f?.out)).filter((t) => t != null)
    const doubled = isDoubledSlot(game)
    for (const i of [0, 1]) if (doubled || out.includes(sides[i])) sides[i] = null
  }
  for (const i of [0, 1]) if (picked[i]) sides[i] = toTid(draft[i])
  const due = feeds.map((f) => toTid(f?.team))
  if (sides[0] == null && sides[1] == null && !picked[0] && !picked[1]) return due
  for (const i of [0, 1]) {
    if (sides[i] != null || picked[i]) continue
    sides[i] = [due[i], due[1 - i]].find((t) => t != null && t !== sides[1 - i]) ?? null
  }
  return sides
}
