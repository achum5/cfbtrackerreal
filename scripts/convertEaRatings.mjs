#!/usr/bin/env node
// Converts a pull from EA's public ratings API into per-team roster JSON under
// src/data/cfb27Rosters/{tid}.json — the attribute-rich set the CFB 27 edition
// seeds new dynasties from.
//
// Normally run for you by scripts/updateEaRosters.mjs, which pulls EA's public
// ratings pages and checks the result. A pull made by pasting
// scripts/ea-ratings-console-scrape.js into the browser console on the ratings
// page works too: either way the input is a flat array of every rated player.
//
// Usage:
//   node scripts/convertEaRatings.mjs --input ~/Downloads/ea-cfb-ratings.json --dry-run
//   node scripts/convertEaRatings.mjs --input ~/Downloads/ea-cfb-ratings.json
//
// Nothing is written without an explicit run (no --dry-run). Team mapping is
// all-or-nothing: an EA team label we can't resolve to a tid aborts the run
// rather than silently dropping that team's roster.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const OUT_DIR = 'src/data/cfb27Rosters'

const args = (() => {
  const out = {}
  const a = process.argv.slice(2)
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--dry-run') { out.dryRun = true; continue }
    // --summary <path>: also write the run's numbers as JSON (used by the updater).
    // --fill <launch pull>: take the fill-in players from EA's launch list (see below).
    // --out-dir <dir>: write the team files there instead (prior data still comes
    // from src/data/cfb27Rosters). Used to build older weeks' rosters.
    if (a[i].startsWith('--')) { out[a[i].slice(2)] = a[i + 1]; i++ }
  }
  return out
})()

if (!args.input) {
  console.error('Usage: node scripts/convertEaRatings.mjs --input <ea-cfb-ratings.json> [--dry-run]')
  process.exit(1)
}

// EA's defensive-line and linebacker labels differ from the ones the roster
// sheet (and therefore the whole app) uses. Mapping confirmed by cross-tabbing
// EA's position against ours for the ~8,900 players present in both sets.
const POSITION_MAP = {
  LE: 'LEDG',
  RE: 'REDG',
  MLB: 'MIKE',
  LOLB: 'SAM',
  ROLB: 'WILL',
}

const CLASS_MAP = {
  Freshman: 'Fr',
  Sophomore: 'So',
  Junior: 'Jr',
  Senior: 'Sr',
}

// EA reports redshirt state as Eligible / Previous / InEligible; the roster
// sheet spells the middle one "Redshirted".
const REDSHIRT_MAP = {
  Eligible: 'Eligible',
  Previous: 'Redshirted',
  // The public ratings pages already spell it the sheet's way.
  Redshirted: 'Redshirted',
  InEligible: 'InEligible',
}

// EA's camelCase stat keys -> the display names our attribute maps are keyed
// by. Covers all 52 attributes we store; EA's extra `overall` (duplicate of
// overallRating) and `runningStyle` (cosmetic, always 0) are intentionally
// absent so they don't leak into the attribute map.
const ATTRIBUTE_MAP = {
  acceleration: 'Acceleration',
  agility: 'Agility',
  awareness: 'Awareness',
  bCVision: 'BC Vision',
  blockShedding: 'Block Shedding',
  breakSack: 'Break Sack',
  breakTackle: 'Break Tackle',
  carrying: 'Carrying',
  catchInTraffic: 'Catch In Traffic',
  catching: 'Catching',
  changeOfDirection: 'Change of Direction',
  deepRouteRunning: 'Deep Route',
  finesseMoves: 'Finesse Moves',
  hitPower: 'Hit Power',
  impactBlocking: 'Impact Blocking',
  injury: 'Injury',
  jukeMove: 'Juke Move',
  jumping: 'Jumping',
  kickAccuracy: 'Kick Accuracy',
  kickPower: 'Kick Power',
  kickReturn: 'Kick Return',
  leadBlock: 'Lead Block',
  manCoverage: 'Man Coverage',
  mediumRouteRunning: 'Medium Route',
  passBlock: 'Pass Block',
  passBlockFinesse: 'Pass Block Finesse',
  passBlockPower: 'Pass Block Power',
  playAction: 'Play Action',
  playRecognition: 'Play Recognition',
  powerMoves: 'Power Moves',
  press: 'Press',
  pursuit: 'Pursuit',
  runBlock: 'Run Block',
  runBlockFinesse: 'Run Block Finesse',
  runBlockPower: 'Run Block Power',
  shortRouteRunning: 'Short Route',
  spectacularCatch: 'Spectacular Catch',
  speed: 'Speed',
  spinMove: 'Spin Move',
  stamina: 'Stamina',
  stiffArm: 'Stiff Arm',
  strength: 'Strength',
  tackle: 'Tackle',
  throwAccuracyDeep: 'Deep Accuracy',
  throwAccuracyMid: 'Medium Accuracy',
  throwAccuracyShort: 'Short Accuracy',
  throwOnTheRun: 'Throw On Run',
  throwPower: 'Throw Power',
  throwUnderPressure: 'Under Pressure',
  toughness: 'Toughness',
  trucking: 'Trucking',
  zoneCoverage: 'Zone Coverage',
}

