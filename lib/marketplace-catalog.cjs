'use strict';

const entries = Object.freeze({
  store1: Object.freeze({ name: 'Eloveya', unitAmount: 400000, recurring: false, unique: true }),
  store2: Object.freeze({ name: 'Crown Paw & Feather', unitAmount: 400000, recurring: false, unique: true }),
  package0: Object.freeze({ name: 'Business Launch', unitAmount: 300000, recurring: false }),
  package1: Object.freeze({ name: 'Business Accelerator', unitAmount: 400000, recurring: false }),
  package2: Object.freeze({ name: 'Commerce Concierge', unitAmount: 700000, recurring: false }),
  plan0: Object.freeze({ name: 'Business Navigator', unitAmount: 7900, recurring: true }),
  plan1: Object.freeze({ name: 'Business Intelligence', unitAmount: 9900, recurring: true }),
  plan2: Object.freeze({ name: 'Business Concierge', unitAmount: 12900, recurring: true }),
});
const SKU = Object.keys(entries);
const currency = 'usd';
const attemptPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const sessionPattern = /^cs_test_[a-zA-Z0-9_]{8,180}$/;

function parseCart(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(k => !['items', 'attemptId'].includes(k)) ||
      typeof body.attemptId !== 'string' || !attemptPattern.test(body.attemptId) ||
      !Array.isArray(body.items) || body.items.length < 1 || body.items.length > 2 ||
      new Set(body.items).size !== body.items.length ||
      body.items.some(id => typeof id !== 'string' || !Object.hasOwn(entries, id))) return null;
  const ids = [...body.items].sort();
  const planCount = ids.filter(id => entries[id].recurring).length;
  if (planCount > 1 || ids.length - planCount > 1) return null;
  return { ids, attemptId: body.attemptId.toLowerCase(), sku: ids.find(id => entries[id].unique) || null,
    mode: planCount ? 'subscription' : 'payment', currency };
}

function approvedPriceIds(env = process.env) {
  let ids;
  try { ids = JSON.parse(env.MARKETPLACE_STRIPE_PRICE_IDS || ''); } catch { throw new Error('price_configuration'); }
  if (!ids || typeof ids !== 'object' || Array.isArray(ids) ||
      Object.keys(ids).length !== SKU.length ||
      SKU.some(id => typeof ids[id] !== 'string' || !/^price_[A-Za-z0-9]{8,120}$/.test(ids[id])) ||
      new Set(Object.values(ids)).size !== SKU.length) throw new Error('price_configuration');
  return ids;
}

async function resolvePrices(stripe, ids, mapping) {
  return Promise.all(ids.map(async id => {
    const expected = entries[id], priceId = mapping[id];
    const price = await stripe.prices.retrieve(priceId);
    const validRecurring = expected.recurring
      ? price.type === 'recurring' && price.recurring?.interval === 'month' &&
        price.recurring?.interval_count === 1 && price.recurring?.usage_type === 'licensed'
      : price.type === 'one_time' && !price.recurring;
    if (price.id !== priceId || price.livemode !== false || price.active !== true ||
        price.currency !== currency || price.unit_amount !== expected.unitAmount ||
        price.billing_scheme !== 'per_unit' || !validRecurring) throw new Error('price_configuration');
    return { id, priceId, unitAmount: expected.unitAmount, recurring: expected.recurring };
  }));
}
module.exports = { entries, parseCart, approvedPriceIds, resolvePrices, sessionPattern };
