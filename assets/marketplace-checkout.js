'use strict';

// Display prices only. The server independently maps these catalog IDs to Stripe prices.
// Add-on display prices mirror the approved server catalog. Consultation items never enter the cart.
const catalog = Object.freeze({
  store1: {name: 'Eloveya', price: 4000, monthly: false},
  store2: {name: 'Crown Paw & Feather', price: 4000, monthly: false},
  package0: {name: 'Business Launch', price: 3000, monthly: false},
  package1: {name: 'Business Accelerator', price: 4000, monthly: false},
  package2: {name: 'Commerce Concierge', price: 7000, monthly: false},
  plan0: {name: 'Business Navigator', price: 79, monthly: true},
  plan1: {name: 'Business Intelligence', price: 99, monthly: true},
  plan2: {name: 'Business Concierge', price: 129, monthly: true},
  addon_llc: {"name": "LLC registration assistance", "price": 149, "monthly": false, "group": "addon"},
  addon_ein: {"name": "EIN application assistance", "price": 49, "monthly": false, "group": "addon"},
  addon_sales_tax: {"name": "Sales tax registration assistance", "price": 149, "monthly": false, "group": "addon"},
  addon_domain: {"name": "Domain registration and configuration", "price": 99, "monthly": false, "group": "addon"},
  addon_email: {"name": "Professional business email setup", "price": 99, "monthly": false, "group": "addon"},
  addon_logo: {"name": "Custom logo and branding", "price": 249, "monthly": false, "group": "addon"},
  addon_sourcing: {"name": "Product research and supplier sourcing", "price": 299, "monthly": false, "group": "addon"},
  addon_merchant_center: {"name": "Google Merchant Center setup and compliance assistance", "price": 249, "monthly": false, "group": "addon"},
  addon_google_ads: {"name": "Google Ads campaign setup", "price": 299, "monthly": false, "group": "addon"},
  addon_meta_ads: {"name": "Meta Ads campaign setup", "price": 299, "monthly": false, "group": "addon"},
  addon_microsoft_ads: {"name": "Microsoft Ads campaign setup", "price": 199, "monthly": false, "group": "addon"},
  addon_conversion_audit: {"name": "Website conversion audit", "price": 199, "monthly": false, "group": "addon"},
  addon_clarity: {"name": "Microsoft Clarity and analytics setup", "price": 149, "monthly": false, "group": "addon"},
  addon_cro_audit: {"name": "Comprehensive CRO audit and action plan", "price": 399, "monthly": false, "group": "addon"},
  addon_ai_concierge: {"name": "AI shopping concierge integration", "price": 499, "monthly": false, "group": "addon"},
  addon_va: {"name": "Virtual assistant recruitment assistance", "price": 299, "monthly": false, "group": "addon"},
});
const CART_KEY = 'scs-marketplace-cart';
const ATTEMPTS_KEY = 'scs-marketplace-sandbox-attempts';
const SESSION_KEY = 'scs-marketplace-sandbox-sessions';
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const TEST_SESSION = /^cs_test_[A-Za-z0-9]+$/;
const PREBUILT = ['store1', 'store2'];
const MAX_ADDONS = 8;
const LEGACY_ADDON_IDS = ["addon_domain", "addon_llc", "addon_ein", "addon_sales_tax", "addon_email", "addon_logo", "addon_sourcing", "addon_merchant_center", "addon_google_ads", "addon_meta_ads", "addon_microsoft_ads", "addon_ai_concierge", "addon_va", "addon_conversion_audit", "addon_clarity", "addon_cro_audit"];
const MAX_CART_ITEMS = 2 + MAX_ADDONS;
const UNSCOPED_ADDON_PARENTS = ["package0", "package1", "package2", "plan0", "plan1", "plan2"];
// These are overlapping setup options, not promises of a new campaign or fresh account.
const TRANSFER_OVERLAP = ['addon_domain', 'addon_merchant_center', 'addon_google_ads'];
const TRANSFER_ITEMS = ['Shopify ownership and existing catalog', 'Existing domain transfer', 'Merchant Center and Google Ads account transfer assistance', 'Guided ownership handover'];
const CRO_OVERLAP = ['addon_conversion_audit', 'addon_cro_audit'];

