import { it, expect } from 'vitest'
import { CLOUD_ID, makeDynasty, openApp, putInCloud, resetStores, signIn } from './providerHarness'

const seasons = {
  2026: { year: 2026, awards: { heisman: { player: 'Z' } } },
  2027: {
    year: 2027,
    awards: { heisman: { player: 'A' }, maxwell: { player: 'B', class: 'Sr' } },
    conferenceStandings: { SEC: [{ team: 'UGA' }], Pac: [{ team: 'ORE' }] },
  },
}

it('an award or conference taken out of a season is gone on screen and after a reload', async () => {
  await resetStores()
  signIn({ premium: true })
  putInCloud(CLOUD_ID, makeDynasty(), { seasons })
  let app = await openApp(CLOUD_ID)
  await app.v.updateDynasty(CLOUD_ID, { 'awardsByYear.2027': { heisman: { player: 'C' } } }, { wholeSeason: { awardsByYear: 2027 } })
  await app.v.updateDynasty(CLOUD_ID, {
    conferenceStandingsByYear: { ...app.v.currentDynasty.conferenceStandingsByYear, 2027: { SEC: [{ team: 'BAMA' }] } },
  }, { wholeSeason: { conferenceStandingsByYear: 2027 } })

  const check = (dynasty) => {
    expect(dynasty.awardsByYear[2027]).toEqual({ heisman: { player: 'C' } })
    expect(dynasty.awardsByYear[2026]).toEqual({ heisman: { player: 'Z' } })
    expect(dynasty.conferenceStandingsByYear[2027]).toEqual({ SEC: [{ team: 'BAMA' }] })
  }
  check(app.v.currentDynasty)
  app.close()
  app = await openApp(CLOUD_ID)
  check(app.v.currentDynasty)
})
