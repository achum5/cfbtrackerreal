import { describe, it, expect, beforeEach } from 'vitest'
import { CLOUD_ID, USER, cloud, inCloud, makeDynasty, onDevice, openApp, putInCloud, putOnDevice, resetStores, settle, signIn, toasts } from './providerHarness'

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

const ended = { tier: 'free', pendingDowngrade: true }
const player = { 7: { pid: 7, name: 'A B', teamsByYear: { 2027: 2 } } }
const listed = (app) => app.v.dynasties.map(d => [d.storageType, d.currentWeek]).sort()
const seedLapsed = () => {
  signIn({ subscription: ended })
  cloud.docs.set(`users/${USER.uid}`, { ...ended })
  putInCloud(CLOUD_ID, makeDynasty({ lastModified: 100, schemaVersion: undefined }), { players: player })
}

describe('when premium ends', () => {
  it('each cloud dynasty is copied to this device once, under an id of its own', async () => {
    seedLapsed()
    let app = await openApp()
    await settle(150)
    const [copy] = onDevice()
    expect(copy).toMatchObject({ copiedFromCloudId: CLOUD_ID, storageType: 'local', currentWeek: 3 })
    expect(copy.id).not.toBe(CLOUD_ID)
    expect(copy.players).toHaveLength(1)
    expect(listed(app)).toEqual([['local', 3]])
    expect(toasts.map(t => t[0])).toEqual(['info'])
    expect(cloud.docs.get(`users/${USER.uid}`).pendingDowngrade).toBe(false)

    await app.v.updateDynasty(copy.id, { currentWeek: 9 })
    app.close()
    app = await openApp() // still flagged in this session's subscription
    await settle(150)
    expect(onDevice().map(d => d.currentWeek)).toEqual([9])
    expect(listed(app)).toEqual([['local', 9]])
  })

  it('a failed copy is reported and tried again next time', async () => {
    seedLapsed()
    putInCloud('ZZCdEfGhIjKlMnOpQrSt', makeDynasty({ lastModified: 100 }))
    cloud.failReads = true
    const app = await openApp()
    await settle(150)
    expect(toasts.map(t => t[0])).toEqual(['error'])
    expect(cloud.docs.get(`users/${USER.uid}`).pendingDowngrade).toBe(true)
    app.close()

    cloud.failReads = false
    await openApp()
    await settle(150)
    expect(onDevice()).toHaveLength(2)
    expect(cloud.docs.get(`users/${USER.uid}`).pendingDowngrade).toBe(false)
  })

  it('nothing is copied for someone who has premium again', async () => {
    seedLapsed()
    signIn({ premium: true, subscription: { ...ended, tier: 'premium' } })
    await openApp()
    await settle(150)
    expect(onDevice()).toEqual([])
  })

  it('a second time, a copy with work in it is kept beside the new one', async () => {
    seedLapsed()
    putOnDevice(
      makeDynasty({ id: '1', currentWeek: 14, lastModified: 50, copiedFromCloudId: CLOUD_ID, copiedFromCloudAt: 20 }),
      makeDynasty({ id: '2', currentWeek: 2, lastModified: 20, copiedFromCloudId: CLOUD_ID, copiedFromCloudAt: 20 }),
    )
    await openApp()
    await settle(150)
    expect(onDevice().map(d => [d.id, d.currentWeek])).toEqual([['1', 14], ['2', 3]])
  })
})

describe('when premium is back', () => {
  it('shows a newer device copy next to the cloud dynasty and changes neither', async () => {
    // Copies made by earlier versions share the cloud id.
    putInCloud(CLOUD_ID, makeDynasty({ lastModified: 100 }))
    putOnDevice(makeDynasty({ id: CLOUD_ID, currentWeek: 14, lastModified: 200 }), makeDynasty({ id: '1', currentWeek: 1 }))
    signIn()
    const app = await openApp()
    expect(listed(app)).toEqual([['local', 1], ['local', 14]])

    signIn({ premium: true })
    app.rerender()
    await settle(100)
    expect(listed(app)).toEqual([['cloud', 3], ['local', 1], ['local', 14]])
    expect(new Set(app.v.dynasties.map(d => d.id)).size).toBe(3)
    expect(onDevice().map(d => d.currentWeek)).toEqual([14, 1])
    expect(inCloud(CLOUD_ID).currentWeek).toBe(3)

    const copy = onDevice()[0]
    await app.v.updateDynasty(copy.id, { currentWeek: 15 })
    await app.v.updateDynasty(CLOUD_ID, { currentWeek: 4 })
    expect(onDevice()[0].currentWeek).toBe(15)
    expect(inCloud(CLOUD_ID).currentWeek).toBe(4)
  })

  it('an older copy stays on disk but is not listed', async () => {
    signIn({ premium: true })
    putInCloud(CLOUD_ID, makeDynasty({ lastModified: 100 }))
    putOnDevice(makeDynasty({ id: CLOUD_ID, currentWeek: 2, lastModified: 100 }), makeDynasty({ id: '1', currentWeek: 1 }))
    const app = await openApp()
    expect(listed(app)).toEqual([['cloud', 3], ['local', 1]])
    expect(onDevice()).toHaveLength(2)
  })
})
