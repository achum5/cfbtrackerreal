import { useDynasty } from '../context/DynastyContext'
import { Button } from './ui'

/**
 * Says that the open cloud dynasty is still loading, or that it failed to.
 * Without it, a slow connection looks like missing players, games and awards.
 */
export default function DynastyLoadNotice() {
  const { currentDynasty, isDynastyLoaded, loadingDynastyId, failedDynastyId, loadDynastyData } = useDynasty()
  const id = currentDynasty?.id
  if (!id || isDynastyLoaded(currentDynasty)) return null

  if (loadingDynastyId === id) {
    return (
      <p role="status" className="mb-4 text-sm text-txt-secondary">
        Loading your dynasty. Some of it may look empty until this finishes.
      </p>
    )
  }
  if (failedDynastyId !== id) return null
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 text-sm text-txt-primary">
      <span>Your dynasty could not be fully loaded. Nothing is lost, but some pages will look empty. Check your connection.</span>
      <Button size="sm" variant="secondary" onClick={() => loadDynastyData(id)}>Try again</Button>
    </div>
  )
}
