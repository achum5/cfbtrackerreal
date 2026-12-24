import { it, expect } from 'vitest'
import { CLOUD_ID, makeDynasty, openApp, putInCloud, resetStores, signIn } from './providerHarness'
import { getHeismanVideoUrl, withHeismanVideoUrl } from '../../utils/heismanVideo'

it('a removed Heisman video stays removed after a reload, and the rest of the awards stay', async () => {
  await resetStores()
  signIn({ premium: true })
  putInCloud(CLOUD_ID, makeDynasty(), {
    seasons: { 2027: { year: 2027, awards: { heisman: { player: 'A', videoUrl: 'https://youtu.be/abc123' }, maxwell: { player: 'B' } } } },
  })
  let app = await openApp(CLOUD_ID)
  const awards = app.v.currentDynasty.awardsByYear
  await app.v.updateDynasty(CLOUD_ID, { awardsByYear: { ...awards, 2027: withHeismanVideoUrl(awards[2027], '') } })
  app.close()

  app = await openApp(CLOUD_ID)
  expect(getHeismanVideoUrl(app.v.currentDynasty, 2027)).toBe(null)
  expect(app.v.currentDynasty.awardsByYear[2027]).toMatchObject({ heisman: { player: 'A' }, maxwell: { player: 'B' } })
})
