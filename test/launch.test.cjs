'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const Stripe=require('stripe');
const {handle}=require('../lib/commerce-webhook.cjs');
const {records}=require('../lib/commerce-store.cjs');
const checkout=require('../api/commerce-launch.js');
const {canSell,configuration,parseCart,verifyPrice,hostedUrl,MARKER}=require('../lib/commerce-live.cjs');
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
const fake=()=>randomBytes(16).toString('hex');
const env={VERCEL_PROJECT_ID:'prj_LMd1SC9jgEVKxVd4vUqAsL4ZAcuD',VERCEL_ENV:'production',
  SCS_LIVE_PRICE_ID:'price_'+fake(),SCS_LIVE_PRODUCT_ID:'prod_'+fake(),SCS_LIVE_ACCOUNT_ID:'acct_'+fake(),
  SCS_LIVE_STRIPE_KEY:'rk_live_'+fake(),SCS_LIVE_WEBHOOK_SECRET:'whsec_'+fake(),SCS_LIVE_CHECKOUT:'1',
  SCS_LIVE_PROJECT_NUMBER:'123456789012',SCS_LIVE_FIREBASE_PROJECT:'scs-checkout-live'};
const c=configuration(env), id=randomUUID(), sid='cs_live_'+fake();
const price={id:c.price,livemode:true,active:true,currency:'usd',type:'one_time',billing_scheme:'per_unit',
  unit_amount:299500,product:{id:c.product,livemode:true,active:true,name:'Commerce Launch'}};
const session={id:sid,object:'checkout.session',livemode:true,mode:'payment',currency:'usd',
  amount_total:299500,amount_subtotal:299500,client_reference_id:id,metadata:{scs_marketplace:MARKER,attempt_id:id},
  payment_status:'paid',status:'complete',payment_intent:{id:'pi_'+fake(),livemode:true,status:'succeeded',currency:'usd',amount_received:299500},
  line_items:{has_more:false,data:[{quantity:1,amount_total:299500,amount_subtotal:299500,currency:'usd',price:{...price,product:c.product}}]}};