// EA's API stores weight as an offset from 160 lbs (so 20 -> 180). A 0 is a
// real 160-pounder, not missing data — verified against the launch workbook,
// where every one of these players is listed at exactly 160. The public
// ratings pages give real pounds instead, so the offset is picked per input
// below: real weights sit around 220, offsets around 60.
const API_WEIGHT_OFFSET = 160

function formatHeight(inches) {
  if (!Number.isFinite(inches) || inches <= 0) return ''
  return `${Math.floor(inches / 12)}'${inches % 12}"`
}

// Read the current rosters up front, before anything is overwritten. They give
// us both the team-label -> tid index and the archetype / dev trait / abilities
// that EA's feed doesn't carry, so a re-run never wipes hand-added data.
// Names differ in punctuation between the launch workbook and EA's site
// ("R.J. Jackson Jr." vs "RJ Jackson Jr."), so identity is compared on letters
// only. Otherwise the same player shows up as both a rename and a carry-over.
const nameKey = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '')

// Identity across sources. EA and our files spell the same player
// differently more often than they disagree on who he is: a suffix ("AJ
// Wilson" / "AJ Wilson Jr."), a short first name ("Dom" / "Dominic Nichols"),
// a hyphenated surname ("Lee-Knicely" / "Knicely"). Ratings also move week
// to week, so overall is no help mid-season (Nichols went 77 -> 83).
const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v'])
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z\s-]/g, '').split(/[\s-]+/).filter(Boolean)
const baseKey = (name) => words(name).filter((w) => !SUFFIXES.has(w)).join('')
function samePlayer(a, b) {
  if (baseKey(a.name) && baseKey(a.name) === baseKey(b.name)) return true
  if (!a.jerseyNumber || String(a.jerseyNumber) !== String(b.jerseyNumber)) return false
  // Same jersey on the same team, plus a name tie: a shared surname word, or
  // one first name the start of the other ("Cam" / "Cameron").
  const wa = words(a.name).filter((w) => !SUFFIXES.has(w))
  const wb = words(b.name).filter((w) => !SUFFIXES.has(w))
  const surnameTie = wa.slice(1).some((w) => wb.slice(1).includes(w))
  const [fa, fb] = [wa[0] || '', wb[0] || '']
  const firstTie = fa && fb && (fa.startsWith(fb) || fb.startsWith(fa))
  return surnameTie && firstTie
}
// The game's roster cap. EA lists a few in-season additions on top of the
// launch/update roster, so a merge can otherwise run past it.
const ROSTER_CAP = 85

function loadExisting() {
  const byTid = new Map()
  const labelToTid = new Map()
  if (!existsSync(OUT_DIR)) return { byTid, labelToTid }
  for (const f of readdirSync(OUT_DIR).filter((f) => f.endsWith('.json'))) {
    const j = JSON.parse(readFileSync(join(OUT_DIR, f), 'utf8'))
    byTid.set(j.tid, new Map((j.players || []).map((p) => [nameKey(p.name), p])))
    labelToTid.set(String(j.teamName).toLowerCase().trim(), j.tid)
  }
  return { byTid, labelToTid }
}

const raw = JSON.parse(readFileSync(args.input, 'utf8'))
if (!Array.isArray(raw)) {
  console.error('Input must be the flat array the console puller downloads.')
  process.exit(1)
}

// Paging overlap can repeat a record; EA's `id` is the stable player key.
const seen = new Set()
const players = []
for (const p of raw) {
  if (p?.id == null || seen.has(p.id)) continue
  seen.add(p.id)
  players.push(p)
}

const rawWeights = players.map((p) => p.weight).filter(Number.isFinite).sort((a, b) => a - b)
const WEIGHT_OFFSET = rawWeights.length && rawWeights[Math.floor(rawWeights.length / 2)] >= 140 ? 0 : API_WEIGHT_OFFSET

const iterations = [...new Set(players.map((p) => p.iteration?.id).filter(Boolean))]
if (iterations.length !== 1) {
  console.warn(`WARNING: input mixes ${iterations.length} iterations (${iterations.join(', ')}).`)
}
const iterationId = iterations[0] || 'unknown'
const iterationLabel = players.find((p) => p.iteration?.id === iterationId)?.iteration?.label || iterationId

