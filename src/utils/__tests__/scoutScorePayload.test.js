import { describe, it, expect } from 'vitest'
import { buildScoutScorePayload } from '../scoutScore'

describe('buildScoutScorePayload', () => {
  const recruit = { position: 'QB', archetype: 'Dual Threat', stars: 4, attributes: { Speed: 88 } }

  it("compares a recruit with recruits from the dynasty's own game", () => {
    for (const game of ['cfb26', 'cfb27']) {
      const built = buildScoutScorePayload(recruit, game)
      expect(built.reason).toBeUndefined()
      expect(built.payload.sourceGame).toBe(game)
    }
  })
})
