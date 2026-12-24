import { describe, it, expect } from 'vitest'
import { mergeCommitments, removedByHand, requireImportRows, splitUnlisted, targetsNotOurs, unmatchedNamesMessage } from '../importRows'

describe('requireImportRows', () => {
  it('stops an import that read nothing and passes real rows through', () => {
    expect(() => requireImportRows([])).toThrow(/nothing was saved/)
    expect(requireImportRows([1])).toEqual([1])
  })
})

describe('removedByHand', () => {
  it('counts deleted rows and rows renamed in place, not pasted ones', () => {
    const meta = {
      removed: [{ seed: ['Al Gone'], key: 1 }],
      rows: [
        { cells: ['New Name'], seed: ['Old Name'], key: 2 },
        { cells: ['Same Name', '3'], seed: ['Same Name', '4'], key: 3 },
        { cells: ['Pasted Player'], seed: null, key: null },
      ],
    }
    expect(removedByHand(meta).map((r) => r.key)).toEqual([1, 2])
  })
})

describe('splitUnlisted', () => {
  const saved = [{ playerName: 'A One' }, { playerName: 'B Two' }, { playerName: 'C Three' }]
  it('keeps what an import left out unless it was removed by hand', () => {
    const { kept, dropped } = splitUnlisted(saved, [{ playerName: 'A One' }], ['C Three'])
    expect(kept.map((r) => r.playerName)).toEqual(['B Two'])
    expect(dropped.map((r) => r.playerName)).toEqual(['C Three'])
  })
  it('drops everything unlisted when the import is the whole list', () => {
    expect(splitUnlisted(saved, [{ playerName: 'A One' }]).dropped).toHaveLength(2)
  })
})

describe('mergeCommitments', () => {
  const current = {
    regular_1: [{ pid: 1, name: 'Early Commit', stars: 4, devTrait: 'Star' }],
    regular_3: [{ pid: 2, name: 'Mid Commit', stars: 3 }],
  }

  it("adds this week's commits without touching the ones already in the class", () => {
    const next = mergeCommitments(current, [{ pid: 9, name: 'New Commit', stars: 5 }], { bucket: 'regular_5' })
    expect(next.regular_1).toEqual(current.regular_1)
    expect(next.regular_3).toEqual(current.regular_3)
    expect(next.regular_5.map((r) => r.name)).toEqual(['New Commit'])
  })

  it('updates a listed recruit in the week he committed, keeping values the row left blank', () => {
    const next = mergeCommitments(current, [{ pid: 2, name: 'Mid Commit', stars: 4, hometown: '' }], { bucket: 'regular_5' })
    expect(next.regular_3).toEqual([{ pid: 2, name: 'Mid Commit', stars: 4, hometown: undefined }].map(({ hometown: _, ...r }) => r))
    expect(next.regular_5).toEqual([])
  })

  it('takes out only the recruits the user removed', () => {
    const next = mergeCommitments(current, [], { bucket: 'regular_5', removed: [{ pid: 1 }] })
    expect(next.regular_1).toEqual([])
    expect(next.regular_3).toHaveLength(1)
  })
})

describe('targetsNotOurs', () => {
  it('lists the target rows that did not commit to this team', () => {
    expect(targetsNotOurs([{ pid: 1 }, { pid: 2 }], [{ pid: 2 }])).toEqual([{ pid: 1 }])
  })
})

describe('unmatchedNamesMessage', () => {
  it('names who was not found and says nothing when everyone was', () => {
    expect(unmatchedNamesMessage([])).toBeNull()
    expect(unmatchedNamesMessage(['Jo Doe'])).toMatch(/1 name did not match anyone on the roster: Jo Doe\. Fix the name and/)
  })
})
