'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {entries,approvedPriceIds}=require('../lib/marketplace-catalog.cjs');
const {assertPreviewEnabled,getSandboxStripe,trustedOrigin}=require('../lib/marketplace-stripe.cjs');
const {createCheckoutHandler}=require('../api/marketplace-checkout');
const {createAvailabilityHandler}=require('../api/marketplace-availability');
const {createStatusHandler}=require('../api/marketplace-status');
const ORIGIN='https://scs-test-fixture.vercel.app', ID='cs_test_examplevalid0000123';
const env={VERCEL_ENV:'preview',MARKETPLACE_SANDBOX_CHECKOUT:'1'};
const priceMap=Object.fromEntries(Object.keys(entries).filter(id=>entries[id].kind!=='consultation').map((id,i)=>[id,'price_abcdefgh'+i]));
function responseStub(){
  return {headers:{},setHeader(k,v){this.headers[k]=v;},status(x){this.code=x;return this;},json(x){this.result=x;return this;}};
}
function fakeDependencies(){
  let stripeCreate,networkFails=false;
  const readPrices=[];
  const attempts=new Map(), reservations=new Map(), calls=[];
  const clock=()=>1780000000000;
  const store={
    loadAttempt:async id=>attempts.get(id)||null,
    createAttempt:async p=>{let prior=attempts.get(p.attemptId);if(!prior){prior={...p,createdAtMs:clock()};attempts.set(p.attemptId,prior);}return prior;},
    reserveStore:async({sku,attemptId})=>{
      if(!sku)return;
      const current=reservations.get(sku); if(current&&current!==attemptId)throw Object.assign(new Error('busy'),{code:'STORE_UNAVAILABLE'});
      reservations.set(sku,attemptId);
    },
    bindSession:async({attemptId,sessionId})=>{attempts.get(attemptId).sessionId=sessionId;}
  };
  function session(data){
    return {id:ID,url:'https://checkout.stripe.com/g/pay/'+ID,livemode:false,status:'open',
      payment_status:'unpaid',client_reference_id:data.client_reference_id,metadata:data.metadata};
  }
  const stripe={
    prices:{retrieve:async id=>{
      readPrices.push(id);
      const offer=Object.keys(priceMap).find(k=>priceMap[k]===id);
      const expected=entries[offer];
      return {id,lookup_key:'scs-marketplace-qa-'+offer,metadata:{marketplace_item:offer},livemode:false,active:true,unit_amount:expected.unitAmount,currency:'usd',billing_scheme:'per_unit',
        type:expected.recurring?'recurring':'one_time',recurring:expected.recurring?{interval:'month',interval_count:1,usage_type:'licensed'}:null};
    }},
    checkout:{sessions:{create:async (p,o)=>{
      stripeCreate=p;calls.push([p,o]);if(networkFails)throw new Error('network fixture');return session(p);
    },retrieve:async()=>session(stripeCreate)}}
  };
  const handler=createCheckoutHandler({gate:()=>assertPreviewEnabled(env),getStripe:()=>stripe,getStore:()=>store,
    origin:()=>ORIGIN,prices:()=>priceMap,clock});
  const run=async(body, origin=ORIGIN)=>{
    const res=responseStub(); await handler({method:'POST',headers:{origin,'content-type':'application/json'},body},res);return res;
  };
  return {run,store,stripe,reservations,attempts,calls,readPrices,fail:()=>{networkFails=true;},recover:()=>{networkFails=false;}};
}
test('production is blocked even with a test key and the flag enabled',()=>{
  assert.throws(()=>assertPreviewEnabled({...env,VERCEL_ENV:'production'}),{code:'preview_disabled'});
  assert.throws(()=>getSandboxStripe({...env,MARKETPLACE_STRIPE_SECRET_KEY:'sk_live_exampleexampleexample'}),/sandbox_key_required/);
  assert.throws(()=>trustedOrigin({...env,VERCEL_URL:'example.com'}),/preview_origin_required/);
});
test('all price IDs must be configured and unique',()=>{
  assert.deepEqual(approvedPriceIds({MARKETPLACE_STRIPE_PRICE_IDS:JSON.stringify(priceMap)}),priceMap);
  assert.throws(()=>approvedPriceIds({MARKETPLACE_STRIPE_PRICE_IDS:JSON.stringify({...priceMap,store1:priceMap.store2})}),/price_configuration/);
});
test('one-time, subscription and mixed Checkout are server-priced',async()=>{
  for(const [items,mode,expected] of [
    [['store1'],'payment',400000],
    [['plan2'],'subscription',12900],
    [['store1','plan0'],'subscription',407900]
  ]){
    const f=fakeDependencies(), attemptId=randomUUID(), result=await f.run({items,attemptId});
    assert.equal(result.code,200);
    const [params,options]=f.calls[0];
    assert.equal(params.mode,mode);assert.deepEqual(params.allowed_payment_method_types,['card']);
    assert.equal(params.line_items.length,items.length);
    assert.equal(params.line_items.reduce((sum,p)=>sum+entries[Object.keys(priceMap).find(k=>priceMap[k]===p.price)].unitAmount,0),expected);
    assert.equal(options.apiVersion,'2026-11-18.endive');
    assert.equal(options.idempotencyKey,'scs-marketplace-sandbox-v1:'+attemptId);
    assert.equal(params.metadata.scs_marketplace,'sandbox_v1');
    assert.equal(params.expires_at,1780003600);
    assert.ok(params.success_url.startsWith(ORIGIN+'/marketplace/checkout-return?session_id='));
    if(items.length===2)assert.equal(entries.plan0.unitAmount,7900);
  }
});
test('rejects an attempted price override, Sterling Hat, double one-time/plan items and cross-origin POST',async()=>{
  const f=fakeDependencies(), id=randomUUID();
  for(const x of [{items:['store1'],attemptId:id,price:1},{items:['Sterling Hat Co.'],attemptId:id},{items:['store1','package0'],attemptId:id},{items:['plan0','plan1'],attemptId:id}]){
    assert.equal((await f.run(x)).code,400);
  }
  assert.equal((await f.run({items:['store1'],attemptId:id},'https://other.invalid')).code,403);
  assert.equal(f.calls.length,0);
});
test('rejects mismatching Stripe Prices before making a reservation',async()=>{
  const f=fakeDependencies(); const old=f.stripe.prices.retrieve; f.stripe.prices.retrieve=async id=>({...await old(id),unit_amount:1});
  assert.equal((await f.run({items:['store1'],attemptId:randomUUID()})).code,503);
  assert.equal(f.reservations.size,0);assert.equal(f.calls.length,0);
});
test('reservation conflict blocks a second buyer before Stripe session creation',async()=>{
  const f=fakeDependencies();const results=await Promise.all([f.run({items:['store1'],attemptId:randomUUID()}),f.run({items:['store1'],attemptId:randomUUID()})]);
  assert.deepEqual(results.map(r=>r.code).sort(),[200,409]);assert.equal(f.calls.length,1);
});
test('ambiguous create failure remains held and retries identical parameters and idempotency key',async()=>{
  const f=fakeDependencies(), id=randomUUID(), data={items:['store1'],attemptId:id};
  f.fail();assert.equal((await f.run(data)).code,503);assert.equal(f.reservations.get('store1'),id);
  f.recover();assert.equal((await f.run(data)).code,200);
  assert.deepEqual(f.calls[0],f.calls[1]);assert.equal((await f.run(data)).code,200);assert.equal(f.calls.length,2);
});
test('terminal expired attempt can be retired explicitly, without making a new session',async()=>{
  const f=fakeDependencies(), id=randomUUID();f.attempts.set(id,{status:'expired'});
  const out=await f.run({items:['store1'],attemptId:id});
  assert.equal(out.code,410);assert.equal(out.result.state,'expired');assert.equal(f.calls.length,0);
});
test('status is webhook-backed only and never returns private Stripe fields',async()=>{
  let record={status:'pending'};
  const h=createStatusHandler({gate:()=>{},getStore:()=>({loadOrder:async()=>record})});
  let res=responseStub();await h({method:'GET',query:{session_id:ID}},res);
  assert.deepEqual(res.result,{state:'awaiting_confirmation'});
  record={status:'paid',itemIds:['store1','plan0'],stripeCustomerId:'cus_private'};
  res=responseStub();await h({method:'GET',query:{session_id:ID}},res);
  assert.deepEqual(res.result,{state:'confirmed',itemNames:['Eloveya','Business Navigator']});
});
test('availability is disabled on production or unavailable storage',async()=>{
  let res=responseStub();await createAvailabilityHandler()({method:'GET'},res);
  assert.deepEqual(res.result,{enabled:false});
  const h=createAvailabilityHandler({gate:()=>{},origin:()=>ORIGIN,getStripe:()=>({}),prices:()=>priceMap,
    getStore:()=>({acceptsNewCheckout:async()=>true,getAvailability:async()=>{throw new Error('offline');}})});
  res=responseStub();await h({method:'GET'},res);assert.deepEqual(res.result,{enabled:false});
});

