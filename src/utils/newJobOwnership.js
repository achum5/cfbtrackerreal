// Whose answer is the dynasty-level `newJobData`?
//
// It's the OWNER's answer, the one that moves the dynasty's own team at the
// season flip. A shared-league member's answer lives uid-keyed in
// newJobDataByUser instead and only moves that member's team slot.
//
// The Dashboard treats you as the owner when the dynasty has no owner id
// (free dynasties created before Oct 16 2026 were saved without one), so the
// flip must too. Requiring an id match there silently dropped those owners'
// accepted jobs: they said yes, advanced, and stayed at their old school.
export function ownerNewJobData(dynasty) {
  const jobData = dynasty?.newJobData
  if (!jobData) return null
  if (jobData.uid == null || !dynasty.userId || jobData.uid === dynasty.userId) return jobData
  return null
}
