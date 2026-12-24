import { describe, it, expect } from 'vitest'
import { parseNumberCell, parseStatCell } from '../playerFieldNormalize'

describe('parseNumberCell', () => {
  it('reads what the game prints, including thousands commas', () => {
    expect(['1,024', '$250,000', '44%', '#7', '\u22123', '42.7'].map(parseNumberCell)).toEqual([1024, 250000, 44, 7, -3, 42.7])
  })
  it('returns null for blank or unreadable cells', () => {
    expect(['', null, undefined, 'N/A'].map(parseNumberCell)).toEqual([null, null, null, null])
  })
})

describe('parseStatCell', () => {
  it('turns plain numbers into numbers and leaves other text alone', () => {
    expect(['3,512', '0', '26:28', '', 'x'].map(parseStatCell)).toEqual([3512, 0, '26:28', null, 'x'])
  })
})
