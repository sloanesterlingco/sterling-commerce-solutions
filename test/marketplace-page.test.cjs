'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {entries}=require('../lib/marketplace-catalog.cjs');
const page=readFileSync(join(__dirname,'../marketplace/index.html'),'utf8');
const part=(id)=>new RegExp('<section id="'+id+'">([\\s\\S]*?)</section>').exec(page)?.[1];
test('marketplace retains service disclosures and consultation-only links and two working simulator paths',()=>{
  const extras=part('addons');
  assert.ok(extras);
  assert.match(extras,/Service availability and scope/);
  assert.match(extras,/Government fees, advertising budgets, supplier costs and third-party subscriptions are separate/);
  assert.match(extras,/Comprehensive CRO audit/);
  assert.match(extras,/no guaranteed reinstatement/);
  assert.doesNotMatch(extras,/data-select="consult_/);
  assert.equal([...extras.matchAll(/data-select="addon_/g)].length,16);
  assert.equal([...page.matchAll(/href="\/opportunity-simulator\/"/g)].length,2);
  assert.match(readFileSync(join(__dirname,'../opportunity-simulator/index.html'),'utf8'),/Opportunity Simulator/i);
});
test('one controller serves only confirmed checkout SKUs and is disabled before capability check',()=>{
  assert.equal([...page.matchAll(/marketplace-checkout\.js/g)].length,1);
  const cartMarkup=/<aside id="cart"[^>]*>([\s\S]*?)<\/aside>/.exec(page)?.[1];
  assert.match(page,/<script src="\/assets\/marketplace-checkout\.js" defer><\/script>/);
  assert.match(cartMarkup,/<button id="review"[^>]+\bdisabled\b[^>]*>/);
  assert.match(cartMarkup,/id="checkout-status"/);
  const skus=[...page.matchAll(/data-select="([^"]+)"/g)].map(x=>x[1]);
  assert.deepEqual(skus.sort(),Object.keys(entries).filter(id=>entries[id].kind!=='consultation').sort());
  assert.match(part('businesses'),/\$27,900/);
});

test('production screenshots and one-column add-on design carry into sandbox preview',()=>{
  for(const id of ['sterling-hat-co','crown-paw-and-feather','eloveya'])
    assert.match(part('businesses'),new RegExp('/assets/storefronts/'+id+'-homepage\\.webp'));
  assert.match(part('addons'),/class="service-list"/);
  assert.equal([...part('addons').matchAll(/type="checkbox" data-select="addon_/g)].length,16);
  assert.match(part('addons'),/id="addon-summary"/);
  assert.doesNotMatch(page,/data-addon="addon\d+"/);
});

test('quote-only choices stay separate from the authoritative shopping cart',()=>{
  assert.equal([...page.matchAll(/name="quote-tier"/g)].length,4);
  assert.equal([...page.matchAll(/name="quote-extra"/g)].length,9);
  for (const id of ['investment-once','investment-monthly','investment-initial','included-services','mobile-cart','cart-drawer-toggle','quote-summary'])
    assert.equal([...page.matchAll(new RegExp('id="'+id+'"','g'))].length,1,id);
});
test('transfer-overlap precautions apply on the server',()=>{
  const {parseCart}=require('../lib/marketplace-catalog.cjs');
  const attemptId='d168cebc-a4fc-41aa-965b-948b32717b40';
  for(const store of ['store1','store2']){
    for(const id of ['addon_domain','addon_merchant_center','addon_google_ads']) assert.equal(parseCart({items:[store,id],attemptId}),null);
    assert.ok(parseCart({items:[store,'addon_llc'],attemptId}));
  }
});
