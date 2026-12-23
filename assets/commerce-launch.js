(()=>{
  const button=document.getElementById('review'), note=document.getElementById('cart-feedback');
  const endpoint='/api/commerce-launch', key='scs.live.launch.attempt';
  let enabled=false, busy=false;
  function update(){
    const valid=enabled && typeof selected!=='undefined' && selected.length===1 && selected[0]==='tier1';
    button.disabled=!valid||busy;
    if(enabled)button.textContent=valid?'Continue to Stripe · $2,995':'Select Commerce Launch only';
  }
  document.addEventListener('click',update);
  document.addEventListener('change',update);
  fetch(endpoint,{cache:'no-store'}).then(r=>r.json()).then(data=>{
    enabled=data.enabled===true;
    if(enabled)document.getElementById('launch-note').textContent='Only Commerce Launch is available for online payment. One payment of $2,995 USD.';
    update();
  }).catch(()=>{button.disabled=true;});
  button.addEventListener('click',async()=>{
    update();if(button.disabled)return;
    busy=true;update();
    try{
      const attemptId=sessionStorage.getItem(key)||crypto.randomUUID();
      sessionStorage.setItem(key,attemptId);
      const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({attemptId,items:['tier1']})});
      const data=await r.json();
      if(r.status===410&&data.expired){sessionStorage.removeItem(key);note.textContent='Session expired. Select checkout again to start over.';return;}
      if(!r.ok)throw Error();
      const dest=new URL(data.url);
      if(dest.origin!=='https://checkout.stripe.com'||!/^\/[cg]\/pay\/cs_live_/.test(dest.pathname))throw Error();
      location.assign(dest.href);
    }catch{note.textContent='Checkout unavailable. If you already paid, contact us before retrying.';}
    finally{busy=false;update();}
  });
})();
