(() => {
  'use strict';
  const H=window.Hub,{h}=H,base='/brand/resources/';
  const amazon=()=>H.channel()==='amazon';
  const read=id=>document.getElementById(id)?.value.trim()||'';
  const marker=t=>H.mockTag(t);
  const field=(label,control)=>'<label class="field"><span>'+h(label)+'</span>'+control+'</label>';
  const input=(id,value='',type='text',attrs='')=>'<input id="'+id+'" type="'+type+'" value="'+h(value)+'" '+attrs+'>';
  const opt=(value,label,current)=>'<option value="'+h(value)+'" '+(value===current?'selected':'')+'>'+h(label)+'</option>';
  const panel=(title,body,actions='')=>'<section class="panel ops-block"><div class="panel-head"><h2>'+h(title)+'</h2>'+actions+'</div><div class="panel-body">'+body+'</div></section>';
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
  function amazonProducts(q){
    const products=H.resources('products');
    const setup=q.get('setup')==='1';
    const setupAction=!setup?'':H.get('setup-products',false)?H.link('Back to Dashboard','/brand/dashboard'):H.button('Confirm catalog','op-confirm-catalog',{variant:'primary',attrs:{disabled:!products.length}});
    const render=()=>H.head({title:'Products',desc:'Browse the authorized Amazon catalog for each selling account.',actions:setupAction+H.classicLink('Manage Amazon catalog','/reorder/products')})+
      panel('Amazon catalog items','<label class="res-search">'+H.icon('search')+'<input type="search" aria-label="Search Amazon products" data-input="op-catalog-search" placeholder="Search by product or ASIN"></label><div class="table-scroll"><table class="data-table"><thead><tr><th>Product</th><th>ASIN</th><th>Marketplace</th><th>Brand</th><th>Product types</th></tr></thead><tbody>'+
        products.map(row=>'<tr data-catalog-row="'+h((row.name+' '+row.asin+' '+row.accountId).toLowerCase())+'"><td>'+H.button(row.name,'op-amazon-product',{variant:'ghost',attrs:{'data-id':row.id}})+'</td><td>'+h(row.asin)+'</td><td>'+h(row.marketplace)+'</td><td>'+h(row.brand||'Fieldwork Coffee')+'</td><td>'+h(row.tags)+'</td></tr>').join('')+'</tbody></table><p id="op-catalog-empty" '+(products.length?'hidden':'')+'>No matching catalog items.</p></div>',marker('Local Amazon selling accounts and sample catalog items'));
    const id=q.get('detail');
    if(id)queueMicrotask(()=>{if(H.ctx.path===base+'products')amazonProduct(id);});
    return render();
  }
  function amazonProduct(id){
    const r=H.resources('products').find(x=>x.id===id);
    if(!r){H.dialog('Product unavailable','<p>This item is outside this catalog.</p>',H.button('Close','shell-close'));return;}
    H.drawer(r.name,'<div class="stack">'+marker('Amazon catalog fixture')+
      '<div>ASIN <strong>'+h(r.asin)+'</strong></div><div>Marketplace <strong>'+h(r.marketplace)+'</strong></div><div>Classification <strong>'+h(r.tags)+'</strong></div><div>Product type <strong>'+h((r.productTypes||['Grocery']).join(', '))+'</strong></div><div>Attribution tag <strong>hommio-20</strong></div>'+external('Open product',jumpUrl(r))+
+'</div>',H.button('Done','shell-close'));
  }
  H.action('op-amazon-product',el=>amazonProduct(el.dataset.id));
  H.action('op-confirm-catalog',()=>{if(!H.resources('products').length)return;H.set('setup-products',true);H.render();H.toast('Catalog confirmed');});
  H.action('op-catalog-search',el=>{let visible=0;for(const row of document.querySelectorAll('[data-catalog-row]')){row.hidden=!row.dataset.catalogRow.includes(el.value.trim().toLowerCase());if(!row.hidden)visible++;}document.getElementById('op-catalog-empty').hidden=visible>0;});
  function dtcProduct(row){
    const handle=safeUrl(row.url)?.pathname.split('/').filter(Boolean).at(-1)||'—';
    return '<details class="ops-extra"><summary>Shopify product information</summary><dl><dt>Product ID</dt><dd>'+h(row.id)+'</dd><dt>Handle</dt><dd>'+h(handle)+'</dd><dt>Product type / vendor / status</dt><dd>'+h([row.productType||'Coffee',row.vendor||'Fieldwork Coffee',row.status||'Active'].join(' · '))+' '+marker('Example Shopify source fields')+'</dd></dl>'+external('Open product',jumpUrl(row))+'</details>';
  }

  const recipeSeed=[{id:'RC-001',owner:'Hommio',title:'Morning pour-over',mate:'Filter coffee'}];
  H.page(base+'recipes',()=>{
    const recipes=[...recipeSeed,...H.get('brand-recipes',[])];
    const list=owner=>'<ul class="ops-list">'+recipes.filter(r=>r.owner===owner).map(r=>'<li><strong>'+h(r.title)+'</strong><span>'+h(r.mate)+'</span></li>').join('')+'</ul>';
    return H.head({title:'Shopping list',desc:'Shopping lists stay available to cardholders. Each recipe pairs with a Mate product.',actions:H.button('Add recipe','op-recipe',{variant:'primary'})})+
      panel('Your recipes',recipes.length>1?list('Brand'):'<p>No brand recipes yet.</p>')+panel('Hommio defaults',list('Hommio'),marker('Example default recipe and pairing'));
  });
  H.action('op-recipe',()=>H.dialog('Add recipe','<div class="stack">'+field('Recipe title',input('ops-recipe-title'))+field('Mate product',input('ops-recipe-mate','','text','list="ops-mates"'))+'<datalist id="ops-mates">'+H.resources('products').map(p=>'<option value="'+h(p.name)+'"></option>').join('')+'</datalist>'+errorBox('ops-recipe-error')+'</div>',H.button('Cancel','shell-close')+H.button('Save recipe','op-save-recipe',{variant:'primary'})));
  H.action('op-save-recipe',()=>{const title=read('ops-recipe-title'),mate=read('ops-recipe-mate');if(!title||!mate)return formError('ops-recipe-error','Enter a recipe title and a Mate product.');H.set('brand-recipes',[...H.get('brand-recipes',[]),{id:crypto.randomUUID(),owner:'Brand',title,mate}]);H.close();H.render();H.toast('Recipe saved');});

  function quikrEntries(){
    const products=H.resources('products').map(p=>({id:p.id,title:p.name,kind:'Product',url:jumpUrl(p),terms:[p.name,p.productType,...(p.productTypes||[]),...(p.classifications||[]),...String(p.tags||'').split(',').map(s=>s.trim())]}));
    const rewards=(H.campaignOffers?.('coupon')||H.resources('rewards')).filter(c=>c.enabled!==false && c.inventory!==0);
    const coupons=rewards.map(r=>({id:r.id,title:r.name,kind:'Coupon',url:r.url||r.jumpUrl,terms:[r.name,r.code].filter(Boolean)}));
    const campaigns=H.magnetSummary().campaigns.filter(c=>c.status==='Active').map(c=>({id:c.id,title:c.name,kind:'Campaign',terms:[c.name,c.overrides?.screen]}));
    const links=H.get('quikr-brand-links',[]).map(r=>({...r,kind:'Brand link',terms:[r.title,r.purpose]}));
    return [...links,...products,...coupons,...campaigns];
  }
  function intentMatches(term,sn){
    const winner=sn&&H.winningCampaignForSn?.(sn);
    return quikrEntries().filter(entry=>{
      if(entry.kind==='Campaign' && entry.id!==winner?.id)return false;
      return entry.terms.some(raw=>{
        const label=String(raw||'').trim().toLowerCase();
        const query=label==='subscribe'?term.replace(/unsubscribe/g,' '):term;
        return Boolean(label)&&(query.includes(label)||(query.trim().length>=3&&label.includes(query.trim())));
      });
    });
  }
  function matchedLink(row){
    if(row.kind==='Campaign')return H.link('Preview campaign','/brand/magnets/preview?mode=campaign&id='+encodeURIComponent(row.id));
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
    const available = H.audienceAttributes().filter(attr => attr.key !== 'batch' && attr.source !== 'Recharge');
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
  function surveyControls(row) {
    const dates = field('Start time', input('ops-survey-start', row.startsAt, 'datetime-local'))
      + field('End time', input('ops-survey-end', row.endsAt, 'datetime-local'))
      + field('Days between submissions', input('ops-survey-repeat', row.repeatDays ?? 0, 'number', 'min="0" step="1"'));
    const available = dimensions();
    const unavailable = Object.entries(row.dimensions).filter(([key]) => !available.some(attr => attr.key === key));
    const retained = unavailable.map(([key,value]) =>
      '<li><input type="hidden" data-retained-dimension="' + h(key) + '" value="' + h(value) + '">' + h(key) + ' · ' + h(value) + '</li>').join('');
    const attributes = available.map(({ key, label, values }) => {
      const id = 'ops-survey-dim-' + key;
      const current = row.dimensions?.[key] || '';
      const choices = current && !values.includes(current) ? [current,...values] : values;
      const includeId = 'ops-survey-include-' + key;
      return '<div class="survey-dimension-row"><label class="survey-dimension-toggle" for="' + h(includeId) + '">'
        + '<input id="' + h(includeId) + '" type="checkbox" data-survey-dimension="' + h(key) + '" aria-label="Include ' + h(label) + '" '
        + (Object.hasOwn(row.dimensions,key) ? 'checked' : '') + '><span>' + h(label) + '</span></label>'
        + '<label class="survey-dimension-value"><span>' + h(label) + ' value</span><select id="' + h(id) + '" data-survey-dimension-value="' + h(key) + '" aria-label="' + h(label) + ' value">'
        + opt('', 'Select ' + label, current) + choices.map(value => opt(value, value, current)).join('') + '</select></label></div>';
    }).join('');
    const audience = '<fieldset class="survey-audience"><legend>Audience dimensions</legend>'
      + '<p class="survey-audience-hint">Choose one or more dimensions. Selected conditions must all match.</p>'
      + '<div class="survey-audience-sample"><span class="res-chip">mockdata</span><small>Example audience options for this prototype</small></div>'
      + '<div class="survey-audience-list">' + attributes + '</div></fieldset>';
    const settings = panel('Availability & audience', '<div class="stack"><div class="ops-fields">' + dates
      + '</div><small>Zero allows one submission per card for the entire survey.</small>'
      + audience
      + (retained ? '<p>These saved conditions need their source to match cards.</p><ul>' + retained + '</ul>' : '') + '</div>',
      marker('Multiple audience dimensions are combined using AND.'));
    return amazon() ? settings : settings + panel('Survey points',
      '<p>' + h(H.pointsSurveySummary(row)) + '</p>', H.link('Manage in Points',base+'points'));
  }
  function surveyDraft(){
    const value=id=>read(id)===''?null:Number(read(id));
    return {startsAt:read('ops-survey-start'),endsAt:read('ops-survey-end'),repeatDays:value('ops-survey-repeat')??0,
      ...(amazon()?{points:null,maxPoints:null}:{}),
      dimensions:Object.fromEntries([
        ...[...document.querySelectorAll('[data-retained-dimension]')].map(el=>[el.dataset.retainedDimension,el.value]),
        ...[...document.querySelectorAll('[data-survey-dimension]:checked')].map(el=>{
          const key=el.dataset.surveyDimension;
          return [key,read('ops-survey-dim-'+key)];
        })
      ])};
  }
  function validateSurvey(d){
    if(d.startsAt&&d.endsAt&&d.endsAt<=d.startsAt)return 'Choose a survey end time after the start.';
    if(d.repeatDays!=null && (!Number.isInteger(d.repeatDays)||d.repeatDays<0))return 'Days between submissions must be a non-negative whole number.';
    if(d.status === 'Active'){
      if(!Number.isFinite(Date.parse(d.startsAt))||!Number.isFinite(Date.parse(d.endsAt)))return 'Choose a start and end time before activating this survey.';
      if(Date.parse(d.endsAt)<=Date.now())return 'Choose a future end time before activating this survey.';
      const values=Object.values(d.dimensions);
      if(!values.length)return 'Choose at least one audience dimension before activating this survey.';
      if(values.some(value=>!value))return 'Choose a value for each selected audience dimension.';
    }
    return '';
  }
  H.action('op-survey-filter',el=>{const q=new URLSearchParams(H.ctx.query);if(el.value)q.set('status',el.value);else q.delete('status');H.go(base+'surveys'+(q.size?'?'+q:''));});

  let collectionDraft;
  const collectionDefaults={sync:true,mode:'Default',sources:['Instagram'],tags:[]};
  function communityConfig(){
    const stored=H.get('community-collection',collectionDefaults);
    const settings={...stored,...collectionDraft};
    const tags=[...new Set(H.resources('products').flatMap(row=>String(row.tags||'').split(',').map(tag=>tag.trim())).filter(Boolean))];
    const options=field('Collection mode','<select id="ops-community-mode" data-change="op-community-mode">'+opt('Default','Hommio finds good reviews',settings.mode)+opt('Custom','Choose channels and product tags',settings.mode)+'</select>');
    const custom='<div id="ops-community-custom" '+(settings.mode==='Custom'?'':'hidden')+'>'+checks('Channels','op-source',['Instagram','X','Product reviews'],settings.sources)+checks('Product tags','op-tag',tags,settings.tags)+(tags.length?'':'<p>No product tags on this channel.</p>')+errorBox('ops-community-error')+H.button('Save collection settings','op-community-save')+'</div>';
    return panel('Collection settings','<div class="stack"><p>Hommio has approved written authorization for this sample brand. '+marker('Simulated brand authorization')+'</p><label><input type="checkbox" data-change="op-community-sync" '+(settings.sync?'checked':'')+'> Sync incoming posts</label>'+
      '<p>Hommio collects reviews with text and a four- or five-star rating that match one product.</p>'+(amazon()?'':options+custom)+'</div>');
  }
  function checks(title,name,options,selected){return '<fieldset><legend>'+h(title)+'</legend><div class="ops-checks">'+options.map(s=>'<label><input type="checkbox" name="'+name+'" value="'+h(s)+'" data-change="op-community-draft" '+(selected.includes(s)?'checked':'')+'>'+h(s)+'</label>').join('')+'</div></fieldset>';}
  function writeCommunity(patch){H.set('community-collection',{...collectionDefaults,...H.get('community-collection',{}),...patch});}
  H.afterRender(ctx=>{if(ctx.path!==base+'community')collectionDraft=undefined;});
  H.action('op-community-sync',el=>{writeCommunity({sync:el.checked});H.toast('Sync setting saved');});
  H.action('op-community-mode',el=>{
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
  H.resourceOps={amazonProducts,amazonProduct,productRows,dtcProduct,intentMatches,matchedLink,jumpUrl,phase,surveyControls,surveyDraft,validateSurvey,communityConfig,wallet,saveWallet};
})();
