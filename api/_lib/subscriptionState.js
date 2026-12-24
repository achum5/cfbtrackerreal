// One reading of "is this customer paying right now", shared by the webhook,
// the checkout return page and the Upgrade button. All three ask Stripe for the
// customer's subscriptions instead of trusting a single event: events arrive
// out of order, and a customer can have more than one subscription.

const DAY_MS = 24 * 60 * 60 * 1000;

// past_due counts: a single declined card must not end premium mid-retry.
const PAID_STATUSES = new Set(['active', 'trialing', 'past_due']);

// How long a failed payment keeps premium. firestore.rules enforces the stored
// currentPeriodEnd, so this deadline is written there.
const PAST_DUE_GRACE_MS = 7 * DAY_MS;

// Premium stops at currentPeriodEnd, but Stripe's renewal event lands a little
// after it. Without slack a paying user is locked out in between.
const RENEWAL_SLACK_MS = 3 * DAY_MS;

export const millisOf = (ts) => {
  if (ts?.toMillis) return ts.toMillis();
  if (typeof ts?._seconds === 'number') return ts._seconds * 1000;
  if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
  return ts instanceof Date ? ts.getTime() : null;
};

const dateFromUnix = (unix) => (unix ? new Date(unix * 1000) : null);

// The period end moved from the subscription to its first item in recent Stripe
// API versions.
const periodEndOf = (sub) =>
  dateFromUnix(sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end ?? null);

/**
 * Whether this account's premium was given for free. The flag alone isn't
 * enough: it stays set on beta testers who later subscribed, and their paid
 * period then made the old grant look unexpired. A free grant has no
 * subscription, or no real end date.
 */
export function hasFreeGrant(userData, now = Date.now()) {
  if (!userData?._devGranted) return false;
  const end = millisOf(userData.currentPeriodEnd);
  if (end == null || end > now + 400 * DAY_MS) return true;
  return end > now && !userData.subscriptionId;
}

/** Every subscription this customer has in Stripe, newest first. */
export async function listSubscriptions(stripe, customerId) {
  const { data } = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 });
  return [...data].sort((a, b) => b.created - a.created);
}

// The money for this period was refunded or charged back. The subscription is
// still running in Stripe, and counts again once the next period is paid.
const isRevoked = (sub, userData) =>
  !!userData?.revokedSubscriptionId && sub.id === userData.revokedSubscriptionId
  && (periodEndOf(sub)?.getTime() ?? 0) <= (millisOf(userData.revokedPeriodEnd) ?? 0);

/** The subscription that gives premium now: a paid-up one before a past_due one. */
export function pickLiveSubscription(subs, userData = {}) {
  const live = subs.filter((s) => PAID_STATUSES.has(s.status) && !isRevoked(s, userData));
  return live.find((s) => s.status !== 'past_due') || live[0] || null;
}

/** User-doc fields for a live subscription. */
export function premiumFields(sub, customerId, userData = {}, now = Date.now()) {
  const periodEnd = periodEndOf(sub);
  const ending = !!(sub.cancel_at_period_end || sub.cancel_at);
  let accessEnd = periodEnd;
  if (sub.status === 'past_due') {
    // The deadline is set once, at the first failed payment, and never extended.
    const deadline = userData.subscriptionStatus === 'past_due' ? millisOf(userData.currentPeriodEnd) : null;
    accessEnd = new Date(deadline ?? now + PAST_DUE_GRACE_MS);
  } else if (periodEnd && !ending) {
    accessEnd = new Date(periodEnd.getTime() + RENEWAL_SLACK_MS);
  }
  return {
    tier: 'premium',
    stripeCustomerId: customerId,
    subscriptionId: sub.id,
    subscriptionStatus: sub.status,
    currentPeriodEnd: accessEnd,
    billingPeriodEnd: periodEnd,
    cancelAtPeriodEnd: ending,
    cancelAt: dateFromUnix(sub.cancel_at),
    pendingDowngrade: false,
    _devGranted: false,
  };
}

/** User-doc fields once nothing gives premium any more. */
export function freeFields(userData, status) {
  return {
    tier: 'free',
    subscriptionStatus: status,
    cancelAtPeriodEnd: false,
    cancelAt: null,
    // Tells the app to copy cloud dynasties to the device. Only for someone who
    // had premium, not a first checkout that didn't go through.
    ...(userData?.tier === 'premium' ? { pendingDowngrade: true } : {}),
  };
}

/** Marks the current period of `sub` as refunded or charged back. */
export const revokedFields = (sub) => ({
  revokedSubscriptionId: sub.id,
  revokedPeriodEnd: periodEndOf(sub),
});

/**
 * The subscription a charge paid for, or null if Stripe can't say. Charges stopped
 * carrying their invoice, so it goes payment -> invoice -> subscription.
 */
export async function subscriptionIdForCharge(stripe, charge) {
  if (!charge?.payment_intent) return null;
  try {
    const { data } = await stripe.invoicePayments.list({
      payment: { type: 'payment_intent', payment_intent: charge.payment_intent },
      limit: 1,
      expand: ['data.invoice'],
    });
    const invoice = data[0]?.invoice;
    const sub = invoice?.parent?.subscription_details?.subscription ?? invoice?.subscription;
    return typeof sub === 'string' ? sub : sub?.id || null;
  } catch (e) {
    console.warn('[billing] could not match a charge to its subscription:', e.message);
    return null;
  }
}
