'use strict';
const el=id=>document.getElementById(id),value=id=>el(id).value.trim(),checked=id=>el(id).checked;
let version,requestId=crypto.randomUUID(),busy=false;
const service=new URLSearchParams(location.search).get('service');
function platforms(){
 for(const [key,parent,input] of [['google','gmc','merchant'],['shopify','shop','shopDomain']]){
  el(parent).hidden=!checked(key);el(input).required=checked(key);
 }
}
function reset(){
 el('request').reset();el('google').checked=service==='google';el('shopify').checked=service==='shopify';platforms();
 requestId=crypto.randomUUID();
}
function announce(msg){
 el('status').textContent=msg;if(msg)el('status').focus();
}
async function api(action,data={}){
 const r=await fetch('/api/customer-account',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({...data,version,action})});
 const result=await r.json();
 if(!r.ok){if(r.status===401&&!el('member').hidden)location.reload();throw Error(result.error||'Please try again.')}
 return result;
}
async function run(fn){
 if(busy)return;busy=true;
 document.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{announce('');await fn()}catch(e){announce(e instanceof SyntaxError?'Please reload and try again.':e.message)}
 finally{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false)}
}
function received(r,message){
 announce(r.notifyFailed?'Saved, but our team notification failed. Please contact us using the link below.':message);
}
async function refresh(){
 const {policy,user,history}=await api('state');version=policy.version;
 document.querySelectorAll('[data-copy]').forEach(node=>node.textContent=policy[node.dataset.copy]);
 el('guest').hidden=!!user;el('member').hidden=el('logout').hidden=!user;
 if(!user)return;
 el('contact').textContent=user.email;
 el('name').value=user.name||'';el('business').value=user.business||'';
 el('phone').value=user.preferences?.mobile||'';
 for(const key of ['smsOffers','emailOffers'])el(key).checked=user.preferences?.[key]===true;
 const list=el('history');list.textContent=history.length?'':'No reviews requested yet.';
 for(const item of history){
  const article=document.createElement('article'),title=document.createElement('strong'),description=document.createElement('p');
  title.textContent=item.store+' · '+[item.shopify&&'Shopify',item.merchant&&'Merchant Center'].filter(Boolean).join(' + ');
  const current=!item.withdrawn&&item.expires>Date.now();
  description.textContent=item.withdrawn?'Permission withdrawn. Remove any remaining platform access.':current?'Request recorded. Separate platform access required. Permission ends '+new Date(item.expires).toLocaleString()+'.':'Permission expired. Remove any remaining platform access.';
  article.append(title,description);
  if(current){
   const btn=document.createElement('button');btn.textContent='Withdraw permission';btn.className='plain';
   btn.onclick=()=>run(async()=>{
    if(!confirm('Withdraw review permission for '+item.store+'?'))return;
    const r=await api('withdraw',{id:item.id});await refresh();received(r,'Permission withdrawn. Please remove access inside each platform too.');
   });article.append(btn);
  }
  list.append(article);
 }
}
const prefs=()=>({phone:value('phone'),emailOffers:checked('emailOffers'),smsOffers:checked('smsOffers')});
el('phone').oninput=()=>el('smsOffers').checked=false;
el('shopify').onchange=el('google').onchange=platforms;
el('logout').onclick=()=>run(async()=>{await api('logout');location.replace('/account')});
el('back').onclick=()=>{el('verify').hidden=true;el('start').hidden=false;el('code').value='';announce('')};
function form(id,fn){el(id).onsubmit=e=>{e.preventDefault();run(fn)}}
form('start',async()=>{
 await api('start',{email:value('email'),join:checked('agree')});el('start').hidden=true;el('verify').hidden=false;el('code').focus();
});
form('verify',async()=>{
 await api('verify',{code:value('code'),email:value('email')});el('code').value='';await refresh();
 if(!el('guest').hidden)throw Error('Allow first-party cookies and try again.');
 announce('You’re signed in.');
});
form('preferences',async()=>{await api('preferences',prefs());announce('Contact preferences saved.')});
form('request',async()=>{
 const data={id:requestId,...prefs()};
 for(const k of ['name','business','store','focus','merchant','shopDomain'])data[k]=value(k);
 for(const k of ['google','shopify','authority','limits','scope','join'])data[k]=checked(k);
 const result=await api('request',data);
 reset();received(result,'Request saved. Watch for an email explaining how to grant limited access.');await refresh();
});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
reset();run(refresh);
