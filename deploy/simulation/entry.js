const form = document.querySelector('form');
const status = document.querySelector('[role=status]');
const cardBundle = document.currentScript?.dataset.main;
let request = crypto.randomUUID();
form.addEventListener('input',()=>{request=crypto.randomUUID();});
form.onsubmit = async event => {
  event.preventDefault();
  const btn = form.querySelector('button'); btn.disabled=true; status.textContent='';
  const sn = location.pathname.split('/').filter(Boolean).pop();
  const fields=Object.fromEntries(new FormData(form));
  const submission=request;
  try {
    const response=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...fields,request_id:submission})});
    const result=await response.json();
    if (!response.ok) throw Error(result.error || 'Unable to start visit.');
    if (request!==submission) throw Error('Inputs changed. Start the visit again.');
    const expected='/sim/app/p/'+sn;
    if (!result.token || !result.visit || (location.hostname!=='sim.hommio.ai' && result.cardPath!==expected))
      throw Error('Unable to verify the simulation visit.');
    sessionStorage.setItem('hommio.simulation.visit',JSON.stringify({...result,sn,device_id:fields.device_id,clientStart:performance.timeOrigin+performance.now()}));
    if(!cardBundle || location.hostname==='sim.hommio.ai') {
      location.replace(location.hostname==='sim.hommio.ai'?'/p/'+sn:expected);
      return;
    }
    history.replaceState(null,'',expected);
    document.title='Hommio';
    document.querySelector('style')?.remove();
    document.querySelectorAll('[data-card-css]').forEach(link=>{link.media='all';});
    const root=document.createElement('div');root.id='root';
    root.textContent='Opening your magnet…';
    const script=document.createElement('script');
    script.dataset.main=cardBundle;
    script.src='/sim/shared-browser.js';
    script.onerror=()=>location.replace(expected);
    document.body.replaceChildren(root,script);
  } catch(error) {status.textContent=error.message;btn.disabled=false;}
};
