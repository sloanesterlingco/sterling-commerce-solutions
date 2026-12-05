'use strict';

// A single sandbox inventory across all preview deployments. Do not scope these
// locks to a deployment or browser session: that would allow duplicate sales.
const DEV_PROJECT = 'sterling-financial-vault-dev';
const APP_NAME = 'scs-marketplace-sandbox-v1';
const EMULATOR_PROJECT = 'demo-scs-checkout';
const STORES = new Set(['store1', 'store2']);
const PACKAGES = new Set(['package0', 'package1', 'package2']);
const PLANS = new Set(['plan0', 'plan1', 'plan2']);
const MAX_ADDONS = 8;
const ADDON_ID = /^addon_[a-z0-9_]{1,24}$/;
const EVENT_TYPES = new Set([
  'checkout.session.completed', 'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed', 'checkout.session.expired'
]);
const TERMINAL = new Set(['paid', 'expired', 'failed', 'abandoned']);
const ATTEMPT_ID = /^[A-Za-z0-9_-]{16,128}$/;
const SESSION_ID = /^cs_test_[A-Za-z0-9_]{8,180}$/;
const EVENT_ID = /^evt_[A-Za-z0-9_]{6,170}$/;
const PRICE_ID = /^price_[A-Za-z0-9_]{4,170}$/;

