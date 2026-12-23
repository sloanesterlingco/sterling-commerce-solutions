'use strict';
const catalog=new Map([
 ["prod_VrgUhotDdy0nTe", ["Shopify setup", 14900]],
 ["prod_VrgU0tQNICYFf9", ["Logo and branding", 9900]],
 ["prod_VrgUy7dRZjJ86C", ["Five product listings", 4900]],
 ["prod_VrgULr5c4qW99F", ["Fulfillment provider integration", 9900]],
 ["prod_VrgVzMfqYBxWOw", ["Ten product listings", 8900]],
 ["prod_VrgV8HGnOlOcuZ", ["25 product listings", 19900]],
 ["prod_VrgVweA93gF59B", ["Supplier research and integration", 14900]],
 ["prod_VrgVvXUSrQqEUE", ["Product profitability review", 9900]],
 ["prod_VrgWjZi7vDRDhW", ["Connect my existing domain", 2900]],
 ["prod_VrgWOv03JNx9xU", ["Help me find and connect a domain", 4900]],
 ["prod_VrgW6yxQDWrL8X", ["Business email setup", 4900]],
 ["prod_VrgWRxecGzq2E5", ["Google Search campaign setup", 19900]],
 ["prod_VrgWWrnWLGcAim", ["Google Analytics 4", 7900]],
 ["prod_VrgXUOtgDRwCDi", ["Google Tag Manager", 7900]],
 ["prod_VrgXc3ziKAjK7Y", ["Conversion tracking", 14900]],
 ["prod_VrgXFB3HeBKgc2", ["Microsoft Clarity setup", 4900]],
 ["prod_VrgXFa4ISFbfNU", ["Conversion rate analysis", 19900]],
 ["prod_VrgXZ0q5Mu6GeM", ["AfterSell integration", 9900]],
 ["prod_VrgY6xReXpnTMh", ["Email marketing integration", 9900]],
 ["prod_VrgYlwk42i2Rap", ["Abandoned checkout automation", 7900]],
 ["prod_VrgYofOo43BTEP", ["AI shopping assistant setup", 29900]],
 ["prod_VrgZEHuMyaY23A", ["Eloveya — business acquisition", 199500]],
 ["prod_VrgZGJqe8FLDFP", ["Crown Paw & Feather — business acquisition", 199500]],
 ["prod_Vrga0q13WYhX8M", ["Sterling Hat Co. — business acquisition", 2490000]],
 ["prod_Vrg7ekKpXHc0Bg", ["One standard Shopify change", 7500]],
 ["prod_Vrg7I37UhdN0B1", ["Full launch 4 of 4 — Tracking and launch", 150000]],
 ["prod_Vrg76wtLdPNsIW", ["Full launch 3 of 4 — Products and fulfillment", 150000]],
 ["prod_Vrg7yCiN4HXJrI", ["Full launch 2 of 4 — Storefront and branding", 150000]],
 ["prod_Vrg7vh6CtaYxMY", ["Full launch 1 of 4 — Business planning", 49500]],
 ["prod_Vrg7SwZLWfHuDi", ["New Shopify store creation and ownership transfer", 4900]],
 ["prod_Vrg6GBJvf9qgNW", ["Shopify storefront design", 49900]],
 ['prod_VrQCsHaKoJCQfO',['Designer Storefront',99500]],
 ['prod_VrQCt8A24JZRqX',['Supplier and Profitability Audit',39900]],
 ['prod_VrQCsSEEWa62Oq',['Complete Store Launch Readiness',99500]],
 ['prod_VrQCZgGPUMcZwk',['AI-Built Store Repair',49900]],
 ['prod_VrQBOeTypPOehS',['Shopify Store Health Check',19900]],
 ['prod_VrQBA1DNk12VaL',['Merchant Center Diagnostic',29900]]
]);
function invoiceOrder(inv,id){
 if(inv.id!==id||inv.object!=='invoice'||inv.livemode!==true)throw Error('Invoice mismatch');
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