function addOnConflict(items) {
  if (PREBUILT.some(id => items.includes(id)) && TRANSFER_OVERLAP.some(id => items.includes(id)))
    return 'Domain, Merchant Center and Google Ads setup overlap with transfer assistance. Remove those extras and ask us about any new setup you need.';
  const hasAddon = items.some(id => itemGroup(id) === 'addon');
  if (hasAddon && items.some(id => UNSCOPED_ADDON_PARENTS.includes(id)))
    return 'Package and subscription extras need a scope review. Remove those extras or purchase them separately after confirming they are not included.';
  if (CRO_OVERLAP.every(id => items.includes(id)))
    return 'Choose either the website conversion audit or the comprehensive CRO audit, not both.';
  return '';
}
const cartPage = document.getElementById('review');

function itemGroup(id) {
  if (typeof id !== 'string' || !Object.hasOwn(catalog, id)) return null;
  const item = catalog[id];
  const group = item.group ?? item.kind;
  if (group === 'consultation') return null;
  if (group === 'addon') return item.monthly ? null : 'addon';
  return item.monthly ? 'monthly' : 'one-time';
}

function normalizeCart(value) {
  if (!Array.isArray(value)) return [];
  let one, plan;
  const addons = new Set();
  for (const oldId of value) {
    const legacy = typeof oldId === 'string' && /^addon(\d{1,2})$/.exec(oldId);
    const id = legacy ? (LEGACY_ADDON_IDS[Number(legacy[1])] ?? oldId) : oldId;
    const group = itemGroup(id);
    if (group === 'monthly') plan = id;
    else if (group === 'one-time') one = id;
    else if (group === 'addon' && addons.size < MAX_ADDONS) addons.add(id);
  }
  return [one, plan, ...[...addons].sort()].filter(Boolean);
}

function cartID(items) {
  return normalizeCart(items).join(',');
}

function readMemory(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function writeMemory(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* In memory works for this tab. */ }
}

function safeRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function limitedAssign(key, name, value, current) {
  const next = Object.fromEntries(Object.entries(current).filter(([old]) => old !== name).slice(-12));
  next[name] = value;
  writeMemory(key, next);
  return next;
}

async function api(path, options = {}) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(path, {
      mode: 'same-origin',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {Accept: 'application/json', ...options.headers},
      ...Object.fromEntries(Object.entries(options).filter(([key]) => key !== 'headers')),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    return {ok: response.ok, status: response.status, data: safeRecord(data)};
  } finally {
    window.clearTimeout(timeout);
  }
}

function stripeDestination(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.host === 'checkout.stripe.com' &&
      !url.username && !url.password && /^\/(?:c|g)\/pay\/cs_test_[A-Za-z0-9]+$/.test(url.pathname) ? url : null;
  } catch {
    return null;
  }
}

if (cartPage) initCart();
else if (document.getElementById('checkout-result')) initReturn();

