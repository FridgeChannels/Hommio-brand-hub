(() => {
  'use strict';
  if (new URL(document.baseURI).pathname !== '/brand-ui-assets/') return;
  const H = window.Hub;
  const { h, button } = H;
  const path = '/brand/settings/for-you';
  const url = '/api/admin/for-you?view=products&channel=dtc';
  const rules = {
    recommended: 'Hommio recommendations',
    price: 'Price: low to high',
    rating: 'Rating: high to low',
  };
  let state;

  H.page(path, () => H.head({ title: 'For You' }) +
    `<section class="panel" aria-labelledby="featured-products-title">
      <div class="panel-head"><h2 id="featured-products-title">More products</h2>
        ${H.link('Preview on For You', '/brand/settings/preview?section=more')}</div>
      <div id="featured-products" class="panel-body featured-products-body"></div>
    </section>`);

  function draw(view, focusSelector) {
    const panel = document.getElementById('featured-products');
    if (view !== state || !panel) return;
    const { data, draft, canWrite, busy, loading, error, notice } = view;
    const disabled = busy || loading || (draft === 'rating' && !data?.ratingAvailable);
    const controls = data?.unavailable
      ? `<div class="featured-product-actions">
          <label class="res-field">Product order<select disabled><option>Unavailable</option></select></label>
          ${button('Try again', 'featured-retry', { attrs: { disabled: loading } })}
        </div>` : data && canWrite
      ? `<div class="featured-product-actions">
          <label class="res-field">Product order<select data-change="featured-rule" ${busy || loading ? 'disabled' : ''}>
            ${Object.entries(rules).map(([value, title]) => `<option value="${value}" ${value === draft ? 'selected' : ''} ${value === 'rating' && !data.ratingAvailable ? 'disabled' : ''}>${h(title)}</option>`).join('')}
          </select></label>
          ${button('Save rule', 'featured-save', { variant: 'primary', busy, attrs: { disabled: disabled || (data.configured && draft === data.rule) } })}
        </div>` : data ? `<p>Product order · ${h(rules[data.rule])}</p>` : '';
    const ratings = !data || data.unavailable || data.ratingAvailable ? '' : data.rule === 'rating'
      ? 'Showing Hommio recommendations until ratings are available.' : 'Rating order is available once your products have enough reviews.';
    panel.innerHTML = `<p class="muted">Choose the product order for the More section below the banner.</p>
        ${controls}${ratings ? `<p class="muted">${ratings}</p>` : ''}
        ${error ? `<p role="alert" class="res-error">${h(error)}</p>${!data ? button('Try again', 'featured-retry') : ''}` : ''}
        ${loading ? '<p role="status">Loading product order…</p>' : notice ? `<p role="status">${h(notice)}</p>` : ''}`;
    if (focusSelector) panel.querySelector(focusSelector)?.focus({ preventScroll: true });
  }

  async function load(view) {
    if (view.loading || view.busy) return;
    view.loading = true;
    view.error = '';
    draw(view);
    try {
      const [response, account] = await Promise.all([
        Promise.resolve(window.takeInitialBrandRead?.(url)).then(initial => initial || fetch(url, { cache: 'no-store' })),
        H.readWorkspaceAccount(),
      ]);
      if (!response.ok) throw new Error('Could not load product order.');
      const data = await response.json();
      if (!view.data || view.draft === view.data.rule) view.draft = data.rule;
      view.data = data;
      view.canWrite = account?.access?.canWriteConfig === true;
    } catch {
      view.error = 'Could not load product order.';
    } finally {
      view.loading = false;
      draw(view);
    }
  }

  H.action('featured-retry', () => load(state));
  H.action('featured-rule', el => {
    state.draft = el.value;
    state.error = state.notice = '';
    draw(state, 'select');
  });
  H.action('featured-save', async () => {
    const view = state;
    if (!view.canWrite || view.busy || view.loading || view.data?.unavailable) return;
    view.busy = true;
    view.notice = view.error = '';
    draw(view);
    try {
      const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rule: view.draft }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not save the rule.');
      view.data = body;
      view.draft = body.rule;
      view.notice = 'Rule saved.';
    } catch (error) {
      view.error = error instanceof Error ? error.message : 'Could not save the rule.';
    } finally {
      view.busy = false;
      draw(view, view.error ? 'button[data-do="featured-save"]' : 'select');
    }
  });

  H.afterRender(({ path: currentPath }) => {
    if (currentPath !== path || H.channel() !== 'dtc') { state = undefined; return; }
    if (state) draw(state);
    else void load(state = {});
  });
})();
