'use strict';
const catalog=new Map([
 ['prod_VrbttOssgFSPHu',['Designer Storefront',99500]],
 ['prod_VrbskXlVer7T27',['Supplier and Profitability Audit',39900]],
 ['prod_VrbtpkTXCk9Krn',['Complete Store Launch Readiness',99500]],
 ['prod_VrbsVlJv9dHG8c',['AI-Built Store Repair',49900]],
 ['prod_Vrbs6XrHxmpOrE',['Shopify Store Health Check',19900]],
 ['prod_Vrbs5PDnvdz5Kd',['Merchant Center Diagnostic',29900]]
]);
function invoiceOrder(inv,id){
 if(inv.id!==id||inv.object!=='invoice'||inv.livemode!==false)throw Error('Invoice mismatch');
 if(inv.billing_reason!=='manual'||inv.collection_method!=='send_invoice')return null;
 if(inv.status!=='paid'||inv.currency!=='usd'||inv.amount_remaining!==0||
    inv.amount_paid!==inv.total||inv.subtotal!==inv.total||inv.lines?.has_more!==false||
    !inv.lines.data.length||!/^cus_[a-zA-Z0-9]+$/.test(inv.customer))throw Error('Review invoice');
 const seen=new Set(),items=[];
 let total=0;
 for(const line of inv.lines.data){
  const product=line.pricing?.price_details?.product,service=catalog.get(product);
  if(!service||seen.has(product)||line.quantity!==1||line.currency!=='usd'||line.amount!==service[1])
    throw Error('Review invoice lines');
  seen.add(product);
  items.push({product,name:service[0],amount:service[1]});
  total+=service[1];
 }
 if(total!==inv.total)throw Error('Total mismatch');
 return {invoice:id,customer:inv.customer,currency:'usd',amount:total,items};
}
module.exports={invoiceOrder};
