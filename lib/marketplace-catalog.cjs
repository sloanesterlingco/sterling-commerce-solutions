'use strict';

const base = Object.freeze({
  store1: { name: 'Eloveya', unitAmount: 400000, kind: 'acquisition' },
  store2: { name: 'Crown Paw & Feather', unitAmount: 400000, kind: 'acquisition' },
  package0: { name: 'Business Launch', unitAmount: 300000, kind: 'package' },
  package1: { name: 'Business Accelerator', unitAmount: 400000, kind: 'package' },
  package2: { name: 'Commerce Concierge', unitAmount: 700000, kind: 'package' },
  plan0: { name: 'Business Navigator', unitAmount: 7900, kind: 'plan' },
  plan1: { name: 'Business Intelligence', unitAmount: 9900, kind: 'plan' },
  plan2: { name: 'Business Concierge', unitAmount: 12900, kind: 'plan' },
});
const currency='usd', maxAddons=8;
const attemptPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const sessionPattern=/^cs_test_[a-zA-Z0-9_]{8,180}$/;
const servicePattern=/^[a-z0-9][a-z0-9_-]{0,47}$/;
function keys(input=[]){
  if(!Array.isArray(input)||input.length>40||new Set(input).size!==input.length||
     input.some(k=>typeof k!=='string'||!servicePattern.test(k)))throw new Error('invalid_catalog');
  return Object.freeze([...input]);
}

function createCatalog({ offers=[], inclusions={}, blockedAddonParents=[], requireOfferIdentity=false }={}) {
  const unscoped = new Set(keys(blockedAddonParents));
  if ([...unscoped].some(id=>!Object.hasOwn(base,id))) throw new Error('invalid_catalog');
  if(!Array.isArray(offers)||!inclusions||Array.isArray(inclusions)||
     Object.keys(inclusions).some(id=>!Object.hasOwn(base,id)))throw new Error('invalid_catalog');
  const entries=Object.create(null);
  for(const [id,row] of Object.entries(base))
    entries[id]=Object.freeze({...row,recurring:row.kind==='plan',unique:row.kind==='acquisition',
      includedServices:keys(inclusions[id]),serviceKeys:Object.freeze([])});
  for(const offer of offers){
    if(!offer||!['addon','consultation'].includes(offer.kind)||typeof offer.id!=='string'||
       !new RegExp('^'+(offer.kind==='addon'?'addon_':'consult_')+'[a-z0-9_]{1,22}$').test(offer.id)||
       Object.hasOwn(entries,offer.id)||typeof offer.name!=='string'||!offer.name.trim())
      throw new Error('invalid_catalog');
    if(offer.kind==='addon'){
      const services=keys(offer.serviceKeys);
      if(!services.length||!Number.isSafeInteger(offer.unitAmount)||offer.unitAmount<=0||
         offer.unitAmount>99999999||offer.recurring)throw new Error('invalid_catalog');
      entries[offer.id]=Object.freeze({name:offer.name.trim(),kind:'addon',unitAmount:offer.unitAmount,
        recurring:false,unique:false,serviceKeys:services,includedServices:[]});
    }else{
      if(offer.unitAmount!=null||offer.recurring||offer.priceId!=null)throw new Error('invalid_catalog');
      entries[offer.id]=Object.freeze({name:offer.name.trim(),kind:'consultation',inquiryPath:'/contact/'});
    }
  }
  Object.freeze(entries);
  const purchasable=Object.keys(entries).filter(id=>entries[id].kind!=='consultation');
  function parseCart(body){
    if(!body||typeof body!=='object'||Array.isArray(body)||
       Object.keys(body).some(k=>!['items','attemptId'].includes(k))||
       typeof body.attemptId!=='string'||!attemptPattern.test(body.attemptId)||
       !Array.isArray(body.items)||body.items.length<1||body.items.length>maxAddons+2||
       new Set(body.items).size!==body.items.length||
       body.items.some(id=>typeof id!=='string'||!Object.hasOwn(entries,id)||entries[id].kind==='consultation'))return null;
    const ids=[...body.items].sort();
    const plans=ids.filter(id=>entries[id].kind==='plan');
    const addons=ids.filter(id=>entries[id].kind==='addon');
    const primary=ids.filter(id=>['acquisition','package'].includes(entries[id].kind));
    if(plans.length>1||primary.length>1||addons.length>maxAddons||
       (addons.length&&[...primary,...plans].some(id=>unscoped.has(id))))return null;
    const covered=new Set([...primary,...plans].flatMap(id=>entries[id].includedServices));
    for(const id of addons){
      for(const k of entries[id].serviceKeys){
        if(covered.has(k))return null;
        covered.add(k);
      }
    }
    return {ids,attemptId:body.attemptId.toLowerCase(),sku:ids.find(id=>entries[id].unique)||null,
      mode:plans.length?'subscription':'payment',currency};
  }
  function approvedPriceIds(env=process.env){
    let ids;
    try {ids=JSON.parse(env.MARKETPLACE_STRIPE_PRICE_IDS||'');} catch {throw new Error('price_configuration');}
    if(!ids||typeof ids!=='object'||Array.isArray(ids)||Object.keys(ids).length!==purchasable.length||
       purchasable.some(id=>typeof ids[id]!=='string'||!/^price_[A-Za-z0-9]{8,120}$/.test(ids[id]))||
       new Set(Object.values(ids)).size!==purchasable.length)throw new Error('price_configuration');
    return ids;
  }
  async function resolvePrices(stripe,ids,mapping){
    return Promise.all(ids.map(async id=>{
      const expected=entries[id],priceId=mapping[id];
      if(!expected||expected.kind==='consultation'||typeof priceId!=='string')throw new Error('price_configuration');
      const price=await stripe.prices.retrieve(priceId);
      const validRecurring=expected.recurring
        ? price.type==='recurring'&&price.recurring?.interval==='month'&&price.recurring?.interval_count===1&&price.recurring?.usage_type==='licensed'
        : price.type==='one_time'&&!price.recurring;
      if(price.id!==priceId||price.livemode!==false||price.active!==true||price.currency!==currency||
         price.unit_amount!==expected.unitAmount||price.billing_scheme!=='per_unit'||!validRecurring||
         (requireOfferIdentity&&(price.lookup_key!=='scs-marketplace-qa-'+id||price.metadata?.marketplace_item!==id)))throw new Error('price_configuration');
      return {id,priceId,unitAmount:expected.unitAmount,recurring:expected.recurring,kind:expected.kind};
    }));
  }
  return {entries,parseCart,approvedPriceIds,resolvePrices};
}

// Keep package/plan plus add-on carts closed until per-offer inclusions are approved.
const approved = require('./marketplace-offers.json');
module.exports={...createCatalog({...approved,requireOfferIdentity:true}),createCatalog,sessionPattern};
