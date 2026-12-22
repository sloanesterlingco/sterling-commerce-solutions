'use strict';
const {ORIGIN,MARKER,canSell,parseCart,hostedUrl,verifyPrice}=require('../lib/commerce-live.cjs');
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
  const id=parseCart(req.body);
  if(!id)return res.status(400).json({error:'Select only Commerce Launch.'});
  try{
    const {c,stripe,store}=clients();
    if(!await store.enabled())return closed();
    await verifyPrice(stripe,c);
    const a=await store.reserve(id,c);
    if(a.session){
      const old=await stripe.checkout.sessions.retrieve(a.session);
      if(old.status==='expired')return res.status(410).json({expired:true});
      if(old.status==='complete')return res.status(409).json({pending:true});
      return res.status(200).json({url:hostedUrl(old,id)});
    }
    if(!Number.isSafeInteger(a.created)||Math.abs(Date.now()-a.created)>25*60000)return closed();
    const session=await stripe.checkout.sessions.create({
      mode:'payment',payment_method_types:['card'],customer_creation:'always',
      client_reference_id:id,metadata:{scs_marketplace:MARKER,attempt_id:id},
      line_items:[{price:c.price,quantity:1}],allow_promotion_codes:false,
      success_url:ORIGIN+'/marketplace/commerce-return?session_id={CHECKOUT_SESSION_ID}',
      cancel_url:ORIGIN+'/marketplace?checkout=canceled#packages',
      expires_at:Math.floor(a.created/1000)+3600
    },{idempotencyKey:MARKER+':'+id});
    const url=hostedUrl(session,id);
    await store.bind(id,session.id);
    return res.status(200).json({url});
  }catch{return closed();}
};
