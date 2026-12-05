'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {entries}=require('../lib/marketplace-catalog.cjs');
const page=readFileSync(join(__dirname,'../marketplace/index.html'),'utf8');
const part=(id)=>new RegExp('<section id="'+id+'">([\\s\\S]*?)</section>').exec(page)?.[1];
test('marketplace retains the inquiry catalog and two working simulator paths',()=>{
  const extras=part('addons');
  assert.ok(extras);
  assert.match(extras,/Indicative service pricing/);
  assert.match(extras,/Comprehensive CRO audit/);
  assert.match(extras,/no guaranteed reinstatement/);
  assert.doesNotMatch(extras,/data-select|data-addon|checkout/i);
  assert.equal([...page.matchAll(/href="\/opportunity-simulator\/"/g)].length,2);
  assert.match(readFileSync(join(__dirname,'../opportunity-simulator/index.html'),'utf8'),/Opportunity Simulator/i);
});
test('one controller serves only confirmed checkout SKUs and is disabled before capability check',()=>{
  assert.equal([...page.matchAll(/<script\b/g)].length,1);
  assert.match(page,/<script src="\/assets\/marketplace-checkout\.js" defer><\/script>/);
  assert.match(part('cart'),/<button id="review"[^>]+\bdisabled\b[^>]*>/);
  assert.match(part('cart'),/id="checkout-status"/);
  const skus=[...page.matchAll(/data-select="([^"]+)"/g)].map(x=>x[1]);
  assert.deepEqual(skus.sort(),Object.keys(entries).sort());
  assert.match(part('businesses'),/\$27,900/);
});
