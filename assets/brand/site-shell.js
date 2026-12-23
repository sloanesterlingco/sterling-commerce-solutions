(()=>{const h=document.querySelector('header'),f=document.querySelector('footer');if(h)h.outerHTML="<header class=\"scs-universal-header\"><div class=\"scs-shell\"><a href=\"/\" aria-label=\"Sterling Commerce Solutions home\"><img src=\"/assets/brand/sterling-commerce-solutions-logo.webp?v=20261206-silver\" alt=\"Sterling Commerce Solutions\" width=\"900\" height=\"300\"></a><a class=\"scs-design-direct\" href=\"/designs\">Signature Storefronts</a><nav aria-label=\"Main navigation\"><a href=\"/designs\">Signature Storefronts</a><a href=\"/store-services\">Fix My Store</a><a href=\"/marketplace/\">Build Your Business</a><a href=\"/acquire/\">Acquire a Business</a><a href=\"/opportunity-simulator/\">Business Calculators</a><a href=\"/our-work/\">Our Work</a><a href=\"/our-story/\">Our Story</a><a href=\"/contact/#consultation-intake\">Let's Talk</a><a href=\"/account\">Sign in</a></nav><button type=\"button\" aria-expanded=\"false\" aria-controls=\"scs-mobile-links\">Menu ☰</button></div><nav id=\"scs-mobile-links\" aria-label=\"Mobile navigation\" hidden><a href=\"/designs\">Signature Storefronts</a><a href=\"/store-services\">Fix My Store</a><a href=\"/marketplace/\">Build Your Business</a><a href=\"/acquire/\">Acquire a Business</a><a href=\"/opportunity-simulator/\">Business Calculators</a><a href=\"/our-work/\">Our Work</a><a href=\"/our-story/\">Our Story</a><a href=\"/contact/#consultation-intake\">Let's Talk</a><a href=\"/account\">Sign in</a></nav></header>";if(f)f.outerHTML="<footer class=\"scs-universal-footer\"><div class=\"scs-shell\"><a href=\"/\" aria-label=\"Sterling Commerce Solutions home\"><img src=\"/assets/brand/sterling-commerce-solutions-logo.webp?v=20261206-silver\" alt=\"Sterling Commerce Solutions\" width=\"900\" height=\"300\"></a><nav aria-label=\"Footer navigation\"><a href=\"/shopify-readiness-check\">Free Shopify Check</a><a href=\"/merchant-center-assessment\">Free Merchant Center Assessment</a><a href=\"/designs/\">Signature Storefronts</a><a href=\"/store-services\">Fix My Store</a><a href=\"/marketplace/\">Build Your Business</a><a href=\"/acquire/\">Acquire a Business</a><a href=\"/opportunity-simulator/\">Business Calculators</a><a href=\"/our-work/\">Our Work</a><a href=\"/our-story/\">Our Story</a><a href=\"/contact/#consultation-intake\">Let's Talk</a><a href=\"/privacy-policy.html\">Privacy</a><a href=\"/terms.html\">Terms</a><a href=\"/openapi.json\">Agent API</a><a href=\"/account\">Sign in</a></nav></div><div class=\"scs-fine\">© 2026 Sterling Commerce Solutions. All rights reserved. · Services subject to written scope and agreement.</div></footer>";const s=document.createElement('style');s.textContent=".scs-universal-header,.scs-universal-footer{box-sizing:border-box;background:#292929!important;color:#fff!important;font:14px/1.5 'DM Sans',Arial,sans-serif;padding:0!important;margin:0!important}.scs-universal-header{position:sticky;top:0;z-index:100}.scs-shell{width:min(1280px,94%);margin:auto;display:flex;align-items:center;justify-content:space-between;gap:20px;min-height:76px}.scs-shell img{display:block;width:clamp(150px,17vw,220px);height:auto}.scs-universal-header nav,.scs-universal-footer nav{display:flex;align-items:center;gap:clamp(10px,1.5vw,24px);flex-wrap:wrap}.scs-universal-header a,.scs-universal-footer a{color:#fff!important;text-decoration:none!important;font-size:13px;margin:0!important}.scs-universal-header a[aria-current=page]{color:#e8c98e!important}.scs-universal-header button{display:none;background:transparent;color:white;border:1px solid #e8c98e;padding:10px}.scs-universal-header #scs-mobile-links{display:none}.scs-universal-footer{padding:24px 0!important}.scs-fine{width:min(1280px,94%);margin:16px auto 0;padding-top:16px;border-top:1px solid #ffffff33;color:#e9e5dc;font-size:12px}@media(max-width:1430px){.scs-universal-header .scs-shell nav{display:none}.scs-universal-header button{display:block}.scs-universal-header #scs-mobile-links:not([hidden]){display:grid;padding:12px 4%;gap:12px}.scs-universal-footer .scs-shell{align-items:flex-start;flex-direction:column}}@media print{.scs-universal-header,.scs-universal-footer{display:none!important}}.scs-universal-header .scs-design-direct{display:none}.scs-universal-header .scs-shell{width:min(1480px,95%);padding:0;gap:12px}.scs-universal-header .scs-shell nav{gap:16px}.scs-universal-header nav a{display:inline-block!important;white-space:nowrap}.scs-universal-header button{width:auto;flex:none}.scs-universal-header #scs-mobile-links{max-height:78vh;overflow-y:auto}.scs-universal-header .scs-shell img{height:auto;max-width:100%}@media(max-width:1430px){.scs-universal-header .scs-design-direct{display:block;margin-left:auto!important;color:#f2d297!important;font-weight:600;text-align:center;line-height:1.2}.scs-universal-header .scs-shell>a:first-child{min-width:0}.scs-universal-header .scs-shell{min-height:64px}.scs-universal-header .scs-shell button{padding:8px;font-size:13px}}@media(max-width:550px){.scs-universal-header .scs-shell img{width:39vw}.scs-universal-header .scs-design-direct{max-width:90px}.scs-universal-header .scs-shell{gap:5px}}";document.head.append(s);const neutral=document.createElement('link');neutral.rel='stylesheet';neutral.href='/assets/brand/neutral.css?v=20261206-silver';document.head.append(neutral);const b=document.querySelector('.scs-universal-header button'),n=document.getElementById('scs-mobile-links');if(b&&n){b.addEventListener('click',()=>{n.hidden=!n.hidden;b.setAttribute('aria-expanded',String(!n.hidden))});document.addEventListener('keydown',e=>{if(e.key==='Escape'){n.hidden=true;b.setAttribute('aria-expanded','false')}})}document.querySelectorAll('.scs-universal-header nav a').forEach(a=>{if(new URL(a.href).pathname===location.pathname)a.setAttribute('aria-current','page')});})();
;(()=>{
  const recorded=new Set();
  window.scsRecordLead=result=>{
    const lead=result?.lead;
    if(result?.ok!==true||!lead||!['generate_lead','test_lead'].includes(lead.event)||
       !['shopify','merchant_center','consultation'].includes(lead.lead_type)||
       !/^[a-f0-9-]{36}$/.test(lead.event_id)||recorded.has(lead.event_id))return;
    recorded.add(lead.event_id);
    try {
      (window.dataLayer ||= []).push({event:lead.event,lead_type:lead.lead_type,event_id:lead.event_id});
      if(lead.event==='generate_lead')window.scsMeasureLead?.(lead);
    } catch { /* Analytics must not interrupt the confirmation. */ }
  };
})();
;(()=>{
  const domain='sterlingcommercesolutions.com';
  if(![domain,'www.'+domain].includes(location.hostname)||window.scsPrivacyLoaded)return;
  window.scsPrivacyLoaded=true;
  const key='scs-analytics-v1',gtm='GTM-WMM2RVTX',ga='G-MPF38EYL5V',clarityId='zxdbi6vzyf';
  let choice;
  try{choice=localStorage.getItem(key)}catch{}
  if(navigator.globalPrivacyControl)choice='no';
  const panel=document.createElement('section');
  panel.setAttribute('aria-label','Optional analytics');
  panel.style.cssText='position:fixed;inset:auto 12px 12px;max-width:650px;margin:auto;padding:16px;background:#fff;color:#202827;box-shadow:0 3px 28px #0004;border:1px solid #ccc;border-radius:12px;z-index:10000;font:15px/1.45 Arial,sans-serif;max-height:80vh;overflow:auto';
  panel.innerHTML='<strong>Optional analytics</strong><p style="font:inherit;color:inherit;margin:6px 0 10px">May we use cookies, Google Analytics and Microsoft Clarity to measure visits and review masked session recordings and heatmaps? Both free checks work either way. <a href="/privacy-policy" style="color:inherit;text-decoration:underline">Privacy policy</a></p>';
  const button=(text,fn)=>{
    const b=document.createElement('button');
    b.type='button';b.textContent=text;b.onclick=fn;
    b.style.cssText='display:inline-block;padding:10px 14px;margin:3px;border-radius:6px;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer;font:15px Arial,sans-serif';
    return b;
  };
  let running=false;
  function decide(value){
    panel.hidden=true;
    try{localStorage.setItem(key,value)}catch{}
    if(value==='yes')start();
    else if(running){
      window['ga-disable-'+ga]=true;
      window.gtag('consent','update',{analytics_storage:'denied'});
      window.clarity?.('consentv2',{analytics_Storage:'denied',ad_Storage:'denied'});
      for(const item of document.cookie.split(';')){
        const name=item.split('=')[0].trim();
        if(/^(_ga($|_)|_clck$|_clsk$)/.test(name))
          for(const suffix of ['','; Domain='+domain])document.cookie=name+'=; Max-Age=0; Path=/'+suffix;
      }
      location.reload();
    }
  }
  const yes=button('Allow analytics',()=>decide('yes'));
  panel.append(button('Decline',()=>decide('no')),yes);
  if(navigator.globalPrivacyControl){yes.disabled=true;yes.textContent='Off by browser preference'}
  panel.hidden=choice==='no'||choice==='yes';
  document.body.append(panel);
  (document.querySelector('footer')||document.body).append(button('Analytics settings',()=>{panel.hidden=false;panel.querySelector('button').focus()}));
  function start(){
    if(running||navigator.globalPrivacyControl||!/^GTM-[A-Z0-9]+$/.test(gtm)||!/^G-[A-Z0-9]+$/.test(ga)||!/^[a-z0-9]+$/.test(clarityId))return;
    running=true;
    document.querySelectorAll('form,fieldset,[contenteditable]').forEach(e=>e.setAttribute('data-clarity-mask','true'));
    const layer=window.dataLayer ||= [];
    const tag=window.gtag=function(){layer.push(arguments)};
    tag('consent','default',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
    tag('set',{allow_google_signals:false,allow_ad_personalization_signals:false,page_location:location.origin+location.pathname,page_referrer:document.referrer?new URL(document.referrer).origin:''});
    const script=src=>{const e=document.createElement('script');e.async=true;e.src=src;document.head.append(e)};
    layer.push({'gtm.start':Date.now(),event:'gtm.js'});
    script('https://www.googletagmanager.com/gtm.js?id='+gtm);
    window.clarity=window.clarity||function(){(window.clarity.q=window.clarity.q||[]).push(arguments)};
    window.clarity('consentv2',{analytics_Storage:'granted',ad_Storage:'denied'});
    if(!location.search&&!/@|%40/i.test(location.hash))script('https://www.clarity.ms/tag/'+clarityId);
    window.scsMeasureLead=lead=>tag('event','generate_lead',{send_to:ga,lead_type:lead.lead_type});
  }
  if(choice==='yes')start();
})();
