// Carries a dynasty from a share link to the home page, which can import it.
// The share pages sit outside the provider that saves dynasties, and a real one
// is far too big for localStorage.
let waiting = null

export const holdDynastyCopy = (dynasty) => { waiting = dynasty }

/** The dynasty waiting to be copied, once. */
export function takeDynastyCopy() {
  const dynasty = waiting
  waiting = null
  return dynasty
}
