'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const site = 'https://sterlingcommercesolutions.com';
const file = p => fs.readFileSync(path.join(root, p), 'utf8');
const schemas = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1])).flatMap(o => o['@graph'] || [o]);
const canonical = html => html.match(/<link rel="canonical" href="([^"]+)">/)?.[1];
test('Homepage describes the organization and publisher website at the public canonical URL', () => {
  const html = file('index.html');
  const graph = schemas(html);
  assert.equal(canonical(html), site + '/');
  assert.equal(graph.filter(o => o['@type'] === 'Organization').length, 1);
  assert.equal(graph.filter(o => o['@type'] === 'WebSite').length, 1);
  const org = graph.find(o => o['@type'] === 'Organization');
  const web = graph.find(o => o['@type'] === 'WebSite');
  assert.equal(org.name, 'Sterling Commerce Solutions');
  assert.equal(org.url, canonical(html));
  assert.equal(web.url, org.url);
  assert.equal(web.publisher['@id'], org['@id']);
  assert.ok(fs.existsSync(path.join(root, new URL(org.logo).pathname.slice(1))));
});
test('Service and resource pages describe the URL actually published in the sitemap', () => {
  const urls = [...file('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  for (const url of urls.filter(u => /\/services\/|\/resources\/|\/store-services$|\/merchant-center-assessment$|\/shopify-readiness-check$/.test(u))) {
    const rel = new URL(url).pathname.slice(1);
    const page = fs.existsSync(path.join(root, rel + '.html')) ? rel + '.html' : rel + '/index.html';
    const html = file(page);
    assert.equal(canonical(html), url, page);
    const type = rel.startsWith('resources/') ? 'Article' : 'Service';
    const graph = schemas(html);
    assert.equal(graph.filter(o => o['@type'] === type).length, 1, page);
    const obj = graph.find(o => o['@type'] === type);
    assert.equal(type === 'Article' ? obj.mainEntityOfPage : obj.url, url, page);
  }
});
