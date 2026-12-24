import { useState, useEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { useDynasty, getTrainingResults, isPlayerOnRoster } from '../context/DynastyContext'
import { getCurrentTeamTid } from '../data/teamRegistry'
import { useAuth } from '../context/AuthContext'
import { useToast } from './ui/Toast'
import { useConfirm } from './ui/ConfirmDialog'
import SheetModalHeader from './ui/SheetModalHeader'
import SheetModalAIHero from './ui/SheetModalAIHero'
import SheetManualEntry from './ui/SheetManualEntry'
import SheetModalFooter from './ui/SheetModalFooter'
import AuthErrorModal from './AuthErrorModal'
import { useAuthErrorHandler } from '../hooks/useAuthErrorHandler'
import {
  createTrainingResultsSheet,
  readTrainingResultsFromSheet,
  parseTrainingResultsLocal,
  TRAINING_DEV_TRAITS,
  deleteGoogleSheet,
  getSheetEmbedUrl,
  sheetExists
} from '../services/sheetsService'
import { getModalColors } from '../utils/colorUtils'
import { buildAIPrompt, NIL_FIELD_HINT } from '../utils/aiPrompt'
import { getSortableLastName } from '../utils/playerNames'
import { buildAttributesStructure } from '../utils/attributeEntry'
import { arePlayerAttributesEnabled } from '../editions'
import AttributePasteGrid from './AttributePasteGrid'
import LocalDataEntry from './ui/LocalDataEntry'
import { normalizePlayerName } from '../utils/playerMatching'
import { ALL_ARCHETYPES, archetypePromptBlock } from '../data/rosterOptions'
import { getPlayerNil } from '../data/playerNilModel'
import { splitTsv } from '../utils/tsvParse'
import { removedByHand, requireImportRows, splitByTeam } from '../utils/importRows'
import SheetLoadingHint from './SheetLoadingHint'

// Grid columns, in the exact order parseTrainingResultsLocal reads them and
// the Google sheet lays them out. Everything past New OVR was APPENDED rather
// than inserted among the original four, so every stored row and any sheet
// already in a user's Drive keeps its column meanings.
const LOCAL_COLUMNS = ['Player', 'Position', 'Past OVR', 'New OVR', 'Jersey #', 'Dev Trait', 'Archetype', 'NIL']
// Built once — the table is static, and it is long enough that rebuilding it
// per render would be wasted work.
const ARCHETYPES_BY_POSITION_BLOCK = archetypePromptBlock()

const LOCAL_COLUMN_OPTIONS = {
  'Dev Trait': TRAINING_DEV_TRAITS,
  // Every archetype, whatever the row's position: the game hands them out
  // across position lines, and filtering by position hid the correct answer.
  Archetype: ALL_ARCHETYPES,
}

const isMobileDevice = () => {
  if (typeof window === 'undefined') return false
  return window.innerWidth < 768 || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
}

export default function TrainingResultsModal({ isOpen, onClose, onSave, onImportAttributes, currentYear, teamColors, players }) {
  const { currentDynasty, updateDynasty } = useDynasty()
  // CFB 27: offer a "Full attributes" entry mode (local paste of the whole
  // rating set) alongside the Overalls-only Google sheet. Gated on the edition
  // attributes feature; defaults to the existing Overalls flow.
  // Full-attribute entry: edition supports it AND ratings aren't hidden via the
  // "Hide all ratings" league preference. When hidden, this flow is Overalls-only.
  const attributesEnabled = arePlayerAttributesEnabled(currentDynasty)
  const [mode, setMode] = useState('overalls') // 'overalls' | 'attributes'
  // Within Overalls mode, local paste is the DEFAULT; Google is the fallback.
  const [useLocal, setUseLocal] = useState(true)
  const { user } = useAuth()
  const { toast } = useToast()
  const { confirm } = useConfirm()
  const modalColors = useMemo(() => getModalColors(teamColors), [teamColors])
  const [syncing, setSyncing] = useState(false)
  const [deletingSheet, setDeletingSheet] = useState(false)
  const [creatingSheet, setCreatingSheet] = useState(false)
  const [sheetId, setSheetId] = useState(null)
  const [showDeletedNote, setShowDeletedNote] = useState(false)
  const auth = useAuthErrorHandler()
  const [isMobile, setIsMobile] = useState(false)

  const [useEmbedded, setUseEmbedded] = useState(() => {
    return localStorage.getItem('sheetEmbedPreference') === 'true'
  })
  const [highlightSave, setHighlightSave] = useState(false)
  const [regenerating, setRegenerating] = useState(false)

  // Use the EXACT list of players the sheet is built from (passed in via
  // the `players` prop from Dashboard). That list is the combined
  // returning-players + portal-transfers set. Recomputing it here with a
  // simpler filter missed portal transfers, so the AI prompt listed fewer
  // players than the sheet actually contained — causing the AI to skip
  // valid training rows.
  const userRoster = useMemo(() => (
    (players || []).map(p => ({
      name: p.name,
      jerseyNumber: p.jerseyNumber,
      position: p.position,
    }))
  ), [players])

  // The sheet writes its rows in last-name order, so the sheet prompt — whose
  // output is aligned by ROW POSITION — names them in that same order.
  const sheetOrderPlayers = useMemo(
    () => [...userRoster].sort((a, b) =>
      getSortableLastName(a.name).localeCompare(getSortableLastName(b.name))),
    [userRoster],
  )

  const aiPrompt = useMemo(() => buildAIPrompt({
    title: `${currentYear} Training Results`,
    // This roster IS the task's scope, so it also goes in as the closed target
    // set — as a roster block alone it reads as a name-lookup tiebreaker the
    // model may look past, which is how a screen sweep ends up carrying rows
    // for players the task never covered.
    targets: sheetOrderPlayers,
    targetsLabel: 'THE PLAYERS TO ENTER TRAINING RESULTS FOR',
    // No row-order note here: unlike the other pre-filled sheets, every row of
    // this one carries the player's own name and the app matches on it, so the
    // order is presentational only (it mirrors how the sheet reads).
    targetsNote: undefined,
    structure: `EA CFB TRAINING RESULTS SCREEN — HOW TO READ IT
═══════════════════════════════════════════════════════════
The game shows training results ONE POSITION GROUP at a time (QB, RB, WR, TE,
OL, DL, LB, DB, K/P). The user will provide screenshots from ALL groups.
Scan every screenshot before producing your output.

Each screen's columns (left to right):
  RS | Name | Year | Pos | OVR | [attribute columns: SPD ACC AGI COD STR AWR
                                  + position-specific stats like THP/SAC, CTH/CIT, PBK/PBP]

• RS   — redshirt status toggle. IGNORE.
• Name — ABBREVIATED (e.g. "D.Ware", "Q.Merchant", "G.McManus"). Resolve to
         the full name using the player list above.
• Year — class label (JR, SR RS, FR RS, SO RS, etc.). IGNORE.
• Pos  — position abbreviation.
• OVR  — the player's CURRENT overall AFTER training. This is the NEW OVR.
         It appears alongside a green OVR gain delta, e.g. "83 (+2)".
         New OVR = 83 → Column 4. Past OVR = 83 − 2 = 81 → Column 3.
         If NO delta is visible, delta = 0 → Past OVR = New OVR → Column 3.
• Attribute columns — show format "[value] (+[gain])" e.g. "84 (+1)".
         These are individual attribute gains. IGNORE them for OVR purposes.

CRITICAL: OVR column = NEW (post-training) overall = Column 4.
          OVR delta (the green +N) used to derive Past OVR = Column 3.

THE PLAYER CARD ON THE RIGHT — where columns 5 and 6 come from
═══════════════════════════════════════════════════════════
The list on the left shows one row per player; the card on the RIGHT shows the
currently highlighted player in full. Two values live ONLY on that card:

• JERSEY # — the number shown with the player's name on the card. Column 5.
• DEV TRAIT — at the BOTTOM of the card. One of: ${TRAINING_DEV_TRAITS.join(' | ')}.
              Column 6. "Hidden" is a real value, used when the game has not
              revealed the trait yet — it is not a stand-in for "I can't see it".
• ARCHETYPE — the style label beside the position on the card (e.g. "Dual
              Threat", "Speedster"). Column 7. It must be one of the values in
              the ARCHETYPES list further down — ANY of them, whatever the
              player's position.
• NIL — ${NIL_FIELD_HINT} Column 8.

The card shows ONE player at a time, so these four are filled in only for the
players whose card the user actually captured. That is expected: leave columns
5 through 8 BLANK for anyone whose card is not in the screenshots, and still
output their row with the OVR columns filled from the list. A blank is correct
and harmless — the app keeps the value it already has. A guess is not.

═══════════════════════════════════════════════════════════

This sheet has ONE tab: "Training Results". The app matches rows by PLAYER NAME — row order does not matter. Output ALL SIX columns for every player in the list above.

═══════════════════════════════════════════════════════════
CRITICAL RULES — read before anything else
═══════════════════════════════════════════════════════════
1. OUTPUT 8 TAB-SEPARATED COLUMNS per row: Player<TAB>Position<TAB>Past OVR<TAB>New OVR<TAB>Jersey #<TAB>Dev Trait<TAB>Archetype<TAB>NIL.
2. ONE ROW PER PLAYER in the player list above. Include every one of them, even if their OVR is unknown. That list has ALREADY been filtered to exclude incoming HS recruits — they do NOT receive training results. If a name appears in EA's training screenshots but is NOT in the list above, DO NOT output a row for them.
3. Column 1 (Player) MUST use the FULL name from the list above — never abbreviated ("A. Guess"). EA CFB screenshots show abbreviated names; match them to full names using that list.
4. Column 2 (Position) MUST match the listed position string exactly (QB, HB, WR, TE, LT, LG, C, RG, RT, LEDG, REDG, DT, SAM, MIKE, WILL, CB, FS, SS, K, P).
5. Column 3 (Past OVR) = New OVR − OVR delta. The OVR column in the screenshot shows the post-training overall alongside a green gain. Example: OVR reads "83 (+2)" → New OVR = 83, Past OVR = 83 − 2 = 81. When no delta is shown (player's overall did not change), delta = 0, so Past OVR = New OVR. Leave BLANK only when the player does not appear in any screenshot or video at all.
6. Column 4 (New OVR) = the OVR number shown in the training results screenshot for this player. Integer 40–99. Leave BLANK only if the player does not appear on any screenshot.
7. Column 5 (Jersey #) = the number on the RIGHT-HAND PLAYER CARD. Integer 0–99, no "#". BLANK when that player's card is not shown.
8. Column 6 (Dev Trait) = the trait at the BOTTOM of the RIGHT-HAND PLAYER CARD. EXACTLY one of: ${TRAINING_DEV_TRAITS.join(' | ')} — Title Case, no other wording. BLANK when that player's card is not shown.
9. Column 7 (Archetype) = the style label on the RIGHT-HAND PLAYER CARD. It must appear somewhere in the ARCHETYPES section below — any row of it, regardless of the player's position. BLANK when that player's card is not shown.
10. Column 8 (NIL) = ${NIL_FIELD_HINT}
11. NO header row INSIDE the data. NO commentary INSIDE the data. NO blank lines between rows. Each row has exactly 7 tab characters, INCLUDING rows whose last columns are blank — a row ending in four blanks still ends with four trailing tabs.
12. INTEGERS only in columns 3, 4, 5 and 8. No decimals, no commas, no quotes, no units, no "+/-" signs, no color coding.
13. NEVER GUESS. If a player does not appear in any of the screenshots provided, leave columns 3 and 4 blank for that player. If their player card is not shown, leave columns 5 through 8 blank. Blanks are expected in this sheet and cost nothing.

═══════════════════════════════════════════════════════════
ARCHETYPES — the values column 7 may take
═══════════════════════════════════════════════════════════
${ARCHETYPES_BY_POSITION_BLOCK}

The grouping above is for reading convenience only — it is NOT a restriction.
The game hands out archetypes across position lines, so a tight end whose card
reads "Physical Route Runner" is a real player, not a misread. Record what the
card says, from ANY row of that list. Leave column 7 blank only when the card
is not shown, or when its label appears nowhere in the list at all.

═══════════════════════════════════════════════════════════
REQUIRED OUTPUT FORMAT — a single fenced TSV block, no other prose
═══════════════════════════════════════════════════════════
\`\`\`tsv
Alex Guess	QB	87	90	12	Elite	Dual Threat	250000
Jaylen Miller	HB	80	82	28	Normal	Contact Seeker	90000
Devin Hollis	WR	74	76				
Marcus Porter	WR						
...
\`\`\`

(Column 3 = New OVR − OVR delta; when no delta shown, delta = 0 so Past OVR = New OVR.
 Column 4 blank only if the player does not appear in any screenshot or video.
 Columns 5 through 8 blank whenever that player's right-hand card was not
 captured — note the trailing tabs on those rows, which hold the empty
 columns open.)

═══════════════════════════════════════════════════════════
FINAL CHECK before you send
═══════════════════════════════════════════════════════════
[ ] Row count equals the number of players in the list above
[ ] Every row has exactly 7 tab characters (8 columns), trailing tabs included
[ ] Column 1 names match the FULL names in the list above (no initials)
[ ] Column 2 positions use canonical abbreviations
[ ] Column 3 (Past OVR): integer 40–99, computed as New OVR − OVR delta (use 0 when no delta shown → Past OVR = New OVR); blank only when player absent from all screenshots
[ ] Column 4 (New OVR): integer 40–99 for every player visible in any screenshot or video; blank only for players absent from all screenshots
[ ] Column 5 (Jersey #): integer 0–99 from the right-hand card, or blank
[ ] Column 6 (Dev Trait): exactly one of ${TRAINING_DEV_TRAITS.join(', ')}, or blank
[ ] Column 7 (Archetype): appears somewhere in the ARCHETYPES section, or blank
[ ] Column 8 (NIL): digits only — no $, no commas, no "K"/"M" — or blank
[ ] No header row, no prose INSIDE the data, no commas, no +/- signs
[ ] Output wrapped in a single \`\`\`tsv ... \`\`\` fence`,
    includeTeamMap: false,
  }), [currentYear, sheetOrderPlayers])

  // Pre-fill the local (Overalls) grid with this team's already-saved training
  // results for the year so the modal opens ready to edit. The parser reads
  // row[0]=Player, row[1]=Position, row[2]=Past OVR, row[3]=New OVR,
  // row[4]=Jersey #, row[5]=Dev Trait, row[6]=Archetype, row[7]=NIL, and
  // requires a name + a valid New OVR (40–99), so we emit only saved rows that
  // satisfy that. The four appended fields fall back to what the app already
  // has for the player — the same values the Google sheet pre-fills — so the
  // two paths open on the same contents.
  // Round-trip safe: re-importing unchanged re-stores the same results.
  const initialText = useMemo(() => {
    const teamTid = getCurrentTeamTid(currentDynasty)
    const saved = splitByTeam(getTrainingResults(currentDynasty, teamTid, currentYear), currentDynasty?.players, {
      onTeam: (p) => isPlayerOnRoster(p, teamTid, currentYear, currentDynasty), year: currentYear,
    }).own
    const byName = new Map(
      (players || []).filter(p => p?.name).map(p => [normalizePlayerName(p.name), p]),
    )
    return saved
      .filter(r => r?.playerName && Number(r?.newOverall) >= 40 && Number(r?.newOverall) <= 99)
      .map(r => {
        const past = (r.pastOverall != null && r.pastOverall !== '') ? String(r.pastOverall) : ''
        const p = byName.get(normalizePlayerName(r.playerName))
        const jerseyRaw = r.jerseyNumber ?? p?.jerseyNumber
        const jersey = (jerseyRaw != null && jerseyRaw !== '') ? String(jerseyRaw) : ''
        const dev = r.devTrait || p?.devTrait || ''
        const arch = r.archetype || p?.archetype || ''
        const nilRaw = r.nil ?? (p ? getPlayerNil(p, currentYear) : null)
        const nil = nilRaw != null ? String(nilRaw) : ''
        return `${r.playerName}\t${r.position || ''}\t${past}\t${r.newOverall}\t${jersey}\t${dev}\t${arch}\t${nil}`
      })
      .join('\n')
  }, [currentDynasty, currentYear, players])

  // Full-attributes prompt — the AI emits each player's complete rating set in
  // one cell, plus Position + OVR. Used by the local paste grid.
  const attributesPrompt = useMemo(() => buildAIPrompt({
    title: `${currentYear} Training Results — Full Attributes`,
    targets: userRoster,
    targetsLabel: 'THE PLAYERS TO ENTER ATTRIBUTES FOR',
    structure: buildAttributesStructure('training'),
    includeTeamMap: false,
  }), [currentYear, userRoster])

  // Ref to prevent concurrent sheet creation (state updates are async, refs are immediate)
  const creatingSheetRef = useRef(false)
  // Single-attempt guard: a failed creation must not auto-retry (that loop
  // spam-created sheets). One attempt per modal-open; an explicit retry bumps
  // auth.retryCount, which re-arms exactly one more attempt.
  const creationAttemptedRef = useRef(false)
  const lastRetryCountRef = useRef(auth.retryCount)

  useEffect(() => {
    setIsMobile(isMobileDevice())
    const handleResize = () => setIsMobile(isMobileDevice())
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  // Highlight save button when user returns to the window
  useEffect(() => {
    if (!isOpen || !sheetId || useEmbedded) return

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setHighlightSave(true)
        setTimeout(() => setHighlightSave(false), 5000)
      }
    }

    const handleFocus = () => {
      setHighlightSave(true)
      setTimeout(() => setHighlightSave(false), 5000)
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('focus', handleFocus)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('focus', handleFocus)
    }
  }, [isOpen, sheetId, useEmbedded])

  // Create training results sheet when modal opens
  useEffect(() => {
    // An explicit retry (Refresh after re-auth, or Regenerate) re-arms one attempt.
    if (auth.retryCount !== lastRetryCountRef.current) {
      lastRetryCountRef.current = auth.retryCount
      creationAttemptedRef.current = false
    }
    const createSheet = async () => {
      // Don't create a Google Sheet while the local paste path is active.
      if (isOpen && !useLocal && user && mode === 'overalls' && !sheetId && !creatingSheet && !creatingSheetRef.current && !showDeletedNote && !creationAttemptedRef.current) {
        // Mark attempted before the first await so a failure can't loop back in.
        creationAttemptedRef.current = true
        // Set ref immediately to prevent concurrent calls (state updates are async)
        creatingSheetRef.current = true
        setCreatingSheet(true)
        try {
          // Check if we have an existing sheet for this year
          const existingSheetId = currentDynasty?.trainingResultsSheetId
          if (existingSheetId) {
            const stillExists = await sheetExists(existingSheetId)
            if (stillExists) {
              setSheetId(existingSheetId)
              return
            }
            await updateDynasty(currentDynasty.id, { trainingResultsSheetId: null })
            // stale sheet (trashed in Drive); fall through to regenerate
          }

          const sheetInfo = await createTrainingResultsSheet(
            currentDynasty?.teamName || 'Dynasty',
            currentYear,
            players || []
          )
          setSheetId(sheetInfo.spreadsheetId)

          // Save sheet ID to dynasty
          await updateDynasty(currentDynasty.id, {
            trainingResultsSheetId: sheetInfo.spreadsheetId
          })
        } catch (error) {
          console.error('Failed to create training results sheet:', error)
          if (!auth.handleError(error)) toast.error(auth.describeError(error, 'create the sheet'))
        } finally {
          setCreatingSheet(false)
          creatingSheetRef.current = false
        }
      }
    }

    createSheet()
  }, [isOpen, useLocal, user, mode, sheetId, currentDynasty?.id, auth.retryCount, showDeletedNote, players, currentYear])

  // Reset state when modal closes
  useEffect(() => {
    if (!isOpen) {
      setShowDeletedNote(false)
      creatingSheetRef.current = false
      creationAttemptedRef.current = false
      setUseLocal(true)
    }
  }, [isOpen])

  // Local paste import: the Training Results AI prompt already emits the full
  // self-describing 8-column rows, matched by name — so parseTrainingResultsLocal
  // returns the SAME shape the Google reader does and onSave applies unchanged.
  const handleLocalImport = async (text, meta) => {
    const results = requireImportRows(parseTrainingResultsLocal(splitTsv(text)))
    await onSave(results, { removedNames: removedByHand(meta).map((r) => r.seed[0]) })
    onClose()
  }

  const handleSyncFromSheet = async () => {
    if (!sheetId) return

    setSyncing(true)
    try {
      const trainingResults = await readTrainingResultsFromSheet(sheetId, (currentDynasty?.teams || currentDynasty?.customTeams))
      await onSave(trainingResults)
      onClose()
    } catch (error) {
      console.error(error)
      if (!auth.handleError(error)) {
        toast.error('Failed to sync from Google Sheets. Make sure data is properly formatted.')
      }
    } finally {
      setSyncing(false)
    }
  }

  const handleSyncAndDelete = async () => {
    if (!sheetId) return

    setDeletingSheet(true)
    try {
      const trainingResults = await readTrainingResultsFromSheet(sheetId, (currentDynasty?.teams || currentDynasty?.customTeams))
      await onSave(trainingResults)

      await deleteGoogleSheet(sheetId)
      await updateDynasty(currentDynasty.id, { trainingResultsSheetId: null })

      setSheetId(null)
      setShowDeletedNote(true)
      setTimeout(() => {
        onClose()
      }, 2500)
    } catch (error) {
      console.error('Error in handleSyncAndDelete:', error)
      if (!auth.handleError(error)) {
        toast.error(`Failed to sync/delete: ${error.message || 'Unknown error'}`)
      }
    } finally {
      setDeletingSheet(false)
    }
  }

  const handleRegenerateSheet = async () => {
    if (!sheetId) return

    const confirmed = await confirm({
      title: 'Regenerate sheet?',
      message: "This will delete your current sheet and create a fresh one. Any unsaved data will be lost.",
      confirmLabel: 'Regenerate',
      variant: 'danger',
    })
    if (!confirmed) return

    setRegenerating(true)
    try {
      await deleteGoogleSheet(sheetId)
      await updateDynasty(currentDynasty.id, { trainingResultsSheetId: null })
      setSheetId(null)
      auth.retry()
    } catch (error) {
      console.error('Failed to regenerate sheet:', error)
      if (!auth.handleError(error)) {
        toast.error('Failed to regenerate sheet. Please try again.')
      }
    } finally {
      setRegenerating(false)
    }
  }

  const handleDeleteSheetOnly = async () => {
    if (!sheetId || !currentDynasty) return
    const ok = await confirm({
      title: 'Delete this training results sheet?',
      message: 'This deletes the Google Sheet without applying any edits. Your dynasty player overalls stay as-is.',
      confirmLabel: 'Delete',
      variant: 'danger',
    })
    if (!ok) return
    setDeletingSheet(true)
    try {
      await deleteGoogleSheet(sheetId)
      await updateDynasty(currentDynasty.id, { trainingResultsSheetId: null })
      setSheetId(null)
      setShowDeletedNote(true)
      setTimeout(() => onClose(), 1800)
    } catch (error) {
      console.error('Failed to delete sheet:', error)
      if (!auth.handleError(error)) {
        toast.error('Failed to delete the sheet. Try again.')
      }
    } finally {
      setDeletingSheet(false)
    }
  }

  const handleClose = () => {
    onClose()
  }

  if (!isOpen) return null

  const embedUrl = sheetId ? getSheetEmbedUrl(sheetId, 'Training Results') : null
  const isLoading = creatingSheet

  return createPortal(
    <div
      className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-black bg-opacity-70 flex items-center justify-center z-[9999] py-8 px-4 sm:p-4"
      style={{ margin: 0 }}
      onMouseDown={handleClose}
    >
      <div
        className={`card-elevated w-full max-h-[calc(100dvh-4rem)] flex flex-col overflow-hidden ${
          useEmbedded
            ? 'sm:w-[95vw] sm:h-[95dvh]'
            : 'sm:max-w-[680px] sm:h-auto'
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <SheetModalHeader eyebrow="Offseason" title="Training Results" onClose={handleClose} />

        <div className="flex-1 flex flex-col overflow-hidden p-4 sm:p-6">
        {attributesEnabled && (
          // flex-shrink-0: this sits in a column flex box whose next child is a
          // tall grid, so without it the toggle is squeezed to a sliver and its
          // labels get clipped in half.
          <div className="mb-3 flex-shrink-0 inline-flex self-start rounded-md border border-surface-5 overflow-hidden text-sm">
            <button
              type="button"
              onClick={() => setMode('overalls')}
              className={`px-3 py-1.5 font-semibold transition-colors ${mode === 'overalls' ? 'bg-surface-3 text-txt-primary' : 'text-txt-secondary hover:bg-surface-2'}`}
            >
              Overalls
            </button>
            <button
              type="button"
              onClick={() => setMode('attributes')}
              className={`px-3 py-1.5 font-semibold transition-colors border-l border-surface-5 ${mode === 'attributes' ? 'bg-surface-3 text-txt-primary' : 'text-txt-secondary hover:bg-surface-2'}`}
            >
              Full Attributes
            </button>
          </div>
        )}
        {mode === 'attributes' ? (
          <AttributePasteGrid
            players={players}
            year={currentYear}
            aiPrompt={attributesPrompt}
            onImport={async (entries) => { await onImportAttributes?.(entries) }}
            onClose={handleClose}
            pastOverallColumn
            hint="Paste the AI reply: one line per player — name, position, OVR, Past OVR (OVR minus the +N shown), jersey #, dev trait, archetype, NIL, then the ratings cell (AWR 88, SPD 90, …)."
          />
        ) : useLocal && !showDeletedNote ? (
          <LocalDataEntry
            aiPrompt={aiPrompt}
            onImport={handleLocalImport}
            onUseGoogle={() => setUseLocal(false)}
            onCancel={handleClose}
            importLabel="Import Training Results"
            columns={LOCAL_COLUMNS}
            columnOptions={LOCAL_COLUMN_OPTIONS}
            initialText={initialText}
          />
        ) : isLoading ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <div
                className="animate-spin w-12 h-12 border-4 rounded-full mx-auto mb-4"
                style={{
                  borderColor: 'var(--text-primary)',
                  borderTopColor: 'transparent'
                }}
              />
              <SheetLoadingHint active={isLoading} />
            </div>
          </div>
        ) : showDeletedNote ? (
          <div className="flex-1 flex items-center justify-center">
            <p className="text-xl font-bold text-txt-primary">Saved</p>
          </div>
        ) : sheetId ? (
          <div className="flex-1 flex flex-col overflow-hidden gap-3">
            <SheetModalAIHero
              tagline="Skip the typing. Let AI fill the training results."
              buttons={[{ label: 'Copy AI Prompt', prompt: aiPrompt }]}
            />
            {isMobile || !useEmbedded ? (
              <SheetManualEntry sheetId={sheetId} />
            ) : (
              <div className="flex-1 flex flex-col overflow-hidden min-h-0 border border-surface-4 rounded-lg">
                <iframe
                  src={embedUrl}
                  className="w-full h-full"
                  title="Training Results Sheet"
                />
              </div>
            )}
            <SheetModalFooter
              syncing={syncing}
              deletingSheet={deletingSheet}
              regenerating={regenerating}
              highlightSave={highlightSave}
              onSaveAndDelete={handleSyncAndDelete}
              onSaveAndKeep={handleSyncFromSheet}
              onDeleteSheetOnly={handleDeleteSheetOnly}
              onRegenerate={handleRegenerateSheet}
              showEmbeddedToggle={!isMobile}
              useEmbedded={useEmbedded}
              onToggleEmbedded={() => { const newValue = !useEmbedded; setUseEmbedded(newValue); localStorage.setItem('sheetEmbedPreference', newValue.toString()); }}
            />
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <p className="text-txt-primary">Failed to create sheet. Please try again.</p>
          </div>
        )}
        </div>
      </div>

      {/* Auth Error Modal */}
      <AuthErrorModal
        isOpen={auth.showAuthError}
        onClose={auth.closeAuthError}
        onRefresh={auth.retry}
        teamColors={teamColors}
      />
    </div>,
    document.body,
  )
}
