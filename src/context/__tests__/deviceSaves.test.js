import { describe, it, expect, beforeEach } from 'vitest'
import { CLOUD_ID, device, makeDynasty, onDevice, openApp, putInCloud, putOnDevice, resetStores, settle, signIn } from './providerHarness'

beforeEach(resetStores)

const A = '1700000000001'
const B = '1700000000002'
const names = () => onDevice().map(d => d.name).sort()

describe('saving dynasties on this device', () => {
  it('two saves fired together both stick', async () => {
    putOnDevice(makeDynasty({ id: A }))
    const app = await openApp(A)
    await Promise.all([
      app.v.updateDynasty(A, { nickname: 'first' }),
      app.v.updateDynasty(A, { nickname2: 'second' }),
    ])
    expect(onDevice()[0]).toMatchObject({ nickname: 'first', nickname2: 'second' })
    expect(app.v.currentDynasty).toMatchObject({ nickname: 'first', nickname2: 'second' })
  })

  it('a save that fails does not block the next one', async () => {
    putOnDevice(makeDynasty({ id: A }))
    const app = await openApp(A)
    device.failReads = true
    await expect(app.v.updateDynasty(A, { nickname: 'lost' })).rejects.toThrow()
    device.failReads = false
    await app.v.updateDynasty(A, { nickname: 'kept' })
    expect(onDevice()[0].nickname).toBe('kept')
  })

  it('stores what the start-up clean-ups changed', async () => {
    const { _coachTeamByYearMigrated, ...old } = makeDynasty({ id: A })
    putOnDevice(old)
    await openApp()
    expect(onDevice()[0]._coachTeamByYearMigrated).toBe(true)
  })

  it('a dynasty another tab deleted or added is left as it is on disk', async () => {
    putOnDevice(makeDynasty({ id: A, name: 'A' }), makeDynasty({ id: B, name: 'B' }))
    const app = await openApp(A)
    putOnDevice(makeDynasty({ id: A, name: 'A' }), makeDynasty({ id: '1700000000003', name: 'C' }))
    await app.v.updateDynasty(A, { currentWeek: 5 })
    await settle(30)
    expect(names()).toEqual(['A', 'C'])
  })

  it('starting a dynasty keeps the others as they are on disk', async () => {
    putOnDevice(makeDynasty({ id: A, name: 'A' }))
    const app = await openApp()
    putOnDevice(makeDynasty({ id: A, name: 'A', currentWeek: 9, lastModified: 5 }))
    await app.v.createDynasty({ name: 'New', teamName: 'Akron Zips', startYear: 2025, gameEdition: 'cfb26' })
    await settle(30)
    expect(names()).toEqual(['A', 'New'])
    expect(onDevice().find(d => d.name === 'A').currentWeek).toBe(9)
  })
})

describe('when the device is slow to answer at start-up', () => {
  it('its dynasties still show up, and a new one does not replace them', async () => {
    signIn()
    putInCloud(CLOUD_ID, makeDynasty({ name: 'Cloud' }))
    putOnDevice(makeDynasty({ id: A, name: 'A' }), makeDynasty({ id: B, name: 'B' }))
    device.readDelay = 4200
    const app = await openApp()
    device.readDelay = 0
    await settle(4000)
    expect(app.v.dynasties.map(d => d.name)).toEqual(['Cloud'])
    await settle(300)
    expect(app.v.dynasties.map(d => d.name).sort()).toEqual(['A', 'B', 'Cloud'])
    await app.v.createDynasty({ name: 'New', teamName: 'Akron Zips', startYear: 2025, gameEdition: 'cfb26' })
    expect(names()).toEqual(['A', 'B', 'New'])
  }, 10000)

  it('nothing is written when its list cannot be read', async () => {
    putOnDevice(makeDynasty({ id: A, name: 'A' }))
    device.failReads = true
    const app = await openApp()
    await expect(app.v.createDynasty({ name: 'New', teamName: 'Akron Zips', startYear: 2025, gameEdition: 'cfb26' })).rejects.toThrow()
    device.failReads = false
    expect(names()).toEqual(['A'])
  })
})
