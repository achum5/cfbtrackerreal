import { describe, it, expect } from 'vitest'
import { ownerNewJobData } from '../newJobOwnership'

const job = (uid) => ({ takingNewJob: true, team: 'Ohio State', teamTid: 70, position: 'HC', uid })

describe('ownerNewJobData', () => {
  it("applies an owner's answer on a dynasty saved without an owner id", () => {
    // Free dynasties made before Oct 16 2026 have no userId; the Dashboard
    // treats their user as the owner and stamps the answer with their uid.
    expect(ownerNewJobData({ newJobData: job('abc') })).toEqual(job('abc'))
    expect(ownerNewJobData({ userId: null, newJobData: job('abc') })).toEqual(job('abc'))
  })

  it("applies the owner's own stamped answer", () => {
    expect(ownerNewJobData({ userId: 'abc', newJobData: job('abc') })).toEqual(job('abc'))
  })

  it('applies an unstamped (older) answer', () => {
    expect(ownerNewJobData({ userId: 'abc', newJobData: job(undefined) })).toEqual(job(undefined))
  })

  it("never lets someone else's answer move the owner's team", () => {
    expect(ownerNewJobData({ userId: 'abc', newJobData: job('member') })).toBeNull()
  })

  it('returns null when there is no answer', () => {
    expect(ownerNewJobData({ userId: 'abc' })).toBeNull()
    expect(ownerNewJobData(null)).toBeNull()
  })
})
