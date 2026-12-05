'use strict';
// Local-only harness. Uses actual handlers when configured. --mock-ui provides
// artificial availability for responsive UI review without contacting Stripe.
const http=require('node:http'), fs=require('node:fs'), path=require('node:path');
const {Readable}=require('node:stream');
const root=path.resolve(__dirname,'..');
const port=Number(process.env.MARKETPLACE_LOCAL_PORT||8787);
if(!Number.isInteger(port)||port<1024||port>65535||process.env.VERCEL) throw new Error('Run only from a local, non-Vercel environment.');
const base='http://127.0.0.1:'+port;
const mock=process.argv.includes('--mock-ui');
if(!mock && (process.env.MARKETPLACE_LOCAL_EMULATOR!=='1'||process.env.MARKETPLACE_LOCAL_ORIGIN!==base))
  throw new Error('Configure the isolated loopback test emulator and origin before starting.');
const routes={
  '/api/marketplace-availability':require('../api/marketplace-availability'),
  '/api/marketplace-checkout':require('../api/marketplace-checkout'),
  '/api/marketplace-status':require('../api/marketplace-status')
};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml'};
function json(res,code,value){
  res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));
}
async function main(req,res){
  const u=new URL(req.url,base);
  if(mock){
    if(u.pathname==='/api/marketplace-availability')return json(res,200,{enabled:true,availability:{store1:'available',store2:'sold'}});
    if(u.pathname==='/api/marketplace-checkout')return json(res,503,{error:'Local UI mock: no Stripe session was created.'});
    if(u.pathname==='/api/marketplace-status')return json(res,200,{state:'awaiting_confirmation'});
    if(u.pathname==='/viewport-test'){
      res.writeHead(200,{'Content-Type':types['.html']});
      return res.end('<!doctype html><meta charset="utf-8"><title>Marketplace mobile fixture</title><iframe title="390px mobile fixture" src="/marketplace/" style="height:850px;width:390px;border:1px solid;margin:4px"></iframe>');
    }
  }
  if(u.pathname==='/api/marketplace-webhook'&&!mock){
    const h=await import('../api/marketplace-webhook.js');
    const init={method:req.method,headers:req.headers};
    if(!['GET','HEAD'].includes(req.method)){init.body=Readable.toWeb(req);init.duplex='half';}
    const out=await h.POST(new Request(base+req.url,init));
    res.writeHead(out.status,Object.fromEntries(out.headers));return res.end(Buffer.from(await out.arrayBuffer()));
  }
  if(routes[u.pathname]){
    let body='', size=0;
    if(req.method==='POST'){
      for await(const buf of req){
        size+=buf.length;if(size>4096)return json(res,413,{error:'Cart too large.'});body+=buf.toString('utf8');
      }
    }
    const input={method:req.method,headers:req.headers,query:Object.fromEntries(u.searchParams),body};
    const output={setHeader:(k,v)=>res.setHeader(k,v),status(code){this.code=code;return this;},json(data){json(res,this.code,data);}};
    return routes[u.pathname](input,output);
  }
  if(!['GET','HEAD'].includes(req.method))return json(res,405,{});
  let relative=decodeURIComponent(u.pathname).replace(/^\/+/, '');
  if(!relative||relative.endsWith('/'))relative+='index.html';
  const ext=path.extname(relative);
  if(!ext) relative+='.html';
  if(!(relative==='index.html'||relative==='opportunity-simulator/index.html'||relative.startsWith('marketplace/')||relative.startsWith('assets/')))return json(res,404,{});
  const file=path.resolve(root,relative);
  if(!file.startsWith(root+path.sep)||!types[path.extname(file)]||!fs.existsSync(file)||!fs.statSync(file).isFile())return json(res,404,{});
  res.writeHead(200,{'Content-Type':types[path.extname(file)],'Cache-Control':'no-store'});
  if(req.method==='HEAD')return res.end();
  fs.createReadStream(file).pipe(res);
}
http.createServer((req,res)=>{main(req,res).catch(()=>{if(!res.headersSent)json(res,500,{error:'Local preview error.'});else res.end();});}).listen(port,'127.0.0.1',()=>console.log('Local '+(mock?'mock UI':'sandbox')+' preview: '+base+'/marketplace/'));