const { byTid, labelToTid } = loadExisting()

// Fill-in players EA's site gets wrong, checked by users against the game:
// { [tid]: { remove: [name], add: [player] } }.
const CORRECTIONS_PATH = 'scripts/data/cfb27RosterCorrections.json'
const corrections = existsSync(CORRECTIONS_PATH) ? JSON.parse(readFileSync(CORRECTIONS_PATH, 'utf8')) : {}

const unmatched = new Set()
const grouped = new Map()
for (const p of players) {
  const label = p.team?.label
  const tid = label ? labelToTid.get(label.toLowerCase().trim()) : undefined
  if (tid == null) { if (label) unmatched.add(label); continue }
  if (!grouped.has(tid)) grouped.set(tid, { teamName: label, players: [] })
  grouped.get(tid).players.push(p)
}

// EA's launch list is the whole 85-man roster. From the first weekly update
// on, EA's site stops listing the game's generic fill-in players - 806 of
// them, including 105 of the game's 121 fullbacks - though they're still on
// the teams in the game. --fill <launch pull> takes them from the launch
// list; they're marked eaUnlisted and kept by later runs until EA lists them
// again (then they're ordinary listed players).
const fillByTid = new Map()
if (args.fill) {
  const fillSeen = new Set()
  for (const p of JSON.parse(readFileSync(args.fill, 'utf8'))) {
    if (p?.id == null || fillSeen.has(p.id)) continue
    fillSeen.add(p.id)
    const label = p.team?.label
    const tid = label ? labelToTid.get(label.toLowerCase().trim()) : undefined
    if (tid == null) { if (label) unmatched.add(label); continue }
    if (!fillByTid.has(tid)) fillByTid.set(tid, [])
    fillByTid.get(tid).push(p)
  }
}

if (unmatched.size) {
  console.error('Aborting - these EA team labels have no tid:')
  for (const u of [...unmatched].sort()) console.error('  ' + u)
  console.error('Add the team to src/data/cfb27Rosters or extend the label index, then re-run.')
  process.exit(1)
}

function shape(p, prior) {
  const attributes = {}
  for (const [eaKey, ourKey] of Object.entries(ATTRIBUTE_MAP)) {
    const v = p.stats?.[eaKey]?.value
    if (Number.isFinite(v)) attributes[ourKey] = v
  }
  const name = `${p.firstName || ''} ${p.lastName || ''}`.trim()
  return {
    // EA's own player id. It survives renames and position moves, so the next
    // run matches on it first, and it marks the player as one EA listed.
    eaId: p.id,
    name,
    firstName: p.firstName || '',
    lastName: p.lastName || '',
    position: POSITION_MAP[p.position?.id] || p.position?.id || '',
    jerseyNumber: p.jerseyNum != null ? String(p.jerseyNum) : '',
    height: formatHeight(p.height),
    weight: Number.isFinite(p.weight) ? p.weight + WEIGHT_OFFSET : null,
    class: CLASS_MAP[p.schoolYear] || '',
    // EA's feed carries none of these three; keep whatever the current file has.
    archetype: prior?.archetype || '',
    devTrait: prior?.devTrait || '',
    overall: Number.isFinite(p.overallRating) ? p.overallRating : 0,
    hometown: p.homeTown || '',
    state: p.homeState || '',
    redshirt: REDSHIRT_MAP[p.redShirtStatus] || '',
    abilities: Array.isArray(prior?.abilities) ? prior.abilities : [],
    attributes,
  }
}

