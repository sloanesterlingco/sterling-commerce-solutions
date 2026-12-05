'use strict';
// Offline sandbox qualification tool. This module is deliberately not imported by
// the Marketplace, the live app, or any checkout/webhook route.
const {entries} = require('./marketplace-catalog.cjs');
const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
};
const tiers = deepFreeze({
  pilot_designer: {
    name:'Designer Storefront', unitAmount:199500, parent:null,
    scope:['Responsive storefront design foundation','Owner handoff'],
    includedAddons:[], heldAddons:[],
  },
  pilot_launch: {
    name:'Commerce Launch', unitAmount:299500, parent:'pilot_designer',
    scope:['Branded storefront','Product, policy and checkout configuration','Launch assistance'],
    includedAddons:[], heldAddons:['addon_domain','addon_logo','addon_clarity'],
  },
  pilot_merchant_center: {
    name:'Merchant Center Commerce', unitAmount:499500, parent:'pilot_launch',
    scope:['Merchant Center readiness and eligibility review','Defined verification assistance (no approval guarantee)'],
    includedAddons:[], heldAddons:['addon_merchant_center'],
  },
  pilot_ai_premium: {
    name:'AI Commerce Premium', unitAmount:749500, parent:'pilot_merchant_center',
    scope:['AI Shopping Concierge setup and integration','Enhanced technical onboarding'],
    includedAddons:['addon_ai_concierge'], heldAddons:[],
  },
});
function resolveTier(id) {
  if (!Object.hasOwn(tiers,id)) throw new TypeError('Unknown pilot package');
  const first=tiers[id], lineage=[];
  for (let tier=first;tier;tier=tier.parent?tiers[tier.parent]:null) lineage.unshift(tier);
  return {
    name:first.name,unitAmount:first.unitAmount,
    scope:lineage.flatMap(tier=>tier.scope),
    included:new Set(lineage.flatMap(tier=>tier.includedAddons)),
    held:new Set(lineage.flatMap(tier=>tier.heldAddons)),
  };
}
function quoteDraft({tierId=null,addonIds=[]}={}) {
  if (!Array.isArray(addonIds)||addonIds.length>8||new Set(addonIds).size!==addonIds.length||
      addonIds.some(id=>typeof id!=='string'||!Object.hasOwn(entries,id)||entries[id].kind!=='addon'))
    throw new TypeError('Use distinct approved standalone add-on IDs only');
  const offer=tierId===null?null:resolveTier(tierId);
  const services=new Set();
  const quote={tierId,packageOnce:offer?.unitAmount??0,scope:offer?.scope??[],quotedAddons:[],includedAddons:[],heldAddons:[],initialCents:offer?.unitAmount??0,currency:'USD',checkoutEnabled:false};
  for (const id of addonIds) {
    const line={id,name:entries[id].name};
    if (offer?.included.has(id)) { quote.includedAddons.push({...line,unitAmount:0});continue; }
    if (offer?.held.has(id)) { quote.heldAddons.push({...line,reason:'Confirm scope before charging'});continue; }
    if (entries[id].serviceKeys.some(key=>services.has(key))) throw new RangeError('Choose only one add-on per overlapping service scope');
    for (const key of entries[id].serviceKeys) services.add(key);
    quote.quotedAddons.push({...line,unitAmount:entries[id].unitAmount});
    quote.initialCents+=entries[id].unitAmount;
  }
  return quote;
}
module.exports={tiers,resolveTier,quoteDraft};
