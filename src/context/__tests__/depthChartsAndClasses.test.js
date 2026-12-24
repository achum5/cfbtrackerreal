import { describe, it, expect, beforeEach } from 'vitest'
import { CLOUD_ID, clone, cloud, inCloud, makeDynasty, onDevice, openApp, putInCloud, resetStores, settle, signIn, toasts } from './providerHarness'
import { getPublicDynastyCached, getPublicDynastyWithSubcollections } from '../../services/dynastyService'

const chart = { slotOf: { 7: 'QB1' }, order: { QB1: [7] }, leaveFlags: [] }
const roster = [{ name: 'Signee One', stars: 4 }]
const player = { pid: 7, name: 'A B', teamsByYear: { 2027: 2 } }
const collections = { players: { 7: player }, teamFuture: { 2: chart }, recruitingClasses: { '1_2027': { roster } } }
const found = (d) => ({
  players: d.players.length,
  chart: d.teamFuture?.[2],
  roster: d.teams[1].byYear[2027]?.recruitingClassRoster,
})
const everything = { players: 1, chart, roster }

let saved
beforeEach(async () => {
  await resetStores()
  signIn({ premium: true })
  putInCloud(CLOUD_ID, makeDynasty({ isPublic: true, shareCode: 'abcd1234' }), collections)
  saved = null
  window.showSaveFilePicker = async () => ({
    createWritable: async () => ({ write: async (text) => { saved = JSON.parse(text) }, close: async () => {} }),
  })
})

describe('depth charts and signing classes', () => {
  it('are in a backup made from Home, without opening the dynasty first', async () => {
    const app = await openApp()
    await app.v.exportDynasty(CLOUD_ID)
    expect(found(saved)).toEqual(everything)
  })

  it('come along when a dynasty moves to this device and back to the cloud', async () => {
    const app = await openApp()
    expect((await app.v.migrateDynastyStorage(CLOUD_ID, 'local')).success).toBe(true)
    await settle(30)
    expect(found(onDevice()[0])).toEqual(everything)

    const { success, dynasty } = await app.v.migrateDynastyStorage(CLOUD_ID, 'cloud')
    expect(success).toBe(true)
    expect(found(dynasty)).toEqual(everything)
    expect(inCloud(`${dynasty.id}/teamFuture/2`)).toEqual(chart)
    expect(inCloud(`${dynasty.id}/recruitingClasses/1_2027`)).toEqual({ roster })
    expect(inCloud(dynasty.id)).not.toHaveProperty('teamFuture')
    expect(found({ ...inCloud(dynasty.id), players: [] }).roster).toBeUndefined()
  })

  it('go to their own collections when a backup is imported to the cloud', async () => {
    const app = await openApp()
    await app.v.exportDynasty(CLOUD_ID)
    cloud.docs.clear()
    const file = { text: JSON.stringify(saved) }
    globalThis.FileReader = class { readAsText(f) { this.onload({ target: { result: f.text } }) } }
    await app.v.importDynasty(file)
    const id = [...cloud.docs.keys()].find(p => /^dynasties\/[^/]+$/.test(p)).split('/')[1]
    expect(inCloud(`${id}/teamFuture/2`)).toEqual(chart)
    expect(inCloud(`${id}/recruitingClasses/1_2027`)).toEqual({ roster })
    expect(inCloud(id)).not.toHaveProperty('teamFuture')
  })

  it('are on a share link, from the server route and without it', async () => {
    expect(found(await getPublicDynastyWithSubcollections('abcd1234'))).toEqual(everything)

    const rows = (docs) => Object.entries(docs).map(([id, data]) => ({ id, data: clone(data) }))
    let served
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => served })
    served = { mainDoc: { id: CLOUD_ID, ...clone(inCloud(CLOUD_ID)) }, ...Object.fromEntries(Object.entries(collections).map(([k, v]) => [k, rows(v)])) }
    expect(found(await getPublicDynastyCached('abcd1234'))).toEqual(everything)
    served = { mainDoc: served.mainDoc, players: served.players } // an answer cached before the route sent them
    expect(found(await getPublicDynastyCached('abcd1234')).players).toBe(1)
  })
})

it('no backup is made of a dynasty that cannot be loaded', async () => {
  const app = await openApp()
  cloud.failReads = true
  await app.v.exportDynasty(CLOUD_ID)
  expect(saved).toBe(null)
  expect(toasts.at(-1)).toEqual(['error', expect.stringContaining('nothing was exported')])
})
