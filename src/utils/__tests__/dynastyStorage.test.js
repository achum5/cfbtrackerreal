import { describe, it, expect } from 'vitest'
import { addFromCloud, hasDeviceCopy, isStoredInCloud, lastChangedAt, mergeDynastyLists } from '../dynastyStorage'

const ID = 'AbCdEfGhIjKlMnOpQrSt'
const cloud = { id: ID, storageType: 'cloud', lastModified: 100 }
const device = (over) => ({ id: '1', storageType: 'local', lastModified: 100, ...over })
const shown = (list) => list.map(d => [d.storageType, d.id])

it('the storage type decides where a dynasty is, the id only when there is none', () => {
  expect(isStoredInCloud({ id: ID, storageType: 'local' })).toBe(false)
  expect(isStoredInCloud({ id: '1', storageType: 'cloud' })).toBe(true)
  expect([isStoredInCloud({ id: ID }), isStoredInCloud({ id: '1700000000000' }), isStoredInCloud(undefined, ID)]).toEqual([true, false, true])
})

it('reads the time of the last change in every form it was stored in', () => {
  expect([
    { lastModified: 5, updatedAt: { seconds: 9 } }, { updatedAt: { seconds: 2 } },
    { updatedAt: { toMillis: () => 3 } }, { updatedAt: '1970-01-01T00:00:01Z' }, {},
  ].map(lastChangedAt)).toEqual([5, 2000, 3, 1000, 0])
})

describe('mergeDynastyLists', () => {
  const copy = device({ copiedFromCloudId: ID })

  it('without premium, an up-to-date copy stands in for the read-only cloud one', () => {
    expect(shown(mergeDynastyLists([copy], [cloud], { isPremium: false }))).toEqual([['local', '1']])
    expect(shown(mergeDynastyLists([device({ id: ID })], [cloud], { isPremium: false }))).toEqual([['local', ID]])
  })

  it('without premium, a cloud dynasty that has no copy or a newer version is listed', () => {
    expect(shown(mergeDynastyLists([device()], [cloud], { isPremium: false }))).toEqual([['local', '1'], ['cloud', ID]])
    expect(shown(mergeDynastyLists([{ ...copy, lastModified: 50 }], [cloud], { isPremium: false }))).toEqual([['local', '1'], ['cloud', ID]])
  })

  it('with premium, both are listed', () => {
    expect(shown(mergeDynastyLists([copy], [cloud], { isPremium: true }))).toEqual([['local', '1'], ['cloud', ID]])
  })
})

describe('moving a cloud dynasty to a device that has an earlier copy', () => {
  const moved = { ...cloud, storageType: 'local', currentWeek: 9 }

  it('replaces the same version', () => {
    expect(addFromCloud([device({ id: ID })], moved, { cloudStays: false })).toEqual([moved])
  })

  it('keeps a different one, under its own id', () => {
    const [kept, added] = addFromCloud([device({ id: ID, lastModified: 50, currentWeek: 2 })], moved, { cloudStays: false })
    expect(added).toBe(moved)
    expect(kept).toMatchObject({ currentWeek: 2, copiedFromCloudId: ID })
    expect(kept.id).not.toBe(ID)
  })
})

it('a dynasty is on the device when a copy of it is at least as new', () => {
  expect(hasDeviceCopy([device({ copiedFromCloudId: ID })], cloud)).toBe(true)
  expect(hasDeviceCopy([device({ copiedFromCloudId: ID, lastModified: 99 })], cloud)).toBe(false)
  expect(hasDeviceCopy([device({ lastModified: 200 })], cloud)).toBe(false)
})
