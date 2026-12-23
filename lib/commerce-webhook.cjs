'use strict';
const {MARKER,SESSION,UUID}=require('./commerce-live.cjs');
const events=new Set(['checkout.session.completed','checkout.session.async_payment_succeeded']);
const WEBHOOK_MAX = 256 * 1024;
function reply(status, body, extra = {}) {
  return Response.json(body, {status, headers:{'Cache-Control':'no-store', ...extra}});
}
async function readRawBody(request) {
  const declared = request.headers.get('content-length');
  if (declared != null && (!/^\d+$/.test(declared) || Number(declared) > WEBHOOK_MAX)) {
    throw new RangeError('Oversized webhook');
  }
  if (!request.body) return Buffer.alloc(0);
  const stream = request.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const {value, done} = await stream.read();
      if (done) break;
      size += value.byteLength;
      if (size > WEBHOOK_MAX) {
        await stream.cancel().catch(()=>{});
        throw new RangeError('Oversized webhook');
      }
      chunks.push(Buffer.from(value));
    }
  } finally { stream.releaseLock(); }
  return Buffer.concat(chunks,size);
}

// The release flag only blocks new sales. Pausing must never lose a paid order.
async function handle(request,getClients) {
  if(request.method!=='POST')return reply(405,{error:'POST required'});
  const signature=request.headers.get('stripe-signature');
  if(!signature||signature.length>2048)return reply(400,{error:'Signature required'});
  let deps;
  try{deps=getClients();}catch{return reply(503,{error:'Unavailable'});}
  const {stripe,store,c}=deps;
  let event;
  try{event=stripe.webhooks.constructEvent(await readRawBody(request),signature,c.secret);}
  catch{return reply(400,{error:'Invalid notification'});}
  if(event?.livemode!==true||!/^evt_[a-zA-Z0-9]{6,170}$/.test(event.id)||
     (event.account&&event.account!==c.account))return reply(400,{error:'Invalid source'});
  const obj=event.data?.object;
  if(event.type==='invoice.payment_succeeded'){
    if(obj?.object!=='invoice'||obj.livemode!==true||!/^in_[A-Za-z0-9]{6,120}$/.test(obj.id))
      return reply(400,{error:'Invalid invoice'});
    try{
      const invoice=await stripe.invoices.retrieve(obj.id);
      // A retrieved invoice can contain just the first ten lines. Verify the full set.
      if(invoice.lines?.has_more===true&&invoice.collection_method==='send_invoice'&&invoice.billing_reason==='manual'){
        invoice.lines=await stripe.invoices.listLineItems(obj.id,{limit:100});
      }
      const order=require('./invoice-order.cjs').invoiceOrder(invoice,obj.id);
      if(!order)return reply(200,{ignored:true});
      return reply(200,{status:await store.settleInvoice(event,order)});
    }catch{return reply(503,{error:'Invoice reconciliation required'});}
  }
  if(!events.has(event.type)||![MARKER,require('./storefront.cjs').marker].includes(obj?.metadata?.scs_marketplace))return reply(200,{ignored:true});
  if(obj.object!=='checkout.session'||!SESSION.test(obj.id)||obj.livemode!==true||
     !UUID.test(obj.client_reference_id)||obj.metadata.attempt_id!==obj.client_reference_id)
    return reply(400,{error:'Invalid checkout'});
  try{
    const s=await stripe.checkout.sessions.retrieve(obj.id,{expand:['line_items','payment_intent']});
    if(s.metadata?.scs_marketplace!==obj.metadata.scs_marketplace||s.id!==obj.id||s.client_reference_id!==obj.client_reference_id||s.livemode!==true)throw Error();
    if(s.payment_status==='unpaid'&&event.type==='checkout.session.completed'&&obj.payment_status!=='paid')
      return reply(200,{pending:true});
    const status=await store.settle(event,s);
    return reply(200,{status});
  }catch{return reply(503,{error:'Reconciliation required'});}
}
module.exports={handle};
