(() => {
  'use strict';
  const H = window.Hub;
  const {h, button} = H;
  const route = '/brand/resources/quikr';
  const live = new URL(document.baseURI).pathname === '/brand-ui-assets/';
  const capabilities = {
    products: 'Find products', offers: 'Find offers', subscription: 'Manage subscription',
    tracking: 'Track an order', support: 'Order support', toki: 'Redeem points',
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
  const subscriptionPresets = {
    cancel: ['Cancel a subscription','Open the subscription portal to check cancellation options.',
      ['cancel subscription','cancel recurring delivery','stop my subscription','unsubscribe from subscription']],
    pause: ['Pause a subscription','Open the subscription portal to check available pause options.',
      ['pause subscription','put my subscription on hold']],
    skip: ['Skip the next delivery','Open the subscription portal to skip an eligible upcoming delivery.',
      ['skip next delivery','skip my next subscription order','skip a shipment']],
    reschedule: ['Reschedule the next delivery','Open the subscription portal to change an eligible upcoming delivery date.',
      ['reschedule next delivery','change my delivery date','move my next shipment']],
    frequency: ['Change subscription frequency','Open the subscription portal to check available delivery intervals.',
      ['change subscription frequency','change how often I get my subscription','change delivery frequency']],
    swap: ['Swap a subscription product','Open the subscription portal to see the products available to swap.',
      ['swap subscription product','switch my subscription product','change the product in my subscription']],
    address: ['Update subscription shipping address','Open the subscription portal to update the shipping address for future deliveries.',
      ['change subscription shipping address','update my subscription address']],
    payment: ['Update subscription payment method','Open the subscription portal to update payment details securely.',
      ['update subscription payment method','change my subscription card']],
    reactivate: ['Reactivate a subscription','Open the subscription portal to check reactivation options.',
      ['reactivate subscription','restart my subscription','resume my subscription']],
  };
  const sampleSites = {
    'fieldwork.example': {subscription:'https://fieldwork.example/account',tracking:'https://fieldwork.example/pages/order-tracking'},
    'moshlife.com': {subscription:'https://moshlife.com/account',tracking:'https://moshlife.com/pages/order-tracking'},
  };
  const recent = new Map();
  let liveState;
  let visibleRoutes = [];
  let draft;
  let editor;
  let confirmation;

  const storeDomainsUrl='/brand/settings/integrations/shopify?channel=dtc&returnTo='+encodeURIComponent(route);
  const linkIssues={
    invalid_url:['Invalid link','Enter a public HTTPS URL.'],
    private_url:['Customer-specific link','Use the public sign-in link for this portal.'],
    redirect_not_allowed:['Redirect link','Enter the direct destination URL.'],
    tracking_not_configured:['DTC tracking not configured','Contact Hommio to set up DTC tracking.'],
    destination_not_supported:['Unsupported destination','Use a supported card destination.'],
    verification_unavailable:['Could not verify this link','Could not verify this link. Try again.'],
  };
  const storeDomainsLink=(inEditor=false)=>'<a href="'+h(H.href(storeDomainsUrl))+'"'+
    (inEditor ? ' data-qk-domain-tab target="_blank" rel="noopener" aria-label="Check store domains (opens in a new tab)"' : '')+'>Check store domains</a>';
  function linkIssueText(issue,url) {
    if(issue==='domain_not_verified') {
      return validDestination(url) ? new URL(url).hostname+' isn’t a verified store domain.' : 'Use a verified domain for your store.';
    }
    return linkIssues[issue]?.[1] ?? linkIssues.verification_unavailable[1];
  }
  async function quikrRequest(channel,payload,signal) {
    const path='/api/admin/quikr?view=shortcuts&delivery=1&links=1&channel='+encodeURIComponent(channel);
    const early=!payload && window.takeInitialBrandRead?.(path);
    const response=(early && await early) || await fetch(path,{
      credentials:'same-origin',cache:'no-store',signal,
      ...(payload ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)} : {}),
    });
    if(response.status===401) throw new Error('Sign in to view your Quikr settings.');
    const result=await response.json();
    if(!response.ok) throw Object.assign(new Error(payload?result.error||'Could not update Quikr settings.':H.loadError('Quikr settings')),{
      linkIssue:result.linkIssue,
    });
    return result;
  }
  async function configurationRequest(channel,payload) {
    const result=await quikrRequest(channel,payload);
    if(!Array.isArray(result.shortcuts)) throw new Error(payload?'Could not update Quikr settings.':H.loadError('Quikr settings'));
    return { shortcuts:result.shortcuts, links:result.links ?? [] };
  }

  function websiteHost(site) {
    try { return new URL(site).hostname.toLowerCase().replace(/^www\./,''); }
    catch { return ''; }
  }

  function context() {
    const account=liveState?.account.value;
    const brand=live ? account?.customer ?? {} : H.get('identity',{});
    const host=live?'':websiteHost(H.get('shopify-url','https://fieldwork.example'));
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
    const catalog=H.resources('products',{localSample:true});
    const items=catalog.filter(row=>{
      if(['draft','archived'].includes(row.status)) return false;
      if(row.brandId!=null) return String(row.brandId)===String(ctx.brand.id ?? ctx.brand.brandId);
      if(!H.resourceMockScope?.('products',row,['name','url'])) return true;
      if(ctx.channel==='amazon') return ctx.host==='fieldwork.example' || row.brand?.toLowerCase()===ctx.brand.name?.toLowerCase();
      return websiteHost(row.url)===ctx.host;
    }).map(row=>({
      id:'product:'+row.id,name:row.title ?? row.name,product:row,url:validDestination(row.url),
      keywords:uniqueKeywords([row.name,...String(row.tags ?? '').split(','),...(row.productTypes || [])].filter(Boolean)),
      sample:H.resourceMockScope?.('products',row,['name','url']),
    }));
    if(!items.length && ctx.channel==='dtc' && ctx.host==='moshlife.com') {
      items.push({id:'product:mosh-peanut-butter-cup',name:'Peanut Butter Cup',url:'https://moshlife.com/products/peanut-butter-cup',
        keywords:['peanut butter','peanut butter cup'],sample:'MOSH reference product.'});
    }
    return items;
  }

  function buildRoutes(ctx) {
    const defaults=ctx.channel==='dtc' && !live ? H.get(discoveryKey(ctx),null)?.links || sampleSites[ctx.host] || {} : {};
    return {
      ...(!live && {products:productRoutes(ctx),offers:ctx.channel==='amazon' ? [] : offers}),
      ...Object.fromEntries(Object.entries(services).map(([id,keywords])=>[id,[
        {id,keywords,url:validDestination(defaults[id])},
      ]])),
    };
  }

  function configure(kind,target,saved,canEdit) {
    const shortcut=live && liveState.shortcuts.value?.shortcuts.find(item=>item.id===target.id);
    const stored=saved[target.id] ?? {};
    const defaultUrl=target.url || '';
    const defaultName=target.name || capabilities[kind];
    const serviceUrl=validDestination(shortcut?.url);
    const published={name:shortcut?.label || defaultName,url:serviceUrl || defaultUrl,override:Boolean(serviceUrl)};
    const sampleUrl=!live ? validDestination(stored.url,true) : '';
    return {
      ...target,kind,shortcut,defaultUrl,defaultName,published,canEdit,
      override:published.override || Boolean(sampleUrl),
      name:(sampleUrl && stored.name) || published.name,
      url:sampleUrl || published.url,
      keywords:uniqueKeywords(live ? shortcut?.keywords ?? [] : stored.keywords ?? target.keywords),
    };
  }

  function chip(word,index) {
    return '<span class="qk-chip"><span>'+h(word)+'</span>'+
      (index===undefined ? '' : removeKeywordButton(word,index))+'</span>';
  }
  function removeKeywordButton(word,index) {
    return '<button type="button" class="qk-remove" data-do="qk-remove" data-index="'+index+
      '" aria-label="'+h('Remove '+word)+'">'+H.icon('close',14)+'</button>';
  }
  function hasIntentDestination(item) {
    return item.cardUrl!==null && Boolean(validDestination(item.url));
  }
  function missingLinkBadge(item) {
    const intent=item.intent ? item.name : capabilities[item.kind];
    const badge=H.badge('Needs link','warning');
    if(!item.canEdit){
      return '<span role="note" tabindex="0" class="column-help qk-link-help" aria-description="No page is linked to “'+
        h(intent)+'”.">'+badge+'</span>';
    }
    const description=item.kind==='toki'
      ? 'Link to the rewards page where customers can redeem their points.'
      : 'Add a link to the page customers should see when they choose “'+intent+'”.';
    return '<button type="button" class="column-help qk-link-help" aria-description="'+h(description)+'">'+badge+'</button>';
  }

  function destinationSummary(item) {
    const raw=item.url && item.product && !live && H.resourceOps
      ? H.resourceOps.jumpUrl({...item.product,url:item.url}) : item.url;
    const effective=validDestination(raw,true);
    const issue=item.shortcut?.linkIssue || item.linkIssue;
    const address=issue ? raw : effective;
    const href=issue || (item.intent && !hasIntentDestination(item)) ? '' : effective.startsWith('/') ? H.consumerUrl(effective) : effective;
    const link=href ? '<a class="qk-url" href="'+h(href)+'" target="_blank" rel="noopener noreferrer">'+h(effective)+'</a>' :
      address ? '<span class="qk-url">'+h(address)+'</span>' : '';
    const needsLink=!address && (item.intent || item.kind!=='custom');
    const status=needsLink ? missingLinkBadge(item) : item.kind==='toki' ? H.badge('Toki') :
      item.kind==='custom' ? H.badge('Brand link') : item.override ? H.badge('Brand override')
      : H.badge('Hommio default');
    const unverifiedDomain=issue==='domain_not_verified';
    const detail=issue ? linkIssueText(issue,raw) : '';
    const unavailable=issue ? '<div class="qk-link-issue"><strong>'+
      h(unverifiedDomain ? detail : linkIssues[issue]?.[0] ?? linkIssues.verification_unavailable[0])+'</strong>'+
      (unverifiedDomain ? storeDomainsLink() : '<span>'+h(detail)+'</span>')+'</div>' :
      (item.shortcut?.cardUrl===null && item.url || item.kind==='custom' && item.cardUrl===null)
      ? '<small class="qk-source">Unavailable on the card</small>' : '';
    const html='<div class="qk-destination">'+link+
      '<div class="qk-chips">'+status+'</div>'+unavailable+
      (item.sample && (!item.override || item.product) ? H.mockTag(item.sample) : '')+'</div>';
    return {html,needsLink};
  }

  function summary(item) {
    const description=item.kind==='custom' || item.kind==='toki' ? '<p>'+h(item.description)+'</p>' : '';
    const showKeywords=item.keywords.length && (!item.intent || !item.create);
    const keywords=showKeywords ? '<div class="qk-chips">'+item.keywords.map(word=>chip(word)).join('')+'</div>' :
      description ? '' : '<span class="muted">No keywords configured</span>';
    const destination=destinationSummary(item);
    return '<td class="qk-destination-name">'+h(item.name)+'</td><td>'+description+keywords+'</td><td>'+destination.html+'</td><td class="qk-edit">'+
      (item.canEdit ? button(destination.needsLink?'Add link':'Edit','qk-edit',{
        variant:destination.needsLink?'primary':'secondary',attrs:{'data-id':item.id},
      }) : '<span class="muted">—</span>')+'</td>';
  }

  function subscriptionIntents(links,canEdit) {
    const intents=Object.entries(subscriptionPresets).map(([intent,[name,description,keywords]])=>{
      const matching=link=>link.name.trim().toLowerCase()===name.toLowerCase();
      const available=links.findIndex(link=>matching(link) && hasIntentDestination(link));
      const index=available===-1 ? links.findIndex(matching) : available;
      const existing=index===-1 ? undefined : links.splice(index,1)[0];
      return {
        kind:'custom', name, description, keywords, url:'', ...existing,
        intent, id:'subscription-intent:'+intent, create:!existing, canEdit,
      };
    });
    visibleRoutes.push(...intents);
    return '<tbody aria-label="Subscription intents">'+intents.map(item=>
      '<tr><th scope="row">'+h(item.name)+'</th>'+summary(item)+'</tr>').join('')+'</tbody>';
  }

  async function subscriptionIntentId(ctx,intent) {
    const input=new TextEncoder().encode(JSON.stringify(['hommio:quikr:subscription-intent',String(ctx.brand.id),ctx.channel,intent]));
    const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',input)).subarray(0,16);
    // UUIDv8 keeps each brand/channel intent stable across retries and tabs.
    bytes[6]=(bytes[6]&15)|128;
    bytes[8]=(bytes[8]&63)|128;
    const hex=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
    return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
  }

  function skeleton() {
    return '<span class="qk-skeleton" aria-hidden="true"></span>';
  }

  function unavailableRow(kind) {
    const pending=live && liveState.shortcuts;
    if(pending && !pending.value) {
      return pending.error
        ? '<td colspan="4" class="muted">Configuration unavailable.</td>'
        : '<td aria-label="Loading">'+skeleton()+'</td><td>'+skeleton()+'</td><td>'+skeleton()+'</td><td></td>';
    }
    if(Object.hasOwn(services,kind)) return '<td colspan="4" class="muted">Configuration unavailable.</td>';
    const reason=kind==='products' ? 'No products in this channel.' : 'Offers are unavailable in this channel.';
    return '<td class="muted">—</td><td class="muted">No keywords configured</td><td class="muted">'+reason+'</td><td><span class="muted">—</span></td>';
  }

  function page(_path,q) {
    if(H.amazonEnvironment?.active())return H.amazonEnvironment.quikr();
    const channel=H.channel();
    if(live && liveState?.channel!==channel) {
      liveState={channel,shortcuts:{},account:{},rewards:{},catalog:{}};
      if(draft) closeEditor();
    }
    const ctx=context();
    const saved=ctx.key ? H.get(ctx.key,{}) : {};
    const canEdit=!live || liveState.account.value?.access?.canWriteConfig===true;
    const routes=buildRoutes(ctx);
    visibleRoutes=[];
    let rows=Object.entries(routes).map(([kind,targets])=>{
      const name=capabilities[kind];
      const configs=targets.filter(target=>!live || liveState.shortcuts.value?.shortcuts.some(row=>row.id===target.id))
        .map(target=>configure(kind,target,saved,canEdit));
      visibleRoutes.push(...configs);
      const cell=(count=1)=>'<th scope="rowgroup" rowspan="'+count+'">'+h(name)+'</th>';
      const body=configs.length
        ? configs.map((item,index)=>'<tr>'+(index===0 ? cell(configs.length) : '')+summary(item)+'</tr>').join('')
        : '<tr>'+cell()+unavailableRow(kind)+'</tr>';
      return '<tbody aria-label="'+h(name)+'">'+body+'</tbody>';
    }).join('');
    const rewards=live && liveState.rewards.value;
    if(channel==='dtc' && canEdit && rewards?.connected){
      const item={id:'toki',kind:'toki',name:'Customer rewards page',keywords:[],canEdit:liveState.account.value.access.role!=='Member',
        description:'View rewards and redeem points.',url:rewards.redemptionUrl||'',shop:rewards.shop};
      visibleRoutes.push(item);
      rows='<tbody aria-label="'+capabilities.toki+'"><tr><th scope="row">'+capabilities.toki+'</th>'+
        summary(item)+'</tr></tbody>'+rows;
    }
    if(live && liveState.shortcuts.value) {
      const links=liveState.shortcuts.value.links.map(link=>({
        ...link, id:'link:'+link.id, linkId:link.id, name:link.title, kind:'custom', keywords:uniqueKeywords(link.keywords), canEdit,
      }));
      if(channel==='dtc') rows+=subscriptionIntents(links,canEdit && ctx.brand.id!=null);
      visibleRoutes.push(...links);
      if(links.length) {
        rows+='<tbody aria-label="Custom intents">'+links.map(item=>
          '<tr><th scope="row">'+h(item.name)+'</th>'+summary(item)+'</tr>').join('')+'</tbody>';
      }
    }
    const errors=live ? [liveState.shortcuts.error,liveState.account.error,liveState.rewards.error].filter(Boolean) : [];
    const feedback=errors.length ? '<div class="callout qk-notice"><div role="alert">'+errors.map(error=>'<p>'+h(error)+'</p>').join('')+
      '</div>'+button('Retry','qk-retry')+'</div>' : '';
    const note=live
      ? channel==='amazon' ? 'Use Amazon links for order tracking, support and subscription management. Customers sign in on Amazon.'
      : 'Quikr updates its guide from your product catalog, offers, banners and published links.'
      : 'Sample workspace. Changes are saved in this browser.';
    const term=q.get('term');
    let guidance='';
    if(live&&!errors.length&&liveState.shortcuts.value&&liveState.account.value){
      const catalog=liveState.catalog.value;
      if(canEdit&&liveState.linkSaved){
        guidance=H.guide('Link saved. Try the request as a customer.',H.hasComponentPreview?.()?
          button('Preview Quikr','qk-preview'):H.link('Preview','/brand/settings/preview'),'success');
      }else if(catalog?.store==='disconnected'||catalog?.store==='attention'){
        guidance=H.connectionGuide('shopify','enable product recommendations in Quikr',{
          canWrite:canEdit,reconnect:catalog.store==='attention'});
      }else if(catalog?.store==='connected'&&catalog.products===false){
        guidance=canEdit?H.guide('Sync your Shopify products so Quikr can recommend them to customers.',
          H.link('Sync products','/brand/resources/products',{variant:'primary'})):
          H.guide('Ask your brand administrator to sync products for Quikr recommendations.');
      }
    }
    return H.head({title:'Quikr',desc:live ? 'Manage the action links customers can open from Quikr.' : 'Review the keywords and links customers use for each request.',
      preview:live&&H.hasComponentPreview?.() ? {action:'qk-preview'} : undefined,
      actions:live&&canEdit&&liveState.shortcuts.value ? button('Add User Intent','qk-add-link',{variant:'primary',icon:'plus'}) : ''})+
      (term ? '<p class="qk-query">Search term from analytics <strong>'+h(term)+'</strong></p>' : '')+feedback+
      (guidance||'<p class="muted small qk-note">'+note+'</p>')+requestTable(rows);
  }
  function requestTable(rows){
    return '<div class="panel"><div class="table-scroll" role="region" aria-label="Quikr request routing" tabindex="0">'+
      '<table class="data-table qk-list" aria-label="Request configurations">'+
      '<thead><tr>'+H.columnHeaders([
        ['User Intent','What the customer wants to do in Quikr.'],
        ['Destination Name','The name shown to the customer for this destination.'],
        [live?'Keywords and description':'Keywords','The words and context Quikr uses to match a request to this shortcut.'],
        ['Destination Link','The page or experience a shopper opens from this shortcut.'],
        ['Action','The available controls for this shortcut or brand link.']
      ])+'</tr></thead>'+
      rows+'</table></div></div>';
  }
  H.quikrProductTable=(product,canChoose)=>{
    const action=canChoose?H.button('Edit','sb-edit'):H.link('Products','/brand/resources/products');
    return requestTable('<tbody aria-label="Find products"><tr><th scope="row">Find products</th>'+
      '<td class="qk-destination-name">'+h(product?.title||'Not configured')+'</td>'+
      '<td class="muted">No keywords configured</td><td><div class="qk-destination">'+
      (product?'<span class="qk-url">'+h(product.url)+'</span>':'')+
      '<div class="qk-chips">'+H.amazonEnvironment.badge+'</div></div></td><td class="qk-edit">'+action+'</td></tr></tbody>');
  };
  H.page(route,page);
  H.action('qk-preview',()=>H.openComponentPreview('quikr','Quikr preview'));

  function read(key,loader) {
    const scope=liveState;
    const state=scope[key];
    if(state.pending || state.error || state.value) return;
    state.pending=true;
    loader().then(value=>{ state.value=value ?? {}; })
      .catch(error=>{
        const object={account:'your account',shortcuts:'Quikr settings',rewards:'Toki settings'}[key];
        state.error=error.message.startsWith('Sign in')?error.message:H.loadError(object);
      }).finally(()=>{
        state.pending=false;
        if(liveState===scope && scope[key]===state && H.ctx.path===route) H.render();
      });
  }

  H.action('qk-retry',()=>{
    for(const field of ['shortcuts','account','rewards']) liveState[field].error='';
    H.render();
  });

  window.addEventListener('shopify-quikr-change',()=>{
    if(liveState?.channel!=='dtc')return;
    liveState.shortcuts={};
    read('shortcuts',()=>configurationRequest('dtc'));
  });

  window.addEventListener('toki-settings-change',()=>{
    if(liveState?.channel!=='dtc' || !liveState.account.value?.access?.canWriteConfig)return;
    if(liveState.linkSaved==='toki')liveState.linkSaved=null;
    liveState.rewards={};
    read('rewards',H.readTokiRewards);
    if(draft?.item.kind==='toki')updateSave();
  });

  function syncRewardsDraft(settings){
    if(draft?.item.kind!=='toki' || draft.saving)return;
    if(settings && (!settings.connected || draft.item.shop!==settings.shop)){
      closeEditor();
      return;
    }
    const input=field('url');
    if(settings && input.defaultValue!==(settings.redemptionUrl||'')){
      const edited=changes().dirty;
      draft.item.url=input.defaultValue=settings.redemptionUrl||'';
      if(!edited)input.value=input.defaultValue;
      draft.rewardsChanged=edited;
    }
    updateSave();
  }

  H.afterRender(()=>{
    if(H.ctx.path!==route||H.amazonEnvironment?.active()) {
      liveState=undefined;
      if(draft&&H.ctx.path!==route) closeEditor();
      return;
    }
    if(live) {
      read('shortcuts',()=>configurationRequest(H.channel()));
      read('account',H.readWorkspaceAccount);
      if(liveState.channel==='dtc'){
        // This optional hint must not block the intent editor or mark an unknown catalog as empty.
        read('catalog',async()=>{
          const response=await fetch('/api/admin/setup-status?view=checklist&channel=dtc&scope=product-guidance',
            {credentials:'same-origin',cache:'no-store'}).catch(()=>null);
          const result=response?.ok?await response.json().catch(()=>null):null;
          return result?.channel==='dtc'?result:{};
        });
      }
      if(liveState.channel==='dtc' && liveState.account.value?.access?.canWriteConfig===true){
        read('rewards',H.readTokiRewards);
        syncRewardsDraft(liveState.rewards.value);
      }
    } else {
      discover(context());
    }
    if(draft) return;
    const q=H.ctx.query;
    const previous=q.get('intent') && H.resources('quikr').find(row=>row.id===q.get('intent'));
    const requested=q.get('edit') || (!live && previous ? 'products' : '');
    const product=q.get('product') || previous?.product;
    const selected=visibleRoutes.find(item=>item.canEdit && (item.id===requested ||
      (item.kind===requested && (!product || item.id==='product:'+product))));
    if(selected) openEditor(selected);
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
    return document.querySelector('.qk-list [data-do="qk-edit"][data-id="'+CSS.escape(id)+'"]');
  }

  function formField(name,label,value,errorId='',options='',helpId='') {
    return '<label class="field"><span>'+label+'</span><input name="'+name+'" value="'+h(value)+'" '+options+
      (errorId ? ' aria-describedby="'+errorId+(helpId ? ' '+helpId : '')+'"' : '')+'></label>'+
      (errorId ? '<p id="'+errorId+'" class="res-error" role="alert" hidden></p>' : '');
  }

  H.sandboxQuikr=(samples,selected,onPick)=>{
    if(draft || !samples.length)return;
    const product=samples.find(row=>row.id===selected)||samples[0];
    openEditor({id:'sandbox',kind:'products',name:product.title,url:product.url,keywords:[],samples,onPick});
  };
  function openEditor(item) {
    const custom=item.kind==='custom';
    const rewards=item.kind==='toki';
    const requestEditor=!custom || Boolean(item.intent);
    const managedKeywords=live && requestEditor;
    const ctx=context();
    const servicePath=ctx.channel==='amazon'&&({tracking:'/gp/your-account/order-history',support:'/hz/contact-us',
      subscription:'/gp/subscribe-and-save/manager/viewsubscriptions.html'})[item.kind];
    const checkDelivery=live && ctx.channel==='dtc' && !rewards;
    draft={item,words:[...item.keywords],mode:custom || item.override ? 'override' : item.url ? 'default' : 'missing',context:ctx,checkDelivery};
    editor=dialogNode('qk-editor-title');
    const title=requestEditor ? 'Edit request configuration' : item.create ? 'Add Intent' : 'Edit link';
    const requestName=item.intent ? item.name : capabilities[item.kind];
    const intentSummary=requestEditor ? '<dl class="qk-capability"><dt>User Intent</dt><dd>'+h(requestName)+'</dd></dl>' : '';
    const keywordChips=managedKeywords ? '' : '<div class="qk-chips" data-qk-chips></div>';
    const nameOptions=item.intent ? 'readonly' : custom ? 'maxlength="100" required autofocus' : 'maxlength="60" required';
    const fields=rewards
      ? formField('url',item.name,item.url,'qk-url-error','type="url" autofocus placeholder="https://store.example/rewards" spellcheck="false" maxlength="2048"')
      : '<div class="qk-keyword-field">'+keywordChips+
      formField('keywords','Keywords','','qk-keyword-error','autocomplete="off" placeholder="Type a keyword and press Enter" '+(requestEditor ? 'autofocus' : ''))+
      (managedKeywords ? '<p class="qk-keyword-feedback muted small" role="status" data-qk-keyword-status></p>'+
        '<details class="qk-keyword-manager" data-qk-keyword-manager hidden><summary>Manage keywords</summary><ul></ul></details>' : '')+
      (H.ctx.query.get('term') ? button('Add “'+H.ctx.query.get('term')+'”','qk-add-term',{variant:'ghost'}) : '')+'</div>'+
      '<div class="qk-destination-fields">'+formField('name','Destination name',item.name,'',nameOptions)+
      (!requestEditor ? '<div class="qk-description"><label class="field"><span>Description</span><textarea name="description" rows="3" maxlength="500" required aria-describedby="qk-description-help">'+h(item.description)+'</textarea></label>'+
        '<p class="muted small" id="qk-description-help">Describe what the customer wants to do and when this link is useful. A clear, specific description helps Quikr’s AI match requests more accurately.</p></div>' : '')+
      formField('url','Destination URL',item.url,'qk-url-error','inputmode="url" spellcheck="false" maxlength="2048"',checkDelivery?'qk-url-help':'')+
      (servicePath?'<p class="muted small qk-url-help">Use your marketplace’s public page without customer details. Example: https://www.amazon.com'+servicePath+'</p>':'')+
      (checkDelivery ? '<p class="muted small qk-url-help" id="qk-url-help">Copy a public HTTPS link from your verified store, help center, or subscription portal.</p>'+
        '<p class="muted small qk-url-help" data-qk-link-status role="status"></p><div class="qk-url-help" data-qk-link-action hidden></div>' : '')+
      '<div class="qk-destination-controls" data-qk-controls></div></div>';
    editor.innerHTML='<div class="overlay-head"><h2 id="qk-editor-title">'+title+'</h2>'+
      '<button type="button" class="icon-btn" aria-label="Close" data-do="qk-close">'+H.icon('close')+'</button></div>'+
      '<form class="qk-editor" novalidate><div class="overlay-body">'+intentSummary+
      '<fieldset class="qk-editor-fields">'+fields+'</fieldset>'+
      (live ? '<p class="muted small qk-save-scope" data-qk-save-scope></p>' : '')+
      '<p class="res-error" data-qk-error role="alert" hidden></p></div>'+
      '<footer class="overlay-foot">'+button('Cancel','qk-close')+
      '<button type="submit" class="btn primary">'+(requestEditor?'Save':'Confirm')+'</button></footer></form>';
    draft.form=editor.querySelector('form');
    if(item.samples){
      const form=draft.form;
      editor.querySelector('.qk-capability dd').insertAdjacentHTML('beforeend',' '+H.amazonEnvironment.badge);
      form.querySelector('.qk-keyword-field').remove();
      form.querySelector('.qk-destination-fields').insertAdjacentHTML('beforebegin',
        '<label class="field"><span>Product</span><select name="sample">'+item.samples.map(row=>
          '<option value="'+h(row.id)+'"'+(row.url===item.url?' selected':'')+'>'+h(row.title)+'</option>').join('')+'</select></label>');
      form.querySelector('[type=submit]').textContent='Save preview';
      form.elements.sample.addEventListener('change',()=>{
        const row=item.samples.find(r=>r.id===form.elements.sample.value);
        form.elements.namedItem('name').value=row.title;
        form.elements.url.value=row.url;
        updateSave();
      });
    }
    draft.keywordStatus=editor.querySelector('[data-qk-keyword-status]');
    editor.addEventListener('cancel',event=>{event.preventDefault(); requestClose();});
    editor.addEventListener('click',event=>{
      if(event.target.closest('[data-qk-domain-tab]'))event.stopPropagation();
      if(outside(event)) requestClose();
    });
    draft.form.addEventListener('input',event=>{
      if(event.target.name==='keywords' || (event.target.name==='url' && !checkDelivery)) fieldError(event.target.name,'');
      if(event.target.name==='keywords' && draft.keywordStatus) draft.keywordStatus.textContent='';
      draft.form.querySelector('[data-qk-error]').hidden=true;
      if(checkDelivery && event.target.name==='url') validateLink();
      updateSave();
    });
    draft.form.addEventListener('keydown',event=>{
      if(event.target.name==='keywords' && event.key==='Enter' && !event.isComposing && event.keyCode!==229) {
        event.preventDefault();
        addKeyword();
      }
    });
    draft.form.addEventListener('submit',event=>{event.preventDefault(); void saveDraft();});
    if(checkDelivery) field('url').addEventListener('blur',()=>{if(draft && !draft.saving) validateLink(true);});
    if(!rewards && !item.samples){
      renderKeywords();
      updateControls();
    }
    if(item.samples)updateControls();
    updateSave();
    editor.showModal();
    if(checkDelivery && item.url) {
      const issue=item.shortcut?.linkIssue || item.linkIssue;
      if(issue || item.shortcut?.cardUrl || item.cardUrl) setLinkCheck(item.url,issue);
      else validateLink();
    }
  }

  const field=name=>draft.form.elements.namedItem(name);
  function fieldError(name,message,focus=true) {
    const input=field(name);
    const error=document.getElementById(input.getAttribute('aria-describedby').split(' ')[0]);
    error.textContent=message;
    error.hidden=!message;
    if(message) {
      input.setAttribute('aria-invalid','true');
      if(focus) input.focus();
    } else input.removeAttribute('aria-invalid');
  }

  function setLinkCheck(raw,issue,pending=false) {
    draft.linkCheck={raw,issue,pending};
    fieldError('url',issue ? linkIssueText(issue,raw) : '',false);
    const status=draft.form.querySelector('[data-qk-link-status]');
    status.textContent=pending ? 'Checking link…' : '';
    const action=draft.form.querySelector('[data-qk-link-action]');
    action.innerHTML=issue==='domain_not_verified' ? storeDomainsLink(true) :
      ['verification_unavailable','tracking_not_configured'].includes(issue) ? button('Retry link check','qk-retry-link',{variant:'ghost'}) : '';
    action.hidden=!action.innerHTML;
    updateSave();
  }

  function validateLink(immediate=false,retry=false) {
    const active=draft;
    const raw=field('url').value.trim();
    if(!retry && active.linkCheck?.raw===raw && !(immediate && active.linkTimer)) return;
    clearTimeout(active.linkTimer);
    active.linkTimer=undefined;
    active.linkRequest?.abort();
    if(!raw) return setLinkCheck(raw,active.item.kind==='custom' ? 'invalid_url' : null);
    const url=validDestination(raw);
    if(!url || new URL(url).port) return setLinkCheck(raw,'invalid_url');
    setLinkCheck(raw,null,true);
    const request=new AbortController();
    active.linkRequest=request;
    const check=async()=>{
      active.linkTimer=undefined;
      let issue;
      try {
        const result=await quikrRequest(active.context.channel,{action:'validate-link',channel:active.context.channel,url},request.signal);
        issue=result.cardUrl && result.linkIssue===null ? null : result.linkIssue || 'verification_unavailable';
      } catch {
        issue='verification_unavailable';
      }
      if(draft===active && !request.signal.aborted) setLinkCheck(raw,issue);
    };
    if(immediate) void check();
    else active.linkTimer=setTimeout(check,300);
  }
  H.action('qk-retry-link',()=>validateLink(true,true));
  window.addEventListener('focus',()=>{
    if(draft?.checkDelivery && !draft.saving && draft.linkCheck?.issue==='domain_not_verified') validateLink(true,true);
  });

  function renderKeywords() {
    const container=draft.form.querySelector('[data-qk-chips]');
    if(container) container.innerHTML=draft.words.map((word,index)=>chip(word,index)).join('');
    const manager=draft.form.querySelector('[data-qk-keyword-manager]');
    if(manager) {
      manager.hidden=!draft.words.length;
      if(manager.hidden) manager.open=false;
      manager.querySelector('ul').innerHTML=draft.words.map((word,index)=>
        '<li><span>'+h(word)+'</span>'+removeKeywordButton(word,index)+'</li>').join('');
    }
  }

  function addKeyword(value=field('keywords').value) {
    if(draft.keywordStatus) draft.keywordStatus.textContent='';
    const word=value.trim();
    if(!word) { fieldError('keywords','Enter a keyword.'); return false; }
    const matches=existing=>existing.toLowerCase()===word.toLowerCase();
    const inOtherRoute=visibleRoutes.some(item=>item.kind===draft.item.kind && !item.create &&
      item.id!==draft.item.id && item.keywords.some(matches));
    if(draft.words.some(matches) || inOtherRoute) {
      fieldError('keywords','This keyword is already configured.');
      return false;
    }
    if(live && (draft.words.length >= 20 || word.length > 60)) {
      fieldError('keywords','Enter up to 20 keywords, each 1 to 60 characters.');
      return false;
    }
    draft.words.push(word);
    field('keywords').value='';
    fieldError('keywords','');
    renderKeywords();
    if(draft.keywordStatus) draft.keywordStatus.textContent='Keyword added.';
    updateSave();
    field('keywords').focus();
    return true;
  }

  function updateControls() {
    const {item,mode}=draft;
    field('name').readOnly=Boolean(item.intent) || mode==='default';
    field('url').readOnly=mode==='default';
    let controls='';
    if(item.kind==='custom'||item.samples) return;
    if(item.defaultUrl) {
      controls=mode==='default' ? button('Override','qk-override',{variant:'ghost'}) :
        button(item.override ? 'Reset to default' : 'Use Hommio Default','qk-reset',{variant:'ghost'});
    } else if(live && item.override) {
      controls=button('Remove brand link','qk-reset',{variant:'ghost'});
    }
    draft.form.querySelector('[data-qk-controls]').innerHTML=controls;
  }

  function changes() {
    const {item,words,mode}=draft;
    const name=field('name')?.value.trim() ?? item.name;
    const raw=field('url').value.trim();
    const pending=field('keywords')?.value.trim() ?? '';
    const description=field('description')?.value.trim() ?? item.description;
    const keywords=JSON.stringify(words)!==JSON.stringify(item.keywords);
    const destination=raw!==item.url || name!==item.name || (mode==='default' && item.override);
    const dirty=Boolean(pending || keywords || destination || description!==item.description);
    return {name,raw,description,pending,keywords,dirty};
  }

  function updateSave() {
    if(draft.item.samples){
      draft.form.querySelector('[data-qk-save-scope]').textContent='Local preview only. No Quikr settings will be published.';
      return;
    }
    const change=changes();
    draft.form.querySelector('[type=submit]').disabled=Boolean(draft.saving) || !change.dirty || isBlockedLink(change.raw);
    const scope=draft.form.querySelector('[data-qk-save-scope]');
    if(scope) scope.textContent=draft.item.kind!=='toki' ? 'Saving publishes this configuration to Quikr.' :
      draft.rewardsChanged ? 'The rewards page changed in another tab. Saving will replace that address.' :
      'Saving also updates the customer rewards page in Toki settings.';
  }

  function isBlockedLink(raw) {
    if(draft.item.kind==='toki')return !liveState.rewards.value?.connected;
    if(!draft.checkDelivery) return false;
    if(!raw) return draft.item.kind==='custom';
    const check=draft.linkCheck;
    return !check || check.raw!==raw || check.pending || Boolean(check.issue);
  }

  function closeEditor() {
    const id=draft.item.id;
    clearTimeout(draft.linkTimer);
    draft.linkRequest?.abort();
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
    (editButton(id) || document.querySelector('[data-do="qk-add-link"]') || document.getElementById('content')).focus({preventScroll:true});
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
  H.action('qk-add-link',()=>{
    if(draft||!liveState.shortcuts.value||!liveState.account.value?.access?.canWriteConfig)return;
    const linkId=crypto.randomUUID();
    openEditor({id:'link:'+linkId,linkId,kind:'custom',create:true,name:'',url:'',description:'',keywords:[]});
  });
  H.action('qk-close',requestClose);
  H.action('qk-add-term',()=>addKeyword(H.ctx.query.get('term')));
  H.action('qk-remove',element=>{
    draft.words.splice(Number(element.dataset.index),1);
    if(draft.keywordStatus) draft.keywordStatus.textContent='Keyword removed.';
    renderKeywords();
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
        if(draft.checkDelivery) validateLink(true);
        updateControls();
        updateSave();
        draft.form.querySelector('[data-do="qk-override"]').focus();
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
    const entry={keywords:words};
    if(url && mode!=='default') Object.assign(entry,{url,name});
    saved[item.id]=entry;
    H.set(ctx.key,saved,{requirePersistence:true});
  }

  async function saveDraft() {
    if(draft?.item.samples){
      const {item,form}=draft;
      const id=form.elements.sample.value;
      closeEditor();
      return item.onPick(id);
    }
    if(draft.saving || !changes().dirty || isBlockedLink(changes().raw)) return;
    if(changes().pending && !addKeyword()) return;
    const active=draft, {item,context:ctx,mode,form}=active;
    const change=changes();
    const custom=item.kind==='custom';
    const url=validDestination(change.raw,!live);
    const error=form.querySelector('[data-qk-error]');
    if((change.raw && !url) || (custom && !url) ||
      (!live && !url && (change.name!==item.name || (mode==='override' && Boolean(item.defaultUrl))))) {
      fieldError('url',live ? 'Enter a public HTTPS address.' : 'Enter an HTTPS URL or a Hommio path starting with /.');
      return;
    }
    if(live&&(!change.name||(custom&&!change.description))) {
      error.textContent=custom ? 'Enter a name and description.' : 'Enter a destination name.';
      error.hidden=false;
      return;
    }
    active.saving=true;
    error.hidden=true;
    form.querySelector('fieldset').disabled=true;
    editor.querySelectorAll('[data-do="qk-close"]').forEach(control=>{control.disabled=true;});
    const submit=form.querySelector('[type=submit]');
    submit.setAttribute('aria-busy','true');
    updateSave();
    let linkError;
    try {
      if(item.kind==='toki'){
        const scope=liveState;
        const saved=await H.saveTokiRewards(change.raw);
        if(draft!==active || liveState!==scope)return;
        if(scope.rewards.value?.shop===item.shop)scope.rewards.value.redemptionUrl=saved;
      } else if(live) {
        const scope=liveState;
        const setup=H.setup?.capture('subscription');
        const payload=custom
          ? {action:'save-link',channel:ctx.channel,id:item.linkId ?? await subscriptionIntentId(ctx,item.intent),
            create:item.create===true,title:change.name,description:change.description,url,
            ...((change.keywords || (item.intent && item.create))&&{keywords:active.words})}
          : {action:'save-shortcut',channel:ctx.channel,id:item.id,label:change.name,url,...(change.keywords&&{keywords:active.words})};
        const config=await configurationRequest(ctx.channel,payload);
        if(liveState===scope) scope.shortcuts.value=config;
        if(draft!==active) return;
        if(item.id==='subscription'&&url&&config.shortcuts.some(row=>row.id==='subscription'&&row.url===url)&&await H.setup?.complete('subscription',undefined,setup)){closeEditor();return;}
      } else storeDraft(active,change,url);
      if(live)liveState.linkSaved=change.raw?(item.kind||'shortcut'):null;
      closeEditor();
      H.render();
      editButton(item.id)?.focus({preventScroll:true});
      H.toast(item.kind==='toki'?'Rewards page saved.':'Quikr settings saved');
    } catch(err) {
      if(draft!==active) return;
      if(active.checkDelivery && err.linkIssue) {
        linkError=err.linkIssue;
        setLinkCheck(change.raw,linkError);
      } else {
        error.textContent=live ? err.message : 'Could not save these changes in this browser. Please try again.';
        error.hidden=false;
      }
    } finally {
      if(draft===active) {
        active.saving=false;
        form.querySelector('fieldset').disabled=false;
        editor.querySelectorAll('[data-do="qk-close"]').forEach(control=>{control.disabled=false;});
        submit.removeAttribute('aria-busy');
        updateSave();
        (linkError ? field('url') : submit).focus({preventScroll:true});
      }
    }
  }
})();
