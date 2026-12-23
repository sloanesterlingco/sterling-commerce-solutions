const {getMarketplaceStore}=require('../lib/commerce-qa-store.cjs');
const {trustedOrigin}=require('../lib/marketplace-stripe.cjs');
const sf=require('../lib/storefront.cjs');
const {records}=require('../lib/test-records.cjs');
const assert=require('node:assert/strict');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private,no-store');
 let stage='scope';
 try{
  const e=process.env,base=trustedOrigin();
  assert(e.VERCEL_GIT_COMMIT_REF==='qa/scs-launch-isolated-1222'&&req.headers.origin===base&&req.method==='POST'&&req.headers['content-type']==='application/json');
  assert(/^sk_test_/.test(e.SCS_COMMERCE_QA_KEY));
  const db=getMarketplaceStore().qaDB,root=db.collection('scs_commerce_sandbox').doc('storefront499_v1');
  const id='9d765d45-988e-4ebc-84a2-e55e983414a8',items=['site','transfer'],cart=sf.offer(items);
  const stripe=require('stripe')(e.SCS_COMMERCE_QA_KEY,{timeout:9000,maxNetworkRetries:1});
  stage='merchant';
  assert.equal((await stripe.accounts.retrieve()).id,'acct_1UpasfB60SPKoK0e');
  stage='sandbox database';
  const attempt=root.collection('attempts').doc(id),gate=root.collection('operator').doc('checkout');
  const store=records(db),existing=(await attempt.get()).data();
  if(req.body.action==='checkout'&&!existing?.session){
   await gate.set({acceptNewCheckout:true});
   try{
    const saved=await store.reserve(id,{offer:cart});
    stage='prepare test checkout';
    const s=await stripe.checkout.sessions.create({...sf.params(items,id,base),success_url:base+'/store-check',cancel_url:base+'/store-check',customer_email:'scs-qa@example.com'},{idempotencyKey:'test-'+id});
    sf.validate(s,saved,false);
    await store.bind(id,s.id);
   }finally{await gate.set({acceptNewCheckout:false})}
  }
  const a=(await attempt.get()).data();
  if(!a?.session)return res.json({status:'not started'});
  stage='read session';
  const s=await stripe.checkout.sessions.retrieve(a.session,{expand:['line_items','payment_intent']});
  sf.validate(s,a,false);
  if(s.status==='open'&&req.body.action==='checkout'&&new URL(s.url).origin==='https://checkout.stripe.com')return res.json({url:s.url});
  if(s.payment_status!=='paid')return res.json({status:s.status});
  stage='find Stripe sandbox event';
  const event=(await stripe.events.list({type:'checkout.session.completed',limit:25})).data.find(x=>x.data.object.id===s.id&&x.livemode===false);
  if(!event)return res.json({status:'awaiting test event'});
  stage='apply payment and replay';
  const results=await Promise.all([1,2,3].map(()=>store.settle(event,s)));
  stage='count records';
  const counts={};for(const k of ['orders','onboarding','events'])counts[k]=(await root.collection(k).get()).size;
  assert.deepEqual(counts,{orders:1,onboarding:1,events:1});
  assert(await store.explicitlyPaused());
  return res.json({paidUSD:s.amount_total/100,live:s.livemode,results,counts,paused:true});
 }catch(err){return res.status(409).json({stage,code:String(err.code||err.type||'validation').slice(0,40)})}
};
