(() => {
  const H = window.Hub;
  const { h } = H;
  const path = '/brand/magnets/context-preview';
  const settingsPath = '/brand/settings/preview';
  const recipesPath = '/brand/resources/recipes';
  const endpoint = '/api/admin/campaigns';
  const hosted = new URL(document.baseURI).pathname === '/brand-ui-assets/';
  const contexts = new Map();
  let state;
  const brandName = () => hosted ? H.savedBrandName() : H.previewBrand?.()?.name || 'Brand';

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

  async function request(route, payload, signal, firstRead) {
    const url = route + (route.includes('?') ? '&' : '?') + 'channel=' + H.channel();
    const initial = firstRead || (!payload && window.takeInitialBrandRead?.(url));
    const response = (initial && await initial) || await fetch(url, {
      credentials: 'same-origin', cache: 'no-store', signal,
      ...(payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Could not open the preview.');
    return data;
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

  function previewPage(inSettings = false) {
    const query = H.ctx.query;
    const requestedContext = contexts.get(query.get('context'));
    const context = requestedContext?.channel === H.channel() ? requestedContext : null;
    const back = context?.returnTo || ({
      recipe: recipesPath,
      community: '/brand/resources/community/library',
      reorder: '/brand/magnets/batches',
    })[query.get('mode')];
    const selection = inSettings ? H.selectedRecipePreview?.() : null;
    const id = selection?.id || query.get('id');
    const fromEditor = inSettings && id && (selection ? selection.from === 'editor' : query.get('from') !== 'list');
    const backLabel = fromEditor ? 'Back to editor' : 'Back to Recipes';
    const backLink = inSettings
      ? H.link(backLabel, fromEditor ? recipesPath + '/' + encodeURIComponent(id) + '/edit' : recipesPath, {
        icon: 'arrow-left', iconOnly: true, attrs: { title: backLabel },
      })
      : back && H.backLink('Back to editor', back);
    return H.head({ title: 'Preview', back: backLink || '' }) +
      '<div data-ep-result aria-live="polite"></div>';
  }
  H.recipePreviewPage = () => previewPage(true);

  function paint(target) {
    if (!target?.isConnected || !state) return;
    const { error, result, pending, context } = state;
    if (result) {
      const brand = result.appearance || { ...H.previewBrand?.(), name: brandName() };
      const note = result.label || context?.label || (result.path?.endsWith('/community') ? 'Community' : 'Read-only preview');
      const local=result.sandboxFeed&&H.amazonEnvironment?.active();
      target.innerHTML = H.consumerPreview(brand, 'Live preview', note, null, { inline: true, ...result,
        ...(local?{controls:'<div class="panel-body">'+H.amazonEnvironment.badge+' Simulated reviews and activity</div>'}:{}) });
      if(local){
        const frame=target.querySelector('[data-community-sandbox]');
        frame.onload=async()=>{
          const store=await H.amazonEnvironment.community();
          if(!frame.isConnected)return;
          const {port1,port2}=new MessageChannel();
          port1.onmessage=({data})=>{
            if(!frame.isConnected||!H.amazonEnvironment.active()){port1.close();return;}
            let ok=false;
            try{ok=store.record(result.sandboxFeed,data);}catch{H.toast('Could not save Sandbox activity.');}
            if(data.key)port1.postMessage({key:data.key,ok});
          };
          frame.contentWindow.postMessage(result.sandboxFeed,'*',[port2]);
        };
        frame.src='/dev/amazon-sandbox/community-preview';
      }
    } else {
      target.innerHTML = '<section class="panel ep-empty"><h2>Live preview</h2><p' + (error ? ' role="alert"' : ' role="status"') + '>' +
        h(error || (pending ? 'Opening preview…' : 'Open a preview from its source page.')) + '</p>' +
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
      const local = payload.mode==='community' && H.channel()==='amazon' && H.amazonEnvironment?.active();
      const identity = hosted && !local && !payload.appearance ? H.readBrandIdentity().catch(()=>null) : null;
      let result;
      if (local) result=await (await H.amazonEnvironment.community()).preview();
      else if (payload.open) result = await payload.open(controller.signal);
      else if (payload.document !== undefined) result = { document: payload.document, survey: payload.survey, appearance: payload.appearance };
      else {
        const data = await request(endpoint + '/experience-preview?view=live', { ...payload, appearance: undefined }, controller.signal);
        result = { path: data.path, origin: data.origin, appearance: payload.appearance };
      }
      if (!result.sandboxFeed && result.document === undefined && (!result.path || !H.consumerUrl(result.path, result.origin))) {
        throw new Error('The consumer app is unavailable in this workspace.');
      }
      if (identity && !result.appearance) await identity;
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

  function start(query) {
    if (state.initialized) return;
    if (state.context) { void open(state.context); return; }
    if (query.has('context') && H.ctx.path !== settingsPath) {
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
    const id = state.recipeId || (query.get('mode') === 'recipe' && query.get('id'));
    if (id) {
      void open({ open: async signal => {
        const channel = H.channel();
        const { sn, recipeId, origin } = await request('/api/admin/recipes?view=published&scope=preview',
          { id, channel }, signal, window.takeInitialRecipePreview?.(id, channel));
        if (!sn || !recipeId) throw new Error('This recipe is unavailable for preview.');
        return { path: '/p/' + encodeURIComponent(sn) + '/shopping/recipes/' + encodeURIComponent(recipeId), origin, label: 'Saved recipe' };
      } });
      return;
    }
    state.initialized = true;
  }

  H.previewCommunity = posts => H.openExperiencePreview(hosted ? { mode: 'community', label: 'Community' } : {
    label: 'Community · Browser sample', returnTo: '/brand/resources/community/library',
    document: '<h1>Community</h1>' + (posts.length ? posts.map(post =>
      '<article><h2>' + h(post.name || post.title) + '</h2><p>' + h(post.content || post.body) + '</p></article>').join('') : '<p>No visible posts.</p>'),
  });

  H.page(path, () => previewPage());
  H.afterRender(() => {
    const target = document.querySelector('[data-ep-result]');
    if (!target) {
      state?.controller?.abort();
      state = null;
      return;
    }
    const recipeId = H.ctx.path === settingsPath ? H.selectedRecipePreview?.()?.id : null;
    const route = H.href(H.ctx.path + (H.ctx.query.size ? '?' + H.ctx.query : ''));
    if (!state || state.route !== route || state.recipeId !== recipeId) {
      state?.controller?.abort();
      const context = H.ctx.path === settingsPath ? null : contexts.get(H.ctx.query.get('context'));
      state = { route, recipeId, context: context?.channel === H.channel() ? context : null };
    }
    start(H.ctx.query);
    paint(target);
  });
  H.action('ep-retry', () => { if (state?.payload) void open(state.payload); });
  document.addEventListener('keydown', event => {
    const picker = event.target.closest?.('.ep-picker[open]');
    if (event.key !== 'Escape' || !picker || event.defaultPrevented) return;
    picker.open = false;
    picker.querySelector('summary').focus();
  });
})();
