(() => {
  const H = window.Hub;
  const endpoint = '/api/admin/component-preview';
  const protocol = 'hommio-component-preview';
  const mounted = new WeakMap();
  const consumerOrigin = () => document.querySelector('meta[name="hommio-consumer-origin"]')?.content;

  H.hasComponentPreview = () => Boolean(consumerOrigin());
  H.openComponentPreview = (module, title, config) => {
    H.dialog(title, H.componentPreview(module, config));
    H.mountComponentPreviews();
  };

  H.componentPreview = (module, { data, fallback = '', origin, appearance } = {}) =>
    '<div class="component-preview" data-component-preview="' + H.h(module) + '" data-config="' +
    H.h(JSON.stringify({ data, origin, appearance })) + '">' +
    '<div class="component-preview-stage"><iframe title="' + H.h(module + ' consumer preview') + '" ' +
    'sandbox="allow-scripts allow-forms allow-same-origin" referrerpolicy="origin" inert></iframe>' +
    '<div class="component-preview-cover" role="status"><span>Opening preview…</span> ' +
    '<button class="btn secondary" type="button" data-preview-retry hidden>Retry</button></div></div>' +
    (fallback ? '<template data-preview-fallback>' + fallback + '</template>' : '') + '</div>';

  async function api(channel, path, body, signal) {
    const url = endpoint + path + (path.includes('?') ? '&' : '?') + 'channel=' + channel;
    const response = await fetch(url, {
      credentials: 'same-origin', cache: 'no-store', signal,
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error || 'Preview request could not be completed.');
    return data;
  }

  function mount(root) {
    const module = root.dataset.componentPreview;
    const config = JSON.parse(root.dataset.config);
    const frame = root.querySelector('iframe');
    const cover = root.querySelector('.component-preview-cover');
    const retry = root.querySelector('[data-preview-retry]');
    const channel = H.channel();
    const providedOrigin = config.origin || consumerOrigin();
    const frameUrl = providedOrigin && H.consumerUrl('/for-you-preview.html?component=' + module, providedOrigin);
    const origin = frameUrl && new URL(frameUrl).origin;
    const localHosts = ['127.0.0.1', 'localhost', '[::1]'];
    const voiceEnabled = module === 'quikr' && origin && localHosts.includes(location.hostname) &&
      localHosts.includes(new URL(origin).hostname);
    if (voiceEnabled) {
      const controller = new AbortController();
      frame.allow = "microphone 'src'";
      frame.sandbox.add('allow-popups', 'allow-popups-to-escape-sandbox', 'allow-top-navigation-by-user-activation');
      async function openCard() {
        retry.hidden = true;
        cover.firstElementChild.textContent = 'Opening preview…';
        try {
          const { sn } = await api(channel, '/quikr-card', {}, controller.signal);
          if (controller.signal.aborted || !root.isConnected || H.channel() !== channel) return;
          frame.src = new URL('/p/' + encodeURIComponent(sn) + '/quikr?embed=brand-preview', origin).href;
          frame.inert = false;
          cover.hidden = true;
        } catch (error) {
          if (controller.signal.aborted) return;
          cover.firstElementChild.textContent = error.message;
          retry.hidden = false;
        }
      }
      retry.addEventListener('click', openCard, { signal: controller.signal });
      void openCard();
      return () => { controller.abort(); frame.removeAttribute('src'); };
    }
    const cardId = 'PREVIEW-HUB-' + crypto.randomUUID().toUpperCase();
    const life = new AbortController();
    let request, timer, scene, ready, shown, loadedData, appearance, generation = 0;
    let openedAt = 0;

    function live() {
      return root.isConnected && !life.signal.aborted && H.channel() === channel;
    }
    function dispose() {
      life.abort();
      request?.abort();
      clearTimeout(timer);
    }
    function send(data) {
      if (live() && frame.contentWindow) frame.contentWindow.postMessage({ protocol, version: 1, ...data }, origin);
    }
    function failure(message, unsupported = false) {
      clearTimeout(timer);
      frame.inert = true;
      cover.hidden = false;
      cover.firstElementChild.textContent = message;
      retry.hidden = false;
      const fallback = root.querySelector('template[data-preview-fallback]');
      if (!unsupported || !fallback) return;
      root.replaceWith(fallback.content.cloneNode(true));
      dispose();
    }
    function show() {
      if (scene && loadedData && ready) send({
        type: 'show', session: scene, cardId, channel, module,
        appearance, data: loadedData, voiceEnabled,
      });
    }
    function open() {
      const current = ++generation;
      request?.abort();
      request = new AbortController();
      clearTimeout(timer);
      openedAt = performance.now();
      shown = false;
      frame.inert = true;
      root.removeAttribute('data-ready');
      root.removeAttribute('data-preview-paint-ms');
      cover.hidden = false;
      retry.hidden = true;
      cover.firstElementChild.textContent = 'Opening preview…';
      if (!origin) return failure('The consumer preview is unavailable.');
      ready = false;
      loadedData = null;
      scene = crypto.randomUUID();
      frame.src = frameUrl;
      const data = module === 'survey' ? Promise.resolve(config.data) :
        api(channel, '/' + module, config.data, request.signal);
      timer = setTimeout(() => failure('This consumer build could not open the component preview.', !ready), 7000);
      const theme = api(channel, '/appearance', undefined, request.signal).then(result => result.appearance)
        .catch(() => ({ ...H.previewBrand(), ...config.appearance,
          name: window.brandAccount?.customer?.nickname || config.appearance?.name || H.previewBrand().name }));
      Promise.all([data, theme]).then(([result, brand]) => {
        if (!live() || current !== generation) return;
        loadedData = result;
        appearance = brand;
        show();
      }).catch(error => {
        if (live() && current === generation) failure(error.message);
      });
    }
    async function quikrRequest(message) {
      const view = message.view;
      if (module !== 'quikr' || !Number.isSafeInteger(message.request) ||
          !['products', 'search'].includes(view) || (view === 'search' &&
          (typeof message.question !== 'string' || !message.question.trim() || message.question.length > 500))) return;
      const current = scene;
      try {
        const data = await (view === 'search'
          ? api(channel, '/quikr', { question: message.question }, request.signal)
          : api(channel, '/quikr?view=products', undefined, request.signal));
        if (scene !== current) return;
        send({ type: 'result', session: current, request: message.request, data });
      } catch {
        if (scene === current) send({ type: 'result', session: current, request: message.request, error: true });
      }
    }
    window.addEventListener('message', event => {
      if (!live() || event.origin !== origin || event.source !== frame.contentWindow) return;
      const message = event.data;
      if (!ready && message?.type === 'hommio-for-you-ready') {
        failure('This consumer build does not have the component preview yet.', true);
        return;
      }
      if (message?.protocol !== protocol || message.version !== 1) return;
      if (message.type === 'ready') {
        ready = true;
        show();
        return;
      }
      if (message.session !== scene) return;
      if (message.type === 'painted' && !shown) {
        shown = true;
        clearTimeout(timer);
        cover.hidden = true;
        frame.inert = false;
        root.setAttribute('data-ready', '');
        root.dataset.previewPaintMs = String(Math.round(performance.now() - openedAt));
      }
      if (message.type === 'size' && module === 'banner' && Number.isFinite(message.height)) {
        frame.style.height = Math.max(240, Math.min(740, Math.ceil(message.height))) + 'px';
      }
      if (message.type === 'failed') failure('The component could not load its preview content.');
      if (message.type === 'request') void quikrRequest(message);
    }, { signal: life.signal });
    frame.addEventListener('load', () => send({ type: 'hello' }), { signal: life.signal });
    retry.addEventListener('click', open, { signal: life.signal });
    open();
    return dispose;
  }

  let active = [];
  H.mountComponentPreviews = () => {
    for (const root of active) {
      if (root.isConnected && (!root.closest('dialog') || root.closest('dialog').open)) continue;
      mounted.get(root)?.();
      mounted.delete(root);
    }
    active = [...document.querySelectorAll('main [data-component-preview], dialog[open] [data-component-preview]')];
    for (const root of active) if (!mounted.has(root)) mounted.set(root, mount(root));
  };
  H.afterRender(H.mountComponentPreviews);
  document.getElementById('overlay')?.addEventListener('close', H.mountComponentPreviews);
})();