test('future approved add-ons work independently and alongside packages or monthly plans',()=>{
  const {createCatalog}=require('../lib/marketplace-catalog.cjs');
  // Test-only amounts and IDs, never present in the customer catalog or Stripe.
  const offers=[{id:'addon_fixture_a',name:'Fixture A',kind:'addon',unitAmount:1,serviceKeys:['fixture-a']},
    {id:'addon_fixture_b',name:'Fixture B',kind:'addon',unitAmount:2,serviceKeys:['fixture-b']},
    {id:'addon_fixture_alias',name:'Fixture alias',kind:'addon',unitAmount:1,serviceKeys:['fixture-a']},
    {id:'consult_fixture',name:'Fixture consultation',kind:'consultation'}];
  const c=createCatalog({offers,inclusions:{package0:['fixture-a']}});
  const check=(...items)=>c.parseCart({items,attemptId:randomUUID()});
  assert.equal(check('addon_fixture_a','addon_fixture_b').mode,'payment');
  assert.equal(check('store1','plan0','addon_fixture_a','addon_fixture_b').mode,'subscription');
  assert.equal(check('package0','addon_fixture_a'),null);
  assert.equal(check('addon_fixture_a','addon_fixture_alias'),null);
  assert.equal(check('addon_fixture_a','addon_fixture_a'),null);
  assert.equal(check('consult_fixture'),null);
  assert.equal(check('store1','consult_fixture'),null);
  assert.equal(c.entries.consult_fixture.inquiryPath,'/contact/');
  assert.equal(Object.keys(entries).filter(id=>entries[id].kind!=='consultation').length,24);
});

