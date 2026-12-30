(() => {
  'use strict';
  const H=window.Hub,{h}=H,base='/brand/resources/';
  const amazon=()=>H.channel()==='amazon';
  const liveSurveyHost=typeof document!=='undefined'&&new URL(document.baseURI).pathname==='/brand-ui-assets/';
  const read=id=>document.getElementById(id)?.value.trim()||'';
  const marker=t=>H.mockTag(t);
  const field=(label,control)=>'<label class="field"><span>'+H.providerText(label)+'</span>'+control+'</label>';
  const input=(id,value='',type='text',attrs='')=>'<input id="'+id+'" type="'+type+'" value="'+h(value)+'" '+attrs+'>';
  const opt=(value,label,current)=>'<option value="'+h(value)+'" '+(value===current?'selected':'')+'>'+h(label)+'</option>';
  const panel=(title,body,actions='')=>'<section class="panel ops-block"><div class="panel-head"><h2>'+H.providerText(title)+'</h2>'+actions+'</div><div class="panel-body">'+body+'</div></section>';
  const safeUrl=value=>{try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)?url:null;}catch{return null;}};
  const external=(label,target)=>{const url=safeUrl(target);return url?'<a class="order-link" href="'+h(url.href)+'" target="_blank" rel="noopener noreferrer">'+h(label)+' '+H.icon('arrow-up-right',13)+'</a>':h(label);};
  const formError=(id,text)=>{const el=document.getElementById(id);if(el){el.hidden=false;el.textContent=text;el.focus();}return false;};
  const errorBox=id=>'<p id="'+id+'" class="res-error" role="alert" tabindex="-1" hidden></p>';
  function jumpUrl(row){
    const url=safeUrl(row?.url);
    if(!url)return '';
    if(amazon())url.searchParams.set('tag','hommio-20');
    else {url.searchParams.set('utm_source','hommio');if(row.utm)url.searchParams.set('utm_campaign',row.utm);}
    return url.href;
  }
  const productRows=()=> (H.amazonCatalog?.()||[]).map(r=>({...r,
    name:r.name,sku:r.asin,tags:r.classifications?.join(', ')||'Coffee',updated:r.updated||'2026-12-01',sync:'Authorized',color:'olive',price:r.price??null,
    mockFields:r.mockFields??['name','sku','tags','url','updated','sync','color']}));
  function amazonCatalogHead(actions,sandbox=false,back=''){
    return H.head({title:'Products',desc:'Browse the authorized Amazon catalog for each selling account.',back,
      actions:sandbox?'<span data-amazon-sync-slot>'+actions+'</span>':actions,
      search:H.pageSearch('Search Amazon products',sandbox?'sb-search':'op-catalog-search',
        {placeholder:'Search by product or ASIN',attrs:{'aria-controls':sandbox?'sb-catalog':'op-amazon-catalog'}})});
  }
  function amazonProducts(q){
    const products=H.resources('products');
    const setup=q.get('setup')==='1';
    const confirmed=setup&&H.get('setup-products',false);
    const back=confirmed?H.backLink('Back to Analytics','/brand/analytics'):'';
    const setupAction=setup&&!confirmed?H.button('Confirm catalog','op-confirm-catalog',{variant:'primary',attrs:{disabled:!products.length}}):'';
    const guide=H.amazonResources?.catalogGuide(products)||'';
    const render=()=>amazonCatalogHead(setupAction+(H.amazonResources?.catalogActions(Boolean(guide))||''),false,back)+
      '<div data-product-guidance '+(guide?'':'hidden')+'>'+guide+'</div>'+
      amazonTable(products)+
      (H.amazonResources?.catalog()||'');
    const id=q.get('detail');
    if(id)queueMicrotask(()=>{if(H.ctx.path===base+'products')amazonProduct(id);});
    return render();
  }
  function amazonTable(products,sandbox=false){
    return '<section id="'+(sandbox?'sb-catalog':'op-amazon-catalog')+'" class="panel ops-block">'+
      (sandbox?'<div class="sb-catalog-label">'+H.amazonEnvironment.badge+' Amazon catalog</div>':'')+
      '<div class="table-scroll" role="region" tabindex="0" aria-label="Amazon catalog items"><table class="data-table"><thead><tr>'+H.columnHeaders([
        ['Product','The name of the listing in the authorized Amazon catalog.'],
        ['ASIN','The Amazon Standard Identification Number for the listing.'],
        ['Marketplace','The Amazon marketplace and, when recorded, the seller associated with the listing.'],
        ['Brand','The brand name on the Amazon listing.'],
        ['Product types','The product types assigned to the listing by Amazon.']
      ])+'</tr></thead><tbody>'+
        products.map(row=>'<tr data-catalog-row data-list-item="'+h([row.name,row.asin,row.sellerId||row.accountId].filter(Boolean).join(' ').toLowerCase())+'"><td>'+H.button(row.name,sandbox?'sb-detail':'op-amazon-product',{variant:'ghost',attrs:{'data-id':row.id}})+(row.status==='archived'?' <span class="muted">Unavailable</span>':'')+'</td><td>'+h(row.asin||'—')+'</td><td>'+h(row.marketplace||'—')+(row.sellerId?' <small class="muted">'+h(row.sellerId)+'</small>':'')+'</td><td>'+h(row.brand||(location.protocol==='file:'?'Fieldwork Coffee':'—'))+'</td><td>'+h(row.productTypes?.join(', ')||'—')+'</td></tr>').join('')+'</tbody></table></div><p class="res-table-empty muted" data-list-empty '+(products.length?'hidden':'')+'>No matching catalog items.</p>'+
      (location.protocol==='file:'?marker('Local Amazon selling accounts and sample catalog items'):'')+H.listFooter(products.length,'product')+'</section>';
  }
  function amazonOffers(product){
    if(product.status==='archived')return '';
    const offers=product.offers||[];
    const synced=Date.parse(product.updated);
    return '<section class="stack" aria-label="Price and stock"><strong>Price and stock</strong>'+
      (Number.isFinite(synced)?'<small class="muted">Last synced '+h(new Date(synced).toLocaleString())+'</small>':'')+
      (offers.length?offers.map(o=>'<div style="overflow-wrap:anywhere;border-top:1px solid #ddd;padding-top:10px">'+
        '<div class="muted">SKU '+h(o.sku||'—')+' · '+h(o.channel==='DEFAULT'?'Seller fulfilled':o.channel||'Unknown fulfillment')+'</div>'+
        '<strong>'+h(o.price!=null&&o.currency?o.currency+' '+o.price:'Price unknown')+'</strong>'+
        '<div>Available: '+h(String(o.quantity??'Unknown'))+'</div></div>').join(''):
        '<p class="muted">Price and stock unavailable for this item.</p>')+'</section>';
  }
  function amazonProduct(id, samples){
    const r=(samples||H.resources('products')).find(x=>x.id===id);
    if(!r){H.dialog('Product unavailable','<p>This item is outside this catalog.</p>',H.button('Close','shell-close'));return;}
    const image=r.imageUrl||r.image_url;
    H.drawer(r.name,'<div class="stack">'+(location.protocol==='file:'?marker('Amazon catalog fixture'):'')+
      (samples?'<div>'+H.amazonEnvironment.badge+'</div>':'')+
      (image?'<img width="112" height="100" style="object-fit:contain" alt="" src="'+h(image)+'">':'<p>No image available</p>')+
      '<div>ASIN <strong>'+h(r.asin||'—')+'</strong></div><div>Marketplace <strong>'+h(r.marketplace||'—')+'</strong></div><div>Classification <strong>'+h(r.classifications?.join(', ')||'—')+'</strong></div><div>Product type <strong>'+h(r.productTypes?.join(', ')||(location.protocol==='file:'?'Grocery':'—'))+'</strong></div>'+amazonOffers(r)+(location.protocol==='file:'?'<div>Attribution tag <strong>hommio-20</strong></div>':'')+(r.status==='archived'?'<p>Seller offer unavailable</p>':samples?'':external('Open product',location.protocol==='file:'?jumpUrl(r):r.url))+'</div>',H.button('Done','shell-close'));
  }
  H.action('op-amazon-product',el=>amazonProduct(el.dataset.id));
  H.action('op-confirm-catalog',()=>{if(!H.resources('products').length)return;H.set('setup-products',true);H.render();H.toast('Catalog confirmed');});
  H.action('op-catalog-search',el=>H.filterList(document.getElementById('op-amazon-catalog'),el.value));
  function dtcProduct(row){
    const handle=safeUrl(row.url)?.pathname.split('/').filter(Boolean).at(-1)||'—';
    const destination=location.protocol==='file:'?jumpUrl(row):row.url;
    return (safeUrl(destination)?external('Open product',destination):'<p class="muted">Product page unavailable.</p>')+
      '<details class="ops-extra"><summary>'+H.providerText('Shopify product information')+'</summary><dl><dt>Product ID</dt><dd>'+h(row.id)+'</dd><dt>Handle</dt><dd>'+h(handle)+'</dd><dt>Product type / vendor / status</dt><dd>'+h([row.productType||'—',row.vendor||'—',row.status||'—'].join(' · '))+' '+(location.protocol==='file:'?marker('Example Shopify source fields'):'')+'</dd></dl></details>';
  }


  function quikrEntries(){
    const products=H.resources('products').map(p=>({id:p.id,title:p.name,kind:'Product',url:jumpUrl(p),terms:[p.name,p.productType,...(p.productTypes||[]),...(p.classifications||[]),...String(p.tags||'').split(',').map(s=>s.trim())]}));
    const rewards=(H.campaignOffers?.('coupon')||H.resources('rewards')).filter(c=>c.enabled!==false && c.inventory!==0);
    const coupons=rewards.map(r=>({id:r.id,title:r.name,kind:'Coupon',url:r.url||r.jumpUrl,terms:[r.name,r.code].filter(Boolean)}));
    const campaigns=H.magnetSummary().campaigns.filter(c=>c.status==='Active').map(c=>({id:c.id,title:c.name,kind:'Banner',terms:[c.name,c.overrides?.screen]}));
    const links=H.get('quikr-brand-links',[]).map(r=>({...r,kind:'Brand link',terms:[r.title,r.purpose]}));
    return [...links,...products,...coupons,...campaigns];
  }
  function intentMatches(term,sn){
    const winner=sn&&H.winningCampaignForSn?.(sn);
    return quikrEntries().filter(entry=>{
      if(entry.kind==='Banner' && entry.id!==winner?.id)return false;
      return entry.terms.some(raw=>{
        const label=String(raw||'').trim().toLowerCase();
        const query=label==='subscribe'?term.replace(/unsubscribe/g,' '):term;
        return Boolean(label)&&(query.includes(label)||(query.trim().length>=3&&label.includes(query.trim())));
      });
    });
  }
  function matchedLink(row){
    if(row.kind==='Banner')return H.link('Preview banner','/brand/magnets/preview?mode=campaign&id='+encodeURIComponent(row.id));
    if(row.url)return external('Open destination',row.url);
    if(row.id&&['Product','Coupon'].includes(row.kind))return H.link('View '+row.kind.toLowerCase(),base+(row.kind==='Coupon'?'rewards':'products')+'?detail='+encodeURIComponent(row.id));
    return '';
  }

  function phase(row){
    if(row.status==='Draft')return 'Draft';
    const now=Date.now();
    if(row.status==='Ended' || Date.parse(row.endsAt)<=now)return 'Ended';
    if(row.status==='Paused')return 'Paused';
    return Date.parse(row.startsAt)>now?'Upcoming':'Active';
  }
  function dimensions() {
    const available = H.audienceAttributes().filter(attr => attr.key !== 'batch');
    const samples = [
      {key:'ritual',label:'Coffee ritual',values:['Morning brewer','Afternoon brewer','Weekend brewer'],source:'Sample'},
      {key:'activity',label:'Tap activity',values:['Returning','First tap'],source:'Sample'},
      {key:'city',label:'City',values:['Austin','Portland','Seattle'],source:'Sample'},
      {key:'shopping_ingredient',label:'Shopping list ingredient',values:['Oat milk','Coffee','Cinnamon'],source:'Sample'}
    ];
    const merged = new Map(available.map(attr=>[attr.key,attr]));
    for (const sample of samples) {
      const existing = merged.get(sample.key);
      merged.set(sample.key, existing
        ? {...existing,values:existing.values.length?existing.values:sample.values}
        : sample);
    }
    return [...merged.values()];
  }
  let surveyTargets, targetScope;
  function answerMapping(key=''){
    if(!liveSurveyHost)return '';
    const options=(surveyTargets||[]).filter(row=>row.answerChoices?.length);
    const row=options.find(row=>row.key===key);
    return '<label class="field"><span>Use answer for card targeting</span><select data-answer-map>'+
      opt('','All',key)+options.map(o=>opt(o.key,o.label,key)).join('')+
      (key&&!row?opt(key,key,key):'')+'</select></label><small class="muted" data-answer-values>'+
      (row?'Matching answers: '+h(row.answerChoices.join(' / ')):'')+'</small>';
  }
  function surveyAudience(selected,available){
    const unavailable = Object.entries(selected).filter(([key]) => !available.some(attr => attr.key === key));
    const retained = unavailable.map(([key,value]) =>
      '<li><input type="hidden" data-retained-dimension="' + h(key) + '" value="' + h(value) + '">' + h(key) + ' · ' + h(value) + '</li>').join('');
    const visible=available.filter(row=>!liveSurveyHost || row.source || ['batch','membership_tier'].includes(row.key) || Object.hasOwn(selected,row.key));
    const attribute = ({ key, label, options, values, source, covered, multiple }) => {
      const id = 'ops-survey-dim-' + key;
      const current = selected[key] || '';
      const choices = [...(options??values.map(value=>({value,label:value})))];
      const chosen=typeof current==='object'?current.values:current?[current]:[];
      chosen.forEach(value=>{if(!choices.some(option=>option.value===value))choices.unshift({value,label:value});});
      const operator=typeof current==='object'?current.operator:multiple?'any':'is';
      const operators=multiple?[['any','Any of'],['all','All of'],['none','None of'],['contains','Contains'],['not_contains','Does not contain']]:[['is','Is'],['is_not','Is not']];
      const operatorField=source?'<label class="field"><span>Match</span><select data-survey-operator="'+h(key)+'">'+operators.map(([value,name])=>opt(value,name,operator)).join('')+'</select></label>':'';
      const includeId = 'ops-survey-include-' + key;
      return '<div class="survey-dimension-row"><label class="survey-dimension-toggle" for="' + h(includeId) + '">'
        + '<input id="' + h(includeId) + '" type="checkbox" data-survey-dimension="' + h(key) + '" aria-label="Include ' + h(label) + '" '
        + (Object.hasOwn(selected,key) ? 'checked' : '') + '><span>' + h(label) + '</span></label>'
        + operatorField+'<label class="survey-dimension-value"><span>' + h(label) + ' value</span><select id="' + h(id) + '" data-survey-dimension-value="' + h(key) + '" aria-label="' + h(label) + ' value"'+(source&&multiple?' multiple size="3"':'')+'>'
        + (chosen.length||source&&multiple ? '' : H.emptySelectOption()) + choices.map(option => opt(option.value, option.label, chosen.includes(option.value)?option.value:'')).join('') + '</select></label>' + (source?'<small class="muted">'+h(source)+' · '+h(String(covered??0))+' cards with evidence</small>':'')+'</div>';
    };
    const attributes=visible.filter(row=>!liveSurveyHost||row.source).map(attribute).join('');
    const existing=liveSurveyHost?visible.filter(row=>!row.source).map(attribute).join(''):'';
    const audience = '<fieldset class="survey-audience"><legend>Audience dimensions</legend>'
      + '<p class="survey-audience-hint">Choose one or more dimensions. Selected conditions must all match.</p>'
      + (liveSurveyHost?'':'<div class="survey-audience-sample"><span class="res-chip">mockdata</span><small>Example audience options for this prototype</small></div>')
      + (liveSurveyHost&&!available.length?'<p>No targeting values are available for this channel.</p>':'')
      + '<div class="survey-audience-list">' + attributes + '</div></fieldset>'
      + (existing?'<fieldset class="survey-audience"><legend>Distribution and saved conditions</legend><div class="survey-audience-list">'+existing+'</div></fieldset>':'');
    return audience+(retained ? '<p>'+(liveSurveyHost?'Saved audience conditions without current options':'These saved conditions need their source to match cards.')+'</p><ul>' + retained + '</ul>' : '');
  }
  let groupEditor, groupDraft;
  function refreshSurveyGroups(){
    const surface=document.querySelector('[data-survey-group-editor]');
    if(surface&&groupDraft)surface.innerHTML=groupEditor.render(groupDraft);
  }
  async function surveyAudienceLibrary(data){
    const url='/api/admin/campaigns/audience/saved?view=live&source=sn&channel='+encodeURIComponent(H.channel());
    const response=await fetch(url,{credentials:'same-origin',cache:'no-store',
      ...(data&&{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Could not load audiences.');
    return result;
  }
  function createGroupEditor(){
    return window.createCampaignAudience({survey:true,sample:{catalog:{filters:[]}},
      draft:()=>groupDraft,setDraft:d=>{groupDraft=d;},active:d=>groupDraft===d&&Boolean(document.querySelector('[data-survey-group-editor]')),
      renderSurface:refreshSurveyGroups,panel,
      savedAudiences:{enabled:()=>window.brandAccount?.access?.canWriteConfig===true&&!groupDraft?.retained?.length,
        list:()=>surveyAudienceLibrary(),save:data=>surveyAudienceLibrary(data)},
      btn:(label,action,attrs,variant)=>H.button(label,action,{attrs,variant}),
      live:{enabled:()=>true,catalog:()=>surveyTargets.filter(r=>r.source),products:()=>[],coupons:()=>[],
        batches:()=>(surveyTargets.find(r=>r.key==='batch')?.options||[]).map(o=>({id:o.value,label:o.label})),
        preview:async (groups,signal)=>{
          const response=await fetch('/api/admin/campaigns/audience/preview?view=live&source=sn&channel='+encodeURIComponent(H.channel()),{
            method:'POST',credentials:'same-origin',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({groups})});
          const report=await response.json();
          if(!response.ok)throw Error(report.error||'Audience preview failed.');
          return report;
        }}
    });
  }
  function mountSurveyGroups(container){
    const row=JSON.parse(container.dataset.surveyTargets);
    const saved=row.retainedRules||row.audience||Object.entries(row.dimensions||{}).map(([key,value])=>key==='batch'?
      {kind:'batch',boxId:value}:{kind:'dimension',dimensionKey:key,value:typeof value==='object'?value.values[0]:value,snFilter:typeof value==='object'?value:null});
    const imported=[],batches=[],retained=[];
    for(const rule of saved){
      const definition=surveyTargets.find(r=>r.key===rule.dimensionKey&&r.source);
      if(row.audienceGroups)retained.push(rule);
      else if(definition)imported.push(rule.snFilter||{filter:definition.key,operator:definition.multiple?'any':'is',values:[rule.value]});
      else if(rule.kind==='batch'&&saved.filter(r=>r.kind==='batch').length===1)batches.push(rule.boxId);
      else retained.push(rule);
    }
    const groups=row.audienceGroups||[{id:crypto.randomUUID(),name:'Audience 1',type:'custom',libraryCandidate:!retained.length,cardScope:batches.length?'batches':'all',
      batchIds:batches,filters:imported.length?[imported]:[],exclusions:[]}];
    groupDraft={id:row.id||'new',audienceGroups:groups,retained};
    groupEditor??=createGroupEditor();
    container.innerHTML='<div data-survey-group-editor></div>'+(retained.length?'<details><summary>Additional saved conditions</summary>'+
      retained.map(r=>'<p>'+h(r.kind==='batch'?'Batch · '+r.boxId:r.dimensionKey+' · '+r.value)+'</p>').join('')+'</details>':'');
    refreshSurveyGroups();
    container.dataset.state='ready';
  }
  const rewardSummary = row => row.points>0 ? row.points+' points per submission'+
    (row.maxPoints==null?'':' · '+row.maxPoints+' points max per magnet') : 'No reward';
  const includesCoupon=type=>type==='both'||type==='coupon';
  const includesPoints=type=>type==='both'||type==='points';
  function rewardControls(row,points){
    const type=row.rewardType||(row.rewardCouponId?(row.points>0?'both':'coupon'):(row.points>0?'points':'none'));
    const choices=[['none','No reward'],['points','Points'],['coupon','Coupon'],['both','Points + Coupon']];
    const coupon=field('Reward coupon','<select id="ops-survey-coupon" aria-label="Reward coupon">'+
      opt(row.rewardCouponId||'',row.rewardCouponId?row.rewardCouponTitle||'Loading coupon…':'Choose a coupon',row.rewardCouponId||'')+'</select>');
    return field('Reward type','<select id="ops-survey-reward" aria-label="Reward type">'+choices.map(([id,label])=>opt(id,label,type)).join('')+'</select>')+
      '<div id="ops-reward-points"'+(includesPoints(type)?'':' hidden')+'>'+points+'</div>'+
      '<div id="ops-reward-coupon"'+(includesCoupon(type)?'':' hidden')+'>'+coupon+
      '<p class="muted">Issued once per card after completion. Eligible cards cannot claim it while this survey is pending. Points requirements still apply.</p>'+
      '<p id="ops-reward-stock" role="status" class="muted"></p></div>';
  }
  function syncRewardFields(){
    const type=read('ops-survey-reward');
    if(!type)return;
    document.getElementById('ops-reward-points').hidden=!includesPoints(type);
    document.getElementById('ops-reward-coupon').hidden=!includesCoupon(type);
    if(includesCoupon(type))void loadRewardCoupons();
  }
  async function loadRewardCoupons(){
    const select=document.getElementById('ops-survey-coupon');
    const note=document.getElementById('ops-reward-stock');
    if(!select||select.dataset.loading||!H.couponUI)return;
    select.dataset.loading='true';
    select.disabled=true;
    note.textContent='Checking coupons…';
    const selected=select.value;
    try{
      const [catalog,stock]=await Promise.all([H.couponUI.formalRequest(),H.couponUI.formalRequest('/inventory')]);
      if(!select.isConnected)return;
      if(catalog.tokiBound||catalog.shopifyClaimsClosed){
        note.textContent='Toki manages rewards for this store. Select Points or No reward.';
        return;
      }
      const coupons=catalog.coupons.filter(c=>!c.archivedAt||c.id===selected);
      const options=[new Option('Choose a coupon','')];
      for(const c of coupons){
        const issue=H.couponUI.issueFor(c,stock);
        const active=c.enabled&&!c.archivedAt&&c.claimLimit!==0&&(!c.status||c.status.toLowerCase()==='active')&&
          !(Date.parse(c.startsAt)>Date.now()||Date.parse(c.endsAt)<=Date.now())&&!issue;
        const choice=new Option(c.title+(active?'':' (unavailable)'),c.id);
        choice.disabled=!active;
        const count=stock.counts?.[c.campaignId];
        const end=window.WorkspaceTime.formatDisplay([c.endsAt,c.campaignEndsAt].filter(Boolean)
          .sort((a,b)=>Date.parse(a)-Date.parse(b))[0]);
        const rule=H.couponUI.claimMode(c);
        const ruleName=rule==='campaign'?'Restricted audience':rule==='points'?
          'Requires '+H.couponUI.pointThreshold(c)?.points+' pts':'No points required';
        choice.dataset.details=[active?'Active':c.archivedAt?'Archived':!c.enabled?'Claims paused':'Unavailable',
          ruleName,Number.isInteger(count)?count+(count===1?' code':' codes'):'Stock unknown',end?'Ends '+end:'No end date'].join(' · ');
        options.push(choice);
      }
      if(selected&&!coupons.some(c=>c.id===selected)){
        const missing=new Option('Coupon unavailable',selected);missing.disabled=true;options.push(missing);
      }
      select.replaceChildren(...options);select.value=selected;select.disabled=false;
      select.onchange=()=>{note.textContent=select.selectedOptions[0]?.dataset.details||
        (options.length===1?'No coupons available. Import a discount in Coupons.':'');};
      select.onchange();
    }catch(error){
      if(!select.isConnected)return;
      note.textContent='Could not confirm available coupons. ';
      const retry=document.createElement('button');retry.type='button';retry.textContent='Try again';
      retry.onclick=()=>{delete select.dataset.loading;void loadRewardCoupons();};
      note.append(retry);
    }
  }
  document.addEventListener('change',event=>{
    if(event.target.id==='ops-survey-reward')syncRewardFields();
    if(event.target.name==='survey-start-mode'){
      const now=event.target.value==='now';
      const start=document.getElementById('ops-survey-start');
      start.closest('[data-scheduled-start]').hidden=now;
      start.disabled=now;
      start.required=!now;
    }
  });
  function surveyControls(row) {
    if(targetScope!==H.channel()){surveyTargets=undefined;targetScope=H.channel();}
    const scheduleField=(label,id,saved,attrs='',required=false)=>{
      const local=timeInputPattern.test(saved);
      const previous=saved&&!local?saved:null;
      const value=local?saved:window.WorkspaceTime.displayInput(saved);
      return H.scheduleField(label,input(id,value,'datetime-local',
        (previous?'data-saved-instant="'+h(previous)+'" ':'')+attrs),{value,previous,required});
    };
    const chooseStart=liveSurveyHost&&['Draft','Unscheduled'].includes(row.status);
    const immediate=chooseStart&&(row.startImmediately??!row.startsAt);
    const mode=chooseStart?'<div class="ops-checks" role="radiogroup" aria-label="Survey start">'+
      '<label><input type="radio" name="survey-start-mode" value="now" '+(immediate?'checked':'')+'>Immediately</label>'+
      '<label><input type="radio" name="survey-start-mode" value="later" '+(!immediate?'checked':'')+'>Schedule for later</label></div>':'';
    const start=scheduleField('Start time','ops-survey-start',row.startsAt,immediate?'disabled':'required',true);
    const schedule = mode+'<div class="ops-fields">'
      + (chooseStart?'<div data-scheduled-start'+(immediate?' hidden':'')+'>'+start+'</div>':start)
      + '<div class="stack">'+scheduleField('End time','ops-survey-end',row.endsAt,'aria-describedby="ops-survey-end-help"')
      + '<small id="ops-survey-end-help" class="muted">Optional · Leave blank for no end date.</small></div>'
      + '</div>';
    const submissionInterval=field('Days between submissions',
      input('ops-survey-repeat',row.repeatDays??0,'number','min="0" step="1"')+
      '<small>Optional · 0 allows one submission per card for the entire survey.</small>');
    const initial={id:row.id,audienceGroups:row.audienceGroups,audience:row.audience,dimensions:row.dimensions,retainedRules:row.retainedRules};
    const audience=liveSurveyHost?'<div data-survey-targets="'+h(JSON.stringify(initial))+'" data-state="pending"><p role="status">Loading audience options…</p></div>':surveyAudience(row.dimensions,dimensions());
    if(amazon())return {schedule,audience,submissionInterval,points:''};
    if(liveSurveyHost&&row.hasHistory){
      const label=row.points>0?rewardSummary(row):row.rewardCouponId?'Coupon':'No reward';
      return {schedule,audience,submissionInterval,points:'<p>'+h(label)+(row.rewardCouponId?
        (row.points>0?' · Coupon':'')+' · '+h(row.rewardCouponTitle||'Issued once per card'):'')+'</p>'};
    }
    const points=liveSurveyHost?'<div class="ops-fields">'+
      field('Points per submission',input('ops-survey-points',row.points>0?row.points:'','number','min="1" max="2147483647" step="1" placeholder="No reward"'))+
      field('Maximum points per magnet',input('ops-survey-max-points',row.points>0?row.maxPoints??'':'','number','min="0" max="2147483647" step="1" placeholder="No limit"'+(row.points>0?'':' disabled')))+
      '</div><p data-survey-reward-summary>'+h(rewardSummary(row))+'</p>':
      '<p>'+h(H.pointsSurveySummary(row))+'</p>'+H.link('Manage in Points',base+'points');
    return {schedule,audience,submissionInterval,points:liveSurveyHost&&(!H.tokiBound?.()||row.rewardCouponId)?
      rewardControls(row,points):points};
  }
  async function loadSurveyTargets(container){
    container.dataset.state='loading';
    try {
      if(surveyTargets){mountSurveyGroups(container);return;}
      const url='/api/admin/surveys?view=options&channel='+encodeURIComponent(H.channel());
      const response=await window.takeInitialAudienceRead?.(url)||await fetch(url,{credentials:'same-origin',cache:'no-store'});
      const body=await response.json();
      if(!response.ok)throw new Error(response.status===401?'Sign in to view audience options.':H.loadError('audience options'));
      if(container.isConnected){
        surveyTargets=body.dimensions;
        document.querySelectorAll('[data-answer-map-wrap]').forEach(w=>{w.innerHTML=answerMapping(w.querySelector('select')?.value||'');});
        mountSurveyGroups(container);
      }
    }catch(err){
      if(container.isConnected){
        container.dataset.state='error';
        container.innerHTML='<p role="alert">'+h(err.message.startsWith('Sign in')?err.message:H.loadError('audience options'))+'</p>'+H.button('Retry audience options','op-retry-survey-options');
      }
    }
  }
  H.afterRender(({path})=>{
    if(!path.startsWith(base+'surveys'))surveyTargets=undefined;
    const targets=document.querySelector('[data-survey-targets][data-state="pending"]');
    if(targets)void loadSurveyTargets(targets);
    if(targets)syncRewardFields();
  });
  H.action('op-retry-survey-options',el=>void loadSurveyTargets(el.closest('[data-survey-targets]')));
  function surveyDraft(){
    const rewardType=read('ops-survey-reward');
    const coupon=document.getElementById('ops-survey-coupon');
    const value=id=>document.getElementById(id)?.validity?.badInput?NaN:read(id)===''?null:Number(read(id));
    const date=id=>{const value=read(id);return window.WorkspaceTime.displayInstant(value,document.getElementById(id)?.dataset.savedInstant)||value;};
    const mode=document.querySelector('input[name="survey-start-mode"]:checked')?.value;
    return {...(mode&&{startImmediately:mode==='now'}),...(liveSurveyHost&&document.querySelector('[data-survey-group-editor]')&&groupDraft?{audienceGroups:groupDraft.audienceGroups,retainedRules:groupDraft.retained}:{}),startsAt:mode==='now'?null:date('ops-survey-start'),endsAt:date('ops-survey-end'),repeatDays:value('ops-survey-repeat')??0,
      ...(amazon()?{points:null,maxPoints:null}:liveSurveyHost&&document.getElementById('ops-survey-points')?{
        points:!rewardType||includesPoints(rewardType)?value('ops-survey-points'):null,
        maxPoints:!rewardType||includesPoints(rewardType)?value('ops-survey-max-points'):null,
        ...(rewardType&&{rewardType,rewardCouponId:includesCoupon(rewardType)?read('ops-survey-coupon')||null:null,
          rewardCouponTitle:includesCoupon(rewardType)?coupon?.selectedOptions?.[0]?.textContent:undefined})
      }:{}),
      dimensions:Object.fromEntries([
        ...[...document.querySelectorAll('[data-retained-dimension]')].map(el=>[el.dataset.retainedDimension,el.value]),
        ...[...document.querySelectorAll('[data-survey-dimension]:checked')].map(el=>{
          const key=el.dataset.surveyDimension;
          const row=el.closest('.survey-dimension-row'),operator=row.querySelector('[data-survey-operator]')?.value;
          const values=Array.from(row.querySelector('[data-survey-dimension-value]').selectedOptions,o=>o.value).filter(Boolean);
          return [key,operator?{filter:key,operator,values}:values[0]||''];
        })
      ])};
  }
  const timeInputPattern=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;
  function validateSurvey(d,requireConfiguration=false){
    const publishing=d.status==='Active';
    const issue=(message,field)=>({message,field});
    if((requireConfiguration||publishing)&&!d.startImmediately&&!d.startsAt)
      return issue('Choose a start time.','#ops-survey-start');
    for(const [id,value] of [['#ops-survey-start',d.startsAt],['#ops-survey-end',d.endsAt]]){
      if(value&&(timeInputPattern.test(value)||!Number.isFinite(Date.parse(value))))
        return issue('Choose a valid local time. The clock skips some times when daylight saving starts.',id);
    }
    if((requireConfiguration||publishing)&&d.startImmediately===false&&Date.parse(d.startsAt)<=Date.now())
      return issue('Choose a future start time.','#ops-survey-start');
    if(d.startsAt&&d.endsAt&&Date.parse(d.endsAt)<=Date.parse(d.startsAt))
      return issue('Choose a survey end time after the start.','#ops-survey-end');
    if((publishing||requireConfiguration&&d.startImmediately)&&d.endsAt&&Date.parse(d.endsAt)<=Date.now())
      return issue('Choose a future end time before activating this survey.','#ops-survey-end');
    const targets=document.querySelector('[data-survey-targets]');
    if((requireConfiguration||publishing)&&targets&&targets.dataset.state!=='ready'){
      const field='[data-survey-targets]';
      return {message:'Load the audience options before continuing.',field:field+' button',fallback:field};
    }
    if(d.audienceGroups?.length){
      const audienceIssue=groupEditor?.configurationIssue(d);
      if(audienceIssue)return audienceIssue;
    }
    const dimensions=Object.entries(d.dimensions);
    if(publishing&&!dimensions.length&&!d.audienceGroups?.length)
      return issue('Choose at least one audience dimension before activating this survey.','.survey-audience input');
    for(const [key,value] of dimensions){
      const field='[data-survey-dimension-value="'+CSS.escape(key)+'"]';
      if((requireConfiguration||publishing)&&(!value||typeof value==='object'&&!value.values.length))
        return issue('Choose a value for each selected audience dimension.',field);
      if(value&&typeof value==='object'&&['is','is_not','contains','not_contains'].includes(value.operator)&&value.values.length>1)
        return issue('Choose one value for this operator.',field);
    }
    if(!d.completion)return issue('Choose when the survey is complete.','#res-completion');
    if(d.repeatDays!=null&&(!Number.isInteger(d.repeatDays)||d.repeatDays<0))
      return issue('Days between submissions must be a non-negative whole number.','#ops-survey-repeat');
    if(liveSurveyHost&&!amazon()){
      const choice=document.getElementById('ops-survey-coupon');
      if(includesCoupon(d.rewardType)&&(!d.rewardCouponId||choice?.disabled||choice?.selectedOptions?.[0]?.disabled))
        return issue('Choose an active coupon with available codes.','#ops-survey-coupon');
      if(includesPoints(d.rewardType)&&d.points==null)
        return issue('Enter points per submission or change the reward type.','#ops-survey-points');
      if(d.points!=null&&(!Number.isInteger(d.points)||d.points<1||d.points>2147483647))
        return issue('Enter a positive whole number of points, or leave it blank for no reward.','#ops-survey-points');
      if(d.maxPoints!=null&&(d.points==null||!Number.isInteger(d.maxPoints)||d.maxPoints<0||d.maxPoints>2147483647))
        return issue('Enter a non-negative whole number for the maximum, or leave it blank.','#ops-survey-max-points');
    }
    return null;
  }
  document.addEventListener('input',event=>{
    if(!['ops-survey-points','ops-survey-max-points'].includes(event.target.id))return;
    const points=document.getElementById('ops-survey-points');
    const cap=document.getElementById('ops-survey-max-points');
    if(!points||!cap)return;
    cap.disabled=points.value==='';
    if(cap.disabled)cap.value='';
    const summary=document.querySelector('[data-survey-reward-summary]');
    if(summary)summary.textContent=rewardSummary({points:Number(points.value),maxPoints:cap.value===''?null:Number(cap.value)});
  });
  H.action('op-survey-filter',el=>{const q=new URLSearchParams(H.ctx.query);if(el.value)q.set('status',el.value);else q.delete('status');H.go(base+'surveys'+(q.size?'?'+q:''));});

  let collectionDraft;
  const collectionDefaults={sync:true,mode:'Default',sources:['Instagram'],tags:[]};
  const dtcSources={instagram:'Instagram',x:'X',product_review:'Product reviews'};
  function communityConfig(live,{embedded=false}={}){
    if(live&&!live.enabled) return panel('Collection settings','<div class="res-kv"><span>Community</span><strong>Activate in Resources → Community</strong></div>');
    const stored=live?{...live,mode:live.mode==='custom'?'Custom':'Default'}:H.get('community-collection',collectionDefaults);
    const settings={...stored,...collectionDraft};
    const tags=live?live.availableTags:[...new Set(H.resources('products').flatMap(row=>String(row.tags||'').split(',').map(tag=>tag.trim())).filter(Boolean))];
    const sources=live?Object.keys(dtcSources):[...H.communityAccountProviders().map(provider=>provider.name),'Product reviews'];
    const options=field('Collection mode','<select id="ops-community-mode" data-change="op-community-mode">'+opt('Default','Hommio finds good reviews',settings.mode)+opt('Custom','Choose channels and product tags',settings.mode)+'</select>');
    const custom='<div id="ops-community-custom" '+(settings.mode==='Custom'?'':'hidden')+'>'+checks('Channels','op-source',sources,settings.sources,live?dtcSources:{})+checks('Product tags','op-tag',tags,settings.tags)+(tags.length?'':'<p>No product tags on this channel.</p>')+H.button('Save collection settings','op-community-save')+'</div>';
    const authorization=live?'<div class="res-kv"><span>Authorization</span><strong>Enabled</strong></div>':'';
    const content=authorization+'<fieldset id="ops-community-settings" class="stack" aria-label="Collection preferences"><label><input type="checkbox" data-change="op-community-sync" '+(settings.sync?'checked':'')+'> Sync incoming posts</label>'+
      '<p>Published reviews include text, a four- or five-star rating and a matched product.</p>'+(amazon()?'':options+custom)+'</fieldset>'+errorBox('ops-community-error');
    return embedded?content:panel('Collection settings',content);
  }
  function checks(title,name,options,selected,labels={}){return '<fieldset><legend>'+h(title)+'</legend><div class="ops-checks">'+options.map(s=>'<label><input type="checkbox" name="'+name+'" value="'+h(s)+'" data-change="op-community-draft" '+(selected.includes(s)?'checked':'')+'>'+h(Object.hasOwn(labels,s)?labels[s]:s)+'</label>').join('')+'</div></fieldset>';}
  function writeCommunity(patch){H.set('community-collection',{...collectionDefaults,...H.get('community-collection',{}),...patch});}
  H.afterRender(ctx=>{if(![base+'community',base+'community/discovery'].includes(ctx.path))collectionDraft=undefined;});
  H.action('op-community-sync',async el=>{
    if(H.saveCommunityCollection){if(!await H.saveCommunityCollection({action:'set-sync',sync:el.checked},'Sync setting saved'))el.checked=!el.checked;return;}
    writeCommunity({sync:el.checked});H.toast('Sync setting saved');
  });
  H.action('op-community-mode',async el=>{
    if(H.saveCommunityCollection){
      const mode=el.value==='Custom'?'custom':'default';
      if(!await H.saveCommunityCollection({action:'set-mode',mode},'Collection mode saved',()=>{collectionDraft=undefined;}))el.value=mode==='custom'?'Default':'Custom';
      return;
    }
    collectionDraft=undefined;
    writeCommunity(el.value==='Default'?{mode:'Default',sources:[],tags:[]}:{mode:'Custom'});H.render();
  });
  function selectedCollection(){
    const checked=name=>[...document.querySelectorAll('input[name="'+name+'"]:checked')].map(el=>el.value);
    return {sources:checked('op-source'),tags:checked('op-tag')};
  }
  H.action('op-community-draft',()=>{collectionDraft=selectedCollection();});
  H.action('op-community-save',()=>{
    const selection=selectedCollection();
    if(!selection.sources.length)return formError('ops-community-error','Choose at least one channel.');
    if(!selection.tags.length)return formError('ops-community-error','Choose at least one product tag.');
    if(H.saveCommunityCollection)return H.saveCommunityCollection({action:'set-custom',...selection},'Collection settings saved',()=>{collectionDraft=undefined;});
    writeCommunity(selection);collectionDraft=undefined;document.getElementById('ops-community-error').hidden=true;H.toast('Collection settings saved');
  });
  function wallet(){
    const saved=H.get('published-wallet',{});
    const embed='<details><summary>Storefront embed details</summary><dl class="in-facts" style="overflow-wrap:anywhere">'+[
      ['Wallet element','toki-shopify-integration-embed-wallet-v2-root'],['Settings element','toki-shopify-integration-embed-wallet-v2-settings'],
      ['Configuration URL','https://api.buildwithtoki.com/integrations/shopify/config'],['Shop domain header','x-shopify-shop-domain']
    ].map(([label,value])=>'<div><dt>'+label+'</dt><dd><code>'+value+'</code></dd></div>').join('')+'</dl></details>';
    const config='<details id="ops-wallet-settings"><summary>Wallet configuration</summary><div class="stack">'+
      '<div class="ops-fields">'+field('Shopify domain',input('ops-wallet-domain',saved.domain||'fieldwork.myshopify.com'))+
      field('Published Design ID',input('ops-wallet-design',saved.design||''))+'</div>'+(saved.domain?'':marker('Fieldwork Coffee sample Shopify domain.'))+'<p>Leave the design ID blank to use the storefront wallet.</p>'+errorBox('ops-wallet-error')+
      H.button('Save wallet','op-save-wallet')+embed+'</div></details>';
    return panel('Published Toki wallet','<p>The storefront wallet provides membership cards and benefits.</p>'+config);
  }
  function saveWallet(onlyChanged=false){
    if(!document.getElementById('ops-wallet-domain'))return true;
    const domain=read('ops-wallet-domain').toLowerCase(),design=read('ops-wallet-design')||null;
    const previous=H.get('published-wallet',{});
    if(onlyChanged && domain===(previous.domain||'fieldwork.myshopify.com') && design===(previous.design||null))return true;
    const published=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if(!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain)||design&&!published.test(design)){
      document.getElementById('ops-wallet-settings').open=true;
      return formError('ops-wallet-error','Enter your myshopify.com domain and a published design ID (UUID), or leave the design ID blank.');
    }
    H.set('published-wallet',{domain,design});document.getElementById('ops-wallet-domain').value=domain;
    document.getElementById('ops-wallet-error').hidden=true;
    return true;
  }
  H.action('op-save-wallet',()=>{if(saveWallet())H.toast('Wallet settings saved');});
  document.addEventListener('change',event=>{
    if(!event.target.matches('[data-answer-map]'))return;
    const row=surveyTargets?.find(r=>r.key===event.target.value);
    event.target.closest('[data-answer-map-wrap]').querySelector('[data-answer-values]').textContent=row?'Matching answers: '+row.answerChoices.join(' / '):'';
  });
  H.resourceOps={answerMapping,amazonCatalogHead,amazonProducts,amazonProduct,amazonTable,productRows,dtcProduct,intentMatches,matchedLink,jumpUrl,phase,surveyControls,surveyDraft,validateSurvey,rewardSummary,communityConfig,wallet,saveWallet};
})();