class MarketplaceStateError extends Error {
  constructor(code, message) { super(message); this.name = 'MarketplaceStateError'; this.code = code; }
}
function requireThat(condition, code, message) {
  if (!condition) throw new MarketplaceStateError(code, message);
}
function validateAttemptId(id) { requireThat(typeof id === 'string' && ATTEMPT_ID.test(id), 'INVALID_ATTEMPT', 'Invalid attempt reference'); }
function validateSessionId(id) { requireThat(typeof id === 'string' && SESSION_ID.test(id), 'INVALID_SESSION', 'Invalid sandbox session'); }
function normalizeSku(sku) {
  requireThat(sku == null || STORES.has(sku), 'INVALID_SKU', 'Invalid storefront inventory reference');
  return sku ?? null;
}
function builtInKind(id) {
  if (STORES.has(id)) return 'acquisition';
  if (PACKAGES.has(id)) return 'package';
  if (PLANS.has(id)) return 'plan';
  return null;
}
function normalizedAttempt({attemptId, sku, items, mode, currency}) {
  validateAttemptId(attemptId);
  sku = normalizeSku(sku);
  requireThat(currency === 'usd' && Array.isArray(items) && items.length >= 1 && items.length <= MAX_ADDONS + 2,
    'INVALID_ORDER', 'Unsupported order');
  const clean = items.map((i) => {
    requireThat(i && typeof i.id === 'string' && /^[A-Za-z0-9_-]{3,30}$/.test(i.id) &&
      typeof i.priceId === 'string' && PRICE_ID.test(i.priceId) && Number.isSafeInteger(i.unitAmount) &&
      i.unitAmount > 0 && typeof i.recurring === 'boolean', 'INVALID_ORDER', 'Malformed checkout expectation');
    const builtIn = builtInKind(i.id);
    const kind = i.kind === undefined ? builtIn : i.kind;
    requireThat((builtIn ? kind === builtIn : kind === 'addon' && ADDON_ID.test(i.id)) && i.recurring === (kind === 'plan'),
      'INVALID_ORDER', 'Unsupported item type or billing interval');
    return {id: i.id, priceId: i.priceId, unitAmount: i.unitAmount, recurring: i.recurring, kind};
  }).sort((a,b)=>a.id.localeCompare(b.id));
  const plans = clean.filter(i=>i.kind==='plan');
  const primary = clean.filter(i=>i.kind==='acquisition'||i.kind==='package');
  const addons = clean.filter(i=>i.kind==='addon');
  const acquisition = primary[0]?.kind === 'acquisition' ? primary[0].id : null;
  requireThat(clean.length === new Set(clean.map(i=>i.priceId)).size && clean.length === new Set(clean.map(i=>i.id)).size &&
    plans.length <= 1 && primary.length <= 1 && addons.length <= MAX_ADDONS &&
    mode === (plans.length ? 'subscription' : 'payment') && sku === acquisition &&
    Number.isSafeInteger(clean.reduce((sum,i)=>sum+i.unitAmount,0)),
    'INVALID_ORDER', 'Inconsistent checkout expectation');
  return {attemptId, sku, items: clean, mode, currency};
}
function sameExpectation(a,b) {
  if (!a || !b || a.attemptId !== b.attemptId || a.sku !== b.sku || a.mode !== b.mode || a.currency !== b.currency || a.items.length !== b.items.length) return false;
  return a.items.every((x,i)=>{
    const y=b.items[i];
    return x.id===y.id && x.priceId===y.priceId && x.unitAmount===y.unitAmount && x.recurring===y.recurring &&
      (x.kind === undefined ? builtInKind(x.id) : x.kind) === y.kind;
  });
}
function preferredId(value, pattern) {
  const id = typeof value === 'string' ? value : value?.id;
  return typeof id === 'string' && pattern.test(id) ? id : null;
}
function verifySessionAgainstAttempt(session, attempt) {
  validateSessionId(session?.id);
  requireThat(session.livemode === false && session.client_reference_id === attempt.attemptId &&
    session.metadata?.scs_marketplace === 'sandbox_v1' && session.metadata?.attempt_id === attempt.attemptId &&
    session.mode === attempt.mode && session.currency === attempt.currency &&
    !session.after_expiration?.recovery?.enabled,
    'SESSION_MISMATCH', 'Checkout session does not match the order');
  const total = attempt.items.reduce((n,i)=>n+i.unitAmount,0);
  requireThat(session.amount_subtotal === total && session.amount_total === total &&
    (session.total_details?.amount_discount ?? 0) === 0 && (session.total_details?.amount_tax ?? 0) === 0 &&
    (session.total_details?.amount_shipping ?? 0) === 0,
    'SESSION_MISMATCH', 'Checkout totals do not match the order');
  const page = session.line_items;
  requireThat(page && page.has_more === false && Array.isArray(page.data) && page.data.length === attempt.items.length,
    'SESSION_MISMATCH', 'Unexpected checkout line items');
  const expected = new Map(attempt.items.map(i=>[i.priceId,i]));
  for (const line of page.data) {
    const price = line?.price;
    const item = expected.get(price?.id);
    requireThat(item && line.quantity === 1 && line.currency === attempt.currency && price.currency === attempt.currency &&
      price.unit_amount === item.unitAmount && line.amount_subtotal === item.unitAmount && line.amount_total === item.unitAmount &&
      (line.amount_discount ?? 0) === 0 && (line.amount_tax ?? 0) === 0 &&
      (item.recurring
        ? price.type === 'recurring' && price.recurring?.interval === 'month' && price.recurring?.interval_count === 1 && price.recurring?.usage_type !== 'metered'
        : price.type === 'one_time' && price.recurring == null),
      'SESSION_MISMATCH', 'Checkout price, quantity or interval does not match the order');
    expected.delete(price.id);
  }
  requireThat(expected.size === 0, 'SESSION_MISMATCH', 'Missing checkout line items');
  if (session.payment_status === 'paid') {
    const invoice = session.invoice;
    const intent = session.payment_intent;
    const settled = session.mode === 'payment'
      ? intent?.livemode === false && intent.status === 'succeeded' && intent.currency === attempt.currency && intent.amount_received === total
      : invoice?.livemode === false && invoice.status === 'paid' && invoice.currency === attempt.currency && invoice.amount_paid === total;
    requireThat(settled, 'PAYMENT_MISMATCH', 'Captured sandbox payment does not match the order');
  }
}
function classifyEvent(event, session) {
  if (!EVENT_TYPES.has(event?.type)) return 'ignored';
  if (event.type === 'checkout.session.expired') {
    return session.status === 'expired' && session.payment_status === 'unpaid' ? 'expired' : 'ignored';
  }
  if (event.type === 'checkout.session.async_payment_failed') {
    // Never release on a decline while Checkout can still be used, or while the
    // provider still reports processing/paid. Uncertain states fail closed.
    const status = session.payment_intent?.status;
    if (session.status === 'complete' && session.payment_status === 'unpaid' &&
      (status === 'requires_payment_method' || status === 'canceled')) return 'failed';
    if (session.payment_status === 'paid' || session.status === 'expired') return 'ignored';
    throw new MarketplaceStateError('STRIPE_STATE_CHANGED', 'Stripe has not confirmed terminal async failure');
  }
  if (session.status === 'complete' && session.payment_status === 'paid') return 'paid';
  if (event.type === 'checkout.session.completed' && session.status === 'complete' && session.payment_status === 'unpaid') return 'pending';
  if (event.type === 'checkout.session.completed' && session.status === 'expired') return 'ignored';
  throw new MarketplaceStateError('STRIPE_STATE_CHANGED', 'Stripe status is not ready to settle the event');
}

