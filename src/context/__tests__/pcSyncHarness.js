// Runs the provider's real PC sync against made-up saves: a hook runtime just
// big enough to call DynastyProvider's handlers, an in-memory device store, and
// builders for the rows the save parser returns. Doesn't import the provider:
// it is loaded from the mocks the provider itself waits for.
import React from 'react'
import { initializeDynastyTeams, getTidFromTeamName } from '../../data/teamRegistry'

const clone = (x) => JSON.parse(JSON.stringify(x))
const store = { dynasties: [] }
export const storageMock = {
  indexedDBStorage: {
    getDynasties: async () => clone(store.dynasties),
    saveDynasties: async (list) => { store.dynasties = clone(list) },
  },
  storageService: {},
}

function mount(DynastyProvider, dynasty) {
  store.dynasties = [clone(dynasty)]
  // dynasties and currentDynasty are the provider's first two states.
  const seed = [[dynasty], dynasty]
  const cells = []
  let idx = 0
  let states = 0
  const cell = (make) => (cells[idx] ||= make(), cells[idx++])
  const dispatcher = {
    useState(init) {
      const c = cell(() => {
        const n = states++
        return { v: n < 2 ? seed[n] : (typeof init === 'function' ? init() : init) }
      })
      return [c.v, (next) => { c.v = typeof next === 'function' ? next(c.v) : next }]
    },
    useRef: (v) => cell(() => ({ current: v })),
    useEffect() { idx++ },
    useLayoutEffect() { idx++ },
    useMemo(f) { idx++; return f() },
    useCallback(f) { idx++; return f },
    useContext: (c) => c._currentValue,
  }
  const current = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher
  return () => {
    idx = 0
    const prev = current.current
    current.current = dispatcher
    try { return DynastyProvider({ children: null }).props.value } finally { current.current = prev }
  }
}

/** The provider's value for a dynasty, plus sync(save) → the dynasty after it. */
export function openDynasty(DynastyProvider, dynasty) {
  const value = mount(DynastyProvider, dynasty)
  return {
    value,
    async sync(save) {
      await value().syncDynastyFromCFB27Save(dynasty.id, clone(save))
      return value().currentDynasty
    },
  }
}

const SCHOOLS = [
  ['Ohio State', 'Buckeyes'], ['Michigan', 'Wolverines'], ['Penn State', 'Nittany Lions'], ['Oregon', 'Ducks'],
  ['Georgia', 'Bulldogs'], ['Alabama', 'Crimson Tide'], ['Texas', 'Longhorns'], ['Clemson', 'Tigers'],
  ['LSU', 'Tigers'], ['Oklahoma', 'Sooners'], ['Tennessee', 'Volunteers'], ['Notre Dame', 'Fighting Irish'],
  ['Miami', 'Hurricanes'], ['Florida', 'Gators'], ['Auburn', 'Tigers'], ['Iowa', 'Hawkeyes'],
  ['Wisconsin', 'Badgers'], ['Nebraska', 'Cornhuskers'], ['Washington', 'Huskies'], ['USC', 'Trojans'],
  ['UCLA', 'Bruins'], ['Baylor', 'Bears'], ['Kansas', 'Jayhawks'], ['Utah', 'Utes'], ['Duke', 'Blue Devils'],
  ['Army', 'Black Knights'], ['Navy', 'Midshipmen'],
]
export const ARMY = 25
export const NAVY = 26
const teams = initializeDynastyTeams('cfb27')
/** App tid of each made-up save team id (its index in SCHOOLS). */
export const TID = SCHOOLS.map(([school, nick]) => Number(getTidFromTeamName(`${school} ${nick}`, teams)))
/** The user coaches save team 0. */
export const USER = TID[0]

export function pcDynasty(over = {}) {
  const t = clone(teams)
  t[USER] = { ...t[USER], userId: 'currentUser' }
  return {
    id: '1', storageType: 'local', gameEdition: 'cfb27', platform: 'pc', startYear: 2026,
    currentYear: 2026, currentPhase: 'preseason', currentWeek: 0, currentTid: USER, coachPosition: 'HC',
    teams: t, players: [], games: [], ...over,
  }
}

