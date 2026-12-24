import { describe, it, expect } from 'vitest'
import { isStaleRecruitFlag, isPendingRecruit } from '../recruitStatus'

const ENDED = 2030
const p = (over) => ({ isRecruit: true, recruitYear: ENDED, teamsByYear: { [ENDED + 1]: 42 }, ...over })

describe('recruit flag', () => {
  it('holds for this class, including a transfer with a season at their old school', () => {
    for (const signee of [p(), p({ teamsByYear: { [ENDED]: 7, [ENDED + 1]: 42 } })]) {
      expect(isStaleRecruitFlag(signee, ENDED)).toBe(false)
      expect(isPendingRecruit(signee, ENDED)).toBe(true)
    }
  })
  it('is stale on someone from an earlier class who already played', () => {
    const vet = p({ recruitYear: 2028, teamsByYear: { 2029: 42, [ENDED]: 42 } })
    expect(isStaleRecruitFlag(vet, ENDED)).toBe(true)
    expect(isPendingRecruit(vet, ENDED)).toBe(false)
  })
  it('is never pending without the flag', () => {
    expect(isPendingRecruit(p({ isRecruit: false }), ENDED)).toBe(false)
    expect(isPendingRecruit(null, ENDED)).toBe(false)
  })
})
