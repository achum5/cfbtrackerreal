// The save times this page has written to the cloud. Every cloud save puts its
// time in the dynasty's lastModified, so this tells our own saves from the ones
// a teammate, another tab or another device made.
const times = new Set()

/** The time to store as lastModified in a cloud save. */
export function stampOwnSave() {
  const now = Date.now()
  times.add(now)
  return now
}

export const isOwnSave = (dynasty) => times.has(dynasty.lastModified)
