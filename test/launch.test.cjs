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


const offer={id:'tier1',priceId:'price_test_launch',unitAmount:299500,recurring:false};
async function setup(bind=true){
  const {r,db}=store(), items=[offer],session=checkout({items});
  await r.createAttempt(config(a1,items));
  if(bind)await r.bindSession({sku:null,attemptId:a1,sessionId:s1});
  return {r,db,session};
}
const rows=(db,path)=>[...db.values].filter(([key])=>key.includes('/'+path+'/'));
for(const bind of [true,false])test('Commerce Launch: concurrent duplicate events and late expiry, bound='+bind,async()=>{
 const {r,db,session}=await setup(bind);
 const pay=(id)=>r.applyStripeEvent({event:evt(session,'checkout.session.completed',id),session});
 await Promise.all([pay(),pay(),pay('evt_other0000000001')]);
 if(!bind) await r.bindSession({sku:null,attemptId:a1,sessionId:s1});
 const expired=checkout({items:[offer],status:'expired',paymentStatus:'unpaid'});
 await r.applyStripeEvent({event:evt(expired,'checkout.session.expired','evt_expire00000001'),session:expired});
 assert.equal(rows(db,'orders').length,1);
 assert.equal(rows(db,'onboarding').length,1);
 assert.equal((await r.loadOrder(s1)).status,'paid');
 assert.equal((await r.loadOrder(s1)).amountTotal,299500);
 assert.deepEqual(rows(db,'onboarding')[0][1],{sessionId:s1,attemptId:a1,offerId:'tier1',status:'awaiting_operator',task:'confirm_service_scope_and_contact_via_stripe',createdAt:rows(db,'orders')[0][1].paidAt});
});
test('no onboarding on unpaid or expired checkout',async()=>{
 const {r,db}=await setup();
 for(const [status,type,id] of [['complete','checkout.session.completed','evt_pending000001'],['expired','checkout.session.expired','evt_expire000002']]){
 const session=checkout({items:[offer],status,paymentStatus:'unpaid',intentStatus:'requires_payment_method'});
 await r.applyStripeEvent({event:evt(session,type,id),session});
 assert.equal(rows(db,'onboarding').length,0);
 }
});
test('preexisting task rolls payment back atomically',async()=>{
 const {r,db,session}=await setup();
 const key=rows(db,'orders')[0][0].replace('/orders/','/onboarding/');
 db.values.set(key,{existing:true});
 await assert.rejects(r.applyStripeEvent({event:evt(session),session}));
 assert.equal((await r.loadOrder(s1)).status,'pending');
 assert.equal(rows(db,'events').length,0);
});

test('disabled checkout refuses new attempts while allowing a paid event to settle',async()=>{
 const db=memory(),r=createMarketplaceStore({db,requireCheckoutControl:true}),items=[offer];
 const control='scs_marketplace_checkout_sandbox_v1/sandbox/operator/checkout';
 await assert.rejects(r.createAttempt(config(a1,items)),{code:'CHECKOUT_PAUSED'});
 db.values.set(control,{acceptNewCheckout:true});
 await r.createAttempt(config(a1,items));
 db.values.set(control,{acceptNewCheckout:false});
 const session=checkout({items});
 await r.applyStripeEvent({event:evt(session),session});
 assert.equal(rows(db,'onboarding').length,1);
 await assert.rejects(r.createAttempt(config(a2,items)),{code:'CHECKOUT_PAUSED'});
});
test('a payment for a different offer cannot produce a Commerce Launch task',async()=>{
 const {r,db}=store();await r.createAttempt(config(a1,[service]));
 const session=checkout({items:[service]});
 await r.applyStripeEvent({event:evt(session),session});
 assert.equal(rows(db,'onboarding').length,0);
});

test('one hosted attempt automatically closes the test window, allowing only a same-ID retry',async()=>{
 const db=memory(),r=createMarketplaceStore({db,requireCheckoutControl:true}),items=[offer];
 db.values.set('scs_marketplace_checkout_sandbox_v1/sandbox/operator/checkout',{acceptNewCheckout:true});
 await r.createAttempt(config(a1,items));
 assert.equal(await r.acceptsNewCheckout(),false);
 await r.createAttempt(config(a1,items));
 await assert.rejects(r.createAttempt(config(a2,items)),{code:'CHECKOUT_PAUSED'});
});
