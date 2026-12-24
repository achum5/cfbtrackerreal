/**
 * Groups of dynasties that share a team and start year, newest first. That only
 * makes them POSSIBLE copies: a restart looks the same. Starred dynasties and
 * leagues shared with other people are never offered for cleaning up.
 */
export function findPossibleDuplicates(dynasties, uid) {
  const groups = new Map()
  for (const d of dynasties || []) {
    const shared = d.storageType === 'cloud' && (d.userId !== uid || (d.editors || []).some(e => e !== uid))
    if (d.favorite || shared) continue
    const key = `${d.teamName}||${d.startYear ?? ''}`
    groups.set(key, [...(groups.get(key) || []), d])
  }
  return [...groups.values()]
    .filter(g => g.length > 1)
    .map(g => g.sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0)))
}
