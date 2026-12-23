const {getMarketplaceStore}=require('../lib/commerce-qa-store.cjs');
const {invoiceOrder}=require('../lib/invoice-qa.cjs');
const {trustedOrigin}=require('../lib/marketplace-stripe.cjs');
const assert=require('node:assert/strict');
const attemptId='scs_commerce_qa_20261223_v1',invId='in_1UpsgMB60SPKoK0eF2ZmoLmc';
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private,no-store');
 let stage='private scope';
 try{
 const e=process.env,base=trustedOrigin();
 assert(e.VERCEL_GIT_COMMIT_REF==='qa/scs-launch-isolated-1222'&&req.headers.origin===base&&req.method==='POST'&&req.headers['content-type']==='application/json');
 const store=getMarketplaceStore(),db=store.qaDB;
 const root=db.collection('scs_commerce_sandbox').doc('dec23');
 const action=req.body.action;
 stage='sandbox credentials';
 assert(/^sk_test_/.test(e.SCS_COMMERCE_QA_KEY));
 const stripe=require('stripe')(e.SCS_COMMERCE_QA_KEY,{timeout:9000,maxNetworkRetries:1});
 const acct=await stripe.accounts.retrieve();
 assert(acct.id==='acct_1UpasfB60SPKoK0e');
 stage='QA database';
 const control=root.collection('operator').doc('checkout');
 const once=root.collection('attempts').doc(attemptId);
 const before=await once.get();
 stage='check invoice';
 let inv=await stripe.invoices.retrieve(invId);
 assert(inv.livemode===false&&inv.total===338600&&inv.currency==='usd'&&inv.lines.data.length===6);
 if(action==='invoice'){
  stage='validate test invoice';
  assert(inv.collection_method==='send_invoice'&&inv.billing_reason==='manual');
  assert((await stripe.customers.retrieve(inv.customer)).email==='scs-qa@example.com');
  if(inv.status==='draft'){
   stage='sandbox finalization';
   inv=await stripe.invoices.finalizeInvoice(invId,{auto_advance:false},{idempotencyKey:attemptId+'final'});
  }
  if(inv.status==='open'){
   stage='test payment method';
   const pm=await stripe.paymentMethods.attach('pm_card_visa',{customer:inv.customer},{idempotencyKey:attemptId+'card'});
   stage='sandbox invoice payment';
   inv=await stripe.invoices.pay(invId,{payment_method:pm.id},{idempotencyKey:attemptId+'pay'});
  }
 }
 if(action==='checkout'){
  stage='verify price';
  const prices=await stripe.prices.list({product:'prod_VrKtlGlsqtD4FG',active:true});
  const p=prices.data.filter(x=>x.type==='one_time'&&x.currency==='usd'&&x.unit_amount===299500&&!x.livemode);
  assert(p.length===1);
  stage='one test attempt';
  if(!before.exists)await control.create({acceptNewCheckout:true});
  await store.createAttempt({attemptId,sku:null,mode:'payment',currency:'usd',items:[{id:'tier1',priceId:p[0].id,unitAmount:299500,recurring:false}]});
  stage='create checkout';
  const s=before.data()?.sessionId?await stripe.checkout.sessions.retrieve(before.data().sessionId):await stripe.checkout.sessions.create({
   mode:'payment',line_items:[{price:p[0].id,quantity:1}],customer_creation:'always',customer_email:'scs-qa@example.com',
   client_reference_id:attemptId,metadata:{scs_marketplace:'sandbox_v1',attempt_id:attemptId},
   success_url:base+'/commerce-test',cancel_url:base+'/commerce-test'
  },{idempotencyKey:attemptId});
  assert(!s.livemode&&s.amount_total===299500&&s.id.startsWith('cs_test_'));
  await store.bindSession({sku:null,attemptId,sessionId:s.id});
  if(s.status==='open'&&s.url.startsWith('https://checkout.stripe.com/'))return res.json({url:s.url});
 }
 const status={account:'Commerce sandbox',invoice:inv.status,checkout:before.data()?.status||'unused'};
 if(action==='verify'){
  for(const [type,id] of [['invoice.payment_succeeded',invId],['checkout.session.completed',before.data()?.sessionId]]){
   if(!id)continue;
   stage='lookup '+type;
   const evt=(await stripe.events.list({type,limit:50})).data.find(x=>x.data.object.id===id&&x.livemode===false);
   if(!evt){status[type]='No event yet';continue}
   stage='apply '+type;
   if(id===invId){
    const order=invoiceOrder(inv,id);assert(order);
    const settle=require('../lib/settle-qa.cjs')(root);
    status[type]=await Promise.all([settle(evt,order),settle(evt,order),settle(evt,order)]);
   }else{
    const session=await stripe.checkout.sessions.retrieve(id,{expand:['line_items','payment_intent','invoice']});
    status[type]=(await Promise.all([1,2,3].map(()=>store.applyStripeEvent({event:evt,session})))).map(x=>x.status);
   }
   stage='count '+type;
   for(const k of ['orders','onboarding']){
    const rows=await root.collection(k).get();
    status[type+' '+k]=rows.docs.filter(x=>x.id===id&&(x.data().sessionId===id||x.data().invoice===id)).length;
   }
  }
 }
 status.gate=(await control.get()).data()?.acceptNewCheckout===true;
 return res.json(status);
 }catch(err){return res.status(409).json({stage,code:String(err.code||err.type||'unavailable').slice(0,48),param:err.param||null})}
};
