import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Readable } from 'node:stream'

// The real payment endpoints against an in-memory Firestore and a fake Stripe.
const h = vi.hoisted(() => ({ docs: {}, subs: {}, charges: {}, canceled: [], authDeleted: false, stripeDown: false }))

vi.mock('stripe', () => ({ default: class {
  constructor() {
    this.webhooks = { constructEvent: (raw) => JSON.parse(raw.toString()) }
    this.subscriptions = {
      list: async ({ customer }) => { if (h.stripeDown) throw new Error('down'); return { data: Object.values(h.subs).filter((s) => s.customer === customer) } },
      cancel: async (id) => { if (h.stripeDown) throw new Error('down'); h.canceled.push(id); h.subs[id] = { ...h.subs[id], status: 'canceled' } },
    }
    this.customers = { retrieve: async (id) => ({ id }), create: async () => ({ id: 'cus_1' }) }
    this.checkout = { sessions: { create: async () => ({ url: 'checkout' }), retrieve: async () => ({ customer: 'cus_1', metadata: { firebaseUserId: 'u1' } }) } }
    this.billingPortal = { sessions: { create: async () => ({ url: 'portal' }) } }
    this.charges = { retrieve: async (id) => h.charges[id] }
    this.invoicePayments = { list: async ({ payment }) => ({ data: h.charges[payment.payment_intent] ? [{ invoice: { parent: { subscription_details: { subscription: h.charges[payment.payment_intent] } } } }] : [] }) }
  }
} }))
vi.mock('../../../api/_verifyAuth.js', () => ({ verifyAuth: async () => ({ uid: 'u1', email: 'a@b.c' }) }))
vi.mock('../../../api/_firebaseAdmin.js', () => {
  const ref = (path) => ({
    id: path.split('/').pop(),
    path,
    get: async () => ({ exists: !!h.docs[path], data: () => h.docs[path], ref: ref(path) }),
    set: async (d, o) => { h.docs[path] = { ...(o?.merge ? h.docs[path] : {}), ...d } },
    delete: async () => { delete h.docs[path] },
  })
  const find = (p, f, v) => Object.keys(h.docs).filter((k) => k.startsWith(`${p}/`) && k.split('/').length === 2 && h.docs[k][f] === v)
  const col = (p) => ({ doc: (id) => ref(`${p}/${id}`), where: (f, _o, v) => {
    const q = { limit: () => q, get: async () => { const docs = find(p, f, v).map((k) => ({ id: k.split('/').pop(), ref: ref(k), data: () => h.docs[k] })); return { empty: !docs.length, docs } } }
    return q
  } })
  return {
    db: {
      collection: col,
      runTransaction: async (fn) => fn({ get: (r) => r.get(), set: (r, d, o) => r.set(d, o) }),
      recursiveDelete: async (r) => { for (const k of Object.keys(h.docs)) if (k === r.path || k.startsWith(`${r.path}/`)) delete h.docs[k] },
    },
    FieldValue: { serverTimestamp: () => new Date() },
    adminAuth: () => ({ deleteUser: async () => { h.authDeleted = true } }),
  }
})
vi.mock('../../config/firebase', () => ({ db: {}, auth: {}, storage: {} }))

import webhook from '../../../api/webhook.js'
import checkout from '../../../api/create-checkout-session.js'
import confirmCheckout from '../../../api/confirm-checkout.js'
import deleteAccount from '../../../api/account/delete.js'
import { isPremiumSubscription, isFreeGrant } from '../subscriptionService'

