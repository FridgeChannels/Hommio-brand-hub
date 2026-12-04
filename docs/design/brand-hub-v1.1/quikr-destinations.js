(() => {
  'use strict';
  const H = window.Hub;
  const {h, button} = H;
  const route = '/brand/resources/quikr';
  const live = new URL(document.baseURI).pathname === '/brand-ui-assets/';
  const capabilities = {
    products: 'Find products', offers: 'Find offers', subscription: 'Manage subscription',
    tracking: 'Track an order', support: 'Order support',
  };
  const offers = [
    {id:'wallet', name:'My coupons', keywords:['my coupons','wallet'], url:'/me'},
    {id:'earn', name:'Available offers', keywords:['earn','unlock offers'], url:'/me?tab=earn'},
  ];
  const services = {
    subscription: ['manage subscription','cancel','skip delivery'],
    tracking: ['track order','where is my order'],
    support: ['refund','return','arrived damaged'],
  };
  const sampleSites = {
    'fieldwork.example': {subscription:'https://fieldwork.example/account',tracking:'https://fieldwork.example/pages/order-tracking'},
    'moshlife.com': {subscription:'https://moshlife.com/account',tracking:'https://moshlife.com/pages/order-tracking'},
  };
  const recent = new Map();
  let liveState;
  let visibleRoutes = [];
  let productsExpanded = false;
  let draft;
  let editor;
  let confirmation;

  async function shortcutRequest(channel,payload) {
    const path='/api/admin/quikr?view=shortcuts&delivery=1&channel='+encodeURIComponent(channel);
    const early=!payload && window.takeInitialBrandRead?.(path);
    const response=(early && await early) || await fetch(path,{
      credentials:'same-origin',cache:'no-store',
      ...(payload ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)} : {}),
    });
    if(response.status===401) throw new Error('Sign in to view your Quikr settings.');
    const result=await response.json();
    if(!response.ok) throw new Error(result.error || 'Could not read Quikr settings.');
    if(!Array.isArray(result.shortcuts)) throw new Error('Quikr settings are unavailable. Please try again.');
    return result.shortcuts;
  }

  function websiteHost(site) {
    try { return new URL(site).hostname.toLowerCase().replace(/^www\./,''); }
    catch { return ''; }
  }

  function context() {
    const account=liveState?.account.value;
    const brand=live ? account?.customer ?? {} : H.get('identity',{});
    const host=websiteHost(brand.website ?? 'https://fieldwork.example');
    const key=live
      ? brand.id!=null && 'quikr.request-drafts.'+brand.id+'.'+(account.authUser?.id ?? 'brand-admin')
      : 'quikr.settings.'+String(brand.id || brand.brandId || host || 'sample-workspace');
    return {brand,host,key,channel:H.channel()};
  }

  function validDestination(value,allowRelative=false) {
    if(!value || value.length>2048 || /[\s\\\u0000-\u001f\u007f]/u.test(value)) return '';
    if(allowRelative && /^\/(?!\/)/.test(value)) return value;
    if(!/^https:\/\/[^/?#]/i.test(value)) return '';
    try {
      const url=new URL(value);
      return url.protocol==='https:' && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  }

  function uniqueKeywords(value) {
    const words=Array.isArray(value) ? value : String(value ?? '').split(',');
    const seen=new Set();
    return words.map(word=>String(word).trim()).filter(word=>{
      const key=word.toLowerCase();
      if(!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function discoveryKey(ctx) { return 'quikr.discovered.'+ctx.host; }
  function discover(ctx) {
    if(location.protocol==='file:' || ctx.channel!=='dtc' || !ctx.host || ctx.host.endsWith('.example')) return;
    const key=discoveryKey(ctx), now=Date.now();
    if(now-(recent.get(key) || 0)<60000 || now-(H.get(key,null)?.updated || 0)<3600000) return;
    recent.set(key,now);
    fetch('/api/preview/quikr-destinations?site='+encodeURIComponent('https://'+ctx.host),{credentials:'omit'})
      .then(async response=>{
        if(!response.ok) return;
        const links=await response.json();
        if(!Object.keys(services).every(id=>typeof links[id]==='string')) return;
        if(context().host!==ctx.host || H.channel()!==ctx.channel) { recent.delete(key); return; }
        H.set(key,{updated:Date.now(),links});
        if(H.ctx.path===route) H.render();
      }).catch(()=>{ /* Keep the last known defaults when discovery fails. */ });
  }

  function productRoutes(ctx) {
    const catalog=live ? liveState.products.value ?? [] : H.resources('products',{localSample:true});
    const items=catalog.filter(row=>{
      if(['draft','archived'].includes(row.status)) return false;
      if(live) return Boolean(row.title && validDestination(row.url));
      if(row.brandId!=null) return String(row.brandId)===String(ctx.brand.id ?? ctx.brand.brandId);
      if(!H.resourceMockScope?.('products',row,['name','url'])) return true;
      if(ctx.channel==='amazon') return ctx.host==='fieldwork.example' || row.brand?.toLowerCase()===ctx.brand.name?.toLowerCase();
      return websiteHost(row.url)===ctx.host;
    }).map(row=>({
      id:'product:'+row.id,name:row.title ?? row.name,product:row,url:validDestination(row.url),
      keywords:uniqueKeywords([row.name,...String(row.tags ?? '').split(','),...(row.productTypes || [])].filter(Boolean)),
      sample:!live && H.resourceMockScope?.('products',row,['name','url']),
    }));
    if(!live && !items.length && ctx.channel==='dtc' && ctx.host==='moshlife.com') {
      items.push({id:'product:mosh-peanut-butter-cup',name:'Peanut Butter Cup',url:'https://moshlife.com/products/peanut-butter-cup',
        keywords:['peanut butter','peanut butter cup'],sample:'MOSH reference product.'});
    }
    return items;
  }

  function buildRoutes(ctx) {
    const defaults=ctx.channel==='dtc' && !live ? H.get(discoveryKey(ctx),null)?.links || sampleSites[ctx.host] || {} : {};
    return {
      products:productRoutes(ctx),
      offers:ctx.channel==='amazon' ? [] : offers,
      ...Object.fromEntries(Object.entries(services).map(([id,keywords])=>[id,[
        {id,keywords,url:validDestination(defaults[id])},
      ]])),
    };
  }

  function configure(kind,target,saved,canEdit) {
    const shortcut=live && liveState.shortcuts.value?.find(item=>item.id===target.id);
    const stored=saved[target.id] ?? {};
    const defaultUrl=target.url || '';
    const defaultName=target.name || capabilities[kind];
    const serviceUrl=validDestination(shortcut?.url);
    const published={name:shortcut?.label || defaultName,url:serviceUrl || defaultUrl,override:Boolean(serviceUrl)};
    const destinationDraft=live && stored.destination;
    const browserDraft=live && Boolean(destinationDraft || stored.keywords?.length);
    const sampleUrl=!live ? validDestination(stored.url,true) : '';
    return {
      ...target,kind,shortcut,defaultUrl,defaultName,published,destinationDraft,browserDraft,canEdit,
      override:destinationDraft ? Boolean(destinationDraft.url && (destinationDraft.url!==defaultUrl || destinationDraft.name!==defaultName))
        : published.override || Boolean(sampleUrl),
      name:destinationDraft?.name ?? ((sampleUrl && stored.name) || published.name),
      url:destinationDraft?.url ?? (sampleUrl || published.url),
      keywords:uniqueKeywords(stored.keywords ?? (live ? [] : target.keywords)),
    };
  }

  function chip(word,index) {
    const remove=index===undefined ? '' : '<button type="button" class="qk-remove" data-do="qk-remove" data-index="'+index+
      '" aria-label="'+h('Remove '+word)+'">'+H.icon('close',14)+'</button>';
    return '<span class="qk-chip"><span>'+h(word)+'</span>'+remove+'</span>';
  }
  function destinationSummary(item) {
    const raw=item.url && item.product && !live && H.resourceOps
      ? H.resourceOps.jumpUrl({...item.product,url:item.url}) : item.url;
    const effective=validDestination(raw,true);
    const onCard=live && item.kind==='offers';
    const href=!onCard && (effective.startsWith('/') ? H.consumerUrl(effective) : effective);
    const link=href ? '<a class="qk-url" href="'+h(href)+'" target="_blank" rel="noopener noreferrer">'+h(effective)+'</a>' :
      onCard && effective ? '<span class="qk-url">'+h(effective)+'</span>' : '';
    const onCardNote=onCard ? '<small class="qk-source">Opens on the registered DTC card</small>' : '';
    const status=item.override ? H.badge('Brand override') : effective ? H.badge('Hommio default') : H.badge('Needs link','warning');
    const unavailable=item.shortcut?.cardUrl===null && item.published.url
      ? '<small class="qk-source">'+(item.destinationDraft ? 'Published link unavailable on the card' : 'Unavailable on the card')+'</small>' : '';
    const published=item.destinationDraft
      ? '<small class="qk-source">'+(item.published.url ? 'Published link '+h(item.published.url) : 'No published link')+'</small>' : '';
    return '<div class="qk-destination">'+(effective ? '<strong>'+h(item.name)+'</strong>' : '')+link+
      '<div class="qk-chips">'+status+(item.browserDraft ? H.badge('Browser draft','warning') : '')+'</div>'+published+unavailable+onCardNote+
      (item.sample && (!item.override || item.product) ? H.mockTag(item.sample) : '')+'</div>';
  }

  function summary(item) {
    const keywords=item.keywords.length ? '<div class="qk-chips">'+item.keywords.map(word=>chip(word)).join('')+'</div>' :
      '<span class="muted">No keywords configured</span>';
    return '<td>'+keywords+'</td><td>'+destinationSummary(item)+'</td><td class="qk-edit">'+
      (item.canEdit ? button('Edit','qk-edit',{attrs:{'data-id':item.id}}) : '<span class="muted">—</span>')+'</td>';
  }

  function skeleton() {
    return '<span class="qk-skeleton" aria-hidden="true"></span>';
  }

  function unavailableRow(kind) {
    const pending=live && (kind==='products' ? liveState.products : Object.hasOwn(services,kind) ? liveState.shortcuts : null);
    if(pending && !pending.value) {
      return pending.error
        ? '<td colspan="3" class="muted">Configuration unavailable.</td>'
        : '<td aria-label="Loading">'+skeleton()+'</td><td>'+skeleton()+'</td><td></td>';
    }
    if(Object.hasOwn(services,kind)) return '<td colspan="3" class="muted">Configuration unavailable.</td>';
    const reason=kind==='products' ? 'No products in this channel.' : 'Offers are unavailable in this channel.';
    return '<td class="muted">No keywords configured</td><td class="muted">'+reason+'</td><td><span class="muted">—</span></td>';
  }

  function page(_path,q) {
    const ctx=context();
    if(live) liveState ??= {shortcuts:{},products:{},account:{}};
    const saved=ctx.key ? H.get(ctx.key,{}) : {};
    const canEdit=!live || Boolean(ctx.key && liveState.account.value?.access?.canWriteConfig===true);
    const routes=buildRoutes(ctx);
    visibleRoutes=[];
    const rows=Object.entries(routes).filter(([kind])=>!live || ctx.channel!=='amazon' || kind!=='offers').map(([kind,targets])=>{
      const name=capabilities[kind];
      const configs=targets.filter(target=>!live || !Object.hasOwn(services,kind) || liveState.shortcuts.value?.some(row=>row.id===target.id))
        .map(target=>configure(kind,target,saved,canEdit));
      visibleRoutes.push(...configs);
      const cell=(count=1)=>'<th scope="rowgroup" rowspan="'+count+'">'+h(name)+'</th>';
      const folded=live && kind==='products' && configs.length>1;
      const displayed=folded && !productsExpanded ? configs.slice(0,1) : configs;
      const count=configs.length-1;
      const more=folded ? '<tr class="qk-more"><td colspan="3">'+button(
        productsExpanded ? 'Show fewer products' : count+' more '+(count===1 ? 'product' : 'products'),
        'qk-products',{variant:'ghost',attrs:{'aria-expanded':productsExpanded ? 'true' : 'false'}},
      )+'</td></tr>' : '';
      const body=displayed.length
        ? displayed.map((item,index)=>'<tr>'+(index===0 ? cell(displayed.length+(folded ? 1 : 0)) : '')+summary(item)+'</tr>').join('')+more
        : '<tr>'+cell()+unavailableRow(kind)+'</tr>';
      return '<tbody aria-label="'+h(name)+'">'+body+'</tbody>';
    }).join('');
    const errors=live ? [liveState.shortcuts.error,liveState.products.error,liveState.account.error].filter(Boolean) : [];
    const feedback=errors.length ? '<div class="callout qk-notice"><div role="alert">'+errors.map(error=>'<p>'+h(error)+'</p>').join('')+
      '</div>'+button('Retry','qk-retry')+'</div>' : '';
    const note=live
      ? 'Browser drafts stay in this browser. Supported service links can be published to Quikr.'
      : 'Sample workspace. Changes are saved in this browser.';
    const term=q.get('term');
    return H.head({title:'Quikr',desc:'Review the keywords and links customers use for each request.'})+
      (term ? '<p class="qk-query">Search term from analytics <strong>'+h(term)+'</strong></p>' : '')+feedback+
      '<p class="muted small qk-note">'+note+'</p><div class="panel table-scroll" role="region" aria-label="Quikr request routing" tabindex="0">'+
      '<table class="data-table qk-list" aria-label="Request configurations"><colgroup><col><col><col><col></colgroup>'+
      '<thead><tr><th scope="col">Capability</th><th scope="col">Keywords</th><th scope="col">Destination Link</th><th scope="col">Action</th></tr></thead>'+
      rows+'</table></div>';
  }
  H.page(route,page);

  function read(key,loader) {
    const scope=liveState;
    const state=scope[key];
    if(state.pending || state.error || state.value) return;
    state.pending=true;
    loader().then(value=>{ state.value=value ?? {}; })
      .catch(error=>{ state.error=error.message; }).finally(()=>{
        state.pending=false;
        if(liveState===scope && H.ctx.path===route) H.render();
      });
  }

  H.action('qk-products',()=>{
    productsExpanded=!productsExpanded;
    H.render();
    document.querySelector('[data-do="qk-products"]')?.focus({preventScroll:true});
  });

  H.action('qk-retry',()=>{
    for(const state of Object.values(liveState)) state.error='';
    H.render();
  });

  H.afterRender(()=>{
    if(H.ctx.path!==route) {
      liveState=undefined;
      productsExpanded=false;
      if(draft) closeEditor();
      return;
    }
    if(live) {
      read('shortcuts',()=>shortcutRequest(H.channel()));
      read('products',async()=>{
        const result=await H.readProductCatalog();
        if(!Array.isArray(result.products)) throw new Error('The product catalog is unavailable.');
        return result.products;
      });
      read('account',H.readWorkspaceAccount);
    } else {
      discover(context());
    }
    if(draft) return;
    const q=H.ctx.query;
    const previous=q.get('intent') && H.resources('quikr').find(row=>row.id===q.get('intent'));
    const requested=q.get('edit') || (previous ? 'products' : '');
    const product=q.get('product') || previous?.product;
    const selected=visibleRoutes.find(item=>item.canEdit && (item.id===requested ||
      (item.kind===requested && (!product || item.id==='product:'+product))));
    if(selected) {
      if(live && selected.kind==='products' && !editButton(selected.id) && !productsExpanded) {
        productsExpanded=true;
        H.render();
      } else openEditor(selected);
    }
  });

  function dialogNode(label) {
    const element=document.createElement('dialog');
    element.className='overlay modal';
    element.setAttribute('aria-labelledby',label);
    document.body.append(element);
    return element;
  }
  function outside(event) {
    if(event.target!==event.currentTarget) return false;
    const box=event.currentTarget.getBoundingClientRect();
    return event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom;
  }
  function editButton(id) {
    return document.querySelector('[data-do="qk-edit"][data-id="'+CSS.escape(id)+'"]');
  }

  function formField(name,label,value,errorId='',options='') {
    return '<label class="field"><span>'+label+'</span><input name="'+name+'" value="'+h(value)+'" '+options+
      (errorId ? ' aria-describedby="'+errorId+'"' : '')+'></label>'+
      (errorId ? '<p id="'+errorId+'" class="res-error" role="alert" hidden></p>' : '');
  }

  function openEditor(item) {
    draft={item,words:[...item.keywords],mode:item.override ? 'override' : item.url ? 'default' : 'missing',context:context()};
    editor=dialogNode('qk-editor-title');
    editor.innerHTML='<div class="overlay-head"><h2 id="qk-editor-title">Edit request configuration</h2>'+
      '<button type="button" class="icon-btn" aria-label="Close" data-do="qk-close">'+H.icon('close')+'</button></div>'+
      '<form class="qk-editor" novalidate><div class="overlay-body">'+
      '<dl class="qk-capability"><dt>Capability</dt><dd>'+h(capabilities[item.kind])+'</dd></dl>'+
      '<fieldset class="qk-editor-fields">'+
      '<div class="qk-keyword-field"><div class="qk-chips" data-qk-chips></div>'+
      formField('keywords','Keywords','','qk-keyword-error','autocomplete="off" placeholder="Type a keyword and press Enter" autofocus')+
      (H.ctx.query.get('term') ? button('Add “'+H.ctx.query.get('term')+'”','qk-add-term',{variant:'ghost'}) : '')+'</div>'+
      '<div class="qk-destination-fields">'+formField('name','Destination name',item.name)+
      formField('url','Destination URL',item.url,'qk-url-error','inputmode="url" spellcheck="false" maxlength="2048"')+
      '<div class="qk-destination-controls" data-qk-controls></div></div></fieldset>'+
      (live ? '<p class="muted small qk-save-scope" data-qk-save-scope></p>' : '')+
      '<p class="res-error" data-qk-error role="alert" hidden></p></div>'+
      '<footer class="overlay-foot">'+button('Cancel','qk-close')+
      '<button type="submit" class="btn primary">Save changes</button></footer></form>';
    draft.form=editor.querySelector('form');
    editor.addEventListener('cancel',event=>{event.preventDefault(); requestClose();});
    editor.addEventListener('click',event=>{if(outside(event)) requestClose();});
    draft.form.addEventListener('input',event=>{
      if(event.target.name==='keywords' || event.target.name==='url') fieldError(event.target.name,'');
      draft.form.querySelector('[data-qk-error]').hidden=true;
      updateSave();
    });
    draft.form.addEventListener('keydown',event=>{
      if(event.target.name==='keywords' && event.key==='Enter' && !event.isComposing && event.keyCode!==229) {
        event.preventDefault();
        addKeyword();
      }
    });
    draft.form.addEventListener('submit',event=>{event.preventDefault(); void saveDraft();});
    updateChips();
    updateControls();
    updateSave();
    editor.showModal();
  }

  const field=name=>draft.form.elements.namedItem(name);
  function fieldError(name,message) {
    const input=field(name);
    const error=document.getElementById(input.getAttribute('aria-describedby'));
    error.textContent=message;
    error.hidden=!message;
    if(message) {
      input.setAttribute('aria-invalid','true');
      input.focus();
    } else input.removeAttribute('aria-invalid');
  }

  function updateChips() {
    const container=draft.form.querySelector('[data-qk-chips]');
    if(container) container.innerHTML=draft.words.map((word,index)=>chip(word,index)).join('');
  }

  function addKeyword(value=field('keywords').value) {
    const word=value.trim();
    if(!word) { fieldError('keywords','Enter a keyword.'); return false; }
    const matches=existing=>existing.toLowerCase()===word.toLowerCase();
    const inOtherRoute=visibleRoutes.some(item=>item.kind===draft.item.kind && item.id!==draft.item.id && item.keywords.some(matches));
    if(draft.words.some(matches) || inOtherRoute) {
      fieldError('keywords','This keyword is already configured.');
      return false;
    }
    draft.words.push(word);
    field('keywords').value='';
    fieldError('keywords','');
    updateChips();
    updateSave();
    field('keywords').focus();
    return true;
  }

  function updateControls() {
    const {item,mode}=draft;
    field('name').readOnly=mode==='default';
    field('url').readOnly=mode==='default';
    let controls='';
    if(item.defaultUrl) {
      controls=mode==='default' ? button('Override','qk-override',{variant:'ghost'}) :
        button(item.override ? 'Reset to default' : 'Use Hommio Default','qk-reset',{variant:'ghost'});
    } else if(item.destinationDraft) {
      controls=button('Discard link draft','qk-reset',{variant:'ghost'});
    } else if(live && item.override) {
      controls=button('Remove brand link','qk-reset',{variant:'ghost'});
    }
    draft.form.querySelector('[data-qk-controls]').innerHTML=controls;
  }

  function changes() {
    const {item,words,mode}=draft;
    const name=field('name').value.trim();
    const raw=field('url').value.trim();
    const pending=field('keywords').value.trim();
    const keywords=JSON.stringify(words)!==JSON.stringify(item.keywords);
    const destination=raw!==item.url || name!==item.name || (mode==='default' && item.override);
    const publishes=Boolean(item.shortcut && !item.destinationDraft && destination && !keywords && !pending &&
      name===item.shortcut.label && (!raw || validDestination(raw)));
    return {name,raw,pending,keywords,destination,publishes,dirty:Boolean(pending || keywords || destination)};
  }

  function updateSave() {
    const change=changes();
    draft.form.querySelector('[type=submit]').disabled=Boolean(draft.saving) || !change.dirty;
    const scope=draft.form.querySelector('[data-qk-save-scope]');
    if(scope) scope.textContent=change.publishes
      ? 'Saving publishes this service link to Quikr.'
      : 'Save as a browser draft. Quikr keeps using the published configuration.';
  }

  function closeEditor() {
    const id=draft.item.id;
    draft=undefined;
    confirmation?.close();
    confirmation?.remove();
    confirmation=undefined;
    editor.close();
    editor.remove();
    editor=undefined;
    const q=new URLSearchParams(H.ctx.query);
    if(['edit','intent','product'].some(key=>q.has(key)) && H.ctx.path===route) {
      for(const key of ['edit','intent','product']) q.delete(key);
      history.replaceState(history.state,'',H.href(route+(q.size ? '?'+q : '')));
      H.ctx.query=q;
    }
    (editButton(id) || document.getElementById('content')).focus({preventScroll:true});
  }

  function confirm(message,cancelLabel,acceptLabel,accept) {
    if(confirmation) return;
    const previous=document.activeElement;
    const node=confirmation=dialogNode('qk-confirm-title');
    node.innerHTML='<div class="overlay-head"><h2 id="qk-confirm-title">'+h(message)+'</h2></div>'+
      '<footer class="overlay-foot"><button type="button" class="btn secondary" autofocus>'+h(cancelLabel)+'</button>'+
      '<button type="button" class="btn primary">'+h(acceptLabel)+'</button></footer>';
    const cancel=()=>{
      node.close();
      node.remove();
      confirmation=undefined;
      if(previous?.isConnected) previous.focus({preventScroll:true});
    };
    const [keep,proceed]=node.querySelectorAll('button');
    keep.addEventListener('click',cancel);
    proceed.addEventListener('click',()=>{cancel(); accept();});
    node.addEventListener('cancel',event=>{event.preventDefault(); cancel();});
    node.showModal();
  }

  function requestClose() {
    if(!draft || draft.saving || confirmation) return;
    if(changes().dirty) confirm('You have unsaved changes. Discard them?','Keep editing','Discard changes',closeEditor);
    else closeEditor();
  }

  H.action('qk-edit',element=>{
    const item=visibleRoutes.find(row=>row.id===element.dataset.id);
    if(item?.canEdit && !draft) openEditor(item);
  });
  H.action('qk-close',requestClose);
  H.action('qk-add-term',()=>addKeyword(H.ctx.query.get('term')));
  H.action('qk-remove',element=>{
    draft.words.splice(Number(element.dataset.index),1);
    updateChips();
    updateSave();
    field('keywords').focus();
  });
  H.action('qk-override',()=>{
    draft.mode='override';
    updateControls();
    field('url').focus();
  });
  H.action('qk-reset',()=>{
    const {item}=draft;
    if(item.defaultUrl) {
      confirm('Reset destination to Hommio default?','Cancel','Reset',()=>{
        draft.mode='default';
        field('name').value=item.defaultName;
        field('url').value=item.defaultUrl;
        fieldError('url','');
        updateControls();
        updateSave();
        draft.form.querySelector('[data-do="qk-override"]').focus();
      });
    } else if(item.destinationDraft) {
      confirm('Discard destination draft?','Cancel','Discard',()=>{
        draft.mode=item.published.override ? 'override' : 'missing';
        field('name').value=item.published.name;
        field('url').value=item.published.url;
        fieldError('url','');
        updateControls();
        updateSave();
        field('url').focus();
      });
    } else {
      confirm('Remove brand link?','Cancel','Remove',()=>{
        field('name').value=item.published.name;
        field('url').value='';
        void saveDraft();
      });
    }
  });

  function storeDraft(active,change,url) {
    const {item,context:ctx,mode,words}=active;
    const name=change.name || item.defaultName;
    const saved=H.get(ctx.key,{});
    if(live) {
      const entry={...saved[item.id]};
      if(change.keywords) {
        if(words.length) entry.keywords=words;
        else delete entry.keywords;
      }
      if(change.destination) {
        if(url===item.published.url && name===item.published.name) delete entry.destination;
        else entry.destination={name,url};
      }
      if(Object.keys(entry).length) saved[item.id]=entry;
      else delete saved[item.id];
    } else {
      const entry={keywords:words};
      if(url && mode!=='default') Object.assign(entry,{url,name});
      saved[item.id]=entry;
    }
    H.set(ctx.key,saved,{requirePersistence:true});
  }

  async function saveDraft() {
    if(draft.saving || !changes().dirty) return;
    if(changes().pending && !addKeyword()) return;
    const active=draft, {item,context:ctx,mode,form}=active;
    const change=changes();
    const url=validDestination(change.raw,true);
    if((change.raw && !url) || (!url && (change.name!==item.name || (mode==='override' && Boolean(item.defaultUrl))))) {
      fieldError('url','Enter an HTTPS URL or a Hommio path starting with /.');
      return;
    }
    const error=form.querySelector('[data-qk-error]');
    active.saving=true;
    error.hidden=true;
    form.querySelector('fieldset').disabled=true;
    editor.querySelectorAll('[data-do="qk-close"]').forEach(control=>{control.disabled=true;});
    const submit=form.querySelector('[type=submit]');
    submit.setAttribute('aria-busy','true');
    updateSave();
    try {
      if(change.publishes) {
        const scope=liveState;
        const setup=H.setup?.capture('subscription');
        const rows=await shortcutRequest(ctx.channel,{action:'save-shortcut',channel:ctx.channel,id:item.id,label:item.shortcut.label,url});
        if(liveState===scope) scope.shortcuts.value=rows;
        if(draft!==active) return;
        if(item.id==='subscription'&&url&&rows.some(row=>row.id==='subscription'&&row.url===url)&&await H.setup?.complete('subscription',undefined,setup)){closeEditor();return;}
      } else storeDraft(active,change,url);
      closeEditor();
      H.render();
      editButton(item.id)?.focus({preventScroll:true});
      H.toast(live && !change.publishes ? 'Quikr draft saved in this browser' : 'Quikr settings saved');
    } catch(err) {
      if(draft!==active) return;
      error.textContent=change.publishes ? err.message : 'Could not save these changes in this browser. Please try again.';
      error.hidden=false;
    } finally {
      if(draft===active) {
        active.saving=false;
        form.querySelector('fieldset').disabled=false;
        editor.querySelectorAll('[data-do="qk-close"]').forEach(control=>{control.disabled=false;});
        submit.removeAttribute('aria-busy');
        updateSave();
        submit.focus({preventScroll:true});
      }
    }
  }
})();
