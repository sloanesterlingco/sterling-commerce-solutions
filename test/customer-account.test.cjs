'use strict';
const {handler,policy}=require('../lib/customer-account.cjs');
const test=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
function fixture(){
 const rows=new Map(),out=[];
 function collection(path){return {
 doc(id){const k=path+'/'+id;return {id,k,collection:x=>collection(k+'/'+x),get:async function(){return {ref:this,id,data:()=>rows.get(k)}},delete:()=>rows.delete(k),update:data=>rows.set(k,{...rows.get(k),...data})}},
 orderBy(){return this},limit(){return this},async get(){return {docs:await Promise.all([...rows.keys()].filter(k=>k.startsWith(path+'/')).map(k=>this.doc(k.split('/').pop()).get()))}}
 }}
 const db={collection,runTransaction:fn=>fn({get:r=>r.get(),delete:r=>r.delete(),create:(r,d)=>{assert(!rows.has(r.k));rows.set(r.k,d)},update:(r,d)=>r.update(d),set:(r,d)=>r.update(d)})};
 const fn=handler(()=>db,async(to,subject,text)=>out.push({to,subject,text}));
 async function call(action,data={},cookie='',origin='https://sterlingcommercesolutions.com'){
  let r={setHeader(k,v){if(k==='Set-Cookie')this.cookie=[v].flat()[0].split(';')[0]},status(s){this.s=s;return this},json(d){this.d=d}};
  await fn({headers:{cookie,host:'sterlingcommercesolutions.com',origin,'content-type':'application/json'},method:'POST',body:{action,version:policy.version,...data}},r);return r;
 }
 async function login(email){
  const start=await call('start',{email,join:true});assert.equal(start.s,200);
  const code=out.at(-1).text.match(/\d{8}/)[0];
  assert.equal((await call('verify',{email,code})).s,401);
  const result=await call('verify',{email,code},start.cookie);assert.equal(result.s,200);
  assert.equal((await call('verify',{email,code},start.cookie)).s,401);return result.cookie;
 }
 return {rows,call,login,out,fn};
}
module.exports=fixture;
if(require.main===module){
test('Origin, unverified requests, throttling and expiry',async()=>{
 const {call,rows}=fixture();
 assert.equal((await call('state',{},'','https://example.org')).s,403);
 assert.equal((await call('request')).s,401);
 const email='sample@example.com',data={email,join:true};
 const a=await call('start',data);assert.equal((await call('start',data)).s,429);
 const challenge=[...rows.values()].find(x=>x.digest);assert(!challenge.email);
 for(let i=0;i<5;i++)assert.equal((await call('verify',{email,code:'00000000'},a.cookie)).s,401);
 assert(![...rows.values()].some(x=>x.digest));
 const second=await call('start',{email:'more@example.com',join:true});
 const c=[...rows.values()].find(x=>x.digest);c.expires=0;
 assert.equal((await call('verify',{email:'more@example.com',code:'00000000'},second.cookie)).s,401);assert.equal(c.tries,0);
});
test('Verified access, explicit consent, isolation, withdrawal, independent marketing and logout',async()=>{
 const {call,login,out}=fixture(),a=await login('a@example.com'),b=await login('b@example.com');
 const id=randomUUID(),data={id,name:'Example',business:'Shop',store:'https://example.com/',shopify:true,shopDomain:'abc.myshopify.com',google:true,merchant:'123456789',authority:true,scope:true,limits:true,join:true,focus:'launch',emailOffers:false,smsOffers:false};
 for(const change of [{scope:false},{version:'old'},{authority:false},{shopDomain:'example.com'},{store:'example.com/private'},{smsOffers:true},{merchant:'bad'}])assert.equal((await call('request',{...data,...change},a)).s,400);
 for(let i=0;i<2;i++)assert.equal((await call('request',data,a)).s,200);
 assert.equal(out.length,3);
 const state=async cookie=>(await call('state',{},cookie)).d;
 assert.equal((await state(a)).history[0].store,'example.com');assert.equal((await state(b)).history.length,0);
 assert.equal((await call('withdraw',{id},b)).s,404);assert.equal((await call('withdraw',{id},a)).s,200);
 assert((await state(a)).history[0].withdrawn);
 for(const [emailOffers,smsOffers] of [[true,false],[false,true],[false,false]]){
 assert.equal((await call('preferences',{phone:'801 555 0150',emailOffers,smsOffers},a)).s,200);
 assert.deepEqual((await state(a)).user.preferences,{mobile:'+18015550150',numberVerified:false,emailOffers,smsOffers});
 }
 await call('logout',{},a);assert(!(await state(a)).user);
});
}
