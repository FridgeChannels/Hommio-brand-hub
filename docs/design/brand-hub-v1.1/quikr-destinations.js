(() => {
  'use strict';
  const H = window.Hub;
  const {h,button} = H;
  const route = '/brand/resources/quikr';
  const live = new URL(document.baseURI).pathname === '/brand-ui-assets/';
  const serviceIds = new Set(['subscription','tracking']);
  let liveRows = null;
  let liveError = '';
  async function shortcutRequest(channel, payload) {
    const path = '/api/admin/quikr?view=shortcuts&delivery=1&channel='+encodeURIComponent(channel);
    const early = payload ? null : window.takeInitialBrandRead?.(path);
    const response = (early && await early) || await fetch(path, {
      credentials:'same-origin', cache:'no-store',
      ...(payload ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)} : {}),
    });
    if(response.status===401) throw new Error('Sign in to view your Quikr settings.');
    const result = await response.json();
    if(!response.ok) throw new Error(result.error || 'Could not read Quikr settings.');
    return result.shortcuts;
  }
  const names = {products:'Find products',offers:'Find offers',subscription:'Manage subscription',tracking:'Track an order',support:'Order support'};
  const serviceTerms = {subscription:'manage subscription, cancel, skip delivery',tracking:'track order, where is my order',support:'refund, return, arrived damaged'};
  const defaultSites = {
    'fieldwork.example':{subscription:'https://fieldwork.example/account',tracking:'https://fieldwork.example/pages/order-tracking',support:'mailto:support@fieldwork.example'},
    'moshlife.com':{subscription:'https://moshlife.com/account',tracking:'https://moshlife.com/pages/order-tracking',support:'mailto:hi@moshlife.com'}
  };
  const recent = new Map();
  let productDrafts = new Map();

  function websiteHost(site) {
    try { return new URL(site).hostname.toLowerCase().replace(/^www\./,''); } catch { return ''; }
  }
  function context() {
    const brand = H.get('identity',{});
    const host = websiteHost(brand.website ?? 'https://fieldwork.example');
    const scope = String(brand.id || brand.brandId || host || 'sample-workspace');
    return {host,brand, key:'quikr.settings.'+scope, channel:H.channel?.() || 'dtc'};
  }
  function parseLink(value,kind) {
    if (!value) return '';
    if (kind === 'support') {
      const email = value.replace(/^mailto:/i,'');
      return /^[^\s@,;:?/#%\\]+@[a-z\d.-]+\.[a-z]{2,}$/i.test(email) ? 'mailto:'+email : '';
    }
    if (kind === 'offers' && /^\/(?!\/)[^\s\\]*$/.test(value)) return value;
    try {
      const url = new URL(value);
      return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  }
  function serviceDefaults(ctx) {
    if(ctx.channel !== 'dtc') return {};
    return H.get('quikr.discovered.'+ctx.host,null)?.links || defaultSites[ctx.host] || {};
  }
  function discover(ctx) {
    if(location.protocol === 'file:' || ctx.channel !== 'dtc' || !ctx.host || ctx.host.endsWith('.example')) return;
    const key = 'quikr.discovered.'+ctx.host;
    const now = Date.now();
    if(now-(recent.get(key) || 0)<60000 || now-(H.get(key,null)?.updated || 0)<3600000) return;
    recent.set(key,now);
    fetch('/api/preview/quikr-destinations?site='+encodeURIComponent('https://'+ctx.host),{credentials:'omit'})
      .then(async response=>{
        if(!response.ok) return;
        const value = await response.json();
        if(!Object.keys(serviceTerms).every(id=>typeof value[id]==='string')) return;
        const links = Object.fromEntries(Object.keys(serviceTerms).map(id=>[id,parseLink(value[id],id)]));
        if(context().host !== ctx.host || context().channel !== ctx.channel) { recent.delete(key); return; }
        H.set(key,{updated:Date.now(),links});
        if(H.ctx.path===route && !document.querySelector('.qk-editor')) H.render();
      }).catch(()=>{ /* Keep the most recently saved defaults when the site is unavailable. */ });
  }
  function groups(ctx) {
    const defaults = live ? {} : serviceDefaults(ctx);
    const catalog = H.resources('products').filter(row=>{
      if(row.brandId!=null) return String(row.brandId)===String(ctx.brand.id ?? ctx.brand.brandId);
      const sample = H.resourceMockScope?.('products',row,['name','url']);
      if(ctx.channel==='amazon') return !sample || ctx.host==='fieldwork.example' || (row.brand && row.brand.toLowerCase()===ctx.brand.name?.toLowerCase());
      if(!sample) return true;
      return websiteHost(row.url)===ctx.host;
    });
    const products = catalog.map(row=>({
      id:'product:'+row.id,name:row.name,product:row,keywords:[row.name,row.tags,...(row.productTypes || [])].filter(Boolean).join(', '),
      url:parseLink(row.url,'products'),sample:H.resourceMockScope?.('products',row,['name','url'])
    }));
    if(!live && !products.length && ctx.channel==='dtc' && ctx.host==='moshlife.com') {
      products.push({id:'product:mosh-peanut-butter-cup',name:'Peanut Butter Cup',product:{id:'mosh-peanut-butter-cup'},
        keywords:'peanut butter, peanut butter cup',url:'https://moshlife.com/products/peanut-butter-cup',
        sample:'MOSH reference product from the Quikr specification. Its official product page has been verified.'});
    }
    const result = {products, offers:[
      {id:'wallet',name:'My coupons',keywords:'my coupons, wallet',url:'/me'},
      {id:'earn',name:'Available offers',keywords:'earn, unlock offers',url:'/me?tab=earn'}
    ]};
    for(const [id,keywords] of Object.entries(serviceTerms))
      result[id] = [{id,keywords,url:defaults[id] || '',sample:!live && ctx.host==='fieldwork.example' && defaults[id] ? 'Sample brand website destination.' : ''}];
    return result;
  }
  function fields(target,overrides) {
    if(live && serviceIds.has(target.id)) {
      const row = liveRows?.find(item=>item.id===target.id);
      return {keywords:target.keywords,url:row?.url || '',override:Boolean(row?.url)};
    }
    const saved = overrides[target.id] || {};
    return {keywords:saved.keywords ?? target.keywords,url:saved.url || target.url,override:Boolean(saved.url)};
  }
  function summary(kind,target,overrides) {
    const {keywords,url,override} = fields(target,overrides);
    const effective = url && target.product && H.resourceOps ? H.resourceOps.jumpUrl({...target.product,url}) : url;
    const blocked = live && serviceIds.has(target.id) && url &&
      liveRows?.find(item=>item.id===target.id)?.cardUrl === null;
    const source = blocked ? 'Saved · unavailable on the card' : override ? 'Brand override' : effective ? 'Hommio default' : 'Needs link';
    const href = effective?.startsWith('/') ? H.consumerUrl(effective) : effective;
    const onCard = live && kind==='offers';
    const link = href&&!onCard ? '<a class="qk-url" href="'+h(href)+'" target="_blank" rel="noopener noreferrer">'+h(effective)+'</a>' : '';
    const tag = target.sample && (!override || target.product) ? H.mockTag?.(target.sample) || '' : '';
    return '<div class="qk-keywords">'+h(keywords)+'</div><div class="qk-destination">'+
      (target.name ? '<strong>'+h(target.name)+'</strong>' : '')+link+
      '<small class="qk-source">'+h(onCard?'Opens on the registered DTC card':source)+' '+tag+'</small></div>';
  }
  function legacyLink(kind,ctx) {
    const purposes = {subscription:/^(subscribe|unsubscribe|subscription)$/i,tracking:/^(tracking|track order)$/i};
    if(!purposes[kind]) return '';
    const values = H.get('quikr-brand-links',[]).filter(entry=>purposes[kind].test(entry.purpose) && websiteHost(entry.url)===ctx.host)
      .map(entry=>parseLink(entry.url,kind)).filter(Boolean);
    const unique = [...new Set(values)];
    return unique.length===1 ? unique[0] : '';
  }
  function editorFields(kind,target,overrides,ctx,term) {
    const state = fields(target,overrides);
    const draft = productDrafts.get(target.id);
    const words = draft?.keywords ?? state.keywords, url = draft?.url ?? state.url;
    const restore = state.override ? button(live ? 'Clear saved link' : 'Use Hommio default','qk-restore',{variant:'ghost'}) : '';
    const previous = !live && !state.override && legacyLink(kind,ctx);
    const usePrevious = previous ? button('Use previous link','qk-fill',{variant:'ghost',attrs:{'data-value':previous}}) : '';
    const suggest = term ? button('Add “'+term+'”','qk-term',{variant:'ghost',attrs:{'data-value':term}}) : '';
    return '<fieldset data-qk-target="'+h(target.id)+'" data-initial-url="'+h(state.url)+'" data-initial-keywords="'+h(state.keywords)+'">'+
      (target.name ? '<legend>'+h(target.name)+'</legend>' : '')+'<div class="qk-fields">'+
      '<label class="field"><span>Keywords</span><input name="keywords" value="'+h(words)+'" required></label>'+
      '<label class="field"><span>Destination link</span><input name="url" value="'+h(url)+'" spellcheck="false" placeholder="'+
      (kind==='support'?'support@brand.com':kind==='offers'?'/me':'https://')+'"></label></div><div class="qk-tools">'+suggest+restore+usePrevious+'</div></fieldset>';
  }
  function editor(kind,targets,selected,overrides,ctx,term) {
    const selector = kind==='products' ? '<label class="field qk-selector"><span>Product</span><select aria-label="Product" data-change="qk-product">'+
      targets.map(target=>'<option value="'+h(target.product.id)+'" '+(target===selected?'selected':'')+'>'+h(target.name)+
        (target.product.marketplace?' · '+h(target.product.marketplace):'')+'</option>').join('')+'</select></label>' : '';
    const rows = kind==='products' ? [selected] : targets;
    return '<form class="qk-editor" data-kind="'+kind+'">'+selector+'<div class="qk-inputs">'+
      rows.map(target=>editorFields(kind,target,overrides,ctx,term)).join('')+'</div>'+
      '<p class="res-error" role="alert" hidden></p><div class="qk-actions">'+button('Cancel','qk-close')+
      '<button type="submit" class="btn primary">Save</button></div></form>';
  }
  function page(path,q) {
    productDrafts.clear();
    if(live && !liveRows) return H.head({title:'Quikr'})+
      '<div id="quikr-live-status" aria-live="polite">'+(liveError
        ? '<p role="alert">'+h(liveError)+'</p>'+H.link('Sign in','/login')+button('Try again','qk-reload')
        : '<p>Loading Quikr settings…</p>')+'</div>';
    const ctx = context(), all = groups(ctx), saved = live ? {} : H.get(ctx.key,{});
    const term = q.get('term') || '';
    const old = q.has('intent') && H.resources('quikr').find(rule=>rule.id===q.get('intent'));
    const editing = q.get('edit') || (old ? 'products' : '');
    const productId = q.get('product') || old?.product;
    const product = all.products.find(t=>t.product.id===productId) || all.products[0];
    if(!live && typeof document!=='undefined') queueMicrotask(()=>discover(ctx));
    const rows = Object.entries(names).filter(([kind])=>!live||ctx.channel!=='amazon'||kind!=='offers').map(([kind,name])=>{
      const targets = all[kind], visible = kind==='products' && product ? [product] : targets;
      const canEdit=targets.length&&(!live||kind!=='offers');
      const isEditing = kind===editing && canEdit;
      const edit = canEdit && !isEditing ? button('Edit','qk-edit',{attrs:{'data-kind':kind}}) : '';
      const lines = visible.map((t,index)=>'<div class="qk-line">'+(index?'':('<h2>'+name+'</h2>'))+
        summary(kind,t,saved)+(index?'':('<div class="qk-edit">'+edit+'</div>'))+'</div>').join('');
      return '<section class="qk-row" aria-label="'+name+'">'+(lines || '<h2>'+name+'</h2><p class="muted">No products in this channel.</p>')+
        (isEditing?editor(kind,targets,product,saved,ctx,term):'')+'</section>';
    }).join('');
    return H.head({title:'Quikr',desc:'Review the keywords and links customers use for each request.'})+
      (term?'<p class="qk-query">Search term from analytics <strong>'+h(term)+'</strong></p>':'')+
      '<div class="panel qk-list"><div aria-hidden="true" class="qk-line qk-labels"><span>Capability</span><span>Keywords</span><span>Destination link</span></div>'+rows+'</div>';
  }
  H.page(route,page);
  H.action('qk-reload',()=>{ liveError=''; H.render(); });
  H.afterRender(()=>{
    if(!live)return;
    if(H.ctx.path!==route){ liveRows=null; liveError=''; return; }
    const status=document.getElementById('quikr-live-status');
    if(!status || liveError)return;
    shortcutRequest(context().channel).then(rows=>{
      if(status.isConnected){ liveRows=rows; H.render(); }
    }).catch(error=>{
      if(status.isConnected){ liveError=error.message; H.render(); }
    });
  });
  function navigate(kind) {
    productDrafts.clear();
    const q = new URLSearchParams(H.ctx.query);
    q.delete('intent');q.delete('product');
    if(kind) q.set('edit',kind); else q.delete('edit');
    H.go(route+(q.size?'?'+q:''));
    if(kind) document.querySelector('.qk-editor input')?.focus();
  }
  H.action('qk-edit',el=>navigate(el.dataset.kind));
  H.action('qk-close',()=>navigate(''));
  function readDraft(block) {
    const {initialKeywords,initialUrl} = block.dataset;
    return {keywords:block.querySelector('[name=keywords]').value.trim(),url:block.querySelector('[name=url]').value.trim(),
      initialKeywords,initialUrl,restore:block.dataset.restore==='yes'};
  }
  H.action('qk-product',el=>{
    const form = el.closest('form'), block = form.querySelector('fieldset');
    productDrafts.set(block.dataset.qkTarget,readDraft(block));
    const ctx = context(), target = groups(ctx).products.find(item=>item.product.id===el.value);
    if(!target) return;
    form.querySelector('.qk-inputs').innerHTML=editorFields('products',target,H.get(ctx.key,{}),ctx,H.ctx.query.get('term'));
    if(productDrafts.get(target.id)?.restore) form.querySelector('fieldset').dataset.restore='yes';
    form.querySelector('[role=alert]').hidden=true;
  });
  H.action('qk-term',el=>{
    const input = el.closest('fieldset').querySelector('[name=keywords]');
    const terms = input.value.split(',').map(word=>word.trim()).filter(Boolean);
    if(!terms.some(word=>word.toLowerCase()===el.dataset.value.toLowerCase())) terms.push(el.dataset.value);
    input.value=terms.join(', '); input.focus();
  });
  H.action('qk-fill',el=>{
    const block = el.closest('fieldset');
    block.dataset.restore='';
    block.querySelector('[name=url]').value=el.dataset.value;
  });
  H.action('qk-restore',el=>{
    const block = el.closest('fieldset');
    const target = groups(context())[el.closest('form').dataset.kind].find(t=>t.id===block.dataset.qkTarget);
    block.dataset.restore='yes';
    block.querySelector('[name=url]').value=target?.url || '';
  });
  if(typeof document==='undefined') return;
  document.addEventListener('input',event=>{
    if(event.target.matches('.qk-editor [name=url]')) event.target.closest('fieldset').dataset.restore='';
  });
  document.addEventListener('submit',async event=>{
    const form=event.target;
    if(!form.matches('.qk-editor')) return;
    event.preventDefault();
    const kind=form.dataset.kind, ctx=context(), saved={...H.get(ctx.key,{})}, targets=groups(ctx)[kind];
    const drafts=new Map(kind==='products'?productDrafts:[]);
    for(const block of form.querySelectorAll('fieldset')) drafts.set(block.dataset.qkTarget,readDraft(block));
    const error=form.querySelector('[role=alert]');
    if(live){
      const fail=message=>{error.textContent=message;error.hidden=false;};
      if(!serviceIds.has(kind)) return fail('This capability does not yet have a live save operation.');
      const draft=drafts.get(kind);
      const row=liveRows.find(item=>item.id===kind);
      if(!draft || !row)return fail('Could not read the saved shortcut.');
      if(draft.keywords!==draft.initialKeywords)return fail('Keyword changes are not available for this shortcut yet.');
      const url=draft.restore?'':draft.url;
      const parsed=parseLink(url,kind);
      if(url && !parsed.startsWith('https://'))return fail('Enter a public HTTPS destination.');
      const submit=form.querySelector('[type=submit]');
      if(submit.disabled)return;
      submit.disabled=true;
      try{
        const rows=await shortcutRequest(ctx.channel,{action:'save-shortcut',channel:ctx.channel,id:kind,label:row.label,url});
        if(!form.isConnected)return;
        liveRows=rows;
        navigate('');H.toast('Quikr settings saved');
      }catch(err){if(form.isConnected)fail(err.message);}
      finally{submit.disabled=false;}
      return;
    }
    for(const [id,draft] of drafts) {
      const target=targets.find(t=>t.id===id);
      if(!target) continue;
      const entry={...saved[id]};
      if(!draft.keywords || (!draft.restore && draft.url!==draft.initialUrl && !parseLink(draft.url,kind))) {
        error.textContent=(target.name?target.name+' · ':'')+(!draft.keywords?'Enter keywords.':
          kind==='support'?'Enter a support email address.':'Enter a valid destination link.');
        error.hidden=false;return;
      }
      if(draft.keywords!==draft.initialKeywords) entry.keywords=draft.keywords;
      if(draft.restore) delete entry.url;
      else if(draft.url!==draft.initialUrl) {
        const url=parseLink(draft.url,kind);
        if(url===target.url) delete entry.url; else entry.url=url;
      }
      saved[id]=entry;
    }
    try { H.set(ctx.key,saved,{requirePersistence:true}); }
    catch { error.textContent='Could not save these changes in this browser. Please try again.';error.hidden=false;return; }
    navigate('');H.toast('Quikr settings saved');
  });
})();
