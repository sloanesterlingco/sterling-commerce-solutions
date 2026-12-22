'use strict';

const { parseCart, approvedPriceIds, resolvePrices, sessionPattern } = require('../lib/marketplace-catalog.cjs');
const { assertPreviewEnabled, getSandboxStripe, trustedOrigin, response } = require('../lib/marketplace-stripe.cjs');
const records = require('../lib/marketplace-store.cjs');

function hostedLink(session, attemptId) {
  if (session.livemode !== false || !sessionPattern.test(session.id || '') ||
      session.client_reference_id !== attemptId ||
      session.metadata?.scs_marketplace !== 'sandbox_v1' ||
      session.metadata?.attempt_id !== attemptId || session.status !== 'open' ||
      session.payment_status === 'paid') return null;
  let url;
  try { url = new URL(session.url); } catch { return null; }
  if (url.protocol !== 'https:' || url.host !== 'checkout.stripe.com' ||
      url.username || url.password || !['/c/pay/'+session.id, '/g/pay/'+session.id].includes(url.pathname)) return null;
  return { url: url.href, sessionId: session.id };
}

function createCheckoutHandler({
  gate = assertPreviewEnabled, getStripe = getSandboxStripe, getStore = records.getMarketplaceStore,
  origin = trustedOrigin, prices = approvedPriceIds, clock = Date.now
} = {}) {
  return async function checkout(req, res) {
    if(req.method==='GET'){
      let phase='Preview';
      try{
        gate();phase='Database configuration';const db=getStore();
        phase='Database access';const open=await db.acceptsNewCheckout();
        phase='Stripe test configuration';const stripe=getStripe();
        phase='Test price';await resolvePrices(stripe,['tier1'],prices());
        return response(res,200,{enabled:open,stage:open?'Ready':'Paused'});
      }catch(e){return response(res,503,{enabled:false,stage:phase,code:Number.isInteger(e.code)?e.code:undefined});}
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow','POST');
      return response(res, 405, { error: 'Method not allowed.' });
    }
    let base;
    try { gate(); base = origin(); }
    catch { return response(res,503,{ error:'Sandbox checkout is not available.' }); }
    if (req.headers?.origin !== base) return response(res,403,{ error:'Open checkout from the preview marketplace.' });
    const type = req.headers?.['content-type'] || '';
    const size = req.headers?.['content-length'];
    if (!/^application\/json(?:\s*;|$)/i.test(type) ||
        (size != null && (!/^\d+$/.test(size) || Number(size) > 4096)))
      return response(res,415,{ error:'Send a small JSON cart.' });
    let body;
    try { body = typeof req.body === 'string' ? (req.body.length <= 4096 ? JSON.parse(req.body) : null) : req.body; }
    catch { return response(res,400,{ error:'We could not read the cart.' }); }
    const cart = parseCart(body);
    if (!cart) return response(res,400,{ error:'Choose Commerce Launch only.' });
    let store, stripe, itemPrices;
    try {
      stripe = getStripe();
      store = getStore();
      itemPrices = await resolvePrices(stripe, cart.ids, prices());
    } catch { return response(res,503,{ error:'Sandbox prices could not be verified. No session was created.' }); }
    try {
      const { attemptId, sku, mode, currency } = cart;
      const priorAttempt = await store.loadAttempt(attemptId);
      if (priorAttempt && ['expired','failed'].includes(priorAttempt.status))
        return response(res,410,{ state:'expired',error:'Your previous payment session ended. You can start a new checkout.' });
      const attempt = await store.createAttempt({ attemptId, sku, items:itemPrices, mode, currency });
      if (attempt.sessionId) {
        const prior = await stripe.checkout.sessions.retrieve(attempt.sessionId);
        if (prior.livemode === false && prior.status === 'expired' && prior.client_reference_id === attemptId &&
            prior.metadata?.scs_marketplace === 'sandbox_v1' && prior.metadata?.attempt_id === attemptId)
          return response(res,410,{ state:'expired',error:'Your previous payment session expired. You can start a new checkout.' });
        const link = hostedLink(prior, attemptId);
        return link ? response(res,200,link) : response(res,409,{ error:'This checkout is no longer open. Start a new cart after checking its status.' });
      }
      if (!Number.isSafeInteger(attempt.createdAtMs) || attempt.createdAtMs > clock() + 5_000 ||
          clock() - attempt.createdAtMs > 25 * 60_000)
        return response(res,409,{ error:'This checkout attempt needs reconciliation. Contact support before trying again.' });
      await store.reserveStore({ sku, attemptId });
      // A timeout is not proof no session exists. A retry repeats the same Stripe
      // idempotency key, exact items and exact expiry. Never unlock on uncertainty.
      const session = await stripe.checkout.sessions.create({
        mode, allowed_payment_method_types:['card'], ...(mode === 'payment' ? {customer_creation:'always'} : {}),
        line_items:itemPrices.map(it => ({ price:it.priceId, quantity:1 })),
        client_reference_id:attemptId,
        metadata:{ scs_marketplace:'sandbox_v1', attempt_id:attemptId },
        success_url:base+'/marketplace/checkout-return?session_id={CHECKOUT_SESSION_ID}',
        cancel_url:base+'/marketplace/?checkout=canceled',
        expires_at:Math.floor(attempt.createdAtMs / 1000) + 60 * 60,
      }, { apiVersion:'2026-11-18.endive', idempotencyKey:'scs-marketplace-sandbox-v1:'+attemptId });
      const link = hostedLink(session, attemptId);
      if (!link) throw new Error('unexpected_session');
      await store.bindSession({ sku, attemptId, sessionId:session.id });
      return response(res,200,link);
    } catch (e) {
      if (e?.code === 'CHECKOUT_PAUSED') return response(res,503,{ error:'Sandbox checkout is not available.' });
      if (e?.code === 'ATTEMPT_CONFLICT' || e?.code === 'STORE_UNAVAILABLE')
        return response(res,409,{ error:'This storefront is reserved or this checkout is no longer available.' });
      return response(res,503,{ error:'Checkout could not be confirmed. Retry this cart without changing its selections.' });
    }
  };
}
module.exports = createCheckoutHandler();
module.exports.createCheckoutHandler = createCheckoutHandler;
