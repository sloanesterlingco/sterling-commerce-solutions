'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {randomUUID} = require('node:crypto');
const root = path.resolve(__dirname, '..');
const script = fs.readFileSync(path.join(root, 'assets/marketplace-checkout.js'), 'utf8');
const marketplace = fs.readFileSync(path.join(root, 'marketplace/index.html'), 'utf8');
const returnPage = fs.readFileSync(path.join(root, 'marketplace/checkout-return.html'), 'utf8');
const storeIDs = ['store1', 'store2', 'package0', 'package1', 'package2', 'plan0', 'plan1', 'plan2'];
const cartKey = 'scs-marketplace-cart';
const sessionsKey = 'scs-marketplace-sandbox-sessions';
const attemptsKey = 'scs-marketplace-sandbox-attempts';
const sessionId = 'cs_test_ExampleSession100';
const HOSTED_URL = 'https://checkout.stripe.com/c/pay/' + sessionId + '#fidmock';
const AVAILABLE = {enabled: true, availability: {store1: 'available', store2: 'available'}};

class El {
  constructor() {
    this.children = [];
    this.dataset = {};
    this.events = {};
    this.style = {};
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
  }
  addEventListener(type, handler) { this.events[type] = handler; }
  async click() { if (!this.disabled) await this.events.click?.(); }
  setAttribute(key, value) { this[key] = value; }
  append(el) { this.children.push(el); }
  replaceChildren(...els) { this.children = els; }
  scrollIntoView(options) { this.scrollOptions = options; }
}

function ui({which = 'cart', query = '', initial = {}, fetch = async () => [200, AVAILABLE], touch = false, fixtures = {}} = {}) {
  const html = which === 'cart' ? marketplace : returnPage;
  const ids = Object.fromEntries([...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => [id, new El()]));
  const buttons = Object.fromEntries([...storeIDs, ...Object.keys(fixtures)].map(id => {
    const button = new El();
    button.dataset.select = id;
    return [id, button];
  }));
  const memory = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
  const requests = [];
  const navigations = [];
  let timers = [], nextTimer = 1;
  const location = {search: query, assign(url) { navigations.push(url); }};
  const window = {
    location,
    setTimeout(handler, ms) { const id = nextTimer++; timers.push({id, handler, ms}); return id; },
    clearTimeout(id) { timers = timers.filter(t => t.id !== id); },
    addEventListener() {},
    matchMedia: () => ({matches: touch}),
  };
  const sandbox = {
    document: {
      getElementById: id => ids[id] || null,
      createElement: () => new El(),
      querySelectorAll: () => Object.values(buttons),
    },
    localStorage: {
      getItem: key => memory.get(key) ?? null,
      setItem: (key, value) => memory.set(key, value),
    },
    fetch: async (url, options) => {
      requests.push({url, options});
      const [status, data] = await fetch(url, options);
      return {ok: status >= 200 && status < 300, status, json: async () => data};
    },
    window, location, URLSearchParams, URL, AbortController, crypto: {randomUUID},
  };
  const settle = () => new Promise(resolve => setImmediate(resolve));
  vm.runInNewContext(script.replace('const catalog = Object.freeze({',
    () => `const catalog = Object.freeze({...${JSON.stringify(fixtures)},`), sandbox, {filename: 'marketplace-checkout.js'});
  return {
    ids, buttons, requests, navigations, settle,
    get: key => JSON.parse(memory.get(key) ?? 'null'),
    async runPoll() {
      const poll = timers.find(t => t.ms === 3000);
      assert.ok(poll, 'scheduled status poll');
      timers = timers.filter(t => t.id !== poll.id);
      await poll.handler();
      await settle();
    },
  };
}

