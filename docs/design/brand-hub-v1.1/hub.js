(() => {
  'use strict';
  const icons = {
    help:'<circle cx="12" cy="12" r="9"/><path d="M9.4 9a2.7 2.7 0 1 1 4 2.4c-1.1.6-1.4 1-1.4 2.1M12 17h.01"/>',
    dashboard:'<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="11" width="7" height="10" rx="1.5"/><rect x="3" y="14" width="8" height="7" rx="1.5"/>',
    orders:'<path d="m3.5 7.2 8.5-4.5 8.5 4.5v10L12 21.7l-8.5-4.5zM3.5 7.3l8.5 4.5 8.5-4.5M12 12v9.3M7.8 5l8.7 4.5"/>',
    magnets:'<path d="m4 4 2.6 2.6M2.7 11.6h3.7M11.4 2.6v3.5"/><path d="m7.4 11.6 4 4a3 3 0 0 0 4.2-4.2l-4-4 3.5-3.5 4.1 4a8 8 0 1 1-11.3 11.3l-4-4z"/>',
    resources:'<path d="M3 6.5a2 2 0 0 1 2-2h5l2 2H19a2 2 0 0 1 2 2v9.7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3.5 10h17"/>',
    analytics:'<path d="M3 3.5v17h18M7 16v-4m5 4V7m5 9v-7"/>',
    settings:'<path d="m9.5 4 1-1.5h3L14.5 4l1.7 1 1.8-.1 1.6 2.7-.9 1.7v2l1.2 1.8-1.1 2.8-2 .4-1.4 1.3-.5 2h-3.2l-1.2-1.7-1.8-.7-2 .3-1.6-2.7.9-1.8-.1-2-1-1.6L6 6.8l2-.3z"/><circle cx="12" cy="11.4" r="3"/>',
    'chevron-down':'<path d="m6 9 6 6 6-6"/>','chevron-right':'<path d="m9 6 6 6-6 6"/>',
    'arrow-right':'<path d="M4 12h15m-6-6 6 6-6 6"/>','arrow-left':'<path d="M20 12H5m6-6-6 6 6 6"/>',
    'arrow-up-right':'<path d="M6 18 18 6M7 6h11v11"/>',
    'arrow-up':'<path d="M12 19V5m-6 6 6-6 6 6"/>','arrow-down':'<path d="M12 5v14m-6-6 6 6 6-6"/>',
    check:'<path d="m4.5 12 5 5L20 6.5"/>', close:'<path d="m6 6 12 12M6 18 18 6"/>',
    menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',
    ellipsis:'<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></g>',
    side:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
    product:'<path d="m3 7 8.7-4.5L21 7v10l-9.2 4.5L3 17zM3.5 7.2l8.3 4.4 8.8-4.3m-8.8 4.5v9"/>',
    ticket:'<path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM15 7v2m0 2v2m0 2v2"/>',
    identity:'<path d="m14 4 6 6-9 9-7 1 1-7zM14.5 4.5l5 5M5 13l6 6"/><path d="m8 15 6-6"/>',
    households:'<path d="m3 11 9-8 9 8M5.5 9.5V21h13V9.5M10 21v-6h4v6"/>',
    activity:'<path d="M2.5 12h4l3-7 4.3 14 3-8 1.4 1h3.3"/>',
    revenueHouseholds:'<circle cx="9" cy="8" r="3.6"/><path d="M2 20v-2a7 7 0 0 1 12-4M18 12v9m3-6.6c-1.8-2.2-6.2-1.7-6 .9.2 2.3 6.3.8 5.9 3.6-.5 1.9-4.4 2.4-6 .6"/>',
    revenue:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 9h.5M17.5 15h.5"/>',
    calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
    search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    tag:'<path d="M3 4h9l9 9-8 8-10-10z"/><circle cx="7.5" cy="8" r="1"/>',
    coffee:'<path d="M3 8h13v6a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM16 9h2a3 3 0 0 1 0 6h-2M2 21h17M7 3v2m4-3v3"/>',
    book:'<path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v14"/>',
    layers:'<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
    flag:'<path d="M5 21V4c4-3 9 3 14 0v10c-5 3-10-3-14 0"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
    lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3"/>',
    warning:'<path d="M12 3 2 20h20L12 3zm0 6v4m0 3v.2"/>',
    alert:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v.2"/>',
    info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.4"/>',
    grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    plus:'<path d="M12 4v16M4 12h16"/>',upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
    pencil:'<path d="m16 4 4 4M4 20l4-.8L21 6l-3-3L5 16z"/>',
    copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V3H3v13h5"/>',
    user:'<circle cx="12" cy="7.5" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>'
  };
  const icon = (name,size=18) => '<svg class="icon" aria-hidden="true" width="'+Number(size)+'" height="'+Number(size)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+(icons[name]||icons.grid)+'</svg>';
  const h = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const campaignsLabel = 'Banner';
  const communityLabel = 'Community';
  const groups = [
    ['Analytics','analytics',null],
    ['Orders & Batches','orders',[['Orders','orders'],['Batches','magnets/batches']]],
    ['Campaigns','magnets',[[campaignsLabel,'magnets/campaigns'],['Survey','resources/surveys']]],
    ['Resources','resources',[['Products','resources/products'],['Coupons','resources/rewards'],['Quikr','resources/quikr'],[communityLabel,'resources/community'],['Points','resources/points'],['Membership','resources/membership'],['Recipes','resources/recipes']]],
    ['Settings','settings',[['Brand identity','settings/identity'],['For You','settings/for-you','dtc'],['For You','settings/amazon-for-you','amazon'],['Preview','settings/preview'],['Integrations','settings/integrations'],['Account','settings/account']]]
  ];
  const routes=new Map(), actions=new Map(), hooks=[];
  const memory=new Map();
  const keyPrefix='hommio.brand.v11.';
  const baseRoute='/brand/analytics';
  const fileMode=location.protocol==='file:' || !(location.pathname==='/'||location.pathname.startsWith('/brand/'));
  const hostedWorkspace = new URL(document.baseURI).pathname === '/brand-ui-assets/';
  const bannerMock = document.documentElement?.dataset?.bannerMock === 'workspace';
  const bannerMockEntry = document.querySelector('meta[name="hommio-banner-mock"]');
  const bannerRoute = /^\/brand\/magnets\/campaigns(?:[/?]|$)/;
  function readLocation(){
    const raw=location.hash.startsWith('#/brand/') ? location.hash.slice(1) : location.pathname.startsWith('/brand/') ? location.pathname+location.search : baseRoute+location.search;
    const u=new URL(raw,'https://prototype.local');
    return {path:u.pathname.replace(/\/$/,'')||baseRoute,query:u.searchParams};
  }
  const ctx=readLocation();
  const channels = window.brandChannel;
  const legacyChannel=ctx.query.get('channel');
  if(channels.valid(legacyChannel))channels.save(legacyChannel);
  let currentChannel = channels.read();
  function storageKey(key){
    const global=key==='identity'||key==='setup-identity';
    return keyPrefix+(currentChannel==='amazon' && !global?'amazon.':'')+key;
  }
  const batchKey = key=>key.startsWith('mx.batch.') || key.startsWith('mx.batchdraft.');
  // Bulk changes become visible in one storage write. Existing per-batch records remain readable.
  function saveBatchRecords(records){
    const k=storageKey('mx.batchRecords');
    const merged={...get('mx.batchRecords',{}),...records};
    localStorage.setItem(k,JSON.stringify(merged));
    memory.set(k,merged);
  }
  const pointsKeys=new Set(['resource-points','action-caps','points-mode','points-reward']);
  // Older workspaces have separate keys. After the first save all Points fields share one record.
  function get(key,fallback){
    if(pointsKeys.has(key)){
      const settings=get('points-settings',null);
      if(settings && Object.hasOwn(settings,key))return settings[key] ?? fallback;
    }
    if(batchKey(key)){
      const records=get('mx.batchRecords',{});
      if(Object.hasOwn(records,key)) return records[key] ?? fallback;
    }
    const k=storageKey(key);
    try{return JSON.parse(localStorage.getItem(k))??memory.get(k)??fallback;}
    catch{return memory.get(k)??fallback;}
  }
  function set(key,value,{requirePersistence=false}={}){
    if(pointsKeys.has(key)){
      const settings=get('points-settings',null);
      if(settings)return set('points-settings',{...settings,[key]:value},{requirePersistence});
    }
    if(batchKey(key) && Object.hasOwn(get('mx.batchRecords',{}),key)){
      saveBatchRecords({[key]:value});
      return;
    }
    const k=storageKey(key);
    try{localStorage.setItem(k,JSON.stringify(value));}
    catch(error){
      if(requirePersistence)throw error;
      toast('Browser storage is unavailable. Changes last for this session.');
    }
    memory.set(k,value);
  }
  function href(path){
    const u=new URL(path,'https://prototype.local');
    if(u.pathname==='/brand/dashboard')u.pathname=baseRoute;
    u.searchParams.delete('channel');
    window.Hub?.setup?.carry(u);
    return (fileMode?'#':'')+u.pathname+u.search;
  }
  // Analytics is the workspace home, including a first visit.
  if(!fileMode && location.pathname==='/' && !location.hash){
    history.replaceState({hubChannel:currentChannel},'',href(baseRoute+location.search));
    Object.assign(ctx,readLocation());
  }
  function allowed(path){
    if(/^\/brand\/help-center(?:\/|$)/.test(path))return currentChannel==='dtc';
    if(window.brandAccount?.access?.role==='Member' && /^\/brand\/(setup-status|settings\/(identity|integrations|tracking))(\/|$)/.test(path))return false;
    if(path==='/brand/settings/for-you')return hostedWorkspace&&currentChannel==='dtc';
    if(path==='/brand/settings/amazon-for-you')return hostedWorkspace&&currentChannel==='amazon';
    return currentChannel!=='amazon'||!['/brand/resources/rewards','/brand/resources/recipes','/brand/resources/points','/brand/resources/membership','/brand/resources/segments'].some(p=>p===path||path.startsWith(p+'/'));
  }
  const navigationGuards = new Set();
  const navigationGuard = (proceed,destination) => [...navigationGuards].some(guard => guard(proceed,destination));
  function channelLanding(ctx){
    let path=ctx.path;
    if(['/brand/settings/amazon-for-you','/brand/settings/for-you'].includes(path))
      path=currentChannel==='amazon'?'/brand/settings/amazon-for-you':'/brand/settings/for-you';
    if(!allowed(path))path=baseRoute;
    if(path.startsWith('/brand/orders/'))path='/brand/orders';
    if(/^\/brand\/magnets\/(campaigns|batches)\//.test(path))path=path.split('/').slice(0,4).join('/');
    if(path.startsWith('/brand/resources/rewards/import/'))path='/brand/resources/rewards';
    if(path.startsWith('/brand/resources/recipes/'))path='/brand/resources/recipes';
    if(path.startsWith('/brand/resources/surveys/'))path='/brand/resources/surveys';
    if(path.startsWith('/brand/settings/integrations/'))path='/brand/settings/integrations';
    if(path==='/brand/resources/community/library'){
      const query=new URLSearchParams();
      for(const key of ['platform','tab'])if(ctx.query.has(key))query.set(key,ctx.query.get(key));
      if(query.size)path+='?'+query;
    }
    return href(path);
  }
  function reloadChannel(value){
    currentChannel=value;
    history.replaceState({hubChannel:value},'',channelLanding(readLocation()));
    location.reload(); // Discard module-local drafts and cached data from the previous channel.
  }
  function switchChannel(value, allowedToLeave=false){
    if(!channels.valid(value)||value===currentChannel)return;
    const selector=document.querySelector('[data-change="shell-channel"]');
    if(!allowedToLeave&&navigationGuard?.(()=>switchChannel(value,true))){
      selector.value=currentChannel;
      return;
    }
    if(!channels.save(value)){
      selector.value=currentChannel;
      toast('Allow cookies to change the sales channel.');
      return;
    }
    window.notifyBrandTabs?.('channel');
    reloadChannel(value);
  }
  function syncChannel(){
    const saved=channels.read();
    if(saved===currentChannel)return false;
    if(!navigationGuard?.(()=>reloadChannel(channels.read())))reloadChannel(saved);
    return true;
  }
  window.addEventListener('brand-channel-change',syncChannel);
  window.addEventListener('focus',syncChannel);
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible')syncChannel();
  });
  function normalizeHistory(){
    const route=readLocation();
    const state=history.state??{};
    const old=state.hubChannel;
    // Full-document links within Brand Hub can also be reached from another workspace page.
    const referrer=!fileMode&&document.referrer ? new URL(document.referrer) : null;
    const fromWorkspace=referrer?.origin===location.origin&&referrer.pathname.startsWith('/brand/')&&
      referrer.href!==location.href&&history.length>1;
    const hubBack=Object.hasOwn(state,'hubBack') ? state.hubBack : fromWorkspace ? referrer.pathname+referrer.search : null;
    const target=old&&old!==currentChannel ? channelLanding(route) :
      route.query.has('channel') ? href(route.path+'?'+route.query) : location.href;
    history.replaceState({...state,hubBack,hubChannel:currentChannel},'',target);
  }
  normalizeHistory();
  function attrs(raw){
    if(typeof raw==='string') return raw;
    return Object.entries(raw||{}).filter(([,v])=>v!==undefined&&v!==false).map(([k,v])=>h(k)+'="'+h(v===true?'':v)+'"').join(' ');
  }
  function controlClass(options){
    const base=options.iconOnly?'icon-btn':'btn '+h(options.variant||'secondary')+(options.size?' '+h(options.size):'');
    return base+(options.className?' '+h(options.className):'');
  }
  function controlAttrs(label,options){
    return attrs(options.iconOnly?{'aria-label':label,...options.attrs}:options.attrs);
  }
  function controlContent(label,options){
    return leadingIcon(options)+(options.iconOnly?'':options.provider?h(label):providerText(label));
  }
  function button(label,action,o={}){
    const busy=o.busy?' disabled aria-busy="true"':'';
    return '<button type="button" class="'+controlClass(o)+'" data-do="'+h(action)+'"'+busy+' '+controlAttrs(label,o)+'>'+controlContent(label,o)+'</button>';
  }
  function providerText(value){
    return h(value).replace(/\b(Shopify|Toki|Klaviyo)\b/g,name=>{
      const logo=window.Hub?.providerLogo?.(name);
      return logo?'<span class="provider-label">'+logo+'<span>'+name+'</span></span>':name;
    });
  }
  function leadingIcon(options){
    const logo=options.provider?window.Hub?.providerLogo?.(options.provider):'';
    return logo||(options.icon?icon(options.icon,16):'');
  }
  function link(label,path,o={}){
    const target=path==='/login'&&location.protocol!=='file:'
      ? '/login?'+new URLSearchParams({redirectedFrom:href(ctx.path+'?'+ctx.query,true).replace(/^#/, '')})
      : href(path);
    return '<a class="'+controlClass(o)+'" href="'+h(target)+'" '+controlAttrs(label,o)+'>'+controlContent(label,o)+'</a>';
  }
  function backLink(label,fallback,o={}){
    const previous=history.state?.hubBack;
    const name=previous&&href(previous).split('?')[0]!==href(fallback).split('?')[0] ? 'Back to previous page' : label;
    return link(name,previous||fallback,{iconOnly:true,icon:'arrow-left',...o,
      attrs:{...o.attrs,'data-hub-back':true,title:name}});
  }
  function goBack(){
    if(!history.state?.hubBack)return false;
    if(!navigationGuard?.(()=>history.back()))history.back();
    return true;
  }
  const formatListNumber = new Intl.NumberFormat('en-US');
  function listCount(total, page, size, unit, plural, pinned=0) {
    const noun = total === 1 ? unit : plural;
    if (total <= size+pinned) return formatListNumber.format(total)+' '+noun;
    const from = formatListNumber.format(page*size+1+(page?pinned:0));
    const to = formatListNumber.format(Math.min(total,(page+1)*size+pinned));
    return (from===to?from:from+'–'+to)+' of '+formatListNumber.format(total)+' '+noun;
  }
  function listFooter(total, unit, {plural=unit+'s', size=25, page=0, action='list-page', attrs={}}={}) {
    if (size===null) return '<footer class="list-footer"><span role="status">'+h(listCount(total,0,Infinity,unit,plural))+'</span></footer>';
    const first = page===0, last = (page+1)*size>=total;
    const data = action==='list-page' ? ' data-list-size="'+size+'" data-list-unit="'+h(unit)+'" data-list-plural="'+h(plural)+'"' : '';
    const control = (label, value, disabled) => button(label,action,{size:'sm',attrs:{...attrs,'data-value':value,disabled}});
    return '<footer class="list-footer"'+data+'><span data-list-count role="status">'+h(listCount(total,page,size,unit,plural))+'</span>'+
      '<nav aria-label="'+h(plural+' pagination')+'" data-list-controls'+(total<=size?' hidden':'')+'>'+
      control('Previous',-1,first)+control('Next',1,last)+'</nav></footer>';
  }
  function showListPage(footer, requestedPage, term='') {
    const root = footer.parentElement, {listUnit, listPlural} = footer.dataset;
    const size = Number(footer.dataset.listSize);
    const pinned = root.querySelectorAll('[data-list-pinned]').length;
    const items = [...root.querySelectorAll('[data-list-item]')];
    const disclosure = root.querySelector('[data-list-disclosure]');
    const expanded = disclosure?.getAttribute('aria-expanded')==='true';
    const matches = items.filter(item=>item.dataset.listItem.includes(term));
    if(disclosure) disclosure.closest('tr').hidden = Boolean(term)||!matches.some(item=>item.hasAttribute('data-list-collapsible'));
    const matched = matches.filter(item=>!disclosure||term||expanded||!item.hasAttribute('data-list-collapsible'));
    const last = Math.max(0,Math.ceil(matched.length/size)-1);
    const page = Math.min(last,Math.max(0,requestedPage));
    const shown = new Set(matched.slice(page*size,(page+1)*size));
    for (const item of items) item.hidden = !shown.has(item);
    footer.dataset.listPage = page;
    footer.dataset.listTerm = term;
    footer.querySelector('[data-list-count]').textContent = listCount(matched.length+pinned,page,size,listUnit,listPlural,pinned);
    const controls = footer.querySelector('[data-list-controls]');
    controls.hidden = last===0;
    controls.firstElementChild.disabled = page===0;
    controls.lastElementChild.disabled = page===last;
    const empty = root.querySelector('[data-list-empty]');
    if (empty) empty.hidden = matches.length>0;
  }
  function filterList(root, value='', page=0) {
    const footer = root?.querySelector('[data-list-size]');
    if (!footer) return false;
    showListPage(footer,page,value.trim().toLowerCase());
    return true;
  }
  actions.set('list-page',control=>{
    const footer = control.closest('[data-list-size]');
    showListPage(footer,Number(footer.dataset.listPage)+Number(control.dataset.value),footer.dataset.listTerm);
    if (control.disabled) footer.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
  });
  let nextActionMenuId=0;
  function actionMenu(subject,...commands){
    const {name,showSingle,buttonList}=subject&&typeof subject==='object'?subject:{name:subject};
    return actionPopover(name?'Actions for '+name:'Actions',commands,{showSingle,buttonList});
  }
  function actionPopover(label,commands,{labeled=false,showSingle=false,buttonOptions,buttonList=false}={}){
    const items=commands.filter(Boolean);
    if(!items.length||items.length===1&&!showSingle)return items[0]||'';
    const id='hub-actions-'+(++nextActionMenuId);
    const trigger=labeled?button(label,'shell-actions',{variant:'ghost',size:'sm',...buttonOptions,icon:'chevron-down',
      attrs:{'aria-label':label,'aria-expanded':'false','aria-controls':id,'data-popover-align':buttonList?'end':'start'}}):
      '<button type="button" class="icon-btn" data-do="shell-actions" aria-label="'+h(label)+
      '" aria-expanded="false" aria-controls="'+id+'">'+icon('ellipsis',18)+'</button>';
    return '<div class="hub-actions">'+trigger+
      '<div class="hub-actions-menu" id="'+id+'" popover="auto" role="group" tabindex="-1" aria-label="'+h(label)+'">'+
      '<ul class="'+(buttonList?'hub-action-buttons':'hub-action-items')+'">'+
      items.map(item=>'<li>'+item+'</li>').join('')+'</ul></div></div>';
  }
  function columnHeader(label, description, {content=h(label), ...attributes}={}){
    return '<th scope="col" aria-label="'+h(label)+'" '+attrs(attributes)+'>'+content+
      '<button type="button" class="column-help" aria-label="About '+h(label)+'" aria-description="'+h(description)+'">'+
      icon('info',13)+'</button></th>';
  }
  const columnHeaders=columns=>columns.map(column=>columnHeader(...column)).join('');
  const columnTooltip=document.createElement('span');
  columnTooltip.className='column-tooltip';
  columnTooltip.setAttribute('popover','manual');
  columnTooltip.setAttribute('role','tooltip');
  let columnHelpAnchor=null;
  let columnHelpTimer;
  function closeColumnHelp(){
    clearTimeout(columnHelpTimer);
    if(columnTooltip.matches(':popover-open'))columnTooltip.hidePopover();
    columnTooltip.remove();
    columnHelpAnchor=null;
  }
  function showColumnHelp(anchor){
    clearTimeout(columnHelpTimer);
    if(columnHelpAnchor===anchor&&columnTooltip.matches(':popover-open'))return;
    closeColumnHelp();
    columnHelpAnchor=anchor;
    columnTooltip.textContent=anchor.getAttribute('aria-description');
    anchor.parentElement.append(columnTooltip);
    columnTooltip.showPopover();
    positionPopover(columnTooltip,anchor);
  }
  function columnHelpContains(node){
    return columnHelpAnchor?.contains(node)||columnTooltip.contains(node);
  }
  document.addEventListener('pointerover',event=>{
    if(columnTooltip.contains(event.target)){clearTimeout(columnHelpTimer);return;}
    const anchor=event.target.closest('.column-help');
    if(anchor)showColumnHelp(anchor);
  });
  document.addEventListener('pointerout',event=>{
    if(!columnHelpContains(event.target)||columnHelpContains(event.relatedTarget)||columnHelpAnchor?.matches(':focus-visible'))return;
    columnHelpTimer=setTimeout(closeColumnHelp,160);
  });
  document.addEventListener('focusin',event=>{
    if(event.target.matches('.column-help'))showColumnHelp(event.target);
  });
  document.addEventListener('click',event=>{
    const anchor=event.target.closest('.column-help');
    if(anchor)showColumnHelp(anchor);
  });
  document.addEventListener('focusout',event=>{
    if(event.target===columnHelpAnchor)closeColumnHelp();
  });
  function repositionColumnHelp(){
    if(!columnHelpAnchor)return;
    const bounds=columnHelpAnchor.getBoundingClientRect();
    const x=bounds.left+bounds.width/2, y=bounds.top+bounds.height/2;
    const target=document.elementFromPoint(x,y);
    if(!columnHelpContains(target)){closeColumnHelp();return;}
    positionPopover(columnTooltip,columnHelpAnchor);
  }
  window.addEventListener('resize',repositionColumnHelp);
  document.addEventListener('scroll',repositionColumnHelp,true);
  const actionTrigger=menu=>menu.previousElementSibling;
  const actionItems=menu=>Array.from(menu.querySelectorAll('button:not(:disabled),a[href]'))
    .filter(item=>item.getAttribute('aria-disabled')!=='true');
  function positionPopover(popover,anchor){
    const trigger=anchor.getBoundingClientRect();
    const bounds=popover.getBoundingClientRect();
    const width=document.documentElement.clientWidth, height=document.documentElement.clientHeight;
    const edge=8, gap=4;
    const start=anchor.dataset.popoverAlign==='start'?trigger.left:trigger.right-bounds.width;
    const left=Math.max(edge,Math.min(start,width-bounds.width-edge));
    const below=trigger.bottom+gap;
    const above=trigger.top-bounds.height-gap;
    const top=below+bounds.height<=height-edge||above<edge
      ? Math.max(edge,Math.min(below,height-bounds.height-edge)) : above;
    // Viewport rectangles include CSS zoom, while the popover's inset uses its own layout units.
    const zoom=popover.currentCSSZoom||1;
    popover.style.left=left/zoom+'px';
    popover.style.top=top/zoom+'px';
  }
  function closeActionMenu(menu,restore=false){
    menu.hidePopover();
    const trigger=actionTrigger(menu);
    trigger.setAttribute('aria-expanded','false');
    if(restore)trigger.focus({preventScroll:true});
  }
  function openActionMenu(trigger,last=false){
    const menu=document.getElementById(trigger.getAttribute('aria-controls'));
    if(menu.matches(':popover-open')){closeActionMenu(menu,true);return;}
    menu.showPopover({source:trigger});
    positionPopover(menu,trigger);
    trigger.setAttribute('aria-expanded','true');
    const items=actionItems(menu);
    (items.at(last?-1:0)||menu).focus();
  }
  document.addEventListener('toggle',event=>{
    if(event.target.matches?.('.hub-actions-menu')){
      actionTrigger(event.target)?.setAttribute('aria-expanded',String(event.target.matches(':popover-open')));
    }
  },true);
  function repositionActionMenu(){
    const menu=document.querySelector('.hub-actions-menu:popover-open');
    if(menu)positionPopover(menu,actionTrigger(menu));
  }
  window.addEventListener('resize',repositionActionMenu);
  document.addEventListener('scroll',event=>{
    if(!event.target.closest?.('.hub-actions-menu'))repositionActionMenu();
  },true);
  document.addEventListener('focusin',event=>{
    const menu=document.querySelector('.hub-actions-menu:popover-open');
    if(menu&&!menu.contains(event.target)&&event.target!==actionTrigger(menu))closeActionMenu(menu);
  });
  const badgeStates={
    success:['active','already imported','already linked','approved','authorized','available','batches available','complete',
      'completed','configured','connected','core setup complete','delivered','design approved','fulfilled','import complete',
      'imported','launch complete','paid','paid in full','payment confirmed','published','ready','redeemed','registered',
      'saved','saved configuration','shown','sp api credentials saved','synced','visible'],
    info:['assigned','checking','checking authorization','design in progress','distributing','distribution planning','in progress','in review','in transit',
      'loading','pending','pending remove','pending sync','processing','production','quality check','queued','ready to import',
      'ready to ship','scheduled','shipped','submitted','syncing'],
    warning:['awaiting design approval','awaiting payment','blocked','changes pending publication','could not verify',
      'integration needs attention','needs attention','needs configuration','needs link','needs review','not configured','not ready',
      'not synced','on hold','out of stock','partially paid','reconnect to continue','shopify discount not linked','sp api authorization required',
      'token expired','token refresh required','unavailable','unsaved changes'],
    error:['denied','error','failed','invalid','payment failed','rejected','revoked'],
    neutral:['archived','browser draft','canceled','cancelled','disabled','disconnected','draft','expired','hidden','inactive',
      'link only','not applicable','not connected','not published','not started','paused','read only','unknown'],
  };
  const statusTones=new Map(Object.entries(badgeStates).flatMap(([tone,labels])=>labels.map(label=>[label,tone])));
  const legacyBadgeTones=new Map(Object.entries({green:'success',positive:'success',blue:'info',amber:'warning',gold:'warning',red:'error',danger:'error'}));
  const legacyBadgeColors={success:'green',info:'blue',warning:'amber',error:'red',neutral:''};
  function badge(label,tone='neutral'){
    const text=String(label??'').trim();
    if(!text||text==='—')return '—';
    const key=text.toLowerCase().replace(/[\s_-]+/g,' ').replace(/[.…]+$/,'');
    const fallback=legacyBadgeTones.get(tone)||tone;
    const semantic=statusTones.get(key)||(Object.hasOwn(badgeStates,fallback)?fallback:'neutral');
    const classes=['badge',semantic,legacyBadgeColors[semantic],tone==='setup-required'?'setup-required':''].filter(Boolean).join(' ');
    return '<span class="'+classes+'" data-status-tone="'+semantic+'"><i aria-hidden="true"></i><span class="badge-label">'+providerText(label)+'</span></span>';
  }
  function providerConnectedLink(name,path){
    return '<a class="provider-connection-status" href="'+h(href(path))+'" title="'+h('Manage '+name+' connection')+'">'+
      providerText(name)+' '+badge('Connected')+'</a>';
  }
  function mockTag(scope){
    if(!scope)return '';
    return '<span class="mock-tag" title="'+h(scope)+'" aria-label="'+h('mockdata. '+scope)+'">mockdata</span>';
  }
  const pageSearch=(label,action,{placeholder=label,value='',attrs:inputAttrs}={})=>
    '<label class="page-search">'+icon('search',16)+'<input type="search" aria-label="'+h(label)+
    '" placeholder="'+h(placeholder)+'" value="'+h(value)+'" data-input="'+h(action)+'" '+attrs(inputAttrs)+'></label>';
  const headingTitle=(title,back='')=>{
    const heading='<h1>'+providerText(title)+'</h1>';
    return back?'<div class="heading-title">'+back+heading+'</div>':heading;
  };
  const head=({title,desc,back='',actions='',search='',filters='',preview})=>{
    const query=filters?'<div class="heading-query">'+filters+search+'</div>':search;
    const previewControl=preview ? (preview.href ? link('Preview',preview.href,{variant:'secondary'}) :
      button('Preview',preview.action,{variant:'secondary',attrs:preview.attrs})) : '';
    return '<header class="page-head"><div class="heading-row">'+headingTitle(title,back)+
      ((query||previewControl||actions)?'<div class="heading-actions'+(previewControl?' heading-actions-with-preview':'')+'">'+
        query+previewControl+actions+'</div>':'')+'</div>'+(desc?'<p>'+providerText(desc)+'</p>':'')+'</header>';
  };
  const empty=(title,desc,action='')=>'<section class="empty panel">'+icon('search',24)+'<h2>'+providerText(title)+'</h2><p>'+providerText(desc)+'</p>'+action+'</section>';
  const overlay=document.getElementById('overlay');
  let returnFocus=null;
  function displayOverlay(type,title,body,footer=''){
    if(!overlay.open) returnFocus=document.activeElement;
    overlay.className='overlay '+type;
    overlay.innerHTML='<header class="overlay-head"><h2 id="overlay-title">'+providerText(title)+'</h2><button type="button" class="icon-btn" data-do="shell-close" aria-label="Close">'+icon('close')+'</button></header><div class="overlay-body">'+body+'</div>'+(footer?'<footer class="overlay-foot">'+footer+'</footer>':'');
    const bodyRegion=overlay.querySelector('.overlay-body');
    if(!overlay.open) overlay.showModal();
    else (overlay.querySelector('[autofocus]')||overlay.querySelector('.overlay-head button')).focus({preventScroll:true});
    bodyRegion.scrollTop=0;
  }
  function close(){if(overlay.open) overlay.close();}
  let toastTimer;
  function toast(message,detail){const el=document.getElementById('feedback');el.innerHTML=detail?'<strong>'+providerText(message)+'</strong><br>'+providerText(detail):providerText(message);el.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('visible'),4200);}
  overlay.addEventListener('close',()=>{
    if(overlay.open)return;
    const target=returnFocus?.isConnected?returnFocus:document.getElementById('content');
    if(document.activeElement===document.body||overlay.contains(document.activeElement))target.focus({preventScroll:true});
    returnFocus=null;
  });
  overlay.addEventListener('click',e=>{if(e.target===overlay){const r=overlay.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();}});
  const requiredMark='<span class="field-required-mark" aria-hidden="true"></span>';
  function scheduleAbbreviation(value,previous) {
    const time=window.WorkspaceTime;
    return time.displayAbbreviation(time.displayInstant(value,previous)||Date.now());
  }
  function scheduleField(name,control,{value='',previous=null,className='field',required=false,showAbbreviation=true}={}){
    const abbreviation=showAbbreviation?' (<span data-schedule-zone>'+h(scheduleAbbreviation(value,previous))+'</span>)':'';
    return '<div class="workspace-schedule-field"><label class="'+h(className)+'"><span>'+h(name)+abbreviation+
      (required?requiredMark:'')+'</span>'+control+'</label></div>';
  }
  document.addEventListener('input',event=>{
    const input=event.target;
    if(input.type!=='datetime-local')return;
    const abbreviation=input.closest('label')?.querySelector('[data-schedule-zone]');
    if(abbreviation)abbreviation.textContent=scheduleAbbreviation(input.value,input.dataset.savedInstant);
  });
  const emptySelectOption = () => '<option value="" disabled hidden selected>All</option>';
  const loadError=object=>'Couldn’t load '+object+'. Try again.';
  const H=window.Hub={ctx,h,get,set,emptySelectOption,saveBatchRecords,channel:()=>currentChannel,switchChannel,icon,button,link,backLink,goBack,providerText,providerConnectedLink,listFooter,filterList,columnHeader,columnHeaders,actionMenu,head,headingTitle,pageSearch,badge,mockTag,empty,render,go,href,allowed,toast,close,campaignsLabel,communityLabel,loadError,scheduleField,requiredMark,
    dialog:(...args)=>displayOverlay('modal',...args),drawer:(...args)=>displayOverlay('drawer',...args),
    beforeNavigate:fn=>{navigationGuards.add(fn);},
    choiceMenu:(subject,...commands)=>{
      const {label,buttonList,...buttonOptions}=typeof subject==='string'?{label:subject}:subject;
      return actionPopover(label,commands,{labeled:true,buttonOptions,buttonList});
    },
    action:(name,fn)=>actions.set(name,fn),page:(prefix,fn)=>routes.set(prefix,fn),afterRender:fn=>hooks.push(fn)};
  H.action('shell-close',close);
  H.action('shell-actions',trigger=>openActionMenu(trigger));
  H.action('shell-channel',el=>switchChannel(el.value));
  const mobileNav=matchMedia('(max-width: 760px)');
  function focusableNavigation(){
    return Array.from(document.querySelectorAll('#sidebar a[href],#sidebar button:not(:disabled)'))
      .filter(element=>element.getClientRects().length);
  }
  function setMobileNavigation(open,{restoreFocus=true}={}){
    const trigger=document.querySelector('.mobile-open');
    document.body.classList.toggle('nav-open',open);
    document.getElementById('sidebar').inert=mobileNav.matches&&!open;
    document.querySelector('.workspace-main').inert=open;
    document.querySelector('.skip').inert=open;
    trigger?.setAttribute('aria-expanded',String(open));
    if(open)document.querySelector('.mobile-close')?.focus();
    else if(restoreFocus&&mobileNav.matches)trigger?.focus();
  }
  mobileNav.addEventListener('change',event=>{
    if(!event.matches&&document.body.classList.contains('nav-open'))setMobileNavigation(false);
    else document.getElementById('sidebar').inert=event.matches;
  });
  H.action('shell-menu-open',()=>setMobileNavigation(true));
  H.action('shell-menu-close',()=>setMobileNavigation(false));
  H.action('shell-nav-group',el=>{
    const expanded=el.getAttribute('aria-expanded')==='true';
    el.setAttribute('aria-expanded',String(!expanded));
    document.getElementById(el.getAttribute('aria-controls')).hidden=expanded;
    groupOpen.set(el.dataset.group,!expanded);
  });
  const groupOpen=new Map();
  let tokiBound, tokiNavigationRead, tokiNavigationError=false;
  H.tokiBound=()=>tokiBound;
  function notice(message,action='',tone='info',title=''){
    if(!hostedWorkspace)return '';
    return '<div class="ui-notice hub-guidance '+tone+'" role="status">'+
      '<div>'+icon(tone==='success'?'check':'info',16)+'<span>'+
      (title?'<strong>'+h(title)+'</strong><br>':'')+h(message)+'</span></div>'+action+'</div>';
  }
  H.guide=(...args)=>currentChannel==='dtc'?notice(...args):'';
  H.tokiCouponHistory=(title,showLevels=false)=>H.guide(
    'Toki manages new rewards. New Shopify coupon claims are closed. Previously issued coupons keep their original terms.',
    '<span class="coupon-history-actions">'+link('View coupon history','/brand/resources/rewards')+
      (showLevels?link('View membership levels','/brand/resources/membership'):'')+'</span>',
    showLevels?'success':'info',title);
  H.syncGuide=(message,action)=>notice(message,action);
  const providerNames={shopify:'Shopify',amazon:'Amazon',klaviyo:'Klaviyo',toki:'Toki'};
  H.connectionGuide=(provider,purpose,{canWrite,reconnect=false,path,title}={})=>{
    const name=providerNames[provider];
    const account={shopify:'your Shopify store',amazon:'your Amazon seller account'}[provider]||name;
    const verb=reconnect?'Reconnect':'Connect';
    const message=canWrite?verb+' '+account+' to '+purpose+'.':
      'Ask your brand administrator to '+verb.toLowerCase()+' '+account+' so you can '+purpose+'.';
    const action=canWrite?link(verb+' '+name,path||'/brand/settings/integrations/'+provider,{variant:'primary',provider}):'';
    return notice(message,action,'info',title);
  };
  H.readWithRetry=async(url,initial)=>{
    for(let attempt=0;attempt<2;attempt++){
      try{
        const response=attempt===0&&initial?await initial:await fetch(url,{
          credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000),
        });
        if(response&&(attempt===1||![408,429,500,502,503,504].includes(response.status)))return response;
      }catch(error){
        if(attempt===1)throw error;
      }
    }
    throw Error('Could not complete the request.');
  };
  H.readProviderFacts=async(provider)=>{
    const channel=currentChannel;
    const url='/api/admin/integration-status?'+(provider?'provider='+provider+'&':'')+'channel='+channel;
    const early=window.takeInitialBrandRead?.(url);
    const response=(early&&await early)||await fetch(url,{credentials:'same-origin',cache:'no-store'});
    if(!response.ok)throw Error(loadError('account connections'));
    const result=await response.json();
    if(result.channel&&result.channel!==channel)throw Error(loadError('account connections'));
    return result.providers||{};
  };
  H.setTokiBinding=bound=>{
    if(typeof bound!=='boolean')return;
    tokiNavigationError=false;
    if(tokiBound===bound)return;
    tokiBound=bound;
    window.dispatchEvent(new Event('hub-rewards-navigation'));
    if(hostedWorkspace&&currentChannel==='dtc')renderSidebar();
  };
  let overviewRead;
  H.afterRender(({path})=>{
    const target=document.querySelector('[data-account-guidance]');
    if(!target)overviewRead=null;
    else {
      // Reuse the read across the page's loading and loaded renders, never across visits.
      if(overviewRead?.path!==path){
        overviewRead={path,pending:Promise.all([H.readProviderFacts(),H.readWorkspaceAccount()])};
      }
      overviewRead.pending.then(([facts,account])=>{
        if(!target.isConnected||!account)return;
        const dtc=currentChannel==='dtc';
        const required=dtc?['shopify','klaviyo','toki']:['amazon'];
        const status=facts.toki?.status;
        if(dtc&&['disconnected','connected','refresh_required'].includes(status))H.setTokiBinding(status!=='disconnected');
        if(!required.every(id=>facts[id]?.status==='disconnected'))return;
        const canWrite=account.access?.canWriteConfig===true;
        const message=!canWrite?'Ask your brand administrator to connect an account in Settings → Integrations.':
          dtc?'Connect Shopify in Settings → Integrations to sync products. Coupons are optional.':
            'Connect your Amazon seller account in Settings → Integrations to sync products.';
        target.innerHTML=notice(message,canWrite?link('Go to Integrations','/brand/settings/integrations',{variant:'primary'}):'','info','No accounts connected yet');
        target.hidden=false;
      }).catch(()=>{}).finally(()=>{
        // Keep the existing setup checklist when the connection check is inconclusive.
        if(!target.isConnected||!target.hidden)return;
        const suggestions=document.querySelector('[data-analytics-suggestions]');
        if(suggestions)suggestions.hidden=false;
        if(path==='/brand/analytics')H.setup?.paintDashboard();
      });
      return;
    }
    if(!hostedWorkspace||currentChannel!=='dtc'||tokiBound!==undefined||tokiNavigationRead||tokiNavigationError||
      path==='/brand/resources/points'||path==='/brand/resources/membership')return;
    tokiNavigationRead=fetch('/api/admin/integration-status?provider=toki&channel=dtc',{credentials:'same-origin',cache:'no-store'})
      .then(response=>response.ok?response.json():null)
      .then(result=>{
        if(tokiBound!==undefined)return;
        const status=result?.providers?.toki?.status;
        if(status==='connected'||status==='refresh_required'||status==='disconnected')H.setTokiBinding(status!=='disconnected');
        else {tokiNavigationError=true;renderSidebar();}
      }).catch(()=>{if(tokiBound===undefined){tokiNavigationError=true;renderSidebar();}}).finally(()=>{tokiNavigationRead=undefined;});
  });
  H.action('shell-retry-rewards',()=>{tokiNavigationError=false;H.render();});
  H.action('shell-reload-resource',()=>location.reload());
  let workspaceAccount = window.brandAccount;
  let accountRead = workspaceAccount ? Promise.resolve(workspaceAccount) : null;
  const personalTime=window.WorkspaceTime;
  let timezoneUser, timezonePreference='auto';
  const timezoneKey=()=>timezoneUser?'hommio.brand.display-timezone.'+timezoneUser:'';
  function loadTimePreference(account){
    const user=account?.authUser?.id;
    if(!personalTime||user===timezoneUser)return;
    timezoneUser=user;
    timezonePreference='auto';
    if(user){
      try{timezonePreference=personalTime.normalizeZone(localStorage.getItem(timezoneKey()))||'auto';}catch{}
    }
    personalTime.setDisplayZone(timezonePreference==='auto'?personalTime.deviceZone():timezonePreference);
  }
  loadTimePreference(workspaceAccount);
  H.timePreference=()=>timezonePreference;
  H.setTimePreference=value=>{
    const key=timezoneKey();
    const preference=value==='auto'?value:personalTime.normalizeZone(value);
    if(!key||!preference)throw Error('Choose a valid time zone for your account.');
    if(preference==='auto')localStorage.removeItem(key);
    else localStorage.setItem(key,preference);
    timezonePreference=preference;
    personalTime.setDisplayZone(preference==='auto'?personalTime.deviceZone():preference);
  };
  const workspaceAccountUrl='/api/auth/me?view=account';
  H.readWorkspaceAccount = () => accountRead ??= Promise.resolve(window.takeInitialBrandRead?.(workspaceAccountUrl))
    .then(initial=>initial||fetch(workspaceAccountUrl,{credentials:'same-origin',cache:'no-store'}))
    .then(async response=>{
      if(response.status===401)return null;
      if(!response.ok)throw Error(loadError('your workspace account'));
      workspaceAccount=await response.json();
      loadTimePreference(workspaceAccount);
      if(hostedWorkspace)updateMoreProductsTitle();
      return workspaceAccount;
    }).catch(error=>{accountRead=null;throw error;});
  let savedWorkspaceBrandName;
  H.savedBrandName=()=>savedWorkspaceBrandName || 'Brand';
  H.moreProductsTitle=()=>{
    const name=savedWorkspaceBrandName;
    return name ? 'More '+name : 'More';
  };
  function updateMoreProductsTitle(){
    const title=H.moreProductsTitle();
    const link=document.querySelector('[data-brand-order-link]');
    if(link){link.textContent=title;link.title=title;}
    if(ctx.path==='/brand/settings/for-you'){
      const heading=document.querySelector('#content > .page-head h1');
      if(heading){
        heading.textContent=title;
        document.title=title+' · Hommio Brand Hub';
      }
    }
  }
  const defaultSidebarLogo='./hommio.png';
  let sidebarLogo='', sidebarLogoAlt='Hommio Brand Hub', brandIdentityRead;
  let sidebarLogoUsesCors=false, sidebarLogoIsTransparent=true, sidebarLogoFit='';
  H.brandLogoSource=source=>typeof source==='string' &&
    /^(https:\/\/|data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$)/i.test(source)?source:'';
  function applySidebarLogoAppearance(image){
    image.parentElement.classList.toggle('wordmark-monochrome',sidebarLogoIsTransparent===true);
    image.parentElement.classList.toggle('wordmark-fitted',Boolean(sidebarLogoFit));
    if(sidebarLogoFit)image.setAttribute('style',sidebarLogoFit);
    else image.removeAttribute('style');
  }
  function setSidebarLogo(brand){
    const source=H.brandLogoSource(brand?.brandLogo);
    if(source!==sidebarLogo){
      sidebarLogo=source;
      sidebarLogoUsesCors=Boolean(source);
      sidebarLogoIsTransparent=source?null:true;
      sidebarLogoFit='';
    }
    sidebarLogoAlt=sidebarLogo?(brand.brandName||'Brand logo'):'Hommio Brand Hub';
    const image=document.querySelector('#sidebar .wordmark img');
    if(image){
      image.alt=sidebarLogoAlt;
      applySidebarLogoAppearance(image);
      const nextSource=sidebarLogo||defaultSidebarLogo;
      if(image.getAttribute('src')!==nextSource){
        if(sidebarLogoUsesCors)image.crossOrigin='anonymous';
        else image.removeAttribute('crossorigin');
        image.src=nextSource;
      }
    }
  }
  function sampleSidebarLogo(image){
    const sample=document.createElement('canvas');
    const size=192;
    sample.width=sample.height=size;
    const context=sample.getContext('2d');
    if(!context)return null;
    context.drawImage(image,0,0,size,size);
    const {data}=context.getImageData(0,0,size,size);
    const alpha=(x,y)=>data[(y*size+x)*4+3];
    const last=size-1;
    if([alpha(0,0),alpha(last,0),alpha(0,last),alpha(last,last)].some(value=>value>=16))return null;
    let left=size,right=-1,top=size,bottom=-1;
    for(let y=0;y<size;y++){
      for(let x=0;x<size;x++){
        if(alpha(x,y)<16)continue;
        left=Math.min(left,x);right=Math.max(right,x);
        top=Math.min(top,y);bottom=Math.max(bottom,y);
      }
    }
    if(right<left)return '';
    // Leave one sample pixel around the artwork to retain antialiased edges.
    const width=right-left+3,height=bottom-top+3;
    const ratio=image.naturalWidth*width/(image.naturalHeight*height);
    const scale=size/width;
    const x=(left+right+1)/2/size*100,y=(top+bottom+1)/2/size*100;
    return '--wordmark-ratio:'+ratio+';--wordmark-scale:'+scale+';--wordmark-x:-'+x+'%;--wordmark-y:-'+y+'%';
  }
  document.getElementById('sidebar').addEventListener('load',event=>{
    const image=event.target;
    if(sidebarLogoIsTransparent!==null||!sidebarLogoUsesCors||!image.matches('.wordmark img')||
      image.getAttribute('src')!==sidebarLogo)return;
    try {
      const fit=sampleSidebarLogo(image);
      sidebarLogoIsTransparent=fit!==null;
      sidebarLogoFit=fit||'';
    }
    catch {sidebarLogoIsTransparent=false;}
    applySidebarLogoAppearance(image);
  },true);
  document.getElementById('sidebar').addEventListener('error',event=>{
    const image=event.target;
    if(!sidebarLogo||!image.matches('.wordmark img')||image.getAttribute('src')!==sidebarLogo)return;
    if(sidebarLogoUsesCors){
      // Older logos can still render on a light tile even if they deny cross-origin pixel reads.
      sidebarLogoUsesCors=false;
      sidebarLogoIsTransparent=false;
      image.removeAttribute('crossorigin');
      image.src=sidebarLogo;
    }else setSidebarLogo(null);
  },true);
  const themeTokens=['primary','primary-hover','primary-active','cta','cta-hover','cta-active','on-cta',
    'surface-secondary','selected-background','interactive-active'];
  function rgb(hex){
    const value=typeof hex==='string'?hex.trim():'';
    if(!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value))return null;
    const digits=value.slice(1);
    const channels=digits.length===3?[...digits].map(digit=>digit.repeat(2)):digits.match(/../g);
    return channels.map(channel=>parseInt(channel,16));
  }
  const themeHex=channels=>'#'+channels.map(channel=>channel.toString(16).padStart(2,'0')).join('').toUpperCase();
  const blend=(color,to,weight)=>color.map((channel,index)=>Math.round(channel+(to[index]-channel)*weight));
  function luminance(color){
    const [r,g,b]=color.map(channel=>{
      const s=channel/255;
      return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;
    });
    return .2126*r+.7152*g+.0722*b;
  }
  function tone(color,towards,backgrounds,minimum){
    const values=backgrounds.map(luminance);
    for(let step=0;step<=20;step++){
      const candidate=blend(color,towards,step/20), light=luminance(candidate);
      if(values.every(bg=>(Math.max(bg,light)+.05)/(Math.min(bg,light)+.05)>=minimum))return candidate;
    }
    return towards;
  }
  function setBrandTheme(brand){
    const primary=rgb(brand?.primaryColor), secondary=rgb(brand?.secondaryColor);
    const root=document.documentElement;
    themeTokens.forEach(token=>root.style.removeProperty('--'+token));
    if(!primary&&!secondary)return;
    const defaults=getComputedStyle(root);
    const white=[255,255,255], black=[0,0,0];
    const secondarySurface=rgb(defaults.getPropertyValue('--surface-secondary'));
    const border=rgb(defaults.getPropertyValue('--border'));
    const muted=rgb(defaults.getPropertyValue('--text-tertiary'));
    const supportingSurface=color=>tone(tone(color,white,[border],3),white,[muted],4.5);
    const surface=secondary?supportingSurface(secondary):secondarySurface;
    const selectionAccent=primary?tone(primary,black,[white],3):muted;
    const selection=tone(blend(surface,selectionAccent,.08),white,[muted],4.5);
    const set=(token,channels)=>root.style.setProperty('--'+token,themeHex(channels));
    if(secondary){
      set('surface-secondary',surface);
      set('interactive-active',supportingSurface(blend(surface,black,.05)));
    }
    set('selected-background',selection);
    if(primary){
      const backgrounds=[white,surface,selection];
      const accent=tone(primary,black,backgrounds,4.5);
      const ink=luminance(primary)>.179?black:white;
      const awayFromInk=ink===black?white:black;
      set('primary',accent);
      set('primary-hover',blend(accent,black,.12));
      set('primary-active',blend(accent,black,.24));
      set('cta',primary);
      set('cta-hover',tone(blend(primary,black,.12),awayFromInk,[ink],4.5));
      set('cta-active',tone(blend(primary,black,.24),awayFromInk,[ink],4.5));
      set('on-cta',ink);
    }
  }
  H.readBrandIdentity=()=>{
    if(brandIdentityRead)return brandIdentityRead;
    const pending=fetch('/api/brand/identity',{credentials:'same-origin',cache:'no-store'}).then(async response=>{
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw Error(response.status===401?'Sign in to continue.':result.error||'Brand identity could not be loaded. Try again.');
      if(brandIdentityRead===pending){
        setSidebarLogo(result.brand);
        savedWorkspaceBrandName=result.brand?.brandName?.trim();
        updateMoreProductsTitle();
        setBrandTheme(result.brand);
      }
      return result;
    }).catch(error=>{
      if(brandIdentityRead===pending){
        brandIdentityRead=undefined;
        setSidebarLogo(null);
        setBrandTheme(null);
      }
      throw error;
    });
    brandIdentityRead=pending;
    return pending;
  };
  H.refreshBrandIdentity=()=>{
    brandIdentityRead=undefined;
    void H.readBrandIdentity().catch(()=>{});
  };
  window.addEventListener('brand-identity-change',H.refreshBrandIdentity);
  if(hostedWorkspace)void H.readBrandIdentity().catch(()=>{});
  function showResourceInNavigation(suffix){
    if(!hostedWorkspace||currentChannel!=='dtc')return true;
    if(suffix==='resources/membership')return tokiBound===true;
    if(suffix==='resources/rewards')return tokiBound!==true;
    return true;
  }
  H.canOpenMenu=suffix=>allowed('/brand/'+suffix)&&showResourceInNavigation(suffix)&&
    !(hostedWorkspace&&currentChannel==='dtc'&&suffix==='resources/rewards'&&tokiBound===undefined);
  function renderSidebar(){
    const sidebar=document.getElementById('sidebar'), oldScroll=sidebar.querySelector('nav')?.scrollTop||0;
    const menuOpen=document.body.classList.contains('nav-open');
    const focusedIndex=menuOpen?focusableNavigation().indexOf(document.activeElement):-1;
    const groupHTML=groups.map(([label,key,items])=>{
      if(!items){
        const path='/brand/'+key, active=ctx.path===path||ctx.path.startsWith(path+'/');
        return '<a href="'+h(href(path))+'" class="dashboard-link'+(active?' selected':'')+'" '+(active?'aria-current="page"':'')+'>'+icon(key,17)+h(label)+'</a>';
      }
      const isOpen=groupOpen.get(key)??true;
      const children=items.filter(([,suffix,channel])=>(!channel||channel===currentChannel)&&allowed('/brand/'+suffix)&&showResourceInNavigation(suffix)).map(([name,suffix])=>{const path='/brand/'+suffix, active=ctx.path===path||ctx.path.startsWith(path+'/');
        if(hostedWorkspace&&currentChannel==='dtc'&&suffix==='resources/rewards'&&tokiBound===undefined){
          return tokiNavigationError?'<button class="sub-link" data-do="shell-retry-rewards">Retry rewards</button>':'<span class="sub-link" role="status">Checking rewards…</span>';
        }
        const brandOrder=hostedWorkspace&&suffix==='settings/for-you';
        return '<a href="'+h(href(path))+'" class="sub-link'+(active?' selected':'')+'"'+(brandOrder?' data-brand-order-link title="'+h(H.moreProductsTitle())+'"':'')+
          (active?' aria-current="page"':'')+'>'+h(brandOrder?H.moreProductsTitle():name)+'</a>';
      }).join('');
      return '<div class="nav-group"><button class="nav-parent" data-do="shell-nav-group" data-group="'+key+'" aria-controls="nav-'+key+'" aria-expanded="'+isOpen+'">'+icon(key,17)+'<span>'+h(label)+'</span>'+icon('chevron-down',13)+'</button><div class="nav-children" id="nav-'+key+'" '+(isOpen?'':'hidden')+'>'+children+'</div></div>';
    }).join('');
    const logoClass=sidebarLogoIsTransparent?'wordmark-monochrome'+(sidebarLogoFit?' wordmark-fitted':''):'';
    const logo='<a aria-label="Hommio Brand Hub Analytics" href="'+href(baseRoute,true)+'" class="'+logoClass+'">'+
      '<img alt="'+h(sidebarLogoAlt)+'"'+(sidebarLogoUsesCors?' crossorigin="anonymous"':'')+
      (sidebarLogoFit?' style="'+h(sidebarLogoFit)+'"':'')+' src="'+h(sidebarLogo||defaultSidebarLogo)+'"></a>';
    const helpPath='/brand/help-center';
    const inHelp=ctx.path===helpPath||ctx.path.startsWith(helpPath+'/');
    const help=allowed(helpPath)?'<div class="sidebar-help"><a class="dashboard-link'+(inHelp?' selected':'')+'" href="'+href(helpPath)+'"'+
      (inHelp?' aria-current="page"':'')+'>'+icon('help',17)+'Help Center</a></div>':'';
    sidebar.innerHTML='<div class="wordmark">'+logo+'<button type="button" class="icon-btn mobile-close" aria-label="Close navigation" data-do="shell-menu-close">'+icon('close')+'</button></div><nav aria-label="Main navigation">'+groupHTML+'</nav>'+help+(hostedWorkspace?'':'<div class="sidebar-foot">Sample workspace '+mockTag('Sections with simulated data are labeled throughout the workspace.')+'</div>');
    sidebar.querySelector('nav').scrollTop=oldScroll;
    sidebar.inert=mobileNav.matches&&!menuOpen;
    if(focusedIndex>=0)(focusableNavigation()[focusedIndex]||sidebar.querySelector('.mobile-close'))?.focus({preventScroll:true});
  }
  function renderTop(){
    const channelLabels={dtc:'DTC',amazon:'Amazon'};
    const channelControl=channels.available.length===1
      ? '<div class="channel-select"><span>Channel</span><strong>'+channelLabels[currentChannel]+'</strong></div>'
      : '<label class="channel-select"><span>Channel</span><select aria-label="Sales channel" data-change="shell-channel">'+
        channels.available.map(channel=>'<option value="'+channel+'" '+(channel===currentChannel?'selected':'')+'>'+channelLabels[channel]+'</option>').join('')+'</select></label>';
    const setupPath='/brand/setup-status';
    const setup=hostedWorkspace&&allowed(setupPath)
      ? link('Setup',setupPath,{icon:'settings',attrs:{'aria-current':ctx.path===setupPath?'page':undefined}}):'';
    document.getElementById('topbar').innerHTML='<button class="icon-btn mobile-open" aria-label="Open navigation" aria-controls="sidebar" aria-expanded="'+document.body.classList.contains('nav-open')+'" data-do="shell-menu-open">'+icon('menu')+'</button>'+channelControl+setup;
  }
  function render(){
    closeColumnHelp();
    const active=document.activeElement;
    const menuFocus=active?.closest('.hub-actions')?.querySelector('[data-do="shell-actions"]');
    Object.assign(ctx,readLocation());
    if(ctx.path==='/brand/dashboard'||ctx.path==='/brand/settings/activity-tracking'){
      history.replaceState(history.state,'',href(baseRoute+'?'+ctx.query));
      Object.assign(ctx,readLocation());
    }
    if(ctx.path==='/brand/settings/tracking'){
      const provider=currentChannel==='amazon'?'amazon':'shopify';
      history.replaceState(history.state,'',href('/brand/settings/integrations/'+provider+'?'+ctx.query));
      Object.assign(ctx,readLocation());
    }
    if(!allowed(ctx.path) && window.brandAccount?.access?.role==='Member' && ctx.path.startsWith('/brand/settings/')){
      history.replaceState(history.state,'',href('/brand/settings/account'));
      Object.assign(ctx,readLocation());
      toast('Only an Admin can manage these settings.');
    }
    if(!allowed(ctx.path)){
      history.replaceState(history.state,'',href(baseRoute));
      Object.assign(ctx,readLocation());
    }
    const found=[...routes.keys()].filter(p=>ctx.path===p||ctx.path.startsWith(p+'/')).sort((a,b)=>b.length-a.length)[0];
    renderSidebar();renderTop();
    const content=document.getElementById('content');
    const recoverableResource=/^\/brand\/resources\/(points|recipes)(\/|$)/.test(ctx.path);
    content.innerHTML=found?routes.get(found)(ctx.path,ctx.query):recoverableResource
      ?empty('Couldn’t load this page','Try loading the page again.',button('Try again','shell-reload-resource'))
      :empty('Page unavailable','Return to Analytics to continue.',link('Analytics',baseRoute));
    content.querySelectorAll('[data-list-size]').forEach(footer=>showListPage(footer,0));
    document.title=(content.querySelector('h1')?.textContent||'Analytics')+' · Hommio Brand Hub';
    hooks.forEach(fn=>fn(ctx));
    if(menuFocus&&!menuFocus.isConnected&&!overlay.open){
      const label=menuFocus.getAttribute('aria-label');
      Array.from(content.querySelectorAll('[data-do="shell-actions"]'))
        .find(trigger=>trigger.getAttribute('aria-label')===label)?.focus({preventScroll:true});
    }
  }
  function go(path, allowedToLeave=false, pageState){
    if(typeof path!=='string'||!path.startsWith('/brand/'))return;
    if(!allowedToLeave&&navigationGuard?.(()=>go(path,true,pageState),path))return;
    if((bannerMock || bannerMockEntry) && bannerMock !== bannerRoute.test(path)){location.assign(href(path));return;}
    if(document.body.hasAttribute('data-preview-document')&&path.split('?')[0]!=='/brand/settings/preview'){location.assign(href(path));return;}
    const previous=ctx.path;
    const fromMobileMenu=document.body.classList.contains('nav-open');
    close();
    if(fromMobileMenu)setMobileNavigation(false,{restoreFocus:false});
    const target=href(path);
    const source=ctx.path+(ctx.query.size?'?'+ctx.query:'');
    if(target!==(fileMode?'#':'')+source)history.pushState({hubChannel:currentChannel,hubBack:source,pageState},'',target);
    else if(pageState||history.state?.pageState)history.replaceState({...history.state,pageState},'',target);
    render();
    if(ctx.path!==previous)window.scrollTo(0,0);
    if(ctx.path!==previous||fromMobileMenu)document.getElementById('content').focus({preventScroll:true});
  }
  window.addEventListener('popstate',()=>{const destination=readLocation();
    if(navigationGuard?.(()=>go(destination.path+'?'+destination.query,true),destination.path)){history.pushState({hubChannel:currentChannel},'',href(ctx.path+'?'+ctx.query));return;}
    if(syncChannel())return;
    normalizeHistory();
    close();
    if(document.body.classList.contains('nav-open'))setMobileNavigation(false,{restoreFocus:false});
    const pageChanged=ctx.path!==destination.path;
    render();
    if(pageChanged)document.getElementById('content').focus({preventScroll:true});
  });
  document.addEventListener('keydown',event=>{
    const menu=event.target.closest('.hub-actions-menu');
    const trigger=event.target.closest('[data-do="shell-actions"]');
    const key=event.key;
    if(key==='Escape'&&columnTooltip.matches(':popover-open')){
      event.preventDefault();
      closeColumnHelp();
      return;
    }
    if(trigger&&(key==='ArrowDown'||key==='ArrowUp')){
      event.preventDefault();
      openActionMenu(trigger,key==='ArrowUp');
      return;
    }
    if(menu&&menu.matches(':popover-open')){
      if(key==='Escape'){
        event.preventDefault();
        closeActionMenu(menu,true);
        return;
      }
      if(['ArrowDown','ArrowUp','Home','End'].includes(key)){
        event.preventDefault();
        const items=actionItems(menu), current=items.indexOf(document.activeElement);
        if(!items.length)return;
        const next=key==='Home'?0:key==='End'?items.length-1:
          (current+(key==='ArrowDown'?1:items.length-1))%items.length;
        items[next]?.focus();
        return;
      }
    }
    if(!document.body.classList.contains('nav-open')||overlay.open)return;
    if(event.key==='Escape'){
      event.preventDefault();
      setMobileNavigation(false);
    }
    if(event.key==='Tab'){
      const targets=focusableNavigation(), first=targets[0], last=targets.at(-1);
      if(event.shiftKey&&event.target===first){event.preventDefault();last?.focus();}
      if(!event.shiftKey&&event.target===last){event.preventDefault();first?.focus();}
    }
  });
  for(const [eventName,attr] of [['click','data-do'],['input','data-input'],['change','data-change']]){
    document.addEventListener(eventName,event=>{
      const menu=eventName==='click'&&event.target.closest('.hub-actions-menu');
      if(menu){
        const item=event.target.closest('button,a[href]');
        if(!item)return;
        if(item.disabled||item.getAttribute('aria-disabled')==='true'){
          event.preventDefault();
          return;
        }
        closeActionMenu(menu,true);
      }
      const el=event.target.closest('['+attr+']');
      if(el&&(el.getAttribute('aria-disabled')==='true'||el.getAttribute('aria-busy')==='true')){
        if(eventName==='click')event.preventDefault();
        return;
      }
      if(el&&!el.disabled&&actions.has(el.getAttribute(attr))){
        if(eventName==='click') event.preventDefault();
        actions.get(el.getAttribute(attr))(el,event);
        return;
      }
      if(eventName==='click'&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey){
        const a=event.target.closest('a[href]'), raw=a?.getAttribute('href')||'';
        if(a?.getAttribute('aria-disabled')==='true'){event.preventDefault();return;}
        if(a?.classList.contains('skip')){
          event.preventDefault();
          document.getElementById('content').focus();
          return;
        }
        if(a?.target && a.target.toLowerCase()!=='_self')return;
        if(a?.hasAttribute('data-hub-back')&&goBack()){event.preventDefault();return;}
        const path=raw.startsWith('#/brand/')?raw.slice(1):raw;
        if(path.split('?')[0]==='/brand/protein-bars')return;
        if(path.startsWith('/brand/')){event.preventDefault();go(path);}
      }
    });
  }
  if(!document.body.hasAttribute('data-preview-document'))document.addEventListener('DOMContentLoaded',render,{once:true});
})();
