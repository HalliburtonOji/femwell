import { createClientFromRequest } from 'npm:@base44/sdk@0.8.20';
import Stripe from 'npm:stripe@14.21.0';

const stripe = new Stripe(Deno.env.get('STRIPE_API_KEY'));

const ONE_SHOT_PRICES = new Map([['year_ahead', 1900], ['chart_atelier', 2900], ['choose_the_day', 5500]]);

Deno.serve(async (req) => {
  const body = await req.text();
  const sig = req.headers.get('stripe-signature');
  const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET');

  let event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, sig, webhookSecret);
  } catch (err) {
    return Response.json({ error: `Webhook error: ${err.message}` }, { status: 400 });
  }

  const base44 = createClientFromRequest(req);

  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const session = event.data.object;
    const metadata = session.metadata || {};
    const { user_id, plan, product, kind } = metadata;

    // ── One-shot product completion (kind === 'one_shot') ───────────────
    if (kind === 'one_shot') {
      const price = ONE_SHOT_PRICES.get(product);
      if (!price || !user_id || !session.id || session.mode !== 'payment' ||
          session.currency !== 'gbp' || session.amount_total !== price ||
          session.payment_status !== 'paid' || typeof session.payment_intent !== 'string' ||
          !session.payment_intent.startsWith('pi_')) {
        return Response.json({ received: true, pending: true });
      }
      try {
        const purchases = base44.asServiceRole.entities.OneShotPurchases;
        const existing = await purchases.filter({ stripe_session_id: session.id }, undefined, 2);
        if (!Array.isArray(existing) || existing.length > 1 || existing.error || existing.failed ||
            existing.partial || existing.ok === false || existing.success === false) {
          throw new Error('Ambiguous receipt');
        }
        const row = existing[0];
        if (row && (!row.id || row.user_id !== user_id || row.product !== product || row.price_pence !== price ||
            row.stripe_session_id !== session.id || row.failed || row.partial || row.error ||
            row.ok === false || row.success === false ||
            (row.stripe_payment_intent_id && row.stripe_payment_intent_id !== session.payment_intent))) {
          throw new Error('Receipt mismatch');
        }
        if (row?.status === 'paid' && row.paid_at && row.stripe_payment_intent_id === session.payment_intent) {
          return Response.json({ received: true, kind: 'one_shot', product });
        }
        if (row && row.status !== 'pending_payment') throw new Error('Unexpected status');
        const now = new Date().toISOString();
        const patch = {
          status: 'paid',
          paid_at: now,
          stripe_payment_intent_id: session.payment_intent,
        };
        const saved = row
          ? await purchases.update(row.id, patch)
          : await purchases.create({ user_id, product, price_pence: price, stripe_session_id: session.id, created_at: now, ...patch });
        if (!saved?.id || (row && saved.id !== row.id) || saved.user_id !== user_id ||
            saved.product !== product || saved.stripe_session_id !== session.id ||
            saved.price_pence !== price || saved.status !== 'paid' || !saved.paid_at ||
            saved.stripe_payment_intent_id !== session.payment_intent || saved.error ||
            saved.partial || saved.failed || saved.ok === false || saved.success === false) {
          throw new Error('Unconfirmed receipt');
        }
      } catch {
        return Response.json({ error: 'Purchase confirmation unavailable' }, { status: 503 });
      }

      return Response.json({ received: true, kind: 'one_shot', product });
    }

    // ── Subscription completion (existing behaviour) ─────────────────────
    if (event.type === 'checkout.session.completed' && user_id && plan) {
      const existing = await base44.asServiceRole.entities.Entitlements.filter({ user_id });
      if (existing.length > 0) {
        await base44.asServiceRole.entities.Entitlements.update(existing[0].id, { plan, user_id });
      } else {
        await base44.asServiceRole.entities.Entitlements.create({ user_id, plan });
      }
    }
  }

  return Response.json({ received: true });
});
