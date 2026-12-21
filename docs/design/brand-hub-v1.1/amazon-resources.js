(() => {
  'use strict';
  if (new URL(document.baseURI).pathname !== '/brand-ui-assets/') return;

  const H = window.Hub, {h} = H;
  const couponsPath = '/brand/resources/rewards', productsPath = '/brand/resources/products';
  const adminProducts = '/api/admin/products?channel=amazon&view=';
  const active = path => H.channel() === 'amazon' && H.ctx.path === path;
  const button = (label, action, attrs = {}, variant) => H.button(label, action, {attrs, variant});
  const field = (label, control) => `<label class="field res-field"><span>${h(label)}</span>${control.replace(/^<(input|select|textarea)\b/,
    start => `${start} aria-label="${h(label)}"`)}</label>`;
  const input = (id, type = 'text') => `<input id="${id}" type="${type}">`;
  const checked = id => document.getElementById(id)?.checked === true;
  const value = id => document.getElementById(id)?.value.trim() || '';
  const fact = (label, text, format=h) => `<div class="res-kv"><span>${h(label)}</span><strong>${format(text || '—')}</strong></div>`;
  const option = (id, label, selected) => `<option value="${h(id)}" ${id === selected ? 'selected' : ''}>${h(label)}</option>`;
  const select = (id, options, selected, action = '') => `<select id="${id}" ${action ? `data-change="${action}"` : ''}>${options.some(([value])=>value===selected)?'':H.emptySelectOption()}${options.map(entry => option(...entry, selected)).join('')}</select>`;
  const box = (id, label, yes = false, attrs = '') => `<label class="cp-tick"><input id="${id}" type="checkbox" ${yes ? 'checked' : ''} ${attrs}><span>${h(label)}</span></label>`;
  const errorBox = '<p id="amz-resource-error" class="res-error" role="alert" hidden></p>';
  const errorText = text => {
    const error = document.getElementById('amz-resource-error');
    if (error) { error.hidden = false; error.textContent = text; }
    else H.toast(text);
  };
  const close = () => {
    detail = draft = null;
    if (active(couponsPath) && H.ctx.query.has('detail')) H.go(couponsPath);
    else H.close();
  };
  const footer = () => button('Close', 'amz-resource-close');
  const caches = new Map();
  let draft, detail, currentPath;

  async function request(path, method = 'GET', body) {
    const response = await fetch('/api/reorder' + path + '?view=brand-hub', {
      method, credentials:'same-origin', cache:'no-store',
      ...(body && {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || 'Could not complete the Amazon request.');
    return result;
  }

  function list(path) { return caches.get(path)?.data; }
  async function read(path) {
    const state = {};
    caches.set(path, state);
    if(path===productsPath)H.readProviderFacts('amazon').then(({amazon})=>{
      state.seller=amazon;
      if(!state.data||caches.get(path)!==state||!active(path))return;
      const slot=document.querySelector('[data-product-guidance]');
      if(!slot)return;
      const guide=catalogGuide(H.resources('products'));
      if(!guide)return;
      slot.innerHTML=guide;
      slot.hidden=false;
      document.querySelector('.page-head [data-do="amz-catalog-sync"]')?.remove();
    }).catch(()=>{}); // The existing catalog and its manual actions are independent of SP-API.
    try { state.data = await request(path === couponsPath ? '/discounts' : '/products'); }
    catch (error) { state.failure = error.message; }
    if (caches.get(path) === state && active(path)) H.render();
  }

  function status(path) {
    const state = caches.get(path);
    return state?.data ? '' : state?.failure ? `<p role="alert">${h(state.failure)}</p>${button('Retry Amazon data','amz-resource-retry')}` : '<p role="status">Loading Amazon selling-account records…</p>';
  }

  function consumeQuery(path, key) {
    H.ctx.query.delete(key);
    const query = H.ctx.query.toString();
    history.replaceState(history.state,'',H.href(path + (query ? '?'+query : '')));
  }

  H.afterRender(({path,query}) => {
    for (const key of caches.keys()) if (!active(key)) caches.delete(key);
    if (currentPath !== path) { currentPath = path; draft = detail = null; }
    if (![couponsPath, productsPath].includes(path) || !active(path)) return;
    if (!caches.has(path)) void read(path);
    if (!list(path)) return;
    const create = query.get('create');
    const open = path === couponsPath && create === 'coupon' ? openCoupon :
      path === couponsPath && create === 'promotion' ? openPromotion :
      path === productsPath && create === 'product' ? openProductForm : null;
    if (open) {
      consumeQuery(path,'create');
      if (allowed(path)) void open().catch(error => { if (active(path)) errorText(error.message); });
    }
    const productId = path === productsPath && query.get('sellerProduct');
    if (productId) {
      consumeQuery(path,'sellerProduct');
      void showCatalogDetail(productId).catch(error => H.dialog('Product unavailable',`<p>${h(error.message)}</p>`,footer()));
    }
  });
  H.action('amz-resource-close', close);
  H.action('amz-resource-retry', () => read(H.ctx.path));

  async function fileBody(file) {
    const reader = new FileReader();
    return {fileName:file.name,fileBase64:await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(Error('Could not read the selected file.'));
      reader.readAsDataURL(file);
    })};
  }

  function allowed(path) { return active(path) && list(path)?.canWrite === true; }
  async function perform(button, path, action) {
    if (!allowed(path) || button.disabled) return;
    button.disabled = true;
    try { await action(); }
    catch (error) { if (active(path)) errorText(error.message); }
    finally { button.disabled = false; }
  }

  const syncButton=()=>H.button('Sync SP-API catalog','amz-catalog-sync',{variant:'primary',provider:'amazon'});
  function catalogGuide(products){
    const state=caches.get(productsPath);
    if(!state?.data)return '';
    const canWrite=allowed(productsPath);
    const seller=state.seller;
    if(seller?.status==='disconnected'||seller?.status==='refresh_required'){
      return H.connectionGuide('amazon','sync products',{canWrite,reconnect:seller.status==='refresh_required'});
    }
    if(seller?.status==='connected'&&!products.length){
      return canWrite?H.syncGuide('Sync your Amazon catalog to import products from your seller account.',syncButton()):
        H.syncGuide('Ask your brand administrator to sync products from Amazon.');
    }
    return '';
  }
  const catalogActions = (guided=false) => allowed(productsPath)
    ? H.actionMenu('Amazon catalog',guided?'':syncButton(),
      H.button('Import catalog CSV','amz-product-import',{provider:'excel'}),
      H.button('Add Amazon catalog item','amz-product-add',{variant:'primary',provider:'amazon'})) : '';
  function catalog() {
    const rows = list(productsPath)?.products;
    const body = rows ? (rows.length ? `<div class="table-scroll" role="region" tabindex="0" aria-label="Amazon product catalog"><table class="data-table"><thead><tr>${H.columnHeaders([
      ['Product','The name of the listing in the Amazon catalog.'],
      ['ASIN','The Amazon Standard Identification Number for the listing.'],
      ['Selling account','The connected Amazon selling account that supplied this listing.']
    ])}</tr></thead><tbody>${rows.map(row => `<tr data-list-item><td>${button(row.product_name,'amz-catalog-detail',{'data-id':row.id},'ghost')}</td><td>${h(row.asin)}</td><td>${h(row.sellingAccount?.label || '—')}</td></tr>`).join('')}</tbody></table></div>` : '<p>No items have been entered for your selling accounts.</p>') : status(productsPath);
    return `<section class="panel ops-block"><div class="panel-head"><h2>Selling account catalog</h2></div><div class="panel-body">${body}</div>${rows?H.listFooter(rows.length,'product'):''}</section>`;
  }

  async function setup() {
    const data = await request('/amazon-setup');
    return (data.sellingAccounts || []).filter(row => row.status === 'active');
  }
  const accountOptions = accounts => accounts.map(row => [row.id, `${row.label} · ${row.marketplace_code}`]);
  const setupLink = () => H.link('Manage selling accounts','/brand/settings/integrations/amazon');
  H.action('amz-catalog-sync',el=>perform(el,productsPath,async ()=>{
    H.drawer('Sync Amazon catalog','<p role="status" id="amz-sync-loading">Reading selling accounts…</p>'+errorBox,footer());
    const data=await H.settingsRequest(adminProducts+'amazon-sources');
    if(!active(productsPath)||!document.getElementById('amz-sync-loading'))return;
    const connected=data.accounts.filter(account=>account.connected);
    H.drawer('Sync Amazon catalog','<div class="res-form">'+(connected.length
      ? field('Selling account and marketplace',select('amz-sync-account',
          [['','Choose a selling account'],...connected.map(account=>[
            account.id,account.label+' · '+account.marketplace+' · '+account.sellerId])],connected.length===1?connected[0].id:''))+
        '<p role="status" id="amz-sync-status"></p>'
      : '<p>Connect an active selling account with SP-API in Amazon settings.</p>')+errorBox+'</div>',
      footer()+(connected.length?button('Sync catalog','amz-catalog-sync-confirm',{},'primary'):setupLink()));
  }));
  H.action('amz-catalog-sync-confirm',el=>perform(el,productsPath,async ()=>{
    const accountId=value('amz-sync-account');
    if(!accountId)return errorText('Choose a selling account and marketplace.');
    const message=document.getElementById('amz-sync-status');
    document.getElementById('amz-resource-error').hidden=true;
    message.textContent='Reading Amazon listings and catalog details…';
    let result;
    const setup=H.setup?.capture('products');
    try {result=await H.settingsRequest(adminProducts+'catalog','POST',{action:'amazon-sync',accountId},H.setup?.headers('products'));}
    finally {message.textContent='';}
    if(!active(productsPath))return;
    close();
    if(result.count>0&&await H.setup?.complete('products',undefined,setup))return;
    H.refreshProductCatalog();
    H.toast(result.count+' products synced'+(result.archived?' · '+result.archived+' no longer available':'')+'.');
  }));
  async function showCatalogDetail(id) {
    const state = caches.get(productsPath);
    const row = list(productsPath)?.products.find(item => item.id === id) || await request('/products/'+encodeURIComponent(id));
    if (!active(productsPath) || caches.get(productsPath) !== state) return;
    H.drawer(row.product_name, `<div class="res-form">${fact('ASIN',row.asin)}${fact('SKU',row.sku)}${fact('Selling account',row.sellingAccount?.label)}</div>`, footer());
  }
  H.action('amz-catalog-detail', button => showCatalogDetail(button.dataset.id).catch(error => errorText(error.message)));
  async function openProductForm() {
    const state = caches.get(productsPath);
    const accounts = await setup();
    if (!allowed(productsPath) || caches.get(productsPath) !== state) return;
    H.drawer('Add Amazon catalog item', `<div class="res-form">${accounts.length ?
      field('Selling account',select('amz-product-account',accountOptions(accounts),accounts[0].id)) +
      field('Product name',input('amz-product-title')) + field('SKU',input('amz-product-sku')) +
      field('Variant or size',input('amz-product-variant')) + field('Image URL',input('amz-product-image','url')) +
      field('ASIN','<input id="amz-product-asin" aria-describedby="amz-product-asin-help">') +
      '<small id="amz-product-asin-help">Enter the 10-character ASIN.</small>' +
      field('Seller product URL','<input id="amz-product-url" type="url" aria-describedby="amz-product-url-help">') +
      '<small id="amz-product-url-help">Use the selected marketplace’s HTTPS product link with this ASIN and the matching smid seller ID.</small>' +
      box('amz-product-offer','Seller offer available') + box('amz-product-confirm','Confirm this listing is correct') : '<p>Add an active selling account first.</p>'+setupLink()}${errorBox}</div>`,
      footer()+(accounts.length ? button('Save catalog item','amz-product-save',{},'primary') : ''));
  }
  H.action('amz-product-add', el => perform(el, productsPath, openProductForm));
  H.action('amz-product-save', el => perform(el, productsPath, async () => {
    await request('/products','POST',{
      sellingAccountId:value('amz-product-account'), productName:value('amz-product-title'), sku:value('amz-product-sku'),
      variantSize:value('amz-product-variant') || null, imageUrl:value('amz-product-image') || null,
      asin:value('amz-product-asin'), amazonSellerPdpUrl:value('amz-product-url'),
      sellerOfferAvailable:checked('amz-product-offer'), listingConfirmed:checked('amz-product-confirm'),
    });
    if (active(productsPath)) { close(); await read(productsPath); H.toast('Catalog item saved.'); }
  }));
  H.action('amz-product-import', () => {
    if (!allowed(productsPath)) return;
    H.drawer('Import catalog CSV', `<div class="res-form">${field('Catalog CSV','<input type="file" id="amz-product-csv" accept=".csv,text/csv">')}<p>Importing confirms the listings in this file. Each row must include its product name, ASIN and seller-specific product link.</p>${errorBox}</div>`,
      footer()+button('Import catalog','amz-product-upload',{},'primary'));
  });
  H.action('amz-product-upload', el => perform(el, productsPath, async () => {
    const file = document.getElementById('amz-product-csv')?.files[0];
    if (!file) return errorText('Choose a CSV to import.');
    const result = await request('/products/import','POST',{csv:await file.text()});
    if (!active(productsPath)) return;
    const issues = (result.results || []).filter(row => row.error).map(row => `<li>Row ${h(row.rowNumber)} · ${h(row.error)}</li>`).join('');
    H.drawer('Catalog import results', `<div class="res-form"><p>${h(result.imported)} imported · ${h(result.rejected)} rejected.</p>${issues ? `<ul>${issues}</ul>` : ''}</div>`,footer());
    await read(productsPath);
  }));

  function couponActions() {
    return (allowed(couponsPath) ? H.button('Import Amazon Coupon','amz-coupon-start',{variant:'primary',provider:'amazon'}) : '') +
      (list(couponsPath) ? button('Manage promotions','amz-promotions') : '');
  }
  function couponRows() {
    return (list(couponsPath)?.discounts || []).filter(row => row.discount_kind === 'amazon_coupon');
  }
  const discount = id => list(couponsPath)?.discounts.find(row => row.id === id);
  const matchingProducts = (row, context) => context.products.filter(item =>
    item.selling_account_id === context.accountId && (row.eligibleAsins || []).includes(item.asin));
  async function formContext() {
    const [accounts, catalog] = await Promise.all([setup(),request('/products')]);
    return {accounts,products:catalog.products,accountId:accounts[0]?.id || ''};
  }
  function couponForm() {
    const d = draft;
    const options = select('amz-account',accountOptions(d.accounts),d.accountId,'amz-coupon-account');
    const rows = (d.preview?.rows || []).map(row => {
      const selected = d.selected.get(row.rowNumber) || new Set();
      const choices = matchingProducts(row,d).map(item => box(`amz-row-${row.rowNumber}-${h(item.id)}`,`${item.asin} · ${item.product_name}`,selected.has(item.id),
        `data-change="amz-coupon-match" data-row="${row.rowNumber}" value="${h(item.id)}"`)).join('');
      return `<section class="cp-review"><h3>Row ${h(row.rowNumber)} · ${h(row.title || 'Untitled coupon')}</h3>${fact('Eligible ASINs',(row.eligibleAsins || []).join(', '))}${
        row.errors?.length ? `<p class="res-error">${h(row.errors.join(' · '))}</p>` : `<fieldset><legend>Match Amazon Catalog Items</legend>${choices || '<p>No matching items on this selling account.</p>'}</fieldset>`}</section>`;
    }).join('');
    const upload = d.accounts.length ? field('Selling Account / Marketplace',options) +
      field('Coupon workbook','<input type="file" data-change="amz-coupon-file" accept=".xlsx" '+(d.accountId ? '' : 'disabled')+'>') : '<p>Add an active selling account first.</p>'+setupLink();
    const gate = d.preview?.unmappedColumns?.length ? fact('Unmapped Amazon columns',d.preview.unmappedColumns.join(', ')) +
      box('amz-ack','Import recognized fields and keep the unmapped column names',d.ack,'data-change="amz-coupon-gate"') : '';
    H.dialog('Import Amazon Coupon', `<div class="res-form">${upload}${rows}${gate}${d.preview ? box('amz-visible','Show on FC',d.visible,'data-change="amz-coupon-gate"') : ''}${errorBox}</div>`,
      footer() + (d.preview ? button('Import valid coupons','amz-coupon-commit',{id:'amz-coupon-commit',disabled:!ready(d)},'primary') : ''));
  }
  function ready(d) {
    const rows = d.preview?.rows?.filter(row => !row.errors?.length) || [];
    return rows.length > 0 && (!d.preview.unmappedColumns?.length || d.ack) && rows.every(row =>
      (row.eligibleAsins || []).every(asin => matchingProducts(row,d).some(product => product.asin === asin && d.selected.get(row.rowNumber)?.has(product.id))));
  }
  function gate() { document.getElementById('amz-coupon-commit').disabled = !ready(draft); }
  async function openCoupon() {
    const state = caches.get(couponsPath);
    const context = await formContext();
    if (!allowed(couponsPath) || caches.get(couponsPath) !== state) return;
    draft = {...context,selected:new Map()};
    couponForm();
  }
  H.action('amz-coupon-start', el => perform(el, couponsPath, openCoupon));
  H.action('amz-coupon-account', el => {
    if (!allowed(couponsPath)) return;
    draft = {...draft,accountId:el.value,preview:null,file:null,ack:false,visible:false,selected:new Map()};
    couponForm();
  });
  H.action('amz-coupon-file', el => perform(el, couponsPath, async () => {
    if (!el.files[0]) return;
    const form = draft;
    Object.assign(form,{preview:null,file:null,ack:false,visible:false,selected:new Map()});
    const commit = document.getElementById('amz-coupon-commit');
    if (commit) commit.disabled = true;
    const file = await fileBody(el.files[0]);
    const data = await request('/discounts/coupons/preview','POST',{...file,sellingAccountId:form.accountId});
    if (!active(couponsPath) || !el.isConnected || draft !== form) return;
    const preview = {rows:data.rows || [],unmappedColumns:data.review?.unmappedColumns || []};
    Object.assign(form,{file,preview,selected:new Map(preview.rows.map(row => [row.rowNumber,new Set(matchingProducts(row,form).map(item => item.id))]))});
    couponForm();
  }));
  H.action('amz-coupon-match', el => {
    const selected = draft?.selected.get(Number(el.dataset.row));
    if (!selected) return;
    if (el.checked) selected.add(el.value); else selected.delete(el.value);
    gate();
  });
  H.action('amz-coupon-gate', () => {
    Object.assign(draft,{ack:checked('amz-ack'),visible:checked('amz-visible')}); gate();
  });
  H.action('amz-coupon-commit', el => perform(el, couponsPath, async () => {
    const d = draft;
    if (!ready(d)) return;
    const setup=H.setup?.capture('coupons');
    const result = await request('/discounts/coupons/import','POST',{...d.file,sellingAccountId:d.accountId,
      assignments:[...d.selected].map(([rowNumber,ids]) => ({rowNumber,productVersionIds:[...ids]})),
      acknowledgeUnmappedColumns:d.ack,isVisibleOnFc:d.visible});
    if (active(couponsPath)) { close(); if(result.imported>0&&await H.setup?.complete('coupons',undefined,setup))return; await read(couponsPath); H.toast(`${result.imported} coupons imported.`); }
  }));

  function promotions() {
    const rows = (list(couponsPath)?.discounts || []).filter(row => row.discount_kind === 'amazon_promotion');
    const items = rows.map(row => button(row.title,'amz-offer-detail',{'data-id':row.id},'ghost')).join('');
    H.drawer('Store promotions',`<div class="res-form">${items || '<p>No Amazon promotions have been recorded.</p>'}</div>`,
      footer()+(allowed(couponsPath) ? button('Record Amazon promotion','amz-promo-start',{},'primary') : ''));
  }
  H.action('amz-promotions', promotions);
  function promotionForm() {
    const d = draft;
    const accounts = select('amz-account',accountOptions(d.accounts),d.accountId,'amz-promo-choices');
    const products = select('amz-promo-product',d.products.filter(row => row.selling_account_id === d.accountId).map(row => [row.id,`${row.product_name} · ${row.asin}`]),value('amz-promo-product'));
    H.drawer('Record promotion',`<div class="res-form">${d.accounts.length ? field('Selling Account / Marketplace',accounts) +
      field('Amazon Catalog Item',products)+field('Promotion title',input('amz-title'))+
      field('Buyer purchases / qualifying condition',input('amz-condition'))+field('Buyer gets / benefit',input('amz-benefit'))+
      field('Benefit type',select('amz-benefit-kind',[['other','Other'],['percentage_off','Percentage off'],['money_off','Money off'],['free_shipping','Free shipping']],'other'))+
      H.easternScheduleField('Start',input('amz-start','datetime-local'),{className:'field res-field'})+
      H.easternScheduleField('End',input('amz-end','datetime-local'),{className:'field res-field'})+
      field('Claim code mode',select('amz-mode',[['none','None'],['group','Shared group code'],['single_use','Single-use codes']],'none','amz-promo-mode'))+
      `<div id="amz-group" hidden>${field('Group claim code',input('amz-group-code'))}</div>`+
      `<div id="amz-code-file" hidden>${field('Import single-use code file','<input type="file" id="amz-promo-codes" accept=".txt,.csv,.xlsx">')}</div>`+
      box('amz-visible','Show on FC') : '<p>Add an active selling account first.</p>'+setupLink()}${errorBox}</div>`,
    footer()+(d.accounts.length ? button('Save promotion','amz-promo-save',{},'primary') : ''));
  }
  async function openPromotion() {
    const state = caches.get(couponsPath);
    const context = await formContext();
    if (allowed(couponsPath) && caches.get(couponsPath) === state) { draft = context; promotionForm(); }
  }
  H.action('amz-promo-start', el => perform(el, couponsPath, openPromotion));
  H.action('amz-promo-choices', el => {
    draft.accountId = el.value;
    document.getElementById('amz-promo-product').innerHTML = H.emptySelectOption()+
      draft.products.filter(item => item.selling_account_id === el.value).map(row => option(row.id,`${row.product_name} · ${row.asin}`)).join('');
  });
  H.action('amz-promo-mode', el => {
    document.getElementById('amz-group').hidden = el.value !== 'group';
    document.getElementById('amz-code-file').hidden = el.value !== 'single_use';
  });
  H.action('amz-promo-save', el => perform(el, couponsPath, async () => {
    const item = draft.products.find(row => row.id === value('amz-promo-product') && row.selling_account_id === draft.accountId);
    if (!item) return errorText('Select a catalog item on this selling account.');
    const mode = value('amz-mode'), visible = checked('amz-visible');
    const file = document.getElementById('amz-promo-codes').files[0];
    if (mode === 'single_use' && visible && !file) return errorText('Import available single-use codes before showing this promotion.');
    const startAt=window.WorkspaceTime.toInstant(value('amz-start')),endAt=window.WorkspaceTime.toInstant(value('amz-end'));
    if(!startAt||!endAt||endAt<=startAt)return errorText('Choose valid Eastern Time dates with end after start.');
    const prepared = mode === 'single_use' && file ? await fileBody(file) : null;
    const saved = await request('/discounts/promotions','POST',{
      sellingAccountId:draft.accountId,productVersionIds:[item.id],eligibleAsins:[item.asin],title:value('amz-title'),
      qualifyingCondition:value('amz-condition'),benefitSummary:value('amz-benefit'),benefitKind:value('amz-benefit-kind'),
      startAt,endAt,claimCodeMode:mode,
      groupClaimCode:mode === 'group' ? value('amz-group-code') : '',isVisibleOnFc:mode !== 'single_use' && visible,
    });
    if (!active(couponsPath)) return;
    let problem = '';
    try {
      if (prepared) await request(offerRoute(saved.id)+'/claim-codes/import','POST',prepared);
      if (mode === 'single_use' && visible) await request(offerRoute(saved.id),'PUT',{isVisibleOnFc:true});
    } catch (error) { problem = 'Promotion saved. ' + error.message; }
    await read(couponsPath);
    if (active(couponsPath)) { await showOffer(saved.id); if (problem) errorText(problem); }
  }));

  const offerRoute = id => '/discounts/' + encodeURIComponent(id);
  function showOfferDrawer() {
    const row = detail.row, editable = allowed(couponsPath);
    const data = fact('Sales account',row.sellingAccount?.label)+fact('Amazon period',row.amazon_period)+
      fact('Eligible ASINs',(row.eligible_asins || []).join(', '))+fact('Benefit',row.benefit_summary)+
      fact('Matched items',(row.products || []).map(product => product.product_name).filter(Boolean).join(', '))+
      fact('FC display',row.is_visible_on_fc ? 'Shown' : 'Hidden',H.badge)+(row.issue?.label ? `<p role="status">${H.badge(row.issue.label)}</p>` : '')+
      (row.codePool ? fact('Available codes',String(row.codePool.available)) + fact('Assigned codes',String(row.codePool.assigned)) : '')+
      (editable && row.claim_code_mode === 'single_use' ? field('Import more single-use codes','<input type="file" data-change="amz-code-import" accept=".txt,.csv,.xlsx">') : '')+
      (detail.report ? `<p role="status">${h(detail.report.accepted)} accepted · ${h(detail.report.duplicates)} duplicate · ${h(detail.report.rejected)} rejected.</p>`+
        (detail.report.duplicates || detail.report.rejected ? button('Download duplicate / rejected rows','amz-code-download') : '') : '');
    const actions = editable ? H.actionMenu(row.title,button(row.is_visible_on_fc ? 'Hide on FC' : 'Show on FC','amz-offer-confirm',{},'primary'),
      row.unmatched_asins?.length ? button('Match catalog items','amz-offer-map') : '') : '';
    H.drawer(row.title,`<div class="res-form">${data}${errorBox}</div>`,footer()+actions);
  }
  async function showOffer(id) {
    if (!active(couponsPath)) return;
    const state = detail = {id};
    const row = await request(offerRoute(id));
    if (detail !== state || !active(couponsPath)) return;
    state.row = row;
    showOfferDrawer();
  }
  H.action('amz-offer-detail', el => showOffer(el.dataset.id).catch(error => errorText(error.message)));
  H.action('amz-offer-confirm', () => {
    const show = !detail.row.is_visible_on_fc;
    H.dialog(show ? 'Show on FC' : 'Hide on FC', `<p>${show ? 'Show this offer on its configured FC page?' : 'Hide this offer from its configured FC page?'}</p>${errorBox}`,
      button('Cancel','amz-offer-back') + button('Confirm','amz-offer-display',{'data-show':String(show)},'primary'));
  });
  H.action('amz-offer-back', showOfferDrawer);
  H.action('amz-offer-display', el => perform(el, couponsPath, async () => {
    const id = detail.id;
    await request(offerRoute(id),'PUT',{isVisibleOnFc:el.dataset.show === 'true'});
    await read(couponsPath);
    await showOffer(id);
  }));
  H.action('amz-offer-map', el => perform(el, couponsPath, async () => {
    const row = detail.row;
    const {products} = await request('/products');
    if (!active(couponsPath) || detail.row !== row) return;
    const candidates = products.filter(item => item.selling_account_id === row.selling_account_id && row.unmatched_asins.includes(item.asin));
    H.drawer('Match catalog items',`<div class="res-form">${candidates.map(item => box(`amz-match-${h(item.id)}`,`${item.asin} · ${item.product_name}`,false,`data-amz-mapping value="${h(item.id)}"`)).join('') || '<p>No matches on this selling account.</p>'}${errorBox}</div>`,
      button('Back','amz-offer-back')+(candidates.length ? button('Save matches','amz-offer-mapped',{},'primary') : ''));
  }));
  H.action('amz-offer-mapped', el => perform(el, couponsPath, async () => {
    const id = detail.id;
    const productVersionIds = [...document.querySelectorAll('[data-amz-mapping]:checked')].map(input => input.value);
    if (!productVersionIds.length) return errorText('Select an Amazon catalog item.');
    await request(offerRoute(id)+'/products','PUT',{productVersionIds});
    await read(couponsPath);
    await showOffer(id);
  }));
  H.action('amz-code-import', el => perform(el, couponsPath, async () => {
    if (!el.files[0]) return;
    const id = detail.id;
    const report = await request(offerRoute(id)+'/claim-codes/import','POST',await fileBody(el.files[0]));
    await showOffer(id);
    if (active(couponsPath) && detail?.id === id) { detail.report = report; showOfferDrawer(); }
  }));
  H.action('amz-code-download', () => {
    const report = detail?.report;
    if (!report) return;
    const rows = [['Issue','Row','Reason'],...(report.duplicateRows || []).map(row => ['Duplicate',row.rowNumber,'Duplicate code']),
      ...(report.rejectedRows || []).map(row => ['Rejected',row.rowNumber,row.reason])];
    const csv = rows.map(row => row.map(cell => {
      const text = String(cell ?? '');
      return '"'+(/^[=+@-]/.test(text) ? "'" : '')+text.replaceAll('"','""')+'"';
    }).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url; link.download = 'claim-code-import-issues.csv'; link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  });

  H.amazonResources = {status,catalog,catalogActions,catalogGuide,couponActions,couponRows,discount,showOffer};
})();
