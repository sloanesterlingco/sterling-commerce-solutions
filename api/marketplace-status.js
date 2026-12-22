'use strict';
const { entries, sessionPattern } = require('../lib/marketplace-catalog.cjs');
const { assertPreviewEnabled, response } = require('../lib/marketplace-stripe.cjs');
const records = require('../lib/marketplace-store.cjs');

function createStatusHandler({ gate=assertPreviewEnabled, getStore=records.getMarketplaceStore }={}) {
  return async function status(req,res) {
    if (req.method !== 'GET') {
      res.setHeader('Allow','GET');
      return response(res,405,{ error:'Method not allowed.' });
    }
    try { gate(); } catch { return response(res,503,{ error:'Sandbox checkout is not available.' }); }
    const id=req.query?.session_id;
    if (typeof id!=='string'||!sessionPattern.test(id))
      return response(res,400,{ error:'Invalid sandbox checkout reference.' });
    let order;
    try { order=await getStore().loadOrder(id); }
    catch { return response(res,503,{ error:'Could not check sandbox confirmation. Please retry.' }); }
    if (order?.status==='paid') {
      const itemNames=(order.itemIds||[]).filter(k=>Object.hasOwn(entries,k)).map(k=>entries[k].name);
      return response(res,200,{ state:'confirmed', itemNames });
    }
    if (order?.status==='expired'||order?.status==='failed')
      return response(res,200,{ state:'expired' });
    return response(res,200,{ state:'awaiting_confirmation' });
  };
}
module.exports = createStatusHandler();
module.exports.createStatusHandler = createStatusHandler;
