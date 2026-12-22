'use strict';
const sessionPattern=/^cs_test_[A-Za-z0-9_]{8,180}$/;
const entries={tier1:{name:'Commerce Launch'}};
function parseCart(body){
 if(!body||Object.keys(body).length!==2||!Array.isArray(body.items)||body.items.length!==1||body.items[0]!=='tier1'||typeof body.attemptId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(body.attemptId))return null;
 return {ids:['tier1'],sku:null,mode:'payment',currency:'usd',attemptId:body.attemptId};
}
function approvedPriceIds(){
 const id=process.env.MARKETPLACE_COMMERCE_LAUNCH_TEST_PRICE;
 if(!/^price_[A-Za-z0-9]{8,120}$/.test(id||''))throw Error('missing_price');
 return {tier1:id};
}
async function resolvePrices(stripe,ids,mapping){
 if(ids.length!==1||ids[0]!=='tier1')throw Error('unsupported');
 const p=await stripe.prices.retrieve(mapping.tier1);
 if(p.id!==mapping.tier1||p.livemode!==false||p.active!==true||p.currency!=='usd'||p.unit_amount!==299500||p.type!=='one_time'||p.recurring!=null||p.billing_scheme!=='per_unit'||p.lookup_key!=='scs-marketplace-qa-tier1'||p.metadata?.marketplace_item!=='tier1')throw Error('price_mismatch');
 return [{id:'tier1',priceId:p.id,unitAmount:299500,recurring:false}];
}
module.exports={parseCart,approvedPriceIds,resolvePrices,entries,sessionPattern};