function createMarketplaceStore({db, timestamp = () => new Date(), epoch = () => Date.now(), requireCheckoutControl = false}) {
  const namespace = db.collection('scs_marketplace_checkout_sandbox_v1').doc('sandbox');
  const controlRef = namespace.collection('operator').doc('checkout');
  const attemptRef = id=>namespace.collection('attempts').doc(id);
  const holdRef = sku=>namespace.collection('inventory').doc(sku);
  const orderRef = id=>namespace.collection('orders').doc(id);
  const eventRef = id=>namespace.collection('events').doc(id);
  const read = async ref => { const snap = await ref.get(); return snap.exists ? snap.data() : null; };

  async function acceptsNewCheckout() {
    return !requireCheckoutControl || (await read(controlRef))?.acceptNewCheckout === true;
  }

  async function createAttempt(input) {
    const expected = normalizedAttempt(input);
    return db.runTransaction(async tx=>{
      const ref = attemptRef(expected.attemptId);
      const [attempt, control] = await Promise.all([tx.get(ref), requireCheckoutControl ? tx.get(controlRef) : null]);
      requireThat(!requireCheckoutControl || control?.data()?.acceptNewCheckout === true,
        'CHECKOUT_PAUSED', 'New sandbox checkout is paused');
      const found = attempt.data();
      if (found) {
        requireThat(sameExpectation(found, expected) && !TERMINAL.has(found.status), 'ATTEMPT_CONFLICT', 'Attempt reference was already used');
        return found;
      }
      const record = {...expected, status:'created', sessionId:null, createdAt:timestamp(), createdAtMs:epoch()};
      tx.create(ref,record);
      return record;
    });
  }

  async function reserveStore({sku, attemptId}) {
    validateAttemptId(attemptId);
    sku = normalizeSku(sku);
    if (!sku) return {reserved:false};
    return db.runTransaction(async tx=>{
      const ref = holdRef(sku);
      const [a,h] = await Promise.all([tx.get(attemptRef(attemptId)),tx.get(ref)]);
      const attempt = a.data(), hold = h.data();
      requireThat(attempt && attempt.sku === sku && !TERMINAL.has(attempt.status), 'ATTEMPT_CONFLICT', 'No active matching attempt');
      if (hold) {
        requireThat(hold.status === 'held' && hold.attemptId === attemptId, 'STORE_UNAVAILABLE', 'Storefront is reserved or sold');
        return {reserved:true};
      }
      requireThat(!attempt.sessionId, 'ATTEMPT_CONFLICT', 'Existing session cannot obtain a new reservation');
      tx.create(ref,{sku, attemptId, status:'held', sessionId:null, createdAt:timestamp()});
      return {reserved:true};
    });
  }

  async function bindSession({sku, attemptId, sessionId}) {
    validateAttemptId(attemptId); validateSessionId(sessionId); sku = normalizeSku(sku);
    return db.runTransaction(async tx=>{
      const aRef=attemptRef(attemptId), oRef=orderRef(sessionId), hRef=sku ? holdRef(sku) : null;
      const [a,o,h] = await Promise.all([tx.get(aRef),tx.get(oRef),hRef?tx.get(hRef):null]);
      const attempt=a.data(), order=o.data(), hold=h?.data();
      requireThat(attempt && attempt.sku === sku && (!attempt.sessionId || attempt.sessionId === sessionId) &&
        (!order || order.attemptId === attemptId), 'ATTEMPT_CONFLICT', 'Checkout session association conflicts');
      // A signed event may settle before the create handler can persist its
      // response; never overwrite an already-bound or finalized order.
      if (attempt.sessionId === sessionId && order) return order;
      requireThat(!TERMINAL.has(attempt.status) && (!sku || (hold?.status === 'held' && hold.attemptId === attemptId && (!hold.sessionId || hold.sessionId === sessionId))),
        'ATTEMPT_CONFLICT', 'Checkout hold was not maintained');
      const record={attemptId, sku, sessionId, status:'pending', onboardingStatus:'not_started', createdAt:timestamp()};
      tx.update(aRef,{sessionId,status:'pending'});
      if (hRef) tx.update(hRef,{sessionId});
      if (!order) tx.create(oRef,record);
      return order ?? record;
    });
  }

  async function releaseStore({sku, attemptId, sessionId}) {
    validateAttemptId(attemptId); sku = normalizeSku(sku);
    // This helper is strictly for a definite pre-creation rejection. Only
    // verified terminal Stripe webhooks release any bound session.
    if (sessionId != null) return {released:false};
    return db.runTransaction(async tx=>{
      const aRef=attemptRef(attemptId), hRef=sku ? holdRef(sku) : null;
      const [a,h] = await Promise.all([tx.get(aRef),hRef?tx.get(hRef):null]);
      const attempt=a.data(), hold=h?.data();
      if (!attempt || attempt.sku !== sku || attempt.status !== 'created' || attempt.sessionId != null) return {released:false};
      if (sku && !(hold?.status === 'held' && hold.attemptId === attemptId && hold.sessionId == null)) return {released:false};
      tx.update(aRef,{status:'abandoned', updatedAt:timestamp()});
      if (hRef) tx.delete(hRef);
      return {released:true};
    });
  }

  async function applyStripeEvent({event, session}) {
    requireThat(event?.livemode === false && typeof event.id === 'string' && EVENT_ID.test(event.id) &&
      EVENT_TYPES.has(event.type) && event.data?.object?.id === session?.id && event.data.object.livemode === false &&
      event.data.object.client_reference_id === session.client_reference_id &&
      event.data.object.metadata?.scs_marketplace === 'sandbox_v1' &&
      event.data.object.metadata?.attempt_id === session.client_reference_id,
      'INVALID_EVENT', 'Invalid sandbox Checkout event');
    validateSessionId(session.id);
    const attemptId = session.client_reference_id;
    validateAttemptId(attemptId);
    const nextStatus = classifyEvent(event, session);
    return db.runTransaction(async tx=>{
      const eRef=eventRef(event.id), aRef=attemptRef(attemptId), oRef=orderRef(session.id);
      const [e,a,o] = await Promise.all([tx.get(eRef),tx.get(aRef),tx.get(oRef)]);
      const attempt=a.data(), order=o.data();
      if (e.exists) return {status:'duplicate'};
      requireThat(attempt && (!attempt.sessionId || attempt.sessionId === session.id) &&
        (!order || order.attemptId === attemptId), 'ATTEMPT_CONFLICT', 'No matching authoritative Checkout attempt');
      verifySessionAgainstAttempt(session,attempt);
      // Paid is irreversible in this acquisition workflow. A refund, if ever
      // authorized later, does not automatically relist the store.
      if (attempt.status === 'paid' || nextStatus === 'ignored' ||
        (['expired','failed'].includes(attempt.status) && nextStatus !== 'paid')) {
        tx.create(eRef,{eventType:event.type, sessionId:session.id, outcome:'ignored', processedAt:timestamp()});
        return {status:attempt.status};
      }
      requireThat(!TERMINAL.has(attempt.status),'ATTEMPT_CONFLICT','Payment conflicts with a closed checkout attempt');
      const hRef=attempt.sku ? holdRef(attempt.sku) : null;
      const hold=hRef ? (await tx.get(hRef)).data() : null;
      if (hRef) requireThat(hold?.status === 'held' && hold.attemptId === attemptId &&
        (!hold.sessionId || hold.sessionId === session.id),'ATTEMPT_CONFLICT','Inventory hold conflicts with Checkout event');
      const now=timestamp();
      const record={attemptId, sku:attempt.sku, sessionId:session.id, status:nextStatus,
        onboardingStatus:nextStatus==='paid' ? 'awaiting_operator' : 'not_started',
        itemIds:attempt.items.map(i=>i.id), mode:attempt.mode, currency:attempt.currency,
        amountTotal:session.amount_total, createdAt:order?.createdAt ?? now, updatedAt:now};
      if(nextStatus==='paid') Object.assign(record,{
        paidAt:now,
        stripeCustomerId:preferredId(session.customer,/^cus_[A-Za-z0-9]+$/),
        stripeSubscriptionId:preferredId(session.subscription,/^sub_[A-Za-z0-9]+$/),
        stripePaymentIntentId:preferredId(session.payment_intent,/^pi_[A-Za-z0-9]+$/),
        // Durable manual queue only. Never grants buyer access or sends email.
        onboardingTask:attempt.sku ? 'verify_transfer_and_contact_via_stripe' : 'confirm_service_scope_and_contact_via_stripe'
      });
      tx.set(oRef,record);
      tx.update(aRef,{sessionId:session.id,status:nextStatus,updatedAt:now});
      if (hRef) {
        if (nextStatus === 'expired' || nextStatus === 'failed') tx.delete(hRef);
        else tx.update(hRef,{sessionId:session.id,...(nextStatus==='paid'?{status:'sold',soldAt:now}:{})});
      }
      tx.create(eRef,{eventType:event.type,sessionId:session.id,outcome:nextStatus,processedAt:now});
      return {status:nextStatus};
    });
  }

  async function getAvailability() {
    const entries=await Promise.all([...STORES].map(async sku=>{
      const hold=await read(holdRef(sku));
      return [sku,hold ? (hold.status === 'sold' ? 'sold' : 'held') : 'available'];
    }));
    return Object.fromEntries(entries);
  }
  return {acceptsNewCheckout,createAttempt,reserveStore,bindSession,releaseStore,applyStripeEvent,getAvailability,
    loadAttempt(attemptId){validateAttemptId(attemptId);return read(attemptRef(attemptId));},
    loadOrder(sessionId){validateSessionId(sessionId);return read(orderRef(sessionId));}};
}

