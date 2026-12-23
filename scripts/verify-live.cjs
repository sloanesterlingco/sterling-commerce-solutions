'use strict';
const {ORIGIN,verifyPrice,canSell}=require('../lib/commerce-live.cjs');
const {clients}=require('../lib/commerce-store.cjs');
function validEndpoint(endpoint,id){
  const events=['checkout.session.completed','checkout.session.async_payment_succeeded','invoice.payment_succeeded'];
  return endpoint.id===id && endpoint.livemode===true && endpoint.status==='enabled' &&
    endpoint.url===ORIGIN+'/api/commerce-webhook' && endpoint.enabled_events?.length===3 &&
    events.every(event=>endpoint.enabled_events.includes(event));
}
async function check(){
  let step='locked production configuration';
  try{
    const env=process.env, id=env.SCS_LIVE_WEBHOOK_ID;
    if(env.SCS_LIVE_CHECKOUT!=='0'||canSell({...env,SCS_LIVE_CHECKOUT:'1'})||!/^we_[a-zA-Z0-9]{8,}$/.test(id))throw Error();
    const {stripe,store,c}=clients();
    step='explicit database pause';
    if(!await store.explicitlyPaused())throw Error();
    step='merchant and one-time price';
    await verifyPrice(stripe,c);
    step='webhook destination and event selection';
    if(!validEndpoint(await stripe.webhookEndpoints.retrieve(id),id))throw Error();
    console.log('Read-only checks passed. Sales locked. Signed delivery still requires separate verification.');
  }catch{
    console.error('Verification incomplete at '+step+'. Keep checkout disabled.');
    process.exitCode=1;
  }
}
if(require.main===module)check();
module.exports={validEndpoint};
