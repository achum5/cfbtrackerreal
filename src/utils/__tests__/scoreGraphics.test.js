import { describe, it, expect } from 'vitest'
import { buildScoreGraphicFields, getEditableGraphics, getShownGraphic } from '../scoreGraphics'

describe('score graphic editing', () => {
  // A save merges the new fields over the old game.
  const save = (game, slots, shown) => ({ ...game, ...buildScoreGraphicFields(slots, shown) })

  it('stores the filled slots and mirrors the shown one', () => {
    expect(buildScoreGraphicFields({ team1: 'a', neutral: '', team2: 'b' }, 'team2'))
      .toEqual({ scoreGraphics: { team1: 'a', team2: 'b' }, scoreGraphicShown: 'team2', scoreGraphic: 'b' })
    expect(buildScoreGraphicFields({ neutral: 'a' }, 'team2').scoreGraphicShown).toBe('neutral')
  })

  it('removing the last image leaves none to show', () => {
    const game = save({ id: 'g' }, { team1: 'a' }, 'team1')
    expect(getShownGraphic(game)).toBe('a')
    expect(getShownGraphic(save(game, {}, 'team1'))).toBe('')
  })

  it('puts a legacy image in the neutral slot, where it survives a save and can be removed', () => {
    for (const legacy of [{ scoreGraphic: 'old' }, { scoreGraphic: 'old', scoreGraphics: {} }]) {
      expect(getEditableGraphics(legacy)).toEqual({ neutral: 'old' })
      expect(getShownGraphic(save(legacy, getEditableGraphics(legacy), ''))).toBe('old')
      expect(getShownGraphic(save(legacy, { neutral: '' }, 'neutral'))).toBe('')
    }
    expect(getEditableGraphics({ scoreGraphic: 'a', scoreGraphics: { team1: 'a' } })).toEqual({ team1: 'a' })
    expect(getEditableGraphics({})).toEqual({})
  })
})
