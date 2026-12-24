import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('firebase/firestore', async () => (await import('./saveHarness')).firestoreMock)
vi.mock('../../config/firebase', () => ({ db: {}, auth: {}, storage: {} }))
vi.mock('../../services/storage', async () => (await import('./saveHarness')).storageMock)
vi.mock('../AuthContext', async () => (await import('./saveHarness')).authMock)
vi.mock('../../components/ui/Toast', async () => (await import('./saveHarness')).toastMock)
import { DynastyProvider } from '../DynastyContext'
import { cloud, DELETE, device, open, session } from './saveHarness'

const ME = 'ownerUid0000000000000001'
const ID = 'cloudDynastyId0000001'
const dynasty = (over = {}) => ({
  id: ID, storageType: 'cloud', userId: ME, editors: [ME], _subcollectionsMigrated: true, startYear: 2026, currentYear: 2027, currentTid: 57,
  teams: { 57: { tid: 57, abbr: 'MICH', name: 'Michigan Wolverines', primaryColor: '#111111', byYear: { 2027: { conference: 'Big Ten' } } } },
  players: [], games: [], ...over,
})
beforeEach(() => { session.user = { uid: ME }; session.isPremium = true })

describe('things you remove on a cloud dynasty stay removed', () => {
  it('deletes a preview on the server and on the page', async () => {
    const app = open(DynastyProvider, dynasty({
      playoffPreviewByYear: { 2026: { text: 'keep' }, 2027: { text: 'x' } }, weekOnePreviewByYear: { 2027: { text: 'x' } },
    }))
    await app.value().deletePlayoffPreview(ID, 2027)
    await app.value().deleteWeekOnePreview(ID, 2027)
    const season = Object.assign({}, ...cloud.writes.filter(w => w.path.endsWith('/seasons/2027')).map(w => w.data))
    expect(season).toMatchObject({ playoffPreview: DELETE, weekOnePreview: DELETE })
    expect(app.current().playoffPreviewByYear).toEqual({ 2026: { text: 'keep' } })
    expect(app.current().weekOnePreviewByYear).toEqual({})
  })

  it('resets a rivalry on the page, so the next save cannot bring it back', async () => {
    const app = open(DynastyProvider, dynasty({ rivalryOverrides: { a: { name: 'X' }, b: { name: 'Y', hidden: true } }, memberLabels: { [ME]: 'Me', other: 'Gone' } }))
    await app.value().updateDynasty(ID, { rivalryOverrides: { b: { hidden: true } }, memberLabels: { [ME]: 'Me' } })
    expect(app.current().rivalryOverrides).toEqual({ b: { hidden: true } })
    expect(app.current().memberLabels).toEqual({ [ME]: 'Me' })
    await app.value().updateDynasty(ID, { [`memberLabels.${ME}`]: 'New' })
    expect(app.current().memberLabels).toEqual({ [ME]: 'New' })
  })
})

describe('Edit Team', () => {
  const branding = { name: 'Michigan Machines', abbreviation: 'mach' }

  it('a league member can save branding and add a team', async () => {
    session.user = { uid: 'memberUid000000000000001' }
    session.isPremium = false
    const app = open(DynastyProvider, dynasty({ editors: [ME, 'memberUid000000000000001'] }), { owned: false })
    expect(await app.value().updateTeambuilderTeam(ID, 57, branding)).toMatchObject({ success: true })
    expect(cloud.writes.at(-1).data).toMatchObject({ 'teams.57.name': 'Michigan Machines', 'teams.57.abbr': 'MACH' })
    expect(await app.value().addCustomTeam(ID, { name: 'New U', abbreviation: 'NEWU' })).toMatchObject({ success: true, tid: 1001 })
  })

  it('a name and a conference changed in one save both stick on this device', async () => {
    const app = open(DynastyProvider, dynasty({ id: '1', storageType: 'local' }))
    // The editor saves both from the same render.
    const { saveTeamYearInfo, updateTeambuilderTeam } = app.value()
    await saveTeamYearInfo('1', 'MICH', 2027, { conference: 'SEC' })
    await updateTeambuilderTeam('1', 57, branding)
    expect(device.dynasties[0].teams[57]).toMatchObject({
      name: 'Michigan Machines', abbr: 'MACH', primaryColor: '#111111', byYear: { 2027: { conference: 'SEC' } },
    })
  })
})
