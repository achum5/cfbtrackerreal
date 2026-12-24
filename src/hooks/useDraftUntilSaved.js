import { useRef, useState } from 'react'

/**
 * For a page that saves on every click. The dynasty only has an edit once its
 * save finishes, so a second click before that would start from the old value
 * and drop the first one. This keeps the latest edit until all saves are done.
 *
 * @param {*} saved - the value the dynasty has now
 * @returns {[*, (value: *, saving: Promise) => void]} the value to show and
 *   build the next edit on, and a function to call with each new value
 */
export function useDraftUntilSaved(saved) {
  const [draft, setDraft] = useState(null)
  const latestRef = useRef(0)

  const keepUntilSaved = (value, saving) => {
    const mine = ++latestRef.current
    setDraft(value)
    saving.finally(() => { if (latestRef.current === mine) setDraft(null) })
  }

  return [draft ?? saved, keepUntilSaved]
}
