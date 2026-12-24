import { useEffect, useRef } from 'react'
import { indexedDBStorage, CHANGE_MARK_KEY } from '../services/storage/indexedDBStorage'

const RETRY_MS = 2000

// The page someone typed on without saving since.
let editedPath = null
export const noteEditsSaved = () => { editedPath = null }

// Refreshing the dynasty can reset an open form, so wait while there may be one.
function mayHoldUnsavedWork() {
  const { pathname } = window.location
  return editedPath === pathname
    || /\/(edit|new)$/.test(pathname)
    || !!document.querySelector('.fixed.inset-0[class*="z-["]')
}

/**
 * Calls `refresh` when another tab saved a dynasty on this device: right away
 * when this tab is on screen, otherwise when it is shown again, and in both
 * cases only once nothing unsaved could be lost.
 */
export function useOtherTabSaves(refresh) {
  const latest = useRef(refresh)
  latest.current = refresh

  useEffect(() => {
    let timer = null
    const check = () => {
      clearTimeout(timer)
      if (document.hidden || !indexedDBStorage.changedInAnotherTab()) return
      if (mayHoldUnsavedWork()) timer = setTimeout(check, RETRY_MS)
      else latest.current()
    }
    const onStorage = (e) => { if (e.key === CHANGE_MARK_KEY) check() }
    const onEdit = () => { editedPath = window.location.pathname }
    const edits = ['input', 'change', 'paste', 'drop']

    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', check)
    document.addEventListener('visibilitychange', check)
    for (const type of edits) document.addEventListener(type, onEdit, { capture: true })
    return () => {
      clearTimeout(timer)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', check)
      document.removeEventListener('visibilitychange', check)
      for (const type of edits) document.removeEventListener(type, onEdit, { capture: true })
    }
  }, [])
}