const DAY = 86400e3
const unix = (days) => Math.floor((Date.now() + days * DAY) / 1000)
const inDays = (days) => new Date(Date.now() + days * DAY)
const user = () => h.docs['users/u1']
const premium = () => isPremiumSubscription(user())
const makeSub = (id, status, endDays = 30, extra = {}) => (h.subs[id] = {
  id, customer: 'cus_1', status, created: unix(-100), metadata: { firebaseUserId: 'u1' },
  items: { data: [{ current_period_end: unix(endDays) }] }, cancel_at_period_end: false, cancel_at: null, ...extra,
})
const call = async (handler, body = {}) => {
  const res = { status(c) { res.code = c; return res }, json(b) { res.body = b; return res } }
  await handler({ method: 'POST', headers: {}, body }, res)
  return res
}
let n = 0
const send = async (type, object) => {
  const req = Readable.from([Buffer.from(JSON.stringify({ id: `evt_${++n}`, type, created: unix(0), data: { object } }))])
  Object.assign(req, { method: 'POST', headers: {} })
  const res = { status(c) { res.code = c; return res }, json(b) { res.body = b; return res } }
  await webhook(req, res)
  expect(res.code).toBe(200)
}
const subscribe = () => send('checkout.session.completed', { metadata: { firebaseUserId: 'u1' }, customer: 'cus_1' })
const refund = (id) => { h.charges.pi_1 = id; return send('charge.refunded', { customer: 'cus_1', amount: 250, amount_refunded: 250, payment_intent: 'pi_1' }) }

beforeEach(() => {
  Object.assign(h, { docs: { 'users/u1': { stripeCustomerId: 'cus_1' } }, subs: {}, charges: {}, canceled: [], authDeleted: false, stripeDown: false })
})

describe('an ordinary subscriber', () => {
  beforeEach(async () => { makeSub('sub_1', 'active'); await subscribe(); expect(premium()).toBe(true) })

  it('sees a cancellation however Stripe records it, and keeps access to the end', async () => {
    for (const how of [{ cancel_at_period_end: true }, { cancel_at: unix(30) }]) {
      await send('customer.subscription.updated', makeSub('sub_1', 'active', 30, how))
      expect(user().cancelAtPeriodEnd).toBe(true)
      expect(user().currentPeriodEnd).toEqual(user().billingPeriodEnd)
      expect(premium()).toBe(true)
    }
  })

  it('goes free when the subscription ends', async () => {
    await send('customer.subscription.deleted', makeSub('sub_1', 'canceled', 0))
    expect(user()).toMatchObject({ tier: 'free', pendingDowngrade: true })
  })

  it('is not locked out between the end of the month and the renewal event', () => {
    expect(user().currentPeriodEnd - user().billingPeriodEnd).toBe(3 * DAY)
  })

  it('has 7 days to fix a declined card, however many events Stripe sends', async () => {
    makeSub('sub_1', 'past_due', 30)
    await send('invoice.payment_failed', { customer: 'cus_1' })
    const deadline = user().currentPeriodEnd
    await send('customer.subscription.updated', h.subs.sub_1)
    await call(confirmCheckout)
    expect(user().currentPeriodEnd).toEqual(deadline)
    expect(Math.round((deadline - Date.now()) / DAY)).toBe(7)
    makeSub('sub_1', 'active', 30)
    await send('invoice.payment_succeeded', { customer: 'cus_1' })
    expect(user().subscriptionStatus).toBe('active')
  })

  it('is sent to update the card, not handed premium, once the 7 days are over', async () => {
    makeSub('sub_1', 'past_due', 22)
    Object.assign(user(), { subscriptionStatus: 'past_due', currentPeriodEnd: inDays(-1) })
    expect((await call(checkout)).body).toEqual({ url: 'portal' })
    expect(premium()).toBe(false)
  })

  it('does not get premium back for free after a refund, but does after paying again', async () => {
    await refund('sub_1')
    expect(user()).toMatchObject({ tier: 'free', subscriptionStatus: 'refunded' })
    await send('customer.subscription.updated', h.subs.sub_1)
    expect(premium()).toBe(false)
    expect((await call(checkout)).body).toEqual({ url: 'checkout' })
    expect(h.canceled).toEqual(['sub_1'])
    makeSub('sub_2', 'active')
    await subscribe()
    expect(premium()).toBe(true)
  })

  it('has premium again when a refunded subscription renews', async () => {
    await refund('sub_1')
    await send('customer.subscription.updated', makeSub('sub_1', 'active', 60))
    expect(premium()).toBe(true)
  })
})

