'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createMarketplaceStore,readDevCredential,readEmulatorProject} = require('../lib/marketplace-store.cjs');

// A serialized transactional test double (with rollback and read-before-write
// assertions). This models state transitions; not a Firestore emulator run.
function memory() {
  const values = new Map();
  const snapshot=(path,map)=>({exists:map.has(path), data:()=>structuredClone(map.get(path))});
  let queue=Promise.resolve();
  const col = prefix => ({doc:id=>{
    const path=`${prefix}/${id}`;
    return {path,collection:name=>col(`${path}/${name}`),get:()=>Promise.resolve(snapshot(path,values))};
  }});
  return {values, collection:col, runTransaction(fn){
    const run=queue.then(async()=>{
      let writing=false;
      const work=new Map(values);
      const tx={
        get(ref){assert.equal(writing,false,'all transactional reads precede writes');return Promise.resolve(snapshot(ref.path,work));},
        create(ref,data){writing=true;assert(!work.has(ref.path));work.set(ref.path,structuredClone(data));},
        set(ref,data){writing=true;work.set(ref.path,structuredClone(data));},
        update(ref,data){writing=true;assert(work.has(ref.path));work.set(ref.path,{...work.get(ref.path),...structuredClone(data)});},
        delete(ref){writing=true;work.delete(ref.path);}
      };
      const result=await fn(tx);values.clear();for(const [k,v] of work) values.set(k,v);return result;
    });
    queue=run.catch(()=>{});
    return run;
  }};
}
const a1='fixture_attempt_0000000001', a2='fixture_attempt_0000000002';
const s1='cs_test_fixture00000001', s2='cs_test_fixture00000002';
const storefront={id:'store1',priceId:'price_mock_store1',unitAmount:400000,recurring:false};
const service={id:'package0',priceId:'price_mock_package0',unitAmount:300000,recurring:false};
const plan={id:'plan0',priceId:'price_mock_plan0',unitAmount:7900,recurring:true};
const config=(attemptId=a1,items=[storefront])=>({attemptId,sku:items.includes(storefront)?'store1':null,items,
  mode:items.some(i=>i.recurring)?'subscription':'payment',currency:'usd'});
function checkout({attemptId=a1,sessionId=s1,items=[storefront],status='complete',paymentStatus='paid',intentStatus='succeeded'}={}){
  const cfg=config(attemptId,items);
  const total=items.reduce((t,i)=>t+i.unitAmount,0);
  return {
    object:'checkout.session',id:sessionId,livemode:false,status,payment_status:paymentStatus, currency:'usd', mode:cfg.mode,
    client_reference_id:attemptId,metadata:{scs_marketplace:'sandbox_v1',attempt_id:attemptId},
    amount_subtotal:total,amount_total:total,total_details:{amount_discount:0,amount_shipping:0,amount_tax:0},
    customer:'cus_fixtureUnit01',subscription:cfg.mode==='subscription'?'sub_fixtureUnit01':null,
    customer_details:{email:'test-buyer@invalid.example',name:'Private Test Name',address:{line1:'Unstored'}},
    payment_intent:cfg.mode==='payment'?{id:'pi_fixtureUnit01', status:intentStatus, livemode:false, currency:'usd',amount_received:paymentStatus==='paid'?total:0}:null,
    invoice:cfg.mode==='subscription'?{id:'in_fixtureUnit01', status:paymentStatus==='paid'?'paid':'open', livemode:false, currency:'usd',amount_paid:paymentStatus==='paid'?total:0}:null,
    line_items:{has_more:false,data:items.map(i=>({quantity:1,currency:'usd',amount_subtotal:i.unitAmount,amount_total:i.unitAmount,price:{id:i.priceId,unit_amount:i.unitAmount,currency:'usd',type:i.recurring?'recurring':'one_time',recurring:i.recurring?{interval:'month',interval_count:1,usage_type:'licensed'}:null}}))}
  };
}
function evt(session,type='checkout.session.completed',id='evt_fixture00000001'){
  return {livemode:false,id,type,data:{object:{id:session.id,livemode:false,client_reference_id:session.client_reference_id,metadata:session.metadata}}};
}
async function acquire(records, attemptId=a1) {
  await records.createAttempt(config(attemptId));
  await records.reserveStore({sku:'store1',attemptId});
}
function store() {const db=memory();return {r:createMarketplaceStore({db,epoch:()=>1234567890000}),db};}