const event={id:'evt_'+fake(),type:'checkout.session.completed',livemode:true,data:{object:session}};
const sdk=new Stripe('sk_test_'+fake()); // offline signature codec only
function request(e=event,alter=false){
 const payload=JSON.stringify(e);
 const signature=sdk.webhooks.generateTestHeaderString({payload,secret:c.secret});
 return new Request('https://example.invalid/api/commerce-webhook',{method:'POST',headers:{'stripe-signature':signature},body:payload+(alter?' ':'')});
}
const gate='scs_commerce_launch/live_v1/operator/checkout';
async function fixture(){
 const db=memory(),store=records(db);db.values.set(gate,{acceptNewCheckout:true});
 await store.reserve(id,c);
 const stripe={webhooks:sdk.webhooks,checkout:{sessions:{retrieve:async()=>session}}};
 const deps=()=>({stripe,store,c});
 const count=kind=>[...db.values.keys()].filter(k=>k.includes('/'+kind+'/')).length;
 return {deps,db,store,count};
}
test('code lock overrides valid live settings and both activation flags',async()=>{
 assert.equal(canSell(env),false);
 const old=process.env;process.env={...env};
 try{
 for(const method of ['GET','POST']){
 const res={setHeader(){},status(n){this.code=n;return this;},json(data){return data;}};
 assert.deepEqual(await checkout({method,headers:{host:'sterlingcommercesolutions.com'}},res),{enabled:false});
 assert.equal(res.code,method==='GET'?200:503);
 }
 }finally{process.env=old;}
});
test('configuration refuses sandbox inputs, wrong project, emulator and missing fields',()=>{
 for(const k of Object.keys(env).filter(k=>k!=='SCS_LIVE_CHECKOUT'))assert.throws(()=>configuration({...env,[k]:''}));
 for(const patch of [{VERCEL_ENV:'preview'},{SCS_LIVE_PROJECT_NUMBER:'306674134291'},{SCS_LIVE_STRIPE_KEY:'sk_test_'+fake()},{SCS_LIVE_FIREBASE_PROJECT:'scs-checkout-qa'},{FIRESTORE_EMULATOR_HOST:'localhost'}])
   assert.throws(()=>configuration({...env,...patch}));
});
test('only Commerce Launch quantity one, no client prices, extras, plans or mixed carts',()=>{
 const cart={attemptId:id,items:['tier1']};assert.equal(parseCart(cart),id);
 for(const items of [[],['tier0'],['plan0'],['tier1','tier1'],['tier1','addon_logo'],['tier1','plan0']])assert.equal(parseCart({...cart,items}),null);
 assert.equal(parseCart({...cart,amount:1}),null);
});
test('check actual connected account, enabled payouts and exact live product and price',async()=>{
 const check=(p={},a={})=>verifyPrice({accounts:{retrieve:async()=>({id:c.account,payouts_enabled:true,charges_enabled:true,...a})},prices:{retrieve:async()=>({...price,...p})}},c);
 await check();
 for(const p of [{unit_amount:2995},{active:false},{livemode:false},{currency:'cad'},{type:'recurring'},{product:{...price.product,name:'Another offer'}},{transform_quantity:{}}])await assert.rejects(check(p));
 for(const a of [{id:'acct_other'},{payouts_enabled:false},{charges_enabled:false}])await assert.rejects(check({},a));
});
test('only the matching open Stripe session can receive the redirect',()=>{
 const s={...session,status:'open',payment_status:'unpaid',url:'https://checkout.stripe.com/c/pay/'+sid};
 assert.equal(hostedUrl(s,id),s.url);
 for(const v of [{url:'https://example.invalid/c/pay/'+sid},{livemode:false},{amount_total:1},{status:'expired'}])assert.throws(()=>hostedUrl({...s,...v},id));
});
test('operator pause covers retries and new requests but allows existing signed payments',async()=>{
 const {store,db,deps}=await fixture();db.values.set(gate,{acceptNewCheckout:false});
 await assert.rejects(store.reserve(id,c));await assert.rejects(store.reserve(randomUUID(),c));
 assert.equal((await handle(request(),deps)).status,200);assert.equal(await store.paid(sid),true);
});
test('raw Stripe signatures reject altered bytes and sandbox events',async()=>{
 const {deps,count}=await fixture();
 for(const req of [request(event,true),request({...event,livemode:false}),request({...event,account:'acct_other'}),new Request('https://example.invalid',{method:'POST'})])assert.equal((await handle(req,deps)).status,400);
 assert.equal(count('orders'),0);
});
for(const bind of [true,false])test('one paid order and one task after concurrent signed retries, pre-bound='+bind,async()=>{
 const {deps,store,count}=await fixture();if(bind)await store.bind(id,sid);
 const results=await Promise.all([event,event,{...event,id:'evt_'+fake()}].map(e=>handle(request(e),deps).then(r=>r.json())));
 assert.deepEqual(results.map(r=>r.status).sort(),['duplicate','duplicate','paid']);
 if(!bind)await store.bind(id,sid);
 for(const kind of ['orders','onboarding','events'])assert.equal(count(kind),1);
});
test('incomplete, incorrect or unpaid transactions never trigger onboarding',async()=>{
 const {store,count}=await fixture();
 for(const p of [{amount_total:10},{currency:'cad'},{status:'open'},{payment_status:'unpaid'},{payment_intent:{...session.payment_intent,amount_received:90}},{line_items:{has_more:true,data:[]}}])await assert.rejects(store.settle(event,{...session,...p}));
 assert.equal(count('onboarding'),0);assert.equal(count('orders'),0);
});
test('a pre-existing orphan task prevents partial writes',async()=>{
 const {db,count,deps}=await fixture();db.values.set('scs_commerce_launch/live_v1/onboarding/'+sid,{});
 assert.equal((await handle(request(),deps)).status,503);assert.equal(count('orders'),0);assert.equal(count('events'),0);
});

