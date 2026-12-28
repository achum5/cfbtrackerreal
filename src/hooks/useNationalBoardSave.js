import { useDynasty, getRecruitingCommitments, buildRecruitingCommitmentUpdate } from '../context/DynastyContext'
import { useToast } from '../components/ui/Toast'
import { buildNationalBoardSave } from '../api/nationalBoard'
import { getCurrentTeamAbbr, getCurrentTeamTid } from '../data/teamRegistry'
import { flattenClassCommitments } from '../utils/recruitingScore'

/** Returns save(rows, { year, removedNames }) for a class's National Board. */
export function useNationalBoardSave() {
  const { currentDynasty, updateDynasty, isViewOnly } = useDynasty()
  const { toast } = useToast()

  return async (rows, { year, removedNames = null }) => {
    if (!currentDynasty?.id || isViewOnly) return
    const tid = getCurrentTeamTid(currentDynasty)
    const teamAbbr = getCurrentTeamAbbr(currentDynasty) || currentDynasty.teamName
    const commitments = getRecruitingCommitments(currentDynasty, tid ?? teamAbbr, year)
    const { updates, changedPids, removedPids, committedToUs, unresolved } = buildNationalBoardSave(currentDynasty, rows, {
      year, myTid: tid, myClass: flattenClassCommitments(commitments), removedNames,
    })

    // One of the user's own targets signed with them: he joins their class too.
    if (committedToUs.length && tid) {
      const already = new Set((commitments?.edit || []).map((c) => c.pid))
      Object.assign(updates, buildRecruitingCommitmentUpdate(currentDynasty, {
        tid, teamAbbr, year, bucket: 'edit',
        records: [...(commitments?.edit || []), ...committedToUs.filter((c) => !already.has(c.pid))],
      }))
    }

    if (!changedPids.length && !removedPids.length) delete updates.players
    // The changed-players save only writes; taking a record away needs the full diff.
    await updateDynasty(currentDynasty.id, updates, removedPids.length ? { confirmedRemovals: { pids: removedPids } } : { changedPlayerPids: changedPids })

    if (unresolved > 0) {
      const one = unresolved === 1
      toast.info(`Saved, but ${unresolved} school${one ? " wasn't" : "s weren't"} recognized. Fix the name${one ? '' : 's'} in Edit and import again.`)
    }
  }
}
