import { useMemo } from 'react'
import { createPortal } from 'react-dom'
import { useDynasty } from '../context/DynastyContext'
import SheetModalHeader from './ui/SheetModalHeader'
import LocalDataEntry from './ui/LocalDataEntry'
import { buildAIPrompt } from '../utils/aiPrompt'
import { splitTsv } from '../utils/tsvParse'
import { removedByHand, requireImportRows } from '../utils/importRows'
import { getCurrentTeamTid } from '../data/teamRegistry'
import { BOARD_COLUMNS, boardRowCells, nationalBoardRows, parseBoardRows } from '../utils/nationalBoard'

// Fills one class's National Board (utils/nationalBoard.js) with the same
// Copy Prompt → AI → Paste → grid flow every other recruiting screen uses.

const COLUMN_OPTIONS = { Stars: ['5', '4', '3', '2', '1'] }

const INSTRUCTIONS = `Screenshot the national recruiting list in your game, or a single recruit's page to get the schools that have offered him. Upload the screenshots with the copied prompt to the AI you use, then paste its reply below.

Add as many recruits as you like, a few at a time if that's easier. Recruits already on the board stay when a new paste leaves them out, and a blank cell keeps what you had. Type Uncommitted under Committed To if a recruit backs out.`

export default function NationalBoardModal({ isOpen, onClose, onSave, year, allowNone = false }) {
  const { currentDynasty } = useDynasty()

  const saved = currentDynasty?.nationalCommitsByYear?.[year]
  const initialText = useMemo(
    () => (isOpen ? nationalBoardRows(currentDynasty, year, getCurrentTeamTid(currentDynasty)) : [])
      .map((r) => boardRowCells(r, currentDynasty).join('\t')).join('\n'),
    // Built once per opening: the grid is being edited while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isOpen, currentDynasty?.id, year],
  )

  const aiPrompt = useMemo(() => buildAIPrompt({
    title: `${year ? `${year} ` : ''}National Recruiting Board`,
    structure: `Output ONE line per recruit in the screenshots, whichever school he is linked to. Each line is SELF-DESCRIBING — it carries the recruit's own name — so there is NO pre-filled column to line up against and NO fixed row order.

This is a league-wide watch list, not the user's own recruiting class. Include every recruit shown.

═══════════════════════════════════════════════════════════
CRITICAL RULES — read before anything else
═══════════════════════════════════════════════════════════
1. Each line has EXACTLY 6 tab-separated fields: Recruit<TAB>Pos<TAB>Stars<TAB>Rank<TAB>Offers<TAB>Committed To.
2. NO header row. NO blank lines. NO commentary, totals, or labels INSIDE the data.
3. Recruit: the full player name exactly as it should appear. List each recruit once, even if he is in two screenshots.
4. Pos: the position abbreviation in caps (QB, HB, WR, TE, OT, DT, EDGE, LB, CB, S, K, P …). Blank if not shown.
5. Stars: a single digit 1-5 — no "★", no "5-star", no decimals. Blank if not shown.
6. Rank: his NATIONAL rank as a bare number — no "#". Not his state or position rank. Blank if not shown.
7. Offers: every school shown as having offered him a scholarship, separated by commas (e.g. "Alabama, Ohio State, Texas"). Schools that are only on his list of top schools, with no offer marked, do not count. Blank if offers aren't shown.
8. Committed To: the school name as shown (e.g. "Alabama", "Ohio State"). Blank if he hasn't committed.
9. Every line still has all 5 tabs even when a field is blank.

═══════════════════════════════════════════════════════════
REQUIRED OUTPUT FORMAT
═══════════════════════════════════════════════════════════
<Recruit>\\t<Pos>\\t<Stars>\\t<Rank>\\t<Offers>\\t<Committed To>
<Recruit>\\t<Pos>\\t<Stars>\\t<Rank>\\t<Offers>\\t<Committed To>
…one line per recruit shown

(Each \\t represents a LITERAL TAB character — use actual tabs, not the text "\\t".)

═══════════════════════════════════════════════════════════
FINAL CHECK before you send
═══════════════════════════════════════════════════════════
[ ] Every line has exactly 6 tab-separated fields (five tabs)
[ ] Stars and Rank are bare numbers, or blank
[ ] Offers are separated by commas, never by tabs
[ ] Positions are caps abbreviations
[ ] No header row and no commentary INSIDE the data`,
    includeTeamMap: true,
    dynastyTeams: currentDynasty?.teams,
  }), [year, currentDynasty?.teams])

  if (!isOpen) return null

  const handleImport = async (text, meta) => {
    const removedNames = removedByHand(meta).map((r) => r.seed[0])
    const rows = parseBoardRows(splitTsv(text), saved)
    if (!removedNames.length) requireImportRows(rows)
    await onSave(rows, { year, removedNames })
    onClose()
  }

  // Saving an empty list is what marks the task done in a year with nothing
  // worth tracking. Import is disabled on an empty grid, so that path needs
  // its own control rather than an empty paste.
  const markNone = async () => {
    await onSave([], { year })
    onClose()
  }

  return createPortal(
    <div
      className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-black bg-opacity-50 flex items-center justify-center z-[9999] py-8 px-4 sm:p-4"
      style={{ margin: 0 }}
      onMouseDown={onClose}
    >
      <div
        className="card-elevated w-full max-h-[calc(100dvh-4rem)] flex flex-col overflow-hidden sm:max-w-[960px] sm:h-auto"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <SheetModalHeader eyebrow="Recruiting" title={`${year} National Board`} onClose={onClose} />
        <div className="flex-1 flex flex-col overflow-hidden p-4 sm:p-6">
          <LocalDataEntry
            aiPrompt={aiPrompt}
            onImport={handleImport}
            onCancel={onClose}
            importLabel="Save National Board"
            instructions={INSTRUCTIONS}
            columns={BOARD_COLUMNS}
            columnOptions={COLUMN_OPTIONS}
            initialText={initialText}
          >
            {/* Finishes the Signing Day to-do. Only while nothing is tracked yet:
                an empty save clears the board. */}
            {allowNone && !saved?.length ? (
              <div className="flex-shrink-0 text-center">
                <button
                  type="button"
                  onClick={markNone}
                  className="text-xs text-txt-tertiary hover:text-txt-secondary transition"
                >
                  Not tracking anyone this year
                </button>
              </div>
            ) : null}
          </LocalDataEntry>
        </div>
      </div>
    </div>,
    document.body,
  )
}
