/** The winning tid by score, or null when the game isn't decided. */
export function winnerTidByScore(game) {
  const s1 = game?.team1Score, s2 = game?.team2Score
  if (typeof s1 !== 'number' || typeof s2 !== 'number' || s1 === s2) return null
  return (s1 > s2 ? game.team1Tid : game.team2Tid) || null
}

/**
 * Moving a game to its proper bracket slot also changes its id. If another game
 * ends up with the same id, saving would replace one with the other, so those
 * games go back to where they were. `before` and `after` line up by index.
 */
export function undoIdClashes(before, after) {
  const next = [...after]
  let undone = 0
  for (;;) {
    const byId = new Map()
    next.forEach((g, i) => { if (g?.id != null) byId.set(g.id, [...(byId.get(g.id) || []), i]) })
    const movers = [...byId.values()].filter(list => list.length > 1).flat().filter(i => next[i].id !== before[i].id)
    if (movers.length === 0) return { games: next, undone }
    for (const i of movers) {
      const { id, cfpSlot, cfpRound } = before[i]
      next[i] = { ...next[i], id, cfpSlot, cfpRound }
      undone++
    }
  }
}
