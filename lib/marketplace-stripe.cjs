'use strict';

function assertPreviewEnabled(env = process.env) {
  if (env.VERCEL_PROJECT_ID !== 'prj_1rUl3MC04pg3TF88YhCHlYRu275M' || env.MARKETPLACE_SERVICE_PILOT !== '1' || env.VERCEL_ENV !== 'preview' || env.MARKETPLACE_SANDBOX_CHECKOUT !== '1')
    throw Object.assign(new Error('Sandbox checkout unavailable'), { code: 'preview_disabled' });
}
function getSandboxStripe(env = process.env) {
  assertPreviewEnabled(env);
  const key = env.MARKETPLACE_STRIPE_SECRET_KEY || '';
  if (!/^(?:sk|rk)_test_[A-Za-z0-9]{15,}$/.test(key)) throw new Error('sandbox_key_required');
  if (!/^whsec_[A-Za-z0-9_-]{10,250}$/.test(env.MARKETPLACE_STRIPE_WEBHOOK_SECRET || ''))
    throw new Error('sandbox_webhook_required');
  const Stripe = require('stripe');
  return new Stripe(key, { maxNetworkRetries: 2, timeout: 12_000, appInfo: { name: 'SCS Marketplace Sandbox' } });
}
function trustedOrigin(env = process.env) {
  const host = env.VERCEL_URL || '';
  if (/^[a-z0-9][a-z0-9-]{0,150}\.vercel\.app$/i.test(host)) return 'https://' + host.toLowerCase();
  if (env.VERCEL !== '1' && env.MARKETPLACE_LOCAL_EMULATOR === '1' &&
      /^http:\/\/(?:localhost|127\.0\.0\.1):[0-9]{1,5}$/.test(env.MARKETPLACE_LOCAL_ORIGIN || ''))
    return env.MARKETPLACE_LOCAL_ORIGIN;
  throw new Error('preview_origin_required');
}
function response(res, status, data) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(status).json(data);
}
module.exports = { assertPreviewEnabled, getSandboxStripe, trustedOrigin, response };
