import Stripe from 'stripe';
import { db, FieldValue } from './_firebaseAdmin.js';
import {
  freeFields,
  hasFreeGrant,
  listSubscriptions,
  millisOf,
  pickLiveSubscription,
  premiumFields,
  revokedFields,
  subscriptionIdForCharge,
} from './_lib/subscriptionState.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

// Stripe sends raw body; signature verification needs it un-parsed.
export const config = {
  api: {
    bodyParser: false,
  },
};

async function getRawBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

const tsFromUnix = (unix) => (unix ? new Date(unix * 1000) : null);

/**
 * Find the user doc to update for a given Stripe event. Tries (in order):
 *   1. metadata.firebaseUserId on the subscription / object (set at
 *      checkout time so it's available before the customer is linked)
 *   2. stripeCustomerId field on the users collection
 *
 * Returns null if no match.
 */
async function findUserRefForCustomer({ customerId, metadataUid }) {
  if (metadataUid) {
    const ref = db.collection('users').doc(metadataUid);
    return ref;
  }
  if (customerId) {
    const snap = await db.collection('users')
      .where('stripeCustomerId', '==', customerId)
      .limit(1)
      .get();
    if (!snap.empty) return snap.docs[0].ref;
  }
  return null;
}

/**
 * Append a record to the audit log so we can debug delivery issues
 * without re-reading Stripe. Best-effort — do not fail the webhook over
 * a log write.
 */
async function logEvent(event, status, extra = {}) {
  try {
    await db.collection('webhookEvents').doc(event.id).set({
      type: event.type,
      created: tsFromUnix(event.created),
      receivedAt: FieldValue.serverTimestamp(),
      status,
      livemode: event.livemode || false,
      ...extra,
    }, { merge: true });
  } catch (e) {
    console.warn('[Webhook] log write failed:', e.message);
  }
}

/**
 * Bring a user doc in line with what Stripe says right now. The event only says
 * who to look at: its own snapshot may be old or about another subscription.
 * Returns the status to log.
 */