test('exact sandbox Firebase project and localhost emulator separation',()=>{
  const env={MARKETPLACE_LOCAL_EMULATOR:'1',VERCEL_ENV:'preview',MARKETPLACE_SANDBOX_CHECKOUT:'1',MARKETPLACE_FIREBASE_PROJECT_ID:'demo-scs-checkout',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'};
  assert.equal(readEmulatorProject(env),'demo-scs-checkout');
  for(const h of [{VERCEL:'1'},{VERCEL_ENV:'production'},{MARKETPLACE_FIREBASE_PROJECT_ID:'sterling-financial-vault-dev'},{FIRESTORE_EMULATOR_HOST:'localhost:8080'},{FIRESTORE_EMULATOR_HOST:'127.0.0.1:65536'},{MARKETPLACE_FIREBASE_SERVICE_ACCOUNT_JSON:'fixture'}]){
    assert.throws(()=>readEmulatorProject({...env,...h}),{code:'STORE_UNAVAILABLE'});
  }
  assert.throws(()=>readDevCredential({MARKETPLACE_FIREBASE_PROJECT_ID:'MyHealthVaultAI'}),{code:'STORE_UNAVAILABLE'});
  assert.throws(()=>readDevCredential({MARKETPLACE_FIREBASE_PROJECT_ID:'sterling-financial-vault-dev',MARKETPLACE_FIREBASE_SERVICE_ACCOUNT_JSON:'{'}),{code:'STORE_UNAVAILABLE'});
});

test('immutable checkout amount, SKU and original attempt epoch across retries', async()=>{
  const {r}=store();
  const first=await r.createAttempt(config());
  assert.equal(first.createdAtMs,1234567890000);
  assert.deepEqual(await r.createAttempt(config()),first);
  await assert.rejects(()=>r.createAttempt(config(a1,[{...storefront,unitAmount:1}])),{code:'INVALID_ORDER'});
  await assert.rejects(()=>r.createAttempt({...config(),items:[{...storefront,unitAmount:1}]}),{code:'ATTEMPT_CONFLICT'});
});

test('atomic exclusive claim, idempotent retry and confirmation with an immutable session',async()=>{
  const {r}=store();
  await Promise.all([r.createAttempt(config(a1)),r.createAttempt(config(a2))]);
  const [one,two]=await Promise.allSettled([r.reserveStore({sku:'store1',attemptId:a1}),r.reserveStore({sku:'store1',attemptId:a2})]);
  assert.equal(one.status,'fulfilled');assert.equal(two.reason.code,'STORE_UNAVAILABLE');
  assert.deepEqual(await r.getAvailability(),{store1:'held',store2:'available'});
  assert.equal((await r.reserveStore({sku:'store1',attemptId:a1})).reserved,true);
  await r.bindSession({sku:'store1',attemptId:a1,sessionId:s1});
  await assert.rejects(()=>r.bindSession({sku:'store1',attemptId:a1,sessionId:s2}),{code:'ATTEMPT_CONFLICT'});
  assert.equal((await r.releaseStore({sku:'store1',attemptId:a1,sessionId:s1})).released,false);
  assert.equal((await r.releaseStore({sku:'store1',attemptId:a1})).released,false);
  assert.equal((await r.createAttempt(config(a1))).sessionId,s1);
});

test('verified paid event can arrive before bind and advances once; no PII on records',async()=>{
  const {r,db}=store();
  await acquire(r);
  const session=checkout();const event=evt(session);
  assert.equal((await r.applyStripeEvent({event,session})).status,'paid');
  assert.equal((await r.applyStripeEvent({event,session})).status,'duplicate');
  assert.equal((await r.bindSession({sku:'store1',attemptId:a1,sessionId:s1})).status,'paid');
  assert.equal((await r.getAvailability()).store1,'sold');
  const order=await r.loadOrder(s1);
  assert.equal(order.onboardingStatus,'awaiting_operator');
  assert.equal(order.onboardingTask,'verify_transfer_and_contact_via_stripe');
  assert.equal(order.stripeCustomerId,'cus_fixtureUnit01');
  assert.equal(order.amountTotal,400000);
  assert(!JSON.stringify([...db.values]).includes('test-buyer'));
  assert(!JSON.stringify([...db.values]).includes('Private Test Name'));
  await r.createAttempt(config(a2));
  await assert.rejects(()=>r.reserveStore({sku:'store1',attemptId:a2}),{code:'STORE_UNAVAILABLE'});
  const laterExpired={...session,status:'expired',payment_status:'unpaid'};
  await r.applyStripeEvent({event:evt(laterExpired,'checkout.session.expired','evt_staleexpired00001'),session:laterExpired});
  assert.equal((await r.loadOrder(s1)).status,'paid'); assert.equal((await r.getAvailability()).store1,'sold');
});

test('expired Stripe checkout releases only its own current hold; stale events cannot release a new hold',async()=>{
  const {r}=store();await acquire(r);await r.bindSession({sku:'store1',attemptId:a1,sessionId:s1});
  const session=checkout({status:'expired',paymentStatus:'unpaid',intentStatus:'canceled'});
  assert.equal((await r.applyStripeEvent({event:evt(session,'checkout.session.expired'),session})).status,'expired');
  assert.equal((await r.getAvailability()).store1,'available');
  await acquire(r,a2);await r.bindSession({sku:'store1',attemptId:a2,sessionId:s2});
  await r.applyStripeEvent({event:evt(session,'checkout.session.expired','evt_staleexpired00002'),session});
  assert.equal((await r.getAvailability()).store1,'held'); assert.equal((await r.loadOrder(s2)).status,'pending');
  const paid=checkout();
  await assert.rejects(()=>r.applyStripeEvent({event:evt(paid,'checkout.session.completed','evt_surprisinglate0001'),session:paid}),{code:'ATTEMPT_CONFLICT'});
  assert.equal((await r.getAvailability()).store1,'held');
});

test('pending async or ordinary decline holds inventory; authoritative async failure releases',async()=>{
  const {r}=store();await acquire(r);await r.bindSession({sku:'store1',attemptId:a1,sessionId:s1});
  const processing=checkout({paymentStatus:'unpaid',intentStatus:'processing'});
  assert.equal((await r.applyStripeEvent({event:evt(processing),session:processing})).status,'pending');
  const declined=checkout({status:'open',paymentStatus:'unpaid',intentStatus:'requires_payment_method'});
  await assert.rejects(()=>r.applyStripeEvent({event:evt(declined,'checkout.session.async_payment_failed','evt_notterminal00001'),session:declined}),{code:'STRIPE_STATE_CHANGED'});
  assert.equal((await r.getAvailability()).store1,'held');
  const failed=checkout({paymentStatus:'unpaid',intentStatus:'requires_payment_method'});
  assert.equal((await r.applyStripeEvent({event:evt(failed,'checkout.session.async_payment_failed','evt_terminal00001'),session:failed})).status,'failed');
  assert.equal((await r.getAvailability()).store1,'available');
});

test('definite pre-creation failures may release only their own unbound hold',async()=>{
  const {r}=store();await acquire(r);await r.createAttempt(config(a2));
  assert.equal((await r.releaseStore({sku:'store1',attemptId:a2})).released,false);
  assert.equal((await r.getAvailability()).store1,'held');
  assert.equal((await r.releaseStore({sku:'store1',attemptId:a1})).released,true);
  assert.equal((await r.getAvailability()).store1,'available');
  assert.equal((await r.loadAttempt(a1)).status,'abandoned');
});

test('service, recurring and mixed orders settle the exact first payment without exposing customer PII',async()=>{
  for(const items of [[service],[plan],[service,plan],[storefront,plan]]){
    const {r}=store();const cfg=config(a1,items);
    await r.createAttempt(cfg);await r.reserveStore({sku:cfg.sku,attemptId:a1});
    await r.bindSession({sku:cfg.sku,attemptId:a1,sessionId:s1});
    const session=checkout({items});
    assert.equal((await r.applyStripeEvent({event:evt(session),session})).status,'paid');
    const order=await r.loadOrder(s1);
    assert.equal(order.amountTotal,items.reduce((n,i)=>n+i.unitAmount,0));
    assert.equal(order.amountTotal,items.length===2?items[0].unitAmount+7900:items[0].unitAmount);
    assert.equal(order.onboardingStatus,'awaiting_operator');
  }
});

test('one-time add-ons settle alone or in a mixed cart; duplicate, recurring and noncanonical extras are rejected',async()=>{
  const addon=(id, unitAmount=3100)=>({id:`addon_${id}`,kind:'addon',priceId:`price_mock_addon_${id}`,unitAmount,recurring:false});
  const design=addon('design');
  const training=addon('training',4500);
  const extras=Array.from({length:8},(_,i)=>addon(`extra_${i}`));
  for(const items of [[design,training],[service,plan,design,training],[storefront,plan,...extras]]) {
    const {r}=store();
    const cfg=config(a1,items);
    const attempt=await r.createAttempt(cfg);
    assert.deepEqual(await r.createAttempt(config(a1,[...items].reverse())),attempt);
    assert.equal(attempt.items.filter(i=>i.kind==='addon').length,items.filter(i=>i.kind==='addon').length);
    await r.reserveStore({sku:cfg.sku,attemptId:a1});
    await r.bindSession({sku:cfg.sku,attemptId:a1,sessionId:s1});
    const session=checkout({items});
    // Stripe's output order isn't important. Every price must still occur once.
    session.line_items.data.reverse();
    assert.equal((await r.applyStripeEvent({event:evt(session),session})).status,'paid');
    const order=await r.loadOrder(s1);
    assert.deepEqual(order.itemIds,[...items.map(i=>i.id)].sort((a,b)=>a.localeCompare(b)));
    assert.equal(order.amountTotal,items.reduce((n,i)=>n+i.unitAmount,0));
    assert.deepEqual(await r.getAvailability(),{store1:cfg.sku?'sold':'available',store2:'available'});
  }
  for(const items of [
    [service,plan,...extras,design],
    [...extras,design],
    [service,service,design],
    [storefront,service,design],
    [plan,{...plan,id:'plan1',priceId:'price_other_plan'},design],
    [service,design,design],
    [service,design,{...training,priceId:design.priceId}],
    [service,{...training,recurring:true}],
    [service,{...training,id:'bogus_training'}],
    [service,{...training,kind:'consultation'}],
    [service,{...training,kind:undefined}],
    [{...storefront,kind:'addon'}]
  ]) {
    const {r}=store();
    await assert.rejects(()=>r.createAttempt(config(a1,items)),{code:'INVALID_ORDER'});
  }
  const {r}=store();
  const items=[service,plan,design,training];
  await r.createAttempt(config(a1,items));
  await r.bindSession({sku:null,attemptId:a1,sessionId:s1});
  const session=checkout({items});
  session.line_items.data[3]=structuredClone(session.line_items.data[2]);
  await assert.rejects(()=>r.applyStripeEvent({event:evt(session),session}),{code:'SESSION_MISMATCH'});
  assert.equal((await r.loadOrder(s1)).status,'pending');
});

test('pre-existing marketplace attempts retry against identical kind-normalized items',async()=>{
  const {r,db}=store();
  const cfg=config(a1,[service,plan]);
  const attempt=await r.createAttempt(cfg);
  for(const [path,value] of db.values){
    if(path.endsWith(`/attempts/${a1}`)) db.values.set(path,{...value,items:value.items.map(({kind,...legacy})=>legacy)});
  }
  const currentCfg={...cfg,items:[{...plan,kind:'plan'},{...service,kind:'package'}]};
  const retried=await r.createAttempt(currentCfg);
  assert.equal(retried.createdAtMs,attempt.createdAtMs);
});

test('rejects live events, tampered metadata, price, quantity, taxes, interval and payment mismatch',async()=>{
  for(const [mutate, code] of [
    [s=>{s.livemode=true;},'SESSION_MISMATCH'],
    [s=>{s.currency='eur';},'SESSION_MISMATCH'],
    [s=>{s.metadata.attempt_id=a2;},'INVALID_EVENT'],
    [s=>{s.mode='payment';},'SESSION_MISMATCH'],
    [s=>{s.line_items.data[0].quantity=2;},'SESSION_MISMATCH'],
    [s=>{s.line_items.data[0].price.id='price_substituted';},'SESSION_MISMATCH'],
    [s=>{s.line_items.data[0].price.recurring.interval='year';},'SESSION_MISMATCH'],
    [s=>{s.line_items.has_more=true;},'SESSION_MISMATCH'],
    [s=>{s.total_details.amount_tax=1;},'SESSION_MISMATCH'],
    [s=>{s.invoice.status='open';},'PAYMENT_MISMATCH'],
    [s=>{s.invoice.amount_paid=1;},'PAYMENT_MISMATCH'],
    [s=>{s.invoice.livemode=true;},'PAYMENT_MISMATCH']
  ]){
    const {r}=store();const items=[plan];await r.createAttempt(config(a1,items));
    await r.bindSession({sku:null,attemptId:a1,sessionId:s1});
    const session=checkout({items});mutate(session);
    await assert.rejects(()=>r.applyStripeEvent({event:evt(session),session}),{code});
    assert.equal((await r.loadOrder(s1)).status,'pending');
  }
});

const webhookSecret='whsec_synthetic_unit_test_no_live_endpoint';
async function webhookHarness({gate = ()=>{}, apply = (input)=>({status:input.session.payment_status}), resultSession = checkout()} = {}) {
  const {createWebhookHandler}=await import('../api/marketplace-webhook.js');
  const Stripe=require('stripe');
  const realSdk=new Stripe('sk_test_SYNTHETIC_NOT_A_REAL_KEY'); // only its offline signature code is used
  const calls=[];
  const stripe={webhooks:realSdk.webhooks,checkout:{sessions:{retrieve(id,opts){calls.push({id,opts});return Promise.resolve(resultSession);}}}};
  const handler=createWebhookHandler({getStripe:()=>stripe,gate,getSecret:()=>webhookSecret,
    getStore:()=>({applyStripeEvent:apply}),log:()=>{}});
  function request(data, {alter = false, noSignature = false, method = 'POST', declaredLength} = {}) {
    const payload=' '+JSON.stringify(data,null,2)+'\n';
    const headers={'Content-Type':'application/json'};
    if (!noSignature) headers['Stripe-Signature']=realSdk.webhooks.generateTestHeaderString({payload,secret:webhookSecret});
    if (declaredLength != null) headers['Content-Length']=String(declaredLength);
    return new Request('http://localhost/api/marketplace-webhook',{method,headers,...(method==='POST'?{body:alter?`${payload}\n`:payload}:{})});
  }
  return {handler,request,calls};
}

test('real Stripe SDK raw-body signature verification rejects altered body and verifies authorized exact bytes',async()=>{
  const session=checkout(); const {r}=store();await acquire(r);
  const {handler,request,calls}=await webhookHarness({apply:r.applyStripeEvent,resultSession:session});
  const event=evt(session);event.data.object.object='checkout.session';
  assert.equal((await handler(request(event,{alter:true}))).status,400);
  assert.equal((await handler(request(event,{noSignature:true}))).status,400);
  assert.equal(calls.length,0);
  const accepted=await handler(request(event));assert.equal(accepted.status,200);
  assert.deepEqual(await accepted.json(),{received:true,status:'paid'});
  assert.deepEqual(calls,[{id:s1,opts:{expand:['line_items','payment_intent','invoice']}}]);
  const replay=await handler(request(event));assert.deepEqual(await replay.json(),{received:true,status:'duplicate'});
});

test('webhook rejects oversize, unsupported methods and live events; ignores unrelated sandbox sessions',async()=>{
  const {handler,request,calls}=await webhookHarness();
  const event=evt(checkout());event.data.object.object='checkout.session';
  assert.equal((await handler(request(event,{method:'GET'}))).status,405);
  assert.equal((await handler(request(event,{declaredLength:300000}))).status,413);
  assert.equal((await handler(request({...event,bloat:'z'.repeat(300000)}))).status,413);
  assert.equal((await handler(request({...event,livemode:true}))).status,400);
  const unrelated=structuredClone(event);unrelated.data.object.metadata={};
  assert.deepEqual(await (await handler(request(unrelated))).json(),{ignored:true});
  assert.equal(calls.length,0);
  const off=await webhookHarness({gate:()=>{throw new Error('not a preview');}});
  assert.equal((await off.handler(off.request(event))).status,503);
  assert.equal(off.calls.length,0);
});

test('shared sandbox pause blocks new attempts while signed payments and expirations still settle',async()=>{
  const control='scs_marketplace_checkout_sandbox_v1/sandbox/operator/checkout';
  for (const expired of [false,true]){
    const db=memory(), r=createMarketplaceStore({db,requireCheckoutControl:true});
    assert.equal(await r.acceptsNewCheckout(),false);
    await assert.rejects(()=>r.createAttempt(config()),{code:'CHECKOUT_PAUSED'});
    db.values.set(control,{acceptNewCheckout:true});
    await acquire(r);await r.bindSession({sku:'store1',attemptId:a1,sessionId:s1});
    db.values.set(control,{acceptNewCheckout:false});
    assert.equal(await r.acceptsNewCheckout(),false);
    await assert.rejects(()=>r.createAttempt(config(a2,[plan])),{code:'CHECKOUT_PAUSED'});
    const session=expired?checkout({status:'expired',paymentStatus:'unpaid',intentStatus:'canceled'}):checkout();
    const {handler,request}=await webhookHarness({apply:r.applyStripeEvent,resultSession:session});
    const event=evt(session,expired?'checkout.session.expired':'checkout.session.completed');
    event.data.object.object='checkout.session';
    const res=await handler(request(event));assert.equal(res.status,200);
    assert.equal((await res.json()).status,expired?'expired':'paid');
    assert.equal((await r.getAvailability()).store1,expired?'available':'sold');
  }
});
