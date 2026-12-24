const gamesIn = (record) => (Number(record?.wins) || 0) + (Number(record?.losses) || 0)

/**
 * Whether entered standings (one conference's rows, each with its `rank`) cover
 * more games than the app has for those teams. Then an order worked out from the
 * logged games would be wrong, and the saved rank is the one to show.
 */
export function savedStandingsAreFuller(rows, loggedRecordOf) {
  const saved = (rows || []).filter(row => row?.rank != null)
  const total = (recordOf) => saved.reduce((sum, row) => sum + gamesIn(recordOf(row)), 0)
  return total(row => row) > total(loggedRecordOf)
}

/** Entered records have no conference part, so 0-0 there means "not known". */
export function isConfRecordUnknown(record, loggedRecord) {
  return !record?.confWins && !record?.confLosses && gamesIn(record) > gamesIn(loggedRecord)
}
