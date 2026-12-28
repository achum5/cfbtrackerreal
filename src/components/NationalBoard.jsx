import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card, EmptyState, TeamLogo } from './ui'
import { getTeam } from '../data/teamRegistry'

const PAGE = 100
const OFFERS_SHOWN = 6

export const BOARD_FILTERS = [
  { value: 'all', label: 'All', test: () => true },
  { value: 'open', label: 'Uncommitted', test: (r) => r.landedTid == null && !r.landedText },
  { value: 'signed', label: 'Committed', test: (r) => r.landedTid != null || !!r.landedText },
  { value: 'mine', label: 'On my board', test: (r) => r.onMyBoard },
]

/** One class's (or every class's) National Board. `rows` come from nationalBoardRows. */
export default function NationalBoard({ rows, total, showYear, teams, pathPrefix, onEdit }) {
  const [shown, setShown] = useState(PAGE)
  const schoolName = (tid) => getTeam(teams, tid)?.teamName || getTeam(teams, tid)?.name || 'Unknown school'

  if (!total) {
    return (
      <Card>
        <EmptyState
          title="No recruits on the National Board yet"
          message="Follow any recruits in the country, like the top 100: who has offered them, where they sign, and how their careers turn out. Anyone already on your Targets board is linked, not added twice."
          action={onEdit ? <Button onClick={onEdit}>Add recruits</Button> : null}
        />
      </Card>
    )
  }
  if (!rows.length) {
    return <Card><EmptyState title="No recruits match these filters" /></Card>
  }

  const offers = (row) => {
    if (!row.offers.length) return <span className="text-txt-muted">—</span>
    const names = row.offers.map((o) => (typeof o === 'number' ? schoolName(o) : o))
    const logos = row.offers.filter((o) => typeof o === 'number').slice(0, OFFERS_SHOWN)
    const more = row.offers.length - logos.length
    return (
      <span className="inline-flex items-center gap-1" title={names.join(', ')}>
        {logos.map((tid) => <TeamLogo key={tid} tid={tid} teams={teams} size="sm" alt={schoolName(tid)} />)}
        {more > 0 && <span className="text-xs text-txt-tertiary tabular-nums whitespace-nowrap">{logos.length ? `+${more}` : names.join(', ')}</span>}
      </span>
    )
  }

  const landed = (row) => {
    if (row.landedTid != null) {
      return (
        <span className="inline-flex items-center gap-2 min-w-0">
          <TeamLogo tid={row.landedTid} teams={teams} size="sm" alt="" />
          <span className="truncate text-txt-primary">{schoolName(row.landedTid)}</span>
        </span>
      )
    }
    return <span className="text-txt-tertiary">{row.landedText || 'Uncommitted'}</span>
  }

  const career = ({ career: c }) => {
    if (c.stage === 'open') return <span className="text-txt-muted">—</span>
    // The first stop is the Committed column; only say where he went after it.
    const moves = c.path.slice(1).map(schoolName)
    const detail = [moves.length ? `Moved to ${moves.join(', then ')}` : '', ...c.honors].filter(Boolean).join(' · ')
    return (
      <span className="block min-w-0">
        <span className="block text-txt-primary">{c.text}</span>
        {detail && <span className="block text-xs text-txt-tertiary">{detail}</span>}
      </span>
    )
  }

  const visible = rows.slice(0, shown)
  return (
    <Card className="overflow-hidden" padding="none">
      <table className="w-full text-sm">
        <thead className="hidden md:table-header-group">
          <tr className="text-left text-xs text-txt-tertiary border-b border-surface-4">
            <th className="font-medium py-2.5 pl-5 pr-3 w-16">Rank</th>
            <th className="font-medium py-2.5 px-3">Recruit</th>
            <th className="font-medium py-2.5 px-3">Offers</th>
            <th className="font-medium py-2.5 px-3">Committed to</th>
            <th className="font-medium py-2.5 pl-3 pr-5">Career</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-surface-4">
          {visible.map((row) => (
            <tr key={`${row.year}-${row.pid ?? row.name}`} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 px-4 py-3 md:table-row md:p-0">
              <td className="font-semibold tabular-nums text-txt-secondary md:py-3 md:pl-5 md:pr-3">{row.nationalRank ?? '—'}</td>
              <td className="min-w-0 md:py-3 md:px-3">
                <span className="flex items-center gap-2 flex-wrap">
                  {row.player
                    ? <Link to={`${pathPrefix}/player/${row.player.pid}`} className="font-semibold text-txt-primary hover:underline">{row.name}</Link>
                    : <span className="font-semibold text-txt-primary">{row.name}</span>}
                  {row.onMyBoard && <span className="text-xs text-txt-secondary border border-surface-5 rounded px-1.5 py-0.5 leading-none">On my board</span>}
                </span>
                <span className="block text-xs text-txt-tertiary mt-0.5">
                  {[row.position, row.stars ? `${row.stars}-star` : '', showYear ? `Class of ${row.year}` : ''].filter(Boolean).join(' · ')}
                </span>
              </td>
              {[['Offers', offers], ['Committed to', landed], ['Career', career]].map(([label, cell], i) => (
                <td key={label} className={`col-start-2 flex items-baseline gap-2 mt-1.5 min-w-0 md:table-cell md:mt-0 md:py-3 ${i === 2 ? 'md:pl-3 md:pr-5' : 'md:px-3'} ${i !== 1 && ((i === 0 && !row.offers.length) || (i === 2 && row.career.stage === 'open')) ? 'hidden' : ''}`}>
                  <span className="md:hidden w-24 flex-shrink-0 text-xs text-txt-tertiary">{label}</span>
                  {cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > shown && (
        <div className="p-4 text-center border-t border-surface-4">
          <Button variant="secondary" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more</Button>
        </div>
      )}
    </Card>
  )
}
