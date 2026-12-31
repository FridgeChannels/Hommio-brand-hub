// The live consumer application owns its DOM, routes, data and Vite connection.
(() => {
  const H=window.Hub;
  const local=['localhost','127.0.0.1'].includes(location.hostname);
  const hosted=new URL(document.baseURI).pathname==='/brand-ui-assets/';
  const home=hosted ? (local?'http://'+location.hostname+':5173/':null) : 'http://192.168.8.192:5173/';
  H.consumerUrl=(path,origin)=>{
    const supplied=origin && new URL(origin);
    const base=supplied && !(hosted && local && ['localhost','127.0.0.1'].includes(supplied.hostname)) ? supplied : home;
    return base ? new URL(path,base).href : null;
  };
  const channel='hommio:live-brand-preview';
  const selector='iframe[data-consumer-home]:not([data-community-sandbox])';
  const current=()=>document.querySelector('dialog[open] '+selector)||document.querySelector(selector);
  const title=d=>String(d.name||'Brand')+' · Live consumer preview';
  const color=(input,fallback)=>/^#[a-f0-9]{6}$/i.test(input)?input:fallback;
  const theme=getComputedStyle(document.documentElement);
  const defaults={
    primaryColor:theme.getPropertyValue('--default-primary').trim().toUpperCase(),
    secondaryColor:theme.getPropertyValue('--default-selected-background').trim().toUpperCase()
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
    if(frame.hasAttribute('srcdoc'))return;
    if(location.protocol==='file:'){state(frame,'local-file');return}
    if(new URL(frame.src).protocol==='https:'){state(frame,'ready');return}
    state(frame,'loading');
    // An iframe load event can also be delivered for an error document.
    // Wait for the consumer itself to acknowledge before marking it ready.
    timers.set(frame,setTimeout(()=>state(frame,'unavailable'),6000));
    send(frame,'hello');
  }
  H.consumerFrame=(d={},banners=null,path='/',origin,snapshot,survey=false)=>{
    if(typeof snapshot==='string'){
      const nonce=survey?(window.crypto.randomUUID?.()||Math.random().toString(36).slice(2)):'';
      const script=survey?`<script nonce="${nonce}">
        document.querySelector("form").addEventListener("submit",function(event){
          event.preventDefault();
          const questions=[...this.querySelectorAll("[data-survey-answer]")];
          const answered=question=>!!question.querySelector("input:checked")||!!question.querySelector("input[type=text]")?.value.trim();
          const missing=questions.find(question=>question.hasAttribute("data-answer-required")&&!answered(question));
          document.querySelector("output").textContent=missing?"Answer "+missing.querySelector("legend").textContent+" before continuing.":
            this.dataset.requireOne==="true"&&!questions.some(answered)?"Answer one question to complete the survey.":
            "Survey complete. Thank you for sharing your preferences.";
          if(missing)missing.querySelector("input")?.focus();
        })
      </script>`:'';
      const css='body{font:16px/1.5 system-ui;margin:0;padding:24px;color:#252435;background:#fff}h1{font-size:25px;line-height:1.15}img{display:block;width:100%;height:auto;border-radius:10px}fieldset{border:0;padding:8px 0}label{display:block;margin:8px 0}article{padding:16px 0}button{font:inherit;padding:8px 14px}output{display:block;margin-top:8px}'
        +(survey?'[data-survey-answer] input[type=text]{box-sizing:border-box;width:100%;padding:8px;font:inherit}[data-survey-answer=rating]>div{display:flex;flex-wrap:wrap;gap:5px}[data-survey-answer=rating] label{display:grid;justify-items:center;align-content:center;gap:3px;margin:0;min-width:30px;min-height:44px;border:1px solid #aaa;border-radius:6px}[data-survey-answer=rating] label:has(:checked){background:#f4e7df;border-color:#9c432d}[data-survey-answer=rating] input{margin:0;accent-color:#9c432d}':'');
      const policy="default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none';"+(nonce?" script-src 'nonce-"+nonce+"'":"");
      const page='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'+policy+'"><style>'+css+'</style>'+snapshot+script;
      return '<iframe data-consumer-home title="'+H.h(title(d))+'" sandbox="'+(survey?'allow-scripts allow-forms':'')+'" srcdoc="'+H.h(page)+'" style="display:block;width:100%;height:100%;border:0"></iframe>';
    }
    queueMicrotask(()=>document.querySelectorAll(selector+':not([data-preview-state])').forEach(probe));
    return '<iframe data-consumer-home title="'+H.h(title(d))+'" src="'+H.h(H.consumerUrl(path,origin))+'" data-accent="'+color(d.primaryColor,defaults.primaryColor)+
      '" data-coupon-tint="'+color(d.secondaryColor,defaults.secondaryColor)+'" '+(banners===null?'':'data-campaign-banners="'+H.h(JSON.stringify(banners))+'" ')+
      'referrerpolicy="origin" style="display:block;width:100%;height:100%;border:0"></iframe>';
  };
  H.consumerPreview=(d={},heading='Live preview',context='',banners=null,{inline=false,controls='',path='/',origin,document:snapshot,survey=false,sandboxFeed}={})=>{
    const isolated=sandboxFeed&&H.amazonEnvironment?.active();
    const frame=isolated?'<iframe title="Community consumer preview" data-consumer-home data-community-sandbox sandbox="allow-scripts" referrerpolicy="no-referrer" style="display:block;width:100%;height:100%;border:0"></iframe>':
      H.consumerFrame(d,banners,path,origin,snapshot,survey);
    const headingId=heading?'in-preview-heading-'+(++previewHeadingId):'overlay-title';
    return '<section class="panel in-identity-preview" aria-labelledby="'+headingId+'">'+
    (heading?'<div class="panel-head"><h2 id="'+headingId+'">'+H.h(heading)+'</h2>'+
    (inline?'':'<a class="in-preview-page" href="'+H.h(H.consumerUrl(path,origin))+'" target="_blank" rel="noopener">Open consumer app ↗</a>')+'</div>':'')+controls+
    '<div class="in-preview-stage"><div class="in-preview-viewport"><div class="in-preview-screen">'+frame+'</div></div></div>'+
    (context?'<p class="in-preview-note">'+H.h(context)+'</p>':'')+
    (isolated||typeof snapshot==='string'?'':'<div class="in-preview-note" data-in-live-status role="status">Connecting to the consumer app…</div>')+'</section>';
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
    if(state==='unavailable')status.innerHTML='Could not connect to the consumer app. '+H.button('Reconnect preview','in-retry-preview',{variant:'ghost'});
    else if(state==='local-file')status.innerHTML='<a href="http://127.0.0.1:4180/brand/settings/preview">Open the signed-in Brand Hub ↗</a>';
    else if(state==='ready'){
      const scope=event.detail.mockScope;
      status.innerHTML=scope?'<div class="in-preview-source">'+H.h(scope)+' '+H.mockTag(scope)+'</div>':'';
    }else status.textContent='Connecting to the consumer app…';
  });
  H.action?.('in-retry-preview',el=>H.retryConsumerFrame(el.closest('.in-identity-preview')?.querySelector(selector)));
  document.addEventListener('load',event=>{if(event.target.matches?.(selector))probe(event.target)},true);
  window.addEventListener('message',event=>{
    const m=event.data;
    if(m?.channel!==channel||location.protocol==='file:')return;
    const frame=Array.from(document.querySelectorAll(selector+'[src]')).find(frame=>frame.contentWindow===event.source);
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
