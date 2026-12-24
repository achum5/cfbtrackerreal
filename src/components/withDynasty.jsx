import { useDynasty } from '../context/DynastyContext'

/**
 * Render a page only while a dynasty is open. Pages used to check this
 * themselves with an early `return null` above some of their hooks, which
 * crashes React as soon as the dynasty loads or closes with the page mounted.
 */
export default function withDynasty(Page, fallback = null) {
  function WithDynasty(props) {
    const { currentDynasty } = useDynasty()
    return currentDynasty ? <Page {...props} /> : fallback
  }
  WithDynasty.displayName = `withDynasty(${Page.displayName || Page.name})`
  return WithDynasty
}
