const {params,validate,offer}=require('../lib/storefront.cjs');
const {trustedOrigin}=require('../lib/marketplace-stripe.cjs');
const assert=require('node:assert/strict');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private,no-store');
 let stage='scope';
 try{
  const e=process.env,base=trustedOrigin();
  assert(e.VERCEL_GIT_COMMIT_REF==='qa/scs-launch-isolated-1222'&&req.headers.origin===base&&req.method==='POST'&&req.headers['content-type']==='application/json'&&req.body.check===true);
  assert(/^sk_test_/.test(e.SCS_COMMERCE_QA_KEY));
  const stripe=require('stripe')(e.SCS_COMMERCE_QA_KEY,{timeout:9000,maxNetworkRetries:1});
  stage='account';assert((await stripe.accounts.retrieve()).id==='acct_1UpasfB60SPKoK0e');
  const checks=[];
  for(const items of [['site'],['site','transfer']]){
   const id='scs-20261223-test-'+items.length;
   stage='session '+id;
   const s=await stripe.checkout.sessions.create({...params(items,id,base),customer_email:'scs-qa@example.com'},{idempotencyKey:id});
   assert(!s.livemode);
   let current=await stripe.checkout.sessions.retrieve(s.id,{expand:['line_items']});
   validate(current,{id,...offer(items)},false);
   assert(current.line_items.data.every((x,i)=>x.description===params(items,id,base).line_items[i].price_data.product_data.name));
   stage='expire';if(current.status==='open')current=await stripe.checkout.sessions.expire(s.id);
   assert(current.status==='expired');
   checks.push({items,usd:current.amount_total/100,status:current.status,live:current.livemode});
  }
  return res.json({checks});
 }catch(e){return res.status(409).json({stage,code:String(e.code||e.type||'validation').slice(0,40)})}
};
