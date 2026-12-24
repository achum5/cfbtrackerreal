import { describe, it, expect, vi } from 'vitest'

vi.mock('../../services/storage', async () => (await import('./pcSyncHarness')).storageMock)
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: null, isPremium: false, subscription: null }) }))
vi.mock('../../components/ui/Toast', () => ({ useToast: () => ({ toast: { error() {}, success() {}, info() {}, warning() {} } }) }))

import { DynastyProvider } from '../DynastyContext'
import { openDynasty, pcDynasty, TID, USER } from './pcSyncHarness'

describe('advancing a console dynasty into the offseason with a new job accepted', () => {
  const NEW = TID[4]
  const advance = async (over) => {
    const { value } = openDynasty(DynastyProvider, pcDynasty({
      platform: 'console', currentPhase: 'postseason', currentWeek: 5, teamName: 'Ohio State Buckeyes',
      userId: 'me', memberTeams: { me: [USER], friend: [TID[7]] },
      newJobData: { takingNewJob: true, team: 'UGA', teamTid: NEW, position: 'OC' }, ...over,
    }))
    await value().advanceWeek('1')
    return value().currentDynasty
  }

  it('moves the coach for next season and keeps last season at the old school', async () => {
    const d = await advance({ coaches: { c_1: { cid: 'c_1', name: 'Pat', controlledBy: 'me', byYear: { 2026: { teamTid: USER, role: 'HC' } } } } })
    expect(d).toMatchObject({ currentPhase: 'offseason', currentTid: NEW, coachPosition: 'OC', newJobData: null })
    expect(d.coaches.c_1.byYear).toMatchObject({ 2026: { teamTid: USER, role: 'HC' }, 2027: { teamTid: NEW, role: 'OC', hiredVia: 'carousel' } })
    expect(d.memberTeams).toEqual({ me: [NEW], friend: [TID[7]] })
    expect(d.memberTeamHistory.me[2026]).toEqual([USER])
  })

  it('still moves the team when no coach is on record', async () => {
    expect((await advance()).memberTeams).toEqual({ me: [NEW], friend: [TID[7]] })
  })
})
