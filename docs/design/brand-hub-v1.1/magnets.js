(() => {
  'use strict';
  const H = window.Hub;
  const time = window.WorkspaceTime;
  const { h } = H;
  const ordersPath = '/brand/orders';
  const liveFulfillment = new URL(document.baseURI).pathname === '/brand-ui-assets/';
  const audienceSample = liveFulfillment ? window.createAudienceSample(H) : null;
  let audienceSampleReady = false;
  let fulfillmentReady = !liveFulfillment;
  let fulfillmentError = '';
  let fulfillmentPending = false;
  const batchesPath = '/brand/magnets/batches';
  const batchDetailPath = id=>batchesPath+'/'+encodeURIComponent(id);
  const batchConfigurationPath = id=>batchDetailPath(id)+'?tab=Experience&edit=1';
  const bulkPath = batchesPath+'/configure';
  const campaignsPath = '/brand/magnets/campaigns';
  const defaultCreativePath = campaignsPath+'/default';
  const maxBannerPositions = 5;
  const campaignPriorities = Array.from({length:maxBannerPositions},(_,index)=>index+1);
  const validCampaignPriority = value=>campaignPriorities.includes(Number(value));
  const campaignPriorityError = 'Choose a priority from 1 to '+maxBannerPositions+'.';
  const previewPath = '/brand/magnets/preview';
  const sampleDay = '2026-12-02';
  const fields = {
    product: ['Product Recommendation', 'products'],
    screen: ['First Screen', null],
    utility: ['Utility', 'surveys'],
    belonging: ['Belonging', 'community'],
    points: ['Points', 'points'],
    rewards: ['Coupons', 'rewards']
  };
  const keys = Object.keys(fields);
  const roastery = {recipientName:'Fieldwork Coffee · Roastery', formattedAddress:'18 Alder Street, Portland, OR 97214'};
  const bothProofSides = ['front','back'];
  const orders = [
    {id:'ORD-1048',template:'Daily ritual magnet',quantity:2400,date:'2026-11-24',status:'Delivered',batch:'BAT-024',delivery:'2026-12-01',unit:2.4,shippingAddress:roastery,proofSides:bothProofSides},
    {id:'ORD-1047',template:'Brew guide magnet',quantity:1200,date:'2026-11-19',status:'In transit',batch:'BAT-023',delivery:'2026-12-04',unit:2.2,shippingAddress:roastery,proofSides:bothProofSides},
    {id:'ORD-1046',template:'Roaster’s edition',quantity:800,date:'2026-11-15',status:'Processing',batch:'',delivery:'2026-12-12',unit:2.6,shippingAddress:roastery,proofSides:[]},
    {id:'ORD-1045',template:'Café counter magnet',quantity:600,date:'2026-10-28',status:'Delivered',batch:'BAT-022',delivery:'2026-11-07',unit:2.1,shippingAddress:roastery,proofSides:bothProofSides},
    {id:'ORD-1040',template:'Roastery original',quantity:4000,date:'2026-08-02',status:'Delivered',batch:'BAT-021',delivery:'2026-08-14',unit:2.25,shippingAddress:roastery,proofSides:bothProofSides}
  ];
  const amazon = H.channel?.()==='amazon';
  if (amazon) {
    orders.splice(0,orders.length,
      {id:'AMZ-1048',template:'Roaster reorder magnet',quantity:1500,date:'2026-11-24',status:'Delivered',batch:'AMZ-BAT-024',delivery:'2026-12-01',unit:2.4,shippingAddress:roastery,proofSides:bothProofSides},
      {id:'AMZ-1047',template:'Brew guide magnet',quantity:900,date:'2026-11-19',status:'In transit',batch:'AMZ-BAT-023',delivery:'2026-12-04',unit:2.2,shippingAddress:roastery,proofSides:bothProofSides},
      {id:'AMZ-1046',template:'Holiday edition',quantity:600,date:'2026-11-15',status:'Processing',batch:'',delivery:'2026-12-12',unit:2.6,shippingAddress:roastery,proofSides:[]});
  }
  const stages = ['Design In Progress','Awaiting Design Approval','Design Approved','Production','Quality Check','Ready To Ship','Shipped','Delivered','Completed'];
  const stageByNumber = {'1048':7,'1047':6,'1046':1,'1045':7,'1040':8};
  const currentStage = order=>order.live ? stages.indexOf(order.stage) : stageByNumber[order.id.split('-').at(-1)];
  const batchRange = order=>batchesPath+'?order='+encodeURIComponent(order.id);
  const pendingChannelLabel = 'Channel not registered';
  function shippingAddressLine(address) {
    if (!address) return '';
    return address.formattedAddress || [address.street, address.addressLine2, address.city,
      address.state, address.postalCode, address.country].filter(Boolean).join(', ');
  }
  const legacyOrders = H.live ? [] : orders.filter(order => order.batch);
  const attrs = H.live ? {} : {
    ritual: ['Coffee ritual', ['Morning brewer','Afternoon brewer','Weekend brewer'], 'Hommio'],
    activity: ['Tap activity', ['Returning','First tap'], 'Hommio'],
    engagement: ['Email engagement', ['Subscriber','Engaged','Dormant'], 'Klaviyo'],
    city: ['City',['Austin','Portland','Seattle'],'Hommio'],
    shopping_ingredient: ['Shopping list ingredient',['Oat milk','Coffee','Cinnamon'],'Hommio'],
    fridge_zone: ['Fridge zone',['Top shelf','Middle shelf','Door'],'Hommio'],
    klaviyo_opened_email: ['Opened email',['Yes','No'],'Klaviyo'],
    membership_tier: ['Membership tier', ['Member','Regular','Insider'], 'Toki / Loyalty']
  };
  const provider = {'Toki / Loyalty':'toki',Klaviyo:'klaviyo'};
  // Keep V1.1 drafts that stored the shorter tier key readable without listing the dimension twice.
  Object.defineProperty(attrs,'tier',{value:attrs.membership_tier});
  function available(key) {
    const source=provider[attrs[key]?.[2]];
    if(!attrs[key])return false;
    if(!source)return true;
    if(amazon)return false;
    if(source==='toki')return !!(H.connected?.('toki') && H.connected?.('shopify'));
    return H.connected?H.connected(source):source==='klaviyo';
  }
  H.audienceAttributes=()=>Object.entries(attrs).filter(([key])=>available(key)).map(([key,[label,values,source]])=>({key,label,values:[...values],source}));
  const condition = (attr='ritual',val=attrs[attr][1][0])=>({attr,op:'is',val});
  const households = [];

  for (const [bi,order] of legacyOrders.entries()) {
    const batch=order.batch;
    for (let j=0; j<order.quantity; j++) {
      const n = households.length+1;
      households.push({id:'HH-'+String(n).padStart(5,'0'), card:'CARD-'+String(n).padStart(5,'0'),batch,
        ritual: attrs.ritual[1][(j+bi)%3], activity:attrs.activity[1][j%5===0?1:0],
        engagement:attrs.engagement[1][Math.floor(j/3)%3], klaviyo_opened_email:attrs.klaviyo_opened_email[1][j%2],
        membership_tier:j%4===3?null:attrs.membership_tier[1][Math.floor(j/4)%3],
        city:attrs.city[1][j%3],shopping_ingredient:attrs.shopping_ingredient[1][Math.floor(j/4)%3],
        fridge_zone:attrs.fridge_zone[1][j%3]});
    }
  }
  let defaultCapacity=1000;
  // The manifest is generated once. A serial belongs to one physical card and one box.
  const boxesByOrder=new Map(), serials=new Map();
  // Previously shared links and card searches may still contain the original BOX- prefix.
  const normalizeBatchSearch = value => (H.live || liveFulfillment) ? value.trim().toUpperCase() : value.trim().toUpperCase().replace(/^(AMZ-)?BOX(?=-|$)/, '$1BATCH');
  for(const order of orders) {
    const cards=households.filter(card=>card.batch===order.batch);
    const boxes=[];
    for(let start=0;start<cards.length;){
      const capacity=boxes.length===1?800:defaultCapacity;
      const orderNumber=order.id.split('-').at(-1);
      const box={id:(amazon?'AMZ-':'')+'BATCH-'+orderNumber+'-'+String(boxes.length+1).padStart(2,'0'),order,capacity,serials:[]};
      for(const card of cards.slice(start,start+capacity)) {
        card.sn=(amazon?'AMZ-SN-':'SN-')+card.card.slice(5);
        card.batch=box.id;
        box.serials.push(card.sn);
        serials.set(card.sn,box);
      }
      boxes.push(box);
      start+=capacity;
    }
    boxesByOrder.set(order.id,boxes);
  }
  const boxes = Array.from(boxesByOrder.values()).flat();
  const ordersByBatch = Object.fromEntries(boxes.map(box => [box.id, {
    ...box.order, batch:box.id, quantity:box.quantity ?? box.serials.length
  }]));
  const batchIds = boxes.map(box => box.id);
  const legacyIdFor = Object.fromEntries(H.live ? [] : boxes.map(box => [box.id,box.order.batch]));
  function loadFulfillment(data, batches){
    const orderStatus = value => String(value ?? '').replaceAll('_',' ').replace(/\b\w/g, char=>char.toUpperCase());
    const intake = data.orders.map(order=>({
      ...order, live:true, template:(order.demo && order.modules?.[0]) || order.template || order.modules?.[0] || 'Magnet order',
      stage:orderStatus(order.stage), status:orderStatus(order.stage), date:time.displayDay(order.demo?.createdAt || order.createdAt),
      delivery:order.demo?.shipment.estimatedEnd,
      shippingAddress:order.shipping ? {formattedAddress:order.shipping,recipientName:order.demo?.recipientName} : null,
    }));
    orders.splice(0,orders.length,...intake);
    legacyOrders.splice(0);
    households.splice(0);
    boxesByOrder.clear();
    serials.clear();
    boxes.splice(0);
    batchIds.splice(0);
    Object.keys(ordersByBatch).forEach(id=>delete ordersByBatch[id]);
    Object.keys(legacyIdFor).forEach(id=>delete legacyIdFor[id]);
    defaultCapacity=batches.defaultCapacity;
    const byOrder=new Map(intake.map(order=>[order.id,order]));
    for(const group of batches.orders){
      const order=byOrder.get(group.id);
      if(!order || order.channelRegistrationPending)continue;
      const metadata=new Map((order.demo?.boxes || []).map(box=>[box.id,box]));
      const associated=group.boxes.map(box=>({ ...box,order,serials:box.sns,
        code:box.boxCode || metadata.get(box.id)?.code,createdAt:metadata.get(box.id)?.createdAt }));
      boxesByOrder.set(order.id,associated);
      for(const box of associated){
        boxes.push(box);
        batchIds.push(box.id);
        ordersByBatch[box.id]={...order,batch:box.id,boxCode:box.code,boxCreatedAt:box.createdAt,
          quantity:box.serials.length,expected:box.expectedQuantity??(associated.length===1?order.quantity:null)};
        for(const sn of box.serials){
          households.push({id:sn,sn,card:sn,batch:box.id,live:true});
          serials.set(sn.trim().toUpperCase(),box);
        }
      }
    }
    attrs.batch=['Batch',batchIds,'Hommio'];
  }
  const sourceWait=()=>'<div id="mx-fulfillment-status" aria-live="polite">'+(fulfillmentError
    ? '<p role="alert">'+h(fulfillmentError)+'</p>'+btn('Try again','mx-retry-fulfillment')+H.link('Sign in','/login')
    : '<p>Loading order and batch records…</p>')+'</div>';
  H.action('mx-retry-fulfillment',()=>{fulfillmentError='';H.render();});
  H.afterRender(()=>{
    if(!document.getElementById('mx-fulfillment-status')||fulfillmentError||fulfillmentPending)return;
    const channel=H.channel();
    const read=async resource=>{
      const url='/api/admin/'+resource+'?channel='+encodeURIComponent(channel);
      let response;
      try {
        response=(await window.takeInitialBrandRead?.(url)) ||
          await fetch(url,{credentials:'same-origin',cache:'no-store'});
        if(response.ok)return await response.json();
      } catch {}
      throw new Error(response?.status===401?'Sign in to view order and batch records.':H.loadError(resource));
    };
    const isCurrent=()=>H.channel()===channel && document.getElementById('mx-fulfillment-status');
    fulfillmentPending=true;
    Promise.all([read('orders'),read('batches')]).then(([orders,batches])=>{
      fulfillmentPending=false;
      if(!isCurrent())return;
      loadFulfillment(orders,batches);
      fulfillmentReady=true;
      H.render();
    }).catch(error=>{
      fulfillmentPending=false;
      if(!isCurrent())return;
      fulfillmentError=error.message;
      H.render();
    });
  });

  if (H.live) attrs.batch = ['Batch',batchIds,'Hommio'];
  const money = (amount,currency)=>Number.isFinite(amount)&&/^[a-z]{3}$/i.test(currency||'')
    ? amount.toLocaleString('en-US',{style:'currency',currency}) : 'Not recorded';
  const number = n=>Number(n).toLocaleString('en-US');
  const date = str=>str ? new Date(str+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}) : '—';
  const clone = v=>JSON.parse(JSON.stringify(v));
  const campaignResources = type => H.resources?.(type,{localSample:!liveFulfillment});
  const rowFor = (type,id) => campaignResources(type)?.find(r=>r.id===id);
  const productIds = value=>Array.isArray(value)?value:value?[value]:[];
  const offerKind = value=>value?.kind==='store_promotion'?'store_promotion':'coupon';
  const resourceType = (key,value)=>key==='rewards' && offerKind(value)==='store_promotion'?'promotions':fields[key]?.[1];
  const resourceId = value=>value && typeof value==='object'?value.id:value;
  const asOffer = (kind,id)=>kind==='store_promotion'?{kind,id}:id;
  const offerOptions = (kind,day)=>H.campaignOffers?.(kind,day) || H.resources?.(kind==='store_promotion'?'promotions':'rewards') || [];
  const effectiveDay = c=>c?.start>sampleDay?c.start:sampleDay;
  const firstFor = type => campaignResources(type)?.[0]?.id || '';
  // Keep the sample's original references when an import changes the catalog order.
  const sampleRefs = H.get('mx.seed.references', null) || Object.fromEntries(
    Object.values(fields).filter(([,type])=>type).map(([,type])=>[type,firstFor(type)]));
  H.set('mx.seed.references', sampleRefs);
  function usable(key,id,day=sampleDay) {
    if(key==='screen') return !!id?.trim();
    if(key==='product' && Array.isArray(id))return id.length>0 && id.every(item=>usable(key,item,day));
    const type=resourceType(key,id), row=rowFor(type,resourceId(id));
    if(!row) return false;
    if(key==='rewards'){
      const inSource=offerOptions(offerKind(id),day).some(item=>item.id===row.id);
      return inSource && row.enabled!==false && (row.inventory==null||row.inventory>0) &&
        (!row.starts||time.day(row.starts)<=day) && (!row.expires||time.day(row.expires)>=day);
    }
    if(type==='surveys') return H.surveyIsActive ? H.surveyIsActive(row) : !row.status || row.status==='Active';
    if(type==='community') return !row.status || row.status==='Visible';
    if(type==='points') return row.enabled!==false;
    return !Object.hasOwn(row,'url') || Boolean(row.url);
  }
  const defaultExperience = (id) => Object.fromEntries(keys.map(k=>[
    k, k==='screen' ? (id==='BAT-024'?'Make your morning ritual.':'Find your next great cup.') : sampleRefs[fields[k][1]]
  ]));
  function currentExperience(record) {
    const {v,history,...current}=record;
    return current;
  }
  function batchState(record) {
    return {...currentExperience(record),published:typeof record.published==='boolean'?record.published:Number(record.v)>0};
  }
  function batch(id) {
    const legacy = legacyIdFor[id];
    const saved = H.get('mx.batch.'+id,null);
    if (saved) return batchState(saved);
    const shared = legacy && H.get('mx.batch.'+legacy,null);
    if (shared) return batchState(clone(shared));
    return {published:!(legacy || id).endsWith('BAT-023'),values:defaultExperience(legacy || id),updated:'2026-11-30'};
  }
  const newCampaign = id=>({id,name:'',description:'',start:sampleDay,end:'2026-12-31',priority:3,logic:'AND',
    conditions:[condition()],overrides:{},status:'Draft',updated:sampleDay});
  const defaultBannerAction = 'Shop now';
  const bannerActionLabel = value => typeof value==='string' && value.trim()
    ? value.trim().slice(0,80) : defaultBannerAction;
  function seedCampaigns() {
    const morning = {...newCampaign('CMP-012'),name:'Morning ritual',description:'A morning brew for households that tap early.',
      priority:2,start:'2026-11-20',status:'Active',overrides:{screen:'Good morning, coffee lover.',product:sampleRefs.products},
      bannerUrl:'https://fieldwork.example/products/daybreak-blend',updated:'2026-11-30'};
    const weekend = {...newCampaign('CMP-011'),name:'Weekend coffee club',priority:4,conditions:[condition('ritual','Weekend brewer')],
      start:'2026-12-12',end:'2026-12-27',status:'Scheduled',overrides:{rewards:sampleRefs.rewards}};
    const winter = {...newCampaign('CMP-010'),name:'Winter welcome',priority:5,conditions:[condition('activity','First tap')],overrides:{screen:'A warm welcome.'}};
    return [morning,weekend,winter];
  }
  const liveCampaign = {data:null, error:'', listPublishError:'', pending:false, options:null, optionsError:'', loadingOptions:false, writing:false, drafts:new Map()};
  const campaignEndpoint = '/api/admin/campaigns';
  function bannerErrorMessage(message){
    if(typeof message!=='string'||!message)return H.loadError('banners');
    return message.replace(/\bcampaign(s)?\b/gi,(word,plural)=>
      (word[0]==='C'?'Banner':'banner')+(plural?'s':''));
  }
  const sandboxProduct=id=>typeof id==='string'&&id.startsWith('sandbox:');
  const sandboxBanner=c=>Boolean(c?.sandboxBanner||sandboxProduct(c?.productId));
  const localCreation=()=>H.channel()==='amazon'&&H.ctx.path===campaignsPath+'/new'&&
    !H.ctx.query.has('copy')&&H.ctx.query.get('preview')!=='local'&&Boolean(H.amazonEnvironment?.active());
  async function campaignRead(path='', body, query={}, signal) {
    if(path==='/banner-products'&&H.amazonEnvironment?.active())return {products:await H.readSandboxBannerProducts()};
    if(body!==undefined && path!=='/audience/preview' &&
        (H.amazonEnvironment?.active()||H.ctx.path===campaignsPath+'/new'&&sandboxBanner(liveCampaign.drafts.get('new')) ||
         sandboxProduct(body.data?.banner?.productId)||sandboxProduct(body.candidate?.banner?.productId))){
      throw Error('Sandbox banners cannot be sent to the live workspace.');
    }
    const url=campaignEndpoint+path+'?'+new URLSearchParams({view:'live',channel:H.channel(),...query});
    const initial=body===undefined && (!path||path==='/default-banner' ? window.takeInitialBrandRead?.(url) : window.takeInitialAudienceRead?.(url));
    const response=initial && await initial || await fetch(url,{
      credentials:'same-origin',cache:'no-store',signal,
      ...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json',...H.setup?.headers('publish')},body:JSON.stringify(body)})
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw Object.assign(new Error(response.status===401?'Sign in to view banners.':(path==='/klaviyo'||data.code==='klaviyo_required')&&data.error?data.error:bannerErrorMessage(data.error)),{
      status:response.status,code:data.code,publishingStatus:data.status,audienceGroupId:data.audienceGroupId
    });
    return data;
  }
  const campaignCountLabel = count=>count==null?'—':number(count);
  const priorityView=()=>H.ctx.path===campaignsPath&&H.ctx.query.get('manage')==='priority'&&canWriteBannerConfig();
  const hasCampaignData=id=>liveCampaign.data&&(!liveCampaign.data.priorityOnly||priorityView())&&
    (!liveCampaign.data.detailId||liveCampaign.data.detailId===id);
  async function readLiveCampaigns(id='') {
    liveCampaign.pending=true;
    try {
      const bannerList=!id&&H.ctx.path===campaignsPath;
      const priorityOnly=bannerList&&priorityView();
      const basic=id&&H.ctx.query.get('edit')==='1'&&!H.ctx.query.has('step');
      const data=await campaignRead('',undefined,id?{id,...(basic&&{scope:'basic'})}:
        bannerList?{scope:priorityOnly?'priority':'banner-list'}:{});
      data.priorityOnly=priorityOnly;
      if(id)data.detailId=id;
      data.bannerList=bannerList;
      for(const row of data.campaigns||[]){
        clearBannerCoupons(row);
        clearBannerCoupons(row.draft);
      }
      liveCampaign.data=data;liveCampaign.error='';
      if(priorityOnly)return;
      const opened=data.detailId&&data.campaigns[0];
      if(opened&&(opened.audienceVersion==='sn-v1'||opened.draft?.audienceVersion==='sn-v1'))return;
      void campaignRead('/counts').then(result=>{
        if(liveCampaign.data===data){
          data.counts=result.counts;
          if(H.ctx.path===campaignsPath){
            for(const cell of document.querySelectorAll('[data-campaign-count]')){
              cell.textContent=campaignCountLabel(data.counts?.[cell.dataset.campaignCount]);
            }
          } else if(onCampaign()&&ui.manage)H.render();
        }
      }).catch(()=>{});
    }
    catch(error){liveCampaign.error=error.status===409?'This banner changed. Reload to see your banners.':error.message.startsWith('Sign in')?error.message:H.loadError(id?'this banner':'banners');}
    finally {liveCampaign.pending=false;}
  }
  H.afterRender(()=>{
    if(!liveFulfillment)return;
    if(H.ctx.path!==campaignsPath)liveCampaign.publishedId=undefined;
    loadBannerProduct();
    const conflict=ui.audienceNameConflict;
    if(conflict?.focus&&conflict.campaignId===ui.cKey&&ui.step===1){
      const input=document.querySelector('[data-input="ab-name"][data-id="'+CSS.escape(conflict.groupId)+'"]');
      if(input&&!input.readOnly){input.focus();conflict.focus=false;}
    }
    const load=document.querySelector('[data-mx-campaign-load]');
    if(load&&!liveCampaign.pending&&!liveCampaign.error)void readLiveCampaigns(load.dataset.mxCampaignLoad).then(()=>H.render());
    if(document.querySelector('[data-mx-campaign-options]')&&!liveCampaign.loadingOptions&&!liveCampaign.optionsError) {
      liveCampaign.loadingOptions=true;
      void campaignRead('/editor').then(data=>{liveCampaign.options=data;})
        .catch(error=>{liveCampaign.optionsError=error.message;})
        .finally(()=>{liveCampaign.loadingOptions=false;H.render();});
    }
  });
  H.action('mx-campaign-retry',()=>{liveCampaign.error='';liveCampaign.optionsError='';H.render();});
  function liveLoading(kind,id='') {
    const options=kind==='options', error=options?liveCampaign.optionsError:liveCampaign.error;
    return '<div data-mx-campaign-'+kind+'="'+h(id)+'" aria-live="polite">'+(error
      ? '<p role="alert">'+h(error)+'</p>'+btn('Try again','mx-campaign-retry')
      : '<p>Loading '+(options?'banner resources':'banners')+'…</p>')+'</div>';
  }
  function scheduleFields(startsAt,endsAt) {
    const start=time.displayInput(startsAt), end=time.displayInput(endsAt);
    return {start:start.slice(0,10),startTime:start.slice(11),end:end.slice(0,10),endTime:end.slice(11),
      startInstant:startsAt,endInstant:endsAt,scheduleZone:time.displayZone()};
  }
  // Old server drafts and browser sessions can still contain a retired Banner offer.
  function clearBannerCoupons(value){
    for(const group of value?.audienceGroups||[]){
      if(!group.experience)continue;
      delete group.experience.couponId;
      delete group.experience.couponTitle;
      delete group.experience.couponCaption;
    }
    return value;
  }
  function campaignEditorFields(fields) {
    const configuredBanner=fields.banner;
    const type=configuredBanner?.destinationType||(configuredBanner?.url?'activity':'product');
    const bannerDetails=configuredBanner && {
      type, target:type==='activity'?configuredBanner.url?.trim():configuredBanner.productId,
      detail:configuredBanner.detail, detailCaption:configuredBanner.detailCaption,
    };
    return {...(fields.ai&&{ai:fields.ai,productTitle:fields.banner?.productTitle||fields.ai.productTitle}),name:fields.name||'',description:fields.description||'',...scheduleFields(fields.startsAt,fields.endsAt),
      priority:fields.priority??3,logic:'AND',overrides:{},
      audienceMode:fields.audienceMode??(fields.audienceGroups?'groups':fields.audience?.length?'conditions':'all'),
      audienceVersion:fields.audienceVersion, audienceGroups:fields.audienceGroups||null,audienceSummary:fields.audienceSummary||null,
      conditions:(fields.audience||[]).map(rule=>({attr:rule.kind==='batch'?'batch':rule.dimensionKey,op:'is',val:rule.kind==='batch'?rule.boxId:rule.value})),
      bannerCta:bannerActionLabel(configuredBanner?.ctaLabel),bannerDetails,
      bannerArtwork:configuredBanner?.imageUrl||'',bannerAlt:configuredBanner?.alt||'',bannerUrl:configuredBanner?.url||'',bannerBackground:configuredBanner?.background||'',
      destinationType:type,productId:configuredBanner?.productId||'',surveyReward:H.channel()!=='amazon'&&fields.surveyReward?.surveyId&&fields.surveyReward?.couponId?fields.surveyReward:null};
  }
  function liveCampaignStatus(row) {
    if(row.status==='draft')return 'Draft';
    if(row.status==='ended'||Date.parse(row.endsAt)<Date.now())return 'Ended';
    if(row.status==='paused')return 'Paused';
    return Date.parse(row.startsAt)>Date.now()?'Scheduled':'Active';
  }
  H.campaignDisplayStatus=liveCampaignStatus;
  function liveCampaignRow(row) {
    const block=row.blocks.find(b=>b.block_type==='hero'||b.block_type==='banner')?.payload;
    const fields={...row,banner:block&&{...block,url:block.url||block.targetUrl},surveyReward:row.blocks.find(b=>b.block_type==='survey_coupon_reward')?.payload};
    const savedDraft=row.draft&&Object.hasOwn(row.draft,'audienceMode')?row.draft:null;
    return {...campaignEditorFields(row.status==='draft'&&savedDraft?{...fields,...savedDraft}:fields),
      id:row.id,sourceRestricted:row.sourceRestricted,updatedAt:row.updatedAt,status:liveCampaignStatus(row),revision:row.revision,savedDraft,bannerThumbnails:row.bannerThumbnails,
      matchCount:liveCampaign.data.counts?.[row.id],updated:time.displayDay(row.updatedAt)};
  }
  const campaigns = () => {
    if(!liveFulfillment)return H.get('mx.campaigns',seedCampaigns()).map(currentExperience);
    const rows=(liveCampaign.data?.campaigns||[]).map(liveCampaignRow);
    return [...rows,...Object.values(audienceSample.drafts()).filter(row=>row.localOnly)];
  };
  H.publicationCampaigns = () => ({rows:hasCampaignData()?campaigns():null,status:liveLoading('load'),error:liveCampaign.error});
  function seedNameScope(c) {
    return !liveFulfillment && !c.userNamed && seedCampaigns().some(s=>s.id===c.id && s.name===c.name)
      ? 'This banner name belongs to a sample banner.' : '';
  }
  const mock=scope=>scope && H.mockTag ? H.mockTag(scope) : '';
  function resourceScope(values) {
    const labels=Object.entries(values).filter(([k,id])=>{
      const type=resourceType(k,id);
      const ids=k==='product'?productIds(id):[resourceId(id)];
      return type && ids.some(item=>{const row=rowFor(type,item);return row && H.resourceMockScope?.(type,row,['name'])});
    }).map(([k])=>fields[k][0]);
    return labels.length ? 'Seeded resource names in '+labels.join(', ')+'.' : '';
  }
  const listScope={
    orders:'The purchase and fulfillment records in this order list are sample records.',
    batches:'Batch IDs, order assignments, quantities and delivery statuses come from sample fulfillment records. Experience publishing reflects local actions.',
    campaigns:'Sample banners share this list with your saved banners. Audience counts and last-updated dates use the sample household snapshot.'
  };
  const campaign = id=>campaigns().find(c=>c.id===id);
  const interpret = (p,r) => {
    const value=p[r.attr==='tier'?'membership_tier':r.attr];
    return value!=null && (r.op==='is'?value===r.val:value!==r.val);
  };
  const canMatch = c => c.conditions.length>0 && c.conditions.every(r=>attrs[r.attr] && available(r.attr));
  const testsProfile = (p,c) => c.conditions[c.logic==='OR'?'some':'every'](r=>interpret(p,r));
  const matches = (p,c) => canMatch(c) && testsProfile(p,c);
  const audience = c => canMatch(c)?households.filter(p=>testsProfile(p,c)):[];
  // Old drafts stored dates only. They continue to cover their full calendar days.
  const sampleTime=sampleDay+'T12:00';
  const edge = (c,key)=>c[key]?c[key]+'T'+(c[key+'Time']||(key==='start'?'00:00':'23:59')):'';
  const edgeInstant = (c,key)=>time.displayInstant(edge(c,key),c[key+'Instant']);
  const inWindow = (c,at)=>edge(c,'start')<=at && at<=edge(c,'end');
  const stamp = value=>time.formatDisplay(value)||'—';
  const windowStatus = c=>edge(c,'end')<sampleTime?'Ended':edge(c,'start')>sampleTime?'Scheduled':'Active';
  const campaignInPeriod = (c,at) => ['Active','Scheduled'].includes(c.status) && inWindow(c,at);
  function resolveCampaign(profile,candidates) {
    const hits=candidates.filter(c=>matches(profile,c)).sort((a,b)=>+a.priority- +b.priority);
    const tie=hits.length>1 && +hits[0].priority===+hits[1].priority;
    return {hits,tie,winner:tie?null:hits[0]||null};
  }
  H.winningCampaignForSn=sn=>{
    const profile=households.find(p=>p.sn===String(sn??'').trim().toUpperCase());
    return profile?resolveCampaign(profile,campaigns().filter(c=>campaignInPeriod(c,sampleTime))).winner:null;
  };
  function saveCampaign(c) {
    const list = campaigns();
    const i = list.findIndex(item=>item.id===c.id);
    if (i>=0) list[i]=currentExperience(clone(c)); else list.unshift(currentExperience(clone(c)));
    H.set('mx.campaigns',list);
  }
  function objectValue(key,val) {
    if(key==='screen')return val||'Choose a headline';
    if(key==='product' && Array.isArray(val))return val.length?val.map(id=>objectValue(key,id)).join(' · '):'No resource selected';
    const id=resourceId(val);
    return rowFor(resourceType(key,val),id)?.name || (id?'Unavailable resource':'No resource selected');
  }
  H.magnetOrder = id => {
    const order = orders.find(record => record.id === id);
    if (!order) return null;
    if(order.live)return {...order};
    const designs = order.proofSides.map(side => ({side, imageUrl:proofImage(order, side==='front')}));
    return {...order, designs};
  };
  H.magnetBatchOptions = () => boxes.map(box=>({id:box.id,name:box.order.template}));
  H.magnetBatchForSerial = sn => serials.get(sn)?.id;
  H.batchConfigurationPath = batchConfigurationPath;
  const batchSummaries = () => batchIds.map(id=>({id,name:ordersByBatch[id].template,quantity:ordersByBatch[id].quantity,status:liveFulfillment?registration(ordersByBatch[id]):batch(id).published?'Published':'Needs configuration'}));
  H.publicationEntries = scope => scope==='batches' ? batchSummaries() : campaigns();
  H.magnetSummary = () => ({
    orders:clone(orders),
    batches:batchSummaries(),
    campaigns:campaigns().map(c=>({...c,matched:liveFulfillment?c.matchCount:audience(c).length,mockScope:seedNameScope(c)}))
  });
  H.resourceReferences = (type,id) => {
    const has = obj=>Object.entries(obj||{}).some(([k,v])=>resourceType(k,v)===type && (k==='product'?productIds(v).includes(id):resourceId(v)===id));
    const matches = batchIds.filter(b=>has(batch(b).values) || has(batchDraft(b))).map(b=>({name:b,path:batchConfigurationPath(b),mockScope:'This batch ID comes from the sample fulfillment records.'}));
    for (const c of campaigns()) {
      if (has(c.overrides) || has(H.get('mx.draft.'+c.id,null)?.overrides)) matches.push({name:c.name,path:campaignsPath+'/'+c.id,mockScope:seedNameScope(c)});
    }
    return matches;
  };
  const badge = H.badge;
  const chip = s=>'<span class="mx-chip">'+h(s)+'</span>';
  const btn = (label,action,attrs='',variant='secondary') => H.button(label,action,{attrs,variant});
  const link = (label,path,variant='secondary') => H.link(label,path,{variant});
  const route = (label,path) => '<a class="mx-textlink" data-do="mx-go" data-path="'+h(path)+'" href="'+h(H.href ? H.href(path) : '#'+path)+'">'+h(label)+'</a>';
  const panel = (title,body,extra='',showHeading=true)=>'<section class="panel"'+(!showHeading&&title?' aria-label="'+h(title)+'"':'')+'>'+
    (showHeading&&title?'<div class="panel-head"><h2>'+h(title)+'</h2>'+extra+'</div>':'')+
    '<div class="panel-body">'+body+'</div></section>';
  function fieldHelp(name,description){
    const id='mx-batch-help-'+name.toLowerCase().replaceAll(' ','-');
    return '<span class="mx-field-help"><button type="button" class="icon-btn mx-field-help-trigger" aria-label="About '+h(name)+'" aria-describedby="'+id+'">'+
      H.icon('info',14)+'</button><span id="'+id+'" class="mx-field-tooltip" role="tooltip">'+h(description)+'</span></span>';
  }
  const pair = (name,value,help)=>'<div><dt>'+h(name)+(help?fieldHelp(name,help):'')+'</dt><dd>'+value+'</dd></div>';
  const dl = (entries,help={})=>'<dl class="mx-dl">'+entries.map(([name,value])=>pair(name,value,help[name])).join('')+'</dl>';
  H.afterRender(()=>{
    document.querySelectorAll('.mx-field-help').forEach(help=>{
      const tip=help.querySelector('.mx-field-tooltip');
      const show=()=>{
        help.removeAttribute('data-dismissed');
        help.removeAttribute('data-show-above');
        help.toggleAttribute('data-show-above',tip.getBoundingClientRect().bottom>window.innerHeight);
      };
      help.addEventListener('pointerenter',show);
      help.addEventListener('focusin',show);
    });
  });
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    document.querySelectorAll('.mx-field-help:is(:hover,:focus-within)').forEach(help=>help.setAttribute('data-dismissed',''));
  });
  function select(options,val,attrs='') {
    const entries=options.map(option=>Array.isArray(option)?option:[option,option]);
    const hasSelection=entries.some(([value])=>String(val)===String(value));
    return '<select '+attrs+'>'+(hasSelection?'':H.emptySelectOption())+entries.map(([value,label])=>
      '<option value="'+h(value)+'"'+(String(val)===String(value)?' selected':'')+'>'+h(label)+'</option>'
    ).join('')+'</select>';
  }
  function field(name,control) {
    const labeled = control.includes('aria-label=')?control:control.replace(/^<(select|input|textarea)\b/, '<$1 aria-label="'+h(name)+'"');
    return '<label class="field"><span>'+h(name)+'</span>'+labeled+'</label>';
  }
  const input = (key,val,type='text',extra='')=>'<input type="'+type+'" value="'+h(val)+'" data-input="mx-input" data-field="'+key+'" '+extra+'>';
  const table = (cols,body,label='Fulfillment records')=>'<div class="table-scroll" role="region" tabindex="0" aria-label="'+h(label)+'"><table class="data-table"><thead><tr>'+H.columnHeaders(cols)+'</tr></thead><tbody>'+body+'</tbody></table></div>';
  const tr = (cells,path='',listItem=false,pinned=false)=>'<tr '+(pinned?'data-list-pinned ':'')+(listItem?'data-list-item ':'')+(path?'data-do="mx-go" data-path="'+h(path)+'"':'')+'>'+cells.map(v=>'<td>'+v+'</td>').join('')+'</tr>';
  const ui = {batchId:'',tab:'Overview',editing:false,cardQuery:'',cardPage:0,cKey:'',step:0,manage:false,
    filters:{},preview:null, error:'',audienceNameConflict:null,newSession:false};
  const orderFor = () => ordersByBatch[ui.batchId];
  const onCampaign = () => H.ctx.path.startsWith(campaignsPath);
  const workKey = () => 'mx.draft.'+ui.cKey;
  function newBannerSessionKey(){
    const {authUser,customer}=window.brandAccount||{};
    if((H.ctx.path!==campaignsPath+'/new'&&!(H.amazonEnvironment?.active()&&H.ctx.path===campaignsPath))||H.ctx.query.has('copy')||H.ctx.query.get('preview')==='local'||!authUser?.id||!customer?.id)return '';
    const setup=H.setup?.capture('publish');
    return ['hommio.brand.banner.new',authUser.id,customer.id,H.channel(),setup||'standard'].join(':')+(H.amazonEnvironment?.active()?':sandbox:'+H.amazonEnvironment.source:'');
  }
  function localizeDraft(value){
    if(sandboxBanner(value)&&value.sandboxPublication)value.status=liveCampaignStatus(value.sandboxPublication);
    if(value.scheduleZone && value.scheduleZone!==time.displayZone()){
      const instant=key=>time.displayInstant(edge(value,key),value[key+'Instant'],value.scheduleZone);
      Object.assign(value,scheduleFields(instant('start'),instant('end')));
    }
    return value;
  }
  function readNewBannerSession(){
    const key=newBannerSessionKey();
    if(!key)return null;
    try {
      const value=JSON.parse(sessionStorage.getItem(key));
      if(value?.id!=='new'||!value.creationKey||sandboxBanner(value)!==Boolean(H.amazonEnvironment?.active()))return null;
      if(!value.scheduleZone){
        const legacyEdge=key=>edge(value,key)?edge(value,key)+':00Z':'';
        Object.assign(value,scheduleFields(legacyEdge('start'),legacyEdge('end')));
      }
      return clearBannerCoupons(value);
    } catch {return null;}
  }
  const draft = () => {
    if(!liveFulfillment)return currentExperience(H.get(workKey(),null) || clone(campaign(ui.cKey) || createDraft()));
    if(!liveCampaign.drafts.has(ui.cKey)){
      const row=campaign(ui.cKey), now=Date.now();
      const saved=row?.savedDraft?{...row,...campaignEditorFields(row.savedDraft)}:row;
      const guided=H.setup?.capture('publish')&&H.ctx.query.get('step')==='review'&&row?.savedDraft?.audienceMode==='groups';
      const local=H.ctx.query.get('preview')==='local'&&!guided;
      const fields=(local?audienceSample.getDraft(ui.cKey)||saved:saved)||readNewBannerSession()||{
        ...campaignEditorFields({startsAt:new Date(now).toISOString(),endsAt:new Date(now+7*86400000).toISOString(),audienceMode:H.setup?.capture('publish')?'all':'groups',audienceVersion:'sn-v1',audienceGroups:[]}),
        id:'new',status:'Draft',creationKey:crypto.randomUUID()
      };
      if(localCreation())fields.sandboxBanner=true;
      liveCampaign.drafts.set(ui.cKey,clone(fields));
    }
    return localizeDraft(clone(liveCampaign.drafts.get(ui.cKey)));
  };
  function createDraft() {
    const highest = Math.max(12,...campaigns().map(c=>Number(c.id.replace('CMP-',''))||0));
    return newCampaign('CMP-'+String(highest+1).padStart(3,'0'));
  }
  function setDraft(d,options){
    if(!liveFulfillment)return H.set(workKey(),currentExperience(d),options);
    if(d.ai)H.bannerAI?.changed(d,liveCampaign.drafts.get(ui.cKey));
    liveCampaign.drafts.set(ui.cKey,{...d,localEdits:true});
    const key=d.id==='new'?newBannerSessionKey():'';
    if(key){
      // Refresh the audience count against current data after restoring the rules.
      try {sessionStorage.setItem(key,JSON.stringify({...d,audienceSummary:null}));} catch {}
    }
  }
  const liveAudienceRules=c=>c.audienceMode==='conditions'?c.conditions.map(({attr,val})=>attr==='batch'
    ?{kind:'batch',boxId:val}:{kind:'dimension',dimensionKey:attr,value:val.trim()}):[];
  const groupedAudience=c=>liveFulfillment&&c.audienceMode==='groups';
  const registeredAudience=c=>groupedAudience(c)&&c.audienceVersion==='sn-v1'&&!c.localOnly;
  const browserAudience=c=>groupedAudience(c)&&!registeredAudience(c);
  let audienceLoad=null;
  function loadAudienceResources(c,slot='catalog'){
    const scope=[window.brandAccount?.authUser?.id,window.brandAccount?.customer?.id,H.channel()].join('/');
    if(audienceLoad?.scope!==scope)audienceLoad={scope};
    const current=audienceLoad;
    if(current[slot])return '';
    if(!current[slot+'Pending']&&!current[slot+'Error']){
      current[slot+'Pending']=true;
      const read=slot==='resources'?campaignRead('/banner-products')
        :campaignRead('/audience',undefined,{source:'sn',scope:slot==='batches'?'batches':'estimate'});
      void read.then(result=>{current[slot]=result;}).catch(error=>{current[slot+'Error']=error.message;})
        .finally(()=>{current[slot+'Pending']=false;if(current===audienceLoad&&onCampaign())H.render();});
    }
    return current[slot+'Error']?'<p role="alert">'+h(current[slot+'Error'])+'</p>'+btn('Try again','mx-audience-retry'):
      '<p role="status">Loading '+(slot==='batches'?'batches':slot==='resources'?'banner resources':'card audience')+'…</p>';
  }
  H.action('mx-audience-retry',()=>{audienceLoad=null;H.render();});
  function savedGuidedDraft(c){
    if(!H.setup?.capture('publish')||H.ctx.query.get('step')!=='review')return null;
    const saved=campaign(c.id)?.savedDraft;
    if(!saved)return null;
    return Object.entries(campaignEditorFields(saved)).every(([key,value])=>JSON.stringify(c[key])===JSON.stringify(value))?saved:null;
  }
  const liveAudienceValid=c=>groupedAudience(c)?campaignAudience.usable(c):
    c.audienceMode==='all'||(c.audienceMode==='conditions'&&c.conditions.length>0&&c.conditions.every(r=>r.attr&&r.val.trim()));
  function liveDraftData(c) {
    const publishedDraft=savedGuidedDraft(c);
    if(publishedDraft)return publishedDraft;
    syncAudienceDestination(c);
    const target=c.destinationType==='activity'?(c.bannerUrl||'').trim():c.productId;
    const details=c.bannerDetails;
    if(c.ai)for(const group of c.audienceGroups||[])Object.assign(group.experience,{title:c.ai.title,detail:c.ai.detail});
    return {...(c.ai&&{ai:c.ai}),creationKey:c.creationKey,name:c.name,description:c.description,priority:Number(c.priority),
      startsAt:edgeInstant(c,'start'),endsAt:edgeInstant(c,'end'),
      audienceMode:c.audienceMode,...(registeredAudience(c)&&{audienceVersion:'sn-v1',audienceGroups:c.audienceGroups,audienceSummary:c.audienceSummary}),audience:liveAudienceRules(c),surveyReward:c.surveyReward,
      banner:{...(c.ai&&{includeDefault:true,title:c.ai.title,detail:c.ai.detail,productTitle:c.productTitle}),imageUrl:c.bannerArtwork,alt:c.bannerAlt||c.name,destinationType:c.destinationType,ctaLabel:bannerActionLabel(c.bannerCta),
        ...(details&&details.type===c.destinationType&&details.target===target&&{detail:details.detail,detailCaption:details.detailCaption}),
        ...(c.bannerArtwork&&c.bannerBackground&&{background:c.bannerBackground}),
        productId:c.destinationType==='product'?c.productId:null,url:c.destinationType==='activity'?(c.bannerUrl||'').trim():null}};
  }
  H.bannerEditor={
    request:campaignRead,draft,setDraft,payload:liveDraftData,current:()=>ui.cKey,writing:()=>liveCampaign.writing,
    listDrafts:()=>liveCampaign.data?.bannerList?liveCampaign.data.campaigns.filter(row=>row.status==='draft'):[],
    valid:c=>!basicError(c),end:c=>edgeInstant(c,'end'),creativeError,
    invalidate:()=>{liveCampaign.data=null;ui.cKey='';},
    saved:(id,revision,data)=>{
      const local=liveCampaign.drafts.get(id);
      if(local)local.revision=revision;
      const row=liveCampaign.data?.campaigns?.find(c=>c.id===id);
      if(row)Object.assign(row,{revision,draft:data,updatedAt:new Date().toISOString()});
    }
  };
  const campaignAudience=audienceSample?window.createCampaignAudience({
    sample:audienceSample,draft,setDraft,panel,btn,destinationError,
    savedAudiences:{enabled:()=>window.brandAccount?.access?.canWriteConfig===true&&!sandboxBanner(liveCampaign.drafts.get(ui.cKey)),
      list:()=>campaignRead('/audience/saved',undefined,{source:'sn'}),
      save:template=>campaignRead('/audience/saved',template,{source:'sn'})},
    nameConflict:(c,group)=>ui.audienceNameConflict?.campaignId===c.id&&ui.audienceNameConflict.groupId===group.id,
    onCopyResolved:(c,message)=>{
      if(ui.error===message&&!campaignAudience.pendingCopyIssue(c))ui.error='';
    },
    onNameChange:(c,group)=>{
      const conflict=ui.audienceNameConflict;
      if(conflict?.campaignId!==c.id||conflict.groupId!==group.id)return;
      ui.audienceNameConflict=null;
      if(ui.error===conflict.message){ui.error='';document.getElementById('mx-banner-validation')?.remove();}
    },
    live:{enabled:registeredAudience,catalog:()=>audienceLoad?.catalog?.filters,
      batches:()=>Array.isArray(audienceLoad?.batches)?audienceLoad.batches:audienceLoad?.batches?.batches||[],
      batchesLoading:()=>Boolean(audienceLoad?.batchesPending),
      batchStatus:()=>audienceLoad?.batchStatus,products:()=>audienceLoad?.resources?.products||[],
      preview:(groups,signal,snapshot)=>
        campaignRead('/audience/preview',{groups:groups.map(group=>{
          if(!sandboxProduct(group.experience?.productId))return group;
          const {experience,...rules}=group;
          return rules;
        }),snapshot},{source:'sn',mode:'estimate'},signal)},
    active:c=>onCampaign()&&ui.cKey===c.id&&!ui.manage,
    onLiveUpdate:c=>{
      const next=document.querySelector('.mx-wizard-foot [data-step="2"]');
      if(next)next.disabled=!campaignAudience.usable(c);
    }
  }):null;
  if(audienceSample)void audienceSample.ready.then(()=>{
    audienceSampleReady=true;
    if(!onCampaign())return;
    if(H.ctx.query.get('preview')==='local'&&ui.cKey&&audienceSample.getDraft(ui.cKey)&&!browserAudience(liveCampaign.drafts.get(ui.cKey)||{})){
      liveCampaign.drafts.delete(ui.cKey);
      ui.cKey='';
    }
    H.render();
  });
  async function saveAudienceDemo(c) {
    await audienceSample.ready;
    if(!onCampaign()||ui.cKey!==c.id)return;
    const {sourceCardDraft,...preview}=c;
    const localCopy=c.id==='new'||Boolean(sourceCardDraft);
    const id=localCopy?c.creationKey:c.id;
    const saved={...preview,id,status:'Draft',localOnly:c.localOnly||localCopy,updated:time.displayDay(Date.now())};
    syncAudienceDestination(saved);
    audienceSample.saveDraft(saved);
    if(sourceCardDraft)liveCampaign.drafts.set(c.id,sourceCardDraft);
    else liveCampaign.drafts.delete(c.id);
    liveCampaign.drafts.set(id,saved);
    if(id!==c.id){
      ui.cKey=id;
      H.go(campaignsPath+'/'+id+'?preview=local&step='+stepKeys[ui.step]);
    }else {
      const url=new URL(location.href);
      url.searchParams.set('preview','local');
      history.replaceState(history.state,'',url);
      H.render();
    }
    H.toast('Draft saved in this browser.');
  }
  async function writeCampaign(action,c,{fromList=false}={}) {
    if(!c||liveCampaign.writing)return;
    if(sandboxBanner(c))return H.toast('Sandbox banners stay local.');
    liveCampaign.writing=true;
    const setup=H.setup?.capture('publish');
    const sessionKey=c.id==='new'?newBannerSessionKey():'';
    ui.error='';
    ui.audienceNameConflict=null;
    if(fromList)liveCampaign.listPublishError='';
    liveCampaign.publishedId=undefined;
    H.render();
    try {
      const publishing=action==='publish';
      const savingDraft=action==='draft';
      const data=fromList?c.savedDraft:(savingDraft||publishing?liveDraftData(c):{});
      if((savingDraft||publishing)&&canEditEnded(c))data.editEnded=true;
      const request={action,id:c.id==='new'?null:c.id,revision:c.revision,data};
      const saved=publishing&&c.ai?await H.bannerAI.publish(c,request):await campaignRead('',request);
      const returnedToSetup=publishing&&saved.status==='published'&&await H.setup?.complete('publish',saved.id,setup);
      if(publishing){
        liveCampaign.data=null;
        liveCampaign.error='';
      }else await readLiveCampaigns(savingDraft?saved.id:'');
      for(const id of [c.id,saved.id])liveCampaign.drafts.delete(id);
      if(sessionKey){try {sessionStorage.removeItem(sessionKey);} catch {}}
      if(returnedToSetup)return;
      if(publishing){
        if(onCampaign()&&saved.status==='published')liveCampaign.publishedId=saved.id;
        H.close();
        if(!fromList&&onCampaign()&&ui.cKey===c.id)H.go(campaignsPath);
      }else if(savingDraft&&onCampaign()&&ui.cKey===c.id){
        ui.cKey=saved.id;ui.manage=false;
        H.go(campaignsPath+'/'+saved.id);
      }
      H.toast(publishing&&c.ai&&Date.parse(data.startsAt)>Date.now()?'Banner scheduled.':({draft:'Draft saved.',publish:'Banner published.',pause:'Banner paused.',resume:'Banner resumed.',end:'Banner ended.'})[action]);
      return saved;
    } catch(error) {
      H.close();
      H.campaignGate?.rejected({code:error.code,status:error.publishingStatus});
      const nameTaken=error.code==='banner_audience_name_taken';
      if(fromList&&H.ctx.path===campaignsPath){
        if(nameTaken)showListPublishIssue(c,error.message,true);
        else liveCampaign.listPublishError=error.message;
      }
      else {
        ui.error=error.message;
        if(nameTaken&&onCampaign()&&ui.cKey===c.id){
          const group=c.audienceGroups?.find(group=>group.id===error.audienceGroupId)||c.audienceGroups?.[0];
          if(group)ui.audienceNameConflict={campaignId:c.id,groupId:group.id,message:error.message,focus:true};
          selectCampaignStep(1);
        }
        if(!onCampaign()||!ui.cKey)H.toast(error.message);
      }
    } finally {
      liveCampaign.writing=false;H.render();
    }
  }
  function batchDraft(id) {
    const draft = H.get('mx.batchdraft.'+id,null);
    const legacy = legacyIdFor[id];
    if (draft || !legacy || H.get('mx.batch.'+id,null)) return draft;
    return clone(H.get('mx.batchdraft.'+legacy,null));
  }
  const bValues = ()=> batchDraft(ui.batchId) || batch(ui.batchId).values;
  const setBValues = vals=>{if(!liveFulfillment)H.set('mx.batchdraft.'+ui.batchId,vals);};
  const notFound = (kind,list,title) => H.empty(kind+' could not be found','Open the list to choose an available '+kind.toLowerCase()+'.',link(title,list));
  const getFilters = type=>ui.filters[type] ||= {query:'',status:'',from:'',to:'',page:0};
  const listNoun = type=>type==='campaigns'?'banners':type;
  function listSearch(type){
    const searchLabel=type==='batches'?'Search batches or serial numbers':'Search '+listNoun(type);
    return H.pageSearch(searchLabel,'mx-search',{placeholder:searchLabel+'…',value:getFilters(type).query,attrs:{'data-kind':type}});
  }
  const dateFilterLabels = {from:'From date',to:'Through date'};
  const filterMonth = new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
  const filterDay = new Intl.DateTimeFormat('en-US',{dateStyle:'full',timeZone:'UTC'});
  const dateKey = date=>date.toISOString().split('T')[0];

  function campaignDateField(key,value) {
    const label=dateFilterLabels[key], id='mx-date-'+key;
    return '<div class="field"><label for="'+id+'">'+label+'</label><div class="mx-date-control">'+
      '<input id="'+id+'" type="text" value="'+h(value.replaceAll('-','/'))+'" placeholder="YYYY/MM/DD" autocomplete="off" spellcheck="false"'+
      ' data-input="mx-date-input" data-change="mx-date-check" data-key="'+key+'" aria-describedby="'+id+'-error">'+
      '<button type="button" class="icon-btn" aria-label="Open '+label+' calendar" aria-expanded="false" aria-controls="mx-date-calendar"'+
      ' data-do="mx-date-open" data-key="'+key+'">'+H.icon('calendar',16)+'</button></div>'+
      '<p id="'+id+'-error" class="mx-date-error" role="alert" hidden>Enter a valid date in YYYY/MM/DD format.</p></div>';
  }

  function parseFilterDate(value) {
    const iso=value.trim().replaceAll('/','-');
    if(!iso)return '';
    if(!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(iso))return null;
    const date=new Date(iso+'T00:00:00Z');
    return Number.isFinite(date.getTime())&&dateKey(date)===iso ? iso : null;
  }

  function setDateError(input,invalid) {
    document.getElementById(input.getAttribute('aria-describedby')).hidden=!invalid;
    if(invalid)input.setAttribute('aria-invalid','true');
    else input.removeAttribute('aria-invalid');
  }

  function closeDateCalendar(calendar) {
    const controls=calendar.closest('.mx-dates');
    const trigger=controls.querySelector('[data-do="mx-date-open"][data-key="'+calendar.dataset.key+'"]');
    calendar.hidden=true;
    trigger.setAttribute('aria-expanded','false');
    return trigger;
  }

  function setCampaignDate(key,value) {
    const filters=getFilters('campaigns');
    const controls=document.querySelector('.mx-dates');
    const calendar=controls.querySelector('#mx-date-calendar');
    if(!calendar.hidden)closeDateCalendar(calendar);
    if(filters[key]!==value){
      const otherKey=key==='from'?'to':'from';
      const other=document.getElementById('mx-date-'+otherKey);
      const otherText=other.value;
      const wasInvalid=other.getAttribute('aria-invalid')==='true';
      filters[key]=value;
      filters.page=0;
      H.render();
      document.querySelector('.mx-dates').open=true;
      const restored=document.getElementById('mx-date-'+otherKey);
      restored.value=otherText;
      setDateError(restored,wasInvalid);
    }
    const input=document.getElementById('mx-date-'+key);
    input.value=value.replaceAll('-','/');
    setDateError(input,false);
    input.focus({preventScroll:true});
  }

  function todayFilterDate() {
    return new Date(time.displayDay(Date.now())+'T00:00:00Z');
  }

  function renderFilterCalendar(calendar,cursor) {
    const {key}=calendar.dataset;
    const month=new Date(cursor);
    month.setUTCDate(1);
    const days=new Date(month);
    days.setUTCMonth(month.getUTCMonth()+1,0);
    calendar.dataset.date=dateKey(cursor);
    const active=calendar.dataset.date;
    const selected=getFilters('campaigns')[key];
    const buildDay=(_,index)=>{
      const day=new Date(month);
      day.setUTCDate(index+1);
      const value=dateKey(day);
      return '<button type="button" data-do="mx-date-pick" data-date="'+value+'" aria-label="'+h(filterDay.format(day))+'"'+
        ' aria-pressed="'+(value===selected)+'" tabindex="'+(value===active?'0':'-1')+'">'+(index+1)+'</button>';
    };
    const monthButton=(label,shift,icon,disabled)=>'<button type="button" class="icon-btn" data-do="mx-date-month" data-shift="'+shift+
      '" aria-label="'+label+'"'+(disabled?' disabled':'')+'>'+H.icon(icon,14)+'</button>';
    const year=month.getUTCFullYear(), monthIndex=month.getUTCMonth();
    calendar.innerHTML='<div class="mx-calendar-header">'+monthButton('Previous month',-1,'arrow-left',year===1&&monthIndex===0)+
      '<strong aria-live="polite">'+h(filterMonth.format(month))+'</strong>'+monthButton('Next month',1,'arrow-right',year===9999&&monthIndex===11)+'</div>'+
      '<div class="mx-calendar-days">'+['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=>'<span aria-hidden="true">'+day+'</span>').join('')+
      '<span aria-hidden="true"></span>'.repeat(month.getUTCDay())+
      Array.from({length:days.getUTCDate()},buildDay).join('')+'</div>'+
      '<div class="mx-calendar-footer">'+H.button('Clear','mx-date-pick',{variant:'ghost',attrs:{'data-date':''}})+
      H.button('Today','mx-date-pick',{variant:'ghost',attrs:{'data-date':dateKey(todayFilterDate())}})+'</div>';
  }

  function focusFilterDay(calendar) {
    calendar.querySelector('.mx-calendar-days [tabindex="0"]').focus({preventScroll:true});
  }

  H.action('mx-date-open',trigger=>{
    const calendar=document.getElementById('mx-date-calendar');
    const same=calendar.dataset.key===trigger.dataset.key;
    if(!calendar.hidden){
      closeDateCalendar(calendar);
      if(same)return;
    }
    const {key}=trigger.dataset;
    const selected=getFilters('campaigns')[key];
    calendar.dataset.key=key;
    calendar.setAttribute('aria-label',dateFilterLabels[key]+' calendar');
    renderFilterCalendar(calendar,selected?new Date(selected+'T00:00:00Z'):todayFilterDate());
    calendar.hidden=false;
    trigger.setAttribute('aria-expanded','true');
    focusFilterDay(calendar);
  });

  H.action('mx-date-month',button=>{
    const calendar=button.closest('.mx-date-calendar');
    const cursor=new Date(calendar.dataset.date+'T00:00:00Z');
    cursor.setUTCMonth(cursor.getUTCMonth()+Number(button.dataset.shift),1);
    renderFilterCalendar(calendar,cursor);
    const next=calendar.querySelector('[data-shift="'+button.dataset.shift+'"]');
    if(next.disabled)focusFilterDay(calendar);
    else next.focus({preventScroll:true});
  });

  H.action('mx-date-pick',button=>{
    setCampaignDate(button.closest('.mx-date-calendar').dataset.key,button.dataset.date);
  });

  H.action('mx-date-input',(input,event)=>{
    setDateError(input,false);
    const value=parseFilterDate(input.value);
    if(!event.isComposing && value!==null && value!==getFilters('campaigns')[input.dataset.key]) {
      setCampaignDate(input.dataset.key,value);
    }
  });

  function checkDateInput(input) {
    const value=parseFilterDate(input.value);
    if(value===null)setDateError(input,true);
    else setCampaignDate(input.dataset.key,value);
  }

  H.action('mx-date-check',input=>{
    const value=parseFilterDate(input.value);
    setDateError(input,value===null);
    if(value!==null)input.value=value.replaceAll('-','/');
  });

  document.addEventListener('keydown',event=>{
    const input=event.target.closest('[data-input="mx-date-input"]');
    if(input && event.key==='Enter' && !event.isComposing) {
      event.preventDefault();
      checkDateInput(input);
      return;
    }
    const calendar=event.target.closest('.mx-date-calendar');
    if(!calendar)return;
    if(event.key==='Escape'){
      event.preventDefault();
      closeDateCalendar(calendar).focus({preventScroll:true});
      return;
    }
    const day=event.target.closest('.mx-calendar-days [data-date]');
    const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];
    if(!day||!step)return;
    event.preventDefault();
    const cursor=new Date(day.dataset.date+'T00:00:00Z');
    cursor.setUTCDate(cursor.getUTCDate()+step);
    if(cursor.getUTCFullYear()<1||cursor.getUTCFullYear()>9999)return;
    renderFilterCalendar(calendar,cursor);
    focusFilterDay(calendar);
  });

  function listControls(type,{statuses,dates=false,action=''}={}) {
    const f = getFilters(type);
    const controls=
      (statuses?select([['','All'],...statuses],f.status,'aria-label="Filter by status" data-change="mx-filter" data-kind="'+type+'" data-key="status"'):'')+
      (dates?'<details class="mx-dates"><summary class="btn secondary">Date filter</summary><div>'+
        Object.keys(dateFilterLabels).map(key=>campaignDateField(key,f[key])).join('')+
        '<div id="mx-date-calendar" class="mx-date-calendar" role="group" hidden></div></div></details>':'');
    const clear=f.query||f.status||f.from||f.to?btn('Clear filters','mx-clear','data-kind="'+type+'"','ghost'):'';
    return {search:listSearch(type),filters:controls?'<div class="mx-filter">'+controls+'</div>':'',
      actions:clear+(liveFulfillment?'':mock(listScope[type]))+action};
  }
  function paging(type,count) {
    return H.listFooter(count,'order',{size:3,page:getFilters(type).page,action:'mx-page',attrs:{'data-kind':type}});
  }
  function filterRows(type,rows,textFor) {
    const f=getFilters(type), needle=f.query.trim().toLowerCase();
    return rows.filter(row=>(!f.status||f.status===row.status) && textFor(row).toLowerCase().includes(needle) &&
      (!f.from||row.end>=f.from) && (!f.to||row.start<=f.to));
  }
  const noResults = type=>H.empty('No matching '+listNoun(type),'Try another search term or clear the filters.',btn('Clear filters','mx-clear','data-kind="'+type+'"'));
  H.action('mx-go',(el,e)=>{e?.preventDefault?.(); H.go(el.dataset.path)});
  H.action('mx-filter',el=>{const f=getFilters(el.dataset.kind); f[el.dataset.key]=el.value; f.page=0; H.render()});
  H.action('mx-clear',el=>{delete ui.filters[el.dataset.kind]; H.render()});
  H.action('mx-page',el=>{getFilters(el.dataset.kind).page+=Number(el.dataset.value); H.render()});
  function keepTyping(selector,value) {
    H.render();
    const updated=document.querySelector(selector);
    updated?.focus();
    updated?.setSelectionRange?.(value.length,value.length);
  }
  H.action('mx-search',el=>{const f=getFilters(el.dataset.kind); f.query=el.value; f.page=0; keepTyping('[data-input="mx-search"]',el.value)});
  H.page(ordersPath,(path,query)=>{
    if(!fulfillmentReady)return H.head({crumb:'Orders',title:'Orders',desc:'Track your magnet orders from purchase to delivery.'})+sourceWait();
    const id=path.slice(ordersPath.length+1);
    if (id) return orderDetail(id);
    const bookmarked = query.get('order');
    if (bookmarked) {
      const order = orders.find(row => row.orderNumber === bookmarked) || orders.find(row => row.id === bookmarked);
      if (!order) return notFound('Order',ordersPath,'View orders');
      const canonical = ordersPath+'/'+encodeURIComponent(order.id);
      history.replaceState(history.state,'',H.href(canonical,true));
      queueMicrotask(H.render);
      return orderDetail(order.id);
    }
    const rows=filterRows('orders',orders,o=>[o.id,o.template,(boxesByOrder.get(o.id)||[]).map(box=>box.code || box.id).join(' '),stages[currentStage(o)],shippingAddressLine(o.shippingAddress)].join(' ')),f=getFilters('orders');
    return H.head({title:'Orders',desc:'Track your magnet orders from purchase to delivery.',
      ...listControls('orders',{statuses:[...new Set(orders.map(o=>o.status))]})})+
      '<section class="panel">'+
      (rows.length?table([
        ['Order ID','The unique order identifier. Select it to view the order details.'],
        ['Batch count','The number of fulfillment batches assigned to the order.'],
        ['Quantity','The number of magnets purchased on the order.'],
        ['Order date','The date the order was placed.'],
        ['Status','The current fulfillment stage of the order.'],
        ['Total price','The recorded order total in the original currency, including any recorded shipping, tax, and discounts.']
      ],
        rows.slice(f.page*3,f.page*3+3).map(order=>{
          const path=ordersPath+'/'+order.id;
          const batchCount=order.channelRegistrationPending ? badge(pendingChannelLabel) : number(boxesByOrder.get(order.id)?.length??0);
          return tr([route(order.id,path),batchCount,number(order.quantity),date(order.date),badge(order.status),h(orderTotalPrice(order))],path);
        }).join('')):noResults('orders'))+
      paging('orders',rows.length)+'</section>';
  });
  function orderTotalPrice(order) {
    if (order.live) {
      const amount=String(order.totalAmount??'').trim();
      return money(amount?Number(amount):NaN,order.currency);
    }
    const charges=H.orderSnapshot(order.id).charges;
    return money(charges?.total / 100,charges?.currency);
  }
  function approvedDesigns(order) {
    if (!order || !(currentStage(order) >= 2)) return [];
    return (order.designs || []).filter(design => ['front','back'].includes(design.side) && design.imageUrl?.trim());
  }
  function orderDetail(id) {
    const order = H.magnetOrder(id);
    if (!order) return notFound('Order',ordersPath,'View orders');

    const snapshot = order.live ? order.demo || {} : H.orderSnapshot?.(id) || {};
    const shipment = snapshot.shipment || {};
    const charges = snapshot.charges;
    const stage = stages[currentStage(order)];
    const statusKey = String(order.status || '').toLowerCase().replaceAll('_', ' ');
    const delivered = ['delivered', 'completed', 'distribution planning', 'distributing'].includes(statusKey);
    const closed = delivered || statusKey === 'cancelled';
    const action = !closed && snapshot.action;
    const showStage = statusKey === 'processing' && stage;
    const status = showStage ? stage : ['distribution planning', 'distributing'].includes(statusKey) ? 'Delivered' : order.status;
    const designs = approvedDesigns(order);
    const address = order.shippingAddress || {};
    const addressLine = shippingAddressLine(address);
    const destination = (address.recipientName ? '<strong>'+h(address.recipientName)+'</strong>' : '') +
      (addressLine ? '<address>'+h(addressLine)+'</address>' : '<span>To be confirmed</span>') +
      (shipment.contact && shipment.contact !== address.recipientName ? '<span>'+h(shipment.contact)+'</span>' : '');
    const orderBatches = boxesByOrder.get(order.id) || [];
    const batchInfo = orderBatches.length
      ? '<details class="order-batches"><summary>'+number(orderBatches.length)+(orderBatches.length===1?' batch':' batches')+'</summary>'+
        '<ol>'+orderBatches.map(batch=>'<li>'+route(batch.id,batchDetailPath(batch.id))+'</li>').join('')+'</ol></details>'
      : (order.channelRegistrationPending ? pendingChannelLabel : 'No batches assigned');
    const trackingUrl = H.orderTrackingUrl?.(shipment.url);
    const tracking = [h(shipment.carrier), h(shipment.number)].filter(Boolean).join(' · ');
    const trackingInfo = trackingUrl
      ? '<a class="mx-textlink" target="_blank" rel="noopener noreferrer" href="'+h(trackingUrl)+'">'+(tracking || 'Track shipment')+' ↗</a>'
      : tracking || 'Tracking information is not available yet.';
    const eta = [...new Set([shipment.estimatedStart, shipment.estimatedEnd || order.delivery].filter(Boolean))];
    const deliveredAt = shipment.deliveredAt && H.orderTime?.(shipment.deliveredAt);
    const deliveryDate = deliveredAt && delivered ? (status === 'Delivered' ? deliveredAt : 'Delivered '+deliveredAt)
      : closed ? '' : 'Estimated delivery · '+(eta.length ? eta.map(date).join(' – ') : 'To be confirmed');
    const proof = designs.length
      ? '<div class="mx-proofs">'+designs.map(({side, imageUrl}) => {
          const label = side==='front' ? 'Front' : 'Back';
          return `<figure>
            <button type="button" class="mx-proof-button" data-do="mx-art" data-id="${h(order.id)}" data-side="${side}" aria-label="Enlarge ${side} design">
              <img width="180" height="320" src="${h(imageUrl)}" alt="${label} design">
            </button>
            <figcaption>${label}</figcaption>
          </figure>`;
        }).join('')+'</div>'
      : '<p class="order-proof-pending">'+(currentStage(order) >= 2 ? 'No design images available.' : 'Design images are available after Design Lock.')+'</p>';

    const lines = (charges?.lines || []).filter(line => !H.orderIsAdjustment(line));
    const recordedMagnet = lines.find(line => line.kind === 'magnet') || lines.find(line => line.name === order.template);
    const unitCents = Number.isFinite(order.unit) ? Math.round(order.unit * 100) : null;
    const magnet = recordedMagnet || {name:order.template, count:order.quantity, unit:unitCents,
      amount:unitCents != null && Number.isFinite(order.quantity) ? order.quantity * unitCents : null};
    const items = [magnet, ...lines.filter(line => line !== recordedMagnet)];
    const lineMoney = (cents, currency) => {
      if (!Number.isFinite(cents) || !/^[a-z]{3}$/i.test(currency || '')) return 'Not recorded';
      return new Intl.NumberFormat('en-US', {style:'currency',currency}).format(cents / 100);
    };
    const artwork = '<div class="order-artwork" data-design-proof aria-label="Card design">'+
      (designs.length ? '<span>Print approved</span>' : '')+proof+'</div>';
    const rows = items.map(line => {
      const mainItem = line === magnet;
      const name = line.name || (mainItem ? order.template : 'Item');
      const count = line.count ?? (mainItem ? order.quantity : null);
      const currency = mainItem && !recordedMagnet ? order.currency || 'USD' : charges.currency;
      const template = mainItem && order.template && name !== order.template ? '<small>Template · '+h(order.template)+'</small>' : '';
      const ordered = mainItem && Number.isFinite(order.quantity) && order.quantity !== count
        ? '<small>Ordered quantity · '+number(order.quantity)+'</small>' : '';
      return `<tr><th scope="row"><span class="order-item-name">${h(name)}</span>${template}${ordered}${mainItem ? artwork : ''}</th>
        <td>${count == null ? '—' : number(count)}</td><td>${lineMoney(line.unit,currency)}</td><td>${lineMoney(line.amount,currency)}</td>
      </tr>`;
    }).join('');
    const recordSections = H.orderRecordSections(order, snapshot, stage, stages);
    return `<article class="order-sheet">
      <header class="page-head order-heading">
        <div class="heading-row">${H.headingTitle(order.id,H.backLink('All orders',ordersPath))}${order.live?'':mock('This order and its supporting records are sample data.')}</div>
        <div class="order-statusline"><span${showStage ? ' data-fulfillment-stage' : ''}>${badge(status)}</span>${deliveryDate ? '<span>'+deliveryDate+'</span>' : ''}
          <span>Ordered <time datetime="${h(order.date)}">${date(order.date)}</time></span></div>
        ${action?.title ? `<section class="order-record-action"><strong>${h(action.title)}</strong>
          ${action.due ? '<span>Due '+H.orderTime(action.due)+'</span>' : ''}
          ${action.description ? '<p>'+h(action.description)+'</p>' : ''}</section>` : ''}
      </header>
      <div class="order-paper">
        <div class="order-main">
          ${recordSections.timeline}
          <div class="order-lines">
            ${charges?.packageName && !items.some(item => item.name === charges.packageName) ? '<p>Package · '+h(charges.packageName)+'</p>' : ''}
            <table class="order-items-table" aria-label="Order items"><thead><tr>${H.columnHeaders([
              ['Item','The product or service purchased on this line.'],
              ['Quantity','The number of units recorded for this order line.'],
              ['Unit price','The recorded price per unit in the order currency.'],
              ['Subtotal','The recorded amount for this line, before order-level shipping and tax.']
            ])}</tr></thead>
            <tbody>${rows}</tbody></table>
          </div>
          ${recordSections.payment}
        </div>
        <section class="order-delivery"><h2>Delivery and batches</h2><dl>
          ${pair('Ship to',destination)}
          ${pair('Tracking',trackingInfo)}
          ${pair('Batches',batchInfo)}
        </dl></section>
      </div>
    </article>`;
  }
  function proofImage(order,front) {
    const art = front
      ? '<text x="14" y="28" font-size="11">Fieldwork Coffee</text><path d="M0 252Q42 191 83 222T180 153V320H0Z" fill="#b6bb8e"/><path d="M0 276Q48 235 95 257T180 206V320H0Z" fill="#889779"/><text x="14" y="300" font-size="11">'+h(order.template)+'</text>'
      : '<text x="14" y="30" font-size="12">Fieldwork Coffee</text><path d="M14 48H166" stroke="#aaa88f"/><text x="14" y="86" font-size="16">Tap to explore</text><text x="14" y="116" font-size="10">'+h(order.template)+'</text><text x="14" y="136" font-size="8">'+h(order.id)+'</text>';
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 320"><rect width="180" height="320" fill="'+(front?'#e2e3cc':'#f4ecdd')+'"/><g font-family="Georgia,serif" fill="#293d33">'+art+'</g></svg>';
    return 'data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(svg);
  }
  H.action('mx-art',el=>{
    const order = H.magnetOrder(el.dataset.id);
    const design = approvedDesigns(order).find(item => item.side === el.dataset.side);
    if (!design) return;
    const label = design.side==='front' ? 'Front' : 'Back';
    H.dialog(label+' design · '+order.id,'<img style="display:block;width:auto;height:auto;max-width:100%;max-height:72vh;margin:0 auto" alt="Approved '+design.side+' design" src="'+h(design.imageUrl)+'">',btn('Close','mx-close'));
  });
  const bulk = {scope:null, selected:new Set(), visible:[], changes:{}, common:{}, saving:false, editorKey:'', error:''};
  const editingMultiple = ()=>H.ctx.path===bulkPath;
  const returnToBatches = ()=>bulk.scope==='directory' ? batchesPath : batchesPath+'?order='+encodeURIComponent(bulk.scope);
  function configureSelected(){
    const ids=[...bulk.selected], label='Configure selected ('+ids.length+')';
    if(!ids.length) return '<button class="btn secondary" disabled>'+label+'</button>';
    if(ids.length===1) return link(label,batchConfigurationPath(ids[0]));
    const query=new URLSearchParams();
    for(const id of ids) query.append('batch',id);
    if(bulk.scope!=='directory') query.set('order',bulk.scope);
    return link(label,bulkPath+'?'+query.toString());
  }
  function bulkToolbar(scope, ids) {
    if (scope !== bulk.scope) {
      bulk.scope = scope;
      bulk.selected.clear();
    }
    bulk.visible = ids;
    if (!ids.length && !bulk.selected.size) return '';
    const all = ids.length && ids.every(id=>bulk.selected.has(id));
    return '<div class="toolbar mx-bulk-bar"><label class="mx-switch"><input type="checkbox" data-change="mx-bulk-all" '+
      (all?'checked ':'')+(ids.length?'':'disabled ')+'>Select all visible batches</label>'+
      configureSelected()+'</div>';
  }
  const batchCheckbox = id=>'<input type="checkbox" aria-label="Select '+h(id)+'" data-change="mx-bulk-select" data-id="'+h(id)+'" '+(bulk.selected.has(id)?'checked':'')+'>';
  H.action('mx-bulk-select',el=>{
    if (el.checked) bulk.selected.add(el.dataset.id);
    else bulk.selected.delete(el.dataset.id);
    H.render();
    document.querySelector('[data-change="mx-bulk-select"][data-id="'+CSS.escape(el.dataset.id)+'"]')?.focus({preventScroll:true});
  });
  H.action('mx-bulk-all',el=>{
    for (const id of bulk.visible) {
      if (el.checked) bulk.selected.add(id);
      else bulk.selected.delete(id);
    }
    H.render();
    document.querySelector('[data-change="mx-bulk-all"]')?.focus({preventScroll:true});
  });
  H.afterRender?.(ctx=>{
    if (ctx.path!==bulkPath) bulk.editorKey='';
    const packingOpen=(ctx.path===batchesPath && ctx.query.get('order')) || legacyOrders.some(o=>ctx.path===batchesPath+'/'+o.batch);
    if (ctx.path!==bulkPath && !packingOpen) {
      bulk.scope=null;
      bulk.selected.clear();
    }
    const all=document.querySelector('[data-change="mx-bulk-all"]');
    if (all) all.indeterminate=!all.checked && bulk.visible.some(id=>bulk.selected.has(id));
  });
  function selectedConfiguration(query){
    const ids=[...new Set(query.getAll('batch'))];
    const order=query.get('order');
    if(ids.length<2 || ids.some(id=>!Object.hasOwn(ordersByBatch,id) || (order && ordersByBatch[id].id!==order))){
      return H.empty('Batch selection unavailable','Select batches from the current channel.',link('View batches',batchesPath));
    }
    const key=query.toString();
    if(bulk.editorKey!==key){
      bulk.editorKey=key;
      bulk.scope=order || 'directory';
      bulk.selected=new Set(ids);
      bulk.changes={};
      bulk.error='';
    }
    return batchConfiguration(ids);
  }
  function showBulkError(message){
    H.close();
    bulk.error=message;
    H.render();
    document.querySelector('[data-bulk-error]')?.focus();
  }
  H.action('mx-bulk-field',el=>{
    const key=el.dataset.key;
    if(el.checked) bulk.changes[key]=bulk.common[key] ?? '';
    else delete bulk.changes[key];
    bulk.error='';
    H.render();
    document.querySelector('[data-change="mx-bulk-field"][data-key="'+key+'"]')?.focus();
  });
  function validBulkFields(publishing){
    const entries=Object.entries(bulk.changes);
    const invalid=entries.find(([key,value])=>{
      if(key==='screen') return !value.trim();
      const ids=key==='product'?productIds(value):[resourceId(value)];
      return !ids.length || ids.some(id=>!rowFor(resourceType(key,value),id));
    });
    if(!entries.length || invalid){
      showBulkError(invalid?'Choose a value for '+fields[invalid[0]][0]+'.':'Choose at least one field.');
      return false;
    }
    if(publishing){
      for(const id of bulk.selected){
        const values={...batch(id).values,...bulk.changes};
        const bad=keys.find(key=>Object.hasOwn(values,key) && !usable(key,values[key]));
        if(bad){showBulkError('Choose an available value for '+fields[bad][0]+' on '+id+'.');return false;}
      }
    }
    return true;
  }
  H.action('mx-bulk-review',()=>{
    if(liveFulfillment)return H.toast('Batch experience publishing awaits the banner scope decision.');
    if(!validBulkFields(true)) return;
    const ids=[...bulk.selected];
    const count=ids.reduce((sum,id)=>sum+ordersByBatch[id].quantity,0);
    const details=Object.entries(bulk.changes).map(([key,value])=>[fields[key][0],h(objectValue(key,value))]);
    H.dialog('Publish to '+ids.length+' '+(ids.length===1?'batch':'batches')+'?',
      '<p>'+ids.map(h).join(', ')+' · '+number(count)+' cards</p>'+dl(details),
      btn('Back to edit','mx-bulk-back')+btn('Confirm publish','mx-bulk-confirm','','primary'));
  });
  H.action('mx-bulk-back',()=>H.close());
  function storeBulkChanges(publish){
    if(!bulk.selected.size || !validBulkFields(publish)) return;
    const records={};
    for(const id of bulk.selected){
      const current=batch(id), previousDraft=batchDraft(id);
      const nextDraft={...(previousDraft||current.values),...bulk.changes};
      const draftKey='mx.batchdraft.'+id;
      records[draftKey]=nextDraft;
      if(publish){
        const values={...current.values,...bulk.changes};
        if(!current.published || Object.keys(bulk.changes).some(k=>JSON.stringify(current.values[k])!==JSON.stringify(values[k]))){
          records['mx.batch.'+id]=publishedBatch(current,values);
        }
        const remaining=Object.keys(nextDraft).some(key=>JSON.stringify(nextDraft[key])!==JSON.stringify(values[key]));
        records[draftKey]=remaining?{...values,...nextDraft}:null;
      }
    }
    try { H.saveBatchRecords(records); }
    catch { showBulkError('Browser storage is unavailable. Try saving again.'); return; }
    const count=bulk.selected.size;
    bulk.selected.clear();
    H.go(returnToBatches());
    H.toast((publish?'Published to ':'Saved drafts for ')+count+(count===1?' batch.':' batches.'));
  }
  async function applyBulk(publish){
    if(bulk.saving || !validBulkFields(publish)) return;
    bulk.saving=true;
    try {
      if(navigator.locks){
        const key=bulk.editorKey;
        await navigator.locks.request('hommio.bulk.'+H.channel(),()=>{
          if(editingMultiple() && bulk.editorKey===key) storeBulkChanges(publish);
        });
      }
      else storeBulkChanges(publish);
    } finally { bulk.saving=false; }
  }
  H.action('mx-bulk-save',()=>liveFulfillment ? H.toast('Batch experience drafts are not enabled for registered cards.') : applyBulk(false));
  H.action('mx-bulk-confirm',()=>applyBulk(true));

  const batchesPerPage=25;
  const packing={query:'',found:null,error:'',open:'',scope:null,page:0};
  const packingPageFor=(boxes, id)=>Math.floor(Math.max(0,boxes.findIndex(box=>box.id===id))/batchesPerPage);
  function packingView(orderId,boxId='') {
    const order=orders.find(row=>row.id===orderId);
    if(order?.channelRegistrationPending)return H.empty(pendingChannelLabel,'Batches become available after the sales channel is registered.');
    const scopeKey=orderId+'/'+boxId;
    const boxes=boxesByOrder.get(orderId)||[];
    if(packing.scope!==scopeKey){
      const open=boxes.find(box=>box.id===boxId || (!H.live && box.id===normalizeBatchSearch(boxId)))?.id || '';
      Object.assign(packing,{query:'',found:null,error:'',open,scope:scopeKey,page:packingPageFor(boxes,open)});
    }
    packing.page=Math.min(packing.page,Math.max(0,Math.ceil(boxes.length/batchesPerPage)-1));
    const first=packing.page*batchesPerPage;
    const visible=boxes.slice(first,first+batchesPerPage);
    const orderList=order?[order]:[];
    const example=boxes[0]?.serials[0];
    const controls='<form class="mx-lookup" data-mx-lookup>'+field('Search serial number','<input type="search" id="mx-serial" value="'+h(packing.query)+'" autocomplete="off" placeholder="'+(example?'e.g. '+h(example):'Serial number')+'">')+'<button type="submit" class="btn secondary">Search</button></form>';
    const result=packing.found?'<p data-sn-result>'+h(packing.query)+' is in '+route(packing.found.id,batchesPath+'/'+encodeURIComponent(packing.found.id))+'.</p>':'';
    const tools=bulkToolbar(orderId,visible.map(box=>box.id));
    const groups=orderList.map(o=>{
      return '<div class="mx-ship-order" data-packing-order="'+h(o.id)+'">'+
        (visible.length?visible.map(box=>{
          const open=packing.open===box.id;
          const actions=H.actionMenu(box.id,link('Configure',batchConfigurationPath(box.id),'secondary'),
            btn(open?'Hide SN':'Show SN','mx-box-toggle','data-id="'+h(box.id)+'" aria-expanded="'+open+'"','ghost'));
          return '<article data-box-id="'+h(box.id)+'" data-packed="'+box.serials.length+'"><div class="mx-box-line">'+batchCheckbox(box.id)+'<strong>'+h(box.code || box.id)+'</strong><span>'+number(box.quantity ?? box.serials.length)+' packed / '+number(box.capacity)+' capacity</span>'+actions+'</div>'+
            (open?'<ul class="mx-serials">'+box.serials.map(sn=>'<li data-sn>'+h(sn)+'</li>').join('')+'</ul>':'')+'</article>';
        }).join(''):'<p>No batches on this order yet.</p>')+'</div>';
    }).join('');
    return '<section class="panel mx-packing"><div class="panel-body">'+(liveFulfillment?'':mock('This manifest, capacity and card serials are example warehouse data.'))+
      controls+'<p class="small muted">Brand default capacity · '+number(defaultCapacity)+' cards per batch</p>'+result+
      (packing.error?'<p role="alert">'+h(packing.error)+'</p>':'')+tools+(groups||'<p>No batches on this channel for that order.</p>')+'</div>'+
      H.listFooter(boxes.length,'batch',{plural:'batches',size:batchesPerPage,page:packing.page,action:'mx-packing-page'})+'</section>';
  }
  document.addEventListener?.('submit',event=>{
    if(!event.target.matches('[data-mx-lookup]'))return;
    event.preventDefault();
    packing.query=document.getElementById('mx-serial').value.trim().toUpperCase();
    const orderId=H.ctx.query.get('order') || legacyOrders.find(order=>batchesPath+'/'+order.batch===H.ctx.path)?.id;
    const batch=serials.get(packing.query);
    packing.found=batch && (!orderId || batch.order.id===orderId) ? batch : null;
    packing.error='';
    if(!packing.found){
      packing.error=packing.query ? 'That serial number does not belong to a batch on '+(orderId?'this order.':'this channel.') : 'Enter a serial number.';
    }
    packing.open=packing.found?.id||'';
    if(packing.found)packing.page=packingPageFor(boxesByOrder.get(orderId)||[],packing.open);
    H.render();
    if(packing.found)document.querySelector('[data-sn-result]')?.scrollIntoView({block:'nearest'});
  });
  H.action('mx-box-toggle',el=>{packing.open=packing.open===el.dataset.id?'':el.dataset.id;H.render()});
  H.action('mx-packing-page',el=>{packing.page=Math.max(0,packing.page+Number(el.dataset.value));H.render()});
  function orderBatchesHeading(id){
    const back=H.backLink('Back to order',ordersPath+'/'+encodeURIComponent(id),{className:'order-batches-back'});
    return H.head({title:'Order Batches',desc:id,back});
  }
  H.page(batchesPath,(path,query)=>{
    if(!fulfillmentReady)return H.head({title:'Batches'})+sourceWait();
    if(path===bulkPath) return selectedConfiguration(query);
    const segment=path.slice(batchesPath.length+1);
    let id;
    try { id=decodeURIComponent(segment); } catch { return notFound('Batch',batchesPath,'View batches'); }
    if (!id) {
      ui.batchId='';
      const selectedOrder=query.get('order');
      if(selectedOrder)return orderBatchesHeading(selectedOrder)+packingView(selectedOrder,query.get('batch')||query.get('box')||'');
      const needle=getFilters('batches').query.trim().toUpperCase();
      const match=serials.get(needle);
      const summaries=liveFulfillment?batchSummaries():H.magnetSummary().batches.map(b=>batchDraft(b.id)?{...b,status:'Draft'}:b);
      const rows=filterRows('batches',summaries,b=>
        [b.id,b.name,ordersByBatch[b.id].id,ordersByBatch[b.id].boxCode,match?.id===b.id ? needle : ''].join(' '));
      if(liveFulfillment)return liveBatchDirectory(rows);
      return H.head({title:'Batches',...listControls('batches')})+'<section class="panel mx-batch-directory">'+
        (rows.length ? table([
          ['Batch ID','The unique identifier of this fulfillment batch. Select it to view the batch.'],
          ['Order','The order associated with the batch. Select its ID to view the order.'],
          ['Magnet Quantity','The number of magnets assigned to this batch.'],
          ['DeliveryStatus','The fulfillment status of the associated order. Its batches share the same delivery status.'],
          ['ConfigurationStatus','The state of the batch experience configuration, such as Draft or Published.'],
          ['Last updated','The most recent update date recorded for the batch configuration.']
        ],rows.map(b=>{
          const order=ordersByBatch[b.id];
          const detail=batchDetailPath(b.id);
          return tr([route(b.id,detail),route(order.id,ordersPath+'/'+encodeURIComponent(order.id)),number(b.quantity),
            badge(order.status),badge(b.status),date(batch(b.id).updated)],detail,true);
        }).join('')) : noResults('batches'))+H.listFooter(rows.length,'batch',{plural:'batches'})+'</section>';
    }
    // Old sample bookmarks referred to all boxes in an order.
    const legacyOrder=legacyOrders.find(order=>order.batch===id);
    if(legacyOrder)return orderBatchesHeading(legacyOrder.id)+packingView(legacyOrder.id);
    if (!ordersByBatch[id]) return notFound('Batch',batchesPath,'View batches');
    if (ui.batchId!==id) { ui.batchId=id;ui.cardQuery='';ui.cardPage=0; }
    ui.editing=query.get('tab')==='Experience' && query.get('edit')==='1';
    ui.tab=query.get('tab')==='Cards'?'Cards':'Overview';
    return batchDetail();
  });
  function batchTabs(current) {
    return '<nav class="tabs mx-tabs" aria-label="Batch details">'+['Overview','Cards'].map(t=>'<button class="tab '+(current===t?'active':'')+'" data-do="mx-tab" data-tab="'+t+'" aria-current="'+(current===t?'page':'false')+'">'+t+'</button>').join('')+'</nav>';
  }
  function batchConfiguration(ids){
    const multiple=ids.length>1;
    const actions=multiple
      ? link('Cancel',returnToBatches(),'ghost')+H.actionMenu('selected batches',btn('Save drafts','mx-bulk-save'),btn('Review and publish','mx-bulk-review','','primary'))
      : H.actionMenu({name:ids[0],showSingle:true},btn('Publish','mx-publish','','primary'));
    const rows=ids.map(id=>{
      const o=ordersByBatch[id];
      return tr(['<strong data-config-batch>'+h(id)+'</strong><small>'+h(o.template)+'</small>',
        route(o.id,ordersPath+'/'+encodeURIComponent(o.id)),number(o.quantity)]);
    }).join('');
    const info='<div class="panel mx-config-info"><table class="data-table" aria-label="Batch information"><thead><tr>'+
      H.columnHeaders([
        ['Batch','The batch ID and magnet template for this configuration.'],
        ['Order','The order associated with the batch.'],
        ['Cards','The number of magnets assigned to this batch.']
      ])+'</tr></thead><tbody>'+rows+'</tbody></table></div>';
    const error=multiple && bulk.error ? '<p data-bulk-error class="res-error" role="alert" tabindex="-1">'+h(bulk.error)+'</p>' : '';
    const nav=multiple?'':batchTabs();
    return H.head({title:'Batch configuration',preview:multiple?undefined:{action:'mx-preview'},actions:mock(listScope.batches)+actions})+info+nav+
      panel('Default experience',error+experienceEditor(false,multiple?ids:null));
  }
  const batchOverviewHelp={
    'Batch ID':'The printed box code, or the batch reference if there is no box code.',
    'Related order':'The order this batch is part of. Select the order number to view it.',
    'Quantity':'The number of magnets registered in this batch.',
    'Fulfillment':'The production and delivery stage of the related order.',
    'Registration':'Registered serial numbers compared with the expected quantity when it is known. Box capacity is not used.',
    'Experience':'Checks whether registered cards can reach the store. Confirm a physical sample separately in Setup.',
  };
  function registration(order){
    if(!order.quantity)return 'Not registered';
    if(!Number.isSafeInteger(order.expected)||order.expected<=0)return number(order.quantity)+' registered';
    if(order.quantity>order.expected)return 'Check quantity';
    return order.quantity===order.expected?'Registered':'Partially registered';
  }
  function experience(order){
    if(!order.quantity)return badge('Awaiting registration');
    return '<span data-batch-experience>'+badge('Checking…')+'</span>';
  }
  function liveBatchDirectory(rows){
    return H.head({title:'Batches',...listControls('batches')})+'<section class="panel mx-batch-directory">'+
      (rows.length?table(Object.entries(batchOverviewHelp),rows.map(row=>{
        const order=ordersByBatch[row.id], detail=batchDetailPath(row.id);
        return tr([route(order.boxCode||row.id,detail),route(order.id,ordersPath+'/'+encodeURIComponent(order.id)),
          number(order.quantity),badge(order.status||'Unknown'),badge(registration(order)),experience(order)],detail,true);
      }).join('')):noResults('batches'))+H.listFooter(rows.length,'batch',{plural:'batches'})+'</section>';
  }
  let experienceRead;
  H.afterRender(()=>{
    const nodes=document.querySelectorAll('[data-batch-experience]');
    if(!nodes.length)return;
    const channel=H.channel();
    if(experienceRead?.channel!==channel){
      const request=fetch('/api/admin/setup-status?view=checklist&channel='+channel+'&readiness=1&scope=experience',
        {credentials:'same-origin',cache:'no-store'}).then(response=>response.ok?response.json():null)
        .then(data=>data?.experienceReady).catch(()=>null);
      experienceRead={channel,request};
      request.finally(()=>{if(experienceRead?.request===request)experienceRead=null;});
    }
    experienceRead.request.then(ready=>{
      if(channel!==H.channel())return;
      for(const node of nodes)if(node.isConnected){
        node.innerHTML=ready===true?badge('Ready','green'):ready===false?badge('Needs attention','amber'):badge('Could not verify','amber');
      }
    });
  });
  function batchDetail() {
    if(ui.editing) return batchConfiguration([ui.batchId]);
    const o=orderFor();
    const quantity=number(o.quantity)+(o.quantity===1?' magnet':' magnets');
    const source=o.live?'':mock('The batch identifier, template, order and quantity are sample fulfillment data.');
    const displayId=o.boxCode||o.batch;
    const head=H.head({crumb:'Magnets / Batches / '+displayId,title:displayId,desc:quantity,actions:source})+batchTabs(ui.tab);
    if(ui.tab==='Cards') return head+cardsTab();
    const setup=liveFulfillment && o.quantity && H.setup?.capture('batch');
    const action=setup?btn('Confirm distribution','mx-setup-batch','data-id="'+h(o.batch)+'"','primary'):'';
    const setupError=setup?'<p class="res-error" data-batch-setup-error role="alert" hidden></p>':'';
    const fields=[['Batch ID',h(displayId)],['Related order',route(o.id,ordersPath+'/'+encodeURIComponent(o.id))],['Quantity',quantity]];
    if(liveFulfillment){
      fields.push(['Fulfillment',badge(o.status||'Unknown')],['Registration',badge(registration(o))],['Experience',experience(o)]);
      return head+panel('Batch overview',dl(fields,batchOverviewHelp)+setupError,action);
    }
    fields.push(['Batch status',badge(o.status)],['Configuration status',badge(batch(ui.batchId).published?'Published':'Needs configuration')]);
    return head+panel('Batch overview',dl(fields));
  }
  H.action('mx-setup-batch',async el=>{
    const setup=H.setup?.capture('batch');
    if(!setup)return;
    el.disabled=true;
    try {
      await H.setup.confirmBatch(el.dataset.id);
      if(!await H.setup.complete('batch',el.dataset.id,setup))H.toast('Batch configuration saved.');
    } catch(error) {
      const notice=document.querySelector('[data-batch-setup-error]');
      if(notice){notice.hidden=false;notice.textContent=error.message;}
    } finally {if(el.isConnected)el.disabled=false;}
  });
  function cardsTab() {
    const query=normalizeBatchSearch(ui.cardQuery);
    const list=households.filter(p=>p.batch===ui.batchId && [p.id,p.card,p.sn,p.batch].join(' ').toUpperCase().includes(query));
    const size=12,page=ui.cardPage;
    return '<section class="panel"><div class="toolbar"><input aria-label="Search cards or households" placeholder="Card, SN, batch or household…" value="'+h(ui.cardQuery)+'" data-input="mx-card-search">'+(liveFulfillment?'':mock('Card IDs and counts come from simulated households.'))+'</div>'+
      (list.length?table([['Card ID','The code that identifies a magnet in this batch. Select it to view its details.']],list.slice(page*size,(page+1)*size).map(p=>{
        const action='data-id="'+h(p.id)+'"';
        return '<tr data-do="mx-card-detail" '+action+'><td>'+btn(p.card,'mx-card-detail',action,'ghost')+'</td></tr>';
      }).join('')):H.empty('No matching cards','Try another card, household, serial number or batch.',btn('Clear search','mx-card-clear')))+
      H.listFooter(list.length,'card',{size,page,action:'mx-card-page'})+'</section>';
  }
  H.action('mx-card-page',el=>{ui.cardPage+=Number(el.dataset.value);H.render()});
  H.action('mx-card-clear',()=>{ui.cardQuery='';ui.cardPage=0;H.render()});
  H.action('mx-card-search',el=>{ui.cardQuery=el.value;ui.cardPage=0;keepTyping('[data-input="mx-card-search"]',el.value)});
  H.action('mx-card-detail',el=>{
    const card=households.find(row=>row.id===el.dataset.id);
    const notice=card.live?'':mock('The card, household and batch in this drawer are simulated.');
    H.drawer(card.card,notice+dl([
      ['Household',card.live?h(card.sn)+' <small class="muted">Card-based household</small>':h(card.id)],
      ['Serial number',card.sn],
      ['Batch',route(ordersByBatch[card.batch]?.boxCode||card.batch,batchRange(ordersByBatch[card.batch])+'&batch='+encodeURIComponent(card.batch))]
    ]),btn('Close','mx-close'));
  });
  function openBatchTab(tab) {
    H.go(batchDetailPath(ui.batchId)+(tab==='Cards'?'?tab=Cards':''));
  }
  H.action('mx-tab',el=>openBatchTab(el.dataset.tab));
  H.action('mx-close',()=>H.close());

  function defaultBannerRow(banner) {
    const replace=canWriteBannerConfig()
      ? H.actionMenu({name:'Default Banner',showSingle:true},btn('Replace','mx-default-replace')) : '—';
    return tr(['<div class="mx-default-banner-name"><strong>Default Banner</strong>'+badge('Default','info')+
      '<small class="mx-meta">'+(campaigns().some(c=>c.ai)?'Also shown after 1–4 matching banners when an AI banner is included.':'Shown only when no other banner matches.')+'</small></div>',
      '—','—',badge('Active','green'),'—',date(time.displayDay(banner.updatedAt)),replace],'',false,true);
  }
  const creativeStep=2, reviewStep=3;
  const stepNames=['Basic Information','Audience','Creative','Review & Publish'];
  const stepKeys=['basic','audience','creative','review'];
  function selectCampaignStep(step) {
    ui.step=step;
    if(liveFulfillment){
      const url=new URL(location.href);
      url.searchParams.set('step',stepKeys[step]);
      history.replaceState(history.state,'',url);
    }
  }
  function klaviyoChooser(campaigns) {
    if(!campaigns.length)return H.empty('No campaigns available','No unarchived campaigns in this account.');
    const columns=['Campaign Name','Email Subject','Status','Included Audience','Excluded Audience','Last Updated'];
    const audiences=values=>!Array.isArray(values)?'<span class="muted">Unknown</span>':
      values.length?values.map(value=>'<div>'+h(value)+'</div>').join(''):'<span class="muted">None</span>';
    const rows=campaigns.map(row=>{
      const status=row.status?row.status.toLowerCase().replace(/_/g,' ').replace(/^./,s=>s.toUpperCase()):'Unknown';
      const choose='<button type="button" class="mx-source-name" data-do="mx-klaviyo-import" data-id="'+h(row.id)+'">'+h(row.name)+'</button>';
      return tr([choose,h(row.subject||'—'),badge(status),audiences(row.included),audiences(row.excluded),
        row.updatedAt&&Number.isFinite(Date.parse(row.updatedAt))?h(stamp(row.updatedAt)):'—']);
    }).join('');
    return '<p class="mx-source-help muted">Select a campaign name to open it in Banners. Status shows email delivery in Klaviyo.</p>'+
      '<div class="table-scroll mx-source-list" tabindex="0" role="region" aria-label="Klaviyo campaigns">'+
      '<table class="data-table"><thead><tr>'+columns.map(label=>'<th scope="col">'+label+'</th>').join('')+
      '</tr></thead><tbody>'+rows+'</tbody></table></div>';
  }
  const klaviyoScope=()=>JSON.stringify([window.brandAccount?.authUser?.id,window.brandAccount?.customer?.id,H.channel()]);
  let sourceRead;
  function readKlaviyoSources(refresh=false) {
    const scope=klaviyoScope();
    if(!refresh&&sourceRead?.scope===scope&&Date.now()-sourceRead.started<60000)return sourceRead.request;
    const request=campaignRead('/klaviyo');
    sourceRead={scope,started:Date.now(),request};
    request.catch(()=>{if(sourceRead?.request===request)sourceRead=null;});
    return request;
  }
  // klaviyoImport identifies a supported channel. Check the current workspace only on intent.
  async function canImportSource(current) {
    if(!current()||H.channel()!=='dtc'||!canWriteBannerConfig())return false;
    const status=async provider=>{
      const response=await fetch('/api/admin/integration-status?provider='+provider+'&channel=dtc',
        {credentials:'same-origin',cache:'no-store'});
      if(!response.ok)return 'unknown';
      const result=await response.json();
      return result.channel==='dtc'?result.providers?.[provider]?.status:'unknown';
    };
    const [klaviyo,shopify]=await Promise.all(['klaviyo','shopify'].map(id=>status(id).catch(()=>'unknown')));
    if(!current())return false;
    // A stored Klaviyo OAuth grant can refresh its expired access token in campaignReader.
    if(['connected','refresh_required'].includes(klaviyo)&&shopify==='connected')return true;
    sourceRead=null;
    const missing=shopify==='disconnected'?'Shopify':klaviyo==='disconnected'?'Klaviyo':'';
    const close=btn('Close','mx-close');
    if(missing)H.dialog('Connect your store',H.connectionGuide(missing.toLowerCase(),'import a Klaviyo campaign',{canWrite:true}),close);
    else H.dialog('Connection unavailable','<p role="alert">We couldn’t check your store connections.</p>',
      close+btn('Try again','mx-klaviyo-sources','data-refresh="true"'));
    return false;
  }
  H.action('mx-klaviyo-sources',async el=>{
    const scope=klaviyoScope();
    const refresh=el.dataset.refresh==='true';
    const title='Choose a Klaviyo campaign',close=btn('Close','mx-close');
    H.dialog(title,'<p class="callout" data-source-loading role="status">Loading campaigns…</p>',close);
    const loading=document.querySelector('#overlay [data-source-loading]');
    const current=()=>loading?.closest('dialog[open]')&&H.ctx.path===campaignsPath&&scope===klaviyoScope();
    try {
      if(!await canImportSource(current))return;
      const {campaigns}=await readKlaviyoSources(refresh);
      if(current()) H.dialog(title,klaviyoChooser(campaigns),btn('Refresh','mx-klaviyo-sources','data-refresh="true"','ghost')+close);
    } catch(error) {
      if(!current())return;
      if(error.status===409){
        const facts=await H.readProviderFacts().catch(()=>({}));
        if(!current())return;
        const provider=facts.shopify?.status==='connected'?'klaviyo':'shopify';
        const status=facts[provider]?.status;
        const canWrite=canWriteBannerConfig();
        if(status==='disconnected'||(provider==='shopify'&&status==='refresh_required')){
          const purpose=provider==='shopify'?'import a Banner from Klaviyo':'import a Banner and its audience segments';
          H.dialog('Import from Klaviyo',H.connectionGuide(provider,purpose,{canWrite,reconnect:status==='refresh_required'}),close);
          return;
        }
        if(provider==='klaviyo'&&['connected','refresh_required'].includes(status)){
          const message=canWrite?error.message:'Ask your brand administrator to check the Klaviyo connection.';
          const action=canWrite?btn('Reconnect Klaviyo','mx-klaviyo-authorize','','primary'):'';
          H.dialog('Import from Klaviyo',H.guide(message,action),close);
          return;
        }
      }
      H.dialog('Import unavailable','<p role="alert">'+h(error.message)+'</p>',
        btn('Try again','mx-klaviyo-sources','data-refresh="true"')+close);
    }
  });
  H.action('mx-klaviyo-authorize',async el=>{
    el.disabled=true;
    try {
      const response=await fetch('/api/klaviyo/oauth/start',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});
      const result=await response.json();
      if(!response.ok||!result.authorizeUrl)throw Error(result.error||'Could not start authorization.');
      location.assign(result.authorizeUrl);
    } catch(error){ H.dialog('Authorization unavailable','<p role="alert">'+h(error.message)+'</p>',btn('Close','mx-close')); }
  });
  H.action('mx-klaviyo-import',async el=>{
    const scope=klaviyoScope();
    const current=()=>el.closest('dialog[open]')&&H.ctx.path===campaignsPath&&scope===klaviyoScope();
    el.disabled=true;
    try {
      if(!await canImportSource(current))return;
      const saved=await campaignRead('/klaviyo',{id:el.dataset.id});
      if(current()){ H.close();sourceRead=null;liveCampaign.data=null;H.go(campaignsPath+'/'+saved.id); }
    } catch(error) { if(current()) H.dialog('Import unavailable','<p role="alert">'+h(error.message)+'</p>',btn('Close','mx-close')); }
  });
  function duplicateBanner(c,useDraft){
    if(!canDuplicate(c))return;
    const source=useDraft?campaignEditorFields(c.savedDraft):c;
    const now=Date.now();
    const copy=clone(source);
    for(const key of ['ai','updated','updatedAt','revision','savedDraft','matchCount','bannerThumbnails','sourceRestricted','surveyReward'])delete copy[key];
    Object.assign(copy,scheduleFields(new Date(now).toISOString(),new Date(now+7*86400000).toISOString()),{
      id:'new',isCopy:true,creationKey:crypto.randomUUID(),status:'Draft',name:copy.name.slice(0,93)+' (Copy)',audienceSummary:null
    });
    for(const group of copy.audienceGroups||[]){
      group.id=crypto.randomUUID();
      if(!group.audienceId){
        group.name=(group.name||'Audience').slice(0,80)+' (Copy '+group.id.slice(0,6)+')';
        group.libraryCandidate=true;
      }
    }
    ui.cKey='';ui.bannerEdit=null;
    liveCampaign.drafts.set('new',clearBannerCoupons(copy));
    H.go(campaignsPath+'/new?copy='+copy.creationKey);
  }
  function canDuplicate(c){
    return canWriteBannerConfig()&&c&&!c.localOnly&&!c.ai?.generating&&!c.sourceRestricted&&
      ![c,c.savedDraft].some(version=>version?.audienceGroups?.some(group=>group.pilotSn));
  }
  H.action('mx-duplicate',el=>{
    const c=campaign(el.dataset.id);
    if(!canDuplicate(c))return;
    if(c.status!=='Draft'&&c.savedDraft&&!el.dataset.source){
      const attrs='data-id="'+h(c.id)+'" data-source=';
      H.dialog('Duplicate banner','<p>'+h(c.name)+' has unpublished changes. Choose the version to copy.</p>',
        btn('Cancel','mx-close')+btn('Use draft','mx-duplicate',attrs+'"draft"')+btn('Use published version','mx-duplicate',attrs+'"published"','primary'));
      return;
    }
    duplicateBanner(c,el.dataset.source==='draft');
  });
  H.action('mx-fix-audience',el=>{
    if(!canWriteBannerConfig())return;
    ui.manage=false;selectCampaignStep(1);H.render();
    const card=document.querySelector('[data-audience-card="'+CSS.escape(el.dataset.id)+'"]');
    card?.scrollIntoView({block:'center'});
    card?.querySelector('select,button')?.focus({preventScroll:true});
  });
  function bannerRowActions(c,path){
    const attrs='data-id="'+h(c.id)+'"';
    if(!liveFulfillment)return canEditEnded(c)?btn('Edit','mx-go','data-path="'+h(path+'?edit=1')+'"'):H.actionMenu(c.name,...statusButtons(c));
    if(c.localOnly)return '—';
    if(!canWriteBannerConfig()||c.ai?.generating)return '—';
    const edit=btn('Edit','mx-go','data-path="'+h(path+'?edit=1')+'"','ghost');
    const duplicate=canDuplicate(c)?btn('Duplicate','mx-duplicate',attrs,'ghost'):'';
    const publish=canPublishFromList(c)?H.button('Publish','mx-list-publish',{attrs:{
      'aria-label':'Publish '+(c.name||'Untitled banner'),'data-id':c.id,disabled:liveCampaign.writing
    }}):'';
    return '<div class="mx-banner-actions-row">'+edit+duplicate+publish+H.actionMenu(c.name,...statusButtons(c))+'</div>';
  }
  // Keep the proposed weights separate from both the editor and the published list.
  let priorityBoard;
  const boardScope=()=>[window.brandAccount?.authUser?.id,window.brandAccount?.customer?.id,H.channel()].join('/');
  function newPriorityBoard(rows,drafts){
    const eligible=rows.filter(c=>!c.localOnly&&!c.ai?.generating&&!liveCampaign.drafts.get(c.id)?.localEdits&&c.status!=='Ended'&&
      (c.status==='Draft'?c.savedDraft:!c.savedDraft));
    const draftCount=eligible.filter(c=>c.status==='Draft').length;
    const isDraft=drafts??(draftCount>0&&draftCount===eligible.length);
    return {scope:boardScope(),isDraft,draftCount,liveCount:eligible.length-draftCount,
      rows:eligible.filter(c=>(c.status==='Draft')===isDraft).sort((a,b)=>a.id.localeCompare(b.id)),
      selected:new Set(),changes:new Map(),level:5,error:''};
  }
  function renderPriorities(board){
    const {rows,selected,changes,isDraft,draftCount,liveCount}=board;
    const disabled=liveCampaign.writing?' disabled':'';
    const weight=c=>changes.get(c.id)??Number(c.priority);
    const groupButton=(label,count,draft)=>btn(label+' ('+count+')','mx-priority-group',
      'data-drafts="'+draft+'" aria-pressed="'+(draft===isDraft)+'"'+(changes.size||!count?' disabled':disabled),draft===isDraft?'secondary':'ghost');
    const levels=[5,4,3,2,1];
    if(rows.some(c=>!validCampaignPriority(weight(c))))levels.push(0);
    const groups=levels.map(level=>{
      const entries=rows.filter(c=>level?weight(c)===level:!validCampaignPriority(weight(c)));
      const label=level?'Priority '+level+(level===5?' · Highest':level===1?' · Lowest':''):'Choose a valid priority';
      return '<section class="mx-weight-group" '+(level?'data-priority-level="'+level+'"':'')+'><h3>'+label+'</h3><div>'+
        entries.map(c=>'<label draggable="true" data-weight-id="'+h(c.id)+'"><input type="checkbox" data-change="mx-weight-select" value="'+h(c.id)+'"'+
          (selected.has(c.id)?' checked':'')+disabled+'><span>'+h(c.name)+'</span>'+badge(c.status)+
          (changes.has(c.id)?'<small>'+h(c.priority)+' → '+weight(c)+'</small>':'')+'</label>').join('')+
        (entries.length?'':'<span class="muted">Drop banners here</span>')+'</div></section>';
    }).join('');
    const info='Drag between levels or select banners and set a priority. Higher values appear first. Each card shows up to five matching banners.';
    return H.head({title:'Manage priority',desc:info,actions:btn('Cancel','mx-weight-cancel',disabled)})+
      '<section class="panel mx-weights" data-priority-board><div class="mx-weight-bar">'+
      groupButton('Live, scheduled & paused',liveCount,false)+groupButton('Drafts',draftCount,true)+'</div>'+
      '<p class="muted">Save or reset changes before switching groups. Ended banners, unsaved edits and live banners with pending drafts are excluded.</p>'+
      '<div class="mx-weight-bar"><span role="status" data-weight-count>'+selected.size+' selected</span>'+
      select([5,4,3,2,1].map(n=>[n,'Priority '+n]),board.level,'aria-label="New priority" data-change="mx-weight-level"'+disabled)+
      btn('Set priority','mx-weight-set',selected.size?disabled:'disabled')+
      btn('Reset','mx-weight-reset',changes.size?disabled:'disabled','ghost')+
      btn('Review changes','mx-weight-review',changes.size?disabled:'disabled','primary')+'</div>'+
      (board.error?'<div class="mx-validation" role="alert">'+h(board.error)+btn('Refresh','mx-weight-refresh')+'</div>':'')+
      (rows.length?groups:'<p>No eligible banners in this group.</p>')+'</section>';
  }
  function moveWeights(ids,level){
    if(liveCampaign.writing||!priorityBoard||!validCampaignPriority(level))return;
    const board=priorityBoard;
    for(const row of board.rows){
      if(!ids.has(row.id))continue;
      if(Number(row.priority)===level)board.changes.delete(row.id);
      else board.changes.set(row.id,level);
    }
    board.selected.clear();H.render();
  }
  H.action('mx-weight-select',el=>{
    const selected=priorityBoard.selected;
    if(el.checked)selected.add(el.value);else selected.delete(el.value);
    const board=el.closest('[data-priority-board]');
    board.querySelector('[data-weight-count]').textContent=selected.size+' selected';
    board.querySelector('[data-do="mx-weight-set"]').disabled=!selected.size;
  });
  H.action('mx-weight-level',el=>{priorityBoard.level=Number(el.value);});
  H.action('mx-weight-set',()=>moveWeights(priorityBoard.selected,priorityBoard.level));
  H.action('mx-weight-reset',()=>{priorityBoard.changes.clear();priorityBoard.selected.clear();H.render();});
  H.action('mx-weight-cancel',()=>{priorityBoard=null;H.go(campaignsPath);});
  H.action('mx-weight-refresh',()=>{priorityBoard=null;liveCampaign.data=null;H.render();});
  H.action('mx-priority-group',el=>{
    if(priorityBoard.changes.size)return;
    priorityBoard=newPriorityBoard(campaigns(),el.dataset.drafts==='true');H.render();
  });
  H.afterRender(()=>{
    const panel=document.querySelector('[data-priority-board]');
    if(!panel)return;
    panel.ondragstart=event=>{
      const id=event.target.closest('[data-weight-id]')?.dataset.weightId;
      if(!id||liveCampaign.writing)return;
      event.dataTransfer.setData('application/x-hommio-banner',id);
      event.dataTransfer.effectAllowed='move';
    };
    for(const level of panel.querySelectorAll('[data-priority-level]')){
      level.ondragover=event=>{
        if(!event.dataTransfer.types.includes('application/x-hommio-banner'))return;
        event.preventDefault();level.classList.add('is-over');
      };
      level.ondragleave=event=>{if(!level.contains(event.relatedTarget))level.classList.remove('is-over');};
      level.ondrop=event=>{
        event.preventDefault();level.classList.remove('is-over');
        const id=event.dataTransfer.getData('application/x-hommio-banner');
        if(id)moveWeights(priorityBoard.selected.has(id)?priorityBoard.selected:new Set([id]),Number(level.dataset.priorityLevel));
      };
    }
  });
  H.action('mx-weight-review',()=>{
    const board=priorityBoard;
    if(!board.changes.size||liveCampaign.writing)return;
    const entries=board.rows.filter(c=>board.changes.has(c.id)).map(c=>{
      const when={Draft:'Draft only',Paused:'On resume',Scheduled:'At scheduled start',Active:'Immediately'}[c.status];
      return '<li><strong>'+h(c.name)+'</strong> · '+h(c.priority)+' → '+board.changes.get(c.id)+' · '+when+'</li>';
    });
    H.dialog('Review priority changes','<ul class="mx-weight-confirm">'+entries.join('')+'</ul>',
      btn('Cancel','mx-close')+btn('Save changes','mx-weight-save','','primary'));
  });
  H.action('mx-weight-save',async()=>{
    const board=priorityBoard;
    if(!board?.changes.size||board.scope!==boardScope()||!canWriteBannerConfig()||liveCampaign.writing)return;
    const changes=board.rows.filter(c=>board.changes.has(c.id)).map(({id,revision,status})=>
      ({id,revision,status,priority:board.changes.get(id)}));
    liveCampaign.writing=true;H.close();H.render();
    try{
      await campaignRead('',{action:'priorities',changes});
      if(board.scope!==boardScope())return;
      for(const {id} of changes)if(!liveCampaign.drafts.get(id)?.localEdits)liveCampaign.drafts.delete(id);
      liveCampaign.data=null;
      if(priorityBoard===board){priorityBoard=null;H.go(campaignsPath);H.toast('Priorities saved.');}
    }catch(error){board.error=error.message;}
    finally{liveCampaign.writing=false;H.render();}
  });
  let sandboxStatusTimer;
  function bannerDirectory(query,local=false){
    ui.cKey='';
    audienceLoad=null;
    const saved=local?readNewBannerSession():null;
    clearTimeout(sandboxStatusTimer);
    if(saved?.sandboxPublication){
      localizeDraft(saved);
      // Reapply the current status filter at the start and just after the inclusive end.
      const {startsAt,endsAt}=saved.sandboxPublication;
      const boundary=saved.status==='Scheduled'?Date.parse(startsAt):Date.parse(endsAt)+1;
      if(saved.status!=='Ended'&&Number.isFinite(boundary)){
        sandboxStatusTimer=setTimeout(()=>{
          if(H.ctx.path===campaignsPath&&H.amazonEnvironment?.active())H.render();
        },Math.min(2147483647,Math.max(1,boundary-Date.now())));
      }
    }
    const channelCampaigns=local?(saved?[saved]:[]):campaigns();
    if(!local&&query.get('manage')==='priority'&&canWriteBannerConfig()){
      if(priorityBoard?.scope!==boardScope())priorityBoard=newPriorityBoard(channelCampaigns);
      return renderPriorities(priorityBoard);
    }
    priorityBoard=null;
    const rows=filterRows('campaigns',channelCampaigns,c=>[c.name,c.id,...c.conditions.map(r=>r.val)].join(' '))
      .sort((first,second)=>Number(second.status==='Active')-Number(first.status==='Active'));
    const mixedNames=rows.some(c=>!seedNameScope(c));
    const defaultRow=!local&&liveFulfillment&&liveCampaign.data?.defaultBanner ? defaultBannerRow(liveCampaign.data.defaultBanner) : '';
    const showBannerHeader=liveFulfillment&&canWriteBannerConfig();
    const createManual=link('Create Banner',campaignsPath+'/new'+(liveFulfillment?'?fresh=1':''),'primary');
    const imported=liveFulfillment&&H.channel()==='dtc'&&liveCampaign.data?.klaviyoImport
      ?btn('Import from Klaviyo','mx-klaviyo-sources'):'';
    const createCampaign=imported?H.choiceMenu({label:'Create Banner',variant:'primary',size:'',buttonList:true},createManual,imported):createManual;
    const emptyList=channelCampaigns.length?noResults('campaigns'):
      H.empty('No banners yet','Choose an audience, add an image and preview your first Banner.',showBannerHeader?'':createManual);
    const published=!local&&channelCampaigns.find(row=>row.id===liveCampaign.publishedId&&['Active','Scheduled'].includes(row.status));
    const next=published?H.guide('“'+published.name+'” '+(published.status==='Scheduled'?'is scheduled.':'is live.'),
      H.link('View Banner',campaignsPath+'/'+published.id),'success'):
      !channelCampaigns.length&&defaultRow?H.guide('Create your first Banner to show an offer to selected customers.',createManual):'';
    return H.head({title:showBannerHeader?'Banners':H.campaignsLabel,desc:showBannerHeader?"Create, schedule and manage your banners.":'Banner positions depend on the card. Preview a banner to see positions #1–#'+maxBannerPositions+'.',
      ...listControls('campaigns',{statuses:['Active','Scheduled','Draft','Paused','Ended'],dates:true,action:(showBannerHeader&&!local&&channelCampaigns.length?
        btn('Manage priority','mx-go','data-path="'+campaignsPath+'?manage=priority"'):'')+createCampaign})})+
      next+(local?'':(H.campaignGate?.slot('banner','list',channelCampaigns.map(c=>c.status))||'')+(H.bannerAI?.slot()||''))+
      (!local&&liveCampaign.listPublishError?'<div class="mx-validation" role="alert">'+h(liveCampaign.listPublishError)+'</div>':'')+
      '<section class="panel">'+
      (defaultRow||rows.length?table([
        [H.campaignsLabel,'The saved name of the banner. Select it to view the banner.'],
        ['Audience Name','The saved audience names or criteria that determine which magnets can see this banner.'],
        ['Matched Magnet','The number of distinct magnets matched by the audience. A magnet matching multiple rules is counted once.'],
        ['Status','The current publishing state, such as Draft, Scheduled, Active, Paused, or Ended.'],
        ['Priority','Higher values appear first when several banners match.'],
        ['Last updated','The most recent recorded update date for this banner.'],
        ['Manage','The actions available for this banner in its current state.']
      ],defaultRow+rows.map(c=>{
        const grouped=groupedAudience(c);
        const count=grouped?campaignCountLabel(c.audienceSummary?.unique):liveFulfillment?campaignCountLabel(c.matchCount):number(audience(c).length);
        const matchedMagnets=!local&&liveFulfillment&&!grouped?'<span data-campaign-count="'+h(c.id)+'">'+count+'</span>':count;
        const tags=grouped?c.audienceGroups.map(group=>chip(group.name)).join(''):
          (liveFulfillment&&c.audienceMode==='all'?chip('All cards'):c.conditions.map(r=>chip(liveFulfillment?liveConditionValue(r):r.val)).join(''));
        const path=c.ai?.generating?campaignsPath+'/ai/progress?id='+c.ai.id:campaignsPath+'/'+c.id+(c.localOnly?'?preview=local':'');
        const sampleId=liveFulfillment?'':'<small class="mx-meta">'+h(c.id)+'</small>';
        const manage=local?link('Edit',path):bannerRowActions(c,path);
        return tr(['<div>'+route(c.name||'Untitled banner',path)+(local?' '+H.amazonEnvironment.badge:c.localOnly?badge('Browser draft'):'')+
          (mixedNames?mock(seedNameScope(c)):'')+sampleId+(H.bannerAI?.origin(c)||'')+'</div>',
          tags,matchedMagnets,badge(c.status,c.status==='Ended'?'info':'neutral'),h(c.priority),date(c.updated),manage],path,true);
      }).join(''),'Banners'):emptyList)+H.listFooter(rows.length+Number(Boolean(defaultRow)),'banner')+'</section>';
  }
  H.page(campaignsPath,(path,query)=>{
    const id=path.slice(campaignsPath.length+1);
    if(H.amazonEnvironment?.active()&&!localCreation()){
      ui.cKey='';
      return bannerDirectory(query,true);
    }
    const copyKey=query.get('copy');
    if(copyKey&&id==='new'&&liveCampaign.drafts.get('new')?.creationKey!==copyKey)
      return H.empty('Copy unavailable','Return to Banners to create another copy.',link('Back to banners',campaignsPath));
    if((!copyKey||id!=='new')&&liveCampaign.drafts.get('new')?.isCopy)liveCampaign.drafts.delete('new');
    if(liveFulfillment&&id==='new'&&query.get('fresh')==='1'){
      const key=newBannerSessionKey();
      if(key){try{sessionStorage.removeItem(key);}catch{}}
      liveCampaign.drafts.delete('new');
      creativeCatalog.delete('amazon:new');
      ui.cKey='';ui.bannerEdit=null;
      query.delete('fresh');
      history.replaceState(history.state,'',H.href(path+(query.size?'?'+query:'')));
    }
    const browserDraft=query.get('preview')==='local'&&audienceSample?.getDraft(id);
    if(liveFulfillment&&id!=='new'&&query.get('preview')==='local'&&!browserDraft){
      return audienceSampleReady?notFound('Browser draft',campaignsPath,'View banners'):
        H.head({title:'Banner preview'})+'<p role="status">Loading browser draft…</p>';
    }
    const detailId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)?id:'';
    const editFromList=detailId&&query.get('edit')==='1'&&canWriteBannerConfig()&&
      liveCampaign.data?.bannerList&&!liveCampaign.data.priorityOnly&&liveCampaign.data.campaigns.some(row=>row.id===detailId);
    if(liveFulfillment&&id!=='new'&&!browserDraft&&(!hasCampaignData(id)||!id&&!liveCampaign.data?.bannerList||
        detailId&&!editFromList&&liveCampaign.data?.detailId!==detailId||liveCampaign.error)){
      return H.head({title:H.campaignsLabel})+liveLoading('load',detailId);
    }
    if (!id)return bannerDirectory(query);
    if (id!=='new' && !browserDraft && !campaign(id)) return notFound(H.campaignsLabel,campaignsPath,'View banners');
    if(id!=='new'&&liveFulfillment&&campaign(id)?.ai?.generating){
      return H.head({title:campaign(id).name,back:H.backLink('Back to Banners',campaignsPath)})+
        link('View generation progress',campaignsPath+'/ai/progress?id='+campaign(id).ai.id);
    }
    if(ui.cKey!==id) {
      ui.cKey=id;ui.error='';ui.audienceNameConflict=null;ui.step=0;
      const row=id!=='new'&&!browserDraft?campaign(id):null;
      ui.manage=Boolean(row&&row.status!=='Draft'&&!(query.get('edit')==='1'&&(canWriteBannerConfig()||canEditEnded(row))));
      if (ui.manage) ui.step=reviewStep;
      if(liveFulfillment){
        const step=query.get('step');
        if(step==='audience')ui.step=1;
        if(step==='experience'||step==='creative')ui.step=creativeStep;
        if(step==='review'&&!ui.manage)ui.step=reviewStep;
      }
    }
    return wizard();
  });
  function canEditEnded(c) {
    return c.status==='Ended'&&!c.localOnly&&(!liveFulfillment||canWriteBannerConfig());
  }
  function canPublishFromList(c) {
    return canWriteBannerConfig()&&!c?.ai&&c?.status==='Draft'&&!c.localOnly;
  }
  function showListPublishIssue(c,message,audience=false) {
    const path=campaignsPath+'/'+c.id+(audience?'?step=audience':'');
    H.dialog('Resolve before publishing','<p>'+h(message)+'</p>',
      btn('Cancel','mx-close')+link(audience?'Edit Audience':'Edit draft',path,'primary'));
  }
  H.action('mx-list-publish',el=>publishFromList(campaign(el.dataset.id)));
  async function publishFromList(c){
    if(H.ctx.path!==campaignsPath||liveCampaign.writing)return;
    if(!canPublishFromList(c))return;
    const issue=!c.savedDraft||browserAudience(c)?'Complete the saved draft before publishing.':
      basicError(c)||creativeError(c)||(Date.parse(edgeInstant(c,'end'))<=Date.now()?'Set an end time in the future.':'');
    if(issue){
      showListPublishIssue(c,issue);
      return;
    }
    if(H.campaignGate&&!await H.campaignGate.before({id:c.id,revision:c.revision,name:c.name,action:'publish'}))return;
    showPublishConfirmation('mx-list-confirm-publish','data-id="'+h(c.id)+'" data-revision="'+h(c.revision)+'"',c.name,c);
  }
  H.action('mx-list-confirm-publish',el=>{
    if(H.ctx.path!==campaignsPath||liveCampaign.writing)return;
    const c=campaign(el.dataset.id);
    if(!canPublishFromList(c)||String(c.revision)!==el.dataset.revision)return;
    void writeCampaign('publish',c,{fromList:true});
  });
  function statusButtons(c) {
    const verbs={Active:['Pause','End'],Scheduled:['Pause','End'],Paused:['Resume','End']};
    return (verbs[c.status]||[]).map(v=>btn(v,'mx-status','data-id="'+h(c.id)+'" data-verb="'+v+'"'+(liveFulfillment&&liveCampaign.writing?' disabled':''),v==='End'?'danger':'ghost'));
  }
  H.action('mx-status',async el=>{
    const c=campaign(el.dataset.id),verb=el.dataset.verb;
    if(verb==='Resume'&&H.campaignGate&&!await H.campaignGate.before({id:c.id,revision:c.revision,name:c.name,action:'resume'}))return;
    if(verb==='End') H.dialog('End Banner?', (liveFulfillment?'':mock('Ending the banner changes local delivery to the sample household audience.'))+'<p>'+h(c.name)+' will stop matching households. Its configuration remains available for review.</p>',
      btn('Cancel','mx-close')+btn('End Banner','mx-status-apply','data-id="'+h(c.id)+'" data-verb="End"','primary'));
    else updateStatus(c,verb);
  });
  H.action('mx-status-apply',el=>{H.close();updateStatus(campaign(el.dataset.id),el.dataset.verb)});
  function updateStatus(c,verb) {
    if(liveFulfillment){void writeCampaign(verb.toLowerCase(),c);return;}
    if(verb==='Resume' && rewardConflict(c)){
      H.toast(rewardConflictMessage(c));return;
    }
    c.status=verb==='Pause'?'Paused':verb==='End'?'Ended':windowStatus(c);
    c.updated=sampleDay;saveCampaign(c);
    const work=H.get('mx.draft.'+c.id,null);
    if(work){work.status=c.status;H.set('mx.draft.'+c.id,currentExperience(work))}
    H.toast('Banner '+c.status.toLowerCase()+'.');H.render();
  }
  function wizard() {
    let c=ui.manage?campaign(ui.cKey):draft();
    let audienceLoading='';
    const catalogNeeded=(ui.step===1&&!ui.manage)||c.audienceGroups?.some(g=>g.cardScope==='batches'||g.filters?.length||g.exclusions?.length);
    if(registeredAudience(c)&&ui.step>=1&&catalogNeeded){
      audienceLoading=loadAudienceResources(c);
      audienceLoad.batchStatus=loadAudienceResources(c,'batches');
      if((audienceLoading||audienceLoad.batchStatus)&&(ui.step!==1||ui.manage))return audienceLoading||audienceLoad.batchStatus;
    }
    if(groupedAudience(c)&&!savedGuidedDraft(c)&&!ui.manage&&ui.step>1){
      if(!campaignAudience.usable(c)){
        selectCampaignStep(1);
        ui.error=registeredAudience(c)?'':'Preview each audience before continuing.';
      }
    }
    if(!ui.manage&&ui.step===reviewStep&&!savedGuidedDraft(c)){
      const error=creativeError(c);
      if(error){selectCampaignStep(creativeStep);ui.error=error;}
    }
    const title=c.name||'Create Banner';
    const saving=liveCampaign.writing||Boolean(ui.step===creativeStep&&bannerEditor().busy);
    const previewOnly=browserAudience(c)&&!savedGuidedDraft(c);
    const publishAction=ui.step===reviewStep&&!c.isCopy?H.button(c.ai&&Date.parse(edgeInstant(c,'start'))>Date.now()?'Schedule Banner':'Publish','mx-publish',{variant:'primary',attrs:{
      disabled:saving||previewOnly||Boolean(c.ai&&!ui.manage),'aria-describedby':previewOnly?'mx-preview-publish-help':undefined
    }}):'';
    const sandbox=sandboxBanner(c);
    const actions=sandbox?(ui.step===creativeStep&&c.destinationType!=='activity'?'':H.amazonEnvironment.badge)+btn('Save local draft','mx-save')+(ui.step===reviewStep?
      btn('Simulate publish','mx-simulate',saving?'disabled':'','primary'):''):ui.manage
      ? window.brandAccount?.access?.canWriteConfig===false?'':H.actionMenu(title,...statusButtons(c),c.status!=='Ended'||canEditEnded(c)?btn('Edit','mx-edit','','primary'):'')
      : btn('Save draft','mx-save')+publishAction;
    const back=!ui.manage&&(ui.step===0||c.ai)?H.backLink('Back to banners',campaignsPath):'';
    const workspaceNote=ui.manage?c.status:c.status==='Ended'?'Ended · Saving a draft keeps this banner offline. Check the dates before publishing again.':c.ai?'':previewOnly?'Browser preview':c.id==='new'?'':'Banner workspace';
    const head=H.head({title,back,desc:workspaceNote?c.id+' · '+workspaceNote:'',actions});
    const canRead=i=>liveFulfillment&&(i===1||i===creativeStep||i===reviewStep);
    const steps='<div class="mx-steps" role="navigation" aria-label="Banner steps">'+stepNames.map((s,i)=>
      '<button type="button" aria-current="'+(ui.step===i?'step':'false')+'" '+(saving||ui.manage&&!canRead(i)?'disabled':'')+' class="mx-step '+(i===ui.step?'active':'')+'" data-do="mx-step" data-step="'+i+'"><span>'+String(i+1).padStart(2,'0')+'</span><b>'+
      (i===reviewStep&&groupedAudience(c)&&!ui.manage?'Review':s)+'</b></button>').join('')+'</div>';
    const sections=[basic,audienceEditor,creative,review];
    const body=ui.step===1&&audienceLoading?campaignAudience.render(c,false,audienceLoading,Boolean(audienceLoad?.catalogError)):sections[ui.step](c);
    const footer=ui.manage?'':wizardFooter(c,saving);
    const feedback=c.ai&&!ui.manage?H.bannerAI.feedback(c,ui.step===reviewStep):'';
    const view=ui.manage?(c.status==='Paused'?'list':''):previewOnly?'':ui.step===reviewStep?'editor':ui.step===1?'audience':'';
    const access=view&&H.campaignGate?H.campaignGate.slot('banner',view):'';
    return head+steps+(c.isCopy?'<p class="mx-copy-note">This copy has a new schedule. Check the dates and save the draft before publishing.</p>':'')+access+(ui.error?'<div id="mx-banner-validation" class="mx-validation" role="alert">'+h(ui.error)+'</div>':'')+feedback+body+footer;
  }
  function wizardFooter(c,saving) {
    const step=ui.step;
    const back=step?H.button('Previous','mx-step',{variant:'ghost',icon:'arrow-left',attrs:{'data-step':step-1,disabled:saving}}):'';
    const editor=step===creativeStep?bannerEditor():null;
    const forward=step===reviewStep?'':
      H.button('Next','mx-step',{variant:'primary',icon:'arrow-right',attrs:{
        'data-step':step+1, disabled:saving||(step===1&&registeredAudience(c)?!campaignAudience.usable(c):
          Boolean(editor&&creativeStepError(c,editor)))}});
    return '<div class="mx-wizard-foot">'+back+forward+'</div>';
  }
  function basic(c) {
    const priorityHelp=validCampaignPriority(c.priority)?
      (liveFulfillment?'Higher values appear first when several banners match.':'Priority 1 takes precedence when several banners match.'):
      'Saved priority: '+h(c.priority)+'. '+campaignPriorityError;
    const sample=liveFulfillment?'':mock('Suggested dates and original banner details are sample values. Edits entered here are your own banner settings.');
    const scheduleField=(label,key)=>H.scheduleField(label,input(key+'At',edge(c,key),'datetime-local',
      'required data-saved-instant="'+h(c[key+'Instant']||'')+'"'),{value:edge(c,key),previous:c[key+'Instant'],showAbbreviation:false});
    return panel('Basic information','<div class="mx-form">'+sample+field('Banner name',input('name',c.name,'text','placeholder="e.g. Winter welcome" maxlength="100" required'))+
      field('Description (optional)','<textarea rows="2" data-input="mx-input" data-field="description">'+h(c.description)+'</textarea>')+
      '<div class="grid-2">'+scheduleField('Starts','start')+scheduleField('Ends','end')+'</div><p class="small muted" data-workspace-time-zone>Your time · '+h(time.displayZone())+'</p>'+
      field('Priority',select(campaignPriorities,c.priority,'id="mx-campaign-priority" data-change="mx-priority" aria-describedby="mx-campaign-priority-hint" required'))+
      '<p id="mx-campaign-priority-hint" class="small muted">'+priorityHelp+'</p></div>','',false);
  }
  function basicIssue(c) {
    if(!String(c.name).trim())return {message:'Enter a banner name to continue.',field:'[data-field="name"]'};
    const start=edgeInstant(c,'start'),end=edgeInstant(c,'end');
    const scheduleIssue=invalidSchedule(c,start,end);
    if(scheduleIssue)return scheduleIssue;
    if(!start||!end||Date.parse(end)<Date.parse(start))return {
      message:'Set an end time on or after the start time.',field:!c.start?'[data-field="startAt"]':'[data-field="endAt"]'
    };
    if(!validCampaignPriority(c.priority))return {message:campaignPriorityError,field:'#mx-campaign-priority'};
    return null;
  }
  function invalidSchedule(c,start=edgeInstant(c,'start'),end=edgeInstant(c,'end')) {
    const field=c.start&&!start?'startAt':c.end&&!end?'endAt':'';
    return field?{message:'Choose a valid local time. The clock skips some times when daylight saving starts.',field:'[data-field="'+field+'"]'}:null;
  }
  const basicError=c=>basicIssue(c)?.message||'';
  function showBasicIssue(message,field) {
    ui.error=message;
    selectCampaignStep(0);
    H.render();
    window.scrollTo({top:0});
    document.querySelector('#content '+field)?.focus();
  }
  H.action('mx-step',async el=>{
    const next=+el.dataset.step;
    if(ui.manage){selectCampaignStep(next);H.render();return;}
    const editor=bannerEditor();
    if(liveCampaign.writing||editor.busy)return;
    const c=draft();
    const issue=next>0?basicIssue(c):null;
    if(issue){showBasicIssue(issue.message,issue.field);return;}
    ui.error='';
    if(next>1&&(liveFulfillment?!liveAudienceValid(c):!audience(c).length)) ui.error=groupedAudience(c)?
      (registeredAudience(c)?'Complete the audience and wait for the match count.':'Preview each audience before continuing.'):
      liveFulfillment?'Choose all cards or complete the audience conditions.':'Choose audience conditions that match at least one household.';
    if(!ui.error&&next===reviewStep){
      ui.error=creativeStepError(c,editor);
      if(ui.error||editor.candidate)selectCampaignStep(creativeStep);
      if(!ui.error&&editor.candidate&&!(await acceptCreativeImage()))return;
    }
    if(!ui.error) selectCampaignStep(next);
    H.render();
    if(!ui.error && typeof window.scrollTo==='function')window.scrollTo({top:0});
  });
  H.action('mx-input',el=>{
    const k=el.dataset.field;
    if(editingMultiple()){
      bulk.changes[k]=el.value;
      el.closest('.mx-exp-row').querySelector('[data-change="mx-bulk-field"]').checked=true;
    }else if(onCampaign()){
      const c=draft();
      if(k==='screen') c.overrides.screen=el.value;
      else if(k==='startAt'||k==='endAt'){
        const name=k==='startAt'?'start':'end';
        const [day,clock]=el.value.split('T');
        c[name]=day;c[name+'Time']=clock||'';
      }
      else {
        if(k==='name' && c.name!==el.value)c.userNamed=true;
        c[k]=el.value;
      }
      setDraft(c);
    }else{
      const values=bValues();values[k]=el.value;setBValues(values);
    }
  });
  H.action('mx-edit',()=>{
    if(!liveFulfillment && ui.manage && !H.get(workKey(),null)) setDraft(clone(campaign(ui.cKey)));
    ui.manage=false;if(ui.step!==1)selectCampaignStep(0);H.render();
  });
  H.action('mx-priority',el=>{
    const priority=Number(el.value);
    if(!validCampaignPriority(priority))return;
    const c=draft();
    const refresh=!validCampaignPriority(c.priority)||ui.error===campaignPriorityError;
    c.priority=priority;
    setDraft(c);
    if(refresh){
      if(ui.error===campaignPriorityError)ui.error='';
      H.render();
      document.getElementById(el.id)?.focus({preventScroll:true});
    }
  });
  H.campaignGate?.register('banner',{
    async save(){
      const step=ui.step===1?'audience':'review',ended=canEditEnded(draft());
      const saved=await saveCurrentBanner();
      if(saved?.id)return {id:saved.id,step,ended};
    },
    resume(intent){
      const c=campaign(intent.id);
      if(!c||c.revision!==intent.revision)return H.toast('The Banner changed. Review it before publishing.');
      if(intent.action==='publish')return publishFromList(c);
      if(intent.action==='resume'&&c.status==='Paused')H.dialog('Resume Banner?','<p>'+h(c.name)+'</p>',
        btn('Cancel','mx-close')+btn('Resume Banner','mx-status-apply','data-id="'+h(c.id)+'" data-verb="Resume"','primary'));
    }
  });
  H.action('mx-save',saveCurrentBanner);
  async function saveCurrentBanner(){
    const editor=bannerEditor();
    if(editor.savingDraft)return H.toast('Saving draft…');
    if(liveCampaign.writing)return H.toast('A Banner update is in progress.');
    const path=H.ctx.path;
    editor.savingDraft=true;
    try {
      if(editor.pendingWork){
        H.toast('Saving draft after the image is ready…');
        await editor.pendingWork.catch(()=>{});
        if(H.ctx.path!==path||ui.manage||bannerEditor()!==editor)return;
        if(editor.error)return H.toast(editor.error);
      }
      return await saveBannerDraft(editor);
    } finally {
      editor.savingDraft=false;
    }
  }
  async function saveBannerDraft(editor) {
    let c=draft();
    if(!c.name.trim()){showBasicIssue('Give your draft a name before saving.','[data-field="name"]');return;}
    const issue=invalidSchedule(c);
    if(issue){showBasicIssue(issue.message,issue.field);return;}
    if(!validCampaignPriority(c.priority)){showBasicIssue(campaignPriorityError,'#mx-campaign-priority');return;}
    if(liveFulfillment&&ui.step===creativeStep&&editor.candidate){
      if(!(await acceptCreativeImage())){
        if(editor.error)H.toast(editor.error);
        return;
      }
      c=draft();
    }
    const copyIssue=campaignAudience?.pendingCopyIssue(c);
    if(copyIssue){
      ui.error=copyIssue.message;
      selectCampaignStep(1);H.render();
      document.querySelector(copyIssue.field)?.focus();
      return;
    }
    if(sandboxBanner(c)) {
      try {
        sessionStorage.setItem(newBannerSessionKey(),JSON.stringify({...c,updated:new Date().toISOString().slice(0,10),audienceSummary:null}));
        H.toast('Sandbox draft saved in this tab.');
      } catch {H.toast('Browser storage is full. The draft was not saved.');}
      return;
    }
    if(c.ai){if(await H.bannerAI.flush(c.id)){H.toast('Draft saved.');return {id:c.id};}return;}
    if(browserAudience(c))return saveAudienceDemo(c);
    if(liveFulfillment)return writeCampaign('draft',c);
    const original=campaign(c.id);
    c.updated=sampleDay;
    if(!original||original.status==='Draft'){c.status='Draft';saveCampaign(c)}
    H.set('mx.draft.'+c.id,c);
    if(ui.cKey==='new'){
      H.set('mx.draft.new',null);ui.cKey=c.id;
      H.go(campaignsPath+'/'+c.id);
    } else H.render();
    H.toast('Draft saved.');
  }
  function sourceStatus() {
    return [['Hommio Behavioral Data',true],['Klaviyo',available('engagement')],['Toki / Loyalty',available('membership_tier')],['Other authorized sources',false]];
  }
  function liveConditionValue(rule) {
    return rule.attr==='batch'?(liveCampaign.options?.batches?.find(b=>b.id===rule.val)?.label||rule.val):rule.val;
  }
  function liveAudienceStep(c) {
    if(H.setup?.capture('publish')&&!ui.manage&&!groupedAudience(c)){
      const options=liveCampaign.options?.batches||[];
      const current=c.conditions.find(rule=>rule.attr==='batch')?.val||'';
      return panel('Audience','<p>Select all registered cards in this channel or limit this banner to a batch.</p>'+
        field('Distribution',select([['all','All'],['conditions','Specific batch']],c.audienceMode||'all','data-change="mx-setup-audience"'))+
        (c.audienceMode==='conditions'?field('Batch',select(options.map(box=>[box.id,box.label]),current,'data-change="mx-setup-batch-audience"')):''),'',false);
    }
    if(groupedAudience(c))return campaignAudience.render(c,ui.manage);
    return '<div class="ab-page">'+(ui.manage?'<header class="ab-heading"><h2>Audience</h2></header>':'')+
      panel('Saved card conditions',dl([
      ['Matching conditions',h(c.audienceMode==='all'?'All cards in this channel':c.conditions.map(liveConditionValue).join(' · '))],
      ['Matched magnets',campaignCountLabel(c.matchCount)]
    ])+(!ui.manage?btn('Choose card dimensions','mx-use-card-dimensions') : ''))+'</div>';
  }
  H.action('mx-use-card-dimensions',()=>{
    const previous=draft();
    const c={...previous,sourceCardDraft:previous,conditions:[],audienceMode:'groups',audienceVersion:'sn-v1',audienceGroups:[],audienceSummary:null};
    setDraft(c);ui.error='';campaignAudience.startCustom(c);
    if(previous.audienceMode==='conditions'){
      const rules=previous.conditions||[],group=c.audienceGroups[0];
      const boxes=rules.filter(rule=>rule.attr==='batch');
      if(boxes.length){group.cardScope='batches';group.batchIds=[...new Set(boxes.map(rule=>rule.val).filter(Boolean))];}
      const tags=rules.filter(rule=>rule.attr!=='batch').map(rule=>({filter:rule.attr,
        operator:['active_time','recipe_interest','content_interest','shopping_list_interest'].includes(rule.attr)?'any':'is',
        values:rule.val?[rule.val]:[]}));
      if(tags.length)group.filters=[tags];
      if(!rules.length)group.filters=[[{filter:'',operator:'',values:[]}]];
    }
    setDraft(c);H.render();
  });
  H.action('mx-setup-audience',el=>{
    const c=draft();c.audienceMode=el.value;c.conditions=[];setDraft(c);H.render();
  });
  H.action('mx-setup-batch-audience',el=>{
    const c=draft();c.conditions=el.value?[{attr:'batch',val:el.value}]:[];setDraft(c);H.render();
  });
  function audienceEditor(c) {
    if(liveFulfillment)return liveAudienceStep(c);
    const n=audience(c).length;
    const selector=c.conditions.map((r,i)=>{
      const selectedAttr=r.attr==='tier'?'membership_tier':r.attr;
      const options=Object.entries(attrs).filter(([k])=>available(k)||k===selectedAttr).map(([k,v])=>[k,v[0]]);
      const definition=Object.hasOwn(attrs,selectedAttr)?attrs[selectedAttr]:null;
      if(!definition)options.unshift([selectedAttr,'Choose a filter']);
      const source=definition?definition[2]:'Unavailable filter';
      const sourceId='mx-attribute-source-'+i;
      const attribute='<label class="field"><span>Filter by <span aria-hidden="true">·</span> <small class="muted" id="'+sourceId+'">'+
        H.providerText(source==='Hommio'?'Hommio behavioral data':source)+'</small></span>'+
        select(options,selectedAttr,'aria-label="Filter by" aria-describedby="'+sourceId+'" data-change="mx-rule" data-index="'+i+'" data-key="attr"')+'</label>';
      return '<div class="mx-condition">'+attribute+
        (definition?field('Condition',select(['is','is not'],r.op,'data-change="mx-rule" data-key="op" data-index="'+i+'"'))+
          field('Value',select(definition[1],r.val,'data-change="mx-rule" data-key="val" data-index="'+i+'"')):
          '<p class="muted">Choose another filter to match households.</p>')+
        btn('Remove','mx-rule-remove','aria-label="Remove condition '+(i+1)+'" data-index="'+i+'" '+(c.conditions.length===1?'disabled':''),'ghost')+'</div>';
    }).join('');
    return '<div class="mx-builder">'+panel('Household conditions',
      '<div class="mx-condition-title">'+field('Match conditions',select([['AND','All conditions (AND)'],['OR','Any condition (OR)']],c.logic,'data-change="mx-logic"'))+'</div>'+selector+
      btn('Add condition','mx-rule-add')+'<p class="small muted">Each matching household identifies one card.</p>',mock('Available attributes and tag options belong to the sample profile catalog. You define the matching rules.'))+
      panel('Estimated audience','<div class="mx-pair-metric"><div><strong>'+number(n)+'</strong><span>Matched households</span></div><div><strong>'+number(n)+'</strong><span>Matched magnets</span></div></div>'+
        '<p class="small muted">Sample snapshot · '+date(sampleDay)+'. Live audience refresh timing is pending.</p>',mock('Counts and freshness are calculated against the sample household and card snapshot.'))+'</div>';
  }
  H.action('mx-rule',el=>{const c=draft(),i=+el.dataset.index,k=el.dataset.key; if(k==='attr')c.conditions[i]=condition(el.value);else c.conditions[i][k]=el.value;setDraft(c);H.render()});
  H.action('mx-rule-remove',el=>{const c=draft();if(c.conditions.length>1)c.conditions.splice(+el.dataset.index,1);setDraft(c);H.render()});
  H.action('mx-rule-add',()=>{const c=draft();c.conditions.push(condition('activity','Returning'));setDraft(c);H.render()});
  H.action('mx-logic',el=>{const c=draft();c.logic=el.value;setDraft(c);H.render()});
  function campaignProducts(value) {
    const ids=productIds(value);
    return '<div class="mx-product-list">'+ids.map((id,index)=>
      '<div class="mx-line"><strong>'+h(objectValue('product',id))+'</strong><div>'+
      btn('Choose resource','mx-pick','data-key="product" data-index="'+index+'"','ghost')+
      btn('Remove','mx-remove-product','aria-label="Remove '+h(objectValue('product',id))+'" data-index="'+index+'"','ghost')+'</div></div>').join('')+
      btn('Add product','mx-pick','data-key="product" data-index="'+ids.length+'"','secondary')+'</div>';
  }
  function httpLink(value) {
    try {const url=new URL(value);return ['http:','https:'].includes(url.protocol)?url.href:'';}
    catch {return '';}
  }
  function bannerImage(products) {
    if(!products.length || typeof document.createElement!=='function')return '';
    const canvas=document.createElement('canvas');
    canvas.width=480;canvas.height=640;
    const ctx=canvas.getContext('2d');
    if(!ctx)return '';
    ctx.fillStyle='#eee7d8';ctx.fillRect(0,0,canvas.width,canvas.height);
    const columns=Math.min(products.length,2),rows=Math.ceil(products.length/columns);
    const width=(canvas.width-40)/columns,height=(canvas.height-32)/rows;
    ctx.textAlign='center';
    products.forEach((product,index)=>{
      const x=20+width*(index%columns+.5),y=16+height*Math.floor(index/columns);
      const bagHeight=height*.58,bagWidth=Math.min(width*.55,bagHeight*.64);
      ctx.fillStyle={olive:'#65764b',clay:'#a76145',blue:'#5e7686',ochre:'#9a7538'}[product.color]||'#65764b';
      ctx.fillRect(x-bagWidth/2,y+height*.08,bagWidth,bagHeight);
      ctx.fillStyle='#f2e7cf';ctx.fillRect(x-bagWidth*.36,y+height*.26,bagWidth*.72,bagHeight*.34);
      ctx.fillStyle='#2b3228';ctx.font='bold '+Math.min(22,height*.16)+'px system-ui';
      ctx.fillText(product.name,x,y+height*.86,width-10);
    });
    return canvas.toDataURL('image/png');
  }
  function banner(c) {
    if(c.bannerArtwork) return {campaignId:c.id,name:c.name,priority:Number(c.priority),alt:c.name||'Banner',
      imageUrl:c.bannerArtwork,targetUrl:httpLink(c.bannerUrl),ctaLabel:bannerActionLabel(c.bannerCta)};
    const products=productIds(c.overrides.product).map(id=>rowFor('products',id)).filter(Boolean);
    return {campaignId:c.id,name:c.name,priority:Number(c.priority),alt:products.map(p=>p.name).join(' · '),
      imageUrl:bannerImage(products),targetUrl:httpLink(c.bannerUrl),ctaLabel:bannerActionLabel(c.bannerCta)};
  }
  const hasBanner=c=>Boolean(c.bannerArtwork)||(!liveFulfillment&&usable('product',c.overrides.product));
  function rewardConflict(c) {
    return c.surveyReward?.surveyId && campaigns().find(x=>x.id!==c.id &&
      ['Active','Scheduled'].includes(x.status) && overlaps(c,x) && x.surveyReward?.surveyId===c.surveyReward.surveyId);
  }
  function rewardConflictMessage(c) {
    const conflict=rewardConflict(c);
    return conflict?'This survey is already linked to '+conflict.name+' during this window.':'';
  }
  const creativeCatalog = new Map();
  const creativeKey=()=>localCreation()?'amazon:new':H.channel();
  const maxCreativeUpload = 10 * 1024 * 1024;
  const creativeSize = {width:960,height:1280};
  const creativeRatio = creativeSize.width / creativeSize.height;
  const productCatalogPath = '/brand/resources/products';

  function rankedBanners(c,profile,at,includeCurrent=true) {
    if(!profile)return [];
    const candidates=campaigns().filter(x=>x.id!==c.id&&campaignInPeriod(x,at)&&matches(profile,x)&&httpLink(x.bannerUrl)&&hasBanner(x));
    if(includeCurrent&&inWindow(c,at)&&matches(profile,c)&&hasBanner(c))candidates.push(c);
    return candidates.sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id)).slice(0,maxBannerPositions).map(banner);
  }
  function bannerPreview(row) {
    const picture='<img src="'+h(row.imageUrl)+'" alt="'+h(row.alt)+'">';
    return '<a data-banner-target '+(row.targetUrl?'href="'+h(row.targetUrl)+'" ':'')+'target="_blank" rel="noopener noreferrer">'+picture+'</a>';
  }
  function bannerPlacements(rows) {
    return '<ol class="mx-banner-preview mx-banner-placements" role="list">'+rows.slice(0,maxBannerPositions).map((row,index)=>{
      const title=row.title||row.name||'Banner';
      const image=bannerPreview({imageUrl:row.imageUrl,alt:row.alt||title,targetUrl:row.url||row.targetUrl});
      return '<li>'+image+'<span>#'+(index+1)+' · '+h(title)+'</span></li>';
    }).join('')+'</ol>';
  }


  function destinationType(c) {
    return c.destinationType||(c.bannerUrl&&!c.productId?'activity':'product');
  }
  function destinationError(c) {
    if(destinationType(c)==='none'&&c.id==='default')return '';
    if(destinationType(c)==='activity'){
      const value=(c.bannerUrl||'').trim();
      if(/^https:\/\/[^/?#@\s]+(?:[/?#]|$)/i.test(value)&&!/[\s\\]/.test(value)&&httpLink(value)&&!new URL(value).port)return '';
      return 'Enter an HTTPS activity link without credentials or a custom port.';
    }
    const catalog=creativeCatalog.get(creativeKey());
    const product=catalog?.rows?.find(row=>row.id===c.productId);
    if(!c.productId||(catalog?.rows&&!product))return 'Choose a product for the Banner.';
    if(H.channel()==='amazon'&&product?.hasPurchaseUrl===false)return 'Choose a product with an available Amazon destination.';
    return '';
  }
  function creativeError(c,image=c.bannerArtwork) {
    return destinationError(c)||(!image?'Upload a Banner image before continuing.':'');
  }
  function creativeStepError(c,editor) {
    return creativeError(c,liveFulfillment&&editor.candidate||c.bannerArtwork)||
      (!liveFulfillment&&editor.candidate?'Confirm a Banner image before continuing.':'');
  }
  function syncAudienceDestination(c,replace=false) {
    if(!groupedAudience(c))return;
    const activity=destinationType(c)==='activity';
    const destination=activity?{destinationType:'activity',url:(c.bannerUrl||'').trim()}:
      {destinationType:'product',productId:c.productId,productTitle:c.productTitle};
    for(const group of c.audienceGroups||[]){
      if(!replace&&group.experience?.destinationType)continue;
      const {productId,productTitle,url,...metadata}=group.experience||{};
      group.experience={...metadata,...destination};
    }
  }
  function creativeProducts(){
    return liveFulfillment?creativeCatalog.get(creativeKey())?.rows||[]:
      (campaignResources('products')||[]).filter(row=>httpLink(row.url))
        .map(row=>({...row,title:row.title||row.name}));
  }


  function bannerEditor() {
    const key=H.channel()+'/'+ui.cKey;
    if(ui.bannerEdit?.key!==key)ui.bannerEdit={key,busy:'',error:'',candidate:null,crop:50};
    return ui.bannerEdit;
  }
  async function loadCreativeProducts() {
    const scope=creativeKey();
    const request={loading:true};
    creativeCatalog.set(scope,request);
    let catalog;
    try {
      catalog={rows:(await campaignRead('/banner-products')).products||[]};
    } catch {
      catalog={error:true};
    }
    if(creativeCatalog.get(scope)!==request)return;
    creativeCatalog.set(scope,catalog);
    if(onCampaign()&&ui.step===creativeStep&&creativeKey()===scope)H.render();
  }
  H.afterRender(()=>{
    if(!liveFulfillment)return;
    if(!onCampaign()){
      creativeCatalog.clear();
      return;
    }
    if(document.querySelector('[data-creative-products]')&&!creativeCatalog.has(creativeKey()))void loadCreativeProducts();
    if(ui.step!==creativeStep||ui.manage||editingDefault())return;
    const c=creativeDraft(),editor=bannerEditor();
    const product=creativeProducts().find(row=>row.id===c.productId);
    if(destinationType(c)==='product'&&product?.image_url&&!c.bannerArtwork&&!editor.candidate&&!editor.busy&&editor.productImageAttempt!==product.id){
      void prepareProductImage(product);
    }
  });
  H.action('mx-creative-products-retry',()=>{loadCreativeProducts();H.render();});

  async function workOnCreative(task,work) {
    const editor=bannerEditor();
    if(editor.busy)return;
    editor.error='';editor.busy=task;H.render();
    try {
      editor.pendingWork=work(editor);
      return await editor.pendingWork;
    }
    catch(error) { editor.error=error.message||'Could not prepare the Banner image.'; }
    finally {
      editor.pendingWork=null;
      editor.busy='';
      if(onCampaign()&&ui.step===creativeStep&&bannerEditor()===editor&&!ui.manage)H.render();
    }
  }
  async function prepareProductImage(product){
    const editor=bannerEditor();
    editor.productImageAttempt=product.id;
    await workOnCreative('Preparing product image…',async active=>{
      const url=new URL(product.image_url,location.href);
      if(url.protocol!=='https:'&&url.origin!==location.origin)throw Error('The product image is unavailable. Upload a Banner image instead.');
      const response=await fetch(url.href,{credentials:url.origin===location.origin?'same-origin':'omit'}).catch(()=>null);
      if(!response?.ok)throw Error('Could not load the product image. Retry or upload a Banner image.');
      const file=await response.blob();
      if(!onCampaign()||bannerEditor()!==active||creativeDraft().productId!==product.id)return;
      await chooseCreativeFile(active,file,product.title);
      active.candidate.productId=product.id;
    });
  }
  H.action('mx-product-image',()=>{
    const product=creativeProducts().find(row=>row.id===creativeDraft().productId);
    if(product?.image_url)void prepareProductImage(product);
  });
  H.action('mx-creative-destination',el=>{
    const c=creativeDraft();
    c.destinationType=el.value;
    c.productId='';c.productTitle='';c.bannerUrl='';
    syncAudienceDestination(c,true);
    updateCreativeDraft(c);
    ui.error='';H.render();
    document.querySelector('[data-change="mx-creative-destination"]')?.focus();
  });
  H.action('mx-creative-link',el=>{
    const c=creativeDraft();
    c.bannerUrl=el.value;
    syncAudienceDestination(c,true);
    updateCreativeDraft(c);
    const error=destinationError(c);
    el.setAttribute('aria-invalid',String(Boolean(c.bannerUrl&&error)));
    document.getElementById('mx-link-help').textContent=c.bannerUrl?error:'';
    const editor=bannerEditor();
    const next=document.querySelector(editingDefault()?'[data-do="mx-default-save"]':'.mx-wizard-foot [data-step="3"]');
    if(next)next.disabled=Boolean(editor.busy||(editingDefault()?creativeError(c)||editor.candidate:creativeStepError(c,editor)));
  });
  H.action('mx-creative-cta',el=>{
    const c=creativeDraft();
    c.bannerCta=el.value;
    updateCreativeDraft(c);
  });
  H.action('mx-creative-product',el=>{
    const editor=bannerEditor();
    const product=creativeProducts().find(row=>row.id===el.value);
    if(editor.busy||!product)return;
    const c=creativeDraft();
    if(editor.candidate?.productId&&editor.candidate.productId!==product.id)editor.candidate=null;
    editor.productImageAttempt=null;
    if(product.sandbox)c.sandboxBanner=true;
    if(sandboxBanner(c)&&c.productId!==product.id){
      c.bannerArtwork='';c.bannerAlt='';c.bannerBackground='';c.bannerThumbnails={};
    }
    c.productId=product.id;c.productTitle=product.title;
    c.destinationType='product';c.bannerUrl=liveFulfillment?'':product.url;
    syncAudienceDestination(c,true);
    updateCreativeDraft(c);
    editor.error='';ui.error='';
    H.render();
    document.querySelector('[data-change="mx-creative-product"]')?.focus();
  });
  function readImageFile(file) {
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(new Error('This image could not be read. Choose another file.'));
      reader.readAsDataURL(file);
    });
  }
  async function chooseCreativeFile(editor,file,alt) {
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>maxCreativeUpload)
      throw new Error('Choose a JPG, PNG or WebP image up to 10 MB.');
    const photo=await createImageBitmap(file).catch(()=>null);
    if(!photo)throw new Error('This image could not be read. Choose another file.');
    const {width,height}=photo;photo.close();
    editor.candidate={file,width,height,imageUrl:await readImageFile(file),alt};
    editor.crop=50;
  }
  H.action('mx-banner-upload',el=>{
    const file=el.files?.[0];
    if(!file)return;
    const alt=creativeDraft().name||'Banner';
    void workOnCreative('Preparing image…',editor=>chooseCreativeFile(editor,file,alt));
  });
  const needsCrop = candidate=>Boolean(candidate?.file&&candidate.width!==candidate.height*creativeRatio);
  const isWiderThanCreative = candidate=>candidate.width>candidate.height*creativeRatio;
  function cropPosition(candidate,value){
    return isWiderThanCreative(candidate)?value+'% 50%':'50% '+value+'%';
  }
  function changeCreativeCrop(editor,el) {
    editor.crop=Number(el.value);
    (el.closest('dialog')||document).querySelector('[data-creative-image]')?.style.setProperty('object-position',cropPosition(editor.candidate,editor.crop));
  }
  H.action('mx-creative-crop',el=>changeCreativeCrop(bannerEditor(),el));
  async function cropCreative(candidate,value) {
    const image=await createImageBitmap(candidate.file);
    try {
      const canvas=document.createElement('canvas');
      canvas.width=creativeSize.width;canvas.height=creativeSize.height;
      const width=Math.min(image.width,image.height*creativeRatio);
      const height=width/creativeRatio;
      const context=canvas.getContext('2d');
      context.drawImage(image,(image.width-width)*value/100,(image.height-height)*value/100,width,height,0,0,canvas.width,canvas.height);
      return canvas.toDataURL(candidate.file.type==='image/jpeg'?'image/jpeg':'image/png',.94);
    } finally { image.close(); }
  }
  async function acceptCreativeImage() {
    const current=creativeDraft(),channel=H.channel();
    return workOnCreative('Saving image…',async editor=>{
      const candidate=editor.candidate;
      if(!candidate)return;
      const image=await cropCreative(candidate,editor.crop);
      if(!onCampaign()||bannerEditor()!==editor||creativeDraft().id!==current.id)return;
      const local=!liveFulfillment||browserAudience(current)||sandboxBanner(current);
      const result=local?{imageUrl:image,alt:candidate.alt}:await campaignRead('/banner',{
        source:'creative-upload',image,alt:candidate.alt
      },{channel});
      if(!onCampaign()||bannerEditor()!==editor||creativeDraft().id!==current.id)return;
      if(!result.imageUrl)throw new Error('Could not save the Banner image. Try again.');
      const c=creativeDraft();
      c.bannerArtwork=result.imageUrl;c.bannerAlt=result.alt;c.bannerBackground=result.background||'';
      if(result.thumbnail)c.bannerThumbnails={[result.imageUrl]:result.thumbnail};
      updateCreativeDraft(c,{requirePersistence:true});
      editor.candidate=null;
      ui.error='';
      return true;
    });
  }
  H.action('mx-creative-confirm',()=>{void acceptCreativeImage();});
  H.action('mx-creative-discard',()=>{
    const editor=bannerEditor();
    if(editor.busy)return;
    editor.candidate=null;editor.error='';H.render();
  });
  function creativePreview(imageUrl,alt,candidate=null,crop=50) {
    return '<div class="mx-creative-frame">'+(imageUrl
      ?'<img src="'+h(imageUrl)+'" alt="'+h(alt||'Banner creative')+'" '+(candidate?'data-creative-image ':'')+
        (needsCrop(candidate)?'style="object-position:'+cropPosition(candidate,crop)+'"':'')+'>'
      :'<p>Choose an image to preview your Banner.</p>')+'</div>';
  }
  function creativeUploadControl(label,action,disabled) {
    return '<div class="mx-creative-actions"><label class="btn secondary mx-banner-upload">'+label+
      '<input type="file" data-change="'+action+'" aria-label="'+label+'" accept="image/jpeg,image/png,image/webp"'+disabled+'></label></div>'+
      '<p class="small muted">JPG, PNG or WebP · Up to 10 MB · 3:4 · 960 × 1280 px recommended</p>';
  }
  function creativeCropControl(editor,action,disabled) {
    return needsCrop(editor.candidate)?field(isWiderThanCreative(editor.candidate)?'Crop position left to right':'Crop position top to bottom',
      '<input type="range" min="0" max="100" value="'+editor.crop+'" data-input="'+action+'"'+disabled+'>'):'';
  }
  function creativeFeedback(editor) {
    return (editor.busy?'<p class="mx-creative-progress" role="status">'+h(editor.busy)+'</p>':'')+
      (editor.error?'<p role="alert" class="mx-validation">'+h(editor.error)+'</p>':'');
  }

  let defaultCreative;
  const editingDefault=()=>H.ctx.path===defaultCreativePath;
  const creativeDraft=()=>editingDefault()?clone(defaultCreative.draft):draft();
  function updateCreativeDraft(c,options) {
    if(editingDefault())defaultCreative.draft=c;
    else setDraft(c,options);
  }
  const canWriteBannerConfig=()=>liveFulfillment&&window.brandAccount?.access?.canWriteConfig===true;
  function createDefaultDraft(state,banner) {
    state.updatedAt=banner.updatedAt??null;
    state.draft={...campaignEditorFields({name:'Default Banner',banner}),id:'default',
      destinationType:banner.destinationType||(banner.url?'activity':'none')};
  }
  H.page(defaultCreativePath,()=>{
    if(H.amazonEnvironment?.active())return bannerDirectory(H.ctx.query,true);
    const heading=H.head({title:'Default Banner',back:H.backLink('Back to banners',campaignsPath)});
    if(!canWriteBannerConfig())return heading+H.empty('Editing unavailable','A user with permission to edit banners can change the Default Banner.');
    if(defaultCreative?.channel!==H.channel())defaultCreative={channel:H.channel()};
    if(!defaultCreative.draft)return heading+(defaultCreative.error
      ?'<p role="alert">'+h(defaultCreative.error)+'</p>'+btn('Try again','mx-default-retry')
      :'<p data-default-creative-load role="status">Loading Default Banner…</p>');
    ui.cKey='default';ui.step=creativeStep;ui.manage=false;
    const c=defaultCreative.draft,editor=bannerEditor();
    return H.head({title:'Default Banner',back:H.backLink('Back to banners',campaignsPath),
      preview:{action:'mx-default-preview',attrs:{disabled:Boolean(editor.busy||editor.candidate)}}})+
      (defaultCreative.savedDraft?'<div class="mx-default-draft" role="status">Editing a saved draft. Only Save changes the live Banner. '+
        btn('Use live version','mx-default-live',editor.busy?'disabled':'','ghost')+'</div>':'')+
      creative(c)+'<div class="mx-wizard-foot">'+btn('Cancel','mx-default-cancel',editor.busy?'disabled':'','ghost')+
      btn('Save draft','mx-default-draft',editor.busy||editor.candidate?'disabled':'')+
      btn('Save','mx-default-save',editor.busy||editor.candidate||creativeError(c)?'disabled':'','primary')+'</div>';
  });
  H.afterRender(()=>{
    if(!editingDefault()){
      if(H.ctx.path!=='/brand/magnets/context-preview'&&defaultCreative){
        defaultCreative=undefined;
        if(ui.bannerEdit?.key.endsWith('/default'))ui.bannerEdit=null;
      }
      return;
    }
    if(!document.querySelector('[data-default-creative-load]')||defaultCreative.pending)return;
    const state=defaultCreative;
    state.pending=true;
    void campaignRead('/default-banner',undefined,{includeDraft:1}).then(({defaultBanner,draft})=>{
      state.live=defaultBanner;
      state.savedDraft=Boolean(draft);
      createDefaultDraft(state,draft||defaultBanner);
    })
      .catch(error=>{state.error=error.message;})
      .finally(()=>{state.pending=false;if(editingDefault()&&defaultCreative===state)H.render();});
  });
  H.action('mx-default-retry',()=>{defaultCreative.error='';H.render();});
  H.action('mx-default-replace',()=>{
    if(canWriteBannerConfig())H.go(defaultCreativePath);
  });
  H.action('mx-default-cancel',()=>H.go(campaignsPath));
  H.action('mx-default-preview',()=>{
    const c=creativeDraft();
    H.openExperiencePreview({mode:'draft',label:'Default Banner',banner:{title:c.name,imageUrl:c.bannerArtwork,
      alt:c.bannerAlt,background:c.bannerBackground,ctaLabel:bannerActionLabel(c.bannerCta)}},true);
  });
  H.action('mx-default-live',()=>{
    const state=defaultCreative;
    state.savedDraft=false;
    ui.bannerEdit=null;
    createDefaultDraft(state,state.live);
    H.render();
  });
  H.action('mx-default-draft',()=>saveDefault(true));
  H.action('mx-default-save',()=>saveDefault(false));
  function saveDefault(asDraft){
    const c=creativeDraft(),state=defaultCreative;
    if((!asDraft&&creativeError(c))||bannerEditor().candidate||!canWriteBannerConfig())return;
    void workOnCreative(asDraft?'Saving draft…':'Saving Default Banner…',async()=>{
      const {defaultBanner,draft}=await campaignRead('/default-banner',{...(asDraft&&{action:'draft'}),
        updatedAt:state.updatedAt,imageUrl:c.bannerArtwork,background:c.bannerBackground,
        ctaLabel:bannerActionLabel(c.bannerCta),destinationType:destinationType(c),
        productId:c.productId,url:(c.bannerUrl||'').trim()},{channel:state.channel});
      if(asDraft){
        if(!draft?.imageUrl)throw new Error('Could not save the draft.');
        state.savedDraft=true;
        if(defaultCreative===state)H.toast('Draft saved. The live Banner is unchanged.');
        return;
      }
      if(!defaultBanner?.imageUrl)throw new Error('Could not save the Default Banner.');
      if(H.channel()===state.channel&&liveCampaign.data?.bannerList)liveCampaign.data.defaultBanner=defaultBanner;
      if(!editingDefault()||defaultCreative!==state)return;
      H.go(campaignsPath);
      document.querySelector('.hub-actions:has([data-do="mx-default-replace"]) > [data-do="shell-actions"]')?.focus({preventScroll:true});
      H.toast('Default Banner saved.');
    });
  }

  // Render the creative product controls with a private draft and no publishing or upload actions.
  function creative(c) {
    const editor=bannerEditor(), candidate=editor.candidate;
    const image=creativePreview(candidate?.imageUrl||c.bannerThumbnails?.[c.bannerArtwork]||c.bannerArtwork,candidate?.alt||c.bannerAlt||c.name,candidate,editor.crop);
    if(ui.manage)return panel('Creative',dl([['Banner destination',bannerPage(c)],['Button text',h(bannerActionLabel(c.bannerCta))]])+image);
    const type=destinationType(c);
    const activity=type==='activity';
    const disabled=editor.busy?' disabled':'';
    const catalog=creativeCatalog.get(creativeKey());
    const products=creativeProducts();
    const product=products.find(row=>row.id===c.productId);
    const productHelp=product?.sandbox&&!product.image_url&&!candidate&&!c.bannerArtwork?
      '<p role="status" class="muted small">No product image. Upload an image to continue.</p>':'';
    const productSelect=()=>select(products.map(row=>[row.id,row.title]),c.productId,'data-change="mx-creative-product"'+disabled);
    const productPicker=liveFulfillment&&(!catalog||catalog.loading)?'<p data-creative-products role="status">Loading products…</p>':
      catalog?.error?'<p role="alert">'+H.loadError('products')+'</p>'+btn('Try again','mx-creative-products-retry'):
      products.length?(sandboxBanner(c)?'<label class="field" data-sandbox-product><span>Product '+H.amazonEnvironment.badge+'</span>'+productSelect().replace('<select ','<select aria-label="Product" ')+'</label>':field('Product',productSelect())):
      '<p class="muted">No imported products are available in this channel.</p>'+route('View Products',productCatalogPath);
    const purchaseUrlHelp=H.channel()==='amazon'&&product?.hasPurchaseUrl===false?
      '<p class="muted">Choose a product with an available Amazon destination.</p>':'';
    const uploadLabel=c.bannerArtwork||candidate?'Replace Image':'Upload Image';
    const controls=creativeUploadControl(uploadLabel,'mx-banner-upload',disabled);
    const crop=creativeCropControl(editor,'mx-creative-crop',disabled);
    const acceptance=candidate?'<div class="mx-banner-actions">'+(editingDefault()||!liveFulfillment?btn('Use This Image','mx-creative-confirm',disabled,'primary'):'')+
      btn(c.bannerArtwork?'Keep Selected Image':'Discard Preview','mx-creative-discard',disabled,'ghost')+'</div>':'';
    const packSize=Number.isInteger(product?.packSize)&&product.packSize>0?' <small>Box of '+product.packSize+'</small>':'';
    const productPreview=product&&(product.image_url||packSize)?'<div class="mx-creative-product">'+
      (product.image_url?'<img src="'+h(product.image_url)+'" alt="">':'')+'<div><strong>'+h(product.title)+'</strong>'+packSize+'</div></div>':'';
    const linkError=activity&&c.bannerUrl?destinationError(c):'';
    const targets=[['product','Product banner'],['activity','Link banner']];
    if(c.id==='default')targets.unshift(['none','No link']);
    const target=field('Banner type',select(targets,type,'data-change="mx-creative-destination"'+disabled));
    const linkInput=field('Banner link','<input type="url" placeholder="https://" data-input="mx-creative-link" value="'+h(c.bannerUrl||'')+
      '" aria-describedby="mx-link-scope mx-link-help" aria-invalid="'+Boolean(linkError)+'"'+disabled+'>')+
      '<small id="mx-link-scope" class="muted">Use a destination approved for this channel. Consumer cards apply your outbound tracking settings.</small>'+
      '<small id="mx-link-help" aria-live="polite">'+h(linkError)+'</small>';
    const cta=field('Button text','<input type="text" maxlength="80" data-input="mx-creative-cta" value="'+
      h(c.bannerCta??defaultBannerAction)+'" placeholder="'+defaultBannerAction+'"'+disabled+'>');
    const destination=activity?linkInput:type==='product'?productPicker+productHelp+purchaseUrlHelp+productPreview:'';
    return panel('Creative','<div class="mx-creative-layout"><section class="mx-form mx-creative-controls">'+target+
      destination+cta+controls+
      (!editingDefault()&&liveFulfillment&&product?.image_url?btn('Use product image','mx-product-image',disabled):'')+
      creativeFeedback(editor)+'</section>'+
      '<section class="mx-creative-visual stack" aria-labelledby="mx-creative-preview-heading">'+
      '<h3 id="mx-creative-preview-heading">'+(needsCrop(candidate)?'Crop image':'Banner image preview')+'</h3>'+
      image+crop+(!candidate&&c.bannerArtwork?'<p class="small muted">Banner image selected.</p>':'')+
      acceptance+'</section></div>','',false);
  }
  function campaignOffer(value) {
    const kind=offerKind(value),type=kind==='coupon'?'Coupon':'Store promotion';
    return field('Offer type',select([['coupon','Coupon'],['store_promotion','Store promotion']],kind,'data-change="mx-offer-kind"'))+
      '<div class="mx-line"><span>'+h(type)+' · '+h(objectValue('rewards',value))+'</span>'+
      btn('Choose resource','mx-pick','data-key="rewards"','ghost')+'</div>';
  }
  function experienceEditor(isCampaign,targets=null) {
    const vals=targets?bulk.changes:isCampaign?draft().overrides:bValues();
    if(targets){
      const values=targets.map(id=>batchDraft(id)||batch(id).values);
      bulk.common={};
      for(const key of keys){
        const first=values[0][key];
        if(values.every(row=>JSON.stringify(row[key])===JSON.stringify(first))) bulk.common[key]=first;
      }
    }
    const intro=targets?'Edited fields apply to all selected batches.':isCampaign?
      'Each card starts with its own batch experience. Choose the fields this banner will override.':
      'These fields apply to cards in this batch. Published banners keep their eligible overrides.';
    let html='<p class="mx-editor-intro">'+intro+'</p>';
    const references=resourceScope(vals);
    html+=mock([isCampaign?'Inherited defaults use the sample batches.':'Initial defaults come from the sample batch.',references].filter(Boolean).join(' '));
    for(const key of keys){
      const [defaultLabel,type]=fields[key],selected=Object.hasOwn(vals,key);
      const label=isCampaign&&key==='product'?'Banner':defaultLabel;
      const editable=isCampaign ? selected : Boolean(targets) || ui.editing;
      let value=vals[key], mixed=false, controls='', summary=objectValue(key,value);
      if(targets){
        controls='<label class="mx-switch"><input type="checkbox" aria-label="'+h(label)+'" data-change="mx-bulk-field" data-key="'+key+'" '+(selected?'checked':'')+'> Change</label>';
        if(!selected){
          value=bulk.common[key];
          mixed=!Object.hasOwn(bulk.common,key);
          summary=mixed?'Multiple values':objectValue(key,value);
        }
      }else if(isCampaign){
        controls='<label class="mx-switch"><input type="checkbox" data-change="mx-toggle" data-key="'+key+'" '+(selected?'checked':'')+'> Override</label>';
        if(!selected) summary='Inherit batch default';
      }
      html+='<section class="mx-exp-row"><div class="mx-exp-title"><strong>'+h(label)+'</strong>'+controls+'</div>'+
        (editable && isCampaign && key==='product'?campaignProducts(vals.product):
          editable && isCampaign && key==='rewards'?campaignOffer(vals.rewards):
          editable && !type ? field('Headline',input('screen',value,'text','maxlength="100"'+(mixed?' placeholder="Multiple values"':''))):
          '<div class="mx-line"><span class="mx-exp-value">'+h(summary)+'</span>'+(editable?btn('Choose resource','mx-pick','data-key="'+key+'"','ghost'):'')+'</div>')+'</section>';
    }
    return html;
  }
  H.action('mx-toggle',el=>{
    const c=draft(),k=el.dataset.key;
    if(Object.hasOwn(c.overrides,k)) delete c.overrides[k];
    else c.overrides[k]=k==='screen'?'Your morning starts here.':k==='rewards'?offerOptions('coupon',effectiveDay(c))[0]?.id||'':firstFor(fields[k][1]);
    setDraft(c);H.render();
  });
  H.action('mx-pick',el=>{
    const k=el.dataset.key,isCampaign=onCampaign(),vals=editingMultiple()?{...bulk.common,...bulk.changes}:isCampaign?draft().overrides:bValues();
    const ids=productIds(vals.product),index=Number(el.dataset.index ?? 0);
    const type=resourceType(k,vals[k]);
    H.pickResource(type,row=>{
      if(isCampaign){
        const c=draft();
        if(k==='product'){
          const previous=productIds(c.overrides.product);
          if(previous.includes(row.id) && previous[index]!==row.id){H.toast('This product is already selected.');return;}
          const next=[...previous];next[index]=row.id;c.overrides.product=next;
        }else if(k==='rewards'){c.overrides[k]=asOffer(offerKind(vals.rewards),row.id)}
        else c.overrides[k]=row.id;
        setDraft(c);
      }else if(editingMultiple()){
        bulk.changes[k]=k==='rewards'?asOffer(offerKind(vals[k]),row.id):row.id;
        bulk.error='';
      }else {const v=bValues();v[k]=row.id;setBValues(v)}
      H.render();
    },k==='product' && isCampaign?ids[index]:resourceId(vals[k]),undefined,isCampaign?effectiveDay(draft()):undefined);
  });
  H.action('mx-remove-product',el=>{
    const c=draft();
    c.overrides.product=productIds(c.overrides.product).filter((_,i)=>i!==Number(el.dataset.index));
    setDraft(c);H.render();
  });
  H.action('mx-offer-kind',el=>{
    const c=draft(),kind=el.value;
    c.overrides.rewards=asOffer(kind,offerOptions(kind,effectiveDay(c))[0]?.id||'');
    setDraft(c);H.render();
  });
  const overlaps = (a,b)=>edge(a,'start')<=edge(b,'end') && edge(b,'start')<=edge(a,'end');
  function checks(c) {
    if(liveFulfillment){
      if(groupedAudience(c))return [
        ['Banner',hasBanner(c),'Upload and confirm a Banner image.'],
        ['Audience and Experience',...(savedGuidedDraft(c)?[true,'The server will recheck the saved audience before publication.']:campaignAudience.publishCheck(c))],
        ['Time conflicts',!basicError(c)&&Date.parse(edgeInstant(c,'end'))>Date.now(),'Set an end time in the future.']
      ];
      return [['Banner',!creativeError(c),creativeError(c)],
        ...H.channel()==='amazon'?[]:[['Survey reward',!c.surveyReward||Boolean(c.surveyReward.surveyId&&c.surveyReward.couponId),'Choose a published survey and an available coupon.']],
        ['Audience availability',liveAudienceValid(c),'Choose all cards or complete audience conditions with registered cards.'],
        ['Time conflicts',!basicError(c)&&Date.parse(edgeInstant(c,'end'))>Date.now(),'Set an end time in the future.']];
    }
    const group=audience(c), reward=c.surveyReward;
    const validBanner=hasBanner(c)&&Boolean(httpLink(c.bannerUrl));
    const validReward=!reward||(usable('utility',reward.surveyId)&&usable('rewards',reward.couponId,effectiveDay(c)));
    const rewardConflict=rewardConflictMessage(c);
    const conflicts=campaigns().filter(x=>c.id!==x.id && ['Active','Scheduled'].includes(x.status) && overlaps(c,x) && canMatch(x) && group.some(p=>testsProfile(p,x)));
    const ties=conflicts.filter(x=>+x.priority===+c.priority);
    const outdated=edge(c,'end')<sampleTime;
    return [
      ['Banner',validBanner,validBanner?'Banner image and link are ready.':'Choose a product and confirm a Banner image.'],
      ['Survey reward',validReward&&!rewardConflict,rewardConflict||(!validReward?'Choose both a survey and an available coupon.':reward?'Survey and coupon are ready.':'No survey reward selected.')],
      ['Audience availability',group.length>0,number(group.length)+' households · '+number(group.length)+' cards.'],
      ['Banner priority conflicts',!ties.length,ties.length?'Equal priority with '+ties.map(x=>x.name).join(', ')+'. Choose a different priority.':conflicts.length?'Overlaps '+conflicts.map(x=>x.name).join(', ')+'. Banners are ordered by priority.':'No overlapping banner.'],
      ['Time conflicts',!outdated&&!basicError(c),outdated?'End date has passed for the sample snapshot.':time.formatSchedule(edgeInstant(c,'start'))+' – '+time.formatSchedule(edgeInstant(c,'end'))]
    ];
  }
  const bannerPageLink=(url,label=url)=>'<a class="mx-textlink" href="'+h(url)+'" target="_blank" rel="noopener noreferrer">'+h(label)+'</a>';
  const bannerProductLoading='Loading product page…';
  let bannerProduct;
  function loadBannerProduct() {
    const summary=document.querySelector('[data-mx-banner-product]');
    if(!summary){bannerProduct=null;return;}
    const productId=summary.dataset.mxBannerProduct;
    if(bannerProduct?.productId===productId)return;
    const state=bannerProduct={productId,html:summary.innerHTML};
    void campaignRead('/banner-page',undefined,{productId}).then(({page})=>{
      const url=httpLink(page?.url);
      state.html=url?bannerPageLink(url,page.title||url):page?.title?h(page.title):'Product unavailable';
    }).catch(()=>{
      state.html=(summary.dataset.productTitle?h(summary.dataset.productTitle)+' · ':'')+H.loadError('the product page')+' '+btn('Try again','mx-banner-page-retry','','ghost');
    }).finally(()=>{
      const current=document.querySelector('[data-mx-banner-product]');
      if(bannerProduct===state&&current?.dataset.mxBannerProduct===productId)current.innerHTML=state.html;
    });
  }
  H.action('mx-banner-page-retry',()=>{bannerProduct=null;loadBannerProduct();});
  function bannerPage(c) {
    if(liveFulfillment&&c.destinationType==='product'){
      if(!c.productId)return 'Not set';
      const title=c.productTitle||creativeProducts().find(product=>product.id===c.productId)?.title||'';
      if(sandboxBanner(c))return h(title||'Local product')+' · Sandbox';
      const value=bannerProduct?.productId===c.productId?bannerProduct.html:title?h(title):bannerProductLoading;
      return '<span data-mx-banner-product="'+h(c.productId)+'" data-product-title="'+h(title)+'" aria-live="polite">'+value+'</span>';
    }
    const url=httpLink(c.bannerUrl);
    return url?bannerPageLink(url,c.destinationType==='product'&&c.productTitle||url):'Not set';
  }
  function reviewCard(key,title,body,extra='') {
    const heading='mx-review-'+key+'-heading';
    return '<section class="panel mx-review-card" data-review-card="'+key+'" aria-labelledby="'+heading+'">'+
      '<header class="mx-review-card-head"><h2 id="'+heading+'">'+h(title)+'</h2>'+extra+'</header>'+
      '<div class="mx-review-card-body">'+body+'</div></section>';
  }
  function reviewCreative(c) {
    const selected=c.bannerArtwork
      ?{imageUrl:c.bannerThumbnails?.[c.bannerArtwork]||c.bannerArtwork,alt:c.bannerAlt||c.name}
      :!liveFulfillment?banner(c):null;
    const bannerTitle=c.productId?'Product':'Banner destination';
    const legacyDestinations=groupedAudience(c)&&!c.productId&&!c.bannerUrl&&c.audienceGroups?.some(group=>group.experience?.destinationType);
    const bannerValue=legacyDestinations?(registeredAudience(c)?'See targeting rules':'See audience segments'):
      browserAudience(c)&&c.productTitle?h(c.productTitle):bannerPage(c);
    const reward=c.surveyReward;
    const rewardRows=reward&&!liveFulfillment?[
      ['Survey',h(reward.surveyId?objectValue('utility',reward.surveyId):'Not selected')],
      ['Coupon',h(reward.couponId?objectValue('rewards',reward.couponId):'Not selected')],
    ]:reward&&liveCampaign.options?[
      ['Survey',h(liveCampaign.options.surveys?.find(row=>row.id===reward.surveyId)?.title||(reward.surveyId?'Unavailable':'Not selected'))],
      ['Coupon',h(liveCampaign.options.rewardCoupons?.find(row=>row.id===reward.couponId)?.title||(reward.couponId?'Unavailable':'Not selected'))],
    ]:[];
    const copy=(c.ai?.title?.trim()?pair('Headline',h(c.ai.title)):'')+
      (c.ai?.detail?.trim()?pair('Description',h(c.ai.detail)):'');
    const details='<dl class="mx-review-fields">'+copy+pair(bannerTitle,bannerValue)+
      pair('Button text',h(bannerActionLabel(c.bannerCta)))+'</dl>'+
      (reward?'<div class="mx-review-reward"><h3>Survey reward</h3>'+
        (rewardRows.length?'<dl class="mx-review-fields">'+rewardRows.map(([label,value])=>pair(label,value)).join('')+'</dl>':liveLoading('options'))+'</div>':'');
    const artwork=selected?.imageUrl?'<figure class="mx-review-artwork"><img src="'+h(selected.imageUrl)+'" alt="'+h(selected.alt||'Confirmed Banner image')+'"></figure>':
      '<p class="small muted">No Banner image selected.</p>';
    const preview=selected?.imageUrl&&liveFulfillment&&!sandboxBanner(c)&&H.hasComponentPreview?.() ?
      H.componentPreview('banner',{fallback:artwork,data:{
        title:c.ai?.title||c.name,...(c.ai&&{detail:c.ai.detail}),imageUrl:c.bannerArtwork,alt:c.bannerAlt,background:c.bannerBackground,
        ctaLabel:bannerActionLabel(c.bannerCta),destinationType:c.destinationType,productId:c.productId,url:c.bannerUrl,
      }}) : artwork;
    return reviewCard('creative','Creative','<div class="mx-review-creative-body"><div class="mx-review-creative-info">'+details+'</div>'+preview+'</div>');
  }
  H.afterRender(async()=>{
    const slot=document.querySelector('[data-klaviyo-delivery]');
    if(!slot||slot.dataset.loading)return;
    slot.dataset.loading='true';
    try{
      const {versions}=await campaignRead('/klaviyo-results');
      if(!slot.isConnected)return;
      const rows=versions.filter(v=>v.banner_id===slot.dataset.klaviyoDelivery);
      if(!rows.length)return;
      slot.innerHTML='<h3>Klaviyo delivery</h3><p>Campaign '+h(rows[0].source_id)+'</p>'+
        rows.map(v=>'<div style="overflow-wrap:anywhere"><p>Version '+h(v.version_id)+'</p>'+
          '<strong>'+number(v.impressions)+'</strong> visible impressions · <strong>'+number(v.clicks)+'</strong> clicks</div>').join('');
      slot.hidden=false;
    }catch{
      if(slot.isConnected){slot.textContent='Klaviyo delivery counts are unavailable.';slot.hidden=false;}
    }
  });
  function review(c) {
    const grouped=groupedAudience(c);
    const readOnly=ui.manage||Boolean(savedGuidedDraft(c));
    const status=badge(c.status)+mock(seedNameScope(c));
    const basicSummary=reviewCard('basic','Basic information','<dl class="mx-review-fields">'+
      pair('Banner name',h(c.name)||'—')+
      pair('Priority',h(c.priority))+
      pair('Starts',h(time.formatSchedule(edgeInstant(c,'start'))||'—'))+
      pair('Ends',h(time.formatSchedule(edgeInstant(c,'end'))||'—'))+
      (c.description?.trim()?'<div class="mx-review-description"><dt>Description</dt><dd>'+h(c.description)+'</dd></div>':'')+
      '</dl>',status);
    const group=!liveFulfillment?audience(c):null;
    const conditions=liveFulfillment
      ?c.conditions.map(rule=>rule.attr==='batch'?'Batch · '+liveConditionValue(rule):(attrs[rule.attr]?.[0]||rule.attr)+' · '+rule.val)
      :c.conditions.map(r=>[attrs[r.attr]?.[0]||r.attr,r.op,r.val].join(' '));
    const audienceOptions=liveFulfillment&&c.conditions.some(rule=>rule.attr==='batch')&&!liveCampaign.options?liveLoading('options'):'';
    const audienceBody=grouped?campaignAudience.reviewContent(c,{readonly:readOnly}):'<dl class="mx-review-fields">'+[
      ['Matching conditions',h(c.audienceMode==='all'?'All cards in this channel':conditions.join(liveFulfillment?' · ':' '+(c.logic||'AND')+' '))||'—'],
      [liveFulfillment?'Matched magnets at last save':'Matched households / magnets',
        liveFulfillment?campaignCountLabel(c.matchCount):number(group.length)+' / '+number(group.length)],
      ['Data sources',liveFulfillment?h(c.conditions.some(rule=>rule.attr==='membership_tier')?'Hommio and Toki membership':'Hommio data'):
        h(sourceStatus().filter(r=>r[1]).map(r=>r[0]).join(' · '))]
    ].map(([label,value])=>pair(label,value)).join('')+'</dl>'+audienceOptions;
    const audienceSummary=reviewCard('audience','Audience Summary',audienceBody,liveFulfillment?'':mock('Audience counts are sample estimates.'));
    const overview='<section class="mx-review-overview" aria-label="Banner review">'+basicSummary+audienceSummary+reviewCreative(c)+
      (liveFulfillment&&H.channel()==='dtc'&&c.id&&grouped?'<section hidden aria-label="Klaviyo delivery" data-klaviyo-delivery="'+h(c.id)+'"></section>':'')+'</section>';
    if(grouped){
      const sample=browserAudience(c)&&!readOnly;
      return '<div class="ab-page mx-review-layout">'+(sample?campaignAudience.sampleNotice(
        'Save this draft in your browser. Publishing is unavailable for browser previews.','mx-preview-publish-help'):'')+
        overview+'</div>';
    }
    return '<div class="stack mx-review-layout">'+overview+(liveFulfillment?'':reviewPreview(c,group[0]))+'</div>';
  }
  function reviewPreview(c,firstMatch) {
    const key=c.id+'/'+ui.manage;
    if(ui.reviewPreview?.key!==key)ui.reviewPreview={key,household:''};
    const cards=previewCards(households,c);
    const profile=cards.find(row=>row.id===ui.reviewPreview.household)||firstMatch||cards[0];
    const day=edge(c,'start')>sampleTime?edge(c,'start'):sampleTime;
    const banners=rankedBanners(c,profile,day,!ui.manage||campaignInPeriod(c,day));
    const chooser=profile?field('Preview card',select(cards.map(row=>[row.id,row.id+' · '+row.card]),profile.id,'data-change="mx-review-household"')):'';
    const controls='<div class="mx-form mx-review-controls">'+chooser+'</div>';
    return H.consumerPreview(H.previewBrand(),'Consumer experience preview','Banner order for the selected sample card.',banners,{inline:true,controls});
  }
  function livePreviewState(key) {
    if(ui.livePreview?.key!==key)ui.livePreview={key,sn:'',result:null,error:'',busy:false};
    return ui.livePreview;
  }
  function livePreviewPanel(state) {
    const result=state.result;
    const form='<form class="mx-form" data-mx-sn-form>'+field('Registered card SN',
      '<input name="sn" required value="'+h(state.sn)+'" autocomplete="off" autocapitalize="characters">')+
      '<button type="submit" class="btn primary" '+(state.busy?'disabled':'')+'>Preview by SN</button></form>';
    const matches=result?.personalAudience?'Eligibility depends on the signed-in member’s current Toki tier.':result?.draftMatches==null?'':result.draftMatches?'Draft audience matches this card.':'Draft audience does not match this card.';
    const banners=result?.projectedBanners||result?.banners||[];
    const src=result?.consumerUrl;
    const link=src?'<a class="btn ghost" href="'+h(src)+'" target="_blank" rel="noopener">Open consumer app ↗</a>':'';
    const rendered=result?'<p>'+h(result.sn)+' · '+h(result.channel.toUpperCase())+'</p>'+
      (matches?'<p>'+h(matches)+'</p>':'')+(result.matchedGroups?.length?'<p>Matching audiences · '+result.matchedGroups.map(group=>h(group.name)).join(', ')+'</p>':'')+
      '<h3>'+(result.projectedBanners?'Draft Banner placements':'Banner placements')+'</h3>'+(banners.length?bannerPlacements(banners):'<p>No Banner for this card.</p>')+link+
      (result.products?.length?'<h3>Featured products</h3><ol class="mx-banner-preview">'+result.products.map(product=>
        '<li>'+(product.imageUrl?'<img src="'+h(product.imageUrl)+'" alt="">':'')+'<span>'+h(product.title)+'</span></li>').join('')+'</ol>':''):'';
    return panel('Live preview',form+
      (state.error?'<p class="mx-validation" role="alert">'+h(state.error)+'</p>':'')+rendered);
  }
  document.addEventListener('submit',async event=>{
    const form=event.target;
    if(!liveFulfillment||!form.matches('[data-mx-sn-form]'))return;
    event.preventDefault();
    const state=ui.livePreview;
    if(!state||state.busy)return;
    const preview=ui.preview;
    const candidate=preview&&!preview.live?liveCampaign.drafts.get(preview.id)||campaign(preview.id):null;
    if(candidate&&browserAudience(candidate))return;
    state.sn=String(new FormData(form).get('sn')).trim();
    state.busy=true;state.error='';state.result=null;H.render();
    try {state.result=await campaignRead('/preview',{sn:state.sn,...(candidate?{
      audienceMode:candidate.audienceMode,audience:liveAudienceRules(candidate),candidate:{...liveDraftData(candidate),id:candidate.id}
    }:{})});}
    catch(error){state.error=error.message;}
    finally {state.busy=false;if(ui.livePreview===state)H.render();}
  });
  H.action('mx-review-household',el=>{ui.reviewPreview.household=el.value;H.render()});
  H.action('mx-preview',()=>{
    if(!onCampaign()&&ui.batchId&&liveFulfillment){
      H.openExperiencePreview({mode:'batch',batchId:ui.batchId,label:'Batch'});
      return;
    }
    ui.error='';
    const isC=onCampaign(),subject=isC?ui.cKey:ui.batchId;
    if(isC&&!ui.manage) setDraft(draft());
    H.go(previewPath+'?'+new URLSearchParams({mode:isC?'campaign':'batch',id:subject,...(isC&&ui.manage?{live:'1'}:{})}).toString());
  });
  function previewContext(q) {
    const mode=q.get('mode')==='campaign'?'campaign':'batch';
    const id=q.get('id') || (mode==='campaign'?'CMP-012':batchIds[0]),live=q.get('live')==='1';
    const key=mode+'/'+id+'/'+live;
    if(!ui.preview || ui.preview.key!==key) ui.preview={key,mode,id,live,batchId:id,household:'',sim:{}};
    return ui.preview;
  }
  function previewCampaign(p) {
    const value=p.live?campaign(p.id):H.get('mx.draft.'+p.id,null)||campaign(p.id);
    return value?currentExperience(value):null;
  }
  function previewCards(pool,c) {
    const samples=[];
    for(const b of batchIds){
      const bs=pool.filter(x=>x.batch===b);
      if(c){const first=bs.find(x=>matches(x,c));if(first)samples.push(first)}
      samples.push(...bs.slice(0,4));
    }
    return [...new Map(samples.map(s=>[s.id,s])).values()];
  }
  H.page(previewPath,(_path,q)=>{
    const p=previewContext(q), isC=p.mode==='campaign';
    const back=H.button(isC?'Back to banner':'Back to batch','mx-preview-back',{iconOnly:true,icon:'arrow-left'});
    if(liveFulfillment&&isC){
      const demo=H.ctx.query.get('preview')==='local'?audienceSample.getDraft(p.id):liveCampaign.drafts.get(p.id);
      if(demo&&browserAudience(demo))return H.head({title:'Banner preview',actions:link('Review sample banner',
        campaignsPath+'/'+p.id+'?step=review'+(demo.localOnly?'&preview=local':''))})+panel('Audience Summary',campaignAudience.reviewContent(demo,{showPreviewProgress:true}));
      return H.head({title:'Consumer preview',desc:'Inspect matching banners for a registered card.',back})+
        (!hasCampaignData(p.id)||liveCampaign.error?liveLoading('load'):livePreviewPanel(livePreviewState(p.key)));
    }
    const c=isC?previewCampaign(p):null;
    if(isC&&!c) return notFound(H.campaignsLabel,campaignsPath,'View banners');
    if(!isC&&!ordersByBatch[p.batchId])return notFound('Batch',batchesPath,'View batches');
    const choices=previewCards(isC?households:households.filter(x=>x.batch===p.batchId),c);
    const base=choices.find(x=>x.id===p.household)||(c&&choices.find(x=>matches(x,c)))||choices[0];
    if(!base) return H.empty('No cards available for preview','This batch has no recorded card serial numbers.',H.backLink('Back to batches',batchesPath,{iconOnly:false}));
    const profile={...base,...p.sim}, b=batch(base.batch);
    const fallback=isC?b.values:(batchDraft(base.batch)||b.values);
    const day=c && edge(c,'start')>sampleTime?edge(c,'start'):sampleTime;
    const candidates=isC?campaigns().filter(x=>x.id!==c.id&&campaignInPeriod(x,day)):[];
    if(isC&&inWindow(c,day)&&(!p.live||campaignInPeriod(c,day))) candidates.push(c);
    const {hits}=resolveCampaign(profile,candidates);
    const identity=H.previewBrand();
    const banners=isC?rankedBanners(c,profile,day,!p.live||campaignInPeriod(c,day)):null;
    const result=isC?panel('Banner placements',banners.length?bannerPlacements(banners):'<p class="muted">No matching banners.</p>'):
      panel('Field sources',keys.map(k=>{
        const label=fallback[k]?'Batch Default':'Not configured';
        return '<div class="mx-source"><strong>'+h(fields[k][0])+'</strong><span>'+h(fallback[k]?objectValue(k,fallback[k]):'Not configured')+'</span><small>'+label+'</small></div>';
      }).join(''),mock(['Field sources are resolved using the simulated card and local experience records.',resourceScope(fallback)].filter(Boolean).join(' ')));
    return H.head({title:'Consumer preview',desc:isC?'Inspect banner matching and preview the consumer app.':'Inspect the batch settings and preview the consumer app.',back})+
      '<div class="mx-preview-layout"><div class="stack">'+panel(isC?'Household simulator':'Batch preview',
        '<div class="mx-form">'+(!isC?field('Batch',select(batchIds.map(x=>[x,x+' · '+ordersByBatch[x].template]),p.batchId,'data-change="mx-preview-batch"')):'')+
        field(isC?'Household / card':'Representative card',select(choices.map(x=>[x.id,x.id+' · '+x.card]),base.id,'data-change="mx-household"'))+
        (isC?H.audienceAttributes().map(({key,label,values})=>field(label,select(key==='membership_tier'?[['','Unknown'],...values]:values,profile[key]??'','data-change="mx-sim" data-key="'+key+'"'))).join(''):'')+'</div>',(!isC?badge(batchDraft(base.batch)?'Draft':b.published?'Published':'Unpublished'):'')+mock('Household profiles, card assignments and available batch records are simulated.'))+
      (isC?panel('Banner matching',dl([['Matching banners',h(hits.map(x=>x.name+' · P'+x.priority).join(' / ')||'None')],['Resolved default',h(base.batch)],['Simulation time',stamp(day)]]),mock('Matching uses the sample household and current configuration.')):'')+
      '</div>'+H.consumerPreview(identity,'Live preview',isC?'Banners for the selected sample card.':'This live view shows the consumer app’s current content. Batch settings are listed separately.',banners)+
      '<div class="stack">'+result+'</div></div>';
  });
  H.action('mx-preview-batch',el=>{ui.preview.batchId=el.value;ui.preview.household='';H.render()});
  H.action('mx-household',el=>{ui.preview.household=el.value;ui.preview.sim={};H.render()});
  H.action('mx-sim',el=>{ui.preview.sim[el.dataset.key]=el.value||null;H.render()});
  H.action('mx-preview-back',()=>{
    if(H.goBack())return;
    const p=ui.preview;
    if(p.mode==='campaign'){
      ui.cKey=p.id;ui.manage=p.live;ui.step=3;ui.error='';
      H.go(campaignsPath+'/'+p.id);
    }else{
      const editing=ui.editing||!!batchDraft(p.batchId)||!batch(p.batchId).published;
      H.go(editing?batchConfigurationPath(p.batchId):batchDetailPath(p.batchId));
    }
    ui.preview=null;
  });
  function batchChecks() {
    const vals=bValues();
    return Object.keys(vals).filter(k=>!usable(k,vals[k]));
  }
  function showPublishConfirmation(action,attrs='',name='',campaign=null) {
    const pilotSn=campaign?.audienceGroups?.length===1&&campaign.audienceGroups[0].pilotSn;
    H.dialog('Publish this banner?',(name?'<p><strong>'+h(name)+'</strong></p>':'')+
      (pilotSn?'<p>Publish only to test card '+h(pilotSn)+' for signed-in shoppers who match the source audience.</p>':
      '<p>Once published, this banner will appear on matching magnets during the scheduled dates.</p>'),
      btn(name?'Cancel':'Back to edit','mx-close')+btn('Confirm publish',action,attrs,'primary'));
  }
  H.action('mx-simulate',()=>{
    const c=draft();
    if(!localCreation()||!sandboxBanner(c)||ui.step!==reviewStep)return;
    const issue=basicError(c)||creativeError(c)||checks(c).find(row=>!row[1])?.[2];
    if(issue)return H.dialog('Review sandbox banner','<p>'+h(issue)+'</p>',btn('Close','mx-close'));
    H.dialog('Simulate publishing?', '<p>'+h(c.name)+' · '+bannerPage(c)+'</p><p>No cards or customers will receive this banner.</p>',
      btn('Cancel','mx-close')+btn('Confirm simulation','mx-simulate-confirm','','primary'));
  });
  H.action('mx-simulate-confirm',async el=>{
    const c=draft();
    if(!localCreation()||!sandboxBanner(c)||ui.step!==reviewStep||el.disabled)return;
    el.disabled=true;
    try {
      const rows=await H.readSandboxBannerProducts();
      if(!localCreation()||draft().creationKey!==c.creationKey||!el.isConnected)return;
      if(sandboxProduct(c.productId)&&!rows.some(row=>row.id===c.productId)){
        creativeCatalog.delete(creativeKey());
        H.close();selectCampaignStep(creativeStep);ui.error='This sample is no longer available. Choose another product.';H.render();return;
      }
      // Later edits to a draft must not reschedule the last confirmed simulation.
      const sandboxPublication={status:'published',startsAt:edgeInstant(c,'start'),endsAt:edgeInstant(c,'end')};
      const saved={...c,sandboxPublication,updated:time.displayDay(new Date()),audienceSummary:null};
      sessionStorage.setItem(newBannerSessionKey(),JSON.stringify(saved));
      liveCampaign.drafts.delete(c.id);
      H.go(campaignsPath);
    } catch {H.toast('Could not verify or save the sandbox preview. Try again.');el.disabled=false;}
  });
  H.action('mx-publish',async()=>{
    if(liveFulfillment && !onCampaign())return H.toast('Batch experience publishing awaits the banner scope decision.');
    const isC=onCampaign(), c=isC?draft():null,b=isC?null:batch(ui.batchId);
    if(isC&&sandboxBanner(c))return;
    if(isC&&H.campaignGate&&!await H.campaignGate.before())return;
    const failed=isC?checks(c).filter(x=>!x[1]).map(x=>x[2]):batchChecks().map(k=>'Choose a value for '+fields[k][0]+'.');
    if(isC&&basicError(c))failed.unshift(basicError(c));
    if(isC&&!savedGuidedDraft(c)&&creativeError(c))failed.unshift(creativeError(c));
    if(failed.length){
      H.dialog(isC&&groupedAudience(c)?'Review this preview':'Resolve before publishing',
        (liveFulfillment?'':mock('Audience and resource checks use local sample records.'))+'<ul class="mx-issues">'+failed.map(x=>'<li>'+h(x)+'</li>').join('')+'</ul>',btn('Back to edit','mx-close'));return;
    }
    if(isC&&browserAudience(c)&&!savedGuidedDraft(c))return;
    if(liveFulfillment&&isC){
      if(c.ai){void H.bannerAI.confirm(c);return;}
      showPublishConfirmation('mx-confirm','','',c);
      return;
    }
    const previous=isC?campaign(c.id):null;
    const vals=isC?c.overrides:bValues();
    const before=isC?previous?.overrides||{}:b.values;
    const changed=keys.filter(k=>Object.hasOwn(vals,k)!==Object.hasOwn(before,k)||JSON.stringify(vals[k])!==JSON.stringify(before[k])).map(k=>fields[k][0]);
    const details=isC?['name','description','start','startTime','end','endTime','priority','logic','conditions','bannerUrl','bannerArtwork','bannerCta','surveyReward'].filter(k=>JSON.stringify(previous?.[k])!==JSON.stringify(c[k])):[];
    const updated = [...(details.length?['Banner information or audience']:[]),...changed];
    const scope=isC?number(audience(c).length)+' households · '+number(audience(c).length)+' cards':number(orderFor().quantity)+' cards';
    const delivery=isC?'During the scheduled dates, matching cards show up to five banners in priority order. A configured survey reward is issued after the first valid submission.':'The new default applies to this batch. Eligible banner overrides are preserved in the simulation.';
    H.dialog(isC?'Publish Banner?':'Publish batch experience?',
      dl([['Publishing',h(isC?c.name:ui.batchId)],['Changes',h(updated.join(', ')||'Publish the current configuration')],['Impact',scope+' '+mock(isC?'Projected reach is calculated from the sample household profiles that match your conditions.':'Card quantity comes from the sample batch order.')],['When it takes effect',h(delivery)]])+
      '<p class="small muted">This confirmation updates the local design sample.</p>',btn('Back to edit','mx-close')+btn('Confirm publish','mx-confirm','','primary'));
  });
  function publishedBatch(current,values){
    return {...batchState(current),published:true,values:clone(values),updated:sampleDay};
  }
  H.action('mx-confirm',el=>{
    if(onCampaign()){
      const c=draft();
      if(basicError(c)||checks(c).some(x=>!x[1])){H.close();H.toast('Resolve the review checks before publishing.');return}
      if(browserAudience(c)&&!savedGuidedDraft(c)){H.close();return;}
      if(liveFulfillment){
        if(c.ai&&el?.dataset.immediate==='yes'){
          const schedule=scheduleFields(new Date().toISOString(),edgeInstant(c,'end'));
          Object.assign(c,schedule);
        }
        void writeCampaign('publish',c);return;
      }
      c.overrides=c.bannerArtwork?{}:{product:productIds(c.overrides.product)};
      c.status=windowStatus(c);c.updated=sampleDay;
      saveCampaign(c);H.set(workKey(),null);H.set('mx.draft.'+c.id,null);
      ui.cKey=c.id;ui.manage=true;ui.step=reviewStep;ui.error='';
      H.close();H.go(campaignsPath+'/'+c.id);H.toast('Banner published.');
    }else{
      if(batchChecks().length){H.close();H.toast('Check the selected resources.');return}
      const id=ui.batchId,b=publishedBatch(batch(id),bValues());
      H.set('mx.batch.'+id,b);H.set('mx.batchdraft.'+id,null);
      H.close();H.go(batchDetailPath(id));H.toast('Batch experience published.');
    }
  });
})();