test('marketplace preserves all prices, responsive layout, and Sterling Hat inquiry', () => {
  assert.match(marketplace, /Sterling Hat Co.<\/h3>[^]*?\$27,900[^]*?Acquisition inquiry<\/a>/);
  assert.match(marketplace, /@media\(max-width:760px\)\{\.grid\{grid-template-columns:1fr\}/);
  for (const [name, price] of [['Eloveya', '4,000'], ['Crown Paw &amp; Feather', '4,000'],
    ['Business Launch', '3,000'], ['Business Accelerator', '4,000'], ['Commerce Concierge', '7,000'],
    ['Business Navigator', '79'], ['Business Intelligence', '99'], ['Business Concierge', '129']]) {
    const isBusiness = ['Eloveya', 'Crown Paw &amp; Feather'].includes(name);
    const tag = isBusiness ? 'h3' : 'span';
    const beginning = marketplace.indexOf('<' + tag + '>' + name + '</' + tag + '>');
    assert.ok(beginning > 0, name);
    const end = isBusiness ? '</article>' : '</strong>';
    assert.ok(marketplace.slice(beginning, marketplace.indexOf(end, beginning)).includes('$' + price), name);
  }
  assert.match(returnPage, /name="referrer" content="no-referrer"/);
});

test('missing or ambiguous availability keeps checkout disabled while cart remains usable', async () => {
  for (const response of [[404, {}], [200, {enabled: 'true', availability: AVAILABLE.availability}], [200, {enabled: true}]]) {
    const env = ui({fetch: async () => response});
    await env.settle();
    await env.buttons.package0.click();
    assert.equal(env.ids.review.disabled, true);
    assert.deepEqual(env.get(cartKey), ['package0']);
    assert.match(env.ids['checkout-note'].textContent, /Cart preview only/);
  }
});

test('desktop one-time plus monthly selection uses only IDs and redirects to test Stripe', async () => {
  const env = ui({fetch: async url => url.endsWith('availability') ? [200, AVAILABLE] : [200, {url: HOSTED_URL}]});
  await env.settle();
  await env.buttons.store1.click();
  await env.buttons.plan0.click();
  assert.match(env.ids.totals.textContent, /\$4,000.*\$79/);
  assert.equal(env.ids.cart.scrollOptions, undefined);
  await env.ids.review.click();
  const body = JSON.parse(env.requests.at(-1).options.body);
  assert.deepEqual(Object.keys(body).sort(), ['attemptId', 'items']);
  assert.deepEqual(body.items, ['store1', 'plan0']);
  assert.match(body.attemptId, /^[\da-f-]{36}$/);
  assert.deepEqual(env.navigations, [HOSTED_URL]);
  assert.equal(env.get(sessionsKey)[sessionId], 'store1,plan0');
});

test('mobile/reduced-motion cart replaces selections per group while preserving the other group', async () => {
  const env = ui({touch: true, initial: {[cartKey]: ['package0', 'bad', 'package1', 'plan0', 'plan1']}});
  await env.settle();
  assert.deepEqual(env.get(cartKey), ['package1', 'plan1']);
  await env.buttons.store2.click();
  await env.buttons.plan2.click();
  assert.equal(env.ids.cart.scrollOptions, undefined);
  assert.deepEqual(env.get(cartKey), ['store2', 'plan2']);
  assert.match(env.ids.totals.textContent, /\$4,000.*\$129/);
});

test('add-ons allow acquisition but block unconfirmed package and plan combinations', async () => {
  const fixtures = {
    futureA: {name: 'Mock paid extra A', price: 25.45, group: 'addon'},
    futureB: {name: 'Mock paid extra B', price: 50, kind: 'addon'},
    futureC: {name: 'Mock inquiry only', price: 300, group: 'consultation'},
    futureD: {name: 'Mock unsupported recurring extra', price: 9, group: 'addon', monthly: true},
  };
  const env = ui({fixtures, touch: true, initial: {[cartKey]: ['futureC', 'futureD']},
    fetch: async url => url.endsWith('availability') ? [200, AVAILABLE] : [200, {url: HOSTED_URL}]});
  await env.settle();
  assert.deepEqual(env.get(cartKey), []);
  await env.buttons.futureC.click();
  assert.equal(env.buttons.futureC.disabled, true);
  await env.buttons.futureB.click();
  await env.buttons.futureA.click();
  await env.buttons.futureA.click();
  await env.buttons.store1.click();
  await env.buttons.package0.click();
  await env.buttons.plan2.click();
  assert.match(env.ids.totals.textContent, /\$4,075\.45.*\$0/);
  assert.match(env.ids['checkout-status'].textContent, /scope review/);
  assert.deepEqual(env.get(cartKey), ['store1', 'futureA', 'futureB']);
  await env.ids.review.click();
  assert.deepEqual(JSON.parse(env.requests.at(-1).options.body).items, ['store1', 'futureA', 'futureB']);
});

test('future extras require distinct IDs, cap at eight, and can be checked out separately', async () => {
  const fixtures = Object.fromEntries(Array.from({length: 9}, (_, i) => [`extra${i}`, {name: `Mock extra ${i}`, price: 50, group: 'addon'}]));
  const firstEight = Object.keys(fixtures).slice(0, 8);
  const env = ui({fixtures, initial: {[cartKey]: [...firstEight, 'extra0', 'extra8']},
    fetch: async url => url.endsWith('availability') ? [200, AVAILABLE] : [200, {url: HOSTED_URL}]});
  await env.settle();
  await env.buttons.extra8.click();
  assert.match(env.ids['checkout-status'].textContent, /up to eight extras/);
  assert.deepEqual(env.get(cartKey), firstEight);
  await env.ids.review.click();
  assert.deepEqual(JSON.parse(env.requests.at(-1).options.body).items, firstEight);
});

test('a future combined statement displays all paid checkout items but never consultation', async () => {
  const fixtures = {extra: {name: 'Mock paid extra', price: 25, group: 'addon'},
    inquiry: {name: 'Mock free inquiry', group: 'consultation'}};
  const ids = ['store1', 'plan0', 'extra'];
  const env = ui({which: 'return', query: '?session_id=' + sessionId, fixtures,
    initial: {[cartKey]: ids, [sessionsKey]: {[sessionId]: ids.join(',')}},
    fetch: async () => [200, {state: 'confirmed', itemNames: ['Eloveya', 'Business Navigator', 'Mock paid extra', 'Mock free inquiry']}]});
  await env.settle();
  assert.deepEqual(env.ids['confirmation-items'].children.map(li => li.textContent), ['Eloveya', 'Business Navigator', 'Mock paid extra']);
  assert.deepEqual(env.get(cartKey), []);
});

test('network error, deceptive redirect, and a live Stripe session all fail closed and retain same retry ID', async () => {
  let post = 0;
  const env = ui({
    initial: {[cartKey]: ['package2']},
    fetch: async url => {
      if (url.endsWith('availability')) return [200, AVAILABLE];
      if (++post === 1) throw new TypeError('network');
      if (post === 2) return [200, {url: 'https://checkout.stripe.com.example.test/c/pay/' + sessionId}];
      return [200, {url: 'https://checkout.stripe.com/c/pay/cs_live_ExampleSession100'}];
    },
  });
  await env.settle();
  await env.ids.review.click();
  await env.ids.review.click();
  await env.ids.review.click();
  const bodies = env.requests.filter(r => r.options.method === 'POST').map(r => JSON.parse(r.options.body));
  assert.equal(new Set(bodies.map(body => body.attemptId)).size, 1);
  assert.equal(env.navigations.length, 0);
  assert.deepEqual(env.get(cartKey), ['package2']);
  assert.match(env.ids['checkout-status'].textContent, /could not be opened/);
});

test('sold and reserved offers fail closed except a resumable known test attempt; cancel retains the cart', async () => {
  const reserved = {enabled: true, availability: {store1: 'held', store2: 'sold'}};
  const notMine = ui({initial: {[cartKey]: ['store1']}, fetch: async () => [200, reserved]});
  await notMine.settle();
  assert.equal(notMine.ids.review.disabled, true);
  assert.equal(notMine.buttons.store1.disabled, true);
  assert.equal(notMine.buttons.store2.disabled, true);

  const mine = ui({
    query: '?checkout=canceled', initial: {[cartKey]: ['store1'], [attemptsKey]: {store1: randomUUID()}},
    fetch: async () => [200, reserved],
  });
  await mine.settle();
  assert.equal(mine.ids.review.disabled, false);
  assert.equal(mine.ids.review.textContent, 'Resume sandbox checkout');
  assert.deepEqual(mine.get(cartKey), ['store1']);
  assert.match(mine.ids['checkout-status'].textContent, /reservation can remain until the Stripe session expires/);
});

test('pending status keeps cart, confirmation clears exact matched cart and renders only known names', async () => {
  let checks = 0;
  const env = ui({
    which: 'return', query: '?session_id=' + sessionId,
    initial: {[cartKey]: ['store1'], [sessionsKey]: {[sessionId]: 'store1'}},
    fetch: async () => ++checks === 1 ? [200, {state: 'awaiting_confirmation'}] :
      [200, {state: 'confirmed', itemNames: ['Eloveya', '<unexpected item>']}],
  });
  await env.settle();
  assert.match(env.ids['checkout-result'].textContent, /Waiting/);
  assert.deepEqual(env.get(cartKey), ['store1']);
  await env.runPoll();
  assert.equal(env.ids['checkout-result'].textContent, 'Sandbox payment confirmed');
  assert.deepEqual(env.ids['confirmation-items'].children.map(li => li.textContent), ['Eloveya']);
  assert.deepEqual(env.get(cartKey), []);
});

test('invalid and expired session do not clear chosen products; expiration retires that attempt', async () => {
  const invalid = ui({which: 'return', query: '?session_id=cs_live_nope'});
  await invalid.settle();
  assert.equal(invalid.requests.length, 0);

  const env = ui({
    which: 'return', query: '?session_id=' + sessionId,
    initial: {[cartKey]: ['plan0'], [sessionsKey]: {[sessionId]: 'plan0'}, [attemptsKey]: {plan0: randomUUID()}},
    fetch: async () => [200, {state: 'expired'}],
  });
  await env.settle();
  assert.match(env.ids['checkout-result'].textContent, /expired/);
  assert.deepEqual(env.get(cartKey), ['plan0']);
  assert.deepEqual(env.get(attemptsKey), {});
  assert.deepEqual(env.get(sessionsKey), {});
});

test('verified terminal expiry allows a new explicit retry without clearing the cart', async () => {
  let post = 0;
  const env = ui({
    initial: {[cartKey]: ['store2']},
    fetch: async url => url.endsWith('availability') ? [200, AVAILABLE] :
      (++post === 1 ? [410, {state: 'expired'}] : [200, {url: HOSTED_URL}]),
  });
  await env.settle();
  await env.ids.review.click();
  assert.equal(env.navigations.length, 0);
  assert.match(env.ids['checkout-status'].textContent, /session expired/);
  assert.deepEqual(env.get(cartKey), ['store2']);
  await env.ids.review.click();
  const bodies = env.requests.filter(r => r.options.method === 'POST').map(r => JSON.parse(r.options.body));
  assert.equal(new Set(bodies.map(body => body.attemptId)).size, 2);
  assert.deepEqual(env.navigations, [HOSTED_URL]);
});
