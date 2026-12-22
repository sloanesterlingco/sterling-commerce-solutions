(()=>{
const button=document.querySelector('#review'),note=document.querySelector('#cart-feedback'),url='/api/marketplace-service-checkout';
let ready=false,busy=false;
function update(){
 button.disabled=busy||!ready||selected.length!==1||selected[0]!=='tier1';
}
document.addEventListener('click',update);
document.addEventListener('change',update);
fetch(url,{cache:'no-store'}).then(r=>r.json()).then(s=>{
 ready=s.enabled===true;note.textContent=ready?'Select Commerce Launch to test.':'Sandbox • '+s.stage+(s.code?' ('+s.code+')':'');update();
}).catch(()=>note.textContent='Sandbox unavailable');
button.onclick=async()=>{
 if(button.disabled)return;
 busy=true;update();
 try {
  const attemptId=sessionStorage.getItem('qaLaunchAttempt')||crypto.randomUUID();
  sessionStorage.setItem('qaLaunchAttempt',attemptId);
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({attemptId,items:['tier1']})});
  const data=await r.json();
  if(!r.ok){note.textContent=data.error;return;}
  const dest=new URL(data.url);
  if(dest.origin!=='https://checkout.stripe.com'||!dest.pathname.includes('/pay/cs_test_'))throw Error();
  location.assign(dest.href);
 }catch{note.textContent='Could not open the sandbox session.'}finally{busy=false;update()}
};
})();