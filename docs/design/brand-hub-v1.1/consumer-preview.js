// The live consumer application owns its DOM, routes, data and Vite connection.
(() => {
  const H=window.Hub;
  const home=new URL(document.baseURI).pathname==='/brand-ui-assets/' && ['localhost','127.0.0.1'].includes(location.hostname)
    ? 'http://'+location.hostname+':5173/' : 'http://192.168.8.192:5173/';
  H.consumerUrl=path=>new URL(path,home).href;
  const channel='hommio:live-brand-preview';
  const selector='iframe[data-consumer-home]';
  const current=()=>document.querySelector('dialog[open] '+selector)||document.querySelector(selector);
  const title=d=>String(d.name||'Brand')+' · Live consumer preview';
  const color=(input,fallback)=>/^#[a-f0-9]{6}$/i.test(input)?input:fallback;
  const theme=getComputedStyle(document.documentElement);
  const defaults={
    primaryColor:theme.getPropertyValue('--primary').trim().toUpperCase(),
    secondaryColor:theme.getPropertyValue('--selected-background').trim().toUpperCase()
  };
  H.defaultPreviewColors=defaults;
  const timers=new WeakMap();
  let previewHeadingId=0;
  function state(frame,status,mockScope='') {
    if(!frame?.isConnected)return;
    if(frame.dataset.previewState===status && frame.dataset.mockScope===mockScope)return;
    frame.dataset.previewState=status;
    frame.dataset.mockScope=mockScope;
    document.dispatchEvent(new CustomEvent('consumer-preview-state',{detail:{status,frame,mockScope}}));
  }
  function send(frame,type) {
    const message={channel,type};
    if(type==='appearance'){
      message.accent=frame.dataset.accent;
      message.couponTint=frame.dataset.couponTint;
    }
    if(type==='campaign-banners')message.banners=JSON.parse(frame.dataset.campaignBanners);
    frame.contentWindow?.postMessage(message,new URL(frame.src).origin);
  }
  function probe(frame) {
    clearTimeout(timers.get(frame));
    if(location.protocol==='file:'){state(frame,'local-file');return}
    state(frame,'loading');
    // An iframe load event can also be delivered for an error document.
    // Wait for the consumer itself to acknowledge before marking it ready.
    timers.set(frame,setTimeout(()=>state(frame,'unavailable'),6000));
    send(frame,'hello');
  }
  H.consumerFrame=(d={},banners=null,path='/')=>{
    queueMicrotask(()=>document.querySelectorAll(selector+':not([data-preview-state])').forEach(probe));
    return '<iframe data-consumer-home title="'+H.h(title(d))+'" src="'+H.h(H.consumerUrl(path))+'" data-accent="'+color(d.primaryColor,defaults.primaryColor)+
      '" data-coupon-tint="'+color(d.secondaryColor,defaults.secondaryColor)+'" '+(banners===null?'':'data-campaign-banners="'+H.h(JSON.stringify(banners))+'" ')+
      'referrerpolicy="origin" style="display:block;width:100%;height:100%;border:0"></iframe>';
  };
  H.consumerPreview=(d={},heading='Live preview',context='',banners=null,{inline=false,controls='',path='/'}={})=>{
    const headingId=heading?'in-preview-heading-'+(++previewHeadingId):'overlay-title';
    return '<section class="panel in-identity-preview" aria-labelledby="'+headingId+'">'+
    (heading?'<div class="panel-head"><h2 id="'+headingId+'">'+H.h(heading)+'</h2>'+
    (inline?'':'<a class="in-preview-page" href="'+H.h(H.consumerUrl(path))+'" target="_blank" rel="noopener">Open consumer app ↗</a>')+'</div>':'')+controls+
    '<div class="in-preview-stage"><div class="in-preview-viewport"><div class="in-preview-screen">'+H.consumerFrame(d,banners,path)+'</div></div></div>'+
    (context?'<p class="in-preview-note">'+H.h(context)+'</p>':'')+
    '<div class="in-preview-note" data-in-live-status role="status">Connecting to the consumer dev server…</div></section>';
  };
  H.updateConsumerFrame=(d={})=>{
    const frame=current();if(!frame)return;
    frame.title=title(d);
    frame.dataset.accent=color(d.primaryColor,defaults.primaryColor);
    frame.dataset.couponTint=color(d.secondaryColor,defaults.secondaryColor);
    if(frame.dataset.previewState==='ready')send(frame,'appearance');
  };
  H.retryConsumerFrame=(frame=current())=>{
    if(!frame)return;
    frame.src=frame.getAttribute("src");
    probe(frame);
  };
  if(typeof document!=='undefined') document.addEventListener('consumer-preview-state',event=>{
    const status=event.detail.frame.closest('.in-identity-preview')?.querySelector('[data-in-live-status]');
    if(!status)return;
    const state=event.detail?.status;
    if(state==='unavailable')status.innerHTML='Start the consumer dev server on port 5173. '+H.button('Reconnect preview','in-retry-preview',{variant:'ghost'});
    else if(state==='local-file')status.innerHTML='<a href="http://127.0.0.1:4178/brand/settings/identity">Open the local workspace to preview live changes ↗</a>';
    else if(state==='ready'){
      const scope=event.detail.mockScope;
      status.innerHTML='Connected to the consumer dev server.'+(scope?'<div class="in-preview-source">'+H.h(scope)+' '+H.mockTag(scope)+'</div>':'');
    }else status.textContent='Connecting to the consumer dev server…';
  });
  H.action?.('in-retry-preview',el=>H.retryConsumerFrame(el.closest('.in-identity-preview')?.querySelector(selector)));
  document.addEventListener('load',event=>{if(event.target.matches?.(selector))probe(event.target)},true);
  window.addEventListener('message',event=>{
    const m=event.data;
    if(m?.channel!==channel||location.protocol==='file:')return;
    const frame=Array.from(document.querySelectorAll(selector)).find(frame=>frame.contentWindow===event.source);
    if(!frame||event.origin!==new URL(frame.src).origin)return;
    const mockScope=typeof m.mockScope==='string'?m.mockScope:'';
    if(m.type==='ready'){
      clearTimeout(timers.get(frame));
      send(frame,'appearance');
      if(frame.hasAttribute('data-campaign-banners'))send(frame,'campaign-banners');
      state(frame,'ready',mockScope);
    }else if(m.type==='source' && frame.dataset.previewState==='ready'){
      state(frame,'ready',mockScope);
    }else if(m.type==='disconnected'){
      clearTimeout(timers.get(frame));state(frame,'unavailable');
    }
  });
})();
