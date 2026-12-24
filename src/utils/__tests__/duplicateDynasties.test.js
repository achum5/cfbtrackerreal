import { it, expect } from 'vitest'
import { findPossibleDuplicates } from '../duplicateDynasties'

const ME = 'me'
const d = (id, over = {}) => ({ id, teamName: 'Michigan', startYear: 2026, storageType: 'local', lastModified: id, ...over })
const ids = (...list) => findPossibleDuplicates(list, ME).map(g => g.map(x => x.id))

it('groups dynasties with the same team and start year, newest first', () => {
  expect(ids(d(1), d(3), d(2, { storageType: 'cloud', userId: ME, editors: [ME] }), d(4, { startYear: 2027 }))).toEqual([[3, 2, 1]])
  expect(ids(d(1), d(2, { teamName: 'Ohio State' }))).toEqual([])
})

it('leaves out starred dynasties and shared leagues', () => {
  expect(ids(d(1), d(2, { favorite: true }))).toEqual([])
  expect(ids(d(1), d(2, { storageType: 'cloud', userId: 'someone', editors: ['someone', ME] }))).toEqual([])
  expect(ids(d(1), d(2, { storageType: 'cloud', userId: ME, editors: [ME, 'someone'] }))).toEqual([])
})
