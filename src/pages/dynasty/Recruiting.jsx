import { useState, useMemo, useEffect, useRef, lazy, Suspense } from 'react'
import { Link, useParams, useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import { useDynasty, getRecruitingCommitments, buildRecruitingCommitmentUpdate, buildRecruitingCommitmentRemoval, lookupByTeamYear, isPlayerOnRoster } from '../../context/DynastyContext'
import { inferPlayStyle } from '../../utils/scoutGrade'
import { scoutCalibration } from '../../utils/scoutLearning'
import { usePathPrefix } from '../../hooks/usePathPrefix'
import RecruitingCommitmentsModal from '../../components/RecruitingCommitmentsModal'
import RecruitingClassRankModal from '../../components/RecruitingClassRankModal'
import { TEAMS, resolveTid, getCurrentTeamAbbr, getCurrentTeamTid, getTidFromAbbr, getColorsFromTid } from '../../data/teamRegistry'
import { getTeamLogoByTid } from '../../data/teams'
import { getContrastTextColor } from '../../utils/colorUtils'
import { Card, Button, Select, EmptyState } from '../../components/ui'
import Modal from '../../components/ui/Modal'
import { calculateRecruitingClassScore, formatRecruitingClassScore, flattenClassCommitments } from '../../utils/recruitingScore'
import { POSITION_FILTER_OPTIONS, matchesPositionFilter } from '../../utils/recruitFilters'
import TeamPermissionBanner from '../../components/TeamPermissionBanner'
import { partitionRecruitingRows, reconcileRecruitingRows, isOpenTarget, isMyTarget, resolveTargetCommitment, takeBackCommitment, buildCommitmentRecord } from '../../utils/recruitingTargets'
import { nextFreePid } from '../../api/pids'
import { applyCommitRows } from '../../utils/applyCommitRows'
import { targetsNotOurs } from '../../utils/importRows'
import { playersArrivingForTeamYear, classOriginTid } from '../../utils/classArrivals'
import { findRecommitDuplicate, findRecommitOriginal, isExplicitRecommit, recommitRecruitProfile } from '../../utils/portalRecommit'
import { carryRecruitingNilForward } from '../../data/playerNilModel'
import ScoutBoard from './ScoutBoard'
import NationalBoard, { BOARD_FILTERS } from '../../components/NationalBoard'
import NationalBoardModal from '../../components/NationalBoardModal'
import { useNationalBoardSave } from '../../hooks/useNationalBoardSave'
import { boardRecruitsElsewhere, nationalBoardRows } from '../../utils/nationalBoard'
// Scout Staff is an opt-in (League Preferences) replacement for the MaxPlaysCFB
// Scout Board. Lazy-loaded so its chunk only ships when a dynasty enables it.
const ScoutStaff = lazy(() => import('../../components/ScoutStaff'))
import TargetResolutionModal from '../../components/TargetResolutionModal'
import RecruitCard from '../../components/RecruitCard'
import { buildRevealedPool } from '../../utils/devTraitLearning'
import { buildAttributeQualityMap } from '../../utils/devPrediction'
import { currentRecruitingYear, isPcAutoDynasty } from '../../editions'
import CommitGraphicModal from '../../components/CommitGraphicModal'
import CommitGraphicViewer from '../../components/CommitGraphicViewer'
import { TopClassesBody } from './TopClasses'

// (An abbr->name map used to live here, unused. See src/data/usStates.js.)

const DEV_TRAIT_VARIANT = {
  'elite': 'warning',
  'star': 'accent',
  'impact': 'info',
  'normal': 'default'
}

// Dev trait ranking (best → worst) for the "Dev Trait" recruit sort.
const DEV_TRAIT_RANK = { elite: 4, star: 3, impact: 2, normal: 1 }

// Football position ordering for the "Position" recruit sort: offense
// skill → line, defensive front → back, then specialists. Positions not
// listed fall to the end (then alpha within).
const RECRUIT_POSITION_ORDER = [
  'QB', 'RB', 'HB', 'FB', 'WR', 'TE',
  'LT', 'LG', 'C', 'RG', 'RT', 'OL', 'OT', 'OG', 'G', 'T',
  'LEDG', 'REDG', 'DE', 'DT', 'NT', 'DL',
  'LOLB', 'ROLB', 'OLB', 'MLB', 'ILB', 'LB', 'SAM', 'MIKE', 'WILL',
  'CB', 'FS', 'SS', 'S', 'DB',
  'K', 'P', 'LS', 'ATH',
]

const StarRating = ({ stars, size = 'md' }) => {
  const starCount = Number(stars) || 0
  const sizeClass = { sm: 'w-3 h-3', md: 'w-4 h-4', lg: 'w-5 h-5' }[size] || 'w-4 h-4'
  return (
    <div className="flex gap-0.5">
      {[...Array(5)].map((_, i) => (
        <svg
          key={i}
          className={sizeClass}
          fill={i < starCount ? 'var(--accent-warning)' : 'var(--surface-5)'}
          viewBox="0 0 20 20"
        >
          <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
        </svg>
      ))}
    </div>
  )
}

const VIEW_MODE_OPTIONS = [
  { value: 'both', label: 'Both' },
  { value: 'hs', label: 'High School' },
  { value: 'portal', label: 'Portal' }
]

export default function Recruiting() {
  const { currentDynasty, updateDynasty, deletePlayer, isViewOnly } = useDynasty()
  const { tid: tidParam, year: urlYear } = useParams()
  const navigate = useNavigate()
  const pathPrefix = usePathPrefix()
  const location = useLocation()

  // All four filters are URL-driven so each is its own route (back/forward,
  // refresh, and shared links preserve them). Helper writes one param, keeping
  // the others, with replace so filter changes don't spam history.
  const [searchParams, setSearchParams] = useSearchParams()
  const setParam = (key, value, dflt) => setSearchParams(prev => {
    const p = new URLSearchParams(prev)
    if (value == null || value === dflt) p.delete(key); else p.set(key, value)
    return p
  }, { replace: true })

  // viewMode: ?view= ; defaults to 'portal' on the /recruiting/portal/ route, else 'both'.
  const defaultView = location.pathname.includes('/recruiting/portal/') ? 'portal' : 'both'
  const viewMode = searchParams.get('view') || defaultView
  const setViewMode = (v) => setParam('view', v, defaultView)

  // The user's own team vs the team whose recruiting page is being viewed.
  // Targets are a "my team" planning tool — they only belong to the user's own
  // team, so they're scoped to it (never shown on another team's class).
  const currentTeamAbbr = getCurrentTeamAbbr(currentDynasty) || currentDynasty?.teamName
  // Resolve the user's team by TID (the source of truth), not by round-tripping
  // the abbr through the STATIC registry. getCurrentTeamTid reads
  // userId/currentTid against dynasty.teams, so it matches the URL's selectedTid
  // (also a dynasty tid) even for teambuilder teams. The old abbr→static-TEAMS
  // path resolved to a DIFFERENT tid for teambuilder/renamed teams, making the
  // user's OWN recruiting page read as "another team's class."
  const currentTeamTid = getCurrentTeamTid(currentDynasty)
    ?? resolveTid(currentTeamAbbr, currentDynasty?.teams || TEAMS)
  const selectedTid = tidParam ? parseInt(tidParam, 10) : currentTeamTid
  const isOwnTeam = Number(selectedTid) === Number(currentTeamTid)

  // Commitments / Targets / Scout Staff tab (persisted in the URL like the
  // other filters — an explicit ?tab= always wins across refresh/back-forward,
  // and is omitted when it matches the default so URLs stay clean). When Scout
  // Staff is enabled for this dynasty (League Preferences), Targets is the
  // default landing tab (see tabOrder below — there's no separate "Staff"
  // tab anymore, it was removed). Otherwise, default depends on the class
  // being viewed: the CURRENT recruiting year opens on Targets (you're
  // actively scouting); past/future years open on Commitments (reviewing a
  // finished class).
  // PC (save-sync) dynasties only. Scout Staff's recruiting database is fed by
  // Sync from Save; on a console dynasty it's manual data entry into a store
  // that nothing else populates, which is where the "won't save / freezes /
  // says it saved but nothing's there" reports come from. Gate on the platform,
  // not just the edition — a Console CFB 27 dynasty must not see it.
  const scoutStaffEnabled = !!currentDynasty?.scoutStaffEnabled && isPcAutoDynasty(currentDynasty)
  const viewingYear = urlYear === 'all' ? 'all' : (urlYear ? Number(urlYear) : Number(currentDynasty?.currentYear))
  const isCurrentRecruitingYear = viewingYear !== 'all' && viewingYear === currentRecruitingYear(currentDynasty)
  // isMyTarget: in a shared league every member's open targets live in the
  // same player pool, so scope this to the viewer's own team.
  const hasTargetsThisYear = isCurrentRecruitingYear && isOwnTeam
    && (currentDynasty?.players || []).some((p) => p?.isTarget && isMyTarget(p, currentTeamTid) && Number(p.targetYear) === viewingYear)
  const defaultTab = !isOwnTeam ? 'commitments' : scoutStaffEnabled ? 'targets' : hasTargetsThisYear ? 'targets' : 'commitments'
  const tabParam = searchParams.get('tab')
  // 'database'/'outlook'/'thresholds'/'counts' are Scout Staff's own Recruiting
  // Database / Program Outlook / Threshold Lookup / Player Count sections,
  // promoted to top-level tabs here instead of nav tiles nested inside the
  // Scout Staff tab — see ScoutStaff.jsx's SECTION_TO_VIEW mapping. All of
  // them (Targets included) are the VIEWER's own scouting tools — looking at
  // another team's page only ever exposes Commitments (what actually
  // happened), never how that team's staff scouted its way there.
  const KNOWN_TABS = isOwnTeam
    ? ['targets', 'commitments', 'national', 'database', 'outlook', 'thresholds', 'counts']
    : ['commitments', 'national']
  const activeTab = KNOWN_TABS.includes(tabParam) ? tabParam : defaultTab
  const setActiveTab = (t) => setParam('tab', t === defaultTab ? null : t, null)
  // National is league-wide (utils/nationalBoard.js), so every team's page has it.
  const tabOrder = !isOwnTeam
    ? [{ k: 'commitments', l: 'Commitments' }, { k: 'national', l: 'National' }]
    : scoutStaffEnabled
    ? [
        { k: 'targets', l: 'Targets' },
        { k: 'commitments', l: 'Commitments' },
        { k: 'national', l: 'National' },
        { k: 'outlook', l: 'Outlook' },
        { k: 'database', l: 'Database' },
        { k: 'thresholds', l: 'Thresholds' },
        { k: 'counts', l: 'Scouting Needs' },
      ]
    // Scout Staff off → its tabs are hidden entirely.
    : [{ k: 'commitments', l: 'Commitments' }, { k: 'targets', l: 'Targets' }, { k: 'national', l: 'National' }]

  // Tab switches only touch the URL's query string, not its pathname, so the
  // route-level ScrollToTop never fires — land at the top of each tab manually.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [activeTab])

  // In-app target resolution (Phase 4). openTargets is defined below, once
  // selectedYear exists.
  const [showResolveModal, setShowResolveModal] = useState(false)

  // stars: ?stars=<n> (single tier) ; absent = All. Memoized so the array
  // identity is stable across renders (it feeds a useMemo dep below).
  const starsParam = Number(searchParams.get('stars'))
  const selectedStars = useMemo(
    () => (Number.isFinite(starsParam) && starsParam >= 1 && starsParam <= 5 ? [starsParam] : []),
    [starsParam])
  const setSelectedStars = (arr) => setParam('stars', arr.length ? String(arr[0]) : null, null)

  // position: ?pos= ; absent = all.
  const positionFilter = searchParams.get('pos') || 'all'
  const setPositionFilter = (v) => setParam('pos', v, 'all')

  // sort: ?sort= ; defaults from the device-persisted preference, falling back to 'rank'.
  const sortPref = (typeof localStorage !== 'undefined' && localStorage.getItem('recruiting-sort')) || 'rank'
  const sortBy = searchParams.get('sort') || sortPref
  const handleSortChange = (value) => {
    try { localStorage.setItem('recruiting-sort', value) } catch { /* ignore */ }
    setParam('sort', value, null)
  }
  const [showEditModal, setShowEditModal] = useState(false)
  const [showHistoryModal, setShowHistoryModal] = useState(false)
  const [showRankModal, setShowRankModal] = useState(false)
  const [graphicRecruit, setGraphicRecruit] = useState(null) // { recruit, pid, headshot } for the edit modal
  const [graphicViewer, setGraphicViewer] = useState(null) // { recruit, pid, headshot } for the full-screen view
  // Targets (Big Board) toolbar now renders here in the hero (so it's the
  // exact same DOM element as Commitments' toolbar, not a separate card) —
  // boardStats mirrors ScoutBoard's live counts/sort value, and
  // boardActionsRef lets these buttons trigger ScoutBoard's own local state
  // (Clear All modal, sort change) without lifting all of it up. Same
  // pattern as ScoutStaff.jsx's analysisActionsRef.
  const [boardStats, setBoardStats] = useState({ total: 0, openCount: 0, sortBy: 'scoutscore', bothCount: 0, hsCount: 0, portalCount: 0 })
  const boardActionsRef = useRef({})
  // Same bridge for Outlook/Database/Thresholds/Scouting Needs — each of
  // those lives inside <ScoutStaff>, which forwards this single ref/callback
  // down to whichever sub-page is active (see ScoutStaff.jsx).
  const [staffStats, setStaffStats] = useState({})
  const staffActionsRef = useRef({})
  // URL-driven like the other filters (tab/view) — lets the Dashboard's
  // "Recruiting Class Rank" PC-mode row deep-link straight to Commitments
  // with this already open via ?topClasses=1, instead of requiring a
  // second click once the page loads.
  const showTopClasses = searchParams.get('topClasses') === '1'
  const setShowTopClasses = (updater) => {
    const next = typeof updater === 'function' ? updater(showTopClasses) : updater
    setParam('topClasses', next ? '1' : null, null)
  }

  const baseTeam = TEAMS[selectedTid]
  const dynastyTeam = currentDynasty?.teams?.[selectedTid]
  const team = baseTeam ? { ...baseTeam, ...dynastyTeam } : dynastyTeam
  const teamAbbr = team?.abbr || baseTeam?.abbr || currentTeamAbbr
  const commitSchoolName = team?.name || baseTeam?.name || teamAbbr || 'the school'

  // Commit graphics live in a small pid-keyed map (drives the card button) AND
  // are added to the player's photos so they show on the player page. The
  // graphic is unshifted to the front of player.photos so it leads the gallery
  // (player-uploaded photos already sort ahead of game photos, in array order).
  const saveCommitGraphic = async (pid, url) => {
    if (!pid || isViewOnly) return
    const oldUrl = currentDynasty.commitGraphics?.[pid] || ''

    const nextMap = { ...(currentDynasty.commitGraphics || {}) }
    if (url) nextMap[pid] = url
    else delete nextMap[pid]

    const players = (currentDynasty.players || []).map((p) => {
      if (String(p.pid) !== String(pid)) return p
      const existing = Array.isArray(p.photos) ? p.photos : []
      // Drop the previous commit graphic and any duplicate of the new url.
      const cleaned = existing.filter((u) => u && u !== oldUrl && u !== url)
      return { ...p, photos: url ? [url, ...cleaned] : cleaned }
    })

    await updateDynasty(
      currentDynasty.id,
      { commitGraphics: nextMap, players },
      { changedPlayerPids: [pid] },
    )
  }
  const selectedYear = urlYear === 'all' ? 'all' : (urlYear ? Number(urlYear) : currentDynasty?.currentYear)

  // Open targets for this class — drives the "Resolve Targets" action + modal.
  const openTargets = useMemo(
    // Scoped to the team whose board this is: in a shared league every
    // member's targets sit in the same players array (see isMyTarget).
    () => (currentDynasty?.players || []).filter(p => isOpenTarget(p) && isMyTarget(p, selectedTid) && Number(p.targetYear) === Number(selectedYear)),
    [currentDynasty?.players, selectedYear, selectedTid],
  )

  // Offensive identity of the class's team (pass/run/balanced) → feeds the
  // scheme-fit line in each card's generated scouting report.
  const playStyle = useMemo(() => {
    const yr = Number(currentDynasty?.currentYear)
    const roster = (currentDynasty?.players || []).filter(p => isPlayerOnRoster(p, selectedTid, yr, currentDynasty))
    return inferPlayStyle(roster, yr)
  }, [currentDynasty?.players, selectedTid, currentDynasty?.currentYear, currentDynasty])

  // Self-calibrating scout model (learned from past recruit outcomes) so the
  // commitment cards grade on the same sharpened scale as the Targets board.
  const scoutModel = useMemo(() => scoutCalibration(currentDynasty?.players || []), [currentDynasty?.players])

  // Revealed-devTrait HS recruit pool — nudges Scout Staff archetype grading
  // once enough real data exists.
  const revealedPool = useMemo(() => buildRevealedPool(currentDynasty?.players || []), [currentDynasty?.players])
  const weightsMap = useMemo(() => buildAttributeQualityMap(revealedPool, currentDynasty?.players || []), [revealedPool, currentDynasty?.players])

  // National Board: ?board= is its own filter, alongside the shared position one.
  const [showBoardModal, setShowBoardModal] = useState(false)
  const saveNationalBoard = useNationalBoardSave()
  const boardFilter = BOARD_FILTERS.find((f) => f.value === searchParams.get('board')) || BOARD_FILTERS[0]
  const boardRows = useMemo(() => {
    if (activeTab !== 'national') return []
    const years = selectedYear === 'all'
      ? Object.keys(currentDynasty?.nationalCommitsByYear || {}).sort((a, b) => b - a)
      : [selectedYear]
    return years.flatMap((y) => nationalBoardRows(currentDynasty, y, currentTeamTid))
  }, [activeTab, currentDynasty, selectedYear, currentTeamTid])
  const visibleBoardRows = boardRows.filter((r) => boardFilter.test(r) && matchesPositionFilter(positionFilter, r.position))

  const teamFullName = team?.name || baseTeam?.name || teamAbbr

  // The whole page belongs to ONE team's class — wash it in that team's
  // colors (hero, toolbar accent, and every recruit card).
  const teamColorsRaw = getColorsFromTid(currentDynasty?.teams, selectedTid) || { primary: '#1f2937', secondary: '#f3f4f6' }
  const teamAccent = teamColorsRaw.primary || '#1f2937'
  const teamBgText = getContrastTextColor(teamAccent)

  const teamsSource = currentDynasty?.teams || TEAMS
  const heroLogo = selectedTid ? getTeamLogoByTid(selectedTid, teamsSource) : null

  // Filter dropdowns in the team-colored toolbar are styled as white pills to
  // match the active BOTH/HS/PORTAL toggle — contrast text + a matching chevron.
  const filterSelectStyle = {
    backgroundColor: teamBgText,
    color: teamAccent,
    border: `1px solid ${teamBgText}`,
    fontWeight: 700,
    backgroundImage:
      `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20' stroke='${encodeURIComponent(teamAccent)}'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M6 8l4 4 4-4'/%3E%3C/svg%3E")`,
  }

  useEffect(() => {
    if (!tidParam && currentTeamTid && currentDynasty?.currentYear) {
      const currentYear = currentDynasty.currentYear
      const startYear = currentDynasty.startYear || currentYear
      const isFirstYear = currentYear === startYear
      const targetYear = isFirstYear ? currentYear : currentYear - 1
      navigate(`${pathPrefix}/recruiting/${currentTeamTid}/${targetYear}`, { replace: true })
    }
  }, [tidParam, currentTeamTid, currentDynasty?.id, currentDynasty?.currentYear, currentDynasty?.startYear, navigate, pathPrefix])

  const availableYears = useMemo(() => {
    const yearsSet = new Set()
    if (selectedTid && currentDynasty?.teams?.[selectedTid]?.byYear) {
      Object.entries(currentDynasty.teams[selectedTid].byYear).forEach(([year, yearData]) => {
        if (yearData?.recruitingCommitments && Object.keys(yearData.recruitingCommitments).length > 0) {
          yearsSet.add(Number(year))
        }
      })
    }
    // Years from team-centric structure — check tid AND abbr keys (dual-keyed
    // since pass-5 migration; either may exist).
    const teamCentric = currentDynasty?.recruitingCommitmentsByTeamYear || {}
    const fromAbbr = teamAbbr ? teamCentric[teamAbbr] : null
    const fromTid = selectedTid != null ? teamCentric[selectedTid] : null
    Object.keys(fromAbbr || {}).forEach(year => yearsSet.add(Number(year)))
    Object.keys(fromTid || {}).forEach(year => yearsSet.add(Number(year)))
    Object.entries(currentDynasty?.nationalCommitsByYear || {}).forEach(([year, rows]) => { if (rows?.length) yearsSet.add(Number(year)) })
    const years = Array.from(yearsSet)
    if (currentDynasty?.currentYear && !years.includes(currentDynasty.currentYear)) {
      years.push(currentDynasty.currentYear)
    }
    return years.sort((a, b) => b - a)
  }, [currentDynasty?.recruitingCommitmentsByTeamYear, currentDynasty?.nationalCommitsByYear, currentDynasty?.teams, selectedTid, teamAbbr, currentDynasty?.currentYear])

  // Full FBS team picker — every team in the dynasty (not just ones with
  // locally-tracked commitments), matching the same static+dynasty merge
  // and FCS-hiding rule as the team-view page's team dropdown, so any
  // team's recruiting class can be browsed from here.
  const allTeamsForPicker = useMemo(() => {
    const merged = {}
    if (currentDynasty?.teams && Object.keys(currentDynasty.teams).length > 0) {
      Object.entries(currentDynasty.teams).forEach(([key, dynastyTeamData]) => {
        const staticTeam = TEAMS[key]
        merged[key] = {
          ...(staticTeam || {}),
          ...dynastyTeamData,
          tid: dynastyTeamData?.tid ?? staticTeam?.tid,
        }
      })
    } else {
      Object.assign(merged, TEAMS)
    }
    return Object.values(merged)
      .filter(t => t && t.tid !== undefined && t.name && (!t.isFCS || Number(t.tid) === Number(selectedTid)))
      .map(t => ({ tid: t.tid, name: t.name }))
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  }, [currentDynasty?.teams, selectedTid])

  const handleTeamChange = (newTid) => {
    navigate(`${pathPrefix}/recruiting/${newTid}/${selectedYear}`)
  }

  const handleYearChange = (newYear) => {
    navigate(`${pathPrefix}/recruiting/${selectedTid}/${newYear}`)
  }

  const isAllSeasons = selectedYear === 'all'

  // Edit the national class rank for the CURRENTLY-SELECTED team + year (the
  // dropdowns above). Unlike the Dashboard's Signing-Day modal — which is hard-
  // wired to the offseason data year — this lets the user correct a rank that
  // landed on the wrong season (e.g. a 2036 class that should have been 2035).
  // Pass rank = null to clear the year's rank entirely.
  const handleRankSave = async (rank) => {
    if (!currentDynasty?.id || isAllSeasons) return
    const year = selectedYear
    const tid = selectedTid
    const abbr = teamAbbr
    const existingRanks = currentDynasty.recruitingClassRankByTeamYear || {}

    // A rank can be stored under several aliases for the same team (current
    // abbr, numeric tid, a renamed-team's old abbr). lookupByTeamYear reads ALL
    // of them via drift-recovery, so a clear must scrub the year from every key
    // that resolves to this tid — otherwise the old value re-surfaces and it
    // looks like "nothing happened." A set scrubs the aliases too, then writes
    // the canonical abbr + tid keys, so no conflicting stale value lingers.
    const keyResolvesToTid = (key) => {
      if (tid == null) return false
      if (/^\d+$/.test(String(key))) return Number(key) === Number(tid)
      const k = getTidFromAbbr(key, currentDynasty)
      return k != null && Number(k) === Number(tid)
    }

    const nextRanks = {}
    for (const [key, sub] of Object.entries(existingRanks)) {
      if (keyResolvesToTid(key)) {
        const copy = { ...(sub || {}) }
        delete copy[year]
        delete copy[String(year)]
        nextRanks[key] = copy
      } else {
        nextRanks[key] = sub
      }
    }
    if (rank != null) {
      if (abbr) nextRanks[abbr] = { ...(nextRanks[abbr] || {}), [year]: rank }
      if (tid != null) nextRanks[tid] = { ...(nextRanks[tid] || {}), [year]: rank }
    }
    const updates = { recruitingClassRankByTeamYear: nextRanks }

    // Mirror into the tid-based teams[tid].byYear[year].recruitingClassRank store.
    if (tid != null && currentDynasty.teams?.[tid]) {
      const existingTeams = currentDynasty.teams
      const existingTeamData = existingTeams[tid] || {}
      const existingByYear = existingTeamData.byYear || {}
      const existingYearData = existingByYear[year] || existingByYear[String(year)] || {}
      const nextYearData = { ...existingYearData }
      if (rank == null) {
        delete nextYearData.recruitingClassRank
      } else {
        nextYearData.recruitingClassRank = rank
      }
      updates.teams = {
        ...existingTeams,
        [tid]: {
          ...existingTeamData,
          byYear: { ...existingByYear, [year]: nextYearData },
        },
      }
    }

    // replaceSeasonal/replaceTeams: a clear REMOVES the year from the maps, and
    // a plain merge (Firestore season doc + local deepMerge) can't drop a key
    // that's simply absent — so the cleared rank would re-surface. These options
    // make both layers replace the field, honoring the removal.
    await updateDynasty(currentDynasty.id, updates, {
      replaceSeasonal: ['recruitingClassRankByTeamYear'],
      replaceTeams: true,
    })
  }

  const handleRecruitingSave = async (recruits, { mode = 'append', removed = [] } = {}) => {
    if (!currentDynasty?.id) return

    const existingPlayers = currentDynasty.players || []
    // Single id formula — src/api/pids.js (same math this used to inline).
    let nextPID = nextFreePid(currentDynasty, existingPlayers)

    // Targets routing: target-concern rows go to the safe reconciler; plain
    // commit rows keep the existing portal/returning logic (applyCommitRows).
    // With no tracked targets and no Commitment column, every row is a commit
    // row and this path runs as before. See utils/recruitingTargets.js.
    const boardPids = boardRecruitsElsewhere(currentDynasty, selectedYear, selectedTid)
    const { targetRows, commitRows } = partitionRecruitingRows(recruits, {
      players: existingPlayers,
      userTid: selectedTid,
      classYear: selectedYear,
      dynastyTeams: currentDynasty.teams,
      boardPids,
    })

    const applied = applyCommitRows({
      rows: commitRows,
      players: existingPlayers,
      selectedTid,
      teamAbbr,
      selectedYear,
      teams: currentDynasty.teams,
      startPID: nextPID,
    })
    nextPID = applied.nextPID
    let finalPlayers = applied.players
    let committedToUs = []
    if (targetRows.length) {
      const rec = reconcileRecruitingRows({
        rows: targetRows,
        players: finalPlayers,
        userTid: selectedTid,
        dynastyTeams: currentDynasty.teams,
        classYear: selectedYear,
        weekKey: null,
        startPID: nextPID,
        boardPids,
      })
      finalPlayers = rec.players
      nextPID = rec.nextPID
      committedToUs = rec.committedToUs
    }

    // recruitingCommitments holds ONLY commitments to this team (M1): plain
    // commit rows plus any tracked target that resolved to us. Open / elsewhere
    // targets are excluded so they never inflate the class score.
    //
    // A paste holds only the new rows, so it merges onto the class (see
    // mergeCommitments). The Google-Sheet flow passes mode:'replace': its sheet
    // is prefilled with the full class, so a row missing from it was deleted.
    const incomingCommits = [...commitRows, ...committedToUs]

    // Persist only the players that actually changed (new signees + updated
    // records), not the whole roster. handleRecruitingSave never removes a
    // player, so a full deleteOrphans rewrite is unnecessary — and, per the
    // handleResolveTargets note, a full rewrite races the stale-snapshot guard
    // and can revert the commitments/teams fields written alongside it (the
    // "I refresh and they're all gone" symptom).
    const existingByPid = new Map(existingPlayers.map((p) => [String(p.pid), p]))
    const changedPlayerPids = finalPlayers
      .filter((p) => existingByPid.get(String(p.pid)) !== p)
      .map((p) => p.pid)

    const updates = {
      players: finalPlayers,
      nextPID: nextPID,
      ...buildRecruitingCommitmentUpdate(currentDynasty, {
        tid: selectedTid, teamAbbr, year: selectedYear,
        bucket: 'edit', records: incomingCommits, replaceAllBuckets: mode === 'replace',
        removed: [...removed, ...targetsNotOurs(targetRows, committedToUs)],
      }),
    }

    // A recommit's leftover pickup record was folded into his real record
    // (applyCommitRows.removedPids). The changed-pids save only writes, it
    // never deletes, so let the diff save handle this one: it writes the
    // changed records and deletes exactly the removed ones.
    await updateDynasty(currentDynasty.id, updates, applied.removedPids?.length ? {} : { changedPlayerPids })
  }

  // In-app target resolution (Phase 4). `resolutions` is { pid: commitmentTid }.
  // Flips each target's player record with the SAME field-setting the sheet
  // reconciler uses (resolveTargetCommitment → applyStatus), then — for any that
  // committed to US — appends to recruitingCommitments so the class score counts
  // them (M1: open / elsewhere targets never touch that store).
  const handleResolveTargets = async (resolutions) => {
    if (isViewOnly || !currentDynasty) return
    const ids = Object.keys(resolutions || {})
    if (!ids.length) return

    const players = currentDynasty.players || []
    const committedToUs = []
    const changedPids = []
    const newPlayers = players.map((p) => {
      const tid = resolutions[p.pid]
      if (tid == null) return p
      const classYear = Number(p.targetYear) || Number(selectedYear)
      let updated = resolveTargetCommitment(p, { commitmentTid: Number(tid), classYear, weekKey: null })
      if (Number(tid) === Number(selectedTid)) {
        // Signing with you carries the recruiting offer forward as next season's roster floor.
        updated = carryRecruitingNilForward(updated, classYear)
        committedToUs.push(buildCommitmentRecord(updated))
      }
      changedPids.push(p.pid)
      return updated
    })

    const updates = { players: newPlayers }

    if (committedToUs.length && selectedTid && currentDynasty.teams) {
      // Append the newly committed-to-you records into `edit` (dedup by pid) on
      // top of the current union, then write both stores via the shared helper.
      const prevEdit = getRecruitingCommitments(currentDynasty, selectedTid ?? teamAbbr, selectedYear)?.edit || []
      const prevPids = new Set(prevEdit.map((c) => c.pid))
      const merged = [...prevEdit, ...committedToUs.filter((c) => !prevPids.has(c.pid))]
      Object.assign(updates, buildRecruitingCommitmentUpdate(currentDynasty, {
        tid: selectedTid, teamAbbr, year: selectedYear, bucket: 'edit', records: merged,
      }))
    }

    // Only the resolved players changed — persist just those (not the whole
    // roster) so the save stays sub-second and the commitment fields written
    // alongside don't get reverted by a stale listener snapshot mid-write.
    await updateDynasty(currentDynasty.id, updates, { changedPlayerPids: changedPids })
  }

  // Take back a commitment: strip it from every commitments bucket. The player
  // record goes too only when it exists for nothing but this commitment.
  // `removeTarget` holds the pending recruit while the confirm dialog is open.
  const [removeTarget, setRemoveTarget] = useState(null)
  const [removing, setRemoving] = useState(false)
  const playerByPid = (pid) => pid == null ? null : (currentDynasty?.players || []).find(p => String(p.pid) === String(pid))
  const recordAfterRemoval = (recruit, pid) => takeBackCommitment(playerByPid(pid), {
    tid: selectedTid, classYear: recruit.recruitYear, currentYear: currentDynasty?.currentYear,
  })
  const removeNote = (() => {
    if (!removeTarget) return ''
    const after = recordAfterRemoval(removeTarget.recruit, removeTarget.pid)
    if (after === 'delete' || !playerByPid(removeTarget.pid)) return 'This takes them off your board and out of your class score.'
    if (after) return "This takes them out of your class and off next season's roster. Their earlier seasons stay."
    return 'Their player record stays, and they still show in this class if their team history says they joined with it.'
  })()
  const handleRemoveCommit = async (recruit, pid) => {
    if (isViewOnly || !currentDynasty || !recruit) return
    setRemoving(true)
    try {
      const updates = buildRecruitingCommitmentRemoval(currentDynasty, {
        tid: selectedTid, teamAbbr, year: recruit.recruitYear, pid, name: recruit.name,
      })
      const options = {}
      const after = recordAfterRemoval(recruit, pid)
      if (after === 'delete') {
        await deletePlayer(currentDynasty.id, playerByPid(pid).pid)
      } else if (after) {
        updates.players = currentDynasty.players.map(p => p.pid === after.pid ? after : p)
        options.changedPlayerPids = [after.pid]
      }
      await updateDynasty(currentDynasty.id, updates, options)
    } finally {
      setRemoving(false)
      setRemoveTarget(null)
    }
  }

  const playersByName = useMemo(() => {
    const map = {}
    const players = currentDynasty?.players || []
    players.forEach(p => {
      if (p.name) {
        const normalizedName = p.name.toLowerCase().trim()
        map[normalizedName] = p
      }
    })

    const wasPlayerOnTeam = (player, team, year) => {
      if (!player || !team) return false
      const teamTid = typeof team === 'number' ? team : getTidFromAbbr(team, currentDynasty)
      const teamAbbrLocal = typeof team === 'string'
        ? team
        : (currentDynasty?.teams?.[team]?.abbr
           || currentDynasty?.customTeams?.[team]?.abbr
           || TEAMS[team]?.abbr)

      const matchesTeam = (value) => {
        if (!value) return false
        if (typeof value === 'number') return value === teamTid
        return value === teamAbbrLocal || getTidFromAbbr(value, currentDynasty) === teamTid
      }

      if (year && player.teamsByYear?.[year] && matchesTeam(player.teamsByYear[year])) return true
      if (player.teamsByYear && Object.values(player.teamsByYear).some(matchesTeam)) return true
      return matchesTeam(player.team)
    }

    const levenshteinDistance = (a, b) => {
      if (a.length === 0) return b.length
      if (b.length === 0) return a.length
      const matrix = []
      for (let i = 0; i <= b.length; i++) matrix[i] = [i]
      for (let j = 0; j <= a.length; j++) matrix[0][j] = j
      for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
          matrix[i][j] = b[i-1] === a[j-1]
            ? matrix[i-1][j-1]
            : Math.min(matrix[i-1][j-1] + 1, matrix[i][j-1] + 1, matrix[i-1][j] + 1)
        }
      }
      return matrix[b.length][a.length]
    }

    const namesAreSimilar = (name1, name2) => {
      if (!name1 || !name2) return false
      const n1 = name1.toLowerCase().trim()
      const n2 = name2.toLowerCase().trim()
      if (n1 === n2) return true
      const maxDist = Math.max(n1.length, n2.length) > 10 ? 2 : 1
      return levenshteinDistance(n1, n2) <= maxDist
    }

    // When a name matches more than one record on the team (a recruit stub
    // and the rostered player it became, say), take the one that actually
    // carries the origin school — a bare stub with none would otherwise win
    // by array order and the card would read "Transfer Portal" even though
    // the player's own page shows the school.
    const hasOrigin = (p) => {
      if (!p) return false
      if (p.previousTeam != null && p.previousTeam !== '' && p.previousTeam !== 'Transfer Portal') return true
      return Object.values(p.movementByYear || {}).some((m) => m && m.type === 'arrival' && m.fromTid != null)
    }
    const richest = (list) => list.find(hasOrigin) || list[0] || null

    map._findPlayer = (name, recruitYear, pid = null) => {
      if (!name && pid == null) return null
      // A commit row that remembers its pid points at one exact record.
      if (pid != null) {
        const byPid = players.find((p) => p?.pid != null && String(p.pid) === String(pid))
        if (byPid && (hasOrigin(byPid) || !name)) return byPid
      }
      if (!name) return null
      const normalizedName = name.toLowerCase().trim()
      const enrollmentYear = recruitYear ? recruitYear + 1 : null

      const nameMatches = (playerName) => {
        if (!playerName) return false
        const pName = playerName.toLowerCase().trim()
        if (pName === normalizedName) return true
        if (pName.includes(normalizedName) || normalizedName.includes(pName)) return true
        return false
      }

      const exactTeamMatch = richest(players.filter(p => {
        if (!nameMatches(p.name)) return false
        return wasPlayerOnTeam(p, teamAbbr, enrollmentYear)
      }))
      if (exactTeamMatch) return exactTeamMatch

      if (map[normalizedName]) {
        if (wasPlayerOnTeam(map[normalizedName], teamAbbr, enrollmentYear)) {
          return map[normalizedName]
        }
      }

      const fuzzyTeamMatch = players.find(p => {
        const pName = p.name?.toLowerCase().trim()
        if (!pName) return false
        if (!(pName.includes(normalizedName) || normalizedName.includes(pName))) return false
        return wasPlayerOnTeam(p, teamAbbr, enrollmentYear)
      })
      if (fuzzyTeamMatch) return fuzzyTeamMatch

      const nameParts = normalizedName.split(' ')
      if (nameParts.length >= 2) {
        const suffixes = ['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv', 'v']
        let lastNameIdx = nameParts.length - 1
        while (lastNameIdx > 0 && suffixes.includes(nameParts[lastNameIdx])) {
          lastNameIdx--
        }
        const lastName = nameParts[lastNameIdx]
        const firstName = nameParts[0]

        const lastNameTeamMatch = players.find(p => {
          const pName = p.name?.toLowerCase().trim()
          if (!pName) return false
          const pParts = pName.split(' ')
          if (pParts.length < 2) return false
          let pLastIdx = pParts.length - 1
          while (pLastIdx > 0 && suffixes.includes(pParts[pLastIdx])) {
            pLastIdx--
          }
          if (!(pParts[0] === firstName && pParts[pLastIdx] === lastName)) return false
          return wasPlayerOnTeam(p, teamAbbr, enrollmentYear)
        })
        if (lastNameTeamMatch) return lastNameTeamMatch
      }

      if (nameParts.length >= 2) {
        const suffixes = ['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv', 'v']
        let lastNameIdx = nameParts.length - 1
        while (lastNameIdx > 0 && suffixes.includes(nameParts[lastNameIdx])) {
          lastNameIdx--
        }
        const lastName = nameParts[lastNameIdx]
        const firstName = nameParts[0]

        const typoMatch = players.find(p => {
          const pName = p.name?.toLowerCase().trim()
          if (!pName) return false
          const pParts = pName.split(' ')
          if (pParts.length < 2) return false
          let pLastIdx = pParts.length - 1
          while (pLastIdx > 0 && suffixes.includes(pParts[pLastIdx])) {
            pLastIdx--
          }
          if (pParts[pLastIdx] !== lastName) return false
          if (!namesAreSimilar(pParts[0], firstName)) return false
          return wasPlayerOnTeam(p, teamAbbr, enrollmentYear)
        })
        if (typoMatch) return typoMatch
      }

      if (map[normalizedName]) return map[normalizedName]

      return null
    }

    return map
  }, [currentDynasty?.players, teamAbbr])

  const allCommitmentsUnfiltered = useMemo(() => {
    const commitments = []

    // A recruit can never have transferred FROM the team they committed to, so
    // an origin school that resolves to this team is bad data (older imports
    // mistook the Commitment cell for Prev Team). Drop it rather than render
    // "FROM <this school>" on the card; the recruit falls back to the generic
    // portal label until the user enters the real school.
    // Origin school for the FROM chip, read off the player's timeline first
    // (a season at the school / an arrival with fromTid), then the record's
    // previousTeam. One rule for every source below.
    const originTid = (p, y) => classOriginTid(p, selectedTid, y, { currentYear: Number(currentDynasty?.currentYear), teams: currentDynasty?.teams })
    const isCommitTeam = (v) => {
      if (v == null || v === '') return false
      const tid = resolveTid(v, currentDynasty?.teams) ?? getTidFromAbbr(v, currentDynasty)
      return tid != null && Number(tid) === Number(selectedTid)
    }
    const ensurePortalStatus = (merged) => {
      let out = merged
      if (isCommitTeam(out.previousTeamTid) || isCommitTeam(out.previousTeam)) {
        out = { ...out, previousTeam: '', previousTeamTid: null }
      }
      if (out.previousTeam) return out
      if (out.isPortal === true) {
        return { ...out, previousTeam: 'Transfer Portal' }
      }
      return out
    }
    // One stored commitment row → a class card, overlaid with its player
    // record's live fields when one resolves (the record wins; the row is the
    // fallback). Shared by every store the rows are read from below.
    const fromCommitRow = (commit, year, weekKey, recruitYear) => {
      const currentPlayer = playersByName._findPlayer(commit.name, year, commit.pid)
      return ensurePortalStatus({
        ...commit,
        ...(currentPlayer && {
          name: currentPlayer.name, firstName: currentPlayer.firstName, lastName: currentPlayer.lastName,
          position: currentPlayer.position, devTrait: currentPlayer.devTrait,
          archetype: currentPlayer.archetype, height: currentPlayer.height, weight: currentPlayer.weight,
          hometown: currentPlayer.hometown, state: currentPlayer.state, pictureUrl: currentPlayer.pictureUrl,
          stars: currentPlayer.stars, nationalRank: currentPlayer.nationalRank, stateRank: currentPlayer.stateRank,
          positionRank: currentPlayer.positionRank, gemBust: currentPlayer.gemBust,
          previousTeam: currentPlayer.previousTeam || commit.previousTeam,
          // Durable origin-school identity for portal transfers, so the
          // FROM-chip resolves the school's live logo/name off tid.
          previousTeamTid: originTid(currentPlayer, Number(year)),
          isPortal: currentPlayer.isPortal ?? commit.isPortal, pid: currentPlayer.pid
        }),
        commitmentWeek: weekKey, recruitYear
      })
    }

    if (isAllSeasons) {
      const processedYears = new Set()

      if (selectedTid && currentDynasty?.teams?.[selectedTid]?.byYear) {
        Object.entries(currentDynasty.teams[selectedTid].byYear).forEach(([year, yearData]) => {
          if (!yearData?.recruitingCommitments) return
          processedYears.add(Number(year))
          Object.entries(yearData.recruitingCommitments).forEach(([key, weekCommitments]) => {
            if (Array.isArray(weekCommitments)) {
              weekCommitments.forEach(commit => {
                commitments.push(fromCommitRow(commit, Number(year), key, Number(year)))
              })
            }
          })
        })
      }

      // Pull all-years commits from BOTH the tid key and the abbr key
      // (dual-keyed since pass 5; old data may live under either).
      const teamCentric = currentDynasty.recruitingCommitmentsByTeamYear || {}
      const allYearsData = {
        ...(selectedTid != null ? (teamCentric[selectedTid] || {}) : {}),
        ...(teamCentric[teamAbbr] || {})
      }
      Object.entries(allYearsData).forEach(([year, yearCommitments]) => {
        if (processedYears.has(Number(year))) return
        Object.entries(yearCommitments).forEach(([key, weekCommitments]) => {
          if (Array.isArray(weekCommitments)) {
            weekCommitments.forEach(commit => {
              commitments.push(fromCommitRow(commit, Number(year), key, Number(year)))
            })
          }
        })
      })
    } else {
      const commitmentsForYear = getRecruitingCommitments(currentDynasty, selectedTid, selectedYear)
      Object.entries(commitmentsForYear).forEach(([key, weekCommitments]) => {
        if (Array.isArray(weekCommitments)) {
          weekCommitments.forEach(commit => {
            commitments.push(fromCommitRow(commit, selectedYear, key, selectedYear))
          })
        }
      })
    }

    // recruitingCommitmentsByTeamYear (this store's source above) is only
    // ever written for the user's OWN team's board entries, so it's empty
    // for every other team even for a fully signed class. teams[tid].byYear
    // [year].recruitingClassRoster (synced by mapTeamRecruitingClass, from
    // extractPlayers.cjs's buildLeagueRecruitingClasses) is the real fix —
    // the save's committed-recruit pool is whole-league, not just the
    // user's own board, so every team's actual named class is available
    // there. These entries have no pid (never went through player-record
    // creation) — findPlayerByName resolves one once the recruit is
    // actually rostered, same as every other commit here.
    if (!isOwnTeam && selectedTid != null) {
      // Keyed by NAME, not pid — the roster list (below) never has a pid at
      // all (it's raw recruit data, not a player record), so a pid-first key
      // let the exact same recruit slip past this dedup once from each
      // source when they also happen to be a tracked player (e.g. a "Lost
      // to [team]" case from the user's own board): the roster loop keyed
      // him by name, the safety-net loop keyed the same person by his real
      // pid instead, so neither ever matched the other's key.
      const known = new Set(commitments.map(c => c.name?.toLowerCase().trim()).filter(Boolean))
      const yearsInScope = isAllSeasons
        ? Object.keys(currentDynasty?.teams?.[selectedTid]?.byYear || {}).map(Number)
        : [Number(selectedYear)]
      yearsInScope.forEach((y) => {
        const roster = currentDynasty?.teams?.[selectedTid]?.byYear?.[y]?.recruitingClassRoster || []
        roster.forEach((r) => {
          const key = r.name?.toLowerCase().trim()
          if (!key || known.has(key)) return
          known.add(key)
          const currentPlayer = playersByName._findPlayer(r.name, y)
          commitments.push(ensurePortalStatus({
            name: r.name, position: r.position, stars: r.stars,
            nationalRank: r.nationalRank, stateRank: r.stateRank, positionRank: r.positionRank,
            hometown: r.hometown, state: r.state, class: r.class, pictureUrl: r.pictureUrl,
            height: r.height, weight: r.weight, archetype: r.archetype, devTrait: r.devTrait,
            commitmentWeek: null, recruitYear: y,
            ...(currentPlayer && {
              firstName: currentPlayer.firstName, lastName: currentPlayer.lastName,
              devTrait: currentPlayer.devTrait, archetype: currentPlayer.archetype,
              height: currentPlayer.height, weight: currentPlayer.weight,
              pictureUrl: currentPlayer.pictureUrl || r.pictureUrl,
              gemBust: currentPlayer.gemBust,
              previousTeam: currentPlayer.previousTeam,
              previousTeamTid: originTid(currentPlayer, y),
              isPortal: currentPlayer.isPortal, pid: currentPlayer.pid,
            }),
          }))
        })
      })
      // Safety net for a dynasty that hasn't re-synced since this feature
      // shipped (recruitingClassRoster not populated yet): commitmentTid on
      // the player record still catches any recruit that happened to cross
      // the user's OWN board (e.g. "Lost to [team]" — see ScoutBoard.jsx),
      // even without the full roster above.
      ;(currentDynasty?.players || []).forEach(p => {
        if (Number(p?.commitmentTid) !== Number(selectedTid)) return
        const ry = Number(p?.recruitYear)
        if (!isAllSeasons && Number.isFinite(ry) && ry !== Number(selectedYear)) return
        const key = p.name?.toLowerCase().trim()
        if (!key || known.has(key)) return
        known.add(key)
        commitments.push(ensurePortalStatus({
          name: p.name, firstName: p.firstName, lastName: p.lastName,
          position: p.position, devTrait: p.devTrait, archetype: p.archetype,
          height: p.height, weight: p.weight, hometown: p.hometown, state: p.state,
          pictureUrl: p.pictureUrl, stars: p.stars, nationalRank: p.nationalRank,
          stateRank: p.stateRank, positionRank: p.positionRank, gemBust: p.gemBust,
          previousTeam: p.previousTeam,
          previousTeamTid: originTid(p, ry),
          isPortal: p.isPortal, pid: p.pid,
          commitmentWeek: null, recruitYear: Number.isFinite(ry) ? ry : Number(selectedYear),
        }))
      })
    }

    // The player records are the source of truth for who is IN a class: any
    // player who arrived at this team for the season after the class year —
    // recruit, portal transfer, or JUCO — belongs in it, whether or not a
    // commitment row was ever entered. This is what surfaces a transfer the
    // user added by hand on the player timeline after the class was saved.
    {
      const knownPids = new Set(commitments.map(c => c.pid).filter(p => p != null).map(String))
      const knownNames = new Set(commitments.map(c => c.name?.toLowerCase().trim()).filter(Boolean))
      const players = currentDynasty?.players || []
      const currentYear = Number(currentDynasty?.currentYear)
      const classYears = new Set()
      if (isAllSeasons) {
        for (const p of players) {
          for (const y of Object.keys(p?.teamsByYear || {})) {
            if (Number(p.teamsByYear[y]) === Number(selectedTid) && Number.isFinite(Number(y))) classYears.add(Number(y) - 1)
          }
          for (const st of Array.isArray(p?.teamHistory) ? p.teamHistory : []) {
            if (Number(st?.teamTid ?? st?.tid) === Number(selectedTid) && Number.isFinite(Number(st?.fromYear))) classYears.add(Number(st.fromYear) - 1)
          }
        }
      } else {
        classYears.add(Number(selectedYear))
      }
      for (const y of classYears) {
        const arrivals = playersArrivingForTeamYear(players, selectedTid, y, { currentYear })
        // A recommit entered on the signing-day list as a transfer left a
        // second "portal pickup" record for the same person. Show him once,
        // as the real player, with the pickup's recruiting ranks.
        const shellPids = new Set()
        for (const { player: p, arrival } of arrivals) {
          if (arrival.kind !== 'recommit') continue
          const shell = findRecommitDuplicate(players, p, selectedTid, y)
          if (shell) shellPids.add(String(shell.pid))
        }
        for (const { player: p, arrival } of arrivals) {
          if (p.pid != null && shellPids.has(String(p.pid))) continue
          const key = p.name?.toLowerCase().trim()
          if ((p.pid != null && knownPids.has(String(p.pid))) || (key && knownNames.has(key))) continue
          if (p.pid != null) knownPids.add(String(p.pid))
          if (key) knownNames.add(key)
          const isTransfer = arrival.kind === 'transfer'
          const isRecommit = arrival.kind === 'recommit'
          // A recommit's card shows the profile he was re-recruited under,
          // never his original high-school ranking.
          const profile = isRecommit ? recommitRecruitProfile(p, players, selectedTid, y) : p
          commitments.push(ensurePortalStatus({
            name: p.name, firstName: p.firstName, lastName: p.lastName,
            position: p.position, devTrait: p.devTrait, archetype: p.archetype,
            height: p.height, weight: p.weight, hometown: p.hometown, state: p.state,
            pictureUrl: p.pictureUrl, stars: profile.stars, nationalRank: profile.nationalRank,
            stateRank: profile.stateRank, positionRank: profile.positionRank, gemBust: profile.gemBust,
            class: isRecommit ? (p.classByYear?.[y] ?? p.classByYear?.[String(y)] ?? p.class) : p.class,
            previousTeam: isTransfer ? (p.previousTeam || arrival.fromTid) : '',
            previousTeamTid: isTransfer ? arrival.fromTid : null,
            // A recommit is a portal commitment (counts under Portal), shown
            // with a RECOMMIT chip rather than a FROM school.
            isPortal: isTransfer || isRecommit, isRecommit, pid: p.pid,
            commitmentWeek: null, recruitYear: y,
          }))
        }
      }
    }

    // A commitment row (or earlier pass) that resolved to a recommit's
    // pickup record, or to the recommitted player himself, is that player's
    // recommit: point it at his real record and label it as a recommit.
    {
      const players = currentDynasty?.players || []
      const byPid = new Map(players.filter(Boolean).map(p => [String(p.pid), p]))
      for (let i = 0; i < commitments.length; i++) {
        const c = commitments[i]
        if (c.pid == null || c.isRecommit) continue
        const p = byPid.get(String(c.pid))
        const y = Number(c.recruitYear)
        if (!p || !Number.isFinite(y)) continue
        const original = findRecommitOriginal(players, p, selectedTid, y)
        const target = original || (isExplicitRecommit(p, selectedTid, y) ? p : null)
        if (!target) continue
        // His recommit profile, never the row's overlaid fields: a row
        // resolved straight to the player carries his ORIGINAL recruiting
        // ranks, which aren't this cycle's.
        const profile = recommitRecruitProfile(target, players, selectedTid, y)
        const pick = (field) => profile[field] ?? null
        commitments[i] = {
          ...c,
          pid: target.pid,
          isRecommit: true,
          isPortal: true,
          previousTeam: '',
          previousTeamTid: null,
          class: target.classByYear?.[y] ?? target.classByYear?.[String(y)] ?? c.class,
          stars: pick('stars'), nationalRank: pick('nationalRank'), stateRank: pick('stateRank'),
          positionRank: pick('positionRank'), gemBust: pick('gemBust'),
        }
      }
    }

    const seenPids = new Set()
    const seenNames = new Set()
    const dedupedCommitments = commitments.filter(c => {
      if (c.pid) {
        if (seenPids.has(c.pid)) return false
        seenPids.add(c.pid)
        return true
      }
      const normalizedName = c.name?.toLowerCase().trim()
      if (normalizedName) {
        if (seenNames.has(normalizedName)) return false
        seenNames.add(normalizedName)
      }
      return true
    })

    return dedupedCommitments.sort((a, b) => {
      const rankA = Number(a.nationalRank) || 9999
      const rankB = Number(b.nationalRank) || 9999
      if (rankA !== rankB) return rankA - rankB
      const starsA = Number(a.stars) || 0
      const starsB = Number(b.stars) || 0
      if (starsA !== starsB) return starsB - starsA
      if (a.recruitYear !== b.recruitYear) {
        return b.recruitYear - a.recruitYear
      }
      return 0
    })
  }, [currentDynasty, selectedTid, teamAbbr, selectedYear, isAllSeasons, playersByName, isOwnTeam])

  const allCommitments = useMemo(() => {
    let filtered
    if (viewMode === 'portal') {
      filtered = allCommitmentsUnfiltered.filter(c => c.previousTeam)
    } else if (viewMode === 'hs') {
      filtered = allCommitmentsUnfiltered.filter(c => !c.previousTeam)
    } else {
      filtered = allCommitmentsUnfiltered
    }

    if (selectedStars.length > 0) {
      filtered = filtered.filter(c => selectedStars.includes(Number(c.stars)))
    }

    if (positionFilter !== 'all') {
      filtered = filtered.filter(c => matchesPositionFilter(positionFilter, c.position))
    }

    // Sort by the chosen key. 'rank' mirrors the base order (national
    // rank, then stars). 'position' groups by football order; 'dev' puts
    // the best dev traits first. All fall back to rank within ties.
    const natRank = (c) => Number(c.nationalRank) || 9999
    const starOf = (c) => Number(c.stars) || 0
    const yearOf = (c) => Number(c.recruitYear) || 0
    const byRank = (a, b) =>
      (natRank(a) - natRank(b)) || (starOf(b) - starOf(a)) || (yearOf(b) - yearOf(a))
    const posIdx = (c) => {
      const i = RECRUIT_POSITION_ORDER.indexOf((c.position || '').toUpperCase())
      return i === -1 ? RECRUIT_POSITION_ORDER.length : i
    }
    const devOf = (c) => DEV_TRAIT_RANK[(c.devTrait || '').toLowerCase()] || 0

    const sorted = [...filtered]
    if (sortBy === 'position') {
      sorted.sort((a, b) => {
        const d = posIdx(a) - posIdx(b)
        if (d !== 0) return d
        const sa = (a.position || '').toUpperCase()
        const sb = (b.position || '').toUpperCase()
        if (sa !== sb) return sa.localeCompare(sb)
        return byRank(a, b)
      })
    } else if (sortBy === 'dev') {
      sorted.sort((a, b) => (devOf(b) - devOf(a)) || byRank(a, b))
    } else {
      sorted.sort(byRank)
    }
    return sorted
  }, [allCommitmentsUnfiltered, viewMode, selectedStars, positionFilter, sortBy])

  const classStats = useMemo(() => {
    // Single pass over allCommitmentsUnfiltered. Was five separate
    // .filter() calls (one per star count), each iterating the whole
    // list — 5× the work for the same result.
    let fiveStars = 0, fourStars = 0, threeStars = 0, twoStars = 0, oneStars = 0
    for (const c of allCommitmentsUnfiltered) {
      switch (Number(c.stars)) {
        case 5: fiveStars++; break
        case 4: fourStars++; break
        case 3: threeStars++; break
        case 2: twoStars++; break
        case 1: oneStars++; break
        default: break
      }
    }
    return { fiveStars, fourStars, threeStars, twoStars, oneStars, total: allCommitmentsUnfiltered.length }
  }, [allCommitmentsUnfiltered])

  // Prefer the CFB27-synced whole-league Top Classes number (same formula,
  // same field this page always used — see cfb27SaveImport.js's
  // mapTeamRecruitingClass) over a locally-recomputed one, so this page and
  // the Top Classes leaderboard can never disagree. Falls back to local
  // computation for dynasties with no synced data (manual/spreadsheet
  // tracking, or a CFB27 dynasty that hasn't synced this year yet).
  const syncedClassStats = !isAllSeasons
    ? currentDynasty?.teams?.[selectedTid]?.byYear?.[selectedYear]?.recruitingClassStats
    : null
  const classScore = useMemo(() => {
    if (isAllSeasons) return 0
    if (syncedClassStats?.score != null) return syncedClassStats.score
    return calculateRecruitingClassScore(allCommitmentsUnfiltered)
  }, [allCommitmentsUnfiltered, isAllSeasons, syncedClassStats])

  const classHistory = useMemo(() => {
    if (!selectedTid) return []
    const rows = []
    availableYears.forEach(year => {
      if (typeof year !== 'number') return
      const yearSyncedStats = currentDynasty?.teams?.[selectedTid]?.byYear?.[year]?.recruitingClassStats
      const commits = flattenClassCommitments(getRecruitingCommitments(currentDynasty, selectedTid, year))
      const score = yearSyncedStats?.score ?? calculateRecruitingClassScore(commits)
      const rank = currentDynasty?.teams?.[selectedTid]?.byYear?.[year]?.recruitingClassRank
        ?? lookupByTeamYear(currentDynasty?.recruitingClassRankByTeamYear, currentDynasty, selectedTid, year) ?? null
      if (commits.length === 0 && !rank && !score) return
      rows.push({ year, score, rank, count: commits.length })
    })
    return rows.sort((a, b) => b.year - a.year)
  }, [availableYears, currentDynasty, selectedTid, teamAbbr])

  if (!currentDynasty) return null

  const findPlayerByName = (name, recruitYear) => {
    if (!name) return null
    const enrollmentYear = recruitYear ? recruitYear + 1 : null

    const matchesTeam = (value) => {
      if (!value) return false
      if (typeof value === 'number') return value === selectedTid
      return value === teamAbbr || getTidFromAbbr(value, currentDynasty) === selectedTid
    }

    return currentDynasty.players?.find(p => {
      if (p.name?.toLowerCase().trim() !== name.toLowerCase().trim()) return false
      if (p.teamsByYear) {
        if (enrollmentYear && matchesTeam(p.teamsByYear[enrollmentYear])) return true
        if (Object.values(p.teamsByYear).some(matchesTeam)) return true
      }
      return matchesTeam(p.team)
    })
  }

  // Same synced-first, manual-fallback rule as classScore above.
  const nationalRank = !isAllSeasons
    ? (currentDynasty?.teams?.[selectedTid]?.byYear?.[selectedYear]?.recruitingClassRank
      ?? lookupByTeamYear(currentDynasty.recruitingClassRankByTeamYear, currentDynasty, selectedTid, selectedYear)
      ?? null)
    : null

  const hasHSandPortal = true

  return (
    <div className="space-y-4">
      {/* Cross-team write warning. Recruiting is per-team; if the user
          isn't assigned to selectedTid, surface that they'd be writing
          on behalf of another coach. Silent for commish/co-commishes. */}
      <TeamPermissionBanner tids={selectedTid ? [selectedTid] : []} />

      <section
        className="card overflow-hidden relative reveal cfb-texture cfb-watermark"
        style={{
          backgroundColor: teamAccent,
          backgroundImage:
            'linear-gradient(120deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0) 44%), linear-gradient(180deg, rgba(0,0,0,0.04) 0%, rgba(0,0,0,0.44) 100%)',
          ...(heroLogo ? { '--cfb-watermark': `url("${heroLogo}")`, '--cfb-watermark-right': '7rem' } : {}),
        }}
      >
        <div className="relative px-6 py-5 sm:px-8 sm:py-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <h1
              className="font-display font-extrabold uppercase leading-none m-0 break-words"
              style={{ color: teamBgText, fontSize: 'clamp(1.6rem, 4vw, 2.6rem)' }}
            >
              Recruiting Class
            </h1>
            <div className="mt-2">
              <span className="group inline-flex items-baseline flex-wrap gap-x-2 text-[clamp(1.1rem,2.2vw,1.5rem)] font-bold" style={{ color: teamBgText, opacity: 0.92 }}>
            {/* Inline year selector (falls back to "All Seasons") */}
            <span className="relative inline-flex items-baseline">
              <span className="tabular-nums" aria-hidden="true">
                {isAllSeasons ? 'All Seasons' : selectedYear}
              </span>
              <svg
                className="ml-1 self-center w-[0.5em] h-[0.5em] opacity-60"
                viewBox="0 0 20 20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.06l3.71-3.83a.75.75 0 111.08 1.04l-4.25 4.39a.75.75 0 01-1.08 0L5.21 8.27a.75.75 0 01.02-1.06z" clipRule="evenodd" />
              </svg>
              <select
                value={selectedYear}
                onChange={(e) => handleYearChange(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                aria-label="Select recruiting year"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer appearance-none"
              >
                {availableYears.length > 0 && <option value="all">All Seasons</option>}
                {availableYears.length > 0 ? (
                  availableYears.map(year => (
                    <option key={year} value={year}>{year}</option>
                  ))
                ) : (
                  <option value={selectedYear}>{selectedYear}</option>
                )}
              </select>
            </span>

            {/* Inline team selector — only a dropdown when there's more than one team */}
            <span className="relative inline-flex items-baseline">
              <span>{teamFullName}</span>
              {allTeamsForPicker.length > 1 && (
                <>
                  <svg
                    className="ml-1 self-center w-[0.5em] h-[0.5em] opacity-60"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.06l3.71-3.83a.75.75 0 111.08 1.04l-4.25 4.39a.75.75 0 01-1.08 0L5.21 8.27a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                  </svg>
                  <select
                    value={selectedTid}
                    onChange={(e) => handleTeamChange(Number(e.target.value))}
                    aria-label="Select team"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer appearance-none"
                  >
                    {allTeamsForPicker.map(t => (
                      <option key={t.tid} value={t.tid}>{t.name}</option>
                    ))}
                  </select>
                </>
              )}
            </span>
              </span>
            </div>
          </div>
          {/* Edit Rank / Edit — manual-entry tools for class rank + commitments.
              Both are already auto-populated by CFB27 sync (recruiting class
              rank via mapTeamRecruitingClass, commitments via
              reconcileRecruitingBoard), so they're pointless on a PC dynasty. */}
          {activeTab !== 'national' && !isViewOnly && !isAllSeasons && !isPcAutoDynasty(currentDynasty) && (
            <div className="self-start sm:self-center flex-shrink-0 flex items-center gap-2">
              <button
                onClick={() => setShowRankModal(true)}
                className="px-4 py-1.5 rounded-lg font-display font-bold uppercase tracking-wide text-sm hover:opacity-90 transition-opacity border"
                style={{ borderColor: teamBgText, color: teamBgText, backgroundColor: 'transparent' }}
              >
                Edit Rank
              </button>
              <button
                onClick={() => setShowEditModal(true)}
                className="px-4 py-1.5 rounded-lg font-display font-bold uppercase tracking-wide text-sm hover:opacity-90 transition-opacity"
                style={{ backgroundColor: teamBgText, color: teamAccent }}
              >
                Edit
              </button>
            </div>
          )}
        </div>

        {/* Commitments / Targets tabs — docked under the hero title */}
        <div className="flex gap-1 px-3 sm:px-5" style={{ borderTop: '1px solid rgba(255,255,255,0.18)' }}>
          {tabOrder.map(t => (
            <button
              key={t.k}
              type="button"
              onClick={() => setActiveTab(t.k)}
              className="relative px-3 sm:px-4 py-2.5 font-display font-bold uppercase whitespace-nowrap transition-opacity"
              style={{ fontSize: '0.8rem', letterSpacing: '0.06em', color: teamBgText, opacity: activeTab === t.k ? 1 : 0.55 }}
            >
              {t.l}
              {activeTab === t.k && <span aria-hidden className="absolute left-2 right-2 bottom-0 h-[2px] rounded-t-sm" style={{ backgroundColor: teamBgText }} />}
            </button>
          ))}
        </div>

        {activeTab === 'commitments' && (
        <div
          className="relative"
          style={{
            borderTop: '1px solid rgba(255,255,255,0.18)',
            color: teamBgText,
            '--text-tertiary': `color-mix(in srgb, ${teamBgText} 66%, transparent)`,
          }}
        >
        {/* Toolbar — stacks vertically on mobile so each block (metrics,
            view toggle, star filters) gets a full-width row instead of
            cramming together and wrapping awkwardly. From md: up they sit
            side-by-side with vertical dividers. */}
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-stretch divide-y md:divide-y-0 md:divide-x divide-white/15">
          {/* Metrics — entire block opens the class history modal */}
          {!isAllSeasons ? (
            <button
              type="button"
              onClick={() => setShowHistoryModal(true)}
              disabled={classHistory.length <= 1}
              className="flex items-center gap-4 sm:gap-6 px-3 sm:px-5 py-3 flex-shrink-0 text-left transition-colors hover:bg-white/10 disabled:cursor-default disabled:hover:bg-transparent"
              title={classHistory.length > 1 ? 'View class scores by season' : 'NCAA Football 25 class score formula'}
              aria-label="View recruiting class history"
            >
              <span className="flex items-baseline gap-2">
                <span className="text-2xl font-black tabular leading-none" style={{ fontFamily: "'Bebas Neue', sans-serif" }}>
                  {nationalRank ? `#${nationalRank}` : '—'}
                </span>
                <span className="label-xs text-txt-tertiary" style={{ letterSpacing: '1.5px' }}>Natl Rank</span>
              </span>
              <span className="flex items-baseline gap-2">
                <span className="text-2xl font-black tabular leading-none" style={{ fontFamily: "'Bebas Neue', sans-serif" }}>
                  {formatRecruitingClassScore(classScore)}
                </span>
                <span className="label-xs text-txt-tertiary" style={{ letterSpacing: '1.5px' }}>Score</span>
              </span>
            </button>
          ) : (
            <div className="flex items-center gap-4 sm:gap-6 px-3 sm:px-5 py-3 flex-shrink-0">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black tabular leading-none" style={{ fontFamily: "'Bebas Neue', sans-serif" }}>
                  {classStats.total}
                </span>
                <span className="label-xs text-txt-tertiary" style={{ letterSpacing: '1.5px' }}>Commits</span>
              </div>
            </div>
          )}

          {/* Top Classes — only ever populated by CFB27 sync, same gate the
              sidebar nav item uses (no manual-entry path exists). Toggles an
              inline panel in place rather than navigating away — clicking
              again closes it and you're still on Commitments, never left it. */}
          {!isAllSeasons && isPcAutoDynasty(currentDynasty) && (
            <div className="flex items-center px-3 sm:px-4 py-3 flex-shrink-0">
              <button
                type="button"
                onClick={() => setShowTopClasses(v => !v)}
                className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10"
                style={showTopClasses ? { backgroundColor: teamBgText, color: teamAccent } : { border: `1px solid ${teamBgText}55` }}
              >
                Top Classes
              </button>
            </div>
          )}

          {/* View toggle */}
          {hasHSandPortal && (
            <div className="flex items-center gap-1 px-3 sm:px-4 py-3 flex-shrink-0">
              {VIEW_MODE_OPTIONS.map(opt => {
                const active = viewMode === opt.value
                const count = opt.value === 'both'
                  ? allCommitmentsUnfiltered.length
                  : opt.value === 'hs'
                    ? allCommitmentsUnfiltered.filter(c => !c.previousTeam).length
                    : allCommitmentsUnfiltered.filter(c => c.previousTeam).length
                return (
                  <button
                    key={opt.value}
                    onClick={() => setViewMode(opt.value)}
                    className={`px-2.5 py-1 rounded-sm text-[11px] font-semibold uppercase tracking-wider transition-colors ${
                      active ? '' : 'hover:bg-white/10'
                    }`}
                    style={active ? { backgroundColor: teamBgText, color: teamAccent } : undefined}
                  >
                    {opt.label} <span className="tabular opacity-70">{count}</span>
                  </button>
                )
              })}
            </div>
          )}

          {/* Star filter — single dropdown (All / 5 / 4 / …) so the toolbar
              stays one row tall instead of stacking five star chips. Drives
              the same selectedStars filter: [] = All, [n] = that tier.
              flex-shrink-0 (not flex-1 min-w-0) so the select sizes to its
              content and doesn't get squeezed/clipped. */}
          {/* Phones: the three filters share one row as a 3-up grid instead
              of stacking as three full-width dropdowns. From md the wrapper
              dissolves (display: contents) and each filter is its own
              divided toolbar cell again. */}
          {/* Touch phones use 16px form text (no iOS focus-zoom), and three
              selects don't fit one row at that size — there Sort drops to its
              own row. */}
          <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.1fr)_minmax(0,1.1fr)] [@media(pointer:coarse)]:grid-cols-2 gap-2 px-3 py-3 md:contents">
          <div className="flex items-center gap-1.5 min-w-0 md:px-4 md:py-3 md:flex-shrink-0 md:border-l md:border-white/15">
            <span className="label-xs text-txt-tertiary hidden md:inline" style={{ letterSpacing: '1.5px' }}>Stars</span>
            <Select
              size="sm"
              style={filterSelectStyle}
              value={selectedStars.length === 1 ? String(selectedStars[0]) : 'all'}
              onChange={(e) => setSelectedStars(e.target.value === 'all' ? [] : [Number(e.target.value)])}
              aria-label="Filter by star rating"
            >
              <option value="all">All ({classStats.total})</option>
              <option value="5">5 ★ ({classStats.fiveStars})</option>
              <option value="4">4 ★ ({classStats.fourStars})</option>
              <option value="3">3 ★ ({classStats.threeStars})</option>
              <option value="2">2 ★ ({classStats.twoStars})</option>
              <option value="1">1 ★ ({classStats.oneStars})</option>
            </Select>
          </div>

          {/* Position filter — Offense/Defense/Special Teams plus finer groups. */}
          <div className="flex items-center gap-1.5 min-w-0 md:px-4 md:py-3 md:flex-shrink-0 md:border-l md:border-white/15">
            <span className="label-xs text-txt-tertiary hidden md:inline" style={{ letterSpacing: '1.5px' }}>Pos</span>
            <Select
              size="sm"
              style={filterSelectStyle}
              value={positionFilter}
              onChange={(e) => setPositionFilter(e.target.value)}
              aria-label="Filter by position"
            >
              {POSITION_FILTER_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </Select>
          </div>

          {/* Sort control — anchored to the right edge on desktop. */}
          <div className="flex items-center gap-1.5 min-w-0 [@media(pointer:coarse)]:col-span-2 md:px-4 md:py-3 md:flex-shrink-0 md:ml-auto md:border-l md:border-white/15">
            <span className="label-xs text-txt-tertiary hidden md:inline" style={{ letterSpacing: '1.5px' }}>Sort</span>
            <Select
              size="sm"
              style={filterSelectStyle}
              value={sortBy}
              onChange={(e) => handleSortChange(e.target.value)}
              aria-label="Sort recruits"
            >
              <option value="rank">Recruit Rank</option>
              <option value="position">Position</option>
              <option value="dev">Dev Trait</option>
            </Select>
          </div>
          </div>
        </div>
      </div>
        )}

        {/* Targets (Big Board) toolbar — same technique as Commitments'
            toolbar above: a plain div inheriting the hero's own background,
            separated only by a hairline border-top, so there's no seam. */}
        {activeTab === 'targets' && (
        <div
          className="relative"
          style={{
            borderTop: '1px solid rgba(255,255,255,0.18)',
            color: teamBgText,
            '--text-tertiary': `color-mix(in srgb, ${teamBgText} 66%, transparent)`,
          }}
        >
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-stretch divide-y md:divide-y-0 md:divide-x divide-white/15">
          <div className="flex items-center gap-2 px-3 sm:px-5 py-3 flex-shrink-0">
            <span className="font-display font-black uppercase" style={{ fontSize: '14px', letterSpacing: '0.02em' }}>Big Board</span>
            <span className="label-xs text-txt-tertiary" style={{ letterSpacing: '1.5px' }}>{boardStats.total} Recruits</span>
          </div>

          {/* View toggle — same Both/High School/Portal split as the
              Commitments tab, same `previousTeam` truthy/falsy test. */}
          {hasHSandPortal && (
            <div className="flex items-center gap-1 px-3 sm:px-4 py-3 flex-shrink-0">
              {VIEW_MODE_OPTIONS.map(opt => {
                const active = viewMode === opt.value
                const count = opt.value === 'both' ? boardStats.bothCount : opt.value === 'hs' ? boardStats.hsCount : boardStats.portalCount
                return (
                  <button
                    key={opt.value}
                    onClick={() => setViewMode(opt.value)}
                    className={`px-2.5 py-1 rounded-sm text-[11px] font-semibold uppercase tracking-wider transition-colors ${
                      active ? '' : 'hover:bg-white/10'
                    }`}
                    style={active ? { backgroundColor: teamBgText, color: teamAccent } : undefined}
                  >
                    {opt.label} <span className="tabular opacity-70">{count}</span>
                  </button>
                )
              })}
            </div>
          )}

          <div className="flex items-center gap-1.5 px-3 sm:px-4 py-3 flex-shrink-0">
            <span className="label-xs text-txt-tertiary hidden sm:inline" style={{ letterSpacing: '1.5px' }}>Pos</span>
            <Select
              size="sm"
              style={filterSelectStyle}
              value={positionFilter}
              onChange={(e) => setPositionFilter(e.target.value)}
              aria-label="Filter by position"
            >
              {POSITION_FILTER_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </Select>
          </div>
          <div className="flex items-center gap-1.5 px-3 sm:px-4 py-3 flex-shrink-0 md:ml-auto">
            <span className="label-xs text-txt-tertiary hidden sm:inline" style={{ letterSpacing: '1.5px' }}>Sort</span>
            <Select
              size="sm"
              style={filterSelectStyle}
              value={boardStats.sortBy}
              onChange={(e) => boardActionsRef.current.setSortBy?.(e.target.value)}
              aria-label="Sort targets"
            >
              <option value="scoutscore">{currentDynasty?.scoutStaffEnabled ? 'Scout Grade' : 'ScoutScore'}</option>
              <option value="national">National Rank</option>
              <option value="priority">My Priority</option>
            </Select>
          </div>
          {!isViewOnly && !isPcAutoDynasty(currentDynasty) && openTargets.length > 0 && (
            <div className="flex items-center px-3 sm:px-4 py-3 flex-shrink-0">
              <button
                type="button"
                onClick={() => setShowResolveModal(true)}
                className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10"
                style={{ border: `1px solid ${teamBgText}55` }}
              >
                New commits? ({openTargets.length})
              </button>
            </div>
          )}
          {isOwnTeam && !isViewOnly && !isPcAutoDynasty(currentDynasty) && (
            <div className="flex items-center px-3 sm:px-4 py-3 flex-shrink-0">
              <button
                type="button"
                onClick={() => boardActionsRef.current.openClearAll?.()}
                disabled={boardStats.openCount === 0}
                title={boardStats.openCount === 0 ? 'No open targets to clear' : 'Clear all open targets'}
                className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10 disabled:opacity-40"
                style={{ border: `1px solid ${teamBgText}55` }}
              >
                Clear All
              </button>
            </div>
          )}
        </div>
        </div>
        )}

        {activeTab === 'national' && (
        <div className="relative" style={{ borderTop: '1px solid rgba(255,255,255,0.18)', color: teamBgText }}>
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-stretch divide-y md:divide-y-0 md:divide-x divide-white/15">
          <div className="flex items-center gap-1 flex-wrap px-3 sm:px-4 py-3">
            {BOARD_FILTERS.map(opt => {
              const active = boardFilter.value === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setParam('board', opt.value, 'all')}
                  className={`px-2.5 py-1 rounded-sm text-[11px] font-semibold uppercase tracking-wider transition-colors ${active ? '' : 'hover:bg-white/10'}`}
                  style={active ? { backgroundColor: teamBgText, color: teamAccent } : undefined}
                >
                  {opt.label} <span className="tabular opacity-70">{boardRows.filter(opt.test).length}</span>
                </button>
              )
            })}
          </div>
          <div className="flex items-center gap-1.5 px-3 sm:px-4 py-3 flex-shrink-0">
            <Select size="sm" style={filterSelectStyle} value={positionFilter} onChange={(e) => setPositionFilter(e.target.value)} aria-label="Filter by position">
              {POSITION_FILTER_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
            </Select>
          </div>
          {!isViewOnly && !isAllSeasons && boardRows.length > 0 && (
            <div className="flex items-center px-3 sm:px-4 py-3 flex-shrink-0 md:ml-auto">
              <button
                type="button"
                onClick={() => setShowBoardModal(true)}
                className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10"
                style={{ border: `1px solid ${teamBgText}55` }}
              >
                Add or update recruits
              </button>
            </div>
          )}
        </div>
        </div>
        )}

        {/* Outlook / Database / Thresholds / Scouting Needs toolbars — same
            attached technique, bridged to each Scout Staff sub-page via
            staffActionsRef/staffStats (see ScoutStaff.jsx). */}
        {activeTab === 'outlook' && (
        <div
          className="relative"
          style={{
            borderTop: '1px solid rgba(255,255,255,0.18)',
            color: teamBgText,
            '--text-tertiary': `color-mix(in srgb, ${teamBgText} 66%, transparent)`,
          }}
        >
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-stretch divide-y md:divide-y-0 md:divide-x divide-white/15">
          <div className="flex items-center px-3 sm:px-5 py-3 flex-shrink-0">
            <span className="font-display font-black uppercase" style={{ fontSize: '14px', letterSpacing: '0.02em' }}>Program Outlook</span>
          </div>
          <div className="flex items-center gap-2 px-3 sm:px-5 py-3 flex-shrink-0 md:ml-auto">
            <button
              type="button"
              onClick={() => staffActionsRef.current.openHelp?.()}
              className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10"
              style={{ border: `1px solid ${teamBgText}55` }}
            >
              Help
            </button>
            <button
              type="button"
              onClick={() => staffActionsRef.current.toggleConfig?.()}
              className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10"
              style={staffStats.showConfig ? { backgroundColor: teamBgText, color: teamAccent } : { border: `1px solid ${teamBgText}55` }}
            >
              Configure
            </button>
          </div>
        </div>
        </div>
        )}

        {activeTab === 'database' && (
        <div
          className="relative"
          style={{
            borderTop: '1px solid rgba(255,255,255,0.18)',
            color: teamBgText,
            '--text-tertiary': `color-mix(in srgb, ${teamBgText} 66%, transparent)`,
          }}
        >
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-stretch divide-y md:divide-y-0 md:divide-x divide-white/15">
          <div className="flex items-center px-3 sm:px-5 py-3 flex-shrink-0">
            <span className="font-display font-black uppercase" style={{ fontSize: '14px', letterSpacing: '0.02em' }}>Recruiting Database</span>
          </div>
          <div className="flex items-center gap-2 px-3 sm:px-5 py-3 flex-shrink-0 flex-wrap md:ml-auto">
            {/* Add / Batch Edit are manual-entry tools — pointless (and
                confusing) on a CFB27 PC dynasty, where every Database row is
                populated automatically by Sync from Save. */}
            {!isPcAutoDynasty(currentDynasty) && (
              <>
                <button type="button" onClick={() => staffActionsRef.current.openAdd?.()} className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10" style={{ border: `1px solid ${teamBgText}55` }}>Add</button>
                <button type="button" onClick={() => staffActionsRef.current.openBatchEdit?.()} className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10" style={{ border: `1px solid ${teamBgText}55` }}>Batch Edit</button>
              </>
            )}
            <button type="button" onClick={() => staffActionsRef.current.exportJson?.()} className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10" style={{ border: `1px solid ${teamBgText}55` }}>Export JSON</button>
            <button type="button" onClick={() => staffActionsRef.current.restoreJson?.()} disabled={!!staffStats.restoringJson} className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10 disabled:opacity-50" style={{ border: `1px solid ${teamBgText}55` }}>
              {staffStats.restoringJson ? 'Reading…' : 'Restore from JSON'}
            </button>
            <button type="button" onClick={() => staffActionsRef.current.openHelp?.()} className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10" style={{ border: `1px solid ${teamBgText}55` }}>Help</button>
          </div>
        </div>
        </div>
        )}

        {activeTab === 'thresholds' && (
        <div
          className="relative"
          style={{
            borderTop: '1px solid rgba(255,255,255,0.18)',
            color: teamBgText,
            '--text-tertiary': `color-mix(in srgb, ${teamBgText} 66%, transparent)`,
          }}
        >
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-stretch divide-y md:divide-y-0 md:divide-x divide-white/15">
          <div className="flex items-center px-3 sm:px-5 py-3 flex-shrink-0">
            <span className="font-display font-black uppercase" style={{ fontSize: '14px', letterSpacing: '0.02em' }}>Threshold Lookup</span>
          </div>
          <div className="flex items-center gap-2 px-3 sm:px-5 py-3 flex-shrink-0 md:ml-auto">
            <button type="button" onClick={() => staffActionsRef.current.openHelp?.()} className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10" style={{ border: `1px solid ${teamBgText}55` }}>Help</button>
            <button type="button" onClick={() => staffActionsRef.current.openKey?.()} className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10" style={{ border: `1px solid ${teamBgText}55` }}>Key</button>
            <button type="button" onClick={() => staffActionsRef.current.openLearned?.()} className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10" style={{ border: `1px solid ${teamBgText}55` }}>Learned</button>
          </div>
        </div>
        </div>
        )}

        {activeTab === 'counts' && (
        <div
          className="relative"
          style={{
            borderTop: '1px solid rgba(255,255,255,0.18)',
            color: teamBgText,
            '--text-tertiary': `color-mix(in srgb, ${teamBgText} 66%, transparent)`,
          }}
        >
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-stretch divide-y md:divide-y-0 md:divide-x divide-white/15">
          <div className="flex items-center gap-2 px-3 sm:px-5 py-3 flex-shrink-0">
            <span className="font-display font-black uppercase" style={{ fontSize: '14px', letterSpacing: '0.02em' }}>Scouting Needs</span>
            <span className="label-xs text-txt-tertiary" style={{ letterSpacing: '1.5px' }}>{staffStats.total ?? 0} Recruits</span>
          </div>
          <div className="flex items-center gap-2 px-3 sm:px-5 py-3 flex-shrink-0 md:ml-auto">
            <button type="button" onClick={() => staffActionsRef.current.openHelp?.()} className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-colors hover:bg-white/10" style={{ border: `1px solid ${teamBgText}55` }}>Help</button>
          </div>
        </div>
        </div>
        )}
      </section>

      {activeTab === 'commitments' && showTopClasses && (
        <TopClassesBody dynasty={currentDynasty} year={selectedYear} pathPrefix={pathPrefix} />
      )}

      {activeTab === 'commitments' ? (
        allCommitments.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3 stagger-reveal">
          {allCommitments.map((recruit, index) => {
            const player = findPlayerByName(recruit.name, recruit.recruitYear)
            // pid is resolved two ways: the lenient _findPlayer match baked
            // onto the commitment during construction (recruit.pid), and the
            // stricter name lookup above. Use whichever resolves so the whole
            // tile links to the recruit's player page.
            const linkPid = recruit.pid || player?.pid
            const teamsData = currentDynasty?.teams || currentDynasty?.customTeams
            // The card itself (identity → ranks → scouting → footer) is the
            // shared RecruitCard; the Targets tab renders the exact same card.
            const cardContent = (
              <RecruitCard
                recruit={recruit}
                player={player}
                bg={teamAccent}
                text={teamBgText}
                teamsData={teamsData}
                teamLogo={heroLogo}
                isAllSeasons={isAllSeasons}
                interactive={!!linkPid}
                playStyle={playStyle}
                model={scoutModel}
                scoutStaffEnabled={scoutStaffEnabled}
                weightsMap={weightsMap}
                pool={revealedPool}
                graphicUrl={linkPid ? (currentDynasty.commitGraphics?.[linkPid] || null) : null}
                onOpenGraphic={linkPid ? () => {
                  const target = { recruit, pid: linkPid, headshot: player?.pictureUrl || recruit.pictureUrl || '' }
                  // Existing graphic -> full-screen view; none yet -> straight to the editor.
                  if (currentDynasty.commitGraphics?.[linkPid]) setGraphicViewer(target)
                  else setGraphicRecruit(target)
                } : null}
                // Opens the confirm dialog below. Deliberately NOT gated on
                // linkPid: a commitment entered by hand may have no player
                // record at all, and those are exactly the ones a user needs
                // to take back off the board. A card that is only here because
                // of the team history of a player who already enrolled has no
                // commitment to take back.
                onRemove={!isViewOnly && (recruit.commitmentWeek != null || recordAfterRemoval(recruit, linkPid))
                  ? () => setRemoveTarget({ recruit, pid: linkPid || null })
                  : null}
              />
            )

            return (
              <div key={`${recruit.name}-${index}`} className="relative">
                {linkPid ? (
                  <Link to={`${pathPrefix}/player/${linkPid}`} className="block">
                    {cardContent}
                  </Link>
                ) : cardContent}
              </div>
            )
          })}
        </div>
      ) : (
        <Card>
          <EmptyState
            title={viewMode === 'portal' ? 'No transfer portal commits' : viewMode === 'hs' ? 'No HS commitments yet' : 'No commitments yet'}
            message={!isOwnTeam
              ? null
              : isPcAutoDynasty(currentDynasty)
                ? 'Commitments come in with each Sync from Save.'
                : 'Log commitments from the dashboard each week as recruits commit.'}
          />
        </Card>
        )
      ) : activeTab === 'national' ? (
        <NationalBoard
          rows={visibleBoardRows}
          total={boardRows.length}
          showYear={isAllSeasons}
          teams={currentDynasty.teams}
          pathPrefix={pathPrefix}
          onEdit={!isViewOnly && !isAllSeasons ? () => setShowBoardModal(true) : null}
        />
      ) : ['database', 'outlook', 'thresholds', 'counts'].includes(activeTab) ? (
        scoutStaffEnabled ? (
          <Suspense fallback={<div className="py-12 text-center text-sm text-txt-tertiary">Loading Scout Staff…</div>}>
            <ScoutStaff year={selectedYear} section={activeTab} onNavigate={setActiveTab} toolbarActionsRef={staffActionsRef} onToolbarReady={fields => setStaffStats(s => ({ ...s, ...fields }))} />
          </Suspense>
        ) : (
          <Card>
            <EmptyState title="Scout Staff is not enabled for this dynasty" />
          </Card>
        )
      ) : (
        <ScoutBoard
          dynasty={currentDynasty}
          year={selectedYear}
          userTid={selectedTid}
          pathPrefix={pathPrefix}
          positionFilter={positionFilter}
          recruitTypeFilter={viewMode}
          viewingOwnTeam={isOwnTeam}
          onResolveTargets={!isViewOnly && openTargets.length > 0 ? () => setShowResolveModal(true) : null}
          resolveCount={openTargets.length}
          scoutStaffEnabled={scoutStaffEnabled}
          boardActionsRef={boardActionsRef}
          onBoardReady={setBoardStats}
        />
      )}

      {showBoardModal && (
        <NationalBoardModal isOpen onClose={() => setShowBoardModal(false)} onSave={saveNationalBoard} year={Number(selectedYear)} />
      )}

      <TargetResolutionModal
        isOpen={showResolveModal}
        onClose={() => setShowResolveModal(false)}
        targets={openTargets}
        dynastyTeams={currentDynasty?.teams}
        userTid={selectedTid}
        onResolve={handleResolveTargets}
      />

      <RecruitingCommitmentsModal
        isOpen={showEditModal}
        onClose={() => setShowEditModal(false)}
        onSave={handleRecruitingSave}
        currentYear={selectedYear}
        currentPhase="offseason"
        currentWeek={5}
        commitmentKey="edit"
        recruitingLabel={`${selectedYear} Recruiting Class`}
        existingCommitments={allCommitmentsUnfiltered}
        teamColors={{ primary: 'var(--text-primary)', secondary: 'var(--team-secondary)' }}
      />

      <RecruitingClassRankModal
        isOpen={showRankModal}
        onClose={() => setShowRankModal(false)}
        onSave={handleRankSave}
        currentRank={nationalRank}
        seasonLabel={!isAllSeasons ? `${selectedYear} ${teamFullName}` : ''}
        teamColors={teamColorsRaw}
      />

      <CommitGraphicViewer
        isOpen={!!graphicViewer}
        onClose={() => setGraphicViewer(null)}
        url={graphicViewer?.pid ? (currentDynasty.commitGraphics?.[graphicViewer.pid] || '') : ''}
        onEdit={!isViewOnly ? () => { setGraphicRecruit(graphicViewer); setGraphicViewer(null) } : null}
      />

      <CommitGraphicModal
        isOpen={!!graphicRecruit}
        onClose={() => setGraphicRecruit(null)}
        recruit={graphicRecruit?.recruit}
        headshot={graphicRecruit?.headshot}
        schoolName={commitSchoolName}
        graphicUrl={graphicRecruit?.pid ? (currentDynasty.commitGraphics?.[graphicRecruit.pid] || '') : ''}
        onSave={(url) => saveCommitGraphic(graphicRecruit?.pid, url)}
        canEdit={!isViewOnly}
        accent={teamAccent}
      />

      <Modal
        isOpen={!!removeTarget}
        onClose={() => { if (!removing) setRemoveTarget(null) }}
        title="Remove commitment"
      >
        <div className="space-y-4">
          <p className="text-sm text-txt-secondary">
            Remove <span className="font-semibold text-txt-primary">{removeTarget?.recruit?.name}</span> from your commitments? {removeNote} This cannot be undone.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRemoveTarget(null)} disabled={removing}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => handleRemoveCommit(removeTarget.recruit, removeTarget.pid)}
              disabled={removing}
            >
              {removing ? 'Removing…' : 'Remove'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={showHistoryModal}
        onClose={() => setShowHistoryModal(false)}
        title={(() => {
          const logo = selectedTid ? getTeamLogoByTid(selectedTid, teamsSource) : null
          return (
            <span className="inline-flex items-center gap-3">
              {logo && <img src={logo} alt="" className="w-8 h-8 object-contain flex-shrink-0" />}
              Class History
            </span>
          )
        })()}
        size="md"
      >
        {classHistory.length === 0 ? (
          <p className="text-sm text-txt-secondary">No recruiting class data recorded yet.</p>
        ) : (() => {
          const maxScore = Math.max(...classHistory.map(r => Number(r.score) || 0), 1)
          return (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-[3.5rem_3rem_1fr_3rem] gap-3 items-center px-1">
                <span className="label-xs text-txt-tertiary" style={{ letterSpacing: '1.5px' }}>Year</span>
                <span className="label-xs text-txt-tertiary" style={{ letterSpacing: '1.5px' }}>Rank</span>
                <span className="label-xs text-txt-tertiary" style={{ letterSpacing: '1.5px' }}>Score</span>
                <span className="label-xs text-txt-tertiary text-right" style={{ letterSpacing: '1.5px' }}>Commits</span>
              </div>

              <div className="flex flex-col gap-1.5 -mt-3">
                {classHistory.map(row => {
                  const isCurrent = row.year === selectedYear
                  const score = Number(row.score) || 0
                  const barPct = maxScore > 0 ? Math.max(4, (score / maxScore) * 100) : 0
                  const isTopTen = row.rank && row.rank <= 10
                  return (
                    <button
                      key={row.year}
                      type="button"
                      onClick={() => {
                        setShowHistoryModal(false)
                        navigate(`${pathPrefix}/recruiting/${selectedTid}/${row.year}`)
                      }}
                      className="grid grid-cols-[3.5rem_3rem_1fr_3rem] gap-3 items-center px-1 py-3 rounded-md text-left transition-all hover:bg-surface-3 group relative overflow-hidden"
                      style={{
                        backgroundColor: isCurrent ? 'var(--surface-3)' : 'transparent',
                      }}
                    >
                      {isCurrent && (
                        <div
                          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r"
                          style={{ backgroundColor: 'var(--text-primary)' }}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className="text-2xl font-black tabular leading-none pl-2"
                        style={{
                          fontFamily: "'Bebas Neue', sans-serif",
                          color: isCurrent ? 'var(--text-primary)' : 'var(--text-primary)',
                        }}
                      >
                        {row.year}
                      </span>
                      <span
                        className="text-sm font-semibold tabular inline-flex items-center justify-center px-2 py-0.5 rounded-full"
                        style={{
                          color: isTopTen ? 'var(--text-primary)' : 'var(--text-secondary)',
                          backgroundColor: isTopTen ? 'var(--surface-3)' : 'transparent',
                          border: isTopTen ? '1px solid var(--text-primary)' : '1px solid transparent',
                          minWidth: '2.5rem',
                        }}
                      >
                        {row.rank ? `#${row.rank}` : '—'}
                      </span>
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex-1 h-2 rounded-full bg-surface-3 overflow-hidden min-w-0">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${barPct}%`,
                              backgroundColor: 'var(--text-primary)',
                              opacity: isCurrent ? 1 : 0.55,
                            }}
                          />
                        </div>
                        <span
                          className="text-base font-black tabular flex-shrink-0 text-right tabular-nums"
                          style={{
                            fontFamily: "'Bebas Neue', sans-serif",
                            color: 'var(--text-primary)',
                            minWidth: '3.5rem',
                          }}
                        >
                          {formatRecruitingClassScore(row.score)}
                        </span>
                      </div>
                      <span className="text-sm text-txt-secondary tabular-nums text-right pr-1">
                        {row.count}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })()}
      </Modal>
    </div>
  )
}