describe('a customer with two subscriptions', () => {
  beforeEach(async () => { makeSub('sub_paid', 'active'); makeSub('sub_dup', 'active', 30, { created: unix(-200) }); await subscribe() })

  it('keeps premium when the extra one is cancelled or refunded', async () => {
    await send('customer.subscription.deleted', makeSub('sub_dup', 'canceled', 30))
    await refund('sub_dup')
    expect(user()).toMatchObject({ tier: 'premium', subscriptionId: 'sub_paid', pendingDowngrade: false })
  })

  it('leaves premium alone when Stripe cannot say which one was refunded', async () => {
    await refund(null)
    expect(premium()).toBe(true)
  })
})

it('an old event arriving late does not undo a new subscription', async () => {
  makeSub('sub_1', 'active')
  await subscribe()
  await send('customer.subscription.created', { ...h.subs.sub_1, status: 'incomplete' })
  expect(user()).toMatchObject({ tier: 'premium', pendingDowngrade: false })
})

it('a first payment that does not go through does not move any dynasties', async () => {
  await send('customer.subscription.created', makeSub('sub_1', 'incomplete'))
  expect(user().tier).toBe('free')
  expect(user().pendingDowngrade).toBeUndefined()
})

describe('free grants', () => {
  const beta = (extra) => { h.docs['users/u1'] = { stripeCustomerId: 'cus_1', tier: 'premium', subscriptionStatus: 'active', _devGranted: true, ...extra } }

  it('a former beta tester who now pays is treated as a paying customer', async () => {
    beta({ subscriptionId: 'sub_1', currentPeriodEnd: inDays(20) })
    expect(isFreeGrant(user())).toBe(false)
    await send('customer.subscription.updated', makeSub('sub_1', 'active', 20, { cancel_at_period_end: true }))
    expect(user()).toMatchObject({ _devGranted: false, cancelAtPeriodEnd: true })
  })

  it('a lifetime account is never touched by an old subscription', async () => {
    beta({ currentPeriodEnd: inDays(36500), subscriptionId: 'sub_old' })
    const before = { ...user() }
    makeSub('sub_old', 'past_due')
    await send('invoice.payment_failed', { customer: 'cus_1' })
    await send('customer.subscription.deleted', makeSub('sub_old', 'canceled'))
    expect(user()).toEqual(before)
    expect(isFreeGrant(user())).toBe(true)
    expect((await call(checkout)).body).toEqual({ alreadySubscribed: true, comped: true })
  })
})

describe('deleting an account', () => {
  beforeEach(() => { makeSub('sub_1', 'active'); h.docs['dynasties/d1'] = { userId: 'u1' }; h.docs['dynasties/d1/teamFuture/x'] = {} })

  it('cancels the subscription and removes everything', async () => {
    const res = await call(deleteAccount, { confirmEmail: 'a@b.c' })
    expect(res.code).toBe(200)
    expect(h.canceled).toEqual(['sub_1'])
    expect(Object.keys(h.docs)).toEqual([])
    expect(h.authDeleted).toBe(true)
    await send('customer.subscription.deleted', h.subs.sub_1)
    expect(user()).toBeUndefined()
  })

  it('stops, and says so, if the subscription could not be cancelled', async () => {
    h.stripeDown = true
    const res = await call(deleteAccount, { confirmEmail: 'a@b.c' })
    expect(res.code).toBe(502)
    expect(res.body.error).toMatch(/subscription/)
    expect(user()).toBeDefined()
    expect(h.authDeleted).toBe(false)
  })
})

it('a save file key only opens the uploader’s own saves', async () => {
  const { isOwnSaveKey } = await import('../../../api/_handlers/cfb27/save-parse.js')
  expect(isOwnSaveKey('cfb27-saves/u1/3f2a-9b.bin', 'u1')).toBe(true)
  for (const key of ['cfb27-saves/u1/../../images/u2/a.webp', 'cfb27-saves/u1/../u2/a.bin', 'cfb27-saves/u2/a.bin', 'cfb27-saves/u1/%2e%2e/a.bin']) {
    expect(isOwnSaveKey(key, 'u1')).toBe(false)
  }
})
