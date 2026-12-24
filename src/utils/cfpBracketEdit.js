import { getCFPGameId, CFP_BRACKET_SLOTS } from '../data/cfpConstants'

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

/**
 * A season's seeds read back from its saved bracket games, for a season whose
 * seed list is missing: [{ seed, tid, team }], or null when no slot tells.
 */
export function seedsFromBracketGames(games, year) {
  const season = (games || []).filter((g) => g?.cfpSlot && Number(g.year) === Number(year))
  const side = (g, n) => ({ tid: toTid(g[`team${n}Tid`]), team: g[`team${n}`] || null })
  const firstRoundTids = new Set()
  const seeds = new Map()
  const add = (seed, { tid, team }) => {
    if ((tid != null || team) && !seeds.has(seed)) seeds.set(seed, { seed, tid, team })
  }
  for (const g of season) {
    const slot = CFP_BRACKET_SLOTS[g.cfpSlot]
    if (slot?.round !== 'first_round') continue
    const [one, two] = [side(g, 1), side(g, 2)]
    for (const { tid } of [one, two]) if (tid != null) firstRoundTids.add(tid)
    // The higher seed hosts; without a host, team 1 is the higher seed.
    const twoHosts = g.homeTeamTid != null && toTid(g.homeTeamTid) === two.tid
    add(slot.higherSeed, twoHosts ? two : one)
    add(slot.lowerSeed, twoHosts ? one : two)
  }
  for (const g of season) {
    const slot = CFP_BRACKET_SLOTS[g.cfpSlot]
    if (slot?.round !== 'quarterfinal') continue
    // The bye seed is team 1 unless that team played in the first round.
    const [one, two] = [side(g, 1), side(g, 2)]
    add(slot.byeSeed, two.tid != null && firstRoundTids.has(one.tid) && !firstRoundTids.has(two.tid) ? two : one)
  }
  return seeds.size > 0 ? [...seeds.values()].sort((a, b) => a.seed - b.seed) : null
}
