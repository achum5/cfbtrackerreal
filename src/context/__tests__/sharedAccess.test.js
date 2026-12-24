import { describe, it, expect } from 'vitest'
import { isLostSharedDynasty } from '../DynastyContext'

describe('an open dynasty that is not in the shared list', () => {
  it('stays open when it is saved on this device, whoever it names as owner', () => {
    for (const userId of [undefined, null, 'me', 'another-account']) {
      expect(isLostSharedDynasty({ id: 1, storageType: 'local', userId }, 'me')).toBe(false)
      expect(isLostSharedDynasty({ id: 1, userId }, 'me')).toBe(false)
    }
  })

  it('closes only when it is another person\'s cloud dynasty', () => {
    expect(isLostSharedDynasty({ id: 'a', storageType: 'cloud', userId: 'commish' }, 'me')).toBe(true)
    expect(isLostSharedDynasty({ id: 'a', storageType: 'cloud', userId: 'me' }, 'me')).toBe(false)
    expect(isLostSharedDynasty(null, 'me')).toBe(false)
  })
})
