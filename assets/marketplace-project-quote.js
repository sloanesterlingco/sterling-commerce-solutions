'use strict';
(() => {
const tiers = {"design": {"name": "Designer Storefront", "price": 1995, "scope": ["Custom storefront design foundation", "Responsive website presentation", "Owner handoff"]}, "launch": {"name": "Commerce Launch", "price": 2995, "scope": ["Customized branded storefront", "Product, policy and checkout configuration", "Launch assistance"]}, "merchant": {"name": "Merchant Center Commerce", "price": 4995, "scope": ["Commerce Launch foundation", "Merchant Center preparation and eligibility review", "Defined verification assistance (not guaranteed)"]}, "premium": {"name": "AI Commerce Premium", "price": 7495, "scope": ["Merchant Center Commerce foundation", "AI Concierge setup and integration", "Enhanced technical onboarding"]}};
const extras = {"brand": {"name": "Brand identity refinement", "price": 495}, "catalog": {"name": "Additional catalog setup", "price": 395}, "training": {"name": "Owner onboarding session", "price": 195}, "concierge": {"name": "AI Shopping Concierge", "price": 499}, "research": {"name": "AI Research Assistant", "price": 399}, "ads": {"name": "Google Ads launch setup", "price": 449}, "email": {"name": "Email marketing automation", "price": 299}, "supplier": {"name": "Supplier & fulfillment integration", "price": 399}, "seo": {"name": "Advanced SEO setup", "price": 249}};

const q = (id) => document.getElementById(id);
const panel = q('legacy-packages');
if (!panel || !q('quote-summary')) return;
const checked = () => panel.querySelector('[name=quote-tier]:checked')?.value || 'design';
const design = q('quote-design');
const d = new URLSearchParams(window.location.search).get('design');
const designMap = {sterling:'The Sterling',sovereign:'The Sovereign',meridian:'The Meridian'};
if (Object.hasOwn(designMap, d)) design.value = designMap[d];
const money = (n) => n.toLocaleString('en-US', {style:'currency',currency:'USD',maximumFractionDigits:0});
let brief;
function refresh(){
  const tier = tiers[checked()];
  const options = [...panel.querySelectorAll('[name=quote-extra]')];
  for (const option of options) {
    const included = checked()==='premium' && option.value==='concierge';
    if (included) option.checked = false;
    option.disabled = included;
    const price = option.closest('label').querySelector('strong');
    price.textContent = included ? 'Included' : '+'+money(extras[option.value].price);
  }
  const selected = options.filter(x=>x.checked).map(x=>extras[x.value]);
  const estimate = tier.price + selected.reduce((sum,x)=>sum+x.price,0);
  q('quote-label').textContent=tier.name;
  q('quote-price').textContent='From '+money(estimate);
  const items=[...tier.scope,...selected.map(x=>x.name+' (+'+money(x.price)+')')];
  q('quote-scope').replaceChildren(...items.map(s=>{
    const li=document.createElement('li'); li.textContent=s; return li;
  }));
  brief=['Sterling Commerce Solutions: project inquiry','Design: '+design.value,'Package: '+tier.name,
    'Scope: '+items.join('; '),'Illustrative starting estimate: '+money(estimate),
    'Merchant Center approval is not guaranteed.'].join('\n');
  q('quote-copy-status').textContent='';
}
panel.addEventListener('change',()=>{ refresh(); q('quote-summary').open=true; });
q('quote-copy').addEventListener('click',async()=>{
  try { await navigator.clipboard.writeText(brief); q('quote-copy-status').textContent='Project brief copied.'; }
  catch { q('quote-copy-status').textContent='Clipboard unavailable. Copy the estimate and scope from this panel.'; }
});
refresh();
})();
