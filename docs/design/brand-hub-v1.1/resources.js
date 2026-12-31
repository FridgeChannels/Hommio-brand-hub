(function resourceModule() {
  'use strict';
  const H = window.Hub;
  const {h, icon, badge} = H;
  const base = '/brand/resources/';
  const initialDate = '2026-12-01';
  const stamp = () => window.WorkspaceTime.displayDay(Date.now());
  const shop = 'https://fieldwork.example';
  const labels = {products:'Products', rewards:'Coupons', surveys:'Survey', community:'Community', points:'Points', quikr:'Quikr'};
  const product = (id, name, sku, price, tags, color) => ({id, name, sku, price, tags, color, url:shop+'/products/'+name.toLowerCase().replaceAll(' ','-'), utm:'magnet', updated:initialDate, sync:'Synced'});
  const reward = (id,name,code,inventory,condition) => ({id,name,code,inventory,condition,source:'Shopify',expires:'2027-03-31',url:shop+'/collections/coffee',updated:initialDate});
  const seeds = {
    products:[
      product('PRD-001','Daybreak blend','FW-DB-250',18,'Blend, Medium roast','olive'),
      product('PRD-002','La Mesa single origin','FW-LM-250',22,'Single origin, Light roast','clay'),
      product('PRD-003','Evening decaf','FW-ED-250',19,'Decaf, Medium roast','blue'),
      product('PRD-004','Orchard espresso','FW-OE-250',20,'Espresso, Dark roast','ochre')
    ],
    rewards:[reward('RWD-001','Morning ritual · 10% off','MORNING10',680,'100 points'),reward('RWD-002','Free standard shipping','SHIPFREE',250,'50 points')],
    surveys:[{id:'SUR-001',name:'Find your morning brew',status:'Active',dimensions:{ritual:'Morning brewer'},updated:initialDate,completion:'All questions answered',questions:[{prompt:'How do you usually brew coffee?',options:['Pour-over','Espresso','French press']},{prompt:'Which roast do you reach for?',options:['Light','Medium','Dark']}]},{id:'SUR-002',name:'Your first cup',status:'Draft',updated:initialDate,completion:'All questions answered',questions:[{prompt:'When do you drink your first cup?',options:['Morning','Afternoon']}]}],
    community:[{id:'POST-001',name:'First pour of the day',source:'Official Instagram',author:'@fieldwork.coffee',postedAt:'2026-12-01T09:30:00Z',url:'https://www.instagram.com/fieldwork.coffee/',content:'Our first pour of Daybreak. A little caramel sweetness and a quiet start to the day.',product:'PRD-001',status:'Visible',updated:initialDate},{id:'POST-002',name:'A new weekend ritual',source:'Approved customer content',author:'@dailybrewnotes',postedAt:'2026-11-28T08:10:00Z',url:'https://www.instagram.com/dailybrewnotes/',content:'A slow Sunday pour-over. Bright, clean, and a keeper for the next batch.',product:'',status:'In review',updated:'2026-11-28'}],
    points:[{id:'PTS-001',actionKey:'complete_survey',name:'Complete a survey',value:25,limit:50,enabled:true},{id:'PTS-002',actionKey:'open_card',name:'Tap a card',value:5,limit:10,enabled:true},{id:'PTS-003',actionKey:'click_recommended_product',name:'View a product',value:2,limit:10,enabled:false},{id:'PTS-004',actionKey:'add_shopping_item',name:'Add to shopping list',value:0,limit:10,enabled:false},{id:'PTS-005',actionKey:'claim_coupon',name:'Claim coupon',value:0,limit:10,enabled:false}],
    quikr:[{id:'QKR-001',name:'Find a coffee',terms:'morning blend, beans, house blend',product:'PRD-001',url:'',fallback:'Show the coffee collection'},{id:'QKR-002',name:'Find decaf',terms:'decaf, caffeine free',product:'PRD-003',url:'',fallback:'Ask for another search term'}]
  };
  const catalogFeed = {
    products:[product('PRD-005','Northbank filter','FW-NB-250',21,'Single origin, Filter','blue'),product('PRD-006','Sunday espresso','FW-SE-250',18,'Espresso, Blend','clay')],
    rewards:[reward('RWD-003','Coffee club welcome','WELCOME15',120,'First tap'),reward('RWD-004','Second bag reward','SECONDBAG',80,'150 points')]
  };
  const exampleCoupon={...reward('XLS-MUGCLUB','Mug club reward','MUGCLUB',100,'100 points'),source:'Excel'};
  const labelsByField={id:'ID',name:'name',sku:'SKU',price:'price',tags:'tags',url:'destination URL',utm:'UTM campaign',sync:'sync status',color:'illustration',updated:'updated date',code:'code',inventory:'inventory',condition:'unlock condition',expires:'validity',source:'source',status:'status',completion:'completion rule',questions:'questions and answers',author:'author',content:'post text',product:'product mapping',value:'points',limit:'daily limit',enabled:'enabled setting',terms:'matching terms',fallback:'fallback'};
  const same=(left,right)=>JSON.stringify(left)===JSON.stringify(right);
  function mockFields(type,row) {
    if(!row)return [];
    if(Array.isArray(row.mockFields))return row.mockFields;
    const fixture=seeds[type]?.find(item=>item.id===row.id) || catalogFeed[type]?.find(item=>item.id===row.id);
    if(fixture)return Object.keys(fixture).filter(key=>same(fixture[key],row[key]));
    // Older uploaded sheets and example rows share the XLS- prefix. Only their
    // hard-coded destination is independently identifiable as a sample value.
    if(type==='rewards' && row.source==='Excel' && row.url===shop+'/collections/coffee')return ['url'];
    return [];
  }
  H.resourceMockScope=(type,row,keys)=>{
    const selected=mockFields(type,row).filter(key=>!keys || keys.includes(key));
    return selected.length?'Example '+(labels[type]||'resource').toLowerCase()+' fields include '+selected.map(key=>labelsByField[key]||key).join(', ')+'.':'';
  };
  const tag=scope=>scope?(H.mockTag?.(scope)||''):'';
  const rowTag=(type,row,keys)=>tag(H.resourceMockScope(type,row,keys));
  function preserveOrigins(type,previous,next) {
    return {...next,mockFields:mockFields(type,previous).filter(key=>same(previous[key],next[key]))};
  }
  H.pointsActionWithOrigins=(previous,next)=>preserveOrigins('points',previous,next);
  const defaultTag=(key,scope)=>H.get(key,null)===null?tag(scope):'';
  const liveData=location.protocol!=='file:';
  const hostedBrandHub=typeof document!=='undefined'&&new URL(document.baseURI).pathname==='/brand-ui-assets/';
  const communityPath=base+'community';
  const communityRoute=path=>path===communityPath||path.startsWith(communityPath+'/');
  const communityDiscovery=path=>path===communityPath||path===communityPath+'/discovery';
  const surveyPath=base+'surveys';
  const surveyRoute=path=>path===surveyPath||path?.startsWith(surveyPath+'/');
  let storedProducts=null;
  let productSyncPending=false, productPoll;
  let firstProductSource, productImportComplete=false;
  let dailySyncNotice, productNoticeRead;
  let storedCommunity=null;
  let communityRead;
  let communityScope;
  let communityLibraryTimer;
  let communityLibraryAll;
  let communityLibraryQuery = '';
  let communityChannel;
  let communityWrite=false;
  let storefrontRead;
  let communityStorefronts;
  let storedSurveys=null;
  let surveyReadScope=null;
  let surveyReadPending=null;
  let surveyReadError='';
  let liveSurveyDraft;
  let liveSurveyCreation;
  let liveSurveySaving=false;
  let surveyDraftOwner;
  const surveyCopyKeys=new Map();
  let communityReadFailed='';
  let productReadFailed='';
  let catalogReview=null;
  H.resources = (type, {localSample = false} = {}) => {
    if(liveData && type==='products' && !localSample)return storedProducts||[];
    if(hostedBrandHub && type==='community')return storedCommunity?.posts||[];
    if(hostedBrandHub && type==='surveys' && surveyRoute(H.ctx.path))return storedSurveys||[];
    const isAmazon=H.channel?.()==='amazon';
    if(isAmazon && type==='products' && H.resourceOps)return H.resourceOps.productRows();
    const amazonSeeds={community:[{...seeds.community[0],id:'POST-AMZ-001',name:'Smooth morning brew',source:'Amazon review',author:'A verified buyer',url:'https://www.amazon.com/dp/B0DH4T156M',content:'A smooth cup every morning.',product:'AMZ-US-1',rating:5,mockFields:['name','source','author','url','content','product','status','postedAt','rating']}],
      quikr:seeds.quikr.map((r,i)=>({...r,product:i?'AMZ-US-2':'AMZ-US-1'})),points:[]};
    const saved=H.get('resource-'+type, (isAmazon?amazonSeeds[type]:undefined) ?? seeds[type] ?? []);
    if(type==='points' && !isAmazon) {
      const byId=new Map(seeds.points.map(row=>[row.id,row]));
      const existing=new Set(saved.map(row=>row.id));
      return [...saved.map(row=>({...byId.get(row.id),...row})),...seeds.points.filter(row=>!existing.has(row.id))];
    }
    return ['rewards','promotions'].includes(type) && H.couponRows ? H.couponRows(type,saved) : saved;
  };
  const rows = H.resources;
  const saveRows = (type, next) => H.set('resource-'+type,next);
  const find = (type,id) => rows(type).find(row=>row.id === id);
  const replace = (type,row) => saveRows(type, rows(type).map(item=>item.id===row.id ? preserveOrigins(type,item,row) : item));
  const conn = provider => H.connected ? H.connected(provider) : H.get('integration-'+provider,provider==='shopify' || provider==='instagram');
  const connectLink = (provider,label) => H.link(label,'/brand/settings/integrations?provider='+provider+'&return='+encodeURIComponent(H.ctx.path+(H.ctx.query.size?'?'+H.ctx.query:'')),{provider});
  const head = (title,desc,actions='',search='') => H.head({crumb:'Resources',title,desc,actions,search});
  const button = (label,action,options={})=> H.button(label,action,options);
  const field = (label,control,marker='',required=false) => `<label class="field res-field"><span>${H.providerText(label)}${required?H.requiredMark:''} ${marker?'<span data-res-origin>'+marker+'</span>':''}</span>${control.replace(/^<(input|select|textarea)\b/,tag=>tag+' aria-label="'+h(label)+'"')}</label>`;
  if(typeof document!=='undefined')document.addEventListener('input',event=>{
    const marker=event.target.closest?.('.res-field')?.querySelector('[data-res-origin]');
    if(marker)marker.hidden=true;
    const question=event.target.closest?.('.res-question')?.querySelector('[data-question-origin]');
    if(question)question.hidden=true;
    const cellMarker=event.target.closest?.('.res-earn td, [data-res-tier-cell]')?.querySelector('.mock-tag');
    if(cellMarker)cellMarker.hidden=true;
  });
  const selectedResource=(type,row,fallback)=>h(row?.name||fallback)+' '+rowTag(type,row,['name']);
  const input = (id,value,type='text',more='')=>`<input id="${id}" type="${type}" value="${h(value)}" ${more}>`;
  const opt = (value,selected,label=value)=>`<option value="${h(value)}" ${value===selected?'selected':''}>${h(label)}</option>`;
  const select = (id,values,selected,more='')=>`<select id="${id}" ${more}>${values.map(x=>opt(x,selected)).join('')}</select>`;
  const panel = (title,body,actions='',named=false)=>`<section class="panel"${named?` aria-label="${h(title)}"`: ''}><div class="panel-head"><h2>${H.providerText(title)}</h2>${actions}</div><div class="panel-body">${body}</div></section>`;
  const kv = (label,value,marker='',format=h)=>`<div class="res-kv"><span>${H.providerText(label)}</span><strong>${format(value)} ${marker}</strong></div>`;
  const val = id=>document.getElementById(id)?.value.trim() || '';
  const checked = id=>Boolean(document.getElementById(id)?.checked);
  const error = (id,msg)=>{ const box=document.getElementById(id); if(box){box.textContent=msg;box.hidden=false;box.focus();} };
  const errorBox = id=>`<p id="${id}" class="res-error" role="alert" tabindex="-1" hidden></p>`;
  const validUrl = value=>{try {return ['https:','http:'].includes(new URL(value).protocol);} catch {return false;}};
  const productPrice=row=>liveData
    ? h(row.price == null || row.price==='' ? '—' : (/^\d+(?:\.\d+)?$/.test(String(row.price)) && H.channel()==='dtc' ? '$'+Number(row.price).toFixed(2) : row.price))
    : '$'+Number(row.price).toFixed(2);
  const resourcePhoto = row=>liveData
    ? (row.imageUrl?'<img class="res-pack" loading="lazy" src="'+h(row.imageUrl)+'" alt="">':'')
    : `<span class="res-pack res-pack-${h(row.color||'olive')}" role="img" aria-label="${h(row.name)} coffee bag"><i></i></span>`;
  const productLabel = row=>`<span class="res-item">${resourcePhoto(row)}<strong>${h(row.name)}</strong></span>`;
  const pill = text=>`<span class="res-chip">${h(text)}</span>`;
  function catalogSetup(type){
    const complete=H.ctx.query.get('setup')==='1'&&H.get('setup-'+type,false);
    return {back:complete?H.backLink('Back to Analytics','/brand/analytics'):'',
      notice:complete?'<div class="res-return">'+badge('Import complete','green')+'</div>':''};
  }
  function openRef(ref) {return `<button type="button" aria-label="${h(ref.name)}" class="res-ref" data-do="resource-follow" data-path="${h(ref.path)}">${h(ref.name)} ${tag(ref.mockScope)} ${icon('arrow-right',14)}</button>`;}
  function refs(type,id) {
    const list = H.resourceReferences?.(type,id) || [];
    if(type==='products') {
      rows('quikr').filter(r=>r.product===id).forEach(r=>list.push({name:r.name+' · Quikr',path:base+'quikr?intent='+r.id,mockScope:H.resourceMockScope('quikr',r,['name'])}));
      rows('community').filter(r=>r.product===id).forEach(r=>list.push({name:r.name+' · Community',path:base+'community?detail='+r.id,mockScope:H.resourceMockScope('community',r,['name'])}));
    }
    if(type==='rewards' && H.pointsCouponRule?.(id)) list.push({name:'Coupon Unlock Rules',path:base+'points'});
    return `<div class="res-subsection"><h3>Used in references</h3>${list.length?list.map(openRef).join(''):'<p class="muted">No saved references.</p>'}</div>`;
  }
  H.action('resource-follow',el=>{H.close();H.go(el.dataset.path);});
  let picker;
  const pickerChoices = (rows,{type,selectedId,eligibleRows}) => rows.map(row=>`<button type="button" class="res-choice" data-do="res-choose" data-filter-value="${h([row.name,row.asin].filter(Boolean).join(' ').toLowerCase())}" data-id="${h(row.id)}"><span>${type==='products'?productLabel(row):`<strong>${h(row.name)}</strong>`} <span aria-hidden="true">${eligibleRows?'':rowTag(type,row,['id','name'])}</span></span><span class="muted">${row.id===selectedId?'Selected':h(eligibleRows ? row.asin : row.id)}</span></button>`).join('');
  function pickerSearchResults(query,initial=false) {
    const { candidates,search }=picker;
    const matches=search.rank(candidates,query);
    const browseCatalog=initial&&!matches.length&&candidates.length>0;
    const message=!candidates.length?'No products are available in this channel.':browseCatalog?
      'No products match this ingredient. Browse all products or search by name.':matches.length?'':'No matching products.';
    return { message, choices: pickerChoices(browseCatalog?candidates:matches,picker) };
  }
  H.pickResource = (type,callback,selectedId,onCancel,onDay,{rows:eligibleRows,search}={})=>{
    const candidates=eligibleRows ?? (H.campaignOffers && ['rewards','promotions'].includes(type) ? H.campaignOffers(type==='rewards'?'coupon':'store_promotion',onDay) : rows(type));
    picker={type,callback,onCancel,eligibleRows,selectedId,candidates,search};
    if(search){
      const {message,choices}=pickerSearchResults(search.query,true);
      H.dialog('Select from '+(labels[type]||type),`<div class="res-picker"><label class="res-search">${icon('search')}<input type="search" value="${h(search.query)}" placeholder="Search products" aria-label="Search products" aria-controls="res-picker-results" data-input="res-picker-search" autofocus></label><div id="res-picker-results"><p role="status" class="muted" data-picker-message ${message?'':'hidden'}>${h(message)}</p><div data-picker-choices>${choices}</div></div></div>`,button('Cancel','res-picker-cancel'));
      return;
    }
    const choices=pickerChoices(candidates,picker);
    H.dialog('Select from '+(labels[type]||type),`<div class="res-picker"><label class="res-search">${icon('search')}<input type="search" placeholder="Search resources" aria-label="Search resources" data-input="res-filter"></label><div>${choices}</div><p data-empty-filter class="muted" ${choices?'hidden':''}>No matching resources.</p></div>`,button('Cancel','res-picker-cancel'));
  };
  H.action('res-picker-search',el=>{
    const root=document.getElementById(el.getAttribute('aria-controls'));
    const {message,choices}=pickerSearchResults(el.value);
    const status=root.querySelector('[data-picker-message]');
    status.hidden=!message;
    status.textContent=message;
    root.querySelector('[data-picker-choices]').innerHTML=choices;
  });
  H.action('res-picker-cancel',()=>{const onCancel=picker?.onCancel;H.close();onCancel?.();});
  H.action('res-choose',el=>{const row=picker.eligibleRows ? picker.eligibleRows.find(item=>item.id===el.dataset.id) : find(picker.type,el.dataset.id);const cb=picker.callback;H.close();if(row) cb(row);});
  H.action('res-close',()=>H.close());
  H.action('res-filter',el=>{
    const target=el.getAttribute('aria-controls');
    const wrap=target?document.getElementById(target):el.closest('.res-filterable, .res-picker');
    if(!wrap||H.filterList(wrap,el.value)) return;
    const targets=[...wrap.querySelectorAll('[data-filter-value]')], term=el.value.trim().toLowerCase();
    for(const row of targets) row.hidden=!row.dataset.filterValue.includes(term);
    const empty=wrap.querySelector('[data-empty-filter]');if(empty) empty.hidden=targets.some(row=>!row.hidden);
  });
  const catalogSearch=(type,title)=>H.pageSearch('Search '+title,'res-filter',{
    placeholder:type==='products'?'Search Product':'Search '+title.toLowerCase(),attrs:{'aria-controls':'res-list-'+type}
  });
  function table(type,title,columns,items,renderRow,summary,toolbar='',{rowDetails=true,emptyMessage}={}) {
    const displayed={products:['id','name','sku','price','tags','sync','updated'],rewards:['name','code','source','inventory','expires','condition'],surveys:['name','questions','status','updated'],community:['name','source','product','status','updated']}[type];
    const countTag=items.some(row=>H.resourceMockScope(type,row,displayed))?tag('This total includes example records.'):'';
    const hasDetailEntry=rowDetails&&type!=='products';
    const action=type==='surveys'?'res-survey-open':'res-detail';
    const header=H.columnHeaders(columns)+(hasDetailEntry?H.columnHeader('Open','Opens the full record for this row.',{content:'<span class="res-sr">Open</span>'}):'');
    const body=items.map(row=>{
      const detailAttrs=hasDetailEntry?` data-do="${action}" data-type="${type}" data-id="${h(row.id)}"`:'';
      const detailCell=hasDetailEntry?`<td><button type="button" class="res-forward" aria-label="Open ${h(row.name)}"${detailAttrs}>${icon('chevron-right',16)}</button></td>`:'';
      const cells=renderRow(row).map((cell,index)=>`<td>${cell}${index===0?' '+rowTag(type,row,displayed):''}</td>`).join('');
      return `<tr class="res-row" data-list-item="${h(summary(row).toLowerCase())}"${detailAttrs}>${cells}${detailCell}</tr>`;
    }).join('');
    const empty=!items.length&&emptyMessage?emptyMessage:type==='community'&&hostedBrandHub&&!items.length?
      'No posts are currently visible for this channel.':`No matching ${title.toLowerCase()}. Try another search.`;
    return `<section id="res-list-${h(type)}" class="panel res-filterable">${toolbar}${countTag?'<div class="res-table-empty">'+countTag+'</div>':''}
      <div class="table-scroll" role="region" tabindex="0" aria-label="${h(title)}"><table class="data-table"><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></div><p class="res-table-empty muted" data-list-empty ${items.length?'hidden':''}>${h(empty)}</p>${H.listFooter(items.length,({products:'product',rewards:'coupon',surveys:'survey',community:'post'})[type])}</section>`;
  }
  function autoDetail(type,query) {
    const id=query.get('detail');
    if(!id) return;
    queueMicrotask(()=>{if(H.ctx.path===base+type && H.ctx.query.get('detail')===id) showDetail(type,id);});
  }
  function productSyncNotice(){
    if(!liveData||!dailySyncNotice)return '';
    const {finishedAt,added,updated,removed}=dailySyncNotice;
    if(dailySyncNotice.syncRecordFailed)return H.guide('Products imported. The last sync time could not be saved.','', 'warning');
    if(![added,updated,removed].every(count=>Number.isSafeInteger(count)&&count>=0))return '';
    const date=new Date(finishedAt);
    const time=Number.isFinite(date.getTime())
      ? '<time datetime="'+h(finishedAt)+'">'+h(window.WorkspaceTime.formatDisplay(date))+'</time>' : '';
    return '<div class="callout res-catalog-notice" role="status"><strong>'+H.providerText(added+updated+removed?'Shopify catalog updated':'Shopify catalog checked')+'</strong>'+
      '<span>'+added+' added · '+updated+' updated · '+removed+' removed</span>'+time+'</div>';
  }
  const importAction=type=>button(type==='products'?'Sync products':'Import coupons','res-import',
    {variant:'primary',icon:'upload',attrs:`data-type="${type}"`});
  function productConnectionGuide(source){
    if(!source)return '';
    if(source.status!=='connected')return H.connectionGuide('shopify','sync products',{
      canWrite:source.canWrite,reconnect:source.status==='refresh_required'});
    if(storedProducts.length)return '';
    return source.canWrite?
      H.guide('Choose the products customers can find on their cards and in Quikr.',importAction('products')):
      H.guide('Ask your brand administrator to sync products from Shopify.');
  }
  function catalog(type,query) {
    if(type==='rewards' && H.couponUI) return H.couponUI.page(query);
    const isProduct=type==='products';
    if(isProduct && H.channel?.()==='amazon')return H.resourceOps.amazonProducts(query);
    autoDetail(type,query);
    let actions=(hostedBrandHub||conn('shopify')?'':connectLink('shopify','Connect Shopify'))+importAction(type);
    let guide='';
    if(isProduct&&hostedBrandHub){
      guide=productConnectionGuide(firstProductSource);
      if(guide||window.brandAccount?.access?.canWriteConfig===false)actions='';
      if(productImportComplete&&storedProducts.length){
        guide=H.tokiBound()===false?
          H.guide('Products imported. Coupons are optional.',H.link('Open Coupons',base+'rewards'),'success'):
          H.guide('Products imported. Review how customers earn points.',H.link('Open Points',base+'points'),'success');
      }
      guide='<div data-product-guidance '+(guide?'':'hidden')+'>'+guide+'</div>';
    }
    const title = isProduct?'Product catalog':'Coupon inventory';
    const {back,notice}=catalogSetup(type);
    const desc=isProduct?'Manage the products available to card experiences and Quikr.':'Manage coupon inventory, unlock conditions and destinations.';
    const sync=isProduct&&liveData?productSyncNotice():'';
    const noticeSlot=isProduct&&liveData?'<div data-product-sync-notice '+(sync?'':'hidden')+'>'+sync+'</div>':'';
    const syncStatus=isProduct&&productSyncPending?'<p role="status">Syncing products from Shopify…</p>':
      isProduct&&productReadFailed?'<p role="alert">'+h(productReadFailed)+'</p>'+button('Try again','res-catalog-retry'):'';
    return H.head({title:labels[type],desc,back,actions,search:catalogSearch(type,title)})+notice+syncStatus+guide+noticeSlot+table(type,title,
      isProduct?[
        ['Product','The product name in the current catalog.'],
        ['SKU','The stock-keeping unit used by the connected store to identify the product.'],
        ['Price','The recorded catalog price in the store currency.'],
        ['Tags','The catalog tags assigned to this product.'],
        ['Sync status','The state of this product in the catalog sync.'],
        ['Last updated','The most recent recorded update date for this product.']
      ]:[
        ['Coupon','The name of the coupon in the inventory.'],
        ['Code','The code shoppers enter to redeem the offer.'],
        ['Source','The provider or import method that supplied the coupon.'],
        ['Inventory','The number of available redemptions recorded for the offer.'],
        ['Validity','The recorded expiration date for the coupon.'],
        ['Unlock conditions','The requirements a shopper must meet to unlock the coupon.'],
        ['Status','Whether the coupon is currently available to redeem.']
      ],
      rows(type), row=>isProduct?['<button type="button" class="res-product-detail" data-do="res-detail" data-type="products" data-id="'+h(row.id)+'">'+productLabel(row)+'</button>',h(row.sku),productPrice(row),row.tags.split(',').map(s=>pill(s.trim())).join(' '),badge(row.sync),h(row.updated)]:[
        `<strong>${h(row.name)}</strong>`, `<code>${h(row.code)}</code>`,H.providerText(row.source),String(Number(row.inventory).toLocaleString('en-US')),h(row.expires),h(row.condition),badge(row.inventory>0 && row.expires>=stamp()?'Available':'Unavailable',row.inventory>0 && row.expires>=stamp()?'green':'amber')
      ],row=>[row.name,row.sku||row.code,row.tags||row.source].join(' '),'',
      isProduct&&hostedBrandHub?{emptyMessage:'No products imported yet.'}:undefined);
  }
  function showDetail(type,id) {
    if(type==='rewards' && H.couponUI) return H.couponUI.detail(id);
    const row=find(type,id);
    if(!row) {H.dialog('Resource unavailable','<p>This item is no longer in the resource library. Return to the list to select another item.</p>',button('Back to list','res-clear-detail'));return;}
    if(type==='community') {postDrawer(row);return;}
    if(type==='products' && H.channel?.()==='amazon'){H.resourceOps.amazonProduct(id);return;}
    const isProduct=type==='products';
    const body=isProduct?`<div class="res-drawer-intro">${resourcePhoto(row)}<div><strong>${h(row.sku)}</strong><p>${h(row.sync)} from ${H.providerText('Shopify')} · ${h(row.updated)}</p></div></div>
      ${field('Product name',input('res-name',row.name),rowTag(type,row,['name']))}${field('Product tags',input('res-tags',row.tags),rowTag(type,row,['tags']))}${liveData?'':field('Purchase URL',input('res-url',row.url,'url'),rowTag(type,row,['url']))}${kv('Price',liveData?(row.price??'—'):'$'+Number(row.price).toFixed(2))}`:
      `<div class="res-ticket"><strong>${h(row.code)}</strong>${badge(row.source,'neutral')}</div>${kv('Inventory',row.inventory+' codes')}${kv('Valid through',row.expires)}${field('Unlock conditions',input('res-condition',row.condition),rowTag(type,row,['condition']))}${field('Redirect URL',input('res-url',row.url,'url'),rowTag(type,row,['url']))}`;
    H.drawer(row.name,`<div class="res-form">${rowTag(type,row,isProduct?['sku','price','sync','updated']:['name','code','inventory','expires','source'])}${body}${isProduct?(H.resourceOps?.dtcProduct(row)||''):''}${isProduct?'':refs(type,id)}${errorBox('res-drawer-error')}</div>`,button('Cancel','res-clear-detail')+button('Save changes','res-save-detail',{variant:'primary',attrs:`data-type="${type}" data-id="${h(id)}"${row.editRef?' data-edit-ref="'+h(JSON.stringify(row.editRef))+'"':''}`}));
  }
  H.action('res-detail',el=>showDetail(el.dataset.type,el.dataset.id));
  function closeDetail(){
    H.close();
    if(H.ctx.query.has('detail')) {
      const params=new URLSearchParams(H.ctx.query);
      params.delete('detail');
      H.go(H.ctx.path+(params.size?'?'+params:''));
    } else H.render();
  }
  H.action('res-clear-detail',closeDetail);
  H.action('res-save-detail',async el=>{
    const {type,id}=el.dataset, item=find(type,id);
    if(!item)return;
    if((!liveData||type!=='products')&&!validUrl(val('res-url'))) return error('res-drawer-error','Enter a valid http or https destination URL.');
    if(type==='products' && !val('res-name')) return error('res-drawer-error','Enter a product name.');
    if(type==='rewards' && !val('res-condition')) return error('res-drawer-error','Enter an unlock condition.');
    const changes=type==='products'?{name:val('res-name'),tags:val('res-tags')}:{condition:val('res-condition')};
    if(liveData && type==='products'){
      el.disabled=true;
      try {
        await catalogRequest({action:'edit',id,...(el.dataset.editRef&&{editRef:JSON.parse(el.dataset.editRef)}),title:changes.name,tags:changes.tags.split(',').map(v=>v.trim()).filter(Boolean)});
        resetProductCatalogRead();
      } catch(err) { return error('res-drawer-error',err.message); }
      finally { el.disabled=false; }
    } else replace(type,{...item,...changes,url:val('res-url'),updated:stamp()});
    closeDetail();H.toast('Changes saved');
  });
  async function catalogRequest(payload,view='catalog'){
    const url='/api/admin/products?view='+view+'&channel='+encodeURIComponent(H.channel());
    const early=payload?null:window.takeInitialBrandRead?.(url);
    const response=!payload&&view==='catalog'?await H.readWithRetry(url,early):(early&&await early)||await fetch(url,{credentials:'same-origin',cache:'no-store',...(payload?{
      method:'POST',headers:{'Content-Type':'application/json',...H.setup?.headers('products')},body:JSON.stringify(payload),
    }:{})});
    if(response.status===401)throw new Error('Sign in to view your product catalog.');
    if(response.status===409 && payload?.action==='edit')resetProductCatalogRead();
    const body=await response.json();
    if(!response.ok)throw new Error(payload?body.error||'Could not update products.':H.loadError('products'));
    return body;
  }
  H.readProductCatalog = () => catalogRequest();
  H.page(base+'products',(path,q)=>{
    if(H.amazonEnvironment?.active())return H.amazonEnvironment.products();
    if(!liveData||storedProducts)return catalog('products',q);
    const sellingAccounts=H.channel()==='amazon'?H.amazonResources:null;
    return head('Products','Manage the products available to card experiences and Quikr.',sellingAccounts?.catalogActions()||'')+
      '<div id="live-product-status" aria-live="polite">'+(productReadFailed
        ? '<p role="alert">'+h(productReadFailed)+'</p>'+H.link('Sign in','/login')+button('Try again','res-catalog-retry')
        : '<p>Loading products…</p>')+'</div>'+(sellingAccounts?.catalog()||'');
  });
  H.action('res-catalog-retry',()=>{H.refreshProductCatalog();});
  function resetProductCatalogRead(){
    storedProducts=null;
    dailySyncNotice=productNoticeRead=undefined;
    productReadFailed='';
    productRead=null;
    productSyncPending=false;
    clearTimeout(productPoll);
    productPoll=undefined;
  }
  H.refreshProductCatalog=()=>{
    resetProductCatalogRead();
    H.render();
  };
  let productRead;
  function loadProductNotice(){
    if(productNoticeRead||dailySyncNotice!==undefined||!document.querySelector('[data-product-sync-notice]'))return;
    const pending=productNoticeRead=catalogRequest(undefined,'daily-sync');
    pending.then(({dailySyncNotice:notice})=>{
      if(productNoticeRead!==pending)return;
      dailySyncNotice=notice||null;
      const target=document.querySelector('[data-product-sync-notice]');
      if(!target)return;
      const markup=productSyncNotice();
      target.innerHTML=markup;
      target.hidden=!markup;
    }).catch(()=>{
      if(productNoticeRead===pending)dailySyncNotice=null;
    }).finally(()=>{
      if(productNoticeRead===pending)productNoticeRead=undefined;
    });
  }
  function loadProductCatalog(){
    const request=productRead=catalogRequest();
    const canReadSource=hostedBrandHub&&H.channel()==='dtc'&&!productImportComplete;
    const readSource=()=>Promise.all([H.readWorkspaceAccount(),H.readProviderFacts('shopify')]).catch(()=>null);
    const sourceRead=canReadSource&&!productSyncPending?readSource():null;
    let repaint=true;
    request.then(({products,initialSyncPending})=>{
      if(productRead!==request)return;
      if(productSyncPending&&initialSyncPending&&storedProducts){
        repaint=false;
        return;
      }
      productSyncPending=initialSyncPending===true;
      firstProductSource=undefined;
      storedProducts=products.map(product=>({
        ...product,name:product.title,sku:product.sku||product.asin||'—',tags:product.tags.join(', '),
        sync:product.status||'Saved',updated:window.WorkspaceTime.displayDay(product.updated)||'—',mockFields:[],
      }));
      if(canReadSource&&!productSyncPending){
        const catalog=storedProducts;
        (sourceRead||readSource()).then(async result=>{
          if(!result||storedProducts!==catalog)return;
          const [account,facts]=result;
          if(!account)return;
          let status=facts.shopify?.status;
          if(!facts.shopify&&!catalog.length){
            const source=await catalogRequest({action:'source'});
            status=source.shop?'connected':source.shop===null?'disconnected':'unknown';
          }
          if(storedProducts!==catalog||H.channel()!=='dtc')return;
          if(!['connected','disconnected','refresh_required'].includes(status))return;
          if(catalog.length&&status==='connected')return;
          firstProductSource={canWrite:account.access?.canWriteConfig===true,status};
          // A slow connection check must not replace the search box or filtered rows.
          const slot=document.querySelector('[data-product-guidance]');
          if(!slot)return;
          slot.innerHTML=productConnectionGuide(firstProductSource);
          slot.hidden=false;
          document.querySelector('.page-head [data-do="res-import"]')?.remove();
        }).catch(()=>{}); // The normal Sync products dialog can retry the connection check.
      }
    }).catch(err=>{
      if(productRead!==request)return;
      productSyncPending=false;
      productReadFailed=err.message.startsWith('Sign in')?err.message:H.loadError('products');
    }).finally(()=>{
      if(productRead!==request)return;
      productRead=null;
      if(repaint)H.render();
      if(productSyncPending)productPoll=setTimeout(()=>{
        productPoll=undefined;
        if(H.ctx.path===base+'products'&&H.channel()==='dtc')loadProductCatalog();
      },300);
    });
  }
  H.afterRender(()=>{
    if(H.ctx.path!==base+'products'||H.amazonEnvironment?.active()){
      firstProductSource=undefined;
      productImportComplete=false;
      resetProductCatalogRead();
      return;
    }
    if(!liveData||productReadFailed||productRead)return;
    if(storedProducts){
      if(!productSyncPending)loadProductNotice();
      return;
    }
    loadProductCatalog();
  });
  H.page(base+'rewards',(path,q)=>catalog('rewards',q));


  function showProductSyncSource({shop,shopDomain,storefrontDomain,sample=false}) {
    const displayDomain=storefrontDomain||shopDomain;
    const domain=displayDomain&&displayDomain!==shop?'<span>'+h(displayDomain)+'</span>':'';
    const description=shop
      ? 'Review and select the products to import into your Brand Hub catalog.'
      : 'Connect your Shopify store to review and import its products.';
    const body='<div class="res-product-sync">'+
      '<div class="res-product-sync-source" role="group" aria-label="Shopify store">'+
      '<div class="res-product-sync-store"><span class="res-product-sync-logo">'+H.providerLogo('shopify',{card:true})+'</span>'+
      '<div class="res-product-sync-identity"><strong>'+h(shop||'Shopify store')+'</strong>'+
      (shop?'<small><span>Shopify</span>'+domain+'</small>':'')+'</div></div>'+
      badge(shop?'Connected':'Not connected')+'</div><p class="muted" role="status">'+h(description)+'</p>'+
      errorBox('res-preview-error')+
      (sample?tag('Example Shopify store and simulated catalog feed.'):'')+'</div>';
    const next=shop?button('Start sync','res-import-review',{variant:'primary'}):connectLink('shopify','Connect Shopify');
    H.dialog('Sync products',body,button('Cancel','res-close')+next);
  }

  async function startProductSync() {
    if(importingProducts)return H.toast('Importing products…');
    if(liveData){
      H.dialog('Sync products','<p role="status">'+H.providerText('Checking Shopify…')+'</p>',button('Cancel','res-close'));
      const bodyNode=document.querySelector('#overlay .overlay-body');
      try{
        const source=await catalogRequest({action:'source'});
        if(!bodyNode.isConnected||!document.getElementById('overlay').open)return;
        showProductSyncSource(source);
      }catch(err){if(bodyNode.isConnected)bodyNode.innerHTML='<p role="alert">'+h(err.message)+'</p>';}
      return;
    }

    showProductSyncSource({shop:conn('shopify')?'Fieldwork Coffee':null,sample:true});
  }
  H.action('res-import', el => {
    if (el.dataset.type==='rewards') H.go(base+'rewards/import/shopify');
    else startProductSync();
  });
  H.action('res-import-back',startProductSync);

  function showProductImportReview(products,{sample=false}={}) {
    const existing=new Set(rows('products').map(row=>sample?row.sku:row.id));
    const columns=[
      ['Product','The name of the product in the Shopify catalog.'],
      ['Import action','Whether importing will update an existing product or add it to the Brand Hub catalog. Draft products cannot be imported.',{class:'res-import-action'}],
    ];
    if(!sample)columns.unshift(['Select','Include this product when you confirm the import.',{class:'res-import-select'}]);
    const productRows=products.map((item,index)=>{
      const checkboxId='res-import-product-'+index;
      const draft=!sample&&item.status==='draft';
      const isUpdate=existing.has(sample?item.sku:item.id);
      const action=draft?badge('Draft'):isUpdate?badge('Update existing product details','info'):badge('Add to library','success');
      const checkboxState=draft?'disabled aria-label="'+h(item.title)+'"':'checked';
      const selection=sample?'':'<td class="res-import-select"><input id="'+checkboxId+'" type="checkbox" data-shopify-product value="'+h(item.id)+'" '+checkboxState+'></td>';
      const name=sample?h(item.name)+' '+rowTag('products',item,['name','sku','price']):
        draft?h(item.title):'<label for="'+checkboxId+'">'+h(item.title)+'</label>';
      return '<tr>'+selection+'<td class="res-import-product">'+name+'</td><td>'+action+'</td></tr>';
    }).join('');
    const review=products.length
      ? '<div class="res-import-table"><table class="data-table" aria-label="Products to import"><thead><tr>'+H.columnHeaders(columns)+'</tr></thead><tbody>'+productRows+'</tbody></table></div>'
      : '<p class="muted">No products available to import.</p>';
    const summary='<p class="res-import-summary">'+H.providerText('Shopify')+' · '+products.length+(products.length===1?' product':' products')+'</p>';
    const canImport=products.some(item=>sample||item.status!=='draft');
    H.dialog('Review import','<div class="res-form">'+summary+review+errorBox('res-import-error')+'</div>',
      button('Back','res-import-back')+button('Confirm import','res-import-commit',{variant:'primary',attrs:{disabled:!canImport}}));
  }

  H.action('res-import-review',async el=>{
    if(liveData){
      const dialog=el.closest('dialog');
      const status=dialog.querySelector('.res-product-sync [role="status"]');
      dialog.querySelector('#res-preview-error').hidden=true;
      status.className='ui-notice info';
      status.hidden=false;
      status.textContent='Loading products from Shopify…';
      el.disabled=true;
      el.setAttribute('aria-busy','true');
      try {
        const result=await catalogRequest({action:'preview'});
        if(!el.isConnected||!dialog.open)return;
        if(!Array.isArray(result?.products))throw new Error('The server returned an invalid response.');
        catalogReview=result;
        showProductImportReview(result.products);
      } catch(err) {
        if(!el.isConnected||!dialog.open)return;
        const reason=err instanceof TypeError?'Check your network connection and try again.':
          err instanceof SyntaxError?'The server returned an invalid response.':err.message;
        status.hidden=true;
        el.textContent='Try again';
        error('res-preview-error','Could not load products from Shopify. '+reason);
      } finally {
        el.removeAttribute('aria-busy');
        el.disabled=false;
      }
      return;
    }

    showProductImportReview(catalogFeed.products,{sample:true});
  });

  function productImportFeedback({count,added,updated}){
    const products=quantity=>quantity+(quantity===1?' product':' products');
    const parts=[];
    if(added>0)parts.push(products(added)+' added to library');
    if(updated>0)parts.push(products(updated)+' updated');
    return parts.join(' · ')||products(count)+' imported';
  }

  let importingProducts=false;
  H.action('res-import-commit',async el=>{
    if(liveData){
      if(!catalogReview||importingProducts)return;
      importingProducts=true;
      const dialog=el.closest('dialog');
      const locked=dialog.querySelectorAll('button:enabled, input:enabled');
      const label=el.textContent;
      el.textContent='Importing…';
      const blockCancel=event=>event.preventDefault();
      dialog.addEventListener('cancel',blockCancel);
      try{
        const productIds=Array.from(document.querySelectorAll('#overlay [data-shopify-product]:checked:not(:disabled)'),input=>input.value);
        if(!productIds.length)throw new Error('Select at least one product.');
        locked.forEach(control=>control.disabled=true);
        const warning=document.getElementById('res-import-error');
        warning.hidden=true;
        const setup=H.setup?.capture('products');
        const result=await catalogRequest({action:'import',revision:catalogReview.revision,productIds});
        catalogReview=null;
        resetProductCatalogRead();
        if(el.isConnected)H.close();
        if(H.ctx.path!==base+'products'||H.channel()!=='dtc')return;
        if(result.finishedAt||result.syncRecordFailed)dailySyncNotice={removed:0,...result};
        H.toast(productImportFeedback(result),result.syncRecordFailed?'The last sync time could not be saved.':'');
        const returned=result.count>0&&await H.setup?.complete('products',undefined,setup);
        if(!returned){
          productImportComplete=result.count>0&&H.ctx.path===base+'products'&&H.channel()==='dtc';
          H.render();
        }
      }catch(err){
        if(el.isConnected&&dialog.open)error('res-import-error',err.message);
        else H.toast('Could not confirm the import. Check your product catalog.');
      }finally{
        importingProducts=false;
        dialog.removeEventListener('cancel',blockCancel);
        locked.forEach(control=>control.disabled=false);
        el.textContent=label;
      }
      return;
    }

    const list=[...rows('products')], items=catalogFeed.products;
    let added=0;
    for (const row of items) {
      const pos=list.findIndex(item=>item.sku===row.sku);
      if(pos===-1) {
        added++;
        list.push({...row,updated:stamp(),mockFields:mockFields('products',row).filter(key=>key!=='updated')});
      }
      else {
        const previous=list[pos];
        const retained=mockFields('products',previous).filter(key=>key!=='price' && key!=='updated');
        if(mockFields('products',row).includes('price')) retained.push('price');
        list[pos]={...previous,price:row.price,updated:stamp(),mockFields:retained};
      }
    }
    saveRows('products',list);H.set('setup-products',true);H.close();H.render();
    H.toast(productImportFeedback({count:items.length,added,updated:items.length-added}));
  });

  function importCoupons(items,source) {
    const list = H.get('resource-rewards',seeds.rewards).slice();
    const positions = new Map(list.map((row,i)=>[row.code?.toUpperCase(),i]));
    const fields = source==='Excel' ? ['name','inventory','expires'] : ['name','expires'];
    for (const row of items) {
      const key = row.code.toUpperCase(), pos = positions.get(key);
      const incoming = mockFields('rewards',row);
      if (pos===undefined) {
        positions.set(key,list.length);
        list.push({...row,updated:stamp(),mockFields:incoming.filter(key=>key!=='updated')});
      } else {
        const previous=list[pos], updated=Object.fromEntries(fields.map(key=>[key,row[key]]));
        const retained=mockFields('rewards',previous).filter(key=>!fields.includes(key) && key!=='updated');
        list[pos]={...previous,...updated,updated:stamp(),mockFields:[...retained,...fields.filter(key=>incoming.includes(key))]};
      }
    }
    H.set('resource-rewards',list,{requirePersistence:true});
  }
  H.rewardTools={
    table, catalogSearch, refs, catalogSetup, closeDetail, readWorkbook, importCoupons,
    mockFields:row=>mockFields('rewards',row), seed:()=>seeds.rewards,
    shopifyCoupons:()=>[...seeds.rewards,...catalogFeed.rewards],
    exampleCoupon:()=>({...exampleCoupon,mockFields:Object.keys(exampleCoupon)})
  };
  // Read a local .xlsx ZIP directory and only decompress the shared strings and first worksheet.
  async function readWorkbook(file) {
    if(!file || !file.name.toLowerCase().endsWith('.xlsx') || file.size>4*1024*1024) throw Error('Choose an .xlsx file smaller than 4 MB.');
    const data=await file.arrayBuffer(), bytes=new Uint8Array(data), view=new DataView(data), decoder=new TextDecoder(), entries=new Map();
    let end=data.byteLength-22;
    while(end>=Math.max(0, data.byteLength-65557) && view.getUint32(end,true)!==0x06054b50) end--;
    if(end<Math.max(0,data.byteLength-65557)) throw Error('The workbook could not be read. Choose a valid .xlsx file.');
    let offset=view.getUint32(end+16,true);
    for(let i=0;i<view.getUint16(end+10,true);i++){
      if(view.getUint32(offset,true)!==0x02014b50) throw Error('Invalid workbook directory.');
      const len=view.getUint16(offset+28,true), name=decoder.decode(bytes.subarray(offset+46,offset+46+len));
      entries.set(name,{size:view.getUint32(offset+24,true),packed:view.getUint32(offset+20,true),method:view.getUint16(offset+10,true),at:view.getUint32(offset+42,true)});
      offset+=46+len+view.getUint16(offset+30,true)+view.getUint16(offset+32,true);
    }
    const read=async name=>{
      const ent=entries.get(name);if(!ent)return null;
      if(ent.size>8*1024*1024) throw Error('The first worksheet is too large for this prototype.');
      const start=ent.at+30+view.getUint16(ent.at+26,true)+view.getUint16(ent.at+28,true);
      const packed=bytes.subarray(start,start+ent.packed);
      const xml=ent.method===0?decoder.decode(packed):await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      return new DOMParser().parseFromString(xml,'application/xml');
    };
    const workbook=await read('xl/workbook.xml'), relations=await read('xl/_rels/workbook.xml.rels');
    const rel=workbook?.querySelector('sheet')?.getAttribute('r:id');
    const target=[...(relations?.querySelectorAll('Relationship') || [])].find(r=>r.getAttribute('Id')===rel)?.getAttribute('Target');
    const sheet=await read(target?(target.startsWith('/')?target.slice(1):'xl/'+target):'xl/worksheets/sheet1.xml');
    if(!sheet)throw Error('No readable worksheet found.');
    const strings=await read('xl/sharedStrings.xml'), shared=[...(strings?.querySelectorAll('si')||[])].map(n=>[...n.querySelectorAll('t')].map(i=>i.textContent).join(''));
    const grid=[...sheet.querySelectorAll('row')].map(row=>{
      const cells={};
      for(const c of row.querySelectorAll('c')){
        const key=(c.getAttribute('r')||'').replace(/\d/g,''), kind=c.getAttribute('t');
        const raw=c.querySelector('v')?.textContent||'';
        cells[key]=(kind==='s'?shared[Number(raw)]:kind==='inlineStr'?c.querySelector('is')?.textContent:raw)?.trim()||'';
      }
      return cells;
    });
    const header=Object.fromEntries(Object.entries(grid.shift()||{}).map(([col,label])=>[label.toLowerCase(),col]));
    for(const required of ['name','code','inventory','validity']) if(!header[required]) throw Error(`Missing column “${required}”. Check the first row and choose the file again.`);
    const result=grid.filter(row=>Object.values(row).some(Boolean)).map((row,i)=>{
      const get=k=>row[header[k]]||'';
      const code=get('code'), num=get('inventory');
      const raw=get('validity'), expiry=/^\d{1,5}$/.test(raw)?new Date(Date.UTC(1899,11,30)+Number(raw)*86400000).toISOString().slice(0,10):raw;
      if(!get('name')||!code||!/^\d+$/.test(num)||!/^\d{4}-\d{2}-\d{2}$/.test(expiry)||!Number.isFinite(Date.parse(expiry))||new Date(expiry).toISOString().slice(0,10)!==expiry)throw Error(`Check the name, code, inventory and validity on row ${i+2}.`);
      return {...reward('XLS-'+code,get('name'),code,Number(num),get('condition')||'Available to everyone'),source:'Excel',expires:expiry,mockFields:['url']};
    });
    if(!result.length)throw Error('Add at least one coupon row below the column names.');
    const codes = new Set();
    for (const row of result) {
      const code = row.code.toUpperCase();
      if (codes.has(code)) throw Error('Duplicate coupon code '+code+' in this worksheet. Keep one row per code and select the corrected file.');
      codes.add(code);
    }
    return result;
  }

  const newSurveyKey = 'survey-create-draft';
  const surveyPageSize = 8;
  let surveyEditorReturn = null;
  let editorBaseline = null;
  let scheduleTimer;
  const surveyPurposes = ['Preference', 'Reward preference', 'Product discovery', 'Feedback', 'Vote', 'Other'];
  const surveyQuestionTypes = {
    single_choice:'Single choice', multiple_choice:'Multiple choice', text_input:'Text input', rating:'Rating',
  };
  const ratingScales = [3,4,5,7,10];
  const questionType = q => Object.hasOwn(surveyQuestionTypes,q.questionType) ? q.questionType : 'single_choice';
  const hasQuestionOptions = type => type === 'single_choice' || type === 'multiple_choice';
  const questionOptions = q => hasQuestionOptions(questionType(q)) ? q.options : [];
  const ratingNumbers = scale => Array.from({length:scale || 5},(_,i)=>i+1);
  const ratingDescription = scale => 'Rating · 1–'+(scale||5);
  const answerDescription = q => questionType(q)==='rating' ? ratingDescription(q.ratingScale)
    : questionType(q)==='text_input' ? 'Short answer text' : q.options.join(' · ');
  const newQuestion = () => ({ id:crypto.randomUUID(), prompt:'', options:['',''], origin:{kind:'custom'} });
  const scopeSurveyKey = (key,id) => key+'-'+surveyDraftOwner+'-'+id;
  // Older drafts were saved in the browser while they awaited product context.
  const localSurveyDraft = row => {
    if(!hostedBrandHub || !surveyDraftOwner)return;
    const saved = H.get(scopeSurveyKey('question-library-draft',row.id),null);
    if(saved?.baselineRevision === row.revision)return saved?.data;
  };
  function savedQuestionOrigins(row) {
    if(!surveyDraftOwner)return row;
    const saved = H.get(scopeSurveyKey('question-library-origins',row.id),null);
    if(!saved || saved.revision !== row.revision)return row;
    return {...row, questions:row.questions.map((q,i) => {
      const original = saved.questions[i];
      return original?.prompt === q.prompt && same(original.options,q.options) && !q.audienceKey
        ? {...q,origin:original.origin} : q;
    })};
  }
  function retainQuestionOrigins(saved, data) {
    if(!surveyDraftOwner)return;
    H.set(scopeSurveyKey('question-library-origins',saved.id), data.questions.some(q => q.origin) ? {
      revision:saved.revision,
      questions:data.questions.map(q => ({prompt:q.prompt,options:questionOptions(q),origin:q.origin})),
    } : null);
  }
  const surveyListLink = () => H.backLink('Survey list', surveyPath);
  function surveyReadUrl(path=H.ctx.path){
    const id=path===surveyPath?'':decodeURIComponent(path.slice(surveyPath.length+1).split('/')[0]);
    return '/api/admin/surveys?view=live&channel='+encodeURIComponent(H.channel())+
      (id&&id!=='new'?'&id='+encodeURIComponent(id):'&scope=list');
  }
  const surveyPhase = row => row.status==='Unscheduled'?'Unscheduled':H.resourceOps?.phase(row) || row.status;
  const sampleAnswers = [
    { id:'sample-brew', prompt: 'How do you usually brew coffee?', options: [['Pour-over', 31], ['Espresso', 22], ['French press', 11]] },
    { id:'sample-roast', prompt: 'Which roast do you reach for?', options: [['Light', 18], ['Medium', 32], ['Dark', 14]] },
  ];
  const sampleHistory = {
    'SUR-001':{at:'2026-12-02T10:00',cards:64,questions:sampleAnswers}
  };
  const surveyHistory = id => H.get('survey-response-history-'+id,sampleHistory[id]);
  const canManageSurvey=()=>window.brandAccount?.access?.canWriteConfig!==false;
  const protectedSurvey=row=>hostedBrandHub&&row.hasHistory&&['Active','Paused'].includes(surveyPhase(row));
  function canEditSurvey(row) {
    if(hostedBrandHub&&!canManageSurvey())return false;
    const phase = surveyPhase(row);
    const hasHistory = row.liveSummary ? row.hasHistory : surveyHistory(row.id)?.cards;
    if(hostedBrandHub&&['Active','Paused'].includes(phase))return true;
    return !hasHistory && (['Draft','Paused','Upcoming'].includes(phase) || (row.liveSummary && phase==='Unscheduled'));
  }
  function surveyRecord({batchIds, dimensions, ...row}) {
    // Older surveys stored batch targeting both separately and as a dimension.
    const {batch, ...attributes} = dimensions || {};
    const sample = row.id === 'SUR-001' || row.id === 'SUR-002';
    return {
      startsAt: sample ? '2026-11-01T00:00' : '', endsAt: sample ? '2026-12-31T23:59' : '',
      dimensions: hostedBrandHub&&dimensions?dimensions:attributes, purpose: '', notes: '', ...row,
      // Former editors could return an answered survey to Draft.
      status:!row.liveSummary && row.status === 'Draft' && surveyHistory(row.id)?.cards ? 'Paused' : row.status,
      questions:row.questions.map((q,i) => {
        if(q.id) return q;
        // Give pre-existing questions a stable identity on their first save.
        const first = row.questions.findIndex(item => item.prompt === q.prompt) === i;
        const snapshot = row.id === 'SUR-001' && first && sampleAnswers.find(item => item.prompt === q.prompt);
        return {...q, id:snapshot?.id || row.id + '-q' + (i+1)};
      }),
    };
  }
  function newSurvey() {
    return surveyRecord({id:'new', status:'Draft', name:'', questions:[], completion:'All questions answered'});
  }
  const submittingMagnetLabel = 'Magnets with survey submissions';
  function filledCards(row) {
    if(row.liveSummary)return row.liveSummary.filled;
    const history=surveyHistory(row.id);
    return history && row.startsAt <= history.at && (!row.endsAt || row.endsAt > history.at) ? history.cards : 0;
  }
  H.surveyIsActive = row => surveyPhase(surveyRecord(row)) === 'Active';
  function audienceText(row) {
    const describe=value=>typeof value==='object'?value.operator.replaceAll('_',' ')+' '+value.values.join(', '):value;
    if(row.audienceGroups?.length)return row.audienceGroups.map(g=>g.name).join(', ');
    if(row.audience)return row.audience.map(rule=>rule.kind==='batch'?'Batch '+rule.boxId:
      rule.dimensionKey.replaceAll('_',' ')+' '+describe(rule.snFilter||rule.value)).join(' · ') || 'Audience not set';
    return Object.values(row.dimensions).filter(Boolean).map(describe).join(' · ') || 'Audience not set';
  }
  function surveySchedule({startsAt,endsAt}) {
    if(!startsAt&&!endsAt)return 'No schedule';
    const time=window.WorkspaceTime;
    const start=time.formatDisplay(startsAt)||'Not set',end=endsAt?time.formatDisplay(endsAt)||'Not set':'No end date';
    return '<span class="survey-schedule-range"><span>'+h(start)+'</span> <span>– '+h(end)+'</span></span>';
  }
  const openSurvey = id => surveyPath + '/' + encodeURIComponent(id);
  function surveyAction(label, action, id, iconName, disabled=false) {
    return '<button class="survey-row-action" type="button" data-do="' + action + '" data-id="' + h(id)
      + '" title="' + h(label) + '" aria-label="' + h(label) + '"'+(disabled?' disabled':'')+'>' + icon(iconName,16) + '</button>';
  }
  function surveyTransition(row, phase) {
    switch(phase) {
      case 'Draft': return {to:'Active', label:Date.parse(row.startsAt)>Date.now()?'Schedule survey':'Activate survey'};
      case 'Upcoming': return {to:'Draft', label:'Withdraw schedule'};
      case 'Active': return {to:'Paused', label:'Pause survey'};
      case 'Paused': return Date.parse(row.startsAt)<=Date.now() ? {to:'Active', label:'Resume survey'} : null;
      default: return null;
    }
  }
  function surveyStatusAction(row,phase) {
    const change=surveyTransition(row,phase);
    return change?button(change.label,'survey-transition',{variant:'primary',attrs:{'data-id':row.id,'data-phase':phase,'data-to':change.to}}):'';
  }
  // Editors in separate tabs share a channel's survey collection in local storage.
  function persistSurvey(row,add=false) {
    const all=rows('surveys');
    const next=add?[row,...all]:all.map(previous=>previous.id===row.id?preserveOrigins('surveys',previous,row):previous);
    H.set('resource-surveys',next,{requirePersistence:true});
  }
  async function mutateSurveys(control,action) {
    const channel=H.channel(), path=H.ctx.path;
    const run=()=>{
      if(channel===H.channel() && path===H.ctx.path)action();
    };
    control.disabled=true;
    try{
      if(navigator.locks)await navigator.locks.request('hommio-surveys-'+channel,run);
      else run();
    }catch(error){
      if(error.name!=='QuotaExceededError' && error.name!=='SecurityError')throw error;
      H.toast('Could not save to browser storage. Try again.');
    }finally{control.disabled=false;}
  }
  async function transitionLiveSurvey(el,id,expected,to){
    const row=find('surveys',id);
    const action={Draft:'publish',Upcoming:'withdraw',Active:'pause',Paused:'resume'}[expected];
    if(!row||!action||surveyPhase(row)!==expected||surveyTransition(row,expected)?.to!==to)return;
    if(to==='Active'&&H.campaignGate&&!await H.campaignGate.before({id,name:row.name,revision:row.revision,action}))return;
    if(!el.isConnected||H.ctx.path!==surveyPath)return;
    const immediate=action==='publish'&&!row.startsAt;
    return saveLiveSurvey(el,{id,revision:row.revision,action,...(immediate&&{data:{startImmediately:true}})},surveyPath,'Survey status saved.','survey-list-error',
      saved=>retainQuestionOrigins(saved,row));
  }
  H.action('survey-transition',el=>{
    const {to,phase:expected,id}=el.dataset;
    if(hostedBrandHub)return transitionLiveSurvey(el,id,expected,to);
    mutateSurveys(el,()=>{
      const stored=find('surveys',id);
      if(!stored)return H.render();
      const row=surveyRecord(stored), phase=surveyPhase(row);
      if(phase!==expected || surveyTransition(row,phase)?.to!==to)return H.render();
      const next={...row,status:to,updated:stamp()};
      const reason=to==='Active' && (questionProblem(next) || configProblem(next));
      if(reason)return error('survey-list-error',reason+' Open this survey to review its settings.');
      persistSurvey(next);
      H.render();
      H.toast(row.name+' · '+surveyPhase(next));
    });
  });
  function exportSurveyButton(row){
    if(!hostedBrandHub)return '';
    const empty=!row.hasHistory&&!filledCards(row);
    return button('Export results','survey-export',{attrs:{'data-id':row.id,disabled:empty,
      title:empty?'No responses to export.':'Download all submissions as Excel'}});
  }
  function surveyMenu(row,phase){
    const attrs={'data-id':row.id};
    const write=!hostedBrandHub||canManageSurvey();
    const results=!hostedBrandHub||!['Upcoming','Draft'].includes(phase)||row.hasHistory;
    const canEnd=hostedBrandHub&&write&&['Active','Paused'].includes(phase);
    const canDelete=hostedBrandHub&&write&&!row.hasHistory&&!filledCards(row)&&['Draft','Upcoming','Paused','Ended'].includes(phase);
    return H.actionMenu({name:row.name,buttonList:true},
      (hostedBrandHub||phase==='Upcoming')&&canEditSurvey(row)?button('Edit survey','res-survey-open',{attrs}):'',
      results?button('View results','survey-results',{attrs}):'',
      results?exportSurveyButton(row):'',
      write?button('Duplicate survey','survey-copy',{attrs}):'',
      write?surveyStatusAction(row,phase):'',
      canEnd?button('End survey','survey-confirm-operation',{variant:'danger',attrs:{...attrs,'data-action':'end'}}):'',
      canDelete?button('Delete survey','survey-confirm-operation',{variant:'danger',attrs:{...attrs,'data-action':'delete'}}):'');
  }
  H.action('survey-confirm-operation',el=>{
    const {id,action}=el.dataset,row=find('surveys',id);
    if(!row||!canManageSurvey())return;
    const end=action==='end',label=end?'End survey':'Delete survey';
    const message=end?'Responses will close immediately. All previous responses and rewards will be kept. You cannot resume this survey.':
      'This will permanently delete the survey and its questions. This action cannot be undone.';
    H.dialog(label+'?','<p><strong>'+h(row.name)+'</strong></p><p>'+message+'</p>',
      button('Cancel','res-close')+button(label,'survey-apply-operation',{variant:'danger',
        attrs:{'data-action':action,'data-id':id,'data-revision':row.revision,'data-channel':H.channel()}}));
  });
  H.action('survey-apply-operation',el=>{
    const {id,action,channel,revision}=el.dataset;
    H.close();
    if(H.ctx.path!==surveyPath||channel!==H.channel()||!canManageSurvey())return;
    return saveLiveSurvey(el,{id,action,revision:Number(revision)},surveyPath,
      action==='end'?'Survey ended.':'Survey deleted.','survey-list-error');
  });
  H.action('survey-export',async el=>{
    const id=el.dataset.id,channel=H.channel();
    const params=new URLSearchParams({view:'export',channel,id,timeZone:window.WorkspaceTime.displayZone()});
    el.disabled=true;
    try{
      const response=await fetch('/api/admin/surveys?'+params,{credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw Error((await response.json()).error||'Could not export results.');
      const blob=await response.blob();
      if(H.channel()!==channel)return;
      const link=document.createElement('a');
      link.href=URL.createObjectURL(blob);
      link.download='survey-'+id+'.xlsx';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    }catch(err){H.toast(err.message||'Could not export results.');}
    finally{el.disabled=false;}
  });
  function surveyList(query) {
    const chosen = query?.get('status') || '';
    const items = rows('surveys').map(surveyRecord).filter(row => !chosen || surveyPhase(row) === chosen);
    const filters = '<select aria-label="Survey status" aria-controls="survey-list" data-change="op-survey-filter">'
      + ['', 'Draft', 'Upcoming', 'Active', 'Paused', 'Ended', ...(hostedBrandHub?['Unscheduled']:[])]
        .map(status => opt(status, chosen, status || 'All')).join('') + '</select>';
    const body = items.map(row => {
      const count = filledCards(row), phase = surveyPhase(row), audience = audienceText(row);
      const term = [row.name, row.purpose, audience, phase].join(' ').toLowerCase();
      return '<tr class="res-row" data-list-item="' + h(term) + '" data-do="res-survey-open" data-id="' + h(row.id) + '">'
        + '<td><button class="survey-title-link" data-do="res-survey-open" data-id="' + h(row.id) + '"><strong>' + h(row.name) + '</strong></button> '
        + rowTag('surveys',row,['name','questions','status','updated']) + '</td><td>' + (row.questionCount??row.questions.length) + '</td>'
        + '<td>' + h(audience) + '</td><td class="survey-status">' + badge(phase) + '</td>'
        + '<td class="survey-schedule">' + surveySchedule(row) + '</td><td>' + count + '</td><td>' + h(row.updated) + '</td>'
        + '<td>' + surveyMenu(row,phase) + '</td></tr>';
    }).join('');
    const headers = H.columnHeaders([
      ['Survey name','The name assigned to the survey. Select it to view the survey.'],
      ['Question count','The total number of questions in the survey.'],
      ['Audience','The saved audience or targeting criteria used to decide who can see the survey.'],
      ['Status','The survey lifecycle state, such as Draft, Upcoming, Active, Paused, or Ended.'],
      ['Schedule','The planned start and end in your time zone.'],
      [submittingMagnetLabel,'The number of distinct magnets that submitted during the scheduled period. Each magnet is counted once.'],
      ['Last updated','The most recent recorded update date for this survey.'],
      ['Actions','The available actions for this survey, such as viewing results or duplicating it.']
    ]);
    return H.head({title:'Survey',desc:'Manage the questions and audiences for this channel.',
      actions:button('New survey','res-survey-new',{variant:'primary',icon:'plus'}),filters,
      search:H.pageSearch('Search Surveys','survey-search',{placeholder:'Search surveys',attrs:{'aria-controls':'survey-list'}})})
      + (H.campaignGate?.slot('survey','list',items.map(surveyPhase))||'')
      + '<section id="survey-list" class="panel survey-list"><div class="table-scroll" role="region" tabindex="0" aria-label="Surveys"><table class="data-table"><thead><tr>'
      + headers + '</tr></thead><tbody>' + body + '</tbody></table></div>'
      + errorBox('survey-list-error') + '<p class="res-table-empty muted" data-list-empty' + (items.length ? ' hidden' : '') + '>No surveys match this view.</p>'
      + H.listFooter(items.length,'survey',{size:surveyPageSize})+'</section>';
  }
  H.action('survey-search', el=>H.filterList(document.getElementById('survey-list'),el.value));

  function resultPage(row) {
    const filled = filledCards(row);
    const historical = row.liveSummary?row.liveSummary.questions.map(question=>({...question,options:question.options.map(option=>[option.answer,option.count])})):
      filled ? surveyHistory(row.id).questions || [] : [];
    const blocks = row.questions.map(q => {
      const snapshot = historical.find(item => item.id === q.id && item.prompt === q.prompt);
      const counts = new Map(snapshot?.options || []);
      const type = questionType(q);
      const labels = type==='rating' ? ratingNumbers(q.ratingScale).map(String) : questionOptions(q);
      for (const option of labels) if (!counts.has(option)) counts.set(option,0);
      return {id:q.id,prompt:q.prompt,type,ratingScale:q.ratingScale,answered:snapshot?.answered,
        average:snapshot?.average,options:[...counts]};
    });
    for (const snapshot of historical) {
      if (!blocks.some(q => q.id === snapshot.id && q.prompt === snapshot.prompt)) blocks.push(snapshot);
    }
    const distribution = blocks.map((q,i) => {
      const heading = '<h3>' + (i+1) + '. ' + h(q.prompt) + '</h3>';
      const answered = q.answered ?? q.options.reduce((sum,[,count])=>sum+count,0);
      const average = q.type==='rating' && q.average!=null ? 'Average '+q.average.toFixed(1)+' / '+q.ratingScale+' · ' : '';
      const details = answered ? '<p class="muted survey-answer-meta">'+average+answered+(answered===1?' card answered':' cards answered')+'</p>' : '';
      let content;
      if(q.type==='text_input') {
        const responses = q.options.map(([label,count])=>'<li><span>'+h(label)+'</span><span>'+count+'</span></li>').join('');
        content = responses ? '<ul class="survey-text-results" role="list">'+responses+'</ul>' : '<p class="muted">No text responses.</p>';
      } else if (!filled && !answered) {
        content = q.type==='rating' ? '<p class="muted">'+h(ratingDescription(q.ratingScale))+'</p>' :
          '<ul class="survey-answer-choices">'+q.options.map(([label])=>'<li>'+h(label)+'</li>').join('')+'</ul>';
      } else {
        const bars = q.options.map(([label,count]) => {
          const pct = answered ? Math.round(count / answered * 100) : 0;
          const track = answered ? '<div class="survey-option-bar-track" aria-hidden="true"><span style="width:'+pct+'%"></span></div>' : '';
          return '<li><div class="survey-option-bar-head"><span>'+h(label)+'</span><span class="survey-option-value">'+count+' · '+pct+
            '%</span></div>'+track+'</li>';
        }).join('');
        content = '<ul class="survey-option-bars" role="list">'+bars+'</ul>';
      }
      return '<article class="survey-answer-block">'+heading+details+content+'</article>';
    }).join('');
    const actions=exportSurveyButton(row)+H.link(canEditSurvey(row)?'Edit survey':'View survey',openSurvey(row.id));
    const overviewNote=row.liveSummary?'':tag('Sample aggregate for the saved survey period. Preview answers are excluded.');
    const insightsNote=filled&&!row.liveSummary?tag('Sample results preserve the questions and options as answered.'):'';
    return H.head({title:'Survey results',desc:row.name,back:surveyListLink(),actions}) + `
      <div class="survey-results">
        <section aria-labelledby="survey-results-overview">
          <header class="survey-section-heading"><h2 id="survey-results-overview">Current period results</h2>${overviewNote}</header>
          <dl class="survey-overview">
            <div><dt>${submittingMagnetLabel}</dt><dd data-filled>${filled}</dd></div>
            <div><dt>Status</dt><dd>${badge(surveyPhase(row))}</dd></div>
            <div class="survey-overview-schedule"><dt>Schedule</dt><dd>${surveySchedule(row)}</dd></div>
          </dl>
        </section>
        <section aria-labelledby="survey-results-insights">
          <header class="survey-section-heading"><h2 id="survey-results-insights">Answer insights</h2>${insightsNote}</header>
          ${filled?'':'<p class="survey-results-empty">'+icon('info',16)+'<span>No recorded completions in this period.</span></p>'}
          <div>${distribution}</div>
        </section>
      </div>`;
  }

  const surveyQuestionTag = (id,q) => seeds.surveys.some(s => s.id === id && s.questions.some(seed => seed.prompt === q.prompt && same(seed.options,q.options)))
    ? tag('Example question and answer options.') : '';
  function optionRow(value,i,locked=false) {
    const label = i === 0 ? 'Answer options' : 'Option ' + (i + 1);
    return '<div class="survey-option-editor"><i aria-hidden="true"></i><textarea rows="1" data-option aria-label="' + label
      + '" placeholder="Option ' + (i + 1) + '"' + (locked?' readonly':'') + '>' + h(value) + '</textarea>'
      + surveyAction('Remove option','survey-remove-option','','close') + '</div>';
  }
  function questionHtml(q,i,origin='',protectedCopy=false) {
    const locked = !protectedCopy&&q.origin?.kind === 'preset';
    const type = questionType(q);
    const typeControl = protectedCopy || locked || q.audienceKey ? '<span class="res-chip">'+surveyQuestionTypes[type]+'</span>' :
      '<div class="survey-question-type">'+field('Question type','<select data-question-type-control data-change="survey-question-type">'+
        Object.entries(surveyQuestionTypes).map(([value,label])=>opt(value,type,label)).join('')+'</select>')+'</div>';
    const prompt = locked ? '<textarea class="survey-question-text" rows="2" data-prompt readonly>'+h(q.prompt)+'</textarea>'
      : '<input data-prompt placeholder="Question title" value="'+h(q.prompt)+'">';
    return '<fieldset class="res-question survey-question-card" data-question-id="' + h(q.id || crypto.randomUUID()) +
      '" data-question-type="'+type+'" data-origin="'+h(JSON.stringify(q.origin || null))+'" data-required="' + (q.required !== false) + '"><legend>Question ' + (i+1) + ' <span data-question-origin>' + origin + '</span></legend>'
      + '<button type="button" class="survey-question-summary" data-do="survey-edit-question" aria-label="'+(locked?'View question':'Edit question')+'"' + (i === 0 ? ' hidden' : '') + '>'
      + '<span class="res-chip" data-summary-type>'+surveyQuestionTypes[type]+'</span><strong>' + h(q.prompt || 'Question title') + '</strong><span data-summary-options>' + h(answerDescription(q)) + '</span></button>'
      + '<div data-question-fields' + (i === 0 ? '' : ' hidden') + '><div class="survey-question-top">' + field('Question text',prompt)
      + typeControl+'</div>'+(hostedBrandHub&&!protectedCopy&&!q.origin?'<div data-answer-map-wrap'+(type==='single_choice'?'':' hidden')+'>'+H.resourceOps.answerMapping(q.audienceKey)+'</div>':'')
      + '<div data-question-choices'+(hasQuestionOptions(type)?'':' hidden')+'><span class="survey-option-label">Answer options</span><div data-option-list>'
      + (q.options.length?q.options:['','']).map((value,i)=>optionRow(value,i,locked||(protectedCopy&&q.audienceKey))).join('') + '</div>'
      + (protectedCopy&&q.audienceKey?'<small class="muted">These options are linked to card targeting. Duplicate the survey to change them.</small>':'') + (locked?'':button('Add option','survey-add-option',{variant:'ghost',icon:'plus'})) + '</div>'
      + (locked?'':'<div data-question-text-example'+(type==='text_input'?'':' hidden')+'>'+
        field('Answer preview','<input disabled placeholder="Short answer text">')+'</div>'+
        '<div data-question-rating'+(type==='rating'?'':' hidden')+'>'+field('Rating scale',
          '<select data-rating-scale data-change="survey-rating-scale">'+ratingScales.map(n=>opt(String(n),String(q.ratingScale||5),'1–'+n)).join('')+'</select>')+
        '<div class="survey-rating-numbers" data-rating-numbers>'+ratingNumbers(q.ratingScale).map(n=>'<span>'+n+'</span>').join('')+'</div></div>')
      + '<div class="survey-card-actions">' + H.actionMenu('Question '+(i+1),button('Move up','survey-move-up'),
        button('Move down','survey-move-down'),locked?button('Edit as custom question','survey-convert-question'):button('Duplicate question','survey-copy-question'),
        button('Remove question','res-remove-question',{variant:'danger'})) + '</div></div></fieldset>';
  }
  function surveyConfigSection(number,title,body) {
    const headingId = 'survey-config-'+number;
    return '<section class="survey-config-section" data-survey-config-section aria-labelledby="'+headingId+'">'+
      '<header class="survey-section-heading"><h2 class="survey-config-title" id="'+headingId+'"><span aria-hidden="true" class="survey-config-number">'+number+
      '</span>'+h(title)+'</h2></header><div>'+body+'</div></section>';
  }
  function configFields(row) {
    const purpose=row.purpose||'';
    const information = field('Survey name', input('res-survey-name',row.name,'text','required'),rowTag('surveys',row,['name']),true)
      + field('Survey purpose (optional)','<select id="survey-purpose" aria-describedby="survey-purpose-help">' +
        opt('',purpose,'All') + (purpose&&!surveyPurposes.includes(purpose)?opt(purpose,purpose,purpose):'') + surveyPurposes.map(p => opt(p,purpose)).join('') + '</select>' +
        '<small id="survey-purpose-help">Label this survey so your team can find it by purpose in Brand Hub.</small>')
      + field('Internal notes','<textarea id="survey-notes" rows="2">' + h(row.notes) + '</textarea><small>Optional</small>');
    const {schedule='',audience='',submissionInterval='',points=''} = H.resourceOps?.surveyControls(row) || {};
    const completion = field('Mark complete when',select('res-completion',
      ['All questions answered','At least one question answered',...(row.completion==='Required questions answered'?[row.completion]:[])],row.completion,'required')
      + '<small>Default: All questions answered.</small>',rowTag('surveys',row,['completion']),true);
    return '<p class="survey-config-count">4 configuration sections</p>'
      + surveyConfigSection(1,'Survey information','<div class="grid-2">'+information+'</div>')
      + surveyConfigSection(2,'Schedule',schedule)
      + surveyConfigSection(3,'Audience','<div class="res-form"><p class="survey-config-description">Choose which registered cards can see this survey.</p>'+audience+'</div>')
      + surveyConfigSection(4,points?(hostedBrandHub?'Completion & rewards':'Completion & points'):'Completion conditions',
        '<div class="grid-2">'+completion+submissionInterval+'</div>'+
        (points?'<div class="survey-config-points">'+points+
          (hostedBrandHub&&!protectedSurvey(row)&&row.id!=='new'?button('Set reward in Points','survey-set-reward',{variant:'secondary'}):'')+'</div>':''));
  }
  const surveyPublishPhases = ['Draft','Unscheduled'];
  const wizardSteps = ['Build Questions', 'Configure survey', 'Preview & save'];
  function stepButton(label,to,{primary=false,disabled=false}={}) {
    return button(label,'survey-step',{variant:primary?'primary':'secondary', attrs:{'data-to':to,disabled}});
  }
  const reviewTime = value => window.WorkspaceTime.formatSchedule(value)||'Not set';
  const surveyEndTime = value => value ? reviewTime(value) : 'No end date';
  const surveyRewardPath = id => base+'points?survey='+encodeURIComponent(id);
  function reviewFields(row,readOnly=false) {
    const phase=surveyPhase(row);
    const points=H.channel?.()==='amazon'?'':hostedBrandHub?
      H.resourceOps.rewardSummary(row):H.pointsSurveySummary(row);
    const pointsAction=hostedBrandHub&&!readOnly?button('Set reward in Points','survey-set-reward',{variant:'secondary'}):
      phase==='Ended'?button('Manage in Points','',{attrs:{disabled:true}}):
        H.link('Manage in Points',hostedBrandHub?surveyRewardPath(row.id):base+'points');
    const information=kv('Survey name',row.name) + (readOnly?kv('Status',phase):'') + (row.purpose ? kv('Purpose',row.purpose) : '')
      + (row.notes ? '<div class="survey-review-notes">'+kv('Internal notes',row.notes)+'</div>' : '');
    const delivery=kv('Start time',row.startImmediately?'Immediately':reviewTime(row.startsAt)) + kv('End time',surveyEndTime(row.endsAt))
      + kv('Audience',audienceText(row),row.liveSummary||hostedBrandHub?'':tag('Audience dimensions use sample values in this workspace.')) + kv('Completion',row.completion)
      + kv('Same card can answer',row.repeatDays ? 'After ' + row.repeatDays + ' days' : 'Once during this survey')
      + (H.channel?.() === 'amazon' ? '' : kv('Survey points',points)+(row.rewardCouponId?kv('Reward coupon',row.rewardCouponTitle||'Configured · one per card'):''));
    const details='<details class="survey-review-details" open><summary class="survey-section-heading"><span>Survey details</span>'+icon('chevron-down',16)+'</summary>'
      + '<div class="survey-review-detail-groups"><section><h3>Survey information</h3><div class="survey-review-facts">'+information+'</div></section>'
      + '<section><h3>Delivery &amp; responses</h3><div class="survey-review-facts">'+delivery+'</div>'
      + (H.channel?.() !== 'amazon'?'<div class="survey-review-points-action">'+pointsAction+'</div>':'')
      + '</section></div></details>';
    const questions = row.questions.map((q,i) => {
      const type = questionType(q);
      const label = type==='rating' ? answerDescription(q) : surveyQuestionTypes[type];
      return '<li><div class="survey-review-question-meta"><span>Question '+(i+1)+'</span><span class="res-chip">'+h(label)+'</span></div>'
        + surveyPreviewQuestion(q,i,{readOnly:true}) + '</li>';
    }).join('');
    return details + '<section class="survey-review-answers" aria-labelledby="survey-review-answers-heading">'
      + '<header class="survey-section-heading"><h2 id="survey-review-answers-heading">Questions &amp; answers</h2>'
      + (readOnly?rowTag('surveys',row,['questions']):'')+'</header>'
      + '<ol class="survey-review-answer-list" role="list">'+questions+'</ol></section>';
  }
  function viewSurvey(row) {
    const attrs = {'data-id': row.id};
    const actions = H.actionMenu(row.name,button('View results','survey-results',{attrs}),
      exportSurveyButton(row),canManageSurvey()?button('Duplicate survey','survey-copy',{attrs}):'');
    const editable=hostedBrandHub&&canEditSurvey(row);
    return H.head({title:row.name,back:surveyListLink(),desc:surveyPhase(row)+(editable?'':' · Read only'),
      actions:(editable?button('Edit survey','res-survey-open',{variant:'primary',attrs}):'')+actions,preview:{action:'res-survey-preview',attrs}})
      +'<div class="survey-review">'+reviewFields(row,true)+errorBox('res-survey-error')+'</div>';
  }
  function editSurvey(row) {
    const fresh = row.id === 'new';
    const phase = surveyPhase(editorBaseline);
    const canPublish = surveyPublishPhases.includes(phase);
    const protectedCopy=protectedSurvey(editorBaseline);
    const restored=canPublish&&!fresh&&hostedBrandHub&&H.channel()==='dtc'?Number(H.ctx.query.get('step')):0;
    const returning=[2,3].includes(restored);
    const wizard=fresh||returning;
    const step = returning ? restored : fresh&&[1,2,3].includes(row.step)?row.step:1;
    const gateView=canPublish?'editor':phase==='Upcoming'?'scheduled':'';
    const stepbar = '<nav class="survey-wizard-stepbar" aria-label="Survey creation">' + wizardSteps.map((label,i) =>
      '<button type="button" class="survey-wizard-step" data-do="survey-step" data-to="' + (i+1) + '"'
      + (i+1 === step ? ' aria-current="step"' : '') + '><span class="survey-wizard-step-num">' + (i+1) + '</span>' + label + '</button>').join('') + '</nav>';
    const saveControls = '<div class="survey-save-controls">'+(canPublish
      ? button('Save draft','res-survey-save',{variant:'secondary'}) + button('Publish survey','survey-publish',{variant:'primary'})
      : button(hostedBrandHub&&['Active','Paused'].includes(phase)?'Save changes':'Save survey','res-survey-save',{variant:'primary'}))+'</div>';
    const quickActions = fresh
      ? H.actionMenu({name:'new survey',showSingle:true},button('Discard draft','survey-discard',{variant:'danger'}))
      : H.actionMenu({name:row.name,showSingle:true},button('View results','survey-results',{attrs:{'data-id':row.id}}));
    const steps = (n) => ' data-section="' + n + '"' + (wizard && n !== step ? ' hidden' : '');
    return H.head({title:fresh?'New survey':row.name,back:surveyListLink(),actions:quickActions,preview:{action:'res-survey-preview'},
      desc:row.liveSummary&&row.audience?.length?'Saved audience · '+audienceText(row):''})
      + (gateView&&H.campaignGate?H.campaignGate.slot('survey',gateView):'')
      + (protectedCopy?'<p class="survey-history-notice" role="note">Responses are on file. Correct wording without changing what answers mean. You can change the audience and end time. Duplicate this survey to change its structure or rewards.</p>':'')
      + '<div class="res-form survey-editor" id="res-survey" '+(protectedCopy?'data-protected ':'')+'data-id="' + h(row.id) + '" data-step="' + step + '">' + (wizard ? stepbar : '')
      + '<section class="res-form"' + steps(1) + '>' + panel('Question builder','<p class="survey-question-empty" data-question-empty'+
        (row.questions.length?' hidden':'')+'>No questions yet.</p><div id="res-questions" class="res-form">'
        + row.questions.map((q,i)=>questionHtml(q,i,surveyQuestionTag(row.id,q),protectedCopy)).join('') + '</div>'
        + (protectedCopy?'':'<div class="survey-library-entry">'+H.surveyQuestionLibrary.markup()+'</div>'))
      + (wizard ? '<div class="survey-wizard-footer">' + stepButton('Continue to configuration',2,{primary:true,disabled:!row.questions.length}) + '</div>' : '') + '</section>'
      + '<section class="res-form"' + steps(2) + '>' + configFields(row) + (wizard ? '<div class="survey-wizard-footer">' + stepButton('Back',1) + stepButton('Review survey',3,{primary:true}) + '</div>' : '') + '</section>'
      + (wizard ? '<section class="res-form"' + steps(3) + '><div class="survey-review" data-survey-review>' + (step === 3 ? reviewFields(row) : '')
        + '</div><div class="survey-wizard-footer">' + stepButton('Back',2) + saveControls + '</div></section>'
        : '<footer class="survey-wizard-footer">'+(canPublish?'':badge(phase))+saveControls+'</footer>')
      + errorBox('res-survey-error') + '</div>';
  }
  H.page(surveyPath, (path,query) => {
    clearTimeout(scheduleTimer);
    if(hostedBrandHub&&surveyReadScope!==surveyReadUrl(path)){
      surveyReadScope=surveyReadUrl(path);
      surveyReadPending=null;
      storedSurveys=null;
      surveyReadError='';
    }
    if(hostedBrandHub&&!storedSurveys)return H.head({title:'Survey',desc:'Manage the questions and audiences for this channel.',back:surveyListLink()})+
      (surveyReadError?`<p role="alert">${h(surveyReadError)}</p>${button('Try again','res-survey-retry')}`:'<p id="live-survey-loading" role="status">Loading Survey…</p>');
    if (path === surveyPath) return surveyList(query);
    const [raw,view] = path.slice(surveyPath.length+1).split('/');
    const id = decodeURIComponent(raw);
    let row = id === 'new' ? (hostedBrandHub?liveSurveyDraft:H.get(newSurveyKey,null)) || newSurvey() : find('surveys',id);
    if(!row)return H.head({title:'Survey unavailable',desc:'This survey could not be found.',back:surveyListLink()});
    row=surveyRecord(row);
    if(view==='results' && id!=='new')return resultPage(row);
    const previous=surveyEditorReturn;
    surveyEditorReturn=null;
    if(id!=='new' && (view==='overview'||!canEditSurvey(row)))return viewSurvey(row);
    editorBaseline=row;
    const draft = previous?.draft.id===id && previous.channel===H.channel() && same(previous.baseline,row)
      ? previous.draft : id==='new' && liveSurveyDraft ? row : localSurveyDraft(row) || row;
    return editSurvey(draft);
  });
  H.action('res-survey-open', el => {
    const id=el.dataset.id,row=find('surveys',id);
    const overview=hostedBrandHub&&row&&['Active','Paused'].includes(surveyPhase(row))&&el.matches('tr,.survey-title-link');
    H.go(openSurvey(id)+(overview?'/overview':''));
  });
  H.action('res-survey-new', () => H.go(surveyPath + '/new'));
  function rememberSurveyReturn(draft, via) {
    surveyEditorReturn={draft,via,baseline:editorBaseline,channel:H.channel()};
  }
  H.action('survey-results', el => {
    const path=openSurvey(el.dataset.id)+'/results';
    if(editor())rememberSurveyReturn(surveyDraft(),path);
    H.go(path);
  });
  H.action('survey-discard', () => H.dialog('Discard this draft?', '<p>Remove the unfinished survey from this channel?</p>',
    button('Keep editing','res-close') + button('Discard draft','survey-discard-confirm',{variant:'primary'})));
  H.action('survey-discard-confirm', () => {
    if(hostedBrandHub){
      liveSurveyDraft=undefined;liveSurveyCreation=undefined;
      if(surveyDraftOwner)H.set(scopeSurveyKey('question-library-draft','new'),null);
    }else H.set(newSurveyKey,null);
    H.go(surveyPath);
  });
  const newSurveyId = () => 'SUR-' + crypto.randomUUID();
  H.action('survey-copy', el => {
    if(hostedBrandHub){
      const row=find('surveys',el.dataset.id);
      if(!row)return;
      const key=row.id+':'+row.revision;
      if(!surveyCopyKeys.has(key))surveyCopyKeys.set(key,crypto.randomUUID());
      void saveLiveSurvey(el,{action:'copy',id:row.id,revision:row.revision,data:{creationKey:surveyCopyKeys.get(key)}},openSurvey,
        'Copied to a new draft',document.getElementById('survey-list-error')?'survey-list-error':'res-survey-error',saved=>{
          surveyCopyKeys.delete(key);
          retainQuestionOrigins(saved,row);
        });
      return;
    }
    return mutateSurveys(el,() => {
    const original = find('surveys',el.dataset.id);
    if (!original) return;
    const copy = {...surveyRecord(original), id:newSurveyId(), name:original.name+' (copy)',status:'Draft', updated:stamp(),
      mockFields:mockFields('surveys',original).filter(k=>!['id','name','status','updated'].includes(k))};
    persistSurvey(copy,true);
    H.go(openSurvey(copy.id)); H.toast('Copied to a new draft');
    });
  });
  const editor = () => document.getElementById('res-survey');
  const questionList = () => document.getElementById('res-questions');
  function readQuestion(card) {
    const origin = JSON.parse(card.dataset.origin);
    const type = card.dataset.questionType;
    return {id:card.dataset.questionId, ...(origin&&{origin}), ...(type!=='single_choice'&&{questionType:type}),
      ...(type==='rating'&&{ratingScale:Number(card.querySelector('[data-rating-scale]').value)}),
      ...(hostedBrandHub&&{required:card.dataset.required==='true',audienceKey:type==='single_choice'?card.querySelector('[data-answer-map]')?.value||undefined:undefined}),
      prompt:card.querySelector('[data-prompt]').value.trim(), options:[...card.querySelectorAll('[data-option]')].map(el=>el.value.trim())};
  }
  function surveyDraft() {
    const id = editor().dataset.id;
    const previous = find('surveys',id);
    const draft={...(previous && surveyRecord(previous)),...H.resourceOps?.surveyDraft(),id, name:val('res-survey-name'),
      purpose:val('survey-purpose'),notes:val('survey-notes'),
      status:editorBaseline.status==='Unscheduled' ? 'Draft' : editorBaseline.status, completion:val('res-completion'),
      questions:[...questionList().children].map(readQuestion),updated:stamp()};
    if(protectedSurvey(editorBaseline)){
      for(const key of ['startsAt','repeatDays','points','maxPoints','rewardCouponId','completion'])draft[key]=editorBaseline[key];
      draft.questions=draft.questions.map((q,i)=>({...editorBaseline.questions[i],prompt:q.prompt,options:questionOptions(q)}));
    }
    return draft;
  }
  function rememberDraft() {
    const form = editor();
    if(form?.dataset.id === 'new'){
      const draft={...surveyDraft(),step:Number(form.dataset.step)};
      if(hostedBrandHub)liveSurveyDraft=draft;else H.set(newSurveyKey,draft);
    }
  }
  function renumberCards() {
    const form = editor();
    const cards = [...questionList().children];
    const hasQuestions = cards.length > 0;
    form.querySelector('[data-question-empty]').hidden = hasQuestions;
    const continueButton = form.querySelector('[data-section="1"] [data-do="survey-step"][data-to="2"]');
    if (continueButton) continueButton.disabled = !hasQuestions;
    cards.forEach((card,i) => {
      const label='Question ' + (i+1);
      card.querySelector('legend').firstChild.textContent = label + ' ';
      card.querySelectorAll('.hub-actions [aria-label^="Actions for Question"]').forEach(el=>el.setAttribute('aria-label','Actions for '+label));
      card.querySelector('[data-do="survey-move-up"]').disabled = i === 0;
      card.querySelector('[data-do="survey-move-down"]').disabled = i === cards.length-1;
      card.querySelector('[data-do="res-remove-question"]').disabled = cards.length === 1 && !JSON.parse(card.dataset.origin);
      const options = [...card.querySelectorAll('[data-option]')];
      options.forEach((option,n) => {
        option.setAttribute('aria-label', n ? 'Option ' + (n+1) : 'Answer options');
        option.placeholder = 'Option ' + (n+1);
        option.nextElementSibling.disabled = options.length <= 2;
      });
    });
  }
  H.afterRender?.(() => {
    clearTimeout(scheduleTimer);
    if(hostedBrandHub&&!surveyRoute(H.ctx.path)){
      storedSurveys=null;
      surveyReadError='';
      surveyReadScope=null;
      surveyReadPending=null;
    }
    const pending=document.getElementById('live-survey-loading');
    if(pending)void readLiveSurveys(pending);
    if (editor()) {
      renumberCards();
      if(editor().hasAttribute('data-protected')){
        for(const field of editor().querySelectorAll('#ops-survey-start,#ops-survey-repeat,#res-completion,[data-rating-scale]'))field.disabled=true;
      }
    }
    if(surveyEditorReturn && (surveyEditorReturn.channel!==H.channel() ||
      (H.ctx.path!==surveyEditorReturn.via && H.ctx.path!==openSurvey(surveyEditorReturn.draft.id))))surveyEditorReturn=null;
    if(H.ctx.path!==surveyPath && !H.ctx.path.startsWith(surveyPath+'/'))return;
    const list=document.querySelector('.survey-list');
    // Redraw when a saved schedule crosses its next boundary, including filtered lists.
    const id=decodeURIComponent(H.ctx.path.slice(surveyPath.length+1).split('/')[0]);
    if(id==='new')return;
    const surveys=list?rows('surveys'):[find('surveys',id)].filter(Boolean);
    const now=Date.now();
    let next=Infinity;
    for(const raw of surveys){
      const row=surveyRecord(raw);
      if(!list && row.status==='Draft')continue;
      for(const date of [row.startsAt,row.endsAt]){
        const time=Date.parse(date);
        if(time>now)next=Math.min(next,time);
      }
    }
    if(Number.isFinite(next))scheduleTimer=setTimeout(()=>{
      const collapsed=document.querySelector('.survey-review-details:not([open])');
      H.render();
      if(collapsed)document.querySelector('.survey-review-details')?.removeAttribute('open');
    },Math.min(next-now,2147483647));
  });
  H.action('res-survey-retry',()=>{surveyReadError='';H.render();});
  async function fetchSurveyRead(url,initial){
    for(let attempt=0;attempt<2;attempt++){
      let response;
      try{
        response=attempt===0&&initial?await initial:await fetch(url,{credentials:'same-origin',cache:'no-store',
          ...(typeof AbortSignal!=='undefined'&&AbortSignal.timeout&&{signal:AbortSignal.timeout(8000)})});
      }catch(err){if(attempt===1)throw err;continue;}
      if(!response||([502,503,504].includes(response.status)&&attempt===0))continue;
      if(response.status===401)throw new Error('Sign in to view Survey.');
      if(!response.ok)throw new Error(H.loadError('surveys'));
      return response.json();
    }
    throw new Error(H.loadError('surveys'));
  }
  async function readLiveSurveys(pending){
    const url=surveyReadUrl();
    let read=surveyReadPending;
    try {
      const accountRead = H.readWorkspaceAccount().catch(()=>null);
      if(read?.url!==url){
        read={url,promise:fetchSurveyRead(url,window.takeInitialBrandRead?.(url))};
        surveyReadPending=read;
      }
      const [body,account]=await Promise.all([read.promise,accountRead]);
      if(!pending.isConnected||surveyReadScope!==url)return;
      if(surveyReadPending===read)surveyReadPending=null;
      surveyDraftOwner = account?.customer?.id || account?.authUser?.email;
      const utc=value=>value?new Date(value).toISOString():'';
      storedSurveys=body.surveys.map(({title,startsAt,endsAt,summary,...survey})=>{
        const required=survey.questions.filter(question=>question.required).length;
        const completion=required===0?'At least one question answered':required===survey.questions.length?'All questions answered':'Required questions answered';
        const dimensions=Object.fromEntries(survey.audience.map(rule=>rule.kind==='batch'?['batch',rule.boxId]:[rule.dimensionKey,rule.snFilter||rule.value]));
        const status=survey.lifecycleState==='draft'?'Draft':survey.lifecycleState==='paused'?'Paused':startsAt?'Active':'Unscheduled';
        return savedQuestionOrigins({...survey,name:title,startsAt:utc(startsAt),endsAt:utc(endsAt),status,dimensions,
          completion,liveSummary:summary,updated:window.WorkspaceTime.displayDay(survey.updatedAt)||'—',mockFields:[]});
      });
      H.render();
    } catch(err) {
      if(pending.isConnected&&surveyReadScope===url){
        if(surveyReadPending===read)surveyReadPending=null;
        surveyReadError=err.message.startsWith('Sign in')?err.message:H.loadError('surveys');H.render();
      }
    }
  }
  async function saveLiveSurvey(control,payload,destination,message,errorId,onSuccess){
    if(liveSurveySaving)return;
    liveSurveySaving=true;
    control.disabled=true;
    const path=H.ctx.path;
    const channel=H.channel();
    try {
      const response=await fetch('/api/admin/surveys?view=live&channel='+encodeURIComponent(channel),{
        method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
      });
      const saved=await response.json();
      if(!response.ok){
        H.campaignGate?.rejected(saved);
        throw new Error(saved.error||'Could not save Survey.');
      }
      onSuccess?.(saved);
      if(H.ctx.path!==path||H.channel()!==channel)return;
      storedSurveys=null;
      surveyReadError='';
      const target=typeof destination==='function'?destination(saved.id):destination;
      if(target===path)H.render();else H.go(target);
      H.toast(message);
      return saved;
    }catch(err){
      if(H.ctx.path===path&&H.channel()===channel)error(errorId,err.message);
    }finally{control.disabled=false;liveSurveySaving=false;}
  }
  function activateQuestion(selected) {
    for (const card of questionList().children) {
      const q = readQuestion(card), summary = card.querySelector('.survey-question-summary');
      card.querySelector('[data-question-fields]').hidden = card !== selected;
      summary.hidden = card === selected;
      summary.querySelector('strong').textContent = q.prompt || 'Question title';
      summary.querySelector('[data-summary-type]').textContent = surveyQuestionTypes[questionType(q)];
      summary.querySelector('[data-summary-options]').textContent = answerDescription(q);
    }
  }
  function appendSurveyQuestions(presets, custom) {
    const list = questionList();
    const questions = presets.map(preset => ({
      id:crypto.randomUUID(), prompt:preset.question_text,options:preset.options.map(option=>option.label),
      origin:{kind:'preset',presetKey:preset.preset_key,version:preset.version},
    }));
    if(custom)questions.push(newQuestion());
    const fragment = document.createElement('template');
    fragment.innerHTML = questions.map((question,i)=>questionHtml(question,list.children.length+i)).join('');
    const added = [...fragment.content.children];
    const previous = [...list.children].find(card=>!card.querySelector('[data-question-fields]').hidden);
    list.append(fragment.content);
    const last = custom ? added.at(-1) : added[0];
    try {
      activateQuestion(last);
      renumberCards();
      rememberDraft();
    } catch(error) {
      added.forEach(card=>card.remove());
      activateQuestion(previous);
      renumberCards();
      throw error;
    }
    return last.querySelector('[data-prompt]');
  }
  H.action('res-add-question', trigger => H.surveyQuestionLibrary.open(trigger,{
    previouslyAdded:key=>[...questionList().children].some(card=>JSON.parse(card.dataset.origin)?.presetKey===key),
    append:appendSurveyQuestions,
  }));
  H.action('survey-convert-question', control => {
    const card = control.closest('.survey-question-card');
    H.dialog('Edit as custom question',
      '<p>Editing this question will let you change its wording and answers, but responses will no longer be used for card targeting.</p>',
      button('Cancel','res-close')+button('Edit as custom question','survey-confirm-conversion',{
        variant:'primary',attrs:{'data-id':card.dataset.questionId},
      }));
  });
  H.action('survey-confirm-conversion', control => {
    const card = [...questionList().children].find(item=>item.dataset.questionId===control.dataset.id);
    H.close();
    if(!card)return;
    card.insertAdjacentHTML('afterend',questionHtml({...readQuestion(card),origin:{kind:'custom'}},0));
    const next = card.nextElementSibling;
    card.remove();
    activateQuestion(next);
    renumberCards();
    rememberDraft();
    next.querySelector('[data-prompt]').focus();
  });
  H.action('survey-edit-question', el => {
    const card = el.closest('fieldset');
    activateQuestion(card); card.querySelector('[data-prompt]').focus();
  });
  H.action('survey-question-type', control => {
    const card = control.closest('.survey-question-card');
    const type = card.dataset.questionType = control.value;
    card.querySelector('[data-question-choices]').hidden = !hasQuestionOptions(type);
    card.querySelector('[data-question-text-example]').hidden = type!=='text_input';
    card.querySelector('[data-question-rating]').hidden = type!=='rating';
    const mapping = card.querySelector('[data-answer-map-wrap]');
    if(mapping)mapping.hidden = type!=='single_choice';
    activateQuestion(card);
    rememberDraft();
  });
  H.action('survey-rating-scale', control => {
    const card = control.closest('.survey-question-card');
    card.querySelector('[data-rating-numbers]').innerHTML = ratingNumbers(Number(control.value)).map(n=>'<span>'+n+'</span>').join('');
    rememberDraft();
  });
  function changeQuestion(action,el) {
    const list = questionList(), card = el.closest('.survey-question-card');
    let focus;
    switch(action) {
      case 'copy': card.insertAdjacentHTML('afterend',questionHtml({...readQuestion(card),id:crypto.randomUUID()},0)); focus = card.nextElementSibling.querySelector('[data-prompt]'); break;
      case 'up': if(card.previousElementSibling) list.insertBefore(card,card.previousElementSibling); focus=card.querySelector('[data-prompt]'); break;
      case 'down': if(card.nextElementSibling) list.insertBefore(card.nextElementSibling,card); focus=card.querySelector('[data-prompt]'); break;
      case 'remove': {
        focus=(card.nextElementSibling||card.previousElementSibling)?.querySelector('[data-prompt]');
        card.remove();
        break;
      }
      case 'add-option': {
        const options = card.querySelector('[data-option-list]');
        options.insertAdjacentHTML('beforeend',optionRow('',options.children.length));
        focus=options.lastElementChild.querySelector('textarea'); break;
      }
      case 'remove-option': {
        const option=el.closest('.survey-option-editor');
        if(option.parentElement.children.length>2) {focus=(option.nextElementSibling||option.previousElementSibling).querySelector('textarea');option.remove();} break;
      }
    }
    if(focus) activateQuestion(focus.closest('fieldset'));
    renumberCards(); rememberDraft();
    (focus || (action==='remove' && !list.children.length ? editor().querySelector('[data-do="res-add-question"]') : null))?.focus();
  }
  for (const [name,action] of Object.entries({'res-remove-question':'remove','survey-copy-question':'copy',
    'survey-move-up':'up','survey-move-down':'down','survey-add-option':'add-option','survey-remove-option':'remove-option'})) {
    H.action(name,el=>changeQuestion(action,el));
  }
  if (typeof document !== 'undefined') {
    window.addEventListener('storage',event=>{
      if(H.ctx.path!==surveyPath && !H.ctx.path.startsWith(surveyPath+'/'))return;
      if(!event.key?.endsWith('resource-surveys') && !event.key?.includes('survey-response-history-'))return;
      const form=editor();
      if(form){
        if(form.dataset.id==='new')return;
        const latest=find('surveys',form.dataset.id);
        if(latest && canEditSurvey(surveyRecord(latest)) && latest.status===editorBaseline.status)return;
      }
      H.render();
    });
    document.addEventListener('input', event => {
      if(!event.target.closest('#res-survey') || event.target.closest('.survey-library')) return;
      if(event.target.closest('[data-section="2"]'))clearSurveyConfigIssue(editor());
      // Accept a multiline paste into the option editor used by earlier versions.
      if(event.target.matches('[data-option]') && event.target.value.includes('\n')) {
        if(editor().hasAttribute('data-protected')){
          event.target.value=event.target.value.replace(/\s*\n\s*/g,' ');
          return;
        }
        const el=event.target, line=el.closest('.survey-option-editor'), values=el.value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
        if(values.length) {
          el.value=values[0];
          while(line.nextElementSibling && !line.nextElementSibling.querySelector('textarea').value) line.nextElementSibling.remove();
          line.insertAdjacentHTML('afterend',values.slice(1).map((value,i)=>optionRow(value,i+1)).join(''));
          if(line.parentElement.children.length===1) line.insertAdjacentHTML('afterend',optionRow('',1));
          renumberCards();
        }
      }
      rememberDraft();
    });
    document.addEventListener('change', event => {if(event.target.closest('#res-survey') && !event.target.closest('.survey-library')) rememberDraft();});
  }
  function questionProblem(data) {
    if(!data.questions.length)return 'Add a question before continuing.';
    for (const [i,q] of data.questions.entries()) {
      if (!hasQuestionOptions(questionType(q))) {
        if(!q.prompt)return 'Enter text for Question '+(i+1)+'.';
        if(questionType(q)==='rating' && !ratingScales.includes(q.ratingScale))return 'Choose a rating scale for Question '+(i+1)+'.';
        continue;
      }
      if (!q.prompt || q.options.length < 2 || q.options.some(o=>!o)) return 'Question ' + (i+1) + ' needs text and at least two filled answer options.';
      if (new Set(q.options).size !== q.options.length) return 'Question ' + (i+1) + ' contains duplicate options.';
    }
    return '';
  }
  function configProblem(data,requireConfiguration=false) {
    return !data.name ? {message:'Enter a survey name.',field:'#res-survey-name'}
      : H.resourceOps?.validateSurvey(data,requireConfiguration);
  }
  const surveyConfigErrorId='survey-config-error';
  function clearSurveyConfigIssue(form) {
    const message=form.querySelector('#'+surveyConfigErrorId);
    if(!message)return;
    const field=form.querySelector('[aria-describedby~="'+surveyConfigErrorId+'"]');
    if(field){
      field.removeAttribute('aria-invalid');
      const descriptions=field.getAttribute('aria-describedby').split(/\s+/).filter(id=>id!==surveyConfigErrorId);
      if(descriptions.length)field.setAttribute('aria-describedby',descriptions.join(' '));
      else field.removeAttribute('aria-describedby');
    }
    message.remove();
  }
  function setSurveyStep(form,to) {
    form.dataset.step=to;
    form.querySelectorAll('[data-section]').forEach(s=>{s.hidden=Number(s.dataset.section)!==to;});
    form.querySelectorAll('.survey-wizard-step').forEach(b=>{
      if(Number(b.dataset.to)===to)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');
    });
  }
  function showSurveyConfigIssue(form,issue) {
    clearSurveyConfigIssue(form);
    if(form.dataset.id==='new'&&form.dataset.step!=='2'){
      setSurveyStep(form,2);
      rememberDraft();
    }
    const field=form.querySelector(issue.field)||(issue.fallback?form.querySelector(issue.fallback):null);
    if(!field)return error('res-survey-error',issue.message);
    form.querySelector('#res-survey-error').hidden=true;
    const message=document.createElement('p');
    message.id=surveyConfigErrorId;
    message.className='survey-config-error';
    message.setAttribute('role','alert');
    message.textContent=issue.message;
    const anchor=field.closest('.ab-filter-row')||field.closest('.ab-value-checks,.ab-rule-fields,.ops-fields,.grid-2')||field.closest('label')||field;
    anchor.insertAdjacentElement('afterend',message);
    field.setAttribute('aria-invalid','true');
    field.setAttribute('aria-describedby',[field.getAttribute('aria-describedby'),message.id].filter(Boolean).join(' '));
    if(!field.matches('input,select,textarea,button'))field.tabIndex=-1;
    field.focus();
  }
  function validSurvey(data) {
    const questionError=questionProblem(data);
    if(questionError){error('res-survey-error',questionError);return false;}
    const issue=configProblem(data);
    if(issue){showSurveyConfigIssue(editor(),issue);return false;}
    clearSurveyConfigIssue(editor());
    return true;
  }
  H.action('survey-step',el => {
    const form=editor(),to=Number(el.dataset.to),row=surveyDraft();
    const questionError=to>1&&questionProblem(row);
    if(questionError)return error('res-survey-error',questionError);
    const issue=to>2&&configProblem({...row,status:'Draft'},true);
    if(issue)return showSurveyConfigIssue(form,issue);
    clearSurveyConfigIssue(form);
    form.querySelector('#res-survey-error').hidden=true;
    setSurveyStep(form,to);
    if(to===3)form.querySelector('[data-survey-review]').innerHTML=reviewFields(row);
    rememberDraft();
    const next=form.querySelector('[data-section="'+to+'"]');
    const heading=next.querySelector(to===3?'summary':'h2');
    if(to!==3)heading?.setAttribute('tabindex','-1');
    heading?.focus();
  });
  H.campaignGate?.register('survey',{
    async save(){
      const form=editor(),control=form?.querySelector('[data-do="res-survey-save"]');
      if(!control)return;
      const step=Number(form.dataset.step);
      const saved=await saveSurvey(control,{connecting:true});
      if(saved?.id)return {id:saved.id,step};
    },
    resume(intent){
      const row=find('surveys',intent.id);
      const phase=intent.action==='resume'?'Paused':'Draft';
      if(!row||row.revision!==intent.revision||surveyPhase(row)!==phase)return H.toast('The Survey changed. Review it before publishing.');
      const change=surveyTransition(row,phase);
      if(!change)return;
      H.dialog(change.label+'?','<p>'+h(row.name)+'</p>',button('Cancel','res-close')+
        button(change.label,'survey-after-connect',{variant:'primary',attrs:{'data-id':row.id,'data-revision':row.revision,'data-phase':phase}}));
    }
  });
  H.action('survey-after-connect',el=>{
    const {id,phase,revision}=el.dataset;
    H.close();
    const row=find('surveys',id);
    if(!row||String(row.revision)!==revision||surveyPhase(row)!==phase)return H.toast('Review the updated Survey.');
    return transitionLiveSurvey(el,id,phase,'Active');
  });
  H.action('survey-publish',async()=>{
    if(H.campaignGate&&!await H.campaignGate.before())return;
    if(!editor()||liveSurveySaving||!surveyPublishPhases.includes(surveyPhase(editorBaseline)))return;
    const data={...surveyDraft(),status:'Active'};
    if(!validSurvey(data))return;
    document.getElementById('res-survey-error').hidden=true;
    const upcoming=Date.parse(data.startsAt)>Date.now();
    H.dialog(upcoming?'Schedule this survey?':'Publish this survey?',
      '<p>'+h(data.name)+(upcoming?' will open to the selected audience on '+h(reviewTime(data.startsAt))+'.':
        ' will open to the selected audience immediately.')+'</p><p>'+
      (data.endsAt?'It will close on '+h(reviewTime(data.endsAt))+'.':'It will stay open until you pause it.')+'</p>',
      button('Cancel','res-close',{attrs:{autofocus:true}})
      + button(upcoming?'Schedule survey':'Publish now','survey-confirm-publish',{variant:'primary'}));
  });
  H.action('survey-confirm-publish',()=>{
    H.close();
    const control=editor()?.querySelector('[data-do="survey-publish"]');
    if(control)saveSurvey(control,{publish:true});
  });
  H.action('res-survey-save',el=>saveSurvey(el));
  H.action('survey-set-reward',el=>saveSurvey(el,{rewards:true}));
  function saveSurvey(el,{publish=false,rewards=false,connecting=false}={}){
    if(!editor()||liveSurveySaving)return;
    const baseline=editorBaseline;
    const data=surveyDraft();
    const fresh=data.id==='new';
    if(publish)data.status='Active';
    if(!validSurvey(data))return;
    const message=publish?(Date.parse(data.startsAt)>Date.now()?'Survey scheduled':'Survey published'):'Survey saved';
    if(hostedBrandHub){
      if(document.querySelector('[data-survey-targets]')?.dataset.state!=='ready'){
        error('res-survey-error','Load the audience options before saving.');
        return;
      }
      if(fresh&&!liveSurveyCreation)liveSurveyCreation=crypto.randomUUID();
      const audience=data.retainedRules||Object.entries(data.dimensions).flatMap(([key,value])=>{
        if(!value)return [];
        if(key==='batch')return [{kind:'batch',boxId:value}];
        if(typeof value==='object')return [{kind:'dimension',dimensionKey:key,value:value.values[0]||'',snFilter:value}];
        const prior=(baseline.audience||[]).filter(rule=>rule.kind==='dimension'&&rule.dimensionKey===key);
        return prior.length>1&&value===baseline.dimensions[key]?prior:[{kind:'dimension',dimensionKey:key,value}];
      });
      const questions=data.questions.map(q=>({id:q.id,prompt:q.prompt,options:questionOptions(q),audienceKey:q.audienceKey,
        questionType:q.questionType,ratingScale:q.ratingScale,
        required:data.completion==='Required questions answered'?q.required:data.completion==='All questions answered'}));
      const config={title:data.name, state:data.status==='Active'?'scheduled':'draft', endsAt:data.endsAt||null,
        ...(publish&&data.startImmediately?{startImmediately:true,startsAt:new Date().toISOString()}:{startsAt:data.startsAt}),
        ...(H.channel()==='dtc'&&(data.rewardCouponId||baseline.rewardCouponId)?{rewardCouponId:data.rewardCouponId||null}:{}),
        points:data.points??null,maxPoints:data.maxPoints??null,repeatDays:data.repeatDays,purpose:data.purpose,notes:data.notes,audience,questions,
        ...(data.audienceGroups&&{audienceGroups:data.audienceGroups}),
        ...(fresh&&{creationKey:liveSurveyCreation})};
      const destination=rewards?surveyRewardPath:fresh&&!connecting?surveyPath:openSurvey;
      return saveLiveSurvey(el,{action:protectedSurvey(baseline)?'revise':'save',id:fresh?null:data.id,revision:baseline.revision,data:config},destination,message,'res-survey-error',saved=>{
        retainQuestionOrigins(saved,data);
        if(surveyDraftOwner)H.set(scopeSurveyKey('question-library-draft',data.id),null);
        if(fresh){liveSurveyDraft=undefined;liveSurveyCreation=undefined;}
      });
    }
    mutateSurveys(el,()=>{
      if(fresh){
        data.id=newSurveyId();persistSurvey(data,true);H.set(newSurveyKey,null);H.go(surveyPath);
      } else {
        const raw=find('surveys',data.id);
        if(!raw || !canEditSurvey(surveyRecord(raw)) || !same(surveyRecord(raw),baseline)){
          H.render();H.toast('The survey changed. Review its current settings.');return;
        }
        if(!validSurvey(data))return;
        persistSurvey(data);H.render();
      }
      H.toast(message);
    });
  }
  H.action('res-survey-preview',el=>{
    const editing=editor();
    const d=editing?surveyDraft():surveyRecord(find('surveys',el.dataset.id));
    const problem=questionProblem(d);
    if(problem)return error('res-survey-error',problem);
    if(editing && d.id!=='new' && H.channel()==='dtc')rememberSurveyReturn(d,H.previewPath());
    const requireAll=d.completion==='All questions answered';
    const requireSome=d.completion==='Required questions answered'&&d.questions.some(q=>q.required);
    if(hostedBrandHub && H.hasComponentPreview?.()) {
      const survey={id:d.id,title:d.name || 'Survey',questions:d.questions.map(q=>({
        id:q.id,prompt:q.prompt,options:q.options,questionType:questionType(q),ratingScale:q.ratingScale,
        required:requireAll || (requireSome && q.required),
      }))};
      H.openComponentPreview('survey','Survey preview',{subject:d.id,data:{survey}});
      return;
    }
    const questions = d.questions.map((q,i) => surveyPreviewQuestion(q,i,{required:requireAll||requireSome&&q.required}));
    H.openExperiencePreview({ label:'Survey', survey:true, document:`<h1>${h(d.name || 'Survey')}</h1><form data-require-one="${!requireAll&&!requireSome}">${questions.join('')}<button type="submit">Complete preview</button><output aria-live="polite"></output></form>` });
  });
  function surveyPreviewQuestion(q,index,{required=false,readOnly=false}={}) {
    const type = questionType(q), name = 'question-'+index;
    const multiple = type==='multiple_choice', rating = type==='rating';
    const attrs = ' name="'+name+'"'+(required&&!multiple?' required':'');
    const answers = type==='text_input'
      ? '<input type="text"'+attrs+' aria-label="'+h(q.prompt)+'" placeholder="Short answer text">'
      : (rating ? ratingNumbers(q.ratingScale) : q.options).map(value=>
        '<label><input type="'+(multiple?'checkbox':'radio')+'" value="'+h(value)+'"'+attrs+'> <span>'+h(value)+'</span></label>').join('');
    return '<fieldset data-survey-answer="'+type+'"'+(required?' data-answer-required':'')+(readOnly?' disabled':'')+'><legend>'+h(q.prompt)+'</legend>'+
      '<div>'+answers+'</div></fieldset>';
  }
  function postDrawer(row) {
    if (hostedBrandHub) return H.openLiveCommunityDetail(row);
    const p=find('products',row.product);
    const published=row.postedAt || seeds.community.find(post=>post.id===row.id)?.postedAt;
    const posted=published&&!Number.isNaN(Date.parse(published))?'<time datetime="'+h(published)+'">'+h(window.WorkspaceTime.formatDisplay(published))+'</time>':'';
    const photo=validUrl(row.imageUrl)?'<figure><img style="max-width:100%;height:auto" src="'+h(row.imageUrl)+'" alt="'+h(row.imageAlt||'Image from the original post')+'"></figure>':'';
    const productUrl=p&&H.resourceOps?.jumpUrl(p);
    H.drawer(row.name,`<div class="res-form"><article class="res-post">${rowTag('community',row,['author','content','source','url','postedAt','rating','imageUrl'])}<strong>${h(row.author)}</strong> ${posted} ${Number.isInteger(row.rating)?badge(row.rating+' stars','neutral'):''}<p>${h(row.content)}</p>${photo}</article>${kv('Original source',row.source)}<a href="${h(row.url)}" target="_blank" rel="noopener noreferrer">Open original source ↗</a>
      ${field('Display status',select('res-post-status',['Visible','In review','Hidden'],row.status),rowTag('community',row,['status']))}<div><h3>Matched product</h3><div class="res-selection"><span id="res-post-product" data-id="${h(row.product)}">${selectedResource('products',p,'No product matched')}</span>${button('Select product','res-post-product',{attrs:`data-id="${h(row.id)}"`})}${productUrl?'<a class="btn ghost" target="_blank" rel="noopener noreferrer" href="'+h(productUrl)+'">Open product</a>':''}</div></div></div>`,button('Cancel','res-clear-detail')+button('Save changes','res-post-save',{variant:'primary',attrs:`data-id="${h(row.id)}"`}));
  }
  H.action('res-post-product',el=>{
    const item={...find('community',el.dataset.id),status:val('res-post-status'),product:document.getElementById('res-post-product').dataset.id};
    H.pickResource('products',r=>postDrawer({...item,product:r.id}),item.product,()=>postDrawer(item));
  });
  H.action('res-post-save',el=>{
    replace('community',{...find('community',el.dataset.id),status:val('res-post-status'),product:document.getElementById('res-post-product').dataset.id,updated:stamp()});
    closeDetail();H.toast('Post updated');
  });
  function officialAccounts() {
    const accounts=(H.communityAccountProviders?.()||[]).map(({id,name,sampleHandle})=>{
      const action=conn(id)
        ? `<strong>${h(sampleHandle||'Connected')}</strong>${connectLink(id,'Manage '+name)}`
        : button('Connect','in-authorize',{attrs:{'data-provider':id,'aria-label':'Connect '+name}});
      return `<div class="res-kv res-community-account"><span>${h(name)}</span><div class="res-community-account-actions">${action}</div></div>`;
    }).join('');
    return `<section class="panel" aria-label="Official accounts"><div class="panel-body">${accounts}</div></section>`;
  }
  const communitySources={instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube',x:'X',facebook:'Facebook',reddit:'Reddit',product_review:'Product review',amazon_review:'Amazon review'};
  const sourceName=source=>Object.hasOwn(communitySources,source)?communitySources[source]:source;
  const communityRequestUrl=()=>'/api/admin/community?view=live&channel='+encodeURIComponent(H.channel());
  const localCommunity=()=>H.channel()==='amazon'&&H.amazonEnvironment?.active();
  async function saveCommunity(payload){
    if(localCommunity())return (await H.amazonEnvironment.community()).setting(payload,storedCommunity.posts);
    const response=await fetch(communityRequestUrl(),{method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const settings=await response.json();
    if(!response.ok)throw new Error(settings.error||'Could not save Community settings.');
    return settings;
  }
  if(hostedBrandHub)H.action('amazon-review-visibility',async el=>{
    const pending=storedCommunity;
    const post=pending?.posts.find(p=>p.id===el.dataset.id);
    if(communityWrite||H.channel()!=='amazon'||!post||!pending.reviewVisibility||
      window.brandAccount?.access?.canWriteConfig!==true)return;
    communityWrite=el.disabled=true;
    try{
      const saved=await saveCommunity({action:'set-review-hidden',id:post.id,hidden:!post.hidden});
      if(pending!==storedCommunity)return;
      post.hidden=saved.hidden;
      H.render();
      H.toast(saved.hidden?'Review hidden':'Review restored');
    }catch(e){H.toast(e.message);}
    finally{communityWrite=el.disabled=false;}
  });
  H.openCommunitySampleProduct=id=>{
    const row=storedCommunity?.posts.find(p=>p.sandbox&&p.id===id);
    if(row)H.drawer(row.productTitle,H.amazonEnvironment.badge+'<p>'+h(row.asin)+'</p>'+
      (row.productImage?'<img style="max-width:100%" alt="" src="'+h(row.productImage)+'">':''));
  };
  if(hostedBrandHub)H.saveCommunityCollection=async (payload,message,afterSave)=>{
    const form=document.getElementById('ops-community-settings');
    if(!form||communityWrite)return false;
    const pending=storedCommunity;
    communityWrite=true;
    form.disabled=true;
    try {
      const settings=await saveCommunity(payload);
      if(storedCommunity===pending){
        storedCommunity={...storedCommunity,...settings};
        if(localCommunity()&&payload.action==='set-sync'&&settings.sync)loadLiveCommunity();
        afterSave?.();
        if(communityDiscovery(H.ctx.path)){
          H.render();
          H.toast(message);
        }
      }
      return true;
    } catch(err) {
      if(form.isConnected)error('ops-community-error',err.message);
      return false;
    } finally {form.disabled=false;communityWrite=false;}
  };
  if(hostedBrandHub)H.writeLiveCommunityDiscovery=async payload=>{
    const channel=communityChannel;
    const pending=storedCommunity;
    communityRead=undefined;
    communityWrite=true;
    try {
      const response=await fetch(communityRequestUrl(),{method:'POST',credentials:'same-origin',cache:'no-store',
        headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const body=await response.json();
      if(!response.ok)throw Object.assign(new Error(body.error||'Could not save Discovery settings.'),{status:response.status});
      if(storedCommunity===pending && communityChannel===channel){
        storedCommunity={...storedCommunity,discovery:body.discovery};
        return body.discovery;
      }
    } finally {communityWrite=false;}
  };
  if(hostedBrandHub)H.refreshLiveCommunityDiscovery=()=>{
    if(communityDiscovery(H.ctx.path) && communityScope==='discovery' && !communityRead && !communityWrite)loadLiveCommunity();
  };
  function liveCommunity(path,q){
    if(path===communityPath+'/analytics'){
      const query = new URLSearchParams(q);
      query.set('section','belonging');
      queueMicrotask(()=>{
        if(H.ctx.path!==path)return;
        history.replaceState(history.state,'',H.href('/brand/analytics?'+query));
        H.render();
      });
      return '';
    }
    const scope=H.channel()==='dtc' ? (communityDiscovery(path) ? 'discovery' : 'library') : '';
    const libraryQuery=scope==='library' ? new URLSearchParams(
      ['date','platform','page','detail'].filter(key=>q.has(key)).map(key=>[key,q.get(key)])
    ).toString() : '';
    if(scope!==communityScope || libraryQuery!==communityLibraryQuery){
      clearTimeout(communityLibraryTimer);
      const snapshot=communityLibraryAll;
      const source=q.get('platform')||'';
      const sameDay=scope==='library' && snapshot?.library.day===q.get('date');
      const localFilter=sameDay && !q.has('detail') && !q.has('page') &&
        (!source || snapshot.library.platforms?.includes(source));
      communityScope=scope;
      communityLibraryQuery=libraryQuery;
      communityLibraryAll=sameDay?snapshot:undefined;
      storedCommunity=null;
      communityRead=undefined;
      communityReadFailed='';
      if(localFilter){
        const posts=source?snapshot.posts.filter(post=>post.platform===source):snapshot.posts;
        const library={...snapshot.library,platform:source,count:posts.length};
        storedCommunity={...snapshot,library,posts};
        loadLiveCommunity(library);
      }
    }
    const status=storedCommunity?'':'<section class="community-surface" aria-live="polite">'+
      (communityReadFailed==='auth'?'<p>Sign in to view '+h(H.communityLabel)+'.</p>'+H.settingsSignIn():
        communityReadFailed?'<p role="alert">'+h(communityReadFailed)+'</p>'+button('Try again','res-community-retry'):
          '<p'+(scope==='discovery'?' data-community-discovery-loading':'')+'>Loading '+h(H.communityLabel)+'…</p>')+'</section>';
    const view=H.renderLiveCommunity(path,q,storedCommunity,status,communityStorefronts,communityReadFailed);
    const id=q.get('detail');
    if(storedCommunity?.enabled && id)queueMicrotask(()=>{
      if(H.ctx.path===path && H.ctx.query.get('detail')===id)showDetail('community',id);
    });
    return view;
  }
  H.action('res-community-retry',()=>{communityReadFailed='';H.render();});
  if(hostedBrandHub)H.action('community-detail',el=>showDetail('community',el.dataset.id));
  H.afterRender(()=>{
    if(!hostedBrandHub)return;
    const inCommunity=communityRoute(H.ctx.path);
    const channel=inCommunity?H.channel():undefined;
    if(channel!==communityChannel){
      communityChannel=channel;
      clearTimeout(communityLibraryTimer);
      communityLibraryAll=undefined;
      H.resetLiveCommunityDraft?.();
      storedCommunity=null;
      communityRead=undefined;
      communityReadFailed='';
      storefrontRead=undefined;
      communityStorefronts=undefined;
    }
    if(!inCommunity)return;
    const path=H.ctx.path;
    if(path===communityPath+'/analytics')return;
    if(!localCommunity() && H.channel()==='amazon' && communityDiscovery(path) && !storefrontRead && !communityStorefronts && !communityReadFailed && storedCommunity?.enabled!==false){
      const read=H.settingsRequest('/api/reorder/amazon-setup?view=brand-hub');
      storefrontRead=read;
      const finish=value=>{
        if(storefrontRead!==read)return;
        communityStorefronts=value;
        if(communityDiscovery(H.ctx.path))H.render();
      };
      read.then(body=>finish({accounts:body.sellingAccounts||[]}),()=>finish({error:true}));
    }
    if(!storedCommunity && !communityRead && !communityReadFailed)loadLiveCommunity();
  });
  function watchCommunityLibrary(library){
    clearTimeout(communityLibraryTimer);
    if(!library || (library.day!==library.today && library.runs?.[0]?.status!=='running'))return;
    communityLibraryTimer=setTimeout(()=>{
      if(communityScope==='library' && storedCommunity?.library===library && !communityRead)loadLiveCommunity(library);
    },library.runs?.[0]?.status==='running'?4000:12000);
  }
  function loadLiveCommunity(backgroundLibrary){
    const query=new URLSearchParams(communityLibraryQuery);
    if(backgroundLibrary)query.set('date',backgroundLibrary.day);
    const url=communityRequestUrl()+(communityScope?'&scope='+communityScope:'')+
      (query.size?'&'+query:'');
    const read=(async()=>{
      if(localCommunity())return (await H.amazonEnvironment.community()).load();
      const response=(await window.takeInitialBrandRead?.(url))||await fetch(url,{credentials:'same-origin',cache:'no-store'});
      if(response.status===401)return null;
      if(!response.ok)throw new Error(H.loadError(H.communityLabel+' content'));
      return response.json();
    })();
    communityRead=read;
    read.then(body=>{
      if(communityRead!==read)return;
      communityRead=undefined;
      if(!body){storedCommunity=null;communityLibraryAll=undefined;communityReadFailed='auth';H.render();return;}
      if(body.sandbox)communityStorefronts={accounts:body.accounts};
      const updated={...body,posts:body.posts.map(post=>({
        sandbox:body.sandbox,hidden:!!post.amazon_hidden,visibility:body.reviewVisibility,asin:post.asin,
        id:String(post.id),title:post.title,name:post.title?.trim()||post.author?.trim()||'Untitled post',author:post.author,
        authorDisplayName:post.author_display_name,authorAvatarUrl:post.author_avatar_url,
        content:post.body,source:sourceName(post.source),url:post.source_url,imageUrl:post.image_url,
        platform:post.source==='amazon_review'?'Amazon':sourceName(post.source),postedAt:post.posted_at,rating:post.rating,
        productId:post.product_id,productTitle:post.product_title,productUrl:post.product_url,productImage:post.product_image,status:'Visible',
      }))};
      storedCommunity=updated;
      if(!updated.enabled)communityLibraryAll=undefined;
      else if(updated.library && !updated.library.platform){
        communityLibraryAll=updated.library.pageCount===1 && updated.library.count===updated.posts.length?updated:undefined;
      }else if(backgroundLibrary && communityLibraryAll && updated.library){
        const cached=communityLibraryAll.posts.filter(post=>post.platform===updated.library.platform);
        if(updated.library.count!==cached.length || updated.posts.some((post,index)=>post.id!==cached[index]?.id) ||
          JSON.stringify(updated.library.runs)!==JSON.stringify(communityLibraryAll.library.runs))communityLibraryAll=undefined;
      }
      if(backgroundLibrary && updated.enabled && updated.library){
        H.patchLiveCommunityLibrary(updated.posts,updated.library);
      }else H.render();
      watchCommunityLibrary(updated.library);
    }).catch(()=>{
      if(communityRead!==read)return;
      communityRead=undefined;
      if(backgroundLibrary){watchCommunityLibrary(backgroundLibrary);return;}
      communityReadFailed=H.loadError(H.communityLabel+' content');
      H.render();
    });
  }
  H.page(base+'community',(path,q)=>{
    if(hostedBrandHub)return liveCommunity(path,q);
    if(H.get('community-authorized',true)===false)return head('Community','Written authorization')+panel('Written authorization','<p>Send written authorization to Hommio. Your brand can manage collection after Hommio grants access.</p>');
    autoDetail('community',q);
    const rules=H.get('community-rule','Manually approved posts');
    const accountPanels=H.channel?.()==='amazon'?'':`<div class="grid-2">${officialAccounts()}${panel('Collection rules',kv('Non-official content',rules,defaultTag('community-rule','Example collection rule.')),button('Configure','res-rules'))}</div>`;
    return head('Community','Manage approved posts and the products they feature.','',catalogSearch('community','Unified post feed'))+`<div class="stack">${H.resourceOps?.communityConfig()||''}${accountPanels}${table('community','Unified post feed',[
      ['Post','The title or identifying text of the collected post.'],
      ['Original source','The original platform or source of the post.'],
      ['Product match','The catalog product linked to this post.'],
      ['Display status','Whether the post is currently visible in the consumer experience.'],
      ['Last updated','The most recent recorded update date for this post.']
    ],rows('community'),r=>[`<strong>${h(r.name)}</strong>`,h(r.source),h(find('products',r.product)?.name||'Needs review'),badge(r.status,r.status==='Visible'?'green':'neutral'),h(r.updated)],r=>[r.name,r.source,r.status].join(' '))}</div>`;
  });
  H.action('res-rules',()=>H.dialog('Collection rules',`<div class="res-form">${field('Non-official content',select('res-post-rule',['Manually approved posts','Approved tagged posts','Official account only'],H.get('community-rule','Manually approved posts')),defaultTag('community-rule','Example collection rule.'))}</div>`,button('Cancel','res-close')+button('Save rules','res-save-rule',{variant:'primary'})));
  H.action('res-save-rule',()=>{H.set('community-rule',val('res-post-rule'));H.close();H.render();H.toast('Collection rules saved');});


  const tierSeed=[{id:'member',level:'Member',display:'Coffee club',benefit:'Member-only releases'},{id:'regular',level:'Regular',display:'Regular',benefit:'Complimentary shipping'},{id:'insider',level:'Insider',display:'Insider',benefit:'Early access to seasonal coffees'}];
  function tierTag(item,keys){
    const original=tierSeed.find(t=>t.id===item.id);
    const fields=keys.filter(key=>original && same(original[key],item[key])).map(key=>({display:'display name',benefit:'benefit',level:'source level'}[key]));
    return fields.length?tag('Example loyalty '+fields.join(', ')+'.'):'';
  }
  const membershipRoute = base+'membership';
  const membershipTestAvailable = hostedBrandHub && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const membershipTestActive = () => membershipTestAvailable && H.channel()==='dtc' &&
    H.ctx.path===membershipRoute && H.ctx.query.get('mode')==='test';
  const membershipTestKey = 'hommio-toki-test';
  const membershipTestStorage = 'membership-local-test';
  const testTiers = [
    {id:'member', name:'Member', benefit:'Early access to new products'},
    {id:'vip', name:'VIP', benefit:'Free shipping'}
  ];
  const testCustomers = [
    {id:'guest', label:'Guest'},
    {id:'alex', label:'Alex Morgan (VIP)', tierId:'vip'},
    {id:'sam', label:'Sam Taylor (no level)'}
  ];
  const testMembership = () => H.get(membershipTestStorage, {connected:false, customer:'guest'});

  function membershipLevels(tiers, emptyMessage){
    return panel('Membership levels', tiers.length
      ? '<div class="table-scroll"><table class="data-table"><thead><tr>'+H.columnHeaders([
        ['Level','The name of the membership level.'],
        ['Benefit','The perk available to members at this level.']
      ])+'</tr></thead><tbody>'+
        tiers.map(({name,benefit})=>'<tr><th scope="row">'+h(name)+'</th><td>'+h(benefit)+'</td></tr>').join('')+'</tbody></table></div>'
      : '<p>'+h(emptyMessage)+'</p>', '', true);
  }

  function membershipTestPage(){
    const {connected,customer,completed={}} = testMembership();
    const intro=H.head({title:'Membership',desc:'Try connecting Toki and matching a sample Shopify customer.',
      back:H.backLink('Back to Membership',membershipRoute),
      actions:H.link('Test Toki coupons',base+'rewards?channel=dtc&mode=toki-test')});
    const provider = connected
      ? kv('Toki / Loyalty','Connected')+button('Disconnect Toki','membership-test-disconnect')+errorBox('membership-test-error')
      : '<form id="membership-test-connect" class="res-form">'+
        '<p id="membership-test-key-help">Use the test key <code>'+h(membershipTestKey)+'</code>.</p>'+
        field('Toki API key', input('membership-test-key','','password','required autocomplete="off" aria-describedby="membership-test-key-help membership-test-error"'))+
        errorBox('membership-test-error')+
        '<div class="toolbar">'+button('Use test key','membership-test-fill')+
        '<button class="btn primary" type="submit">Check connection</button></div></form>';
    const levels = membershipLevels(connected?testTiers:[], 'Connect with the test key to view levels and benefits.');
    const account = testCustomers.find(item=>item.id===customer);
    const match = testTiers.find(tier=>tier.id===account?.tierId);
    const preview = connected ? panel('Test card membership',
      '<div class="res-form">'+
      field('Test Shopify customer','<select id="membership-test-customer" data-change="membership-test-customer">'+
        testCustomers.map(({id,label})=>opt(id,customer,label)).join('')+'</select>')+
      '<div aria-live="polite">'+kv('Current level',match?.name || (customer==='guest'?'Guest':'No membership level'))+
        (match?kv('Benefit',match.benefit):'')+
        (customer==='guest'?'<p>Sign in to earn sample points.</p>':
          kv('Sample balance',((customer==='alex'?120:20)+(completed[customer]?10:0))+' pts')+
          (completed[customer]?'<p>Sample survey completed.</p>':button('Complete sample survey (+10 pts)','membership-test-earn')))+
        '</div></div>', '', true) : '';
    return intro+'<div class="stack"><p class="setup-reminder"><strong>Local test mode</strong> '+
      'Sample data for this browser. The Shopify store and customer sign-in are simulated.</p>'+
      panel('Toki connection',provider)+levels+preview+'</div>';
  }

  function saveMembershipTest(state, focus){
    try {
      H.set(membershipTestStorage,state,{requirePersistence:true});
    } catch {
      const customer = document.getElementById('membership-test-customer');
      if(customer)customer.value=testMembership().customer;
      error('membership-test-error','Enable browser storage to save Membership test data.');
      return;
    }
    H.render();
    document.querySelector(focus)?.focus({preventScroll:true});
  }

  document.addEventListener('submit', event=>{
    if(event.target.id!=='membership-test-connect'||!membershipTestActive())return;
    event.preventDefault();
    const key = document.getElementById('membership-test-key');
    if(key.value.trim()!==membershipTestKey){
      key.setAttribute('aria-invalid','true');
      return error('membership-test-error','Use the test key shown above.');
    }
    saveMembershipTest({connected:true,customer:'guest'}, '#membership-test-customer');
  });
  H.action('membership-test-fill',()=>{
    if(!membershipTestActive())return;
    const key = document.getElementById('membership-test-key');
    key.value = membershipTestKey;
    key.removeAttribute('aria-invalid');
    document.getElementById('membership-test-error').hidden=true;
    key.focus();
  });
  H.action('membership-test-disconnect',()=>{
    if(membershipTestActive())saveMembershipTest({connected:false,customer:'guest'}, '#membership-test-key');
  });
  H.action('membership-test-earn',()=>{
    const state=testMembership();
    if(!membershipTestActive()||!state.connected||!['alex','sam'].includes(state.customer)||state.completed?.[state.customer])return;
    saveMembershipTest({...state,completed:{...state.completed,[state.customer]:true}},'#membership-test-customer');
  });
  H.action('membership-test-customer',el=>{
    if(membershipTestActive()&&testCustomers.some(({id})=>id===el.value))
      saveMembershipTest({...testMembership(),customer:el.value}, '#membership-test-customer');
  });
  const membershipRequest = '/api/admin/integration-status?view=membership&channel=dtc';
  let membershipProviders, membershipError, checkingShopify, observedTiers, membershipDirectory;

  function membershipSettings(provider,label,variant){
    return H.link(label,'/brand/settings/integrations/'+provider,{provider,variant});
  }

  function liveMembershipSetup(provider,status){
    const name=provider==='shopify'?'Shopify':'Toki';
    if(checkingShopify)return '<p role="status">Checking Shopify authorization…</p>';
    const unverified=status!=='disconnected'&&status!=='refresh_required';
    const purpose=provider==='shopify'?'set up your Toki membership program':'sync membership levels and benefits';
    const content=unverified?'<p role="alert">'+H.providerText('Could not verify the '+name+' connection.')+'</p>'+
      button('Check again','res-membership-retry'):H.connectionGuide(provider,purpose,{
        title:status==='disconnected'?'Not connected':'Authorization expired',
        reconnect:status==='refresh_required',canWrite:window.brandAccount?.access?.canWriteConfig!==false});
    return '<section aria-label="Membership setup">'+content+'</section>';
  }

  function liveMembershipLevels(){
    if(membershipDirectory===null||(membershipDirectory===undefined&&observedTiers===null)){
      return panel('Membership levels','<p role="alert">'+H.loadError('membership levels')+'</p>',
        button('Try again','res-membership-retry'),true);
    }
    const tiers=membershipDirectory??(observedTiers||[]).map(name=>({name,benefits:[]}));
    if(!tiers.length){
      return window.brandAccount?.access?.canWriteConfig===false?
        H.guide('Ask your brand administrator to sync membership levels from Toki.'):
        H.guide('No membership levels have been synced yet.',membershipSettings('toki','Open Loyalty settings','primary'));
    }
    return '<section class="panel" aria-label="Membership levels"><div class="panel-body">'+
      '<div class="table-scroll"><table class="data-table membership-levels">'+
      '<thead><tr>'+H.columnHeaders([
        ['Level','The membership tier configured in the connected store.'],
        ['Benefits','The perks recorded for that tier in the loyalty program.']
      ])+'</tr></thead><tbody>'+
      tiers.map(({name,benefits})=>'<tr><th scope="row">'+h(name)+'</th><td>'+
        (benefits?.length?'<ul>'+benefits.map(label=>'<li>'+h(label)+'</li>').join('')+'</ul>':'—')+
        '</td></tr>').join('')+'</tbody></table></div></div></section>';
  }

  function liveMembership(){
    const shopify=membershipProviders?.shopify?.status, toki=membershipProviders?.toki?.status;
    const ready=shopify==='connected'&&toki==='connected';
    const intro=head('Membership','View the membership levels and benefits configured in your store.',
      ready?H.providerConnectedLink('Toki','/brand/settings/integrations/toki'):'');
    if(!membershipProviders) return intro+(membershipError
      ? '<p role="alert">'+h(membershipError)+'</p>'+button('Try again','res-membership-retry')
      : '<p id="membership-loading" role="status">Loading Membership…</p>');
    if(shopify!=='connected')return intro+liveMembershipSetup('shopify',shopify);
    const history=H.tokiCouponHistory('Previous Shopify coupons');
    if(!ready)return intro+liveMembershipSetup('toki',toki)+(toki==='refresh_required'?history:'');
    return intro+liveMembershipLevels()+history;
  }
  H.action('res-membership-retry',()=>{membershipProviders=undefined;membershipError=undefined;H.render();});
  H.afterRender(({path})=>{
    if(!hostedBrandHub)return;
    if(path!==membershipRoute||membershipTestActive()){
      membershipProviders=undefined;membershipError=undefined;checkingShopify=false;
      return;
    }
    const loading=document.getElementById('membership-loading');
    if(!loading)return;
    void (async()=>{
      const early=window.takeInitialBrandRead?.(membershipRequest);
      const response=(early&&await early)||await fetch(membershipRequest,{credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw new Error(response.status===401?'Sign in to view Membership.':H.loadError('membership connections'));
      const result=await response.json();
      if(!loading.isConnected)return;
      const providers=result.providers;
      const toki=providers.toki?.status;
      if(['connected','disconnected','refresh_required'].includes(toki))H.setTokiBinding(toki!=='disconnected');
      observedTiers=result.observedTiers;
      membershipDirectory=result.membershipLevels;
      membershipProviders=providers;
      checkingShopify=providers.shopify?.status==='unknown'&&Boolean(providers.shopify.shop);
      H.render();
      if(!checkingShopify)return;
      try {
        const checked=await fetch('/api/admin/integration-status?provider=shopify&channel=dtc',{credentials:'same-origin',cache:'no-store'});
        if(checked.ok)providers.shopify=(await checked.json()).providers.shopify;
      } catch { /* Keep the unverified state so the operator can retry. */ }
      if(membershipProviders===providers){checkingShopify=false;H.render();}
    })().catch(err=>{if(loading.isConnected){membershipError=err.message;H.render();}});
  });
  H.page(base+'membership',()=>{
    if(hostedBrandHub)return membershipTestActive()?membershipTestPage():liveMembership();
    if(!conn('shopify'))return head('Membership','Connect Shopify to identify cardholders before matching loyalty tiers.',connectLink('shopify','Connect Shopify'));
    const toki=conn('toki'), tiers=H.get('membership-tiers',[]), synced=H.get('membership-sync','');
    const status=panel('Integration status',kv('Toki / Loyalty',toki?'Deep loyalty connected':'Deep loyalty required',tag('Simulated loyalty integration status.')),connectLink('toki',toki?'Manage connection':'Connect loyalty'));
    if(!toki || !tiers.length) return head('Membership','Map synced loyalty levels to benefits shown on household cards.')+`<div class="stack">${status}${toki?(H.resourceOps?.wallet()||''):''}${panel('Membership levels',`<p>${toki?'Sync levels from your connected sample loyalty account.':'Connect a loyalty account to sync its levels and map benefits.'}</p>`,toki?button('Sync membership levels','res-tier-sync',{variant:'primary'}):'')}</div>`;
    return H.head({title:'Membership',desc:'Map synced loyalty levels to benefits shown on household cards.',
      preview:{action:'res-tier-preview'},actions:H.actionMenu({name:'membership mapping',showSingle:true},button('Save mapping','res-tier-save',{variant:'primary'}))})+`<div class="stack">${status}${toki?(H.resourceOps?.wallet()||''):''}${panel('Membership levels',kv('Last sync',synced),button('Sync levels','res-tier-sync'))}${panel('Level & benefits mapping',`<div class="table-scroll" role="region" tabindex="0" aria-label="Membership levels"><table class="data-table"><thead><tr>${H.columnHeaders([
      ['Source level','The membership tier name from the loyalty provider.'],
      ['Consumer display name','The tier name shown to cardholders.'],
      ['Benefit','The description of the membership perk shown to cardholders.']
    ])}</tr></thead><tbody>${tiers.map(t=>`<tr><td>${h(t.level)} ${tierTag(t,['level'])}</td><td data-res-tier-cell>${input('res-tier-name-'+t.id,t.display,'text',`aria-label="${h(t.level)} display name"`)} ${tierTag(t,['display'])}</td><td data-res-tier-cell>${input('res-tier-benefit-'+t.id,t.benefit,'text',`aria-label="${h(t.level)} benefit"`)} ${tierTag(t,['benefit'])}</td></tr>`).join('')}</tbody></table></div>`)}${errorBox('res-tier-error')}</div>`;
  });
  H.action('res-tier-sync',()=>{
    if(!conn('toki'))return;
    const previous=H.get('membership-tiers',[]);
    const drafts=[...document.querySelectorAll('[data-res-tier-cell] input,#ops-wallet-settings input')].map(el=>[el.id,el.value]);
    const walletOpen=document.getElementById('ops-wallet-settings')?.open;
    H.set('membership-tiers',tierSeed.map(t=>previous.find(p=>p.id===t.id)||t));
    H.set('membership-sync',stamp());
    H.render();
    for(const [id,value] of drafts){const field=document.getElementById(id);if(field)field.value=value;}
    if(walletOpen)document.getElementById('ops-wallet-settings').open=true;
    H.toast(tierSeed.length+' membership levels synced');
  });
  const tierDraft=()=>H.get('membership-tiers',[]).map(t=>({...t,display:val('res-tier-name-'+t.id),benefit:val('res-tier-benefit-'+t.id)}));
  H.action('res-tier-preview',()=>H.openExperiencePreview({label:'Membership mapping · Browser sample',document:
    '<h1>Membership</h1>'+tierDraft().map(t=>'<article><strong>'+h(t.display)+'</strong><p>'+h(t.benefit)+'</p></article>').join('')}));
  H.action('res-tier-save',()=>{if(!conn('toki'))return;const data=tierDraft();if(data.some(t=>!t.display||!t.benefit))return error('res-tier-error','Enter a display name and a benefit for each level.');if(H.resourceOps?.saveWallet && !H.resourceOps.saveWallet(true))return;H.set('membership-tiers',data);H.render();H.toast('Membership mapping saved');});

})();
