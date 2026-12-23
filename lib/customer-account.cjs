'use strict';
const {randomBytes,randomInt,randomUUID,createHash}=require('node:crypto');
const hash=s=>createHash('sha256').update(s).digest('hex');
const nonce=()=>randomBytes(32).toString('hex');
const hour=3600000,day=24*hour;
const policy={
 version:'2026-12-22.1',
 join:'I agree to the Terms and acknowledge the Privacy Policy. Sterling Commerce Solutions may store my account and contact me about my requests.',
 authority:'I own this store or have authority to request this review for the business.',
 scope:'I authorize Sterling Commerce Solutions to inspect the selected accounts for this store after I grant access in each platform. This permission covers a read-only evaluation and an emailed report. It expires after 30 days or when I withdraw it, whichever comes first.',
 limits:'I understand the assessment terms. This request does not authorize changes, appeals, purchases or paid work. No approval or sales outcome is guaranteed.',
 emailOffers:'Send me occasional Sterling Commerce Solutions offers and store tips by email.',
 smsOffers:'I own this mobile number and agree to receive recurring promotional texts from Sterling Commerce Solutions, including automated messages. Frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is optional and is not a condition of purchase.'
};
const valid=(v,m='Check your entries and try again.',status=400)=>{if(!v)throw Object.assign(new Error(m),{publicStatus:status})};
function field(v,n){valid(typeof v==='string'&&v.trim()&&v.length<=n&&!/[\x00-\x1f<>]/.test(v));return v.trim()}
function domain(v){
 let h=field(v,253).toLowerCase().replace(/^https?:\/\//,'').replace(/\/$/,'');
 valid(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h)&&!/(?:^|\.)(local|internal|localhost|invalid|test)$/.test(h),'Use only the public store domain, without a path or private link.');
 return h;
}
function preferences(b){
 valid(b.version===policy.version,'The agreement changed. Reload the page and review it again.');
 const phone=typeof b.phone==='string'?b.phone.replace(/[ ().-]/g,''):'';
 const mobile=/^(?:\+?1)?[2-9]\d{2}[2-9]\d{6}$/.test(phone)?'+1'+phone.slice(-10):phone;
 valid(!phone||/^\+[1-9]\d{7,14}$/.test(mobile),'Enter a US mobile number or include the international country code.');
 valid(typeof b.emailOffers==='boolean'&&typeof b.smsOffers==='boolean'&&(!b.smsOffers||mobile),'Enter your mobile number to request texts.');
 return {mobile,emailOffers:b.emailOffers,smsOffers:b.smsOffers,numberVerified:false};
}
function intake(b){
 const name=field(b.name,100),business=field(b.business,120),store=domain(b.store);
 valid(b.authority===true&&b.scope===true&&b.limits===true&&b.join===true,'Please confirm each required agreement.');
 valid(b.shopify===true||b.google===true,'Select at least one platform.');
 const shopify=b.shopify===true?domain(b.shopDomain):null;
 const merchant=b.google===true?field(b.merchant,20).replace(/[ -]/g,''):null;
 valid(!shopify||/^[a-z0-9-]+\.myshopify\.com$/.test(shopify),'Enter the original .myshopify.com store domain.');
 valid(!merchant||/^\d{5,16}$/.test(merchant),'Enter your numeric Merchant Center ID.');
 valid(['launch','products','policies','suspension','conversion','general'].includes(b.focus));
 return {name,business,store,shopify,merchant,focus:b.focus};
}
let db;
function database(){
 const e=process.env;
 if(e.VERCEL_ENV!=='production'||e.VERCEL_PROJECT_ID!=='prj_LMd1SC9jgEVKxVd4vUqAsL4ZAcuD'||e.SCS_LIVE_FIREBASE_PROJECT!=='scs-checkout-live'||e.FIRESTORE_EMULATOR_HOST)throw Error('Unavailable');
 if(db)return db;
 const {Firestore}=require('@google-cloud/firestore');
 const {IdentityPoolClient,GoogleAuth}=require('google-auth-library');
 const {getVercelOidcToken}=require('@vercel/oidc');
 const authClient=new IdentityPoolClient({type:'external_account',audience:'//iam.googleapis.com/projects/'+e.SCS_LIVE_PROJECT_NUMBER+'/locations/global/workloadIdentityPools/scs-live/providers/vercel-live',
 subject_token_type:'urn:ietf:params:oauth:token-type:jwt',token_url:'https://sts.googleapis.com/v1/token',
 subject_token_supplier:{getSubjectToken:()=>getVercelOidcToken()},scopes:['https://www.googleapis.com/auth/datastore']});
 const projectId=e.SCS_LIVE_FIREBASE_PROJECT;
 db=new Firestore({projectId,authClient,auth:new GoogleAuth({projectId,authClient}),preferRest:true});return db;
}
async function mail(to,subject,text){
 const e=process.env;
 if(!e.RESEND_FROM_EMAIL||!e.RESEND_API_KEY||!to)throw Error('Mail unavailable');
 const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+e.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:e.RESEND_FROM_EMAIL,to:[to],subject,text}),signal:AbortSignal.timeout(7500)});
 if(!r.ok)throw Error('Mail unavailable');
}
const cookie=(k,v,age)=>'__Host-scs-'+k+'='+v+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;
function handler(getDB=database,send=mail){
 return async (req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const reply=(status,data)=>res.status(status).json(data);
 try{
 const h=req.headers,b=req.body;
 valid(req.method==='POST'&&['sterlingcommercesolutions.com','www.sterlingcommercesolutions.com'].includes(h.host)&&h.origin==='https://'+h.host&&/^application\/json(?:;|$)/i.test(h['content-type']||''),'Open your account on Sterling Commerce Solutions.',403);
 valid(b&&typeof b==='object'&&JSON.stringify(b).length<=5000);
 const now=Date.now(),read=k=>(h.cookie||'').split(/;\s*/).find(x=>x.startsWith('__Host-scs-'+k+'='))?.split('=')[1]||'';
 const db=getDB(),ref=(c,id)=>db.collection('scs_'+c).doc(id);
 const session=ref('sessions',hash(read('session'))),challenge=ref('signins',hash(read('challenge')));
 if(b.action==='logout'){
   if(read('session'))await session.delete();
   res.setHeader('Set-Cookie',[cookie('session','',0),cookie('challenge','',0)]);return reply(200,{ok:true});
 }
 if(b.action==='start'){
   const email=field(b.email,254).toLowerCase();
   valid(/^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(email)&&b.join===true&&b.version===policy.version,'Confirm the policies and enter a valid email.');
   const id=hash(email),token=nonce(),code=String(randomInt(10000000,100000000));
   const ip=(h['x-vercel-forwarded-for']||h['x-real-ip']||'unknown').split(',')[0].trim();
   const limits=[[id,5],[hash('ip:'+ip),20],[hash('all'),100]];
   await db.runTransaction(async tx=>{
     const rows=await Promise.all(limits.map(([key])=>tx.get(ref('signin_limits',key))));
     rows.forEach((row,i)=>{
       const data=row.data()||{},start=data.start>now-hour?data.start:now,count=start===now?0:data.count;
       valid(count<limits[i][1]&&(i||!data.last||now-data.last>=60000),'Too many requests. Wait before requesting another code.',429);
       tx.set(row.ref,{start,count:count+1,last:now,expiresAt:new Date(now+hour)});
     });
     tx.create(ref('signins',hash(token)),{id,version:policy.version,digest:hash(token+code),tries:0,expires:now+600000,expiresAt:new Date(now+600000),agreed:now});
   });
   try{await send(email,'Your Sterling Commerce sign-in code','Your sign-in code is '+code+'. It expires in 10 minutes. Enter it only in the browser where you started. Never share this code. If you did not request it, ignore this email.')}catch(e){await ref('signins',hash(token)).delete();throw e}
   res.setHeader('Set-Cookie',cookie('challenge',token,600));return reply(200,{ok:true});
 }
 if(b.action==='verify'){
   valid(typeof b.code==='string'&&/^\d{8}$/.test(b.code)&&b.version===policy.version,'Enter the eight digits in the email.');
   const token=nonce(),email=field(b.email,254).toLowerCase();
   const verified=await db.runTransaction(async tx=>{
     const c=(await tx.get(challenge)).data();
     if(!c||c.id!==hash(email)||c.version!==policy.version||c.expires<=now||c.tries>=5)return false;
     if(hash(read('challenge')+b.code)!==c.digest){if(c.tries>=4)tx.delete(challenge);else tx.update(challenge,{tries:c.tries+1});return false}
     const id=c.id,user=ref('customers',id),old=(await tx.get(user)).data();
     tx.set(user,{email,created:old?.created||now,lastSignIn:now,accountConsent:{version:policy.version,statement:policy.join,accepted:c.agreed,verified:now}},{merge:true});
     tx.create(ref('sessions',hash(token)),{id,expires:now+day,expiresAt:new Date(now+day)});
     tx.delete(challenge);return true;
   });
   valid(verified,'Incorrect or expired code. Request another if needed.',401);
   res.setHeader('Set-Cookie',[cookie('session',token,86400),cookie('challenge','',0)]);return reply(200,{ok:true});
 }
 const login=read('session')?(await session.get()).data():null;
 if(!login||login.expires<=now){
   if(b.action==='state')return reply(200,{policy});
   return reply(401,{error:'Please sign in again.'});
 }
 const user=ref('customers',login.id),reviews=user.collection('reviews');
 if(b.action==='state'){
   const u=(await user.get()).data();valid(u,'Account unavailable.',401);
   const history=(await reviews.orderBy('created','desc').limit(30).get()).docs.map(x=>{const {store,shopify,merchant,focus,created,expires,withdrawn}=x.data();return {id:x.id,store,shopify,merchant,focus,created,expires,withdrawn:withdrawn||null}});
   return reply(200,{policy,user:{email:u.email,name:u.name,business:u.business,preferences:u.preferences},history});
 }
 valid(['request','preferences','withdraw'].includes(b.action));
 const prefs=b.action==='withdraw'?null:preferences(b);
 const form=b.action==='request'?intake(b):null;
 if(b.action!=='preferences')valid(typeof b.id==='string'&&/^[a-f0-9-]{36}$/.test(b.id));
 const review=b.id&&b.action!=='preferences'?reviews.doc(b.id):null;
 const notification=await db.runTransaction(async tx=>{
   const u=(await tx.get(user)).data();valid(u,'Please sign in again.',401);
   const previous=review?(await tx.get(review)).data():null;
   if(b.action==='withdraw'){
     valid(previous,'Request not found.',404);if(previous.withdrawn)return null;
     tx.update(review,{withdrawn:now,status:'withdrawn'});
     return ['Review permission withdrawn','Stop review and remove access for '+previous.store+' immediately.'];
   }
   if(form){
     if(previous)return null;
     valid(!u.lastRequest||now-u.lastRequest>30000,'Wait 30 seconds before starting another request.',429);
     tx.create(review,{...form,created:now,expires:now+30*day,status:'awaiting_platform_permission',agreement:policy,authority:true,scope:true,limits:true,join:true,email:u.email,preferences:prefs});
   }
   const changes={preferences:prefs,updated:now};
   if(form)Object.assign(changes,{name:form.name,business:form.business,lastRequest:now});
   tx.update(user,changes);
   if(JSON.stringify(u.preferences||{})!==JSON.stringify(prefs))tx.create(user.collection('consent_history').doc(randomUUID()),{...prefs,changed:now,version:policy.version,emailText:policy.emailOffers,smsText:policy.smsOffers});
   return form?['New account review request','Store: '+form.store+'\nPlatforms: '+[form.shopify&&'Shopify',form.merchant&&'Merchant Center'].filter(Boolean).join(', ')+'\nFocus: '+form.focus+'\nAwaiting platform approval. Confirm read-only scope before access.']:null;
 });
 if(notification){
   try{await send(process.env.INQUIRY_TO_EMAIL,notification[0],notification[1]+'\nReference: '+b.id+'\nVerified contact: '+(await user.get()).data().email+'\nCheck the Firestore consent record before any access.')}catch{await review.update({notificationFailed:true});return reply(200,{ok:true,notifyFailed:true})}
 }
 return reply(200,{ok:true});
 }catch(e){return reply(e.publicStatus||503,{error:e.publicStatus?e.message:'Account service temporarily unavailable. Please try again or use the public assessment.'})}
 };
}
module.exports={handler,policy};
