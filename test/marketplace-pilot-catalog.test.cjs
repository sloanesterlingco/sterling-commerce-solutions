'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {tiers,quoteDraft}=require('../lib/marketplace-pilot-catalog.cjs');
const current=require('../lib/marketplace-catalog.cjs');
test('four founder in-principle prices are isolated from existing Stripe checkout',()=>{
 assert.deepEqual(Object.values(tiers).map(t=>t.unitAmount),[199500,299500,499500,749500]);
 for(const id of Object.keys(tiers)) {
  assert.equal(quoteDraft({tierId:id}).checkoutEnabled,false);
  assert.equal(current.entries[id],undefined);
 }
 assert.deepEqual(['package0','package1','package2'].map(id=>current.entries[id].unitAmount),[300000,400000,700000]);
});
test('Premium includes Concierge at zero and inherits all upper-tier scope holds',()=>{
 const q=quoteDraft({tierId:'pilot_ai_premium',addonIds:['addon_ai_concierge','addon_logo','addon_domain','addon_clarity','addon_merchant_center','addon_llc']});
 assert.equal(q.initialCents,764400);
 assert.equal(q.includedAddons[0].unitAmount,0);
 assert.deepEqual(q.heldAddons.map(x=>x.id),['addon_logo','addon_domain','addon_clarity','addon_merchant_center']);
 assert.deepEqual(q.quotedAddons.map(x=>x.id),['addon_llc']);
 assert.ok(q.scope.includes('Owner handoff')&&q.scope.includes('AI Shopping Concierge setup and integration'));
});
test('confirmed extras remain independently selectable, including Concierge outside Premium',()=>{
 for (const [id,line] of Object.entries(current.entries)) {
  if (line.kind==='addon') assert.equal(quoteDraft({addonIds:[id]}).initialCents,line.unitAmount);
 }
 assert.equal(quoteDraft({tierId:'pilot_designer',addonIds:['addon_ai_concierge']}).initialCents,249400);
});
test('the draft calculator rejects duplicate service scope, retired/malformed IDs and inquiry offers',()=>{
 for (const id of ['package0','consult_sterling_hat','consult_cro_implementation','plan0','__proto__']) {
  assert.throws(()=>quoteDraft({tierId:id}));
  assert.throws(()=>quoteDraft({addonIds:[id]}));
 }
 assert.throws(()=>quoteDraft({addonIds:['addon_ein','addon_ein']}));
 assert.throws(()=>quoteDraft({addonIds:['addon_conversion_audit','addon_cro_audit']}));
});