export const player = (team, first, last, over = {}) => ({
  asset_name: `${last}${first}_${first.length}${last.length}`, first_name: first, last_name: last,
  team_id: team, team: SCHOOLS[team]?.[0] ?? 'FCS West', team_nick: SCHOOLS[team]?.[1] ?? null,
  position: 'QB', year: 'Junior', redshirt: 'Eligible', height: 74, weight: 40, stars: 'THREE_STAR',
  ovr: 80, jersey: 7, ratings: { Speed: 80 }, dev_trait: 'Normal', hometown: 'Lima', home_state: 'Ohio', ...over,
})
export const oneEach = () => SCHOOLS.map((_, i) => player(i, `Al${String.fromCharCode(65 + i)}`, 'Starter'))

export const game = (week, home, away, over = {}) => ({
  week, weekType: 'RegularSeason', status: 'Unplayed', homeTeamId: home, awayTeamId: away,
  homeTeam: SCHOOLS[home][0], awayTeam: SCHOOLS[away][0], homeScore: 0, awayScore: 0,
  gameDateMonth: 9, gameDateDay: week, timeOfDayMinutes: 720, ...over,
})
export const played = (week, home, away, homeScore, awayScore, over = {}) =>
  game(week, home, away, { status: 'Played', homeScore, awayScore, ...over })
export const bowl = (week, home, away, over = {}) => ({
  ...played(week, home, away, 30, 10), weekType: `BowlSeason${week - 16}`,
  isPlayoffBowl: false, playoffBracketSlot: null, bowlName: 'Citrus Bowl', ...over,
})
/** First round + quarterfinals for seeds 1-12 (`seed[n]` is a save team id). */
export function bracket(seed, { finished = true } = {}) {
  const row = (slot, week, home, away, bowlName) => bowl(week, home, away, {
    isPlayoffBowl: true, playoffBracketSlot: slot, bowlName,
    ...(finished ? {} : { status: 'Unplayed', homeScore: 0, awayScore: 0 }),
  })
  const byes = [[4, 1, 8, 'Peach Bowl'], [5, 2, 7, 'Rose Bowl'], [6, 3, 6, 'Cotton Bowl'], [7, 4, 5, 'Fiesta Bowl']]
  return [
    row(0, 17, seed[8], seed[9], 'CFP First Round'), row(1, 17, seed[7], seed[10], 'CFP First Round'),
    row(2, 17, seed[6], seed[11], 'CFP First Round'), row(3, 17, seed[5], seed[12], 'CFP First Round'),
    ...byes.map(([slot, host, opp, name]) => (finished
      ? row(slot, 18, seed[host], seed[opp], name)
      : { ...row(slot, 18, seed[host], seed[opp], name), awayTeamId: null })),
  ]
}

const WEEK_TYPE = { preseason: 'PreSeason', regular: 'RegularSeason', ccg: 'ConferenceChampionship', offseason: 'OffSeason' }
/** A parsed save. `when` is e.g. [2026, 'regular', 5] or [2026, 'bowl', 2]. */
export function saveAt([year, part, week = 0], over = {}) {
  const season = part === 'bowl' ? { week: 16 + week, weekType: `BowlSeason${week}` }
    : part === 'ccg' ? { week: 15, weekType: WEEK_TYPE.ccg }
      : { week, weekType: WEEK_TYPE[part] }
  return {
    players: oneEach(), season: { year, conferenceChampionshipWeek: 15, ...season }, games: [],
    teamRankings: {}, cfpRankings: {}, recruitingBoard: [], leavingPlayers: [], heismanWatch: [],
    conferences: [{ name: 'Big Ten', teamIds: [0, 1, 2, 3] }, { name: 'SEC', teamIds: [4, 5, 6] }], ...over,
  }
}

/** A passing line for the parser's playerStatsByWeek. */
export const passing = (team, first, last, yards) => ({
  team_id: team, source: 'offensive', first_name: first, last_name: last, raw: { PASSATTEMPTS: 20, PASSYARDS: yards },
})
export const statsFor = (week, players) => ({
  computedWeeks: [week], teamStatsByWeek: { [week]: {} }, playerStatsByWeek: { [week]: players },
})

/** A recruiting-board row for a high school recruit; `stage` as the save writes it. */
export const recruit = (first, stage, over = {}) => ({
  asset_name: '', first_name: first, last_name: 'Recruit', position: 'WR', recruit_class: 'HighSchool',
  recruit_stage: stage, committed_team_id: 0, top_schools: [{ team_id: 0 }], ratings: {}, height: 72, weight: 30,
  hometown: 'Lima', home_state: 'Ohio', stars: 'FOUR_STAR', ...over,
})
