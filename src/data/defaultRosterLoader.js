// Lazy-loads the bundled per-team default rosters
// (src/data/defaultRosters/{tid}.json) and shapes each player into an app
// player object (teamsByYear / classByYear / overallByYear / devTraitByYear,
// entryReason: 'created'). It mirrors saveRoster()'s new-player shape with one
// deliberate exception: it does NOT stamp a `transfer_in` arrival movement —
// these are the dynasty's STARTING roster, not portal transfers, so the player
// page must not badge them all "Portal Transfer".
//
// import.meta.glob keeps every team file in its own lazy chunk. The
// single-team path (buildDefaultRosterPlayers) fetches only the user's team
// JSON at dynasty-creation time; the whole-country path
// (buildAllDefaultRosterPlayers, cfb27 only) fetches every team's chunk in
// parallel so a CFB 27 dynasty is fully rostered from day one.
import { mapPortraitUrl } from './cfb27SaveImport'
import { applyRosterPatch } from './rosterPatch'
import cfb27RosterWeekIndex from './cfb27RosterWeeks/index.json'

const rosterFiles = import.meta.glob('./defaultRosters/*.json')
// CFB 27 launch rosters carry the full per-player attribute set (parsed from the
// CFB27 Player Ratings workbook). Selected only for cfb27 dynasties; every team
// is its own lazy chunk.
const cfb27RosterFiles = import.meta.glob('./cfb27Rosters/*.json')

// The cfb27Rosters files are EA's newest roster update. The game locks a
// dynasty to the roster it was started with, so a dynasty can instead start
// from an older update: each older week ships a patch that turns the next
// week's rosters into its own (see rosterPatch.js). index.json lists the
// weeks oldest first; `latest` is the one the team files hold.
const cfb27WeekPatchFiles = import.meta.glob('./cfb27RosterWeeks/*.patch.json')

/**
 * The roster updates a CFB 27 dynasty can start from, oldest first, each
 * { id, label } (e.g. { id: 'cfb-ratings-week-3', label: 'Week 3 Ratings' }).
 */
export function getCfb27RosterWeeks() {
  return Array.isArray(cfb27RosterWeekIndex?.weeks) ? cfb27RosterWeekIndex.weeks : []
}
export const CFB27_LATEST_ROSTER_WEEK = cfb27RosterWeekIndex?.latest || null

// The patches that take the newest rosters back to `week`, newest first.
// Empty for the newest week (or none chosen). An unknown week throws rather
// than quietly handing back the newest ratings.
async function loadWeekPatches(week) {
  if (!week || week === CFB27_LATEST_ROSTER_WEEK) return []
  const weeks = getCfb27RosterWeeks()
  const at = weeks.findIndex((w) => w.id === week)
  if (at < 0) throw new Error(`Unknown CFB 27 roster update: ${week}`)
  const loaders = []
  for (let i = weeks.length - 2; i >= at; i--) {
    const loader = cfb27WeekPatchFiles[`./cfb27RosterWeeks/${weeks[i].id}.patch.json`]
    if (!loader) throw new Error(`Missing CFB 27 roster patch: ${weeks[i].id}`)
    loaders.push(loader)
  }
  const mods = await Promise.all(loaders.map((load) => load()))
  return mods.map((m) => m?.default || m)
}

// A team's players as of the chosen week.
const playersAsOf = (players, numTid, patches) =>
  patches.reduce((list, patch) => applyRosterPatch(list, patch?.teams?.[numTid]), players)

// Per-team portrait maps: { <normalized player name>: <GenericHeadAssetName> }.
// At dynasty start the console and PC rosters are the SAME players, so every
// seeded player can get their real in-game face instead of a silhouette. Only
// covers that first seed — from then on it's the user's to maintain, exactly
// as before.
//
// Generated from a base save by scripts/build-default-portrait-map.mjs (the
// bundled rosters carry no portrait id; that link exists only inside a save).
// Per-team files and lazy, matching the roster globs above, so a dynasty
// downloads only the teams it actually seeds. Absent or empty files are a
// no-op — every player just keeps the blank pictureUrl it had before.
const portraitFiles = import.meta.glob('./cfb27Portraits/*.json')

// Pick the right glob + path prefix for an edition. cfb27 dynasties read the
// attribute-rich launch rosters; everything else reads the base set.
const filesForEdition = (edition) =>
  edition === 'cfb27'
    ? { files: cfb27RosterFiles, prefix: './cfb27Rosters/' }
    : { files: rosterFiles, prefix: './defaultRosters/' }

// Fetch one team's raw bundled roster ({ players: [...] }) or null when no file
// exists for that tid (teambuilder/custom team, or an unrostered team). For
// cfb27 it prefers the launch roster but falls back to the base file so a team
// that only exists in the base set still seeds.
// MUST stay in lockstep with normalizeName in
// scripts/build-default-portrait-map.mjs — the generator writes keys with it
// and this reads them back, so any drift silently yields zero matches.
const normalizePortraitName = (s) => String(s || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '')

