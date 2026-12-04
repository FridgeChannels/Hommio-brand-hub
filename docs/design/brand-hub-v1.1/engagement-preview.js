(() => {
  const H = window.Hub;
  const { h } = H;
  const path = '/brand/magnets/preview';
  const endpoint = '/api/admin/campaigns';
  const hosted = new URL(document.baseURI).pathname === '/brand-ui-assets/';
  const contexts = new Map();
  const sample = hosted ? window.createAudienceSample(H) : null;
  let list;
  let state;
  const brandName = () => window.brandAccount?.customer?.nickname || H.previewBrand().name;

  H.previewPath = (query = {}) => {
    const params = new URLSearchParams(query);
    return path + (params.size ? '?' + params : '');
  };
  H.openExperiencePreview = (context, preserveEditor = false) => {
    const key = window.crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
    if (contexts.size >= 16) contexts.delete(contexts.keys().next().value);
    contexts.set(key, { ...context, channel: H.channel(), returnTo: context.returnTo || H.ctx.path + (H.ctx.query.size ? '?' + H.ctx.query : '') });
    H.go(H.previewPath({ context: key, ...(context.campaignId ? { id: context.campaignId } : {}) }), preserveEditor);
  };

  async function request(route, payload, signal) {
    const url = route + (route.includes('?') ? '&' : '?') + 'channel=' + H.channel();
    const initial = !payload && window.takeInitialBrandRead?.(url);
    const response = (initial && await initial) || await fetch(url, {
      credentials: 'same-origin', cache: 'no-store', signal,
      ...(payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Could not open the preview.');
    return data;
  }

  function audienceRows(campaigns, drafts) {
    const entries = [];
    for (const campaign of campaigns) {
      for (const group of campaign.audienceGroups || []) {
        entries.push({ campaign, group, status: campaign.status === 'published' ? 'Published' : campaign.status || 'Draft', kind: 'audience' });
      }
      for (const group of campaign.draft?.audienceGroups || []) {
        entries.push({ campaign, group, status: 'Draft', kind: 'draft', draft: campaign.draft });
      }
    }
    for (const draft of drafts) {
      for (const group of draft.audienceGroups || []) entries.push({ campaign: draft, group, status: 'Browser sample', kind: 'sample', draft });
    }
    return entries.map(entry => ({ ...entry, key: [entry.kind, entry.campaign.id, entry.group.id].join('/') }));
  }

  function draftContent(draft, group) {
    const banner = draft?.banner || (draft?.bannerArtwork ? { imageUrl: draft.bannerArtwork, alt: draft.bannerAlt } : null);
    const title = group?.experience?.title || banner?.title || draft?.name || '';
    const product = group?.experience?.productTitle || draft?.productTitle;
    return { banner: banner && { ...banner, title }, products: product ? [{ id: draft.productId || 'preview-product', title: product }] : [] };
  }

  function visibleAudiences(context) {
    const draft = context?.draft;
    const drafts = (draft?.audienceGroups || []).map(group => ({
      key: 'editor/' + group.id, kind: 'editor', campaign: draft, group, status: context.label || 'Draft', draft,
    }));
    return [...drafts, ...(list?.rows || [])];
  }

  const audienceName = item => item.group.name || 'Audience';
  const campaignName = item => item.campaign.name || 'Untitled campaign';
  const pickerLabel = count => count ? count + (count === 1 ? ' audience selected' : ' audiences selected') : 'Select audiences';

  function audiencePicker(rows, selection = new Set()) {
    const status = list?.error ? '<p role="alert">' + h(list.error) + '</p>' + H.button('Retry audiences', 'ep-retry-list', { variant: 'secondary' }) :
      !list?.rows ? '<p role="status">Loading audiences…</p>' : rows.length ? '' : '<p>No Audience Groups in this channel.</p>';
    return '<details class="ep-picker"><summary><span data-ep-picker-label>' + pickerLabel(selection.size) + '</span>' +
      H.icon('chevron-down', 16) + '</summary><div class="ep-picker-panel">' +
      (rows.length ? '<ul class="ep-options">' + rows.map(item =>
        '<li><label><input type="checkbox" data-change="ep-audience" data-key="' + h(item.key) + '"' +
        (selection.has(item.key) ? ' checked' : '') + '><span><strong>' + h(audienceName(item)) + '</strong><small>' +
        h(campaignName(item)) + ' · ' + h(item.status) + '</small></span></label></li>').join('') + '</ul>' : '') + status + '</div></details>';
  }

  function renderSelection() {
    const selection = state.selection;
    const label = document.querySelector('[data-ep-picker-label]');
    if (label) label.textContent = pickerLabel(selection.size);
    for (const checkbox of document.querySelectorAll('[data-change="ep-audience"]')) checkbox.checked = selection.has(checkbox.dataset.key);
    const switcher = document.querySelector('[data-ep-switcher]');
    if (!switcher) return;
    const rows = visibleAudiences(state.context).filter(item => selection.has(item.key));
    switcher.innerHTML = rows.length > 1 ? '<label class="field"><span>Preview audience</span><select data-change="ep-active">' +
      rows.map(item => '<option value="' + h(item.key) + '"' + (state.active === item.key ? ' selected' : '') + '>' +
        h(audienceName(item) + ' · ' + campaignName(item) + ' · ' + item.status) + '</option>').join('') + '</select></label>' : '';
  }

  function reorderSnapshot({ snapshot, availableDiscounts }) {
    if (!snapshot?.product || !snapshot.amazon) throw new Error('This batch has no complete Amazon consumer experience.');
    const { product, survey, amazon, discounts } = snapshot;
    const available = new Map(availableDiscounts.map(item => [item.id, item]));
    const savings = product.sellerOfferAvailable ? (discounts || []).filter(item => available.has(item.id) &&
      (item.claimCodeMode !== 'single_use' || available.get(item.id).availableCodes)) : [];
    const image = typeof product.imageUrl === 'string' && /^https:\/\//i.test(product.imageUrl) ? product.imageUrl : '';
    return '<h1>' + h(product.name) + '</h1><p>Reorder from ' + h(amazon.sellerLabel) + '</p>' +
      (image ? '<img src="' + h(image) + '" alt="">' : '') +
      (product.sellerOfferAvailable ? '' : '<p>This seller offer is unavailable.</p>') +
      savings.map(item => '<article><strong>' + h(item.benefitSummary) + '</strong><p>' + h(item.title) + '</p></article>').join('') +
      (survey ? '<h2>' + h(survey.title) + '</h2><p>' + h(survey.description) + '</p>' + survey.questions.map(question =>
        '<fieldset><legend>' + h(question.prompt) + '</legend>' + question.options.map(option => '<label><input disabled type="' +
          (question.type === 'multiple_choice' ? 'checkbox' : 'radio') + '"> ' + h(option.label) + '</label>').join('') + '</fieldset>').join('') : '');
  }

  function previewPage() {
    const query = H.ctx.query;
    const requestedContext = contexts.get(query.get('context'));
    const context = requestedContext?.channel === H.channel() ? requestedContext : null;
    const rows = visibleAudiences(context);
    const back = context?.returnTo || (query.get('mode') === 'campaign' && query.get('id') ?
      '/brand/magnets/campaigns/' + encodeURIComponent(query.get('id')) + '?step=review' :
      query.get('mode') === 'recipe' ? '/brand/resources/recipes' :
      query.get('mode') === 'community' ? '/brand/resources/community/library' : '');
    return H.head({ title: 'Preview', back: back ? H.link('Back to editor', back, { icon: 'arrow-left', iconOnly: true, variant: 'ghost' }) : '' }) +
      '<div class="ep-layout"><section class="ep-audience" aria-labelledby="ep-audience-label"><h2 id="ep-audience-label">Audience</h2>' +
      audiencePicker(rows, state?.selection) + '</section><div class="ep-result"><div data-ep-switcher></div>' +
      '<div data-ep-result aria-live="polite"></div></div></div>';
  }

  function paint(target) {
    if (!target?.isConnected || !state) return;
    const { error, result, pending, active, context } = state;
    const item = visibleAudiences(context).find(entry => entry.key === active);
    if (result) {
      const brand = result.appearance || { ...H.previewBrand(), name: brandName() };
      const note = item ? audienceName(item) + ' · ' + item.status :
        context?.label || (result.path?.endsWith('/community') ? 'Community' : 'Read-only preview');
      target.innerHTML = H.consumerPreview(brand, 'Live preview', note, null, { inline: true, ...result });
    } else {
      target.innerHTML = '<section class="panel ep-empty"><h2>Live preview</h2><p' + (error ? ' role="alert"' : ' role="status"') + '>' +
        h(error || (pending ? 'Opening preview…' : 'Choose an Audience to see its consumer experience.')) + '</p>' +
        (error && state.payload ? H.button('Try again', 'ep-retry', { variant: 'secondary' }) : '') + '</section>';
    }
  }

  async function open(payload) {
    if (!state) return;
    state.initialized = true;
    state.controller?.abort();
    const controller = new AbortController();
    const active = state;
    Object.assign(active, { controller, payload, pending: true, result: null, error: '' });
    paint(document.querySelector('[data-ep-result]'));
    try {
      let result;
      if (payload.open) result = await payload.open(controller.signal);
      else if (payload.document !== undefined) result = { document: payload.document, survey: payload.survey, appearance: payload.appearance };
      else {
        const data = await request(endpoint + '/experience-preview?view=live', { brand: brandName(), ...payload, appearance: undefined }, controller.signal);
        result = { path: data.path, origin: data.origin, appearance: payload.appearance };
      }
      if (result.document === undefined && (!result.path || !H.consumerUrl(result.path, result.origin))) {
        throw new Error('The consumer app is unavailable in this workspace.');
      }
      if (state === active && !controller.signal.aborted) active.result = result;
    } catch (error) {
      if (state === active && !controller.signal.aborted) active.error = error.message;
    } finally {
      if (state === active && !controller.signal.aborted) {
        active.pending = false;
        paint(document.querySelector('[data-ep-result]'));
      }
    }
  }

  function showAudience(item) {
    state.active = item.key;
    if (item.kind === 'audience') void open({ mode: 'audience', campaignId: item.campaign.id, groupId: item.group.id });
    else void open(H.previewDraft(draftContent(item.draft, item.group)));
  }

  function saveSelection() {
    const query = state.query;
    query.delete('audience');
    for (const key of state.selection.size ? state.selection : ['']) query.append('audience', key);
    if (state.active) query.set('active', state.active);
    else query.delete('active');
    state.route = H.href(H.previewPath(query));
    history.replaceState(history.state, '', state.route);
  }

  function clearAudience() {
    state.controller?.abort();
    Object.assign(state, { active: null, result: null, payload: null, pending: false, error: '' });
    paint(document.querySelector('[data-ep-result]'));
  }

  function start(query) {
    if (state.initialized) return;
    if (query.has('audience')) {
      if (!list?.rows) return;
      state.initialized = true;
      const keys = new Set(query.getAll('audience').filter(Boolean));
      const rows = visibleAudiences(state.context).filter(item => keys.has(item.key));
      state.selection = new Set(rows.map(item => item.key));
      const active = rows.find(item => item.key === query.get('active')) || rows[0];
      if (active) showAudience(active);
      else if (keys.size) state.error = 'These audiences are unavailable in the current channel.';
      return;
    }
    if (state.context) {
      const entry = visibleAudiences(state.context).find(item => item.kind === 'editor');
      if (entry) { state.selection.add(entry.key); showAudience(entry); }
      else void open(state.context);
      return;
    }
    if (query.has('context')) {
      Object.assign(state, { initialized: true, error: 'Reopen the preview from its source page.' });
      return;
    }
    if (query.get('mode') === 'batch' && query.get('id')) {
      if (hosted) void open({ mode: 'batch', batchId: query.get('id') });
      else void open({ document: '<p>Open this batch in the signed-in Brand Hub to preview it.</p>' });
      return;
    }
    if (query.get('mode') === 'community') { void open(hosted ? { mode: 'community' } : { document: '<p>No sample community posts are available.</p>' }); return; }
    if (query.get('mode') === 'reorder' && query.get('batch')) {
      if (H.channel() !== 'amazon') {
        Object.assign(state, { initialized: true, error: 'Choose Amazon to preview this batch.' });
        return;
      }
      const batch = query.get('batch');
      const selectedDiscountIds = query.getAll('discount');
      void open({ open: async signal => {
        const result = await request('/api/reorder/batches/' + encodeURIComponent(batch) + '/consumer-preview',
          query.has('selection') ? { selectedDiscountIds } : {}, signal);
        return { document: reorderSnapshot(result) };
      } });
      return;
    }
    if (query.get('mode') === 'recipe' && query.get('id')) {
      const id = query.get('id');
      void open({ open: async signal => {
        const { sn, recipeId, origin } = await request('/api/admin/recipes?view=published&scope=preview',
          { id, channel: H.channel(), brand: brandName() }, signal);
        if (!sn || !recipeId) throw new Error('This recipe is unavailable for preview.');
        return { path: '/p/' + encodeURIComponent(sn) + '/shopping/recipes/' + encodeURIComponent(recipeId), origin };
      } });
      return;
    }
    if (!list?.rows) return;
    state.initialized = true;
    const id = query.get('id');
    const matching = list.rows.filter(entry => !id || entry.campaign.id === id);
    const current = matching.find(entry => entry.group.id === query.get('group') && (!query.has('source') || entry.kind === query.get('source'))) ||
      (!query.has('group') ? matching[0] : null);
    if (current) { state.selection.add(current.key); showAudience(current); }
    else if (query.has('group')) state.error = 'This Audience is unavailable in the current channel.';
    else if (id) state.error = 'This campaign has no Audience Groups to preview.';
  }

  async function load() {
    const active = { channel: H.channel() };
    list = active;
    try {
      const result = hosted ? await request(endpoint + '?view=live') : { campaigns: [] };
      if (sample) await sample.ready;
      active.rows = audienceRows(result.campaigns || [], Object.values(sample?.drafts() || {}));
    } catch (error) { active.error = error.message; }
    if (list === active && H.ctx.path === path) {
      const opened = document.querySelector('.ep-picker[open]');
      const focused = opened?.contains(document.activeElement);
      H.render();
      if (opened) {
        const picker = document.querySelector('.ep-picker');
        picker.open = true;
        if (focused) picker.querySelector('summary').focus({ preventScroll: true });
      }
    }
  }

  H.previewDraft = content => {
    const image = content.banner?.imageUrl;
    if (hosted && !image?.startsWith('data:') && !image?.startsWith('blob:')) return { mode: 'draft', ...content };
    const usable = typeof image === 'string' && /^(?:https?:\/\/|data:image\/(?:png|jpe?g|webp);base64,|\/media\/)/i.test(image);
    return { document: '<h1>' + h(content.banner?.title || 'Draft preview') + '</h1>' +
      (usable ? '<img src="' + h(image) + '" alt="' + h(content.banner.alt || '') + '">' : '<p>No Banner image selected.</p>') +
      (content.products || []).map(product => '<p>' + h(product.title) + '</p>').join('') };
  };
  H.previewCommunity = posts => H.openExperiencePreview(hosted ? { mode: 'community', label: 'Community' } : {
    label: 'Community · Browser sample', returnTo: '/brand/resources/community/library',
    document: '<h1>Community</h1>' + (posts.length ? posts.map(post =>
      '<article><h2>' + h(post.name || post.title) + '</h2><p>' + h(post.content || post.body) + '</p></article>').join('') : '<p>No visible posts.</p>'),
  });

  H.page(path, previewPage);
  H.afterRender(() => {
    const target = document.querySelector('[data-ep-result]');
    if (!target) {
      state?.controller?.abort();
      state = null;
      list = null;
      return;
    }
    const route = H.href(path + (H.ctx.query.size ? '?' + H.ctx.query : ''));
    if (!state || state.route !== route) {
      state?.controller?.abort();
      const context = contexts.get(H.ctx.query.get('context'));
      state = { route, query: new URLSearchParams(H.ctx.query), selection: new Set(), context: context?.channel === H.channel() ? context : null };
    }
    if (!list || list.channel !== H.channel()) void load();
    start(H.ctx.query);
    renderSelection();
    paint(target);
    const back = state.context?.returnTo;
    const link = document.querySelector('main a[aria-label="Back to editor"]');
    if (link && back) link.href = H.href(back);
  });
  H.action('ep-audience', checkbox => {
    if (!state) return;
    const rows = visibleAudiences(state.context);
    const item = rows.find(entry => entry.key === checkbox.dataset.key);
    if (!item) return;
    if (checkbox.checked) {
      state.selection.add(item.key);
      showAudience(item);
    } else {
      state.selection.delete(item.key);
      if (state.active === item.key) {
        const next = rows.find(entry => state.selection.has(entry.key));
        if (next) showAudience(next);
        else clearAudience();
      }
    }
    renderSelection();
    saveSelection();
  });
  H.action('ep-active', select => {
    if (!state?.selection.has(select.value)) return;
    const item = visibleAudiences(state.context).find(entry => entry.key === select.value);
    if (!item) return;
    showAudience(item);
    saveSelection();
  });
  H.action('ep-retry-list', () => { void load(); H.render(); });
  H.action('ep-retry', () => { if (state?.payload) void open(state.payload); });
  document.addEventListener('keydown', event => {
    const picker = event.target.closest?.('.ep-picker[open]');
    if (event.key !== 'Escape' || !picker || event.defaultPrevented) return;
    picker.open = false;
    picker.querySelector('summary').focus();
  });
})();