async function syncUser(event, { customerId, metadataUid, endedStatus = 'canceled' }) {
  const userRef = await findUserRefForCustomer({ customerId, metadataUid });
  if (!userRef) return 'skipped_no_user';
  const snap = await userRef.get();
  // A deleted account's own cancellation must not bring its record back.
  if (!snap.exists) return 'skipped_no_user';
  const userData = snap.data() || {};
  if (hasFreeGrant(userData)) return 'skipped_dev_granted';

  const live = pickLiveSubscription(await listSubscriptions(stripe, customerId), userData);
  await userRef.set({
    ...(live ? premiumFields(live, customerId, userData) : freeFields(userData, endedStatus)),
    lastStripeEventCreated: tsFromUnix(event.created),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  console.log(`[Webhook] ${event.type}: user ${userRef.id} → ${live ? live.status : 'free'}`);
  return 'processed';
}

/**
 * A payment was fully refunded or charged back: end premium for the period it
 * paid for, unless the customer still pays for another subscription.
 */
async function revokeCharge(event, charge, status) {
  const customerId = charge.customer;
  const userRef = await findUserRefForCustomer({ customerId });
  if (!userRef) return 'skipped_no_user';
  const userData = (await userRef.get()).data() || {};
  if (hasFreeGrant(userData)) return 'skipped_dev_granted';

  const subs = await listSubscriptions(stripe, customerId);
  const live = pickLiveSubscription(subs, userData);
  const chargedId = await subscriptionIdForCharge(stripe, charge);
  // Stripe usually says which subscription the charge was for. If it can't, only
  // a customer with a single one is certain.
  const charged = chargedId
    ? subs.find((s) => s.id === chargedId)
    : (subs.length === 1 ? subs[0] : null);
  if (live && charged?.id !== live.id) return 'processed_other_subscription';

  await userRef.set({
    ...freeFields(userData, status),
    ...(charged ? revokedFields(charged) : {}),
    lastStripeEventCreated: tsFromUnix(event.created),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  console.log(`[Webhook] ${event.type}: user ${userRef.id} → free (${status})`);
  return 'processed';
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let event;
  try {
    const rawBody = await getRawBody(req);
    const signature = req.headers['stripe-signature'];
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err) {
    console.error('[Webhook] signature verification failed:', err.message);
    return res.status(400).json({ error: `Webhook Error: ${err.message}` });
  }

  console.log(`[Webhook] received ${event.type} id=${event.id}`);

  // Idempotency: Stripe redelivers events on transient errors and may
  // deliver them out of order. Track by event.id; skip if we've already
  // succeeded once. Use a transaction so concurrent deliveries don't
  // double-process.
  const eventRef = db.collection('webhookEvents').doc(event.id);
  // A still-running sibling invocation marks the event 'processing'. Treat
  // a recent 'processing' as an in-flight duplicate so concurrent Stripe
  // redeliveries don't both fall through and double-process. A STALE
  // 'processing' (older than this window, i.e. a crashed prior run) is
  // allowed to reprocess so an event can't get permanently stuck.
  const PROCESSING_LOCK_MS = 60 * 1000;
  let duplicate = false;
  try {
    await db.runTransaction(async (tx) => {
      const existing = await tx.get(eventRef);
      const data = existing.exists ? existing.data() : null;
      if (data?.status === 'processed') {
        duplicate = true;
        return;
      }
      if (data?.status === 'processing') {
        const startedMs = millisOf(data.receivedAt);
        if (startedMs == null || (Date.now() - startedMs) < PROCESSING_LOCK_MS) {
          duplicate = true;
          return;
        }
      }
      tx.set(eventRef, {
        type: event.type,
        created: tsFromUnix(event.created),
        receivedAt: FieldValue.serverTimestamp(),
        status: 'processing',
        livemode: event.livemode || false,
      }, { merge: true });
    });
  } catch (e) {
    // Do NOT continue past a failed idempotency transaction — that was the
    // bug that let concurrent deliveries double-process. Return 500 so
    // Stripe retries the delivery cleanly (audit C2).
    console.error('[Webhook] idempotency tx failed:', e.message);
    return res.status(500).json({ error: 'Idempotency check failed; retry' });
  }
  if (duplicate) {
    console.log(`[Webhook] duplicate/in-flight event ${event.id}, skipping`);
    return res.status(200).json({ received: true, duplicate: true });
  }

  try {
    const object = event.data.object;
    let status = 'processed';
    switch (event.type) {
      case 'checkout.session.completed': {
        const metadataUid = object.metadata?.firebaseUserId;
        if (!metadataUid) {
          console.warn('[Webhook] checkout.session.completed without firebaseUserId metadata');
          status = 'skipped_no_uid';
          break;
        }
        status = await syncUser(event, { customerId: object.customer, metadataUid });
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        status = await syncUser(event, {
          customerId: object.customer,
          metadataUid: object.metadata?.firebaseUserId,
        });
        break;

      case 'invoice.payment_failed':
      case 'invoice.payment_succeeded':
        status = await syncUser(event, { customerId: object.customer });
        break;

      case 'charge.refunded':
        // Stripe doesn't cancel on a partial refund, and neither do we.
        if (object.amount_refunded === object.amount) {
          status = await revokeCharge(event, object, 'refunded');
        }
        break;

      case 'charge.dispute.created':
        // The bank has already taken the money back.
        status = await revokeCharge(event, await stripe.charges.retrieve(object.charge), 'disputed');
        break;

      case 'customer.deleted': {
        const userRef = await findUserRefForCustomer({ customerId: object.id });
        if (!userRef) { status = 'skipped_no_user'; break; }
        const userData = (await userRef.get()).data() || {};
        const granted = hasFreeGrant(userData);
        await userRef.set({
          ...(granted ? {} : freeFields(userData, 'canceled')),
          stripeCustomerId: null,
          subscriptionId: null,
          lastStripeEventCreated: tsFromUnix(event.created),
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        console.log(`[Webhook] stripe customer deleted: user ${userRef.id}`);
        break;
      }

      default:
        console.log(`[Webhook] unhandled event type: ${event.type}`);
        await logEvent(event, 'unhandled');
        return res.status(200).json({ received: true, unhandled: true });
    }

    await logEvent(event, 'processed', status === 'processed' ? {} : { outcome: status });
    return res.status(200).json({ received: true });
  } catch (error) {
    console.error('[Webhook] handler error:', error.message, error.stack);
    await logEvent(event, 'error', { error: error.message });
    return res.status(500).json({ error: 'Webhook handler failed', message: error.message });
  }
}
