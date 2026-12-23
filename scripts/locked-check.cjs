'use strict';
const {clients}=require('../lib/commerce-store.cjs');
const {verifyPrice,canSell}=require('../lib/commerce-live.cjs');
const {validEndpoint}=require('./verify-live.cjs');
async function check(){
 const e=process.env;
 if(e.VERCEL_ENV!=='production'||e.VERCEL_PROJECT_ID!=='prj_LMd1SC9jgEVKxVd4vUqAsL4ZAcuD')return;
 if(e.SCS_LIVE_CHECKOUT!=='0'||canSell({...e,SCS_LIVE_CHECKOUT:'1'}))throw Error('Expected locked configuration');
 const {stripe,store,c}=clients();
 async function report(name,fn){
  try{console.log('SCS verification',name,await fn());}
  catch(err){console.log('SCS verification',name,'incomplete',Number(err.statusCode)||Number(err.code)||0);}
 }
 await report('merchant',async()=>{
   const a=await stripe.accounts.retrieve();
   if(a.id!==c.account)return 'mismatch';
   return {charges:a.charges_enabled===true,payouts:a.payouts_enabled===true};
 });
 await report('offer',async()=>{await verifyPrice(stripe,c);return 'verified';});
 await report('webhook',async()=>{
   const id=e.SCS_LIVE_WEBHOOK_ID,w=await stripe.webhookEndpoints.retrieve(id);
   if(!validEndpoint({...w,status:'enabled'},id))return 'mismatch';
   return w.status==='enabled'?'configured and enabled':'configured and disabled';
 });
 await report('Firestore pause',async()=>await store.explicitlyPaused()?'verified':'missing');
}
check().catch(()=>{console.error('SCS locked configuration unavailable');process.exitCode=1;});
