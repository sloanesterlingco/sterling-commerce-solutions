module.exports=root=>{const db=root.firestore,ref=(kind,id)=>root.collection(kind).doc(id);return (event,data)=>db.runTransaction(async tx=>{
    const id=data.invoice,order=ref('orders',id),job=ref('onboarding',id),receipt=ref('events',event.id);
    const [o,j,r]=await Promise.all([order,job,receipt].map(x=>tx.get(x)));
    if(o.exists&&j.exists&&o.data().invoice===id&&o.data().status==='paid'&&
       o.data().customer===data.customer&&o.data().amount===data.amount&&j.data().invoice===id&&
       o.data().items.map(i=>i.product).join()===data.items.map(i=>i.product).join())return 'duplicate';
    if(o.exists||j.exists||r.exists)throw Error('Reconciliation required');
    const common={invoice:id,source:'stripe_invoice',created:Date.now()};
    tx.create(order,{...data,...common,status:'paid'});
    tx.create(job,{...common,items:data.items,status:'awaiting_operator',task:'confirm_service_scope_and_contact_via_stripe'});
    tx.create(receipt,{...common,type:event.type});
    return 'paid';
  });
}