function readDevCredential(env) {
  requireThat(env.MARKETPLACE_FIREBASE_PROJECT_ID === DEV_PROJECT && !env.FIRESTORE_EMULATOR_HOST && !env.MARKETPLACE_LOCAL_EMULATOR,
    'STORE_UNAVAILABLE', 'Isolated sandbox datastore is unavailable');
  let serviceAccount;
  try { serviceAccount=JSON.parse(env.MARKETPLACE_FIREBASE_SERVICE_ACCOUNT_JSON); } catch { throw new MarketplaceStateError('STORE_UNAVAILABLE','Isolated sandbox datastore is unavailable'); }
  requireThat(serviceAccount && serviceAccount.type === 'service_account' && serviceAccount.project_id === DEV_PROJECT &&
    typeof serviceAccount.client_email === 'string' && serviceAccount.client_email.endsWith(`@${DEV_PROJECT}.iam.gserviceaccount.com`) &&
    typeof serviceAccount.private_key === 'string' && /^-----BEGIN PRIVATE KEY-----/.test(serviceAccount.private_key),
    'STORE_UNAVAILABLE', 'Isolated sandbox datastore is unavailable');
  return serviceAccount;
}
function readEmulatorProject(env) {
  if (env.MARKETPLACE_LOCAL_EMULATOR !== '1') return null;
  const match=/^127\.0\.0\.1:([1-9][0-9]{0,4})$/.exec(env.FIRESTORE_EMULATOR_HOST ?? '');
  requireThat(!env.VERCEL && env.VERCEL_ENV === 'preview' && env.MARKETPLACE_SANDBOX_CHECKOUT === '1' &&
    env.MARKETPLACE_FIREBASE_PROJECT_ID === EMULATOR_PROJECT && !env.MARKETPLACE_FIREBASE_SERVICE_ACCOUNT_JSON &&
    match && Number(match[1]) <= 65535, 'STORE_UNAVAILABLE', 'Invalid local emulator configuration');
  return EMULATOR_PROJECT;
}
let store;
function getMarketplaceStore() {
  require('./marketplace-stripe.cjs').assertPreviewEnabled();
  if (!store) {
    const emulatorProject=readEmulatorProject(process.env);
    const projectId=emulatorProject ?? DEV_PROJECT;
    const credential=emulatorProject ? null : readDevCredential(process.env);
    const {cert,getApps,initializeApp}=require('firebase-admin/app');
    const {FieldValue,getFirestore}=require('firebase-admin/firestore');
    const appName=emulatorProject ? `${APP_NAME}-emulator` : APP_NAME;
    const existing=getApps().find(a=>a.name===appName);
    const app=existing ?? initializeApp({projectId,...(credential ? {credential:cert(credential)} : {})},appName);
    requireThat(app.options.projectId === projectId, 'STORE_UNAVAILABLE', 'Isolated sandbox datastore is unavailable');
    store=createMarketplaceStore({db:getFirestore(app),requireCheckoutControl:!emulatorProject,timestamp:()=>FieldValue.serverTimestamp()});
  }
  return store;
}
module.exports={
  createMarketplaceStore,getMarketplaceStore,verifySessionAgainstAttempt,readDevCredential,readEmulatorProject,classifyEvent,EVENT_TYPES,MarketplaceStateError,
  ...Object.fromEntries(['createAttempt','reserveStore','bindSession','releaseStore','applyStripeEvent','loadAttempt','loadOrder','getAvailability']
    .map(name=>[name,(...args)=>getMarketplaceStore()[name](...args)]))
};
