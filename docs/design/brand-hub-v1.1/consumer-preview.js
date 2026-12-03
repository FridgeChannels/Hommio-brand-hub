// The live consumer application owns its DOM, routes, data and Vite connection.
(() => {
  const H=window.Hub;
  const home=new URL(document.baseURI).pathname==='/brand-ui-assets/' && ['localhost','127.0.0.1'].includes(location.hostname)
    ? 'http://'+location.hostname+':5173/' : 'http://192.168.8.192:5173/';
  H.consumerUrl=path=>new URL(path,home).href;
  const channel='hommio:live-brand-preview';
  const selector='iframe[data-consumer-home]';
  const current=()=>document.querySelector(selector);
  const title=d=>String(d.name||'Brand')+' · Live consumer preview';
  const color=(input,fallback)=>/^#[a-f0-9]{6}$/i.test(input)?input:fallback;
  let timer=0;
  function state(frame,status,mockScope='') {
    if(!frame?.isConnected || frame!==current())return;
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
    clearTimeout(timer);
    if(location.protocol==='file:'){state(frame,'local-file');return}
    state(frame,'loading');
    // An iframe load event can also be delivered for an error document.
    // Wait for the consumer itself to acknowledge before marking it ready.
    timer=setTimeout(()=>state(frame,'unavailable'),6000);
    send(frame,'hello');
  }
  H.consumerFrame=(d={},banners=null)=>{
    queueMicrotask(()=>{const frame=current();if(frame && !frame.dataset.previewState)probe(frame)});
    return '<iframe data-consumer-home title="'+H.h(title(d))+'" src="'+home+'" data-accent="'+color(d.primaryColor,'#B850D1')+
      '" data-coupon-tint="'+color(d.secondaryColor,'#EADBF3')+'" '+(banners===null?'':'data-campaign-banners="'+H.h(JSON.stringify(banners))+'" ')+
      'referrerpolicy="origin" style="display:block;width:100%;height:100%;border:0"></iframe>';
  };
  H.consumerPreview=(d={},heading='Live preview',context='',banners=null,{inline=false,controls=''}={})=>
    '<section class="panel in-identity-preview" aria-labelledby="in-preview-heading">'+
    '<div class="panel-head"><h2 id="in-preview-heading">'+H.h(heading)+'</h2>'+
    (inline?'':'<a class="in-preview-page" href="'+home+'" target="_blank" rel="noopener">Open consumer app ↗</a>')+'</div>'+controls+
    '<div class="in-preview-stage"><div class="in-preview-viewport"><div class="in-preview-screen">'+H.consumerFrame(d,banners)+'</div></div></div>'+
    (context?'<p class="in-preview-note">'+H.h(context)+'</p>':'')+
    '<div class="in-preview-note" id="in-live-status" role="status">Connecting to the consumer dev server…</div></section>';
  H.updateConsumerFrame=(d={})=>{
    const frame=current();if(!frame)return;
    frame.title=title(d);
    frame.dataset.accent=color(d.primaryColor,'#B850D1');
    frame.dataset.couponTint=color(d.secondaryColor,'#EADBF3');
    if(frame.dataset.previewState==='ready')send(frame,'appearance');
  };
  H.retryConsumerFrame=()=>{
    const frame=current();if(!frame)return;
    frame.src=home;
    probe(frame);
  };
  if(typeof document!=='undefined') document.addEventListener('consumer-preview-state',event=>{
    const status=document.getElementById('in-live-status');
    if(!status)return;
    const state=event.detail?.status;
    if(state==='unavailable')status.innerHTML='Start the consumer dev server on port 5173. '+H.button('Reconnect preview','in-retry-preview',{variant:'ghost'});
    else if(state==='local-file')status.innerHTML='<a href="http://127.0.0.1:4178/brand/settings/identity">Open the local workspace to preview live changes ↗</a>';
    else if(state==='ready'){
      const scope=event.detail.mockScope;
      status.innerHTML='Connected to the consumer dev server.'+(scope?'<div class="in-preview-source">'+H.h(scope)+' '+H.mockTag(scope)+'</div>':'');
    }else status.textContent='Connecting to the consumer dev server…';
  });
  H.action?.('in-retry-preview',()=>H.retryConsumerFrame());
  document.addEventListener('load',event=>{if(event.target.matches?.(selector))probe(event.target)},true);
  window.addEventListener('message',event=>{
    const frame=current(),m=event.data;
    if(!frame || event.source!==frame.contentWindow || event.origin!==new URL(frame.src).origin || m?.channel!==channel || location.protocol==='file:')return;
    const mockScope=typeof m.mockScope==='string'?m.mockScope:'';
    if(m.type==='ready'){
      clearTimeout(timer);
      send(frame,'appearance');
      if(frame.hasAttribute('data-campaign-banners'))send(frame,'campaign-banners');
      state(frame,'ready',mockScope);
    }else if(m.type==='source' && frame.dataset.previewState==='ready'){
      state(frame,'ready',mockScope);
    }else if(m.type==='disconnected'){
      clearTimeout(timer);state(frame,'unavailable');
    }
  });
})();
