const form = document.querySelector('form');
const status = document.querySelector('[role=status]');
let request = crypto.randomUUID();
form.addEventListener('input',()=>{request=crypto.randomUUID();});
form.onsubmit = async event => {
  event.preventDefault();
  const btn = form.querySelector('button'); btn.disabled=true; status.textContent='';
  const sn = location.pathname.split('/').filter(Boolean).pop();
  try {
    const response=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...Object.fromEntries(new FormData(form)),request_id:request})});
    const result=await response.json();
    if (!response.ok) throw Error(result.error || 'Unable to start visit.');
    sessionStorage.setItem('hommio.simulation.visit',JSON.stringify({...result,sn,device_id:form.elements.device_id.value,clientStart:performance.timeOrigin+performance.now()}));
    location.replace(result.cardPath || '/p/'+sn);
  } catch(error) {status.textContent=error.message;btn.disabled=false;}
};
