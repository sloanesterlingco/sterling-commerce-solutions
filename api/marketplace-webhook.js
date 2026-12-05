import stripeEnvironment from '../lib/marketplace-stripe.cjs';
import records from '../lib/marketplace-store.cjs';

const WEBHOOK_MAX = 256 * 1024;
function reply(status, body, extra = {}) {
  return Response.json(body, {status, headers:{'Cache-Control':'no-store', ...extra}});
}
async function readRawBody(request) {
  const declared = request.headers.get('content-length');
  if (declared != null && (!/^\d+$/.test(declared) || Number(declared) > WEBHOOK_MAX)) {
    throw new RangeError('Oversized webhook');
  }
  if (!request.body) return Buffer.alloc(0);
  const stream = request.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const {value, done} = await stream.read();
      if (done) break;
      size += value.byteLength;
      if (size > WEBHOOK_MAX) {
        await stream.cancel().catch(()=>{});
        throw new RangeError('Oversized webhook');
      }
      chunks.push(Buffer.from(value));
    }
  } finally { stream.releaseLock(); }
  return Buffer.concat(chunks,size);
}

// Use Vercel's Web Request handler; the stream is never parsed as JSON before
// Stripe verifies the signature over the original bytes.
export function createWebhookHandler({getStripe, gate, getSecret, getStore, log = console.warn}) {
  return async function webhook(request) {
    if (request.method !== 'POST') return reply(405,{error:'Method not allowed'},{Allow:'POST'});
    let stripe, secret;
    try {
      gate();
      secret = getSecret();
      if (typeof secret !== 'string' || !/^whsec_[A-Za-z0-9_-]{10,250}$/.test(secret)) throw new Error('Signing secret not configured');
      stripe = getStripe();
    } catch { return reply(503,{error:'Sandbox checkout webhook unavailable'}); }
    const signature = request.headers.get('stripe-signature');
    if (!signature || signature.length > 2048) return reply(400,{error:'Invalid webhook signature'});
    let raw;
    try { raw = await readRawBody(request); }
    catch (error) { return reply(error instanceof RangeError ? 413 : 400,{error:'Invalid webhook body'}); }
    let event;
    try { event = stripe.webhooks.constructEvent(raw, signature, secret); }
    catch { return reply(400,{error:'Invalid webhook signature'}); }
    if (event.livemode !== false) return reply(400,{error:'Live events are not allowed'});
    if (!records.EVENT_TYPES.has(event.type)) return reply(200,{ignored:true});
    const obj = event.data?.object;
    if (obj?.metadata?.scs_marketplace !== 'sandbox_v1') return reply(200,{ignored:true});
    if (obj.object !== 'checkout.session' || obj.livemode !== false ||
      !/^cs_test_[A-Za-z0-9_]{8,180}$/.test(obj.id ?? '') ||
      !/^[A-Za-z0-9_-]{16,128}$/.test(obj.client_reference_id ?? '') ||
      obj.client_reference_id !== obj.metadata.attempt_id) return reply(400,{error:'Invalid sandbox Checkout event'});
    try {
      const store = getStore();
      const session = await stripe.checkout.sessions.retrieve(obj.id, {expand:['line_items','payment_intent','invoice']});
      const result = await store.applyStripeEvent({event,session});
      return reply(200,{received:true,status:result.status});
    } catch (error) {
      // Log only a fixed code; never emit Stripe/Firestore messages or bodies
      // that could include identifiers, purchase details, or configuration.
      log('sandbox marketplace webhook reconciliation failed', error instanceof records.MarketplaceStateError ? error.code : 'PROVIDER_UNAVAILABLE');
      return reply(503,{error:'Sandbox checkout confirmation pending reconciliation'});
    }
  };
}

export const POST = createWebhookHandler({
  getStripe:()=>stripeEnvironment.getSandboxStripe(),
  gate:()=>stripeEnvironment.assertPreviewEnabled(),
  getSecret:()=>process.env.MARKETPLACE_STRIPE_WEBHOOK_SECRET,
  getStore:()=>records.getMarketplaceStore()
});