async function loadPortraitMap(numTid) {
  const loader = portraitFiles[`./cfb27Portraits/${numTid}.json`]
  if (!loader) return null
  try {
    const mod = await loader()
    const map = mod?.default || mod
    return map && typeof map === 'object' && Object.keys(map).length ? map : null
  } catch {
    return null
  }
}

async function loadRosterData(numTid, edition) {
  const cfb27Loader = edition === 'cfb27' ? cfb27RosterFiles[`./cfb27Rosters/${numTid}.json`] : null
  const loader = cfb27Loader || rosterFiles[`./defaultRosters/${numTid}.json`]
  if (!loader) return null
  try {
    const mod = await loader()
    return mod?.default || mod
  } catch {
    return null
  }
}

// Shape one raw bundled player record into an app player object. `pid` is the
// already-resolved unique id (callers own pid allocation so a single team and a
// whole-country seed can share this mapping without re-deriving ids).
// Resolve a seeded player's face from the team's portrait map. Returns '' for
// anything unmatched (a name the map doesn't carry, or no map at all), which
// is exactly the previous behavior — the avatar then falls back to the team
// logo as it always did.
export function portraitUrlFor(p, portraits) {
  if (!portraits) return ''
  const full = p?.name || `${p?.firstName || ''} ${p?.lastName || ''}`
  const asset = portraits[normalizePortraitName(full)]
  if (!asset) return ''
  return mapPortraitUrl(asset, null) || ''
}

// One bundled player as a roster-sheet row (readRosterFromRosterSheet's
// shape): the fields a roster import takes, plus `attributes` when the file
// has them. shapeRosterPlayer builds on it, and loadDefaultRosterRows hands
// it to saveRoster.
function rosterRowFor(p, portraits = null) {
  // CFB 27 launch rosters ship a per-player attribute map. Seed it into the
  // starting season so the player page / editor Attributes tabs show ratings
  // from day one. Other editions have no attributes here (left empty).
  const attrs = p.attributes && typeof p.attributes === 'object' && Object.keys(p.attributes).length
    ? p.attributes
    : null
  return {
    name: (p.name || `${p.firstName || ''} ${p.lastName || ''}`).trim(),
    firstName: p.firstName || '',
    lastName: p.lastName || '',
    position: p.position || 'QB',
    // The sheet flow stores the player's class in `year`; mirror that.
    year: p.class || p.year || 'Fr',
    // readRosterFromRosterSheet defaults a blank dev trait to 'Normal'.
    devTrait: p.devTrait || 'Normal',
    jerseyNumber: p.jerseyNumber || '',
    archetype: p.archetype || '',
    overall: Number.isFinite(Number(p.overall)) ? Number(p.overall) : 0,
    height: p.height || '',
    weight: p.weight != null ? p.weight : null,
    hometown: p.hometown || '',
    state: p.state || '',
    pictureUrl: portraitUrlFor(p, portraits),
    // abilities are bonus data the sheet flow doesn't capture — keep them.
    ...(Array.isArray(p.abilities) && p.abilities.length ? { abilities: p.abilities } : {}),
    ...(attrs ? { attributes: attrs } : {}),
  }
}

function shapeRosterPlayer(p, numTid, year, pid, portraits = null) {
  const { attributes: attrs, ...row } = rosterRowFor(p, portraits)
  const klass = row.year
  const { devTrait, overall } = row

  return {
    // --- editable fields (mirror readRosterFromRosterSheet row shape) ---
    ...row,

    // --- identity + immutable history (mirror saveRoster new-player path) ---
    pid,
    id: `player-${pid}`,
    team: numTid,
    yearStarted: year,
    entryReason: 'created',
    teamsByYear: { [year]: numTid },
    classByYear: { [year]: klass },
    overallByYear: overall ? { [year]: overall } : {},
    devTraitByYear: devTrait ? { [year]: devTrait } : {},
    ...(attrs ? { attributesByYear: { [year]: attrs } } : {}),
    // No arrival movement. These are the dynasty's STARTING roster, not
    // portal transfers — stamping a `transfer_in` arrival (as saveRoster's
    // sheet path does for newly-typed players) made the player page badge
    // EVERY seeded player "Portal Transfer". `entryReason: 'created'` +
    // a single starting-year team entry is all an initial-roster player
    // needs; the player page shows no arrival badge for it.
  }
}

// Keep only raw records that carry a name (mirrors the original filter).
const isNamedPlayer = (p) => p && (p.name || p.firstName || p.lastName)

/**
 * Build app-schema player objects for a SINGLE team's bundled default roster.
 *
 * @param {number|string} tid    - team id whose roster to load
 * @param {number}        year    - the dynasty's start year (immutable history key)
 * @param {number}        startPID - first pid to assign (createDynasty starts at 1)
 * @param {string|null}   edition - edition key; 'cfb27' loads the attribute-rich
 *                                   launch rosters, anything else the base set
 * @param {Object}        [options]
 * @param {string}        [options.rosterWeek] - cfb27 only: the EA roster update
 *                                   to start from (an id from getCfb27RosterWeeks);
 *                                   omitted means the newest
 * @returns {Promise<Array>} player objects, or [] if no bundled roster exists
 */
