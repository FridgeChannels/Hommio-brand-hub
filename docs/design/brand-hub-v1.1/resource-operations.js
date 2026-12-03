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
        products.map(row=>'<tr data-catalog-row="'+h((row.name+' '+row.asin+' '+row.accountId).toLowerCase())+'"><td>'+H.button(row.name,'op-amazon-product',{variant:'ghost',attrs:{'data-id':row.id}})+'</td><td>'+h(row.asin)+'</td><td>'+h(row.marketplace||'—')+'</td><td>'+h(row.brand||(location.protocol==='file:'?'Fieldwork Coffee':'—'))+'</td><td>'+h(row.tags)+'</td></tr>').join('')+'</tbody></table><p id="op-catalog-empty" '+(products.length?'hidden':'')+'>No matching catalog items.</p></div>',marker('Local Amazon selling accounts and sample catalog items'));
    const id=q.get('detail');
    if(id)queueMicrotask(()=>{if(H.ctx.path===base+'products')amazonProduct(id);});
    return render();
  }
  function amazonProduct(id){
    const r=H.resources('products').find(x=>x.id===id);
    if(!r){H.dialog('Product unavailable','<p>This item is outside this catalog.</p>',H.button('Close','shell-close'));return;}
    H.drawer(r.name,'<div class="stack">'+(location.protocol==='file:'?marker('Amazon catalog fixture'):'')+
      '<div>ASIN <strong>'+h(r.asin)+'</strong></div><div>Marketplace <strong>'+h(r.marketplace)+'</strong></div><div>Classification <strong>'+h(r.tags)+'</strong></div><div>Product type <strong>'+h((r.productTypes||[location.protocol==='file:'?'Grocery':'—']).join(', '))+'</strong></div>'+(location.protocol==='file:'?'<div>Attribution tag <strong>hommio-20</strong></div>':'')+external('Open product',location.protocol==='file:'?jumpUrl(r):r.url)+
+'</div>',H.button('Done','shell-close'));
  }
  H.action('op-amazon-product',el=>amazonProduct(el.dataset.id));
  H.action('op-confirm-catalog',()=>{if(!H.resources('products').length)return;H.set('setup-products',true);H.render();H.toast('Catalog confirmed');});
  H.action('op-catalog-search',el=>{let visible=0;for(const row of document.querySelectorAll('[data-catalog-row]')){row.hidden=!row.dataset.catalogRow.includes(el.value.trim().toLowerCase());if(!row.hidden)visible++;}document.getElementById('op-catalog-empty').hidden=visible>0;});
  function dtcProduct(row){
    const handle=safeUrl(row.url)?.pathname.split('/').filter(Boolean).at(-1)||'—';
    return '<details class="ops-extra"><summary>Shopify product information</summary><dl><dt>Product ID</dt><dd>'+h(row.id)+'</dd><dt>Handle</dt><dd>'+h(handle)+'</dd><dt>Product type / vendor / status</dt><dd>'+h([row.productType||'—',row.vendor||'—',row.status||'—'].join(' · '))+' '+(location.protocol==='file:'?marker('Example Shopify source fields'):'')+'</dd></dl>'+external('Open product',location.protocol==='file:'?jumpUrl(row):row.url)+'</details>';
  }

  const recipePath=base+'recipes';
  let recipeData;
  const recipeEndpoint=()=>'/api/admin/recipes?view=published&channel='+encodeURIComponent(H.channel());

  async function recipeRequest(options){
    const response=await fetch(recipeEndpoint(),{credentials:'same-origin',cache:'no-store',...options});
    if(response.status===401)throw new Error('Sign in to manage recipes for your brand.');
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Could not load recipes.');
    return result;
  }

  function recipeSummary(){
    const rows=recipeData.recipes.map(recipe=>'<li><strong>'+h(recipe.title)+'</strong><span>'+
      h(recipe.enabled?'Published':'Draft')+' · '+recipe.ingredients.length+' ingredients</span><span>'+
      h(recipe.ingredients.map(row=>row.product?.title).filter(Boolean).join(', ')||'No product pairing')+'</span>'+
      H.button('Edit','op-recipe',{attrs:{'data-id':recipe.id,'aria-label':'Edit '+recipe.title}})+'</li>');
    return panel('Your recipes',rows.length?'<ul class="ops-list">'+rows.join('')+'</ul>':'<p>No recipes have been configured for this channel.</p>',
      H.button('Add recipe','op-recipe',{variant:'primary'}));
  }

  H.page(recipePath,()=>H.head({title:'Shopping List',desc:'Publish recipes and product pairings to '+(amazon()?'Amazon':'DTC')+' cards.'})+
    '<div id="op-live-recipes" aria-live="polite"><p>Loading recipes…</p></div>');
  H.afterRender(()=>{
    const container=document.getElementById('op-live-recipes');
    if(!container)return;
    recipeData=null;
    if(location.protocol==='file:'){
      container.innerHTML='<p>Open the signed-in Brand Hub to manage recipes.</p>';
      return;
    }
    void recipeRequest().then(data=>{
      if(!container.isConnected)return;
      recipeData=data;
      container.innerHTML=recipeSummary();
    }).catch(error=>{
      if(!container.isConnected)return;
      container.innerHTML='<p role="alert">'+h(error.message)+'</p>'+H.link('Sign in','/login')+
        H.button('Reload recipes','op-reload-recipes');
    });
  });
  H.action('op-reload-recipes',()=>H.render());

  function ingredientFields(row={},products=[]){
    const productId=row.product?.id||'';
    const former=productId&&!products.some(p=>p.id===productId)?opt(productId,row.product.title,productId):'';
    const choices=opt('','No product pairing',productId)+former+products.map(p=>opt(p.id,p.title,productId)).join('');
    return '<fieldset class="panel stack op-recipe-ingredient"><legend>Ingredient</legend>'+
      field('Ingredient name','<input name="ingredient" required maxlength="160" value="'+h(row.name||'')+'">')+
      field('Amount','<input name="amount" placeholder="1 cup" maxlength="80" value="'+h(row.amount||'')+'">')+
      field('Other names, separated by commas','<input name="aliases" value="'+h(row.aliases?.join(', ')||'')+'">')+
      field('Mate product','<select name="product">'+choices+'</select>')+
      field('Pairing message','<input name="hint" maxlength="250" value="'+h(row.hint||'')+'">')+
      H.button('Remove ingredient','op-remove-recipe-ingredient')+'</fieldset>';
  }

  H.action('op-recipe',el=>{
    if(!recipeData)return;
    const recipe=recipeData.recipes.find(row=>row.id===el.dataset.id);
    const ingredients=recipe?.ingredients?.length?recipe.ingredients:[{}];
    H.drawer(recipe?'Edit recipe':'Add recipe','<form id="op-recipe-form" class="stack" data-recipe-id="'+h(recipe?.id||'')+'">'+
      '<h3>Recipe</h3>'+field('Recipe title',input('ops-recipe-title',recipe?.title||'','text','required maxlength="160"'))+
      field('Cover image URL',input('ops-recipe-image',recipe?.imageUrl||'','text','maxlength="1500"'))+
      field('Instructions','<textarea id="ops-recipe-body" rows="4" required maxlength="5000">'+h(recipe?.body||'')+'</textarea>')+
      '<h3>Ingredients and product pairings</h3><div id="ops-recipe-ingredients" class="stack">'+ingredients.map(row=>ingredientFields(row,recipeData.products)).join('')+'</div>'+
      H.button('Add ingredient','op-add-recipe-ingredient')+
      field('Publication','<select id="ops-recipe-publication">'+opt('published','Published on '+(amazon()?'Amazon':'DTC'),recipe?.enabled===false?'draft':'published')+
      opt('draft','Draft',recipe?.enabled===false?'draft':'published')+'</select>')+errorBox('ops-recipe-error')+'</form>',
      H.button('Cancel','shell-close')+H.button('Save recipe','op-save-recipe',{variant:'primary'}));
  });
  H.action('op-add-recipe-ingredient',()=>{
    const rows=document.getElementById('ops-recipe-ingredients');
    if(rows.childElementCount>=30)return;
    rows.insertAdjacentHTML('beforeend',ingredientFields({},recipeData.products));
    rows.lastElementChild.querySelector('input').focus();
  });
  H.action('op-remove-recipe-ingredient',el=>{
    const row=el.closest('fieldset');
    if(row.parentElement.childElementCount<=1)return;
    row.remove();
    document.querySelector('[data-do="op-add-recipe-ingredient"]')?.focus();
  });
  H.action('op-save-recipe',async el=>{
    const form=document.getElementById('op-recipe-form');
    if(!form.reportValidity()||el.disabled)return;
    const ingredients=[...form.querySelectorAll('.op-recipe-ingredient')].map(row=>{
      const value=name=>row.querySelector('[name="'+name+'"]').value.trim();
      return {name:value('ingredient'),amount:value('amount'),aliases:value('aliases').split(',').map(v=>v.trim()).filter(Boolean),
        productId:value('product'),hint:value('hint')};
    });
    const enabled=read('ops-recipe-publication')==='published';
    el.disabled=true;
    try{
      const data=await recipeRequest({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        id:form.dataset.recipeId||null,channel:H.channel(),title:read('ops-recipe-title'),body:read('ops-recipe-body'),
        imageUrl:read('ops-recipe-image'),enabled,ingredients,
      })});
      const container=document.getElementById('op-live-recipes');
      if(!container||!form.isConnected)return;
      recipeData=data;
      H.close();
      container.innerHTML=recipeSummary();
      H.toast(enabled?'Recipe published.':'Recipe saved as a draft.');
    }catch(error){formError('ops-recipe-error',error.message);}
    finally{el.disabled=false;}
  });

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
  const dtcSources={instagram:'Instagram',x:'X',product_review:'Product reviews'};
  function communityConfig(live){
    if(live&&!live.enabled) return panel('Collection settings','<div class="res-kv"><span>Authorization</span><strong>Awaiting written authorization</strong></div>');
    const stored=live?{...live,mode:live.mode==='custom'?'Custom':'Default'}:H.get('community-collection',collectionDefaults);
    const settings={...stored,...collectionDraft};
    const tags=live?live.availableTags:[...new Set(H.resources('products').flatMap(row=>String(row.tags||'').split(',').map(tag=>tag.trim())).filter(Boolean))];
    const sources=live?Object.keys(dtcSources):Object.values(dtcSources);
    const options=field('Collection mode','<select id="ops-community-mode" data-change="op-community-mode">'+opt('Default','Hommio finds good reviews',settings.mode)+opt('Custom','Choose channels and product tags',settings.mode)+'</select>');
    const custom='<div id="ops-community-custom" '+(settings.mode==='Custom'?'':'hidden')+'>'+checks('Channels','op-source',sources,settings.sources,live?dtcSources:{})+checks('Product tags','op-tag',tags,settings.tags)+(tags.length?'':'<p>No product tags on this channel.</p>')+H.button('Save collection settings','op-community-save')+'</div>';
    const authorization=live?'<div class="res-kv"><span>Authorization</span><strong>Enabled</strong></div>':'<p>Hommio has approved written authorization for this sample brand. '+marker('Simulated brand authorization')+'</p>';
    return panel('Collection settings',authorization+'<fieldset id="ops-community-settings" class="stack" aria-label="Collection preferences"><label><input type="checkbox" data-change="op-community-sync" '+(settings.sync?'checked':'')+'> Sync incoming posts</label>'+
      '<p>Published reviews include text, a four- or five-star rating and a matched product.</p>'+(amazon()?'':options+custom)+'</fieldset>'+errorBox('ops-community-error'));
  }
  function checks(title,name,options,selected,labels={}){return '<fieldset><legend>'+h(title)+'</legend><div class="ops-checks">'+options.map(s=>'<label><input type="checkbox" name="'+name+'" value="'+h(s)+'" data-change="op-community-draft" '+(selected.includes(s)?'checked':'')+'>'+h(Object.hasOwn(labels,s)?labels[s]:s)+'</label>').join('')+'</div></fieldset>';}
  function writeCommunity(patch){H.set('community-collection',{...collectionDefaults,...H.get('community-collection',{}),...patch});}
  H.afterRender(ctx=>{if(ctx.path!==base+'community')collectionDraft=undefined;});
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
  H.resourceOps={amazonProducts,amazonProduct,productRows,dtcProduct,intentMatches,matchedLink,jumpUrl,phase,surveyControls,surveyDraft,validateSurvey,communityConfig,wallet,saveWallet};
})();