let wrote = 0
const report = []
for (const [tid, { teamName, players: list }] of [...grouped].sort((a, b) => a[0] - b[0])) {
  const prior = byTid.get(tid) || new Map()
  const priorList = [...prior.values()]
  const findPrior = (p) => {
    const name = `${p.firstName || ''} ${p.lastName || ''}`
    const byId = priorList.find((q) => q.eaId != null && q.eaId === p.id)
    if (byId) return byId
    const exact = prior.get(nameKey(name))
    if (exact) return exact
    const probe = { name, jerseyNumber: p.jerseyNum != null ? String(p.jerseyNum) : '' }
    return priorList.find((q) => samePlayer(probe, q))
  }
  const shaped = list.map((p) => shape(p, findPrior(p)))

  // EA's site is itself short on some teams (Navy lists 29 players), and it
  // omits ~74 players the launch workbook has. Take EA as the base but carry
  // forward anyone it doesn't list, so a run only ever adds depth.
  //
  // The catch: EA prefers the name a player goes by, the workbook the name on
  // the birth certificate ("Nate Tilmon" / "Nathan Tilmon", "Zeke" / "Ezekiel").
  // Carried on name alone those land twice, so a prior player also counts as
  // present when EA lists the same surname at the same position within a few
  // points of overall. Every pair this caught was unambiguous - 21 of the 22
  // matched on overall exactly.
  const fromEa = new Set(shaped.map((p) => nameKey(p.name)))
  const alsoInEa = (p) =>
    shaped.some(
      (e) =>
        nameKey(e.lastName) === nameKey(p.lastName) &&
        e.position === p.position &&
        Math.abs(e.overall - p.overall) <= 3,
    )
  const listedIds = new Set(list.map((p) => p.id))
  let carried
  if (args.fill) {
    carried = (fillByTid.get(tid) || [])
      .filter((p) => !listedIds.has(p.id))
      .map((p) => ({ ...shape(p, findPrior(p)), eaUnlisted: true }))
  } else {
    // EA's unlisted fill-ins stay. A player EA listed before and no longer
    // lists was taken off by EA - he left, or was cut - so he isn't carried.
    // Players from before EA ids (no eaId) are carried as they always were.
    carried = [...prior.entries()]
      .filter(([k, p]) => (p.eaUnlisted ? !listedIds.has(p.eaId) : p.eaId == null && !fromEa.has(k) && !alsoInEa(p) && !shaped.some((e) => samePlayer(e, p))))
      .map(([, p]) => p)
  }
  // EA's listed players are authoritative; carried-forward players only fill
  // the roster up to the cap, best first.
  // User-checked fixes for fill-in spots EA's site gets wrong (see
  // CORRECTIONS_PATH). Applied every run, so the weekly update keeps them.
  const fix = corrections[tid]
  if (fix) {
    const gone = new Set((fix.remove || []).map(nameKey))
    carried = carried.filter((p) => !gone.has(nameKey(p.name)))
    for (const p of fix.add || []) {
      const k = nameKey(p.name)
      if (!fromEa.has(k) && !carried.some((c) => nameKey(c.name) === k)) carried.push({ ...p, eaUnlisted: true })
    }
  }
  const room = Math.max(0, ROSTER_CAP - shaped.length)
  const dropped = Math.max(0, carried.length - room)
  carried = [...carried].sort((a, b) => b.overall - a.overall).slice(0, room)
  const merged = [...shaped, ...carried].sort((a, b) => b.overall - a.overall)

  report.push({ tid, teamName, before: prior.size, after: merged.length, carried: carried.length, dropped })

  if (!args.dryRun) {
    const doc = {
      tid,
      teamName,
      source: `EA ratings API (${iterationLabel})`,
      sourceIteration: iterationId,
      players: merged,
    }
    writeFileSync(join(args['out-dir'] || OUT_DIR, `${tid}.json`), JSON.stringify(doc))
    wrote++
  }
}

const before = report.reduce((s, r) => s + r.before, 0)
const after = report.reduce((s, r) => s + r.after, 0)
console.log(`iteration: ${iterationId} (${iterationLabel})`)
const carried = report.reduce((s, r) => s + r.carried, 0)
console.log(`teams: ${report.length}   players: ${before} -> ${after}  (${after - before >= 0 ? '+' : ''}${after - before})`)
console.log(`fill-ins (on the roster, not on EA's current list): ${carried}${args.fill ? ' - from EA launch list' : ''}`)
const droppedTotal = report.reduce((s, r) => s + r.dropped, 0)
console.log(`not carried (would pass the ${ROSTER_CAP}-man cap): ${droppedTotal}${droppedTotal ? ' - ' + report.filter((r) => r.dropped).map((r) => `${r.teamName} ${r.dropped}`).join(', ') : ''}`)
const overCap = report.filter((r) => r.after > ROSTER_CAP)
if (overCap.length) console.log(`OVER CAP (EA alone lists more than ${ROSTER_CAP}): ${overCap.map((r) => `${r.teamName} ${r.after}`).join(', ')}`)
const grew = report.filter((r) => r.after !== r.before).sort((a, b) => (b.after - b.before) - (a.after - a.before))
if (grew.length) {
  console.log(`\nbiggest roster-size changes:`)
  for (const r of grew.slice(0, 10)) console.log(`  tid ${r.tid} ${r.teamName}: ${r.before} -> ${r.after}`)
  if (grew.length > 10) console.log(`  ...and ${grew.length - 10} more`)
}
console.log(args.dryRun ? '\nDRY RUN - nothing written.' : `\nwrote ${wrote} files to ${args['out-dir'] || OUT_DIR}`)
if (args.summary) {
  writeFileSync(args.summary, JSON.stringify({
    iterationId, iterationLabel, teams: report.length, before, after, carried, dropped: droppedTotal,
    overCap: overCap.map((r) => ({ teamName: r.teamName, players: r.after })),
    minTeam: Math.min(...report.map((r) => r.after)),
  }))
}