export async function buildDefaultRosterPlayers(tid, year, startPID = 1, edition = null, { rosterWeek = null } = {}) {
  const numTid = Number(tid)
  if (!Number.isFinite(numTid)) return []

  const data = await loadRosterData(numTid, edition)
  if (!data) return [] // teambuilder/custom team, or no bundled roster

  const patches = edition === 'cfb27' && data.sourceIteration ? await loadWeekPatches(rosterWeek) : []
  const src = playersAsOf(Array.isArray(data?.players) ? data.players : [], numTid, patches)
  let pid = startPID
  const portraits = await loadPortraitMap(numTid)
  return src.filter(isNamedPlayer).map((p) => shapeRosterPlayer(p, numTid, year, pid++, portraits))
}

/**
 * One team's bundled roster as roster-sheet rows, for saveRoster (with
 * `startingRoster: true`) to add to an existing dynasty, e.g. when a coach
 * takes a team whose roster was never loaded. Same players, roster update
 * and faces as buildDefaultRosterPlayers; [] when there's no bundled roster.
 *
 * @param {number|string} tid
 * @param {string|null}   edition
 * @param {Object}        [options]
 * @param {string}        [options.rosterWeek] - cfb27 only: the EA roster update
 * @returns {Promise<Array>}
 */
export async function loadDefaultRosterRows(tid, edition = null, { rosterWeek = null } = {}) {
  const numTid = Number(tid)
  if (!Number.isFinite(numTid)) return []
  const data = await loadRosterData(numTid, edition)
  if (!data) return []
  const patches = edition === 'cfb27' && data.sourceIteration ? await loadWeekPatches(rosterWeek) : []
  const portraits = await loadPortraitMap(numTid)
  return playersAsOf(Array.isArray(data.players) ? data.players : [], numTid, patches)
    .filter(isNamedPlayer)
    .map((p) => rosterRowFor(p, portraits))
}

/**
 * Build app-schema player objects for EVERY team that ships a bundled roster
 * for this edition — the whole-country seed used when a CFB 27 dynasty is
 * created, so all rosters (not just the user's) are filled in from day one.
 *
 * Rules:
 *  - Only seeds tids that BOTH have a bundled roster file AND exist in this
 *    dynasty's `teams` registry — so we never create orphan players for a team
 *    the dynasty doesn't know about.
 *  - Skips custom/teambuilder slots: their bundled file is the REPLACED team's
 *    roster, not the custom team's, so seeding it would attach the wrong
 *    players (matches the single-team path's isCustom skip).
 *  - pids are globally unique and contiguous, assigned in ascending-tid order
 *    starting at startPID, so createDynasty's `nextPID = length + 1` still holds.
 *
 * Files load in PARALLEL (each is its own lazy chunk); shaping + pid assignment
 * then runs deterministically in tid order, independent of network timing.
 *
 * @param {Object}      teams    - dynasty teams map (tid-keyed); gates which tids seed
 * @param {number}      year     - the dynasty's start year
 * @param {number}      startPID  - first pid to assign
 * @param {string|null} edition   - edition key ('cfb27' for the launch rosters)
 * @param {Object}      [options]
 * @param {string}      [options.rosterWeek] - cfb27 only: the EA roster update to
 *                                  start from; omitted means the newest
 * @returns {Promise<Array>} player objects across all seeded teams
 */
export async function buildAllDefaultRosterPlayers(teams, year, startPID = 1, edition = null, { rosterWeek = null } = {}) {
  const { files, prefix } = filesForEdition(edition)

  // tids that have a bundled file, ascending, limited to teams present in this
  // dynasty's registry and not custom/teambuilder slots.
  const tids = Object.keys(files)
    .map((path) => Number(path.slice(prefix.length).replace(/\.json$/, '')))
    .filter((t) => Number.isFinite(t) && teams?.[t] && !teams[t].isCustom)
    .sort((a, b) => a - b)

  // Load every team's raw data in parallel; preserve tid order for pid stability.
  // Portrait maps load alongside them — same per-team lazy chunks, so this adds
  // no extra round trips beyond the teams already being seeded, and resolves to
  // null for any team without one.
  const [raws, portraitMaps, patches] = await Promise.all([
    Promise.all(tids.map((t) => loadRosterData(t, edition))),
    Promise.all(tids.map((t) => loadPortraitMap(t))),
    edition === 'cfb27' ? loadWeekPatches(rosterWeek) : [],
  ])

  const players = []
  let pid = startPID
  tids.forEach((numTid, i) => {
    const raw = Array.isArray(raws[i]?.players) ? raws[i].players : []
    // Only the EA-built cfb27 files are patched; a team that falls back to
    // the base set has no week history.
    const src = raws[i]?.sourceIteration ? playersAsOf(raw, numTid, patches) : raw
    for (const p of src) {
      if (!isNamedPlayer(p)) continue
      players.push(shapeRosterPlayer(p, numTid, year, pid++, portraitMaps[i]))
    }
  })
  return players
}