test('read-only check rejects sandbox, unexpected destinations and extra events',()=>{
  const {validEndpoint}=require('../scripts/verify-live.cjs');
  const id='we_123456789', endpoint={id,livemode:true,status:'enabled',
    url:'https://sterlingcommercesolutions.com/api/commerce-webhook',
    enabled_events:['checkout.session.completed','checkout.session.async_payment_succeeded','invoice.payment_succeeded']};
  for(const patch of [{status:'disabled'},{livemode:false},{url:endpoint.url+'/'},{enabled_events:['*']},{id:'we_other'}])
    assert.equal(validEndpoint({...endpoint,...patch},id),false);
  assert.equal(validEndpoint(endpoint,id),true);
});
test('manual invoices verify the paid record and create one task across signed retries',async()=>{
 const {deps,count}=await fixture(),d=deps();
 const invoice={id:'in_'+fake(),object:'invoice',livemode:true,status:'paid',billing_reason:'manual',
 collection_method:'send_invoice',customer:'cus_'+fake(),amount_remaining:0,amount_paid:338600,
 total:338600,subtotal:338600,currency:'usd',lines:{has_more:false,data:[
 ['prod_VrQCsHaKoJCQfO',99500],['prod_VrQCt8A24JZRqX',39900],['prod_VrQCsSEEWa62Oq',99500],
 ['prod_VrQCZgGPUMcZwk',49900],['prod_VrQBOeTypPOehS',19900],['prod_VrQBA1DNk12VaL',29900]
 ].map(([product,amount])=>({pricing:{price_details:{product}},amount,currency:'usd',quantity:1}))}};
 const e={...event,type:'invoice.payment_succeeded',data:{object:invoice}};
 for(const patch of [{status:'open'},{amount_paid:0},{currency:'cad'},{livemode:false},{lines:{has_more:false,data:[{}]}}]){
  d.stripe.invoices={retrieve:async()=>({...invoice,...patch})};
  assert.equal((await handle(request(e),deps)).status,503);
 }
 assert.equal(count('orders'),0);
 d.stripe.invoices={retrieve:async()=>invoice};
 const results=await Promise.all([e,e,{...e,id:'evt_'+fake()}].map(x=>handle(request(x),deps).then(r=>r.json())));
 assert.deepEqual(results.map(x=>x.status).sort(),['duplicate','duplicate','paid']);
 assert.equal(count('orders'),1);assert.equal(count('onboarding'),1);
});
const sf=require('../lib/storefront.cjs');
for(const items of [['site'],['site','transfer']])test('Storefront replay '+items.join('+'),async()=>{
 const db=memory(),store=records(db);db.values.set(gate,{acceptNewCheckout:true});
 const offer=sf.offer(items),p=sf.params(items,id,'https://example.invalid');
 assert.equal(offer.amount,items.length===1?49900:54800);
 await store.reserve(id,{offer});
 await assert.rejects(store.reserve(id,{offer:sf.offer(items.length===1?['site','transfer']:['site'])}));
 const s={...session,customer:'cus_'+fake(),metadata:p.metadata,amount_total:offer.amount,amount_subtotal:offer.amount,payment_intent:{...session.payment_intent,amount_received:offer.amount},line_items:{has_more:false,data:p.line_items.map(({price_data:d})=>({quantity:1,amount_total:d.unit_amount,amount_subtotal:d.unit_amount,description:d.product_data.name,currency:'usd',price:{...price,unit_amount:d.unit_amount}}))}};
 const deps=()=>({c,store,stripe:{webhooks:sdk.webhooks,checkout:{sessions:{retrieve:async()=>s}}}});
 const e={...event,data:{object:s}};
 assert.throws(()=>sf.verify({...s,amount_total:299500},{...offer,id},true));
 const results=await Promise.all([e,e,{...e,id:'evt_'+fake()}].map(x=>handle(request(x),deps).then(r=>r.json())));
 assert.deepEqual(results.map(r=>r.status).sort(),['duplicate','duplicate','paid']);
 for(const kind of ['orders','onboarding'])assert.equal([...db.values.keys()].filter(k=>k.includes('/'+kind+'/')).length,1);
});
test('reject other carts',()=>{for(const items of [['transfer'],['tier1'],['site','site'],['full'],[]])assert.throws(()=>sf.offer(items))});

const launchFixtures={
"Shopify setup":[["prod_VrgUhotDdy0nTe", 14900]],
"Logo and branding":[["prod_VrgU0tQNICYFf9", 9900]],
"Five product listings":[["prod_VrgUy7dRZjJ86C", 4900]],
"Fulfillment provider integration":[["prod_VrgULr5c4qW99F", 9900]],
"Ten product listings":[["prod_VrgVzMfqYBxWOw", 8900]],
"25 product listings":[["prod_VrgV8HGnOlOcuZ", 19900]],
"Supplier research and integration":[["prod_VrgVweA93gF59B", 14900]],
"Product profitability review":[["prod_VrgVvXUSrQqEUE", 9900]],
"Connect my existing domain":[["prod_VrgWjZi7vDRDhW", 2900]],
"Help me find and connect a domain":[["prod_VrgWOv03JNx9xU", 4900]],
"Business email setup":[["prod_VrgW6yxQDWrL8X", 4900]],
"Google Search campaign setup":[["prod_VrgWRxecGzq2E5", 19900]],
"Google Analytics 4":[["prod_VrgWWrnWLGcAim", 7900]],
"Google Tag Manager":[["prod_VrgXUOtgDRwCDi", 7900]],
"Conversion tracking":[["prod_VrgXc3ziKAjK7Y", 14900]],
"Microsoft Clarity setup":[["prod_VrgXFB3HeBKgc2", 4900]],
"Conversion rate analysis":[["prod_VrgXFa4ISFbfNU", 19900]],
"AfterSell integration":[["prod_VrgXZ0q5Mu6GeM", 9900]],
"Email marketing integration":[["prod_VrgY6xReXpnTMh", 9900]],
"Abandoned checkout automation":[["prod_VrgYlwk42i2Rap", 7900]],
"AI shopping assistant setup":[["prod_VrgYofOo43BTEP", 29900]],
"Eloveya \u2014 business acquisition":[["prod_VrgZEHuMyaY23A", 199500]],
"Crown Paw & Feather \u2014 business acquisition":[["prod_VrgZGJqe8FLDFP", 199500]],
"Sterling Hat Co. \u2014 business acquisition":[["prod_Vrga0q13WYhX8M", 2490000]],

  "One standard Shopify change": [
    [
      "prod_Vrg7ekKpXHc0Bg",
      7500
    ]
  ],
  "Full launch 4 of 4 — Tracking and launch": [
    [
      "prod_Vrg7I37UhdN0B1",
      150000
    ]
  ],
  "Full launch 3 of 4 — Products and fulfillment": [
    [
      "prod_Vrg76wtLdPNsIW",
      150000
    ]
  ],
  "Full launch 2 of 4 — Storefront and branding": [
    [
      "prod_Vrg7yCiN4HXJrI",
      150000
    ]
  ],
  "Full launch 1 of 4 — Business planning": [
    [
      "prod_Vrg7vh6CtaYxMY",
      49500
    ]
  ],
  "New Shopify store creation and ownership transfer": [
    [
      "prod_Vrg7SwZLWfHuDi",
      4900
    ]
  ],
  "Shopify storefront design": [
    [
      "prod_Vrg6GBJvf9qgNW",
      49900
    ]
  ],
  "storefront and transfer": [
    [
      "prod_Vrg7SwZLWfHuDi",
      4900
    ],
    [
      "prod_Vrg6GBJvf9qgNW",
      49900
    ]
  ]
};

