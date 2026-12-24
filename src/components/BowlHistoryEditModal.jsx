import { useState, useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { useDynasty, GAME_TYPES } from '../context/DynastyContext'
import { getContrastTextColor, getModalColors } from '../utils/colorUtils'
import { bowlLogos, getAllBowlNames } from '../data/bowlLogos'
import { bowlHistoryRows, newBowlRow, buildBowlHistoryChanges } from '../utils/bowlHistoryEdit'
import { useToast } from './ui/Toast'

const ROUND_LABELS = {
  [GAME_TYPES.CFP_QUARTERFINAL]: 'CFP Quarterfinal',
  [GAME_TYPES.CFP_SEMIFINAL]: 'CFP Semifinal',
}

export default function BowlHistoryEditModal({ isOpen, onClose, teamColors }) {
  const { currentDynasty, saveGameSetChanges } = useDynasty()
  const { toast } = useToast()
  const [selectedYear, setSelectedYear] = useState(null)
  const [rows, setRows] = useState({}) // { [row key]: row } — see bowlHistoryRows
  const [openedRows, setOpenedRows] = useState({})
  const [saving, setSaving] = useState(false)
  const [hasChanges, setHasChanges] = useState(false)

  const modalColors = useMemo(() => getModalColors(teamColors), [teamColors])
  const primaryText = getContrastTextColor(teamColors?.primary || '#1f2937')

  // Get all years from dynasty
  const startYear = currentDynasty?.startYear || currentDynasty?.currentYear
  const currentYear = currentDynasty?.currentYear
  const allYears = []
  for (let year = currentYear; year >= startYear; year--) {
    allYears.push(year)
  }

  // Reset and load all bowl game data when modal opens
  useEffect(() => {
    if (isOpen && currentDynasty) {
      const loaded = bowlHistoryRows(currentDynasty)
      setRows(loaded)
      setOpenedRows(loaded)
      setSelectedYear(currentYear)
      setHasChanges(false)
    }
  }, [isOpen, currentDynasty?.id])

  const handleGameChange = (row, field, value) => {
    setRows(prev => ({ ...prev, [row.key]: { ...row, [field]: value } }))
    setHasChanges(true)
  }

  const handleSave = async () => {
    const { gamesToSet, gameIdsToDelete, games, problems } = buildBowlHistoryChanges(currentDynasty, rows, openedRows)
    if (problems.length > 0) {
      const more = problems.length > 3 ? ` And ${problems.length - 3} more.` : ''
      toast.error(`Nothing was saved. ${problems.slice(0, 3).join(' ')}${more}`)
      return
    }
    if (gamesToSet.length === 0 && gameIdsToDelete.length === 0) {
      onClose()
      return
    }
    setSaving(true)
    try {
      await saveGameSetChanges(currentDynasty.id, { gamesToSet, gameIdsToDelete, localGamesArray: games })
      setHasChanges(false)
      onClose()
    } catch (error) {
      console.error('Error saving bowl games:', error)
      toast.error('Failed to save bowl games. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  if (!isOpen) return null

  const hasRowData = (row) => !!(row.team1 || row.team2 || row.team1Score !== '' || row.team2Score !== '')
  const filledRows = Object.values(rows).filter(hasRowData)
  const yearsWithGames = new Set(filledRows.filter(row => row.team1 || row.team2).map(row => row.year))
  const filledThisYear = filledRows.filter(row => row.year === selectedYear)

  // Every bowl has a row, or one per game when a season holds two at that bowl.
  const rowsForBowl = (bowlName) => {
    const found = Object.values(rows).filter(row => row.year === selectedYear && row.bowlName === bowlName)
    return found.length > 0 ? found : [newBowlRow(selectedYear, bowlName)]
  }

  // Sort: bowls with data first, then alphabetically
  const visibleRows = getAllBowlNames().flatMap(rowsForBowl)
    .sort((a, b) => (hasRowData(b) - hasRowData(a)) || a.bowlName.localeCompare(b.bowlName))

  return createPortal(
    <div
      className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-black bg-opacity-70 flex items-center justify-center z-[9999] p-4"
      style={{ margin: 0 }}
      onMouseDown={onClose}
    >
      <div
        className="rounded-xl w-full max-w-4xl max-h-[90dvh] overflow-hidden shadow-2xl flex flex-col border"
        style={{ backgroundColor: modalColors.background, borderColor: modalColors.border }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 flex flex-shrink-0 items-center justify-between" style={{ backgroundColor: modalColors.headerBg }}>
          <h2 className="text-xl font-bold" style={{ color: modalColors.text }}>
            Edit Bowl History
          </h2>
          <button aria-label="Close"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-white/10 transition-colors"
            style={{ color: modalColors.text }}
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Year Tabs */}
        {/* flex-shrink-0: in the height-capped column the list below took all
            the space and squeezed this row to a few pixels — the years were
            unreadable and only their green dots showed. */}
        <div className="flex flex-shrink-0 overflow-x-auto border-b" style={{ borderColor: modalColors.border, backgroundColor: modalColors.headerBg }}>
          {allYears.map(year => {
            const yearHasGames = yearsWithGames.has(year)
            return (
              <button
                key={year}
                onClick={() => setSelectedYear(year)}
                className={`px-4 py-3 font-semibold whitespace-nowrap transition-colors relative ${
                  selectedYear === year ? '' : 'hover:text-txt-secondary'
                }`}
                style={{
                  color: selectedYear === year ? modalColors.text : modalColors.textMuted
                }}
              >
                {year}
                {/* Underline marks the selected year, like every other tab
                    strip (was a solid team-color block). */}
                {selectedYear === year && (
                  <span aria-hidden="true" className="absolute left-3 right-3 bottom-0 h-[2px]" style={{ backgroundColor: modalColors.text }} />
                )}
                {yearHasGames && selectedYear !== year && (
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-green-500" />
                )}
              </button>
            )
          })}
        </div>

        {/* Bowl Games List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {visibleRows.map(game => {
            const { bowlName } = game
            const logo = bowlLogos[bowlName]
            const hasData = hasRowData(game)

            return (
              <div
                key={game.key}
                className="rounded-lg border p-3"
                style={{
                  backgroundColor: hasData ? modalColors.inputBg : 'transparent',
                  borderColor: hasData ? modalColors.accent : modalColors.inputBorder
                }}
              >
                {/* Phones: logo + bowl name on one line, the matchup inputs on
                    the next (one row ran ~420px wide and pushed Team 2 off
                    screen, squeezing the name to nothing). From sm it's one row. */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2">
                  {/* Bowl Logo */}
                  <div className="w-10 h-10 rounded-lg flex-shrink-0 flex items-center justify-center bg-white border border-surface-5" style={{ padding: '2px' }}>
                    {logo ? (
                      <img src={logo} alt="" className="w-full h-full object-contain" />
                    ) : (
                      <span className="text-[10px] font-semibold text-txt-tertiary">Bowl</span>
                    )}
                  </div>

                  {/* Bowl Name */}
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-sm truncate" style={{ color: modalColors.text }}>{bowlName}</div>
                    {ROUND_LABELS[game.gameType] && (
                      <div className="text-xs truncate" style={{ color: modalColors.textMuted }}>{ROUND_LABELS[game.gameType]}</div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto">
                  {/* Team 1 */}
                  <input
                    type="text"
                    value={game.team1}
                    onChange={(e) => handleGameChange(game, 'team1', e.target.value.toUpperCase())}
                    placeholder="Team 1"
                    className="flex-1 min-w-0 sm:flex-none sm:w-20 px-2 py-1.5 text-sm font-semibold border rounded text-center uppercase"
                    style={{ backgroundColor: modalColors.inputBg, color: modalColors.text, borderColor: modalColors.inputBorder }}
                  />

                  {/* Score 1 */}
                  <input
                    type="number"
                    value={game.team1Score}
                    onChange={(e) => handleGameChange(game, 'team1Score', e.target.value)}
                    placeholder="0"
                    className="w-14 px-2 py-1.5 text-sm font-bold border rounded text-center"
                    style={{ backgroundColor: modalColors.inputBg, color: modalColors.text, borderColor: modalColors.inputBorder }}
                  />

                  <span className="font-bold" style={{ color: modalColors.textMuted }}>-</span>

                  {/* Score 2 */}
                  <input
                    type="number"
                    value={game.team2Score}
                    onChange={(e) => handleGameChange(game, 'team2Score', e.target.value)}
                    placeholder="0"
                    className="w-14 px-2 py-1.5 text-sm font-bold border rounded text-center"
                    style={{ backgroundColor: modalColors.inputBg, color: modalColors.text, borderColor: modalColors.inputBorder }}
                  />

                  {/* Team 2 */}
                  <input
                    type="text"
                    value={game.team2}
                    onChange={(e) => handleGameChange(game, 'team2', e.target.value.toUpperCase())}
                    placeholder="Team 2"
                    className="flex-1 min-w-0 sm:flex-none sm:w-20 px-2 py-1.5 text-sm font-semibold border rounded text-center uppercase"
                    style={{ backgroundColor: modalColors.inputBg, color: modalColors.text, borderColor: modalColors.inputBorder }}
                  />
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Footer */}
        <div className="p-4 border-t flex flex-wrap items-center justify-between gap-x-4 gap-y-3" style={{ borderColor: modalColors.border }}>
          <div className="text-sm" style={{ color: modalColors.textMuted }}>
            {filledThisYear.length} bowl game{filledThisYear.length !== 1 ? 's' : ''} for {selectedYear}
          </div>
          <div className="flex items-center gap-3">
            <button onClick={onClose} className="btn-refined">
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving || !hasChanges}
              className="btn-refined btn-refined--solid whitespace-nowrap"
            >
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  ,
  document.body
  )
}
