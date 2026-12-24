import { describe, it, expect, beforeEach } from 'vitest'
import { makeDynasty, onDevice, openApp, putOnDevice, resetStores, saveInAnotherTab, settle } from './providerHarness'

beforeEach(resetStores)

const ID = '1700000000001'
const player = (pid, over) => ({ pid, name: `Player ${pid}`, position: 'QB', overall: 70, teamsByYear: { 2027: 2 }, ...over })
const dynasty = (over) => makeDynasty({ id: ID, nextPID: 3, players: [player(1), player(2)], ...over })
const overalls = () => Object.fromEntries(onDevice()[0].players.map(p => [p.pid, p.overall]))

describe('one device dynasty open in two tabs', () => {
  it('editing a player in each keeps both edits', async () => {
    putOnDevice(dynasty())
    const [a, b] = [await openApp(ID), await openApp(ID)]
    await a.v.updatePlayer(ID, player(1, { overall: 80 }))
    await b.v.updatePlayer(ID, player(2, { overall: 90 }))
    expect(overalls()).toEqual({ 1: 80, 2: 90 })
    expect(b.v.currentDynasty.players.map(p => p.overall)).toEqual([80, 90])

    await a.v.updatePlayer(ID, player(1, { overall: 81 }))
    expect(overalls()).toEqual({ 1: 81, 2: 90 })
  })

  it('a player deleted in one stays deleted when the other saves', async () => {
    putOnDevice(dynasty())
    const [a, b] = [await openApp(ID), await openApp(ID)]
    await a.v.deletePlayer(ID, 1)
    await b.v.updatePlayer(ID, player(2, { overall: 90 }))
    expect(overalls()).toEqual({ 2: 90 })
  })

  it('saves in a row from one tab still replace each other', async () => {
    putOnDevice(dynasty())
    const app = await openApp(ID)
    const { updateDynasty } = app.v // both from the same, older render
    await updateDynasty(ID, { players: [player(1, { overall: 80 }), player(2)] })
    await updateDynasty(ID, { players: [player(1), player(2, { overall: 90 })] })
    expect(overalls()).toEqual({ 1: 70, 2: 90 })
  })
})

describe('showing what another tab saved', () => {
  const shown = (app) => app.v.currentDynasty?.currentWeek

  it('happens right away in a tab that is on screen', async () => {
    putOnDevice(dynasty())
    const app = await openApp(ID)
    saveInAnotherTab(dynasty({ currentWeek: 9, lastModified: 50 }), makeDynasty({ id: '2', name: 'New' }))
    await settle(30)
    expect(shown(app)).toBe(9)
    expect(app.v.dynasties).toHaveLength(2)
  })

  it('waits until a hidden tab is shown again', async () => {
    putOnDevice(dynasty())
    const app = await openApp(ID)
    document.hidden = true
    saveInAnotherTab(dynasty({ currentWeek: 9, lastModified: 50 }))
    await settle(30)
    expect(shown(app)).toBe(3)
    document.hidden = false
    document.dispatchEvent(new globalThis.Event('visibilitychange'))
    await settle(30)
    expect(shown(app)).toBe(9)
  })

  it('waits while something typed on this page is not saved', async () => {
    putOnDevice(dynasty())
    const app = await openApp(ID)
    document.dispatchEvent(new globalThis.Event('input'))
    saveInAnotherTab(dynasty({ currentWeek: 9, lastModified: 50 }))
    await settle(30)
    expect(shown(app)).toBe(3)

    await app.v.updateDynasty(ID, { nickname: 'typed' })
    await settle(2100)
    expect(shown(app)).toBe(9)
    expect(onDevice()[0]).toMatchObject({ currentWeek: 9, nickname: 'typed' })
  })

  it('waits while a window or an edit page is open', async () => {
    putOnDevice(dynasty())
    const app = await openApp(ID)
    window.location.pathname = `/dynasty/${ID}/player/1/edit`
    saveInAnotherTab(dynasty({ currentWeek: 9, lastModified: 50 }))
    await settle(30)
    expect(shown(app)).toBe(3)
    window.location.pathname = `/dynasty/${ID}`
    await settle(2100)
    expect(shown(app)).toBe(9)
  })
})
