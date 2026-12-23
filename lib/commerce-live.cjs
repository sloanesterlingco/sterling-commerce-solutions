'use strict';
const ORIGIN = 'https://sterlingcommercesolutions.com';
const PROJECT = 'prj_LMd1SC9jgEVKxVd4vUqAsL4ZAcuD';
const MARKER = 'scs_commerce_launch_live_v1';
const AMOUNT = 299500;
const SESSION = /^cs_live_[a-zA-Z0-9_]{8,180}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const RELEASE_APPROVED = false; // Requires a separately reviewed release.
function production(e) {
  return e.VERCEL_ENV === 'production' && e.VERCEL_PROJECT_ID === PROJECT;
}
function canSell(e) {
  return RELEASE_APPROVED && production(e) && e.SCS_LIVE_CHECKOUT === '1';
}
function configuration(e) {
  const c = {account:e.SCS_LIVE_ACCOUNT_ID, price:e.SCS_LIVE_PRICE_ID,
    product:e.SCS_LIVE_PRODUCT_ID, key:e.SCS_LIVE_STRIPE_KEY, secret:e.SCS_LIVE_WEBHOOK_SECRET,
    project:e.SCS_LIVE_FIREBASE_PROJECT, number:e.SCS_LIVE_PROJECT_NUMBER};
  if (!production(e) || !/^acct_[A-Za-z0-9]{8,}$/.test(c.account) ||
      !/^price_[A-Za-z0-9]{8,}$/.test(c.price) || !/^prod_[A-Za-z0-9]{8,}$/.test(c.product) ||
      !/^(sk|rk)_live_[A-Za-z0-9]{15,}$/.test(c.key) || !/^whsec_[A-Za-z0-9_-]{16,}$/.test(c.secret) ||
      !/^scs-checkout-live(?:-[a-z0-9]{1,10})?$/.test(c.project) ||
      !/^[1-9][0-9]{5,15}$/.test(c.number) || c.number === '306674134291' || e.FIRESTORE_EMULATOR_HOST)
    throw Error('Live configuration unavailable');
  return c;
}
function parseCart(b) {
  if (!b || typeof b !== 'object' || Object.keys(b).length!==2 || !Array.isArray(b.items) ||
      b.items.length!==1 || b.items[0]!=='tier1' || typeof b.attemptId!=='string' || !UUID.test(b.attemptId)) return null;
  return b.attemptId;
}
async function verifyPrice(stripe,c) {
  const [account,p] = await Promise.all([stripe.accounts.retrieve(),stripe.prices.retrieve(c.price,{expand:['product']})]);
  if(account.id!==c.account || !account.charges_enabled || !account.payouts_enabled ||
     p.id!==c.price || p.active!==true || p.livemode!==true || p.type!=='one_time' || p.recurring ||
     p.billing_scheme!=='per_unit' || p.currency!=='usd' || p.unit_amount!==AMOUNT ||
     p.transform_quantity || p.custom_unit_amount || p.product?.id!==c.product ||
     p.product.active!==true || p.product.livemode!==true || p.product.name!=='Commerce Launch')
    throw Error('Live offer unavailable');
}
function matches(s,attempt) {
  return SESSION.test(s?.id) && s.livemode===true && s.mode==='payment' && s.currency==='usd' &&
    s.amount_subtotal===AMOUNT && s.amount_total===AMOUNT && s.client_reference_id===attempt &&
    s.metadata?.scs_marketplace===MARKER && s.metadata.attempt_id===attempt;
}
function hostedUrl(s,id) {
  if(!matches(s,id) || s.status!=='open' || s.payment_status!=='unpaid')throw Error('Closed');
  const u=new URL(s.url);
  if(u.origin!=='https://checkout.stripe.com'||u.username||u.password||
     !['/c/pay/'+s.id,'/g/pay/'+s.id].includes(u.pathname))throw Error('Invalid redirect');
  return u.href;
}
function verifyPaid(s,id,attempt) {
  const lines=s.line_items, line=lines?.data?.[0], p=line?.price, intent=s.payment_intent;
  if(!matches(s,id) || !UUID.test(id) || attempt?.id!==id || attempt.amount!==AMOUNT ||
     (attempt.session && attempt.session!==s.id) || s.status!=='complete'||s.payment_status!=='paid'||
     s.after_expiration?.recovery?.enabled || lines?.has_more!==false || lines.data?.length!==1 ||
     line.quantity!==1 || line.amount_total!==AMOUNT || line.amount_subtotal!==AMOUNT ||
     line.currency!=='usd'||p?.id!==attempt.price||p.product!==attempt.product||p.livemode!==true||
     p.currency!=='usd'||p.unit_amount!==AMOUNT||p.type!=='one_time'||p.recurring||
     ['amount_tax','amount_discount','amount_shipping'].some(k=>(s.total_details?.[k]??0)!==0)||
     intent?.livemode!==true||intent.status!=='succeeded'||intent.amount_received!==AMOUNT||
     intent.currency!=='usd'||!/^pi_[A-Za-z0-9]+$/.test(intent.id))
    throw Error('Unverified payment');
}
module.exports={ORIGIN,AMOUNT,SESSION,UUID,MARKER,canSell,configuration,parseCart,verifyPrice,hostedUrl,verifyPaid};
