import { describe, it, expect } from 'vitest'
import { mergeAllAmericans, mergeAllConference } from '../honorLists'
import { withoutDroppedHonors } from '../honorUndo'

const YEAR = 2030
const teams = { 1: { abbr: 'AAA', name: 'Alpha' }, 2: { abbr: 'BBB', name: 'Beta' } }

describe('mergeAllAmericans', () => {
  const saved = [{ designation: 'first', player: 'One' }, { designation: 'second', player: 'Two' }, { designation: 'second', player: 'Three' }]
  it('keeps the teams a paste has nobody for', () => {
    const next = mergeAllAmericans(saved, [{ designation: 'first', player: 'New' }], { pasted: true, removedNames: ['Three'] })
    expect(next.map((e) => e.player)).toEqual(['New', 'Two'])
  })
  it('takes an edited grid as the whole list', () => {
    expect(mergeAllAmericans(saved, [saved[0]], { pasted: false })).toEqual([saved[0]])
  })
})

describe('mergeAllConference', () => {
  const sec = { designation: 'first', player: 'Sec Guy', schoolTid: 1 }
  const old = { designation: 'first', player: 'Acc Guy', schoolTid: 2 }
  const saved = { allConference: [sec, old], allConferenceByConference: { SEC: [sec], ACC: [old] } }
  it('replaces only the conferences a paste lists', () => {
    const fresh = { designation: 'first', player: 'New Guy', schoolTid: 1 }
    const next = mergeAllConference(saved, { allConference: [fresh], allConferenceByConference: { SEC: [fresh] } }, { pasted: true })
    expect(next.allConferenceByConference).toEqual({ SEC: [fresh], ACC: [old] })
    expect(next.allConference).toEqual([fresh, old])
  })
  it('keeps older entries that were never grouped by conference', () => {
    const next = mergeAllConference({ allConference: [sec, old] }, { allConference: [sec], allConferenceByConference: { SEC: [sec] } }, { pasted: true })
    expect(next.allConference).toEqual([sec, old])
  })
})

describe('withoutDroppedHonors', () => {
  const heisman = (team) => ({ year: YEAR, award: 'heisman', team })
  const wrong = { pid: 1, name: 'Wrong Guy', accolades: [heisman('AAA'), { year: YEAR - 1, award: 'heisman', team: 'AAA' }, { year: YEAR, award: 'maxwell', team: 'AAA' }] }
  const byHand = { pid: 2, name: 'By Hand', accolades: [heisman('BBB')] }
  const strip = (entries, previous = { heisman: { player: 'Wrong Guy', team: 'AAA', tid: 1 } }) =>
    withoutDroppedHonors([wrong, byHand], { honorType: 'awards', previous, entries, year: YEAR, dynastyTeams: teams })

  it("takes a corrected award off the first player, and only that season's", () => {
    const [p1, p2] = strip([{ award: 'heisman', name: 'Right Guy', player: 'Right Guy', team: 'BBB' }])
    expect(p1.accolades.map((a) => [a.year, a.award])).toEqual([[YEAR - 1, 'heisman'], [YEAR, 'maxwell']])
    expect(p2).toBe(byHand)
  })
  it('changes nobody when the winner is the same or there was no list', () => {
    const same = [{ award: 'heisman', name: 'Wrong Guy', player: 'Wrong Guy', team: 'AAA' }]
    expect(strip(same)[0]).toBe(wrong)
    expect(strip([], null)[0]).toBe(wrong)
  })
  it('works for All-Conference spots, telling teammates and teams apart', () => {
    const spot = (more) => ({ year: YEAR, designation: 'first', position: 'WR', school: 'AAA', schoolTid: 1, ...more })
    const players = [
      { pid: 1, name: 'Same Name', allConference: [spot()] },
      { pid: 2, name: 'Same Name', allConference: [spot({ school: 'BBB', schoolTid: 2 })] },
    ]
    const next = withoutDroppedHonors(players, {
      honorType: 'allConference', previous: [{ player: 'Same Name', ...spot() }], entries: [], year: YEAR, dynastyTeams: teams,
    })
    expect(next[0].allConference).toEqual([])
    expect(next[1]).toBe(players[1])
  })
})
