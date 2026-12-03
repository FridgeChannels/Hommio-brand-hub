(() => {
  'use strict';
  const H=window.Hub,{h}=H,base='/brand/resources/';
  const amazon=()=>H.channel()==='amazon';
  const liveSurveyHost=typeof document!=='undefined'&&new URL(document.baseURI).pathname==='/brand-ui-assets/';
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
    const setupAction=!setup?'':H.get('setup-products',false)?H.link('Back to Analytics','/brand/analytics'):H.button('Confirm catalog','op-confirm-catalog',{variant:'primary',attrs:{disabled:!products.length}});
    const render=()=>H.head({title:'Products',desc:'Browse the authorized Amazon catalog for each selling account.',actions:setupAction+(H.amazonResources?.catalogActions()||'')})+
      panel('Amazon catalog items','<label class="res-search">'+H.icon('search')+'<input type="search" aria-label="Search Amazon products" data-input="op-catalog-search" placeholder="Search by product or ASIN"></label><div class="table-scroll"><table class="data-table"><thead><tr><th>Product</th><th>ASIN</th><th>Marketplace</th><th>Brand</th><th>Product types</th></tr></thead><tbody>'+
        products.map(row=>'<tr data-catalog-row="'+h([row.name,row.asin,row.accountId].filter(Boolean).join(' ').toLowerCase())+'"><td>'+H.button(row.name,'op-amazon-product',{variant:'ghost',attrs:{'data-id':row.id}})+'</td><td>'+h(row.asin||'—')+'</td><td>'+h(row.marketplace||'—')+'</td><td>'+h(row.brand||(location.protocol==='file:'?'Fieldwork Coffee':'—'))+'</td><td>'+h(row.productTypes?.join(', ')||'—')+'</td></tr>').join('')+'</tbody></table><p id="op-catalog-empty" '+(products.length?'hidden':'')+'>No matching catalog items.</p></div>',location.protocol==='file:'?marker('Local Amazon selling accounts and sample catalog items'):'')+
      (H.amazonResources?.catalog()||'');
    const id=q.get('detail');
    if(id)queueMicrotask(()=>{if(H.ctx.path===base+'products')amazonProduct(id);});
    return render();
  }
  function amazonProduct(id){
    const r=H.resources('products').find(x=>x.id===id);
    if(!r){H.dialog('Product unavailable','<p>This item is outside this catalog.</p>',H.button('Close','shell-close'));return;}
    H.drawer(r.name,'<div class="stack">'+(location.protocol==='file:'?marker('Amazon catalog fixture'):'')+
      '<div>ASIN <strong>'+h(r.asin||'—')+'</strong></div><div>Marketplace <strong>'+h(r.marketplace||'—')+'</strong></div><div>Classification <strong>'+h(r.classifications?.join(', ')||'—')+'</strong></div><div>Product type <strong>'+h(r.productTypes?.join(', ')||(location.protocol==='file:'?'Grocery':'—'))+'</strong></div>'+(location.protocol==='file:'?'<div>Attribution tag <strong>hommio-20</strong></div>':'')+external('Open product',location.protocol==='file:'?jumpUrl(r):r.url)+'</div>',H.button('Done','shell-close'));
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
  const recipeEndpoint=channel=>'/api/admin/recipes?view=published&channel='+encodeURIComponent(channel);

  async function recipeRequest(channel, payload){
    const url=recipeEndpoint(channel)+(payload?'&response=receipt':'');
    const pending=payload?null:window.takeInitialBrandRead?.(url);
    const response=(pending&&await pending)||await fetch(url,{
      credentials:'same-origin',cache:'no-store',
      ...(payload&&{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,channel})}),
    });
    if(response.status===401)throw new Error('Sign in to manage recipes for your brand.');
    const result=await response.json().catch(()=>null);
    if(!response.ok||!result)throw new Error(result?.error||'Could not complete the recipe request.');
    return result;
  }

  function recipeSummary(){
    const rows=recipeData.recipes.map(recipe=>{
      const productNames=recipe.ingredients.map(row=>row.product?.title).filter(Boolean);
      const search=[recipe.title,...productNames,...recipe.ingredients.flatMap(row=>[row.name,...row.aliases])].join(' ');
      return '<li class="panel" data-recipe-search="'+h(search.toLowerCase())+'" data-recipe-state="'+(recipe.enabled?'published':'draft')+'">'+
        '<div class="stack"><strong>'+h(recipe.title)+'</strong><span>'+recipe.ingredients.length+' ingredients · '+
        h(productNames.join(', ')||'No product pairing')+'</span></div>'+
        H.badge(recipe.enabled?'Published':'Draft',recipe.enabled?'green':'neutral')+
        H.button('Edit','op-recipe',{attrs:{'data-id':recipe.id,'aria-label':'Edit '+recipe.title}})+
        (recipe.enabled?H.button('Unpublish','op-unpublish-recipe',{attrs:{'data-id':recipe.id,'aria-label':'Unpublish '+recipe.title}}):'')+'</li>';
    });
    const filters='<div class="recipe-filters">'+field('Search recipes','<input type="search" id="op-recipe-search" data-input="op-filter-recipes" placeholder="Title, ingredient, or product">')+
      field('Status','<select id="op-recipe-status" aria-label="Status" data-change="op-filter-recipes"><option value="">All statuses</option><option value="published">Published</option><option value="draft">Draft</option></select>')+'</div>';
    return panel('Your recipes',rows.length?filters+'<ul class="ops-list recipe-list">'+rows.join('')+'</ul>'+
      '<p id="op-recipe-no-results" role="status" hidden>No recipes match these filters.</p>':
      '<p>No recipes have been configured for this channel. Add a recipe to get started.</p>',
      H.button('Add recipe','op-recipe',{variant:'primary'}));
  }

  async function loadRecipes(container){
    const channel=H.channel();
    recipeData=null;
    container.innerHTML='<p role="status">Loading recipes…</p>';
    try{
      const data=await recipeRequest(channel);
      if(!container.isConnected||H.channel()!==channel)return;
      recipeData=data;
      container.innerHTML=recipeSummary();
    }catch(error){
      if(!container.isConnected||H.channel()!==channel)return;
      container.innerHTML='<p role="alert">'+h(error.message)+'</p>'+
        (error.message.startsWith('Sign in')?H.link('Sign in','/login'):'')+
        H.button('Reload recipes','op-reload-recipes');
    }
  }

  H.page(recipePath,()=>H.head({title:'Shopping List',desc:'Publish recipes and product pairings to '+(amazon()?'Amazon':'DTC')+' cards.'})+
    '<div id="op-live-recipes"></div>');
  H.afterRender(()=>{
    const container=document.getElementById('op-live-recipes');
    if(!container)return;
    if(location.protocol==='file:'){
      container.innerHTML='<p>Open the signed-in Brand Hub to manage recipes.</p>';
      return;
    }
    void loadRecipes(container);
  });
  H.action('op-reload-recipes',()=>loadRecipes(document.getElementById('op-live-recipes')));
  H.action('op-filter-recipes',()=>{
    const query=read('op-recipe-search').toLowerCase();
    const status=read('op-recipe-status');
    let visible=0;
    for(const row of document.querySelectorAll('[data-recipe-search]')){
      row.hidden=!row.dataset.recipeSearch.includes(query)||(status!==''&&row.dataset.recipeState!==status);
      if(!row.hidden)visible++;
    }
    document.getElementById('op-recipe-no-results').hidden=visible>0;
  });

  function productChoices(products,selected,query=''){
    return opt('','No product pairing',selected)+products.filter(product=>
      product.id===selected||(product.title+' '+(product.asin||'')).toLowerCase().includes(query)
    ).map(product=>opt(product.id,product.title+(product.asin?' · '+product.asin:'')+(product.unavailable?' (unavailable)':''),selected)).join('');
  }

  function ingredientFields(row={},products=[]){
    const productId=row.product?.id||'';
    const unavailable=productId&&!products.some(p=>p.id===productId)?[{...row.product,unavailable:true}]:[];
    return '<fieldset class="panel stack op-recipe-ingredient"><legend>Ingredient</legend>'+
      field('Ingredient name','<input name="ingredient" required maxlength="160" value="'+h(row.name||'')+'">')+
      field('Amount','<input name="amount" placeholder="1 cup" maxlength="80" value="'+h(row.amount||'')+'">')+
      field('Other names, separated by commas','<input name="aliases" value="'+h(row.aliases?.join(', ')||'')+'">')+
      field('Search catalog','<input type="search" data-input="op-recipe-product-search" placeholder="Product name or ASIN">')+
      field('Mate product','<select name="product" aria-label="Mate product">'+productChoices([...products,...unavailable],productId)+'</select>')+
      '<p name="catalog-status" role="status">'+(unavailable.length?'Replace or remove the unavailable product before saving.':
        !products.length?'No eligible products on this channel.':'')+'</p>'+
      field('Pairing message','<input name="hint" maxlength="250" value="'+h(row.hint||'')+'">')+
      '<div class="recipe-ingredient-actions">'+H.button('Move up','op-move-recipe-ingredient',{attrs:{'data-direction':'up'}})+
      H.button('Move down','op-move-recipe-ingredient',{attrs:{'data-direction':'down'}})+
      H.button('Remove ingredient','op-remove-recipe-ingredient')+'</div></fieldset>';
  }

  H.action('op-recipe-product-search',el=>{
    const fieldset=el.closest('fieldset');
    const select=fieldset.querySelector('[name="product"]');
    const selected=select.value;
    const products=recipeData.products;
    const current=select.selectedOptions[0];
    const unavailable=selected&&!products.some(p=>p.id===selected)?current.outerHTML:'';
    const query=el.value.trim().toLowerCase();
    select.innerHTML=productChoices(products,selected,query)+unavailable;
    select.value=selected;
    fieldset.querySelector('[name="catalog-status"]').textContent=unavailable?
      'Replace or remove the unavailable product before saving.':
      products.some(p=>(p.title+' '+(p.asin||'')).toLowerCase().includes(query))?'':'No matching products.';
  });

  function updateIngredientControls(rows){
    const count=rows.childElementCount;
    [...rows.children].forEach((row,index)=>{
      row.querySelector('legend').textContent='Ingredient '+(index+1);
      row.querySelector('[data-direction="up"]').disabled=index===0;
      row.querySelector('[data-direction="down"]').disabled=index===count-1;
      row.querySelector('[data-do="op-remove-recipe-ingredient"]').disabled=count<2;
    });
    rows.parentElement.querySelector('[data-do="op-add-recipe-ingredient"]').disabled=count>=30;
  }

  H.action('op-recipe',el=>{
    if(!recipeData)return;
    const recipe=recipeData.recipes.find(row=>row.id===el.dataset.id);
    const ingredients=recipe?.ingredients?.length?recipe.ingredients:[{}];
    const published=recipe?.enabled===true;
    H.drawer(recipe?'Edit recipe':'Add recipe','<form id="op-recipe-form" class="stack" data-recipe-id="'+h(recipe?.id||'')+'" data-published="'+published+'">'+
      '<div class="stack"><h3>Recipe</h3>'+field('Recipe title',input('ops-recipe-title',recipe?.title||'','text','required maxlength="160"'))+
      field('Cover image URL',input('ops-recipe-image',recipe?.imageUrl||'','text','maxlength="1500" placeholder="https://…"'))+
      field('Instructions','<textarea id="ops-recipe-body" rows="4" required maxlength="5000">'+h(recipe?.body||'')+'</textarea>')+'</div>'+
      '<h3>Ingredients and product pairings</h3><p>Names and aliases match whole shopping list items. Add up to 30 ingredients.</p>'+
      '<div id="ops-recipe-ingredients" class="stack">'+ingredients.map(row=>ingredientFields(row,recipeData.products)).join('')+'</div>'+
      H.button('Add ingredient','op-add-recipe-ingredient')+
      field('Publication','<select id="ops-recipe-publication" aria-label="Publication">'+opt('draft','Draft',published?'published':'draft')+
      opt('published','Published on '+(amazon()?'Amazon':'DTC'),published?'published':'draft')+'</select>')+errorBox('ops-recipe-error')+'</form>',
      H.button('Cancel','shell-close')+'<button type="submit" form="op-recipe-form" class="btn primary">Save recipe</button>');
    const form=document.getElementById('op-recipe-form');
    const channel=H.channel();
    const save=form.closest('dialog').querySelector('[form="op-recipe-form"]');
    form.addEventListener('submit',event=>{
      event.preventDefault();
      if(!save.disabled)void saveRecipe(form,save,channel);
    });
    updateIngredientControls(document.getElementById('ops-recipe-ingredients'));
  });
  H.action('op-add-recipe-ingredient',()=>{
    const rows=document.getElementById('ops-recipe-ingredients');
    if(rows.childElementCount>=30)return;
    rows.insertAdjacentHTML('beforeend',ingredientFields({},recipeData.products));
    updateIngredientControls(rows);
    rows.lastElementChild.querySelector('input').focus();
  });
  H.action('op-remove-recipe-ingredient',el=>{
    const row=el.closest('fieldset');
    const rows=row.parentElement;
    if(rows.childElementCount<=1)return;
    row.remove();
    updateIngredientControls(rows);
    document.querySelector('[data-do="op-add-recipe-ingredient"]').focus();
  });
  H.action('op-move-recipe-ingredient',el=>{
    const row=el.closest('fieldset');
    const rows=row.parentElement;
    if(el.dataset.direction==='up'&&row.previousElementSibling)rows.insertBefore(row,row.previousElementSibling);
    if(el.dataset.direction==='down'&&row.nextElementSibling)rows.insertBefore(row.nextElementSibling,row);
    updateIngredientControls(rows);
    (el.disabled?row.querySelector('input'):el).focus();
  });

  async function submitRecipe(el,channel,payload,success,errorId){
    const container=document.getElementById('op-live-recipes');
    const dialog=el.closest('dialog');
    document.getElementById(errorId).hidden=true;
    const controls=[...dialog.querySelectorAll('button,input,select,textarea')].filter(control=>!control.disabled);
    const preventDismiss=event=>{
      if(event.type==='click'&&event.target===dialog)event.stopImmediatePropagation();
      if(event.type==='cancel')event.preventDefault();
    };
    dialog.addEventListener('click',preventDismiss,true);
    dialog.addEventListener('cancel',preventDismiss);
    controls.forEach(control=>control.disabled=true);
    dialog.setAttribute('aria-busy','true');
    const label=el.textContent;
    el.textContent='Saving…';
    try{
      await recipeRequest(channel,payload);
      if(!container.isConnected||H.channel()!==channel)return;
      H.close();
      H.toast(success);
      await loadRecipes(container);
    }catch(error){
      if(el.isConnected)formError(errorId,error.message);
    }finally{
      controls.forEach(control=>control.disabled=false);
      el.textContent=label;
      dialog.removeAttribute('aria-busy');
      dialog.removeEventListener('click',preventDismiss,true);
      dialog.removeEventListener('cancel',preventDismiss);
    }
  }

  function saveRecipe(form,save,channel){
    const ingredients=[...form.querySelectorAll('.op-recipe-ingredient')].map(row=>{
      const value=name=>row.querySelector('[name="'+name+'"]').value.trim();
      return {name:value('ingredient'),amount:value('amount'),aliases:value('aliases').split(',').map(v=>v.trim()).filter(Boolean),
        productId:value('product'),hint:value('hint')};
    });
    const errorId='ops-recipe-error';
    if(!read('ops-recipe-title')||!read('ops-recipe-body')||ingredients.some(row=>!row.name))
      return formError(errorId,'Enter a title, instructions, and a name for every ingredient.');
    if(ingredients.some(row=>row.aliases.length>12||row.aliases.some(alias=>alias.length>160)))
      return formError(errorId,'Use up to 12 aliases per ingredient, with up to 160 characters each.');
    if(ingredients.some(row=>row.hint&&!row.productId))
      return formError(errorId,'Choose a product before adding a pairing message.');
    const enabled=read('ops-recipe-publication')==='published';
    if(!enabled&&form.dataset.published==='true'&&!window.confirm('Unpublish this recipe from cards on this channel?'))return;
    return submitRecipe(save,channel,{
      id:form.dataset.recipeId||null,title:read('ops-recipe-title'),body:read('ops-recipe-body'),
      imageUrl:read('ops-recipe-image'),enabled,ingredients,
    },enabled?'Recipe published.':'Recipe saved as a draft.',errorId);
  }

  H.action('op-unpublish-recipe',el=>{
    const recipe=recipeData?.recipes.find(row=>row.id===el.dataset.id);
    if(!recipe)return;
    H.dialog('Unpublish recipe?','<p>'+h(recipe.title)+' will be hidden from cards on this channel. Its configuration will be kept as a draft.</p>'+
      errorBox('ops-unpublish-error'),H.button('Cancel','shell-close')+
      H.button('Unpublish','op-confirm-unpublish',{variant:'primary',attrs:{'data-id':recipe.id,'data-channel':H.channel()}}));
  });
  H.action('op-confirm-unpublish',el=>submitRecipe(el,el.dataset.channel,{action:'unpublish',id:el.dataset.id},
    'Recipe unpublished.','ops-unpublish-error'));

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
  let surveyTargets;
  function surveyAudience(selected,available){
    const unavailable = Object.entries(selected).filter(([key]) => !available.some(attr => attr.key === key));
    const retained = unavailable.map(([key,value]) =>
      '<li><input type="hidden" data-retained-dimension="' + h(key) + '" value="' + h(value) + '">' + h(key) + ' · ' + h(value) + '</li>').join('');
    const attributes = available.map(({ key, label, options, values }) => {
      const id = 'ops-survey-dim-' + key;
      const current = selected[key] || '';
      const choices = [...(options??values.map(value=>({value,label:value})))];
      if(current&&!choices.some(option=>option.value===current))choices.unshift({value:current,label:current});
      const includeId = 'ops-survey-include-' + key;
      return '<div class="survey-dimension-row"><label class="survey-dimension-toggle" for="' + h(includeId) + '">'
        + '<input id="' + h(includeId) + '" type="checkbox" data-survey-dimension="' + h(key) + '" aria-label="Include ' + h(label) + '" '
        + (Object.hasOwn(selected,key) ? 'checked' : '') + '><span>' + h(label) + '</span></label>'
        + '<label class="survey-dimension-value"><span>' + h(label) + ' value</span><select id="' + h(id) + '" data-survey-dimension-value="' + h(key) + '" aria-label="' + h(label) + ' value">'
        + opt('', 'Select ' + label, current) + choices.map(option => opt(option.value, option.label, current)).join('') + '</select></label></div>';
    }).join('');
    const audience = '<fieldset class="survey-audience"><legend>Audience dimensions</legend>'
      + '<p class="survey-audience-hint">Choose one or more dimensions. Selected conditions must all match.</p>'
      + (liveSurveyHost?'':'<div class="survey-audience-sample"><span class="res-chip">mockdata</span><small>Example audience options for this prototype</small></div>')
      + (liveSurveyHost&&!available.length?'<p>No targeting values are available for this channel.</p>':'')
      + '<div class="survey-audience-list">' + attributes + '</div></fieldset>';
    return audience+(retained ? '<p>'+(liveSurveyHost?'Saved audience conditions without current options':'These saved conditions need their source to match cards.')+'</p><ul>' + retained + '</ul>' : '');
  }
  function surveyControls(row) {
    const dates = field(liveSurveyHost?'Start time (UTC)':'Start time', input('ops-survey-start', row.startsAt?.slice(0,16), 'datetime-local'))
      + field(liveSurveyHost?'End time (UTC)':'End time', input('ops-survey-end', row.endsAt?.slice(0,16), 'datetime-local'))
      + field('Days between submissions', input('ops-survey-repeat', row.repeatDays ?? 0, 'number', 'min="0" step="1"'));
    const audience=liveSurveyHost?'<div data-survey-targets="'+h(JSON.stringify(row.dimensions))+'" data-state="'+(surveyTargets?'ready':'pending')+'">'+
      (surveyTargets?surveyAudience(row.dimensions,surveyTargets):'<p role="status">Loading audience options…</p>')+'</div>':surveyAudience(row.dimensions,dimensions());
    const settings = panel('Availability & audience', '<div class="stack"><div class="ops-fields">' + dates
      + '</div><small>Zero allows one submission per card for the entire survey.</small>'
      + audience + '</div>',liveSurveyHost?'':marker('Multiple audience dimensions are combined using AND.'));
    const points=liveSurveyHost?(row.points==null?'No points configured for this survey.':row.points+' points per submission'):H.pointsSurveySummary(row);
    return amazon() ? settings : settings + panel('Survey points',
      '<p>' + h(points) + '</p>', H.link('Manage in Points',base+'points'));
  }
  async function loadSurveyTargets(container){
    container.dataset.state='loading';
    try {
      const response=await fetch('/api/admin/surveys?view=options&channel='+encodeURIComponent(H.channel()),{credentials:'same-origin',cache:'no-store'});
      const body=await response.json();
      if(!response.ok)throw new Error(body.error||'Could not load audience options.');
      if(container.isConnected){
        surveyTargets=body.dimensions;
        container.innerHTML=surveyAudience(JSON.parse(container.dataset.surveyTargets),surveyTargets);
        container.dataset.state='ready';
      }
    }catch(err){
      if(container.isConnected){
        container.dataset.state='error';
        container.innerHTML='<p role="alert">'+h(err.message)+'</p>'+H.button('Retry audience options','op-retry-survey-options');
      }
    }
  }
  H.afterRender(({path})=>{
    if(!path.startsWith(base+'surveys'))surveyTargets=undefined;
    const targets=document.querySelector('[data-survey-targets][data-state="pending"]');
    if(targets)void loadSurveyTargets(targets);
  });
  H.action('op-retry-survey-options',el=>void loadSurveyTargets(el.closest('[data-survey-targets]')));
  function surveyDraft(){
    const value=id=>read(id)===''?null:Number(read(id));
    const date=id=>{const time=read(id);return liveSurveyHost&&time?time+(time.length===16?':00':'')+'Z':time;};
    return {startsAt:date('ops-survey-start'),endsAt:date('ops-survey-end'),repeatDays:value('ops-survey-repeat')??0,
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
  function communityConfig(live,{embedded=false}={}){
    if(live&&!live.enabled) return panel('Collection settings','<div class="res-kv"><span>Authorization</span><strong>Awaiting written authorization</strong></div>');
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
  H.resourceOps={amazonProducts,amazonProduct,productRows,dtcProduct,intentMatches,matchedLink,jumpUrl,phase,surveyControls,surveyDraft,validateSurvey,communityConfig,wallet,saveWallet};
})();
