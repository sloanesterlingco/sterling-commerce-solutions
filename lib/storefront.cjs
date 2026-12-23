'use strict';
const marker='scs_storefront_499_v1';
const offerings={
  site:{name:'Shopify storefront design',amount:49900},
  transfer:{name:'New Shopify store creation and ownership transfer',amount:4900}
};
function offer(items){
  if(!Array.isArray(items)||!['["site"]','["site","transfer"]'].includes(JSON.stringify(items)))throw Error('Invalid package');
  return {items:[...items],amount:items.reduce((n,k)=>n+offerings[k].amount,0)};
}
function params(items,id,origin){
  const cart=offer(items);
  return {mode:'payment',payment_method_types:['card'],customer_creation:'always',client_reference_id:id,
    metadata:{scs_marketplace:marker,attempt_id:id,items:cart.items.join(','),scope:'storefront-no-products-v1'},
    line_items:cart.items.map(key=>({quantity:1,price_data:{currency:'usd',unit_amount:offerings[key].amount,product_data:{name:offerings[key].name}}})),
    allow_promotion_codes:false,success_url:origin+'/marketplace/commerce-return?session_id={CHECKOUT_SESSION_ID}',
    cancel_url:origin+'/marketplace?checkout=canceled#packages'};
}
function validate(s,a,live){
 const c=offer(a.items);
 if(s.livemode!==live||!s.id?.startsWith(live?'cs_live_':'cs_test_')||s.mode!=='payment'||s.currency!=='usd'||s.metadata?.scs_marketplace!==marker||
    s.metadata.attempt_id!==a.id||s.client_reference_id!==a.id||s.metadata.items!==c.items.join(',')||s.metadata.scope!=='storefront-no-products-v1'||
    a.amount!==c.amount||s.amount_total!==c.amount||s.amount_subtotal!==c.amount||(a.session&&s.id!==a.session))throw Error('Unexpected session');
}
function verify(s,a,live){
 validate(s,a,live);
 const lines=s.line_items,pi=s.payment_intent;
 if(s.status!=='complete'||s.payment_status!=='paid'||pi?.status!=='succeeded'||!/^pi_[a-zA-Z0-9]+$/.test(pi.id)||pi.amount_received!==a.amount||
    pi.currency!=='usd'||pi.livemode!==live||!/^cus_[a-zA-Z0-9]+$/.test(s.customer)||s.after_expiration?.recovery?.enabled||
    ['amount_tax','amount_discount','amount_shipping'].some(k=>(s.total_details?.[k]??0)!==0)||
    lines?.has_more!==false||lines.data.length!==a.items.length)throw Error('Unverified payment');
 const remaining=new Set(a.items);
 for(const l of lines.data){
   const p=l.price,k=[...remaining].find(x=>offerings[x].amount===p?.unit_amount&&offerings[x].name===l.description);
   if(!k||l.quantity!==1||p.livemode!==live||p.currency!=='usd'||p.type!=='one_time'||p.recurring||l.currency!=='usd'||
     l.amount_total!==p.unit_amount||l.amount_subtotal!==p.unit_amount)throw Error('Unexpected item');
   remaining.delete(k);
 }
}
module.exports={offer,params,marker,validate,verify};
