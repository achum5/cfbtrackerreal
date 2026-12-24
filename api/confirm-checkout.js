import Stripe from 'stripe';
import { verifyAuth } from './_verifyAuth.js';
import { db } from './_firebaseAdmin.js';
import { hasFreeGrant, listSubscriptions, pickLiveSubscription, premiumFields } from './_lib/subscriptionState.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

/**
 * POST /api/confirm-checkout  { sessionId?: string }
 *
 * Called by the client when the user returns from Stripe checkout
 * (?payment=success&session_id=...). Verifies the caller's Firebase token,
 * confirms the checkout/subscription state DIRECTLY with Stripe, and writes
 * the same premium fields the webhook writes.
 *
 * Why this exists: during beta, users paid and never received premium
 * because activation depended entirely on webhook delivery. This endpoint
 * makes the success-return path self-sufficient — if the webhook also
 * lands, the writes are identical and idempotent.
 *
 * Security: uid comes from the verified token only. When a sessionId is
 * supplied, the session's metadata.firebaseUserId must match the caller —
 * you cannot confirm someone else's checkout onto your account. Without a
 * sessionId we fall back to the caller's own stored stripeCustomerId, so
 * there is nothing to spoof.
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const decoded = await verifyAuth(req, res);
  if (!decoded) return;
  const userId = decoded.uid;

  const { sessionId } = req.body || {};

  try {
    const userRef = db.collection('users').doc(userId);
    const userData = (await userRef.get()).data() || {};
    if (hasFreeGrant(userData)) return res.status(200).json({ ok: true, status: 'active' });
    let customerId = userData.stripeCustomerId || null;

    // Prefer the checkout session: it works even if the stripeCustomerId
    // write at checkout-creation time failed, and it pins the confirmation
    // to a checkout this exact user initiated.
    if (sessionId && typeof sessionId === 'string') {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      if (session.metadata?.firebaseUserId !== userId) {
        return res.status(403).json({ error: 'This checkout does not belong to your account.' });
      }
      customerId = session.customer || customerId;
    }

    if (!customerId) {
      return res.status(404).json({ error: 'No Stripe customer on this account.' });
    }

    const liveSub = pickLiveSubscription(await listSubscriptions(stripe, customerId), userData);

    if (!liveSub) {
      // Paid checkout with no subscription yet is a transient state (or the
      // payment actually failed / was for something else). Tell the client
      // to retry shortly rather than writing anything.
      return res.status(202).json({ pending: true });
    }

    await userRef.set({ ...premiumFields(liveSub, customerId, userData), updatedAt: new Date() }, { merge: true });

    console.log(`[confirm-checkout] user ${userId} → premium (${liveSub.id}, ${liveSub.status})`);
    return res.status(200).json({ ok: true, status: liveSub.status });
  } catch (error) {
    console.error('[confirm-checkout] failed:', error);
    return res.status(500).json({ error: 'Could not confirm your subscription. Please try again.' });
  }
}
