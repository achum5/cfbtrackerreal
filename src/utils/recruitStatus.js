// isRecruit marks a signee who hasn't enrolled yet, but the flag can outlive
// that: imports and older saves left it on players who have been on a roster
// for years. Taking it at face value drops those players from the season
// advance and from the offseason lists.

/**
 * True when `player` still carries isRecruit although they already played by
 * the end of `seasonEnded`. A signee of that season's own class is never
 * stale: a portal transfer's record includes the season at their old school.
 */
export function isStaleRecruitFlag(player, seasonEnded) {
  if (!player?.isRecruit) return false
  if (Number(player.recruitYear) === Number(seasonEnded)) return false
  return Object.keys(player.teamsByYear || {}).some(k => {
    const y = Number(k)
    return Number.isFinite(y) && y <= Number(seasonEnded)
  })
}

/** A signee who hasn't joined a roster yet, as of the end of `seasonEnded`. */
export const isPendingRecruit = (player, seasonEnded) =>
  !!player?.isRecruit && !isStaleRecruitFlag(player, seasonEnded)
