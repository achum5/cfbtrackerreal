// Calls api/_handlers/cfb27/save-sync-players.js to bulk-write a CFB 27 existing-dynasty
// sync's players-subcollection delta (new arrivals + patches to existing
// docs) via the Admin SDK's BulkWriter — sibling to cfb27BulkSeed.js, same
// reasoning (client SDK's offline-write-queue cap), but for merges into an
// already-populated subcollection rather than a from-scratch seed.
//
// Batched by serialized size for the same reason as the seed path: a large
// delta blows past Vercel's ~4.5 MB request-body cap and the request is
// rejected with a bare 413 before the handler runs. Writes are keyed by pid
// (set/merge), so splitting into several requests is idempotent.
import { auth } from '../config/firebase'
import { chunkPairByBytes } from './cfb27RequestChunk'
import { jsonRequestBody } from './jsonRequestBody'

const API_BASE = import.meta.env.VITE_API_BASE || ''

const YEAR_MAPS = ['movementByYear', 'teamsByYear', 'classByYear']
const isMap = (v) => v != null && typeof v === 'object' && !Array.isArray(v)
const losesKeys = (before, after) => isMap(before) && isMap(after)
  && Object.keys(before).some((k) => !(k in after) || losesKeys(before[k], after[k]))

/**
 * One patch per player, for the endpoint. It merges, which can't take a season
 * out of a map, so a patch that means to names the map in `replace`. The patch
 * must carry that map whole, which every patch built from `playersByPid` does.
 *
 * @param {Map<number, object>} playersByPid - the players the patches were built from
 * @param {Array<{pid:number, patch:object}>} patches - later ones win
 */
export function combinePlayerPatches(playersByPid, patches) {
  const byPid = new Map()
  for (const { pid, patch } of patches) byPid.set(pid, { ...byPid.get(pid), ...patch })
  return [...byPid].map(([pid, patch]) => {
    const replace = YEAR_MAPS.filter((field) => losesKeys(playersByPid.get(pid)?.[field], patch[field]))
    return replace.length ? { pid, patch, replace } : { pid, patch }
  })
}

/**
 * @param {string} dynastyId
 * @param {object[]} creates - fully-mapped new player objects (arrivals)
 * @param {Array<{pid:number, patch:object, replace?:string[]}>} patches - merge-patches for
 *   existing docs (see combinePlayerPatches)
 * @param {object} [opts]
 * @param {(done:number,total:number)=>void} [opts.onProgress] - records sent so far
 * @returns {Promise<{ written: number, failed: number }>} totals across every batch
 */
export async function syncPlayersToSubcollection(dynastyId, creates, patches, { onProgress } = {}) {
  const user = auth.currentUser
  if (!user) throw new Error('Sign in to sync a save file')
  const token = await user.getIdToken()

  const batches = chunkPairByBytes(creates, patches)
  const total = (creates?.length || 0) + (patches?.length || 0)
  if (batches.length === 0) return { written: 0, failed: 0 }

  let written = 0
  let failed = 0
  let sent = 0

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i]
    const { body, contentType } = await jsonRequestBody({ dynastyId, creates: batch.creates, patches: batch.patches })
    const res = await fetch(`${API_BASE}/api/cfb27/save-sync-players`, {
      method: 'POST',
      headers: { 'Content-Type': contentType, Authorization: `Bearer ${token}` },
      body,
    })
    if (!res.ok) {
      const info = await res.json().catch(() => ({}))
      const detail = info?.error || `HTTP ${res.status}`
      throw new Error(
        `Player sync failed on batch ${i + 1}/${batches.length} ` +
        `(${sent}/${total} records written): ${detail}`
      )
    }
    const out = await res.json().catch(() => ({}))
    written += Number(out?.written) || 0
    failed += Number(out?.failed) || 0
    sent += batch.creates.length + batch.patches.length
    onProgress?.(sent, total)
  }

  return { written, failed }
}