function initCart() {
  const review = cartPage;
  const status = document.getElementById('checkout-status');
  const note = document.getElementById('checkout-note');
  const list = document.getElementById('items');
  const total = document.getElementById('totals');
  const addonSummary = document.getElementById('addon-summary');
  const investmentOnce = document.getElementById('investment-once');
  const investmentMonthly = document.getElementById('investment-monthly');
  const investmentInitial = document.getElementById('investment-initial');
  const included = document.getElementById('included-services');
  const mobileTotal = document.getElementById('mobile-total');
  const mobileCount = document.getElementById('mobile-count');
  const drawer = document.getElementById('cart-drawer-toggle');
  const drawerClose = document.getElementById('cart-drawer-close');
  const cartTitle = document.getElementById('cart-title');
  function setDrawer(open) {
    if (!drawer) return;
    drawer.setAttribute('aria-expanded', String(open));
    if (open) cartTitle?.focus();
    else {
      if (location.hash === '#cart') history.replaceState(null, '', location.pathname + location.search);
      drawer.focus();
    }
  }
  if (drawer) drawer.addEventListener('click', () => setDrawer(drawer.getAttribute('aria-expanded') !== 'true'));
  for (const link of document.querySelectorAll('[data-investment-open]')) {
    link.addEventListener('click', event => {
      if (drawer?.getClientRects().length) { event.preventDefault(); setDrawer(true); }
    });
  }
  if (drawerClose) drawerClose.addEventListener('click', () => setDrawer(false));
  if (drawer) window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && drawer.getAttribute('aria-expanded') === 'true') setDrawer(false);
  });
  const buttons = [...document.querySelectorAll('[data-select]')];
  let selected = normalizeCart(readMemory(CART_KEY));
  let attempts = safeRecord(readMemory(ATTEMPTS_KEY));
  let sessions = safeRecord(readMemory(SESSION_KEY));
  let availability = {}, enabled = false, loading = true, busy = false, availabilityCheck = 0;
  const money = price => price.toLocaleString('en-US', {
    style: 'currency', currency: 'USD', maximumFractionDigits: 2,
    minimumFractionDigits: Number.isInteger(price) ? 0 : 2,
  });

  if (new URLSearchParams(location.search).get('checkout') === 'canceled') {
    status.textContent = 'You left checkout before confirmation. Your cart is still here. An unpaid storefront reservation can remain until the Stripe session expires.';
    document.getElementById('cart').scrollIntoView();
  }

  function canResume(store) {
    return availability[store] === 'held' && UUID.test(attempts[cartID(selected)] || '');
  }

  function selectionAllowed(id) {
    return itemGroup(id) !== null && (!PREBUILT.includes(id) || !enabled || availability[id] === 'available' ||
      (selected.includes(id) && canResume(id)));
  }

  function render() {
    list.replaceChildren();
    let once = 0, monthly = 0;
    for (const id of selected) {
      const item = catalog[id];
      if (item.monthly) monthly += item.price;
      else once += item.price;
      const li = document.createElement('li');
      li.textContent = item.name + ' — ' + money(item.price) + (item.monthly ? '/month' : '');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', 'Remove ' + item.name);
      remove.disabled = busy;
      remove.addEventListener('click', () => {
        selected = selected.filter(value => value !== id);
        status.textContent = '';
        render();
      });
      li.append(remove);
      list.append(li);
    }
    if (!selected.length) {
      const li = document.createElement('li');
      li.textContent = 'Your cart is empty.';
      list.append(li);
    }
    total.textContent = 'One-time subtotal: ' + money(once) + ' · Monthly subtotal: ' + money(monthly);
    if (investmentOnce) investmentOnce.textContent = money(once);
    if (investmentMonthly) investmentMonthly.textContent = money(monthly) + '/mo';
    if (investmentInitial) investmentInitial.textContent = money(once + monthly);
    if (mobileTotal) mobileTotal.textContent = money(once + monthly);
    if (mobileCount) mobileCount.textContent = selected.length === 1 ? '1 item' : selected.length + ' items';
    if (included) {
      included.replaceChildren();
      const covered = PREBUILT.some(id => selected.includes(id)) ? TRANSFER_ITEMS : [];
      const pending = selected.some(id => UNSCOPED_ADDON_PARENTS.includes(id));
      if (covered.length || pending) {
        const heading = document.createElement('strong');
        heading.textContent = 'Included services';
        included.append(heading);
        if (covered.length) {
          const breakdown = document.createElement('ul');
          for (const service of covered) {
            const line = document.createElement('li');
            line.textContent = service;
            breakdown.append(line);
          }
          included.append(breakdown);
        }
        if (pending) {
          const message = document.createElement('p');
          message.textContent = 'Package or membership inclusions are awaiting final scope confirmation. Extras cannot be purchased in the same cart yet.';
          included.append(message);
        }
      }
      included.hidden = !(covered.length || pending);
    }
    writeMemory(CART_KEY, selected);
    if (addonSummary) {
      const extras = selected.filter(id => itemGroup(id) === 'addon');
      addonSummary.textContent = extras.length + ' services selected · ' + money(extras.reduce((n,id) => n + catalog[id].price, 0));
    }

    for (const button of buttons) {
      const id = button.dataset.select;
      button.disabled = busy || !selectionAllowed(id);
      if (button.type === 'checkbox') button.checked = selected.includes(id);
      if (!PREBUILT.includes(id)) continue;
      const hint = document.getElementById(id + '-availability');
      const state = availability[id];
      hint.textContent = enabled && state === 'sold' ? 'This storefront has been sold.' :
        enabled && state === 'held' && !canResume(id) ? 'Temporarily reserved. Check again later.' :
        enabled && state !== 'available' && !canResume(id) ? 'Availability not confirmed.' : '';
      hint.hidden = !hint.textContent;
    }

    const unavailable = selected.some(id => !selectionAllowed(id));
    const conflict = addOnConflict(selected);
    if (conflict) status.textContent = conflict;
    const resume = selected.some(id => PREBUILT.includes(id) && canResume(id));
    review.disabled = !enabled || !selected.length || unavailable || !!conflict || busy;
    review.textContent = busy ? 'Opening checkout…' :
      loading ? 'Checking checkout availability…' :
      enabled ? (resume ? 'Resume sandbox checkout' : 'Continue to sandbox checkout') : 'Checkout not yet available';
    note.textContent = enabled
      ? 'Stripe sandbox. No real payments or subscriptions are created. Use only Stripe test card details.'
      : 'Cart preview only. No payments are collected. Checkout will be enabled after catalog-specific sandbox testing and scope approval.';
  }

  async function checkAvailability() {
    const current = ++availabilityCheck;
    try {
      const {ok, data} = await api('/api/marketplace-availability');
      if (current !== availabilityCheck) return;
      const raw = safeRecord(data.availability);
      enabled = ok && data.enabled === true && PREBUILT.every(id =>
        ['available', 'held', 'sold'].includes(raw[id]));
      availability = enabled ? raw : {};
    } catch {
      if (current !== availabilityCheck) return;
      enabled = false;
      availability = {};
    } finally {
      if (current === availabilityCheck) {
        loading = false;
        render();
      }
    }
  }

  for (const button of buttons) {
    const isCheckbox = button.type === 'checkbox';
    button.addEventListener(isCheckbox ? 'change' : 'click', () => {
      const id = button.dataset.select;
      if (busy || !selectionAllowed(id)) return;
      if (isCheckbox && !button.checked) {
        selected = selected.filter(value => value !== id); status.textContent = ''; render(); return;
      }
      if (itemGroup(id) === 'addon' && !selected.includes(id) &&
          selected.filter(value => itemGroup(value) === 'addon').length >= MAX_ADDONS) {
        if (isCheckbox) button.checked = false;
        status.textContent = 'You can add up to eight extras per checkout. Remove an extra to add another.';
        return;
      }
      const candidate = normalizeCart([...selected, id]);
      const conflict = addOnConflict(candidate);
      if (conflict) { if (isCheckbox) button.checked = selected.includes(id); status.textContent = conflict; return; }
      selected = candidate;
      status.textContent = catalog[id].name + ' is in your cart.';
      render();
      if (!drawer && !isCheckbox) document.getElementById('cart').scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    });
  }

  review.addEventListener('click', async () => {
    if (busy || review.disabled) return;
    const items = [...selected];
    const key = cartID(items);
    let attemptId = attempts[key];
    try {
      if (!UUID.test(attemptId || '')) {
        attemptId = crypto.randomUUID();
        attempts = limitedAssign(ATTEMPTS_KEY, key, attemptId, attempts);
      }
    } catch {
      status.textContent = 'A secure checkout could not be started in this browser. Your cart is unchanged.';
      return;
    }

    let redirecting = false;
    busy = true;
    status.textContent = '';
    render();
    try {
      const {ok, status: code, data} = await api('/api/marketplace-checkout', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({items, attemptId}),
      });
      const url = ok ? stripeDestination(data.url) : null;
      if (!url) {
        const expired = code === 410 && data.state === 'expired';
        if (expired) {
          delete attempts[key];
          writeMemory(ATTEMPTS_KEY, attempts);
        }
        status.textContent = expired
          ? 'This Stripe session expired. Your cart is unchanged; you can start a new checkout when available.'
          : code === 409 || code === 410
            ? 'Checkout is unavailable for this selection right now. Your cart has not changed.'
            : 'Secure checkout could not be opened. Your cart is unchanged; you can try again.';
        if (code === 409 || code === 410 || code === 503) await checkAvailability();
        return;
      }
      const session = TEST_SESSION.test(data.sessionId || '') ? data.sessionId :
        url.pathname.split('/').find(value => TEST_SESSION.test(value));
      if (session) sessions = limitedAssign(SESSION_KEY, session, key, sessions);
      window.location.assign(url.href);
      redirecting = true;
    } catch {
      status.textContent = 'Secure checkout could not be opened. Your cart is unchanged; you can try again.';
    } finally {
      if (!redirecting) {
        busy = false;
        render();
      }
    }
  });

  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      busy = false;
      selected = normalizeCart(readMemory(CART_KEY));
      attempts = safeRecord(readMemory(ATTEMPTS_KEY));
      sessions = safeRecord(readMemory(SESSION_KEY));
      render();
      checkAvailability();
    }
  });
  render();
  checkAvailability();
}

