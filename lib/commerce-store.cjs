'use strict';
const {AMOUNT,verifyPaid,configuration}=require('./commerce-live.cjs');
function records(db) {
  const root=db.collection('scs_commerce_launch').doc('live_v1');
  const ref=(kind,id)=>root.collection(kind).doc(id);
  const control=ref('operator','checkout');
  const enabled=async()=> (await control.get()).data()?.acceptNewCheckout===true;
  const reserve=(id,c)=>db.runTransaction(async tx=>{
    const a=ref('attempts',id);
    const [gate,old]=await Promise.all([tx.get(control),tx.get(a)]);
    if(gate.data()?.acceptNewCheckout!==true)throw Error('Paused');
    if(old.exists) {
      const data=old.data();
      if(c.offer ? data.state==='paid'||data.amount!==c.offer.amount||JSON.stringify(data.items)!==JSON.stringify(c.offer.items) : data.price!==c.price||data.product!==c.product||data.state==='paid')throw Error('Closed');
      return data;
    }
    const data=c.offer?{id,...c.offer,scope:'storefront-no-products-v1',created:Date.now(),state:'created'}:{id,amount:AMOUNT,price:c.price,product:c.product,created:Date.now(),state:'created'};
    tx.create(a,data);
    return data;
  });
  const bind=(id,session)=>db.runTransaction(async tx=>{
    const a=ref('attempts',id), data=(await tx.get(a)).data();
    if(!data || (data.session && data.session!==session))throw Error('Conflict');
    if(!data.session)tx.update(a,{session});
  });
  const settle=(event,s)=>db.runTransaction(async tx=>{
    const id=s.client_reference_id;
    const a=ref('attempts',id), order=ref('orders',s.id), job=ref('onboarding',s.id), receipt=ref('events',event.id);
    const [attempt,o,j,r]=await Promise.all([a,order,job,receipt].map(x=>tx.get(x)));
    if(!attempt.exists)throw Error('Unknown attempt');
    const record=attempt.data();
    if(record.items)require('./storefront.cjs').verify(s,record,true);
    else verifyPaid(s,id,record);
    if(o.exists && j.exists && attempt.data().state==='paid' &&
       o.data().payment===s.payment_intent.id && j.data().attempt===id)return 'duplicate';
    if(o.exists||j.exists||r.exists||attempt.data().state==='paid')throw Error('Reconciliation required');
    const common={attempt:id,session:s.id,...(record.items?{offer:'storefront-v1',items:record.items,customer:s.customer}:{offer:'tier1'}),created:Date.now()};
    tx.create(order,{...common,status:'paid',amount:record.amount,currency:'usd',payment:s.payment_intent.id,...(record.items?{}:{price:record.price})});
    tx.create(job,{...common,status:'awaiting_operator',task:'confirm_service_scope_and_contact_via_stripe'});
    tx.update(a,{session:s.id,state:'paid'});
    tx.create(receipt,{session:s.id,type:event.type});
    return 'paid';
  });
  const settleInvoice=(event,data)=>db.runTransaction(async tx=>{
    const id=data.invoice,order=ref('orders',id),job=ref('onboarding',id),receipt=ref('events',event.id);
    const [o,j,r]=await Promise.all([order,job,receipt].map(x=>tx.get(x)));
    if(o.exists&&j.exists&&o.data().invoice===id&&o.data().status==='paid'&&
       o.data().customer===data.customer&&o.data().amount===data.amount&&j.data().invoice===id&&
       o.data().items.map(i=>i.product).join()===data.items.map(i=>i.product).join())return 'duplicate';
    if(o.exists||j.exists||r.exists)throw Error('Reconciliation required');
    const common={invoice:id,source:'stripe_invoice',created:Date.now()};
    tx.create(order,{...data,...common,status:'paid'});
    tx.create(job,{...common,items:data.items,status:'awaiting_operator',task:'confirm_service_scope_and_contact_via_stripe'});
    tx.create(receipt,{...common,type:event.type});
    return 'paid';
  });
  return {settleInvoice,explicitlyPaused:async()=> (await control.get()).data()?.acceptNewCheckout===false,enabled,reserve,bind,settle,paid:async id=>(await ref('orders',id).get()).data()?.status==='paid'};
}
let instance;
function clients(){
  const c=configuration(process.env);
  if(instance)return instance;
  const {Firestore}=require('@google-cloud/firestore');
  const {IdentityPoolClient,GoogleAuth}=require('google-auth-library');
  const {getVercelOidcToken}=require('@vercel/oidc');
  const Stripe=require('stripe');
  const authClient=new IdentityPoolClient({
    type:'external_account',
    audience:'//iam.googleapis.com/projects/'+c.number+'/locations/global/workloadIdentityPools/scs-live/providers/vercel-live',
    subject_token_type:'urn:ietf:params:oauth:token-type:jwt',
    token_url:'https://sts.googleapis.com/v1/token',
    subject_token_supplier:{getSubjectToken:()=>getVercelOidcToken()},
    scopes:['https://www.googleapis.com/auth/datastore']
  });
  const auth=new GoogleAuth({projectId:c.project,authClient});
  const db=new Firestore({projectId:c.project,authClient,auth,preferRest:true});
  instance={c,store:records(db),stripe:new Stripe(c.key,{maxNetworkRetries:2,timeout:10000})};
  return instance;
}
module.exports={records,clients};
