import { describe, it, expect } from 'vitest'
import { passerRating } from '../passerRating'

describe('passerRating', () => {
  it('uses the college formula', () => {
    expect(passerRating(18, 31, 230, 3, 4)).toBeCloseTo(126.5, 1)
    expect(passerRating(250, 360, 3500, 35, 5)).toBeCloseTo(180.4, 1)
    expect(passerRating(0, 0, 0, 0, 0)).toBe(0)
  })
})
