(() => {
  'use strict';
  const H = window.Hub;
  const {h,button} = H;
  const routes = {
    integrations:'/brand/settings/integrations/amazon', products:'/brand/resources/products',
    banner:'/brand/magnets/campaigns', quikr:'/brand/resources/quikr',
  };
  const {customer,authUser}=window.brandAccount||{};
  if(!customer?.id||!authUser?.id||H.channel()!=='amazon')return;
  const key='amazon-env:'+customer.id+':'+authUser.id;
  const read=()=>localStorage.getItem(key)||'production';
  const source=read();
  const official=source==='official';
  const replayKey=key+':replay';
  const replay=source==='batch'&&sessionStorage.getItem(replayKey)==='1';
  const enabled=()=>H.channel()==='amazon'&&(official||source==='batch');
  const active=()=>enabled()&&Object.keys(routes).find(k=>routes[k]===H.ctx.path);
  function refresh(){if(read()!==source)location.reload();}
  window.addEventListener('storage',refresh);
  window.addEventListener('pageshow',refresh);
  H.action('sb-environment',el=>{
    if(H.ctx.path!==routes.integrations||busy)return;
    localStorage.setItem(key,el.value);
    refresh();
  });
  // Local development only. Other admin pages remain readable, with live writes blocked.
  if(enabled()){
    const fetchLive=window.fetch.bind(window);
    window.fetch=(input,init)=>{
      const url=new URL(input.url||input,location.href);
      const method=(init?.method||input.method||'GET').toUpperCase();
      if(url.origin===location.origin&&url.pathname.startsWith('/api/')&&!url.pathname.startsWith('/api/auth/')&&
        !['GET','HEAD'].includes(method)&&url.pathname!=='/api/admin/campaigns/audience/preview'){
        return Promise.resolve(Response.json({error:'Live changes are disabled in Sandbox.'},{status:403}));
      }
      return fetchLive(input,init);
    };
  }
  const primary = {variant:'primary'};
  const badge='<span class="sandbox-badge">Sandbox</span>';
  let state, loading, busy, failure, message;

  async function request(body,practice=replay) {
    if(body?.action==='batch'&&!connected())throw Error('Connect Amazon first.');
    const headers=practice?{'X-Sandbox-Session':'replay'}:{};
    const response = await fetch('/dev/amazon-sandbox/catalog',{
      cache:'no-store', credentials:'same-origin',headers,
      ...(body && {method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)}),
    });
    const result = await response.json().catch(()=>null);
    if (!response.ok || !result) throw Error(result?.error || 'Could not load the sandbox. Try again.');
    return result;
  }
  let scenario='initial', search='', retry;
  const scenarios=[
    ['initial','Full import · 48 listings'],['update','Rename one & delist one'],
    ['denied','Access denied'],['timeout','Page 2 timeout'],['partial','Incomplete details'],
  ];
  function samples(data=state) {
    const rows=official?(data?.product?[{...data.product,id:'official',status:'active',amazon_marketplace:'US'}]:[]):data?.batch.rows||[];
    return rows.map(row=>({...row,name:row.title,marketplace:row.amazon_marketplace,
      url:row.url||'https://www.amazon.com/dp/'+row.asin,
      offers:row.amazon_offers,updated:row.catalog_saved_at,productTypes:row.product_types,sellerId:row.amazon_seller_id,
      image_url:row.image_url?.replace('https://sandbox.invalid/','/')||null}));
  }
  const available=data=>samples(data).filter(row=>row.status==='active');
  H.readSandboxBannerProducts=async()=>{
    if(!enabled()||H.ctx.path!==routes.banner+'/new')return [];
    return available(await request()).map(row=>({...row,id:'sandbox:'+row.id,sandbox:true}));
  };
  const slot='<div id="sb-content" aria-live="polite"></div>';
  function picker(label,value,items,action='sb-environment'){
    return '<label class="sb-field">'+label+'<select data-change="'+action+'">'+items.map(([id,text])=>
      '<option value="'+id+'" '+(value===id?'selected':'')+'>'+h(text)+'</option>').join('')+'</select></label>';
  }
  const storage=replay?sessionStorage:localStorage;
  const setupKey=key+':setup:'+(replay?'replay':source);
  const seller=official?'SBOFFICIAL01':'SBTEST01';
  const demo={clientId:'demo-lwa-client',clientSecret:'demo-secret',refreshToken:'demo-refresh-token'};
  const brand=official?'SAMSUNG':'VOLTERRA';
  function setup(){
    const saved=storage.getItem(setupKey);
    return saved?JSON.parse(saved):{
      brandName:brand,
      settings:{brand_logo_url:new URL('platform-icons/sandbox-brand.svg',document.baseURI).href},
      sellingAccounts:[{id:'sample',label:brand+' US',marketplace_code:'US',marketplace_domain:'amazon.com',
        marketplace_id:'ATVPDKIKX0DER',seller_id:seller,storefront_url:'https://www.amazon.com/s?me='+seller,status:'active'}]
    };
  }
  function saveSetup({brandLogoUrl,sellingAccounts}){
    const previous=setup();
    const accounts=sellingAccounts.map(row=>{
      const old=previous.sellingAccounts.find(a=>a.id===row.id);
      const unchanged=old?.seller_id===row.sellerId&&old.marketplace_id===row.marketplaceId;
      return {id:row.id||crypto.randomUUID(),label:row.label,marketplace_code:row.marketplaceCode,
        marketplace_domain:row.marketplaceDomain,marketplace_id:row.marketplaceId,seller_id:row.sellerId,
        storefront_url:row.storefrontUrl,status:row.status,verified:unchanged&&old.verified};
    });
    storage.setItem(setupKey,JSON.stringify({brandName:brand,settings:{brand_logo_url:brandLogoUrl},sellingAccounts:accounts}));
  }
  function connections(){
    const accounts=setup().sellingAccounts.filter(a=>a.status==='active').map(a=>({
      id:a.id,label:a.label,sellerId:a.seller_id,marketplace:a.marketplace_code,
      eligible:a.marketplace_code==='US'&&a.marketplace_id==='ATVPDKIKX0DER'&&a.marketplace_domain==='amazon.com'&&a.id==='sample'&&a.seller_id===seller,
      count:a.id==='sample'&&state?available().length:undefined,
      syncedAt:official?state?.syncedAt:state?.batch?.stats?.started,
      connected:official?a.id==='sample'&&Boolean(state?.connected):Boolean(a.verified)
    }));
    return {accounts};
  }
  const connected=()=>connections().accounts.some(a=>a.connected&&a.eligible&&a.id==='sample');
  async function authorize(input){
    if(input.brand!==brand)throw Error('Use the sample catalog brand '+brand+'.');
    if(official){
      state=await request({action:'connect',clientId:input.clientId,clientSecret:input.clientSecret,refreshToken:input.refreshToken});
      failure=message='';
      render();
      return;
    }
    if(Object.keys(demo).some(k=>input[k]!==demo[k]))throw Error('Reopen the form and use the supplied demo credentials.');
    const data=setup();
    const account=data.sellingAccounts.find(row=>row.id===input.accountId);
    if(!account)throw Error('Save the selling account first.');
    if(account.id!=='sample'||account.seller_id!==seller)throw Error('Use the prefilled US seller SBTEST01.');
    account.verified=true;
    storage.setItem(setupKey,JSON.stringify(data));
  }
  function refreshStatus(){
    const root=document.querySelector('[data-native-setting="amazon"]');
    if(root)H.refreshSandboxConnections?.(root);
  }
  async function sync(accountId){
    if(active()!=='products')throw Error('Open Products to sync your Amazon catalog.');
    if(accountId!=='sample'||!connected())throw Error('Connect Amazon first.');
    if(busy)throw Error('A sync is already in progress.');
    busy='Syncing products…';
    failure=message='';
    retry=null;
    render();
    try{
      state=await request(official?{action:'sync'}:{action:'batch',mode:scenario});
      return official?{count:state.product?1:0,archived:0}:state.batch.stats;
    }finally{
      busy='';
      render();
    }
  }
  const communityKey=setupKey+':community';
  let community;
  async function communityCatalog(){
    const data=await request();
    const accounts=setup().sellingAccounts.filter(a=>a.status==='active' &&
      (official?data.connected&&a.id==='sample':a.verified));
    const products=available(data).filter(p=>accounts.some(a=>a.id==='sample'&&a.seller_id===seller&&
      a.marketplace_id==='ATVPDKIKX0DER'&&a.marketplace_code==='US'&&a.marketplace_domain==='amazon.com'&&
      (official||p.amazon_seller_id===seller)&&p.asin));
    return {accounts,products,started:Date.parse(official?data.syncedAt:data.batch?.stats?.started)||Date.now()};
  }
  H.amazonEnvironment={
    community(){
      if(!enabled())throw Error('Open the Amazon sandbox.');
      return community??=import('./sandbox-community.js').then(({communityStore})=>communityStore({
        key:communityKey,storage,setup,catalog:communityCatalog,active:()=>enabled()&&read()===source
      }));
    },
    active:enabled,source:replay?'replay':source,setup,saveSetup,connections,authorize,refreshStatus,sync,badge,load,
    credentials:official?{brand}:{brand,...demo},
    settings(){
      const select=picker('Environment',enabled()?'batch':'production',[['production','Production'],['batch','Sandbox']]);
      const products=enabled()?picker('Product source',source,[['batch','Simulated catalog'],['official','Official Amazon sample']]):'';
      const tests=enabled()&&!official?'<div class="sb-actions">'+picker('Import scenario',scenario,scenarios,'sb-scenario')+
        button('Start fresh test','sb-fresh')+(replay?button('End test','sb-end'):button('Reset batch','sb-reset'))+'</div>':'';
      return '<details class="panel panel-body" data-environment><summary>Environment <span class="muted">'+
        (enabled()?'Sandbox':'Production')+'</span></summary><div class="sb-actions">'+select+products+'</div>'+tests+'</details>';
    },
    products(){
      return H.resourceOps.amazonCatalogHead('',true)+slot;
    },
    quikr(){return H.head({title:'Quikr',desc:'Manage the action links customers can open from Quikr.'})+slot;}
  };
  function destinations(){
    const id=official?(state.quikr?'official':null):state.batch.quikr;
    const selected=available().find(row=>row.id===id);
    return H.quikrProductTable(selected,available().length>0);
  }
  function render() {
    const page=active(),root=document.getElementById('sb-content');
    if(!root||!page)return;
    let body='';
    if(page==='integrations'){
      if(!busy)refreshStatus();
      root.innerHTML=failure?'<p role="alert">'+h(failure)+' '+button('Retry','sb-retry')+'</p>':'';
      const reset=document.querySelector('[data-do="sb-reset"]');
      if(reset)reset.hidden=!state?.batch.stats;
      return;
    }
    if(state){
      if(page==='products'){
        const actions=document.querySelector('[data-amazon-sync-slot]');
        const rows=samples(),canWrite=Boolean(window.brandAccount?.access?.canWriteConfig);
        const seller={status:connected()?'connected':'disconnected'};
        const guide=H.amazonResources.sellerGuide(rows,seller,canWrite);
        if(actions)actions.innerHTML=canWrite&&!guide?H.amazonResources.syncButton():'';
        body=guide+H.resourceOps.amazonTable(rows,true);
      }
      if(page==='quikr')body=destinations();
    }
    root.innerHTML=(failure?'<p role="alert">'+h(failure)+' '+button('Retry','sb-retry')+'</p>':
      busy||message||loading?'<p role="status">'+h(busy||message||'Loading…')+'</p>':'')+body;
    const table=root.querySelector('#sb-catalog');
    if(table)H.filterList(table,search);
    document.querySelectorAll('[data-change="sb-environment"],[data-do="amz-catalog-sync"],#sb-content button:not([data-list-page]),#sb-content select').forEach(el=>{
      if(el.closest('[data-list-size]'))return;
      el.disabled=Boolean(busy||loading&&el.dataset.change!=='sb-environment');
    });
  }
  async function load() {
    if (loading || busy) return;
    loading=true;
    const prior=state;
    try { const next=await request(); if(state===prior)state=next; }
    catch (error) { state=null; failure=error.message; }
    finally { loading=false; render(); }
  }
  let previous;
  H.afterRender(()=>{
    const page=active();
    const changed=page!==previous;
    previous=page;
    if (changed) { failure=''; message=''; state=null; search=''; retry=null; }
    if (!page||page==='banner') return;
    if (changed || (!state && !failure)) void load();
    render();
  });
  async function change(body) {
    const page=active();
    if (!page || busy || loading) return;
    failure=''; message=''; retry=null;
    busy='Saving…';
    render();
    try {
      const result=await request(body);
      if(body.action==='reset-batch')storage.removeItem(communityKey);
      if (page===active()) {
        state=result;
        if(body.action==='pick'||body.action==='select')message='Preview saved locally.';
      }
    } catch (error) {
      if (page===active()) {
        failure=error.message;
        retry=body;
      }
    } finally {
      busy='';
      if (page!==active() && active()) void load();
      render();
    }
  }
  H.action('sb-fresh',()=>H.dialog('Start a fresh Amazon test?',
    '<p>Start disconnected with 0 products. This replaces the previous practice run. Your saved simulated catalog and selling account stay unchanged.</p>',
    button('Cancel','shell-close')+button('Start from zero','sb-start',primary)));
  H.action('sb-start',async el=>{
    if(official||active()!=='integrations'||busy||el.disabled)return;
    el.disabled=true;
    try{
      await request({action:'reset-batch'},true);
      sessionStorage.removeItem(key+':setup:replay');
      sessionStorage.removeItem(key+':setup:replay:community');
      sessionStorage.setItem(replayKey,'1');
      location.reload();
    }catch(error){H.close();H.toast(error.message);}
  });
  H.action('sb-end',()=>{
    sessionStorage.removeItem(replayKey);
    location.reload();
  });
  H.action('sb-scenario',el=>{
    scenario=el.value;
    failure=message=''; retry=null;
    render();
  });

  H.action('sb-reset',()=>H.dialog('Reset simulated catalog?',
    '<p>This clears your local batch, Community activity and Quikr selection. Saved drafts may need a new product. You can reimport the samples.</p>',
    button('Cancel','shell-close')+button('Reset test data','sb-reset-confirm',primary)));
  H.action('sb-reset-confirm',()=>{H.close(); scenario='initial'; search=''; return change({action:'reset-batch'});});
  H.action('sb-search',el=>{search=el.value; const table=document.getElementById('sb-catalog'); if(table)H.filterList(table,search);});
  H.action('sb-detail',el=>H.resourceOps.amazonProduct(el.dataset.id,samples()));
  H.action('sb-edit',()=>H.sandboxQuikr(available(),official?'official':state.batch.quikr,id=>
    change(official?{action:'select',target:'quikr',selected:true}:{action:'pick',target:'quikr',id})));
  H.action('sb-disconnect',()=>change({action:'disconnect'}));


  H.action('sb-retry',()=>{
    if(retry)return change(retry);
    failure=''; void load();
  });
})();
