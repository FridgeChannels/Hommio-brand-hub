// Loaded only in the /sim/app build, before the normal consumer bundle.
(() => {
  const sn = location.pathname.split('/')[4];
  const entry = '/sim/p/'+encodeURIComponent(sn);
  const store = window.sessionStorage;
  let visit;
  try { visit=JSON.parse(store.getItem('hommio.simulation.visit')); } catch {}
  if (!visit || visit.sn!==sn || !visit.token) { location.replace(entry); throw Error('Simulation visit required.'); }
  const bundle=document.currentScript?.dataset.main;
  const start=Date.parse(visit.simulatedStart);
  // Only wallet business dates follow the visit. Never change Date.now(), expiry of credentials or analytics receipts.
  if(Number.isFinite(start)&&Number.isFinite(visit.clientStart))Object.defineProperty(window,'hommioRewardClock',{
    value:()=>start+Math.max(0,performance.timeOrigin+performance.now()-visit.clientStart)
  });
  const scope='sim:'+sn+':'+visit.device_id.length+':'+visit.device_id+':';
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
    const intent=url.pathname==='/api/consumer/quikr/intent' && req.method==='POST' && req.headers.get('x-quikr-intent')==='1';
    if(url.origin!==location.origin || (!intent&&url.pathname!==prefix&&!url.pathname.startsWith(prefix+'/')))
      return new Response(null,{status:403});
    // The gateway issued these settings with this visit. Reuse them only for
    // its initial lookup. Writes always check the live switch in the database.
    if(req.method==='GET' && url.pathname===prefix+'/observation' && visit.observation &&
       performance.timeOrigin+performance.now()-visit.clientStart<30000)
      return Response.json(visit.observation);
    const headers=new Headers(req.headers);
    headers.set('x-sim-visit',visit.token);
    const account=['/me','/earn-actions','/connect','/disconnect'].includes(url.pathname.slice(prefix.length));
    const options={method:req.method,credentials:account?'same-origin':'omit',cache:'no-store',signal:req.signal,keepalive:req.keepalive,headers,redirect:'error'};
    if(account)headers.set('x-sim-elapsed',String(Math.max(0,Math.round(performance.timeOrigin+performance.now()-visit.clientStart))));
    if(req.method!=='GET'){
      options.body=await req.text();
      let time=performance.timeOrigin+performance.now();
      if(url.pathname.endsWith('/observation')){
        try{const source=Date.parse(JSON.parse(options.body).time);if(Number.isFinite(source))time=source;}catch{}
      }
      headers.set('x-sim-executed',new Date(time).toISOString());
      headers.set('x-sim-elapsed',String(Math.max(0,Math.round(time-visit.clientStart))));
    }
    const response=await original(intent?'/sim'+prefix+'/quikr/intent':'/sim'+url.pathname+url.search,options);
    if(response.headers.get('X-Sim-Expired')==='1') {
      if(JSON.parse(store.getItem('hommio.simulation.visit')||'null')?.visit===visit.visit)
        store.removeItem('hommio.simulation.visit');
      location.replace(entry);
    }
    return response;
  };
  // The Hommio test store publishes product links on its Shopify domain and
  // accepts cart handoffs on its primary domain. Do not open other storefronts.
  // Never forward the simulation identity, visit key or an account token.
  const open=window.open?.bind(window);
  function storeParams(target) {
    return !target.username && !target.password && !target.hash &&
      [...target.searchParams.keys()].every(k=>/^(utm_[a-z0-9_]+|discount)$/.test(k));
  }
  function testCart(target) {
    return target.origin==='https://shop.hommio.ai' && storeParams(target) &&
      /^\/cart\/[1-9]\d{0,19}:[1-9]\d*(?:,[1-9]\d{0,19}:[1-9]\d*)*$/.test(target.pathname);
  }
  window.open=(url,target,features)=>{
    if(typeof url!=='string'||target!=='_blank'||features!=='noopener,noreferrer')return null;
    try {
      const dest=new URL(url);
      if(testCart(dest))return open(dest.href,target,features);
    }catch{}
    return null;
  };
  let startingLogin=false;
  async function protectNavigation(event) {
    const link=event.target.closest?.('a[href]');
    if(!link)return;
    const target=new URL(link.href,location.href);
    const card='/p/'+sn;
    if(target.origin===location.origin && target.pathname==='/api/consumer/cards/'+sn+'/connect'){
      event.preventDefault();
      // Let the wallet remember the current coupon goal before leaving for Shopify.
      if(startingLogin)return;
      startingLogin=true;
      try{
        const r=await window.fetch(target.href);
        if(r.headers.get('X-Sim-Expired')==='1')return;
        if(!r.ok)throw Error('Sign-in unavailable');
        const {authorize}=await r.json();
        const provider=new URL(authorize);
        if(provider.protocol!=='https:'||provider.username||provider.password)throw Error('Invalid provider');
        location.assign(provider.href);
      }catch{ location.assign('/sim/app'+card+'/coupons?connect=shop_unavailable'); }
      finally{startingLogin=false;}
      return;
    }
    const within=path=>target.pathname===path || target.pathname.startsWith(path+'/');
    if(target.origin===location.origin && within('/sim/app'+card))return;
    if(link.matches('a.cart-checkout[target="_blank"][rel~="noreferrer"]') && testCart(target))return;
    if(link.matches('a.store-buy[target="_blank"][rel~="noreferrer"]') &&
       ['https://shop.hommio.ai','https://bmyvk3-td.myshopify.com'].includes(target.origin) &&
       storeParams(target) && /^\/products\/[a-z0-9][a-z0-9-]{0,254}\/?$/.test(target.pathname))return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if(target.origin===location.origin && within(card))
      location.assign('/sim/app'+target.pathname+target.search+target.hash);
  }
  document.addEventListener('click',protectNavigation,true);
  document.addEventListener('auxclick',protectNavigation,true);
  window.addEventListener('pageshow',event=>{
    if(event.persisted)location.reload();
  });
  if(bundle) void import(bundle);
})();
