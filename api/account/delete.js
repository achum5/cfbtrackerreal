import Stripe from 'stripe';
import { db, adminAuth } from '../_firebaseAdmin.js';
import { verifyAuth } from '../_verifyAuth.js';
import { listSubscriptions } from '../_lib/subscriptionState.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

/**
 * Permanently delete the caller's account.
 *
 * Steps, in order:
 *   1. Cancel every running Stripe subscription; if that fails, stop here
 *   2. Delete the user's Firestore data (user doc + all dynasties + their
 *      subcollections)
 *   3. Delete the Firebase Auth account
 *
 * The order matters: Stripe first (so a user can't be billed for a
 * deleted account), Firestore second (so we don't leave orphans), Auth
 * last (so token verification still works through the earlier steps).
 *
 * Body: optional { confirmEmail: '<email matching auth>' } as an extra
 * gate — we won't proceed unless the body's confirmEmail matches the
 * verified token's email. Defends against accidental double-clicks/CSRF.
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const decoded = await verifyAuth(req, res);
  if (!decoded) return;
  const userId = decoded.uid;
  const userEmail = (decoded.email || '').toLowerCase();

  const { confirmEmail } = req.body || {};
  if (!confirmEmail || String(confirmEmail).toLowerCase() !== userEmail) {
    return res.status(400).json({
      error: 'confirmEmail does not match the authenticated email',
    });
  }

  const result = { stripe: 'none', firestore: 'skipped', auth: 'skipped', errors: [] };

  // 1. Cancel every live subscription. Going on without that would leave the
  //    person billed each month with no account to cancel from.
  try {
    const userData = (await db.collection('users').doc(userId).get()).data() || {};
    if (userData.stripeCustomerId) {
      const subs = await listSubscriptions(stripe, userData.stripeCustomerId);
      const running = subs.filter((s) => s.status !== 'canceled' && s.status !== 'incomplete_expired');
      for (const s of running) await stripe.subscriptions.cancel(s.id);
      result.stripe = `canceled ${running.length}`;
    }
  } catch (e) {
    console.error('[account/delete] could not cancel the subscription:', e.message);
    return res.status(502).json({
      error: 'We could not cancel your subscription, so nothing was deleted. Please try again in a minute.',
    });
  }

  // 2. Delete Firestore data: the user doc and every dynasty they own, with all
  //    of its subcollections. Best-effort; orphans are far less harmful than a
  //    half-deleted account.
  try {
    const dynastiesSnap = await db.collection('dynasties').where('userId', '==', userId).get();
    for (const dynastyDoc of dynastiesSnap.docs) await db.recursiveDelete(dynastyDoc.ref);
    await db.collection('users').doc(userId).delete();
    result.firestore = `ok (dynasties: ${dynastiesSnap.docs.length})`;
  } catch (e) {
    console.error('[account/delete] firestore cleanup failed:', e.message);
    result.firestore = 'failed';
    result.errors.push(`firestore: ${e.message}`);
  }

  // 3. Delete the Firebase Auth account last. After this, the user's ID
  //    token can no longer authenticate.
  try {
    await adminAuth().deleteUser(userId);
    result.auth = 'deleted';
  } catch (e) {
    console.error('[account/delete] auth deletion failed:', e.message);
    result.auth = 'failed';
    result.errors.push(`auth: ${e.message}`);
  }

  const ok = result.auth === 'deleted' && result.firestore.startsWith('ok');
  if (result.errors.length) {
    console.error('[account/delete] completed with errors:', result.errors);
  }
  // Return step statuses but NOT the raw internal error strings (audit M6).
  const { errors, ...safe } = result;
  return res.status(ok ? 200 : 500).json({ ok, ...safe });
}
