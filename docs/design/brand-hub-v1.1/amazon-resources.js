(() => {
  'use strict';
  if (new URL(document.baseURI).pathname !== '/brand-ui-assets/') return;

  const H = window.Hub, {h} = H;
  const productsPath = '/brand/resources/products';
  const adminProducts = '/api/admin/products?channel=amazon&view=';
  const active = path => !H.amazonEnvironment?.active() && H.channel() === 'amazon' && H.ctx.path === path;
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
  const close = () => H.close();
  const footer = () => button('Close', 'amz-resource-close');
  const caches = new Map();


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
    try { state.data = await request('/products'); }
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
    if (path !== productsPath || !active(path)) return;
    if (!caches.has(path)) void read(path);
    if (!list(path)) return;
    const create = query.get('create');
    const open = create === 'product' ? openProductForm : null;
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

  function allowed(path) { return active(path) && list(path)?.canWrite === true; }
  async function perform(button, path, action) {
    if (!allowed(path) || button.disabled) return;
    button.disabled = true;
    try { await action(); }
    catch (error) { if (active(path)) errorText(error.message); }
    finally { button.disabled = false; }
  }

  const syncButton=()=>H.button('Sync products','amz-catalog-sync',{variant:'primary',provider:'amazon'});
  function catalogGuide(products){
    const state=caches.get(productsPath);
    if(!state?.data)return '';
    return sellerGuide(products,state.seller,allowed(productsPath));
  }
  function sellerGuide(products,seller,canWrite){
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
    ? (guided?'':syncButton())+H.actionMenu('Amazon catalog',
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
  async function syncCatalog(accountId){
    const sandbox=H.amazonEnvironment?.active();
    const setup=sandbox?null:H.setup?.capture('products');
    const result=sandbox?await H.amazonEnvironment.sync(accountId):
      await H.settingsRequest(adminProducts+'catalog','POST',{action:'amazon-sync',accountId},H.setup?.headers('products'));
    if(H.ctx.path!==productsPath)return;
    if(!sandbox){
      if(result.count>0&&await H.setup?.complete('products',undefined,setup))return;
      H.refreshProductCatalog();
    }
    H.toast(result.count+' product'+(result.count===1?'':'s')+' synced'+(result.archived?' · '+result.archived+' no longer available':'')+'.');
  }
  H.action('amz-catalog-sync',async el=>{
    const sandbox=H.amazonEnvironment?.active();
    if(el.disabled||H.ctx.path!==productsPath||(!sandbox&&!allowed(productsPath)))return;
    el.disabled=true;
    el.setAttribute('aria-busy','true');
    try{
      const data=sandbox?H.amazonEnvironment.connections():await H.settingsRequest(adminProducts+'amazon-sources');
      if(!el.isConnected||H.ctx.path!==productsPath)return;
      const connected=data.accounts.filter(account=>account.connected&&account.eligible);
      if(connected.length===1)return await syncCatalog(connected[0].id);
      if(!connected.length)return H.go('/brand/settings/integrations/amazon');
      H.drawer('Sync Amazon catalog','<div class="res-form">'+field('Selling account and marketplace',select('amz-sync-account',
        [['','Choose a selling account'],...connected.map(account=>[
          account.id,account.label+' · '+account.marketplace+' · '+account.sellerId])],''))+
        '<p role="status" id="amz-sync-status"></p>'+errorBox+'</div>',
        footer()+button('Sync catalog','amz-catalog-sync-confirm',{},'primary'));
    }catch(error){if(H.ctx.path===productsPath)errorText(error.message);}
    finally{el.disabled=false;el.removeAttribute('aria-busy');}
  });
  H.action('amz-catalog-sync-confirm',el=>perform(el,productsPath,async ()=>{
    const accountId=value('amz-sync-account');
    if(!accountId)return errorText('Choose a selling account and marketplace.');
    const message=document.getElementById('amz-sync-status');
    document.getElementById('amz-resource-error').hidden=true;
    message.textContent='Reading Amazon listings and catalog details…';
    try{await syncCatalog(accountId);if(message.isConnected)close();}
    finally{message.textContent='';}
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

  H.amazonResources = {syncButton,status,catalog,catalogActions,catalogGuide,sellerGuide};
})();