function initReturn() {
  const title = document.getElementById('checkout-result');
  const note = document.getElementById('checkout-detail');
  const check = document.getElementById('checkout-recheck');
  const itemList = document.getElementById('confirmation-items');
  const id = new URLSearchParams(location.search).get('session_id');
  let pollsLeft = 8;

  if (!TEST_SESSION.test(id || '')) {
    title.textContent = 'No sandbox session to check';
    note.textContent = 'Return to the marketplace to review your cart.';
    return;
  }

  function clearMatchingCart() {
    const sessions = safeRecord(readMemory(SESSION_KEY));
    const matching = sessions[id];
    if (typeof matching !== 'string' || !matching || matching !== cartID(readMemory(CART_KEY))) return;
    writeMemory(CART_KEY, []);
    delete sessions[id];
    writeMemory(SESSION_KEY, sessions);
    const attempts = safeRecord(readMemory(ATTEMPTS_KEY));
    delete attempts[matching];
    writeMemory(ATTEMPTS_KEY, attempts);
  }

  async function checkStatus() {
    check.disabled = true;
    check.hidden = true;
    const result = await api('/api/marketplace-status?session_id=' + encodeURIComponent(id))
      .catch(() => null);
    if (result?.ok && result.data.state === 'confirmed') {
      title.textContent = 'Sandbox payment confirmed';
      note.textContent = 'The test checkout is complete. Nothing was charged, transferred, or provisioned. For an actual purchase, we’ll contact you to arrange onboarding and agree any handover steps.';
      itemList.replaceChildren();
      if (Array.isArray(result.data.itemNames)) {
        const allowed = new Set(Object.keys(catalog).filter(itemGroup).map(id => catalog[id].name));
        for (const name of [...new Set(result.data.itemNames)].filter(name => allowed.has(name)).slice(0, MAX_CART_ITEMS)) {
          const li = document.createElement('li');
          li.textContent = name;
          itemList.append(li);
        }
      }
      clearMatchingCart();
      return;
    }

    if (result?.ok && result.data.state === 'expired') {
      title.textContent = 'Sandbox checkout expired';
      note.textContent = 'This session is closed. No payment was confirmed through it. Return to the marketplace to review your cart.';
      const sessions = safeRecord(readMemory(SESSION_KEY));
      if (sessions[id]) {
        const key = sessions[id];
        const attempts = safeRecord(readMemory(ATTEMPTS_KEY));
        delete sessions[id];
        delete attempts[key];
        writeMemory(SESSION_KEY, sessions);
        writeMemory(ATTEMPTS_KEY, attempts);
      }
      return;
    }

    title.textContent = result?.ok && result.data.state === 'awaiting_confirmation'
      ? 'Waiting for payment confirmation'
      : 'Payment status not available yet';
    note.textContent = 'Do not start another checkout while this session is awaiting confirmation. You can check this page again.';
    if (pollsLeft-- > 0 && result?.ok && result.data.state === 'awaiting_confirmation') {
      window.setTimeout(checkStatus, 3000);
      return;
    }
    check.hidden = false;
    check.disabled = false;
  }

  check.addEventListener('click', () => { pollsLeft = 3; checkStatus(); });
  checkStatus();
}
