(() => {
  'use strict';
  if (new URL(document.baseURI).pathname !== '/brand-ui-assets/') return;
  const H = window.Hub;
  const { h, button } = H;
  const path = '/brand/settings/for-you';
  const url = '/api/admin/for-you?view=products&channel=dtc';
  const previewPath = '/brand/settings/preview?section=more';
  let state, leave;
  H.moreDraftProducts = () => state?.draft && H.channel()==='dtc' && H.ctx.query.get('section')==='more' ? state.products : null;
  H.beforeNavigate((proceed,destination) => {
    if (!state?.draft) return false;
    if (state.pending) { H.toast('Wait for the product list to finish saving.'); return true; }
    if (destination===path) return false;
    if (destination===previewPath) {
      if (state.products?.length) return false;
      H.toast('Load the collection before previewing it.');
      return true;
    }
    leave=proceed;
    H.dialog('Unsaved changes','<p>Discard the changes to your product list?</p>',
      button('Stay','shell-close')+button('Discard','featured-leave',{variant:'primary'}));
    return true;
  });
  H.action('featured-leave',()=>{
    const proceed=leave;
    leave=null;
    state=undefined;
    H.close();
    proceed?.();
  });
  window.addEventListener('beforeunload',event=>{
    if(state?.draft){ event.preventDefault();event.returnValue=''; }
  });


  H.page(path, () => H.head({
    title: H.moreProductsTitle(),
    preview: { href: previewPath },
  }) +
    `<section class="panel" aria-label="Product list">
      <div id="featured-products" class="panel-body featured-products-body"></div>
    </section>`);

  function draw(view, focus = false) {
    const panel = document.getElementById('featured-products');
    if (view !== state || !panel) return;
    const { data, canWrite, pending, loading, error, notice, optionsError, reconnectRequired, loadingOptions } = view;
    const selected = view.draft ?? data?.selectedId;
    const options = [...(view.options ?? data?.collections ?? [])].sort((a, b) => a.title.localeCompare(b.title));
    if (selected && !options.some(item=>item.id===selected)) {
      const saved=data?.collections?.find(item=>item.id===selected);
      if(saved) options.unshift(saved);
    }
    const displayed = options.find(({ id }) => id === selected);
    const placeholder = options.length ? 'Choose a Shopify collection' :
      loadingOptions ? 'Loading collections…' : 'No Shopify collections available';
    const control = data?.unavailable
      ? `<label class="res-field">Product list<select disabled><option>Unavailable</option></select></label>
         <div>${button('Try again', 'featured-retry', { attrs: { disabled: loading } })}</div>`
      : data && canWrite
        ? `<label class="res-field">Product list<select data-change="featured-choice" ${pending || loading || !options.length ? 'disabled' : ''}>
            ${displayed ? '' : `<option value="" disabled selected>${h(placeholder)}</option>`}
            ${options.map(({ id, title }) => `<option value="${h(id)}" ${id === selected ? 'selected' : ''}>${h(title)}</option>`).join('')}
          </select></label>`
        : data ? `<p>Product list · ${h(displayed?.title || 'No collection selected')}</p>` : '';
    const status = loading ? 'Loading product list…' : pending ? 'Saving…' : notice || (loadingOptions ? 'Loading collections…' : '');
    const items=view.products;
    const grid=items?.length ? `<div><p class="muted">${items.length} product${items.length===1?'':'s'} · Shopify order</p>
      <ol class="featured-grid">${items.map(item=>`<li>
        ${/^https?:\/\//i.test(item.imageUrl||'')?`<img src="${h(item.imageUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:'<span class="muted">No image</span>'}
        <strong>${h(item.title)}</strong><span>${h(item.price||'Price unavailable')}</span></li>`).join('')}</ol></div>`
      : view.previewError ? `<div class="ui-notice error" role="alert">${h(view.previewError)} ${button('Retry preview','featured-reload')}</div>`
      : view.reading ? '<p role="status">Loading products…</p>' : items ? '<p class="ui-notice warning">No active products in this collection.</p>' : '';
    panel.innerHTML = `${control}
      ${view.draft?`<div class="featured-changes ui-notice warning"><strong>Unsaved changes</strong>
        ${button('Discard','featured-discard',{attrs:{disabled:!!pending}})}
        ${button('Save changes','featured-save',{variant:'primary',attrs:{disabled:!!pending||!items?.length}})}</div>`:''}
      ${grid}
      ${error ? `<p role="alert" class="res-error">${h(error)}</p>${!data ? button('Try again', 'featured-retry') : ''}` : ''}
      ${reconnectRequired ? `<div class="ui-notice warning hub-guidance" role="alert">
        <div>${options.length ? 'Showing previously synced collections. ' : ''}We couldn't refresh your Shopify collections.</div>
        ${H.link('Check Shopify connection', '/brand/settings/integrations/shopify')}</div>` :
        optionsError ? `<p class="muted">${h(optionsError)} ${button('Try again', 'featured-options')}</p>` : ''}
      ${status ? `<p role="status">${h(status)}</p>` : ''}`;
    if (focus) panel.querySelector('[data-change="featured-choice"]')?.focus({ preventScroll: true });
  }

  async function loadOptions(view) {
    if (view.loadingOptions) return;
    view.loadingOptions = true;
    view.optionsError = '';
    view.reconnectRequired = false;
    draw(view, document.activeElement?.dataset?.change === 'featured-choice');
    try {
      const response = await fetch(url + '&options=collections', { cache: 'no-store' });
      const body = await response.json();
      if (body.reconnectRequired) {
        view.reconnectRequired = true;
        return;
      }
      if (!response.ok) throw new Error(body.error || 'Could not load collections.');
      if (body.connected) view.options = body.options;
    } catch (error) {
      view.optionsError = error instanceof Error ? error.message : 'Could not load collections.';
    } finally {
      view.loadingOptions = false;
      draw(view, document.activeElement?.dataset?.change === 'featured-choice');
    }
  }

  async function load(view) {
    if (view.loading || view.pending) return;
    view.loading = true;
    view.error = '';
    draw(view);
    try {
      const [response, account] = await Promise.all([
        Promise.resolve(window.takeInitialBrandRead?.(url)).then(initial => initial || fetch(url, { cache: 'no-store' })),
        H.readWorkspaceAccount(),
      ]);
      if (!response.ok) throw new Error(H.loadError('the product list'));
      view.data = await response.json();
      view.canWrite = account?.access?.canWriteConfig === true;
    } catch {
      view.error = H.loadError('the product list');
    } finally {
      view.loading = false;
      draw(view);
    }
    if (view.canWrite && view.data?.selectedId) void readProducts(view);
    if (view.canWrite && view.data?.connected) void loadOptions(view);
  }

  H.action('featured-retry', () => load(state));
  H.action('featured-options', () => loadOptions(state));
  async function readProducts(view) {
    const value=view.draft || view.data.selectedId;
    const turn=view.turn=(view.turn||0)+1;
    view.products=null;
    view.previewError='';
    view.reading=!!value;
    draw(view,!!view.draft || document.activeElement?.dataset?.change==='featured-choice');
    if(!value)return;
    try {
      const revision=view.data.revision;
      const response=await fetch(url+'&previewCollection='+encodeURIComponent(value)+
        (revision?'&revision='+encodeURIComponent(revision):''),{cache:'no-store'});
      const result=await response.json();
      if(!response.ok||!Array.isArray(result.products)) throw Error(result.error||'Could not load products.');
      if(turn===view.turn)view.products=result.products;
    }catch(error){
      if(turn===view.turn)view.previewError=error.message;
    }finally{
      if(turn===view.turn){
        view.reading=false;
        draw(view,document.activeElement?.dataset?.change==='featured-choice');
      }
    }
  }
  H.action('featured-reload',()=>readProducts(state));
  H.action('featured-discard',()=>{
    if(state.pending)return;
    state.draft=null;
    state.notice=state.error='';
    return readProducts(state);
  });
  H.action('featured-choice',el=>{
    if(!state.canWrite||state.pending||!el.value)return;
    state.draft=el.value===state.data.selectedId?null:el.value;
    state.notice=state.error='';
    return readProducts(state);
  });
  H.action('featured-save',async()=>{
    const view=state;
    const value=view.draft;
    if(!view.canWrite||!value||!view.products?.length||view.pending)return;
    view.pending = value;
    view.notice = view.error = '';
    draw(view);
    try {
      const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collectionId: value, revision: view.data.revision ?? null }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not save product list.');
      view.data = body;
      view.draft = null;
      view.notice = 'Saved.';
    } catch (error) {
      view.error = error instanceof Error ? error.message : 'Could not save product list.';
    } finally {
      view.pending = null;
      draw(view, true);
    }
  });

  H.afterRender(({ path: currentPath }) => {
    if (currentPath==='/brand/settings/preview' && H.moreDraftProducts()) return;
    if (currentPath !== path || H.channel() !== 'dtc') { state = undefined; return; }
    if (state) draw(state);
    else void load(state = {});
  });
})();
