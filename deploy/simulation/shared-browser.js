// Loaded only in the /sim/app build, before the normal consumer bundle.
(() => {
  const sn = location.pathname.split('/')[4];
  const entry = '/sim/p/'+encodeURIComponent(sn);
  const store = window.sessionStorage;
  let visit;
  try { visit=JSON.parse(store.getItem('hommio.simulation.visit')); } catch {}
  if (!visit || visit.sn!==sn || !visit.token) { location.replace(entry); throw Error('Simulation visit required.'); }
  const scope='sim:'+sn+':'+visit.device_id+':';
  // Do not read or write the shopper's cart, recommendations or browser identity.
  for (const name of ['localStorage','sessionStorage']) {
    const backing=window[name];
    const keys=()=>Object.keys(backing).filter(k=>k.startsWith(scope));
    Object.defineProperty(window,name,{value:{
      getItem:k=>backing.getItem(scope+k),setItem:(k,v)=>backing.setItem(scope+k,v),
      removeItem:k=>backing.removeItem(scope+k),clear:()=>keys().forEach(k=>backing.removeItem(k)),
      key:i=>keys()[i]?.slice(scope.length)??null,get length(){return keys().length;}
    }});
  }
  const original=window.fetch.bind(window);
  window.fetch=async(input,init)=>{
    const req=new Request(input,init), url=new URL(req.url);
    const prefix='/api/consumer/cards/'+sn;
    if(url.origin!==location.origin || (url.pathname!==prefix&&!url.pathname.startsWith(prefix+'/')))
      return new Response(null,{status:403});
    const headers=new Headers(req.headers);
    headers.set('x-sim-visit',visit.token);
    const options={method:req.method,credentials:'omit',cache:'no-store',signal:req.signal,keepalive:req.keepalive,headers,redirect:'error'};
    if(req.method!=='GET'){
      options.body=await req.text();
      let time=performance.timeOrigin+performance.now();
      if(url.pathname.endsWith('/observation')){
        try{const source=Date.parse(JSON.parse(options.body).time);if(Number.isFinite(source))time=source;}catch{}
      }
      headers.set('x-sim-executed',new Date(time).toISOString());
      headers.set('x-sim-elapsed',String(Math.max(0,Math.round(time-visit.clientStart))));
    }
    return original('/sim'+url.pathname+url.search,options);
  };
  window.open=()=>null;
  document.addEventListener('click',event=>{
    const a=event.target.closest?.('a[href]');
    if(!a)return;
    const target=new URL(a.href,location.href);
    if(target.origin===location.origin && target.pathname.startsWith('/sim/app/p/'+sn))return;
    event.preventDefault();event.stopImmediatePropagation();
    if(target.origin===location.origin && (target.pathname==='/p/'+sn || target.pathname.startsWith('/p/'+sn+'/')))
      location.assign('/sim/app'+target.pathname+target.search);
  },true);
})();
