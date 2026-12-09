(() => {
  'use strict';
  if (new URL(document.baseURI).pathname !== '/brand-ui-assets/') return;
  const H = window.Hub;
  const { h, button } = H;
  const path = '/brand/settings/for-you';
  const url = '/api/admin/for-you?view=products&channel=dtc';
  let state;

  H.page(path, () => H.head({ title: H.moreProductsTitle() }) +
    `<section class="panel" aria-label="Product list">
      <div id="featured-products" class="panel-body featured-products-body"></div>
      <footer class="panel-body featured-products-preview">
        ${H.link('Preview on For You', '/brand/settings/preview?section=more')}
      </footer>
    </section>`);

  function draw(view, focus = false) {
    const panel = document.getElementById('featured-products');
    if (view !== state || !panel) return;
    const { data, canWrite, pending, loading, error, notice, optionsError, reconnectRequired, loadingOptions } = view;
    const selected = pending ?? data?.selectedId;
    const options = [...(view.options ?? data?.collections ?? [])].sort((a, b) => a.title.localeCompare(b.title));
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
    panel.innerHTML = `${control}
      ${error ? `<p role="alert" class="res-error">${h(error)}</p>${!data ? button('Try again', 'featured-retry') : ''}` : ''}
      ${reconnectRequired ? `<p class="muted">${options.length ? 'Showing synced collections.' : 'Shopify authorization needs to be renewed.'}
        ${H.link('Reconnect Shopify to load more collections', '/brand/settings/integrations/shopify')}</p>` :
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
      if (!response.ok) throw new Error('Could not load product list.');
      view.data = await response.json();
      view.canWrite = account?.access?.canWriteConfig === true;
    } catch {
      view.error = 'Could not load product list.';
    } finally {
      view.loading = false;
      draw(view);
    }
    if (view.canWrite && view.data?.connected) void loadOptions(view);
  }

  H.action('featured-retry', () => load(state));
  H.action('featured-options', () => loadOptions(state));
  H.action('featured-choice', async el => {
    const view = state;
    const value = el.value;
    if (!view.canWrite || view.loading || view.pending || view.data?.unavailable ||
        !value || value === view.data?.selectedId) return;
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
      view.notice = 'Saved.';
    } catch (error) {
      view.error = error instanceof Error ? error.message : 'Could not save product list.';
    } finally {
      view.pending = null;
      draw(view, true);
    }
  });

  H.afterRender(({ path: currentPath }) => {
    if (currentPath !== path || H.channel() !== 'dtc') { state = undefined; return; }
    if (state) draw(state);
    else void load(state = {});
  });
})();
