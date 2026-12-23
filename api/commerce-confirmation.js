'use strict';
const {SESSION}=require('../lib/commerce-live.cjs');
const {clients}=require('../lib/commerce-store.cjs');
module.exports=async function status(req,res){
  res.setHeader('Cache-Control','no-store');
  const id=req.query?.session_id;
  if(req.method!=='GET'||typeof id!=='string'||!SESSION.test(id))return res.status(400).end();
  try{return res.status(200).json({paid:await clients().store.paid(id)});}
  catch{return res.status(503).json({paid:false});}
};
