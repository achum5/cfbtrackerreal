import { describe, it, expect, beforeEach } from 'vitest'
import { CLOUD_ID, inCloud, makeDynasty, onDevice, openApp, putInCloud, putOnDevice, resetStores, settle, signIn } from './providerHarness'

beforeEach(resetStores)

describe('where a save goes', () => {
  it('a cloud dynasty moved to this device still saves, though it keeps its cloud id', async () => {
    signIn({ premium: true })
    putInCloud(CLOUD_ID, makeDynasty(), { players: { 7: { pid: 7, name: 'A B', teamsByYear: { 2027: 2 } } } })
    const app = await openApp(CLOUD_ID)
    expect((await app.v.migrateDynastyStorage(CLOUD_ID, 'local')).success).toBe(true)
    await settle(60)
    expect(inCloud(CLOUD_ID)).toBeUndefined()

    await app.v.updateDynasty(CLOUD_ID, { currentWeek: 4 })
    expect(onDevice().map(d => [d.id, d.currentWeek, d.players.length])).toEqual([[CLOUD_ID, 4, 1]])
  })

  it('a cloud dynasty saves to the cloud', async () => {
    signIn({ premium: true })
    putInCloud(CLOUD_ID, makeDynasty())
    const app = await openApp(CLOUD_ID)
    await app.v.updateDynasty(CLOUD_ID, { currentWeek: 4 })
    expect(inCloud(CLOUD_ID).currentWeek).toBe(4)
    expect(onDevice()).toEqual([])
  })

  it('a dynasty started on this device saves on this device', async () => {
    putOnDevice(makeDynasty({ id: '1700000000000' }))
    const app = await openApp('1700000000000')
    await app.v.updateDynasty('1700000000000', { currentWeek: 4 })
    expect(onDevice()[0].currentWeek).toBe(4)
  })
})
