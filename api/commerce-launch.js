'use strict';
const {ORIGIN,UUID,SESSION,canSell}=require('../lib/commerce-live.cjs');
const {clients}=require('../lib/commerce-store.cjs');

module.exports=async function checkout(req,res){
  res.setHeader('Cache-Control','no-store');
  const closed=()=>res.status(req.method==='GET'?200:503).json({enabled:false});
  if(!canSell(process.env)||req.headers.host!==new URL(ORIGIN).host)return closed();
  if(req.method==='GET'){
    try{return res.status(200).json({enabled:await clients().store.enabled()});}
    catch{return closed();}
  }
  if(req.method!=='POST')return res.status(405).end();
  if(req.headers.origin!==ORIGIN || !/^application\/json(?:;|$)/i.test(req.headers['content-type']||'') ||
      Number(req.headers['content-length'])>1024)return res.status(403).end();
  const {offer,params,marker,validate}=require('../lib/storefront.cjs');
  const id=req.body?.attemptId;
  if(typeof id!=='string'||!UUID.test(id)||req.body.scope!=='storefront-no-products-v1'||Object.keys(req.body).length!==3)return res.status(400).end();
  let cart;
  try{cart=offer(req.body.items)}catch{return res.status(400).end()}
  try{
    const {c,stripe,store}=clients();
    if(!await store.enabled()||c.account!=='acct_1UpcATBJlFFrCjwO')return closed();
    const account=await stripe.accounts.retrieve();
    if(account.id!==c.account||!account.charges_enabled||!account.payouts_enabled)return closed();
    const a=await store.reserve(id,{offer:cart});
    if(!a.session&&(!Number.isSafeInteger(a.created)||Math.abs(Date.now()-a.created)>25*60000))return closed();
    const s=a.session?await stripe.checkout.sessions.retrieve(a.session):
      await stripe.checkout.sessions.create({...params(cart.items,id,ORIGIN),expires_at:Math.floor(a.created/1000)+3600},{idempotencyKey:marker+':'+id});
    validate(s,a,true);
    if(s.status==='expired')return res.status(410).json({expired:true});
    if(!SESSION.test(s.id)||s.status!=='open'||s.payment_status!=='unpaid')return closed();
    const u=new URL(s.url);
    if(u.origin!=='https://checkout.stripe.com'||u.username||u.password||!['/c/pay/'+s.id,'/g/pay/'+s.id].includes(u.pathname))return closed();
    await store.bind(id,s.id);
    return res.status(200).json({url:u.href});
  }catch{return closed();}
};
