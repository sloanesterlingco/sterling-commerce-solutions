'use strict';
const { approvedPriceIds } = require('../lib/marketplace-catalog.cjs');
const { assertPreviewEnabled, getSandboxStripe, trustedOrigin, response } = require('../lib/marketplace-stripe.cjs');
const records = require('../lib/marketplace-store.cjs');

function createAvailabilityHandler({
  gate = assertPreviewEnabled, getStripe = getSandboxStripe,
  getStore = records.getMarketplaceStore, origin = trustedOrigin, prices = approvedPriceIds
} = {}) {
  return async function availability(req, res) {
    if (req.method !== 'GET') {
      res.setHeader('Allow','GET');
      return response(res,405,{ error:'Method not allowed.' });
    }
    try { gate(); origin(); getStripe(); prices(); }
    catch { return response(res,200,{ enabled:false }); }
    try {
      const store = getStore();
      if (!(await store.acceptsNewCheckout())) return response(res,200,{ enabled:false });
      return response(res,200,{ enabled:true, availability: await store.getAvailability() });
    }
    catch { return response(res,503,{ enabled:false }); }
  };
}
module.exports = createAvailabilityHandler();
module.exports.createAvailabilityHandler = createAvailabilityHandler;