test('paused remote checkout fails closed at the API and does not call Stripe Checkout',async()=>{
  const f=fakeDependencies(); f.store.createAttempt=async()=>{throw Object.assign(new Error('paused'),{code:'CHECKOUT_PAUSED'});};
  assert.equal((await f.run({items:['plan0'],attemptId:randomUUID()})).code,503);
  assert.equal(f.calls.length,0);
  const h=createAvailabilityHandler({gate:()=>{},origin:()=>ORIGIN,getStripe:()=>({}),prices:()=>priceMap,
    getStore:()=>({acceptsNewCheckout:async()=>false,getAvailability:async()=>assert.fail('paused')})});
  const res=responseStub();await h({method:'GET'},res);
  assert.deepEqual(res.result,{enabled:false});
});

test('real sandbox catalog allows add-on-only, blocks duplicated services and unconfirmed inclusions', async()=>{
  const f=fakeDependencies();
  assert.equal((await f.run({items:['addon_logo','addon_email'],attemptId:randomUUID()})).code,200);
  const [params]=f.calls[0]; assert.equal(params.mode,'payment');
  assert.deepEqual(params.line_items.map(x=>x.price).sort(),[priceMap.addon_logo,priceMap.addon_email].sort());
  for(const ids of [['addon_cro_audit','addon_conversion_audit'],['package1','addon_logo'],['plan0','addon_clarity'],['consult_sterling_hat'],['consult_workflow']]){
    assert.equal((await f.run({items:ids,attemptId:randomUUID()})).code,400);
  }
  assert.equal(f.calls.length,1);
  assert.equal((await f.run({items:['store2','addon_logo'],attemptId:randomUUID()})).code,200);
});

test('same-dollar wrong sandbox SKU never creates a session or inventory hold',async()=>{
  const f=fakeDependencies(); const old=f.stripe.prices.retrieve;
  f.stripe.prices.retrieve=async id=>({...await old(id),lookup_key:'scs-marketplace-qa-store2',metadata:{marketplace_item:'store2'}});
  assert.equal((await f.run({items:['store1'],attemptId:randomUUID()})).code,503);
  assert.equal(f.calls.length,0);
  assert.equal(f.reservations.size,0);
});