for(const [label,parts] of Object.entries(launchFixtures))test('validated invoice replay — '+label,async()=>{
 const {deps,count}=await fixture(),d=deps();
 const total=parts.reduce((n,item)=>n+item[1],0);
 const invoice={id:'in_'+fake(),object:'invoice',livemode:true,status:'paid',billing_reason:'manual',
 collection_method:'send_invoice',customer:'cus_'+fake(),amount_remaining:0,amount_paid:total,
 total,subtotal:total,currency:'usd',lines:{has_more:false,data:parts.map(([product,amount])=>({pricing:{price_details:{product}},amount,currency:'usd',quantity:1}))}};
 const e={...event,type:'invoice.payment_succeeded',data:{object:invoice}};
 d.stripe.invoices={retrieve:async()=>invoice};
 invoice.lines.data[0].amount++;
 assert.equal((await handle(request(e),deps)).status,503);
 assert.equal(count('orders'),0);
 invoice.lines.data[0].amount--;
 const results=await Promise.all([e,e,{...e,id:'evt_'+fake()}].map(x=>handle(request(x),deps).then(r=>r.json())));
 assert.deepEqual(results.map(x=>x.status).sort(),['duplicate','duplicate','paid']);
 assert.equal(count('orders'),1);assert.equal(count('onboarding'),1);
});

test('A multi-service paid invoice requires the complete item list and only settles once',async()=>{
 const {deps,count}=await fixture(),d=deps();
 const items=[["prod_VrgUhotDdy0nTe", 14900], ["prod_VrgU0tQNICYFf9", 9900], ["prod_VrgUy7dRZjJ86C", 4900], ["prod_VrgULr5c4qW99F", 9900], ["prod_VrgVzMfqYBxWOw", 8900], ["prod_VrgV8HGnOlOcuZ", 19900], ["prod_VrgVweA93gF59B", 14900], ["prod_VrgVvXUSrQqEUE", 9900], ["prod_VrgWjZi7vDRDhW", 2900], ["prod_VrgWOv03JNx9xU", 4900], ["prod_VrgW6yxQDWrL8X", 4900], ["prod_VrgWRxecGzq2E5", 19900]];
 const total=items.reduce((a,[key,n])=>a+n,0);
 const lines=items.map(([product,amount])=>({pricing:{price_details:{product}},amount,currency:'usd',quantity:1}));
 const invoice={id:'in_'+fake(),object:'invoice',livemode:true,status:'paid',billing_reason:'manual',
 collection_method:'send_invoice',customer:'cus_'+fake(),amount_remaining:0,amount_paid:total,
 total,subtotal:total,currency:'usd',lines:{has_more:true,data:lines.slice(0,10)}};
 const e={...event,type:'invoice.payment_succeeded',data:{object:invoice}};
 d.stripe.invoices={retrieve:async()=>invoice,listLineItems:async()=>({has_more:true,data:lines.slice(0,10)})};
 assert.equal((await handle(request(e),deps)).status,503);
 assert.equal(count('orders'),0);
 d.stripe.invoices.listLineItems=async id=>{assert.equal(id,invoice.id);return {has_more:false,data:lines}};
 const results=await Promise.all([e,e,{...e,id:'evt_'+fake()}].map(x=>handle(request(x),deps).then(r=>r.json())));
 assert.deepEqual(results.map(x=>x.status).sort(),['duplicate','duplicate','paid']);
 assert.equal(count('orders'),1);assert.equal(count('onboarding'),1);
});
