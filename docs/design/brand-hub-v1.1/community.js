(function communityWorkspace() {
  'use strict';
  const hosted = new URL(document.baseURI).pathname === '/brand-ui-assets/';
  const H = window.Hub;
  const {h} = H;
  const base = '/brand/resources/community';
  const amazon = () => H.channel() === 'amazon' && H.amazonCommunity;
  const platforms = ['Instagram', 'TikTok', 'YouTube', 'X', 'Facebook', 'Reddit'];
  const maxRelatedProducts = 3;
  const views = ['Discovery', 'Content Library', 'Consumer Preview'];
  const previewProgressKey = 'hommio.community.dtc.preview';
  let previewProgress;
  const slugs = ['discovery', 'library', 'preview'];
  const titles = ['Community Discovery', ...views.slice(1)];
  const descriptions = [
    'Discover relevant social content for your brand with AI.',
    'Your AI-curated collection of brand-related social content.',
    'See how visible social content appears in your Hommio consumer experience.'
  ];
  const drafts = new Map();
  const pendingInputs = new Map();
  const criteriaKeys = ['keywords', 'hashtags', 'accounts'];
  const jobs = new Map();
  let error = '';
  let liveDiscovery = null;
  let liveLibraryAvailable = false;
  let liveWrite = false;
  let liveError = '';
  let undo = null;
  let undoTimer;
  let productEditor = null;
  const safeUrl = value => {
    try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; }
    catch { return ''; }
  };
  function saved() { return amazon() ? amazon().saved() : H.get('community-workspace', {}); }
  function draft() {
    const channel = H.channel();
    if (!drafts.has(channel)) {
      const source = (hosted ? liveDiscovery?.criteria : saved().criteria) || {platforms: []};
      const criteria = {...source};
      for (const key of criteriaKeys) {
        criteria[key] = [];
        for (const value of source[key] || []) addTag(criteria, key, value);
      }
      drafts.set(channel, criteria);
    }
    return drafts.get(channel);
  }
  function pending() {
    const channel = H.channel();
    if (!pendingInputs.has(channel)) pendingInputs.set(channel, {keywords: '', hashtags: '', accounts: ''});
    return pendingInputs.get(channel);
  }
  function normalizeTag(key, raw) {
    const value = raw.trim();
    if (!value) return '';
    if (key === 'keywords') return value;
    const prefix = key === 'hashtags' ? '#' : '@';
    const body = value.replace(/^[#@]+/, '').trim();
    return body ? prefix + body : '';
  }
  function inputBody(key, raw) {
    return key === 'keywords' ? raw : raw.replace(/^\s*[#@]+/, '');
  }
  function addTag(criteria, key, raw) {
    const tag = normalizeTag(key, raw);
    if (tag && !criteria[key].some(item => item.toLowerCase() === tag.toLowerCase())) criteria[key].push(tag);
  }
  function ready(criteria) {
    return criteria.platforms.length > 0 && criteriaKeys.some(key => criteria[key].length || normalizeTag(key, pending()[key]));
  }
  function criteriaWithPending() {
    const current = draft();
    const criteria = {...current};
    for (const key of criteriaKeys) {
      criteria[key] = [...current[key]];
      addTag(criteria, key, pending()[key]);
    }
    return criteria;
  }
  function persist(patch) {
    if (amazon()) return amazon().persist(patch);
    try {
      H.set('community-workspace', {...saved(), ...patch}, {requirePersistence: true});
      error = '';
      return true;
    } catch {
      error = 'Could not save changes. Your saved content is intact. Please try again.';
      return false;
    }
  }
  function rows() {
    if (amazon()) return amazon().rows();
    const source = saved().posts || H.resources('community');
    const states = saved().states || {};
    const overrides = saved().productOverrides || {};
    return source.map(row => {
      const storedIds = Object.hasOwn(overrides, row.id) ? overrides[row.id] : [row.product, ...(row.productIds || [])];
      const ids = [...new Set(storedIds.filter(Boolean))].slice(0, maxRelatedProducts);
      return {...row, product: ids[0] || '', productIds: ids,
        platform: row.platform || (row.source?.includes('Amazon') ? 'Amazon' : 'Instagram'),
        state: (states[row.id] ? states[row.id] === 'hidden' : row.status === 'Hidden') ? 'hidden' : 'visible'};
    });
  }
  function products() {
    if (amazon()) return amazon().products();
    return [...new Map([...(saved().sampleProducts || []), ...H.resources('products', {localSample: true})].map(item => [item.id, item])).values()];
  }
  function product(row) { return products().find(item => item.id === row.product); }
  function mediaUrl(value) {
    if (typeof value === 'string' && /^\.\/community-samples\/[a-z0-9-]+\.webp$/.test(value)) return value;
    return safeUrl(value);
  }
  function photo(row) { return mediaUrl(row.imageUrl) || './fieldwork-cards.webp'; }
  function button(label, action, attrs = {}, variant) { return H.button(label, action, {attrs, variant}); }
  function link(label, view) { return H.link(label, base + '/' + view); }
  function workspace(index, body, headings = titles, summaries = descriptions, className = '') {
    return '<div class="community-workspace' + className + '"><nav class="community-navigation" aria-label="Community workspaces">' +
      views.map((title, position) => '<a href="' + h(H.href(base + '/' + slugs[position])) + '" aria-current="' +
        (position === index ? 'page' : 'false') + '">' + title + '</a>').join('') +
      '</nav><header class="community-heading"><h1>' + headings[index] + '</h1><p>' + summaries[index] + '</p></header>' + body + '</div>';
  }
  function nextStep(index, enabled, action) {
    const attrs = {'aria-label': 'Next to ' + views[index]};
    return enabled
      ? H.link('Next', base + '/' + slugs[index], {variant: 'primary', attrs: {...attrs, 'data-do': action}})
      : button('Next', 'community-locked-step', {...attrs, disabled: true}, 'primary');
  }
  function stepWorkspace(index, body, actions = '') {
    const summaries = [
      'Choose platforms and search criteria for your brand.',
      'Review the published posts before opening the consumer preview.',
      descriptions[2]
    ];
    const progress = views.map((name, position) => {
      const state = position === index ? ' aria-current="step"' : position < index ? ' data-complete' : '';
      return '<li' + state + '><span class="community-step-number" aria-hidden="true">' + (position + 1) +
        '</span><span>' + name + '</span></li>';
    }).join('');
    return '<div class="community-workspace"><header class="community-heading">' +
      '<ol class="community-progress" role="list" aria-label="Community steps">' + progress + '</ol>' +
      '<h1>' + titles[index] + '</h1><p>' + summaries[index] + '</p></header>' + actions + body + '</div>';
  }
  function discoveryActive(run) {
    return ['queued', 'running'].includes(run?.status);
  }
  function libraryAvailable(data) {
    const run = data.discovery?.run;
    return !discoveryActive(run) && (run?.status === 'completed' || data.posts.length > 0);
  }
  function matchesSavedCriteria(criteria) {
    const savedCriteria = liveDiscovery?.criteria;
    return ['platforms', ...criteriaKeys].every(key =>
      JSON.stringify(criteria[key]) === JSON.stringify(savedCriteria?.[key] ?? []));
  }
  function canContinueDiscovery(criteria) {
    if (!liveLibraryAvailable || liveWrite || !matchesSavedCriteria(criteria)) return false;
    const run = liveDiscovery?.run;
    return run?.status === 'completed' || (!run && !ready(criteria));
  }
  function canStartDiscovery(criteria) {
    return Boolean(liveDiscovery) && !liveWrite && !discoveryActive(liveDiscovery.run) && ready(criteria);
  }
  function canRepeatDiscovery(criteria) {
    return !liveError && liveDiscovery?.run?.status === 'completed' &&
      matchesSavedCriteria(criteria) && canStartDiscovery(criteria);
  }
  function previewScope(revision = liveDiscovery?.revision) {
    const account = window.brandAccount;
    return JSON.stringify([account?.authUser?.id, account?.customer?.id, revision]);
  }
  function previewWasOpened() {
    const scope = previewScope();
    if (previewProgress === scope) return true;
    try { return sessionStorage.getItem(previewProgressKey) === scope; } catch { return false; }
  }
  function clearPreviewProgress() {
    if (!previewWasOpened()) return;
    previewProgress = undefined;
    try { sessionStorage.removeItem(previewProgressKey); } catch { /* In-memory state is cleared. */ }
  }
  function originalLink(url, label) {
    const target = safeUrl(url);
    return target ? '<a href="' + h(target) + '" target="_blank" rel="noopener noreferrer">' + label + ' ↗</a>' : '';
  }
  function related(row, editable = false) {
    const catalog = hosted ? [] : products();
    const items = hosted ? (row.productTitle ? [{name:row.productTitle, imageUrl:row.productImage}] : []) :
      row.productIds.map(id => catalog.find(item => item.id === id)).filter(Boolean);
    if (hosted && !items.length) return '';
    const edit = editable ? button('Edit', 'community-edit-products', {'data-id': row.id, 'aria-label': 'Edit related products for ' + row.name}) : '';
    return '<div class="community-related"><div class="community-related-header"><span>Related Product</span>' + edit + '</div>' + (items.length
      ? '<div class="community-related-products" role="list" aria-label="Related products for ' + h(row.name) + '"' + (items.length > 1 ? ' tabindex="0"' : '') + '>' + items.map(item =>
        '<div class="community-related-product" role="listitem">' + (hosted && !safeUrl(item.imageUrl) ? '' :
          '<img src="' + h(hosted ? safeUrl(item.imageUrl) : mediaUrl(item.imageUrl) || './fieldwork-cards.webp') + '" alt="">') + '<strong>' + h(item.name) + '</strong></div>').join('') + '</div>'
      : '<strong>No product matched</strong>') + '</div>';
  }
  const platformSummary = criteria => criteria.platforms.join(', ') || 'None selected';
  function discoveryPlatformPicker(criteria) {
    const choices = platforms.map(name => '<label><input type="checkbox" data-change="community-platform" data-platform="' + name + '"' +
      (criteria.platforms.includes(name) ? ' checked' : '') + '>' +
      '<img src="./platform-icons/' + name.toLowerCase() + '.svg" alt="" width="20" height="20"><span>' + name + '</span></label>').join('');
    return '<div class="community-platform-picker"><button type="button" class="btn secondary community-platform-trigger" id="community-platform-trigger"' +
      ' popovertarget="community-platform-options" aria-labelledby="community-platform-label" aria-describedby="community-platform-selection">' +
      '<span id="community-platform-label">Select platforms</span><span id="community-platform-selection">' + h(platformSummary(criteria)) + '</span>' +
      H.icon('chevron-down', 16) + '</button><div id="community-platform-options" class="community-platform-options" popover="auto" role="group" aria-label="Platforms">' +
      choices + '</div></div>';
  }
  function discovery() {
    const criteria = draft();
    const job = hosted ? null : jobs.get(H.channel());
    const fields = [
      {key: 'keywords', label: 'Keywords', prefix: '', example: 'Mosh, Protein Bar or a URL', hint: 'Add a brand, product, keyword or URL. Press Enter to add more.'},
      {key: 'hashtags', label: 'Hashtags', prefix: '#', example: 'MoshProtein', hint: 'Use hashtags such as #MoshProtein. Press Enter to add more.'},
      {key: 'accounts', label: 'Accounts', prefix: '@', example: 'mosh', hint: 'Use account handles such as @mosh. Press Enter to add more.'}
    ].map(({key, label, prefix, example, hint}) => {
      const tags = criteria[key].map((tag, position) => '<span>' + h(tag) +
        button('×', 'community-remove-tag', {'aria-label': 'Remove ' + tag, 'data-key': key, 'data-index': position}) + '</span>').join('');
      const adornment = prefix ? '<span class="community-input-prefix" aria-hidden="true">' + prefix + '</span>' : '';
      return '<div class="community-field"><label for="community-' + key + '">' + label + '</label>' +
        '<div class="community-tag-input">' + tags + '<div class="community-input-entry">' + adornment +
        '<input id="community-' + key + '" value="' + h(inputBody(key, pending()[key])) + '" data-community-tag="' + key +
        '" placeholder="' + h(example) + '" aria-describedby="community-hint-' + key + '"></div></div>' +
        '<p id="community-hint-' + key + '">' + hint + '</p></div>';
    }).join('');
    let result = '';
    if (job) {
      const steps = ['Searching content...', 'Analyzing relevance...', 'Matching products...', 'Organizing results...'];
      result = '<section class="community-result" aria-live="polite">' + (job.running
        ? '<h2>Processing sample content</h2><ol>' + steps.map((step, index) => '<li>' + (index < job.phase ? '✓ ' : index === job.phase ? '◌ ' : '· ') + step + '</li>').join('')
        : '<h2>' + (job.count ? 'Your content is ready.' : 'No relevant content found.') + '</h2><p>' + (job.sample ? 'Loaded ' + job.count + ' sample posts for preview.' : job.count ? 'Successfully discovered ' + job.count + ' relevant sample posts.' : 'Try different keywords, hashtags or accounts.') + '</p>' +
          (job.failed?.length ? '<p role="status">' + h(job.failed.join(', ')) + ' returned no sample results. Available platform results have been kept.</p>' : '') +
          (job.count ? link('View Content Library', 'library') : button('Load mockdata', 'community-load-sample'))) + '</section>';
    }
    const run = liveDiscovery?.run;
    const disabled = hosted && (!liveDiscovery || liveWrite);
    const messages = {
      queued: 'Discovery is queued.',
      running: 'Discovery is in progress.',
      completed: run?.inserted_count ? run.inserted_count + ' new posts added to Content Library.' : 'Discovery finished with no new posts.',
      failed: 'Discovery could not finish. Select Next to try again.'
    };
    const message = hosted && (liveError || (!liveDiscovery ? 'Discovery requires a database update.' : messages[run?.status]));
    const save = hosted ? button(liveWrite ? 'Saving…' : 'Save settings', 'community-save-discovery', {disabled}) : '';
    const current = hosted ? criteriaWithPending() : criteria;
    const next = hosted
      ? button('Next', 'community-next-library', {
        'aria-label': 'Next to Content Library', disabled: !canContinueDiscovery(current) && !canStartDiscovery(current)
      }, 'primary')
      : button(job?.running ? 'Discovering…' : 'Start Discovery', 'community-discover', {
        disabled: !ready(criteria) || job?.running
      }, 'primary');
    const repeat = run?.status === 'completed'
      ? button('Run again', 'community-repeat-discovery', {hidden: !canRepeatDiscovery(current)}, 'ghost')
      : '';
    const platformPicker = hosted ? discoveryPlatformPicker(criteria) : '<h2>Select Platforms</h2><div class="community-platforms">' + platforms.map(name =>
      '<button type="button" data-do="community-platform" data-platform="' + name + '" aria-pressed="' + criteria.platforms.includes(name) + '"' + (job?.running ? ' disabled' : '') + '><span class="community-platform-mark" aria-hidden="true"><img src="./platform-icons/' + name.toLowerCase() + '.svg" alt="" width="24" height="24"></span><strong>' + name + '</strong><span class="community-check" aria-hidden="true">' + (criteria.platforms.includes(name) ? '✓' : '') + '</span></button>').join('') +
      '</div>';
    return '<div class="community-discovery"><section class="community-surface"><fieldset' + (disabled ? ' disabled' : '') +
      '>' + platformPicker + '<h2 class="community-criteria-heading">Search Criteria</h2>' + fields + '</fieldset><div class="community-start">' + save + next + '</div>' +
      (message ? '<div class="community-discovery-status"><p role="' + (liveError ? 'alert' : 'status') + '">' +
        h(message) + '</p>' + repeat + '</div>' : '') +
      '</section>' + result + '</div>';
  }
  function card(row) {
    const image = hosted ? safeUrl(row.imageUrl) : photo(row);
    const media = image ? '<img src="' + h(image) + '" alt="' + h(row.name || 'Community post') + '" loading="lazy">' : '';
    const source = '<span class="community-source" role="img" aria-label="' + h(row.platform) + '" title="' + h(row.platform) + '">' + (platforms.includes(row.platform) ? '<img src="./platform-icons/' + row.platform.toLowerCase() + '.svg" alt="" aria-hidden="true" width="20" height="20">' : h(row.platform)) + '</span>';
    const action = row.state === 'hidden' ? button('恢复显示', 'community-show', {'data-id': row.id}) : button('不展示', 'community-hide', {'data-id': row.id});
    const cover = '<div class="community-card-cover"><button type="button" class="community-media' + (!media ? ' community-media-text' : '') + '" data-do="community-detail" data-id="' + h(row.id) + '" aria-label="Open content ' + h(row.name) + '">' + (media || '<strong>' + h(row.name) + '</strong>') + source + (row.video ? '<span class="community-video" aria-label="Video">▶</span>' : '') + '</button>' +
      (hosted ? '' : '<div class="community-card-actions">' + action + '</div>') + '</div>';
    return '<article class="community-card" data-community-card="' + h(row.id) + '">' + cover + '<div class="community-card-body"><div class="community-creator"><strong>' + h(row.author || 'Unknown creator') + '</strong><time>' + h(String(row.postedAt || row.updated || '').slice(0, 10)) + '</time></div><p class="community-caption">' + h(row.content || row.name) + '</p>' + related(row, !hosted) + '</div></article>';
  }
  function library(q, all = rows()) {
    if (!hosted && q.get('tab') === 'selected') {
      q.set('tab', 'all');
      history.replaceState(history.state, '', H.href(base + '/library?' + q));
    }
    const tab = !hosted && q.get('tab') === 'hidden' ? 'hidden' : 'all';
    const names = [...new Set([...platforms, ...all.map(row => row.platform)])];
    const platform = names.includes(q.get('platform')) ? q.get('platform') : '';
    const scoped = all.filter(row => tab === 'hidden' ? row.state === 'hidden' : row.state !== 'hidden');
    const visible = scoped.filter(row => !platform || row.platform === platform);
    const url = (name = platform, view = tab) => {
      const query = new URLSearchParams(q);
      if (!hosted) query.set('tab', view);
      if (name) query.set('platform', name); else query.delete('platform');
      return h(H.href(base + '/library?' + query));
    };
    const filters = [['', 'All Platforms'], ...names.map(name => [name, name])].map(([key, title]) => {
      const icon = platforms.includes(key) ? '<img src="./platform-icons/' + key.toLowerCase() + '.svg" alt="" width="18" height="18">' : '';
      return '<a href="' + url(key) + '" aria-current="' + (key === platform ? 'page' : 'false') + '">' + icon + h(title) + '</a>';
    }).join('');
    const emptyTitle = platform ? 'No ' + (tab === 'hidden' ? 'hidden content' : 'content') + ' from ' + h(platform) + ' yet.' : 'No ' + (tab === 'hidden' ? 'hidden content' : 'content') + ' yet.';
    const emptyAction = platform ? '<a href="' + url('') + '">Clear platform filter</a>' : hosted
      ? '<p>Discover a post to open the consumer preview.</p>'
      : tab === 'all' ? link('Go to Discovery', 'discovery') : '<p>Your hidden content will appear here.</p>';
    return '<div class="community-library-toolbar"><nav class="community-filters" aria-label="Content platforms">' + filters + '</nav>' +
      (tab === 'hidden' ? '<div class="community-library-management"><a href="' + url(platform, 'all') + '">All Content</a></div>' : '') + '</div>' +
      (undo?.channel === H.channel() ? '<div class="community-undo" role="status">Content hidden. ' + button('Undo', 'community-undo') + '</div>' : '') +
      (visible.length ? '<div class="community-grid">' + visible.map(row => card(row)).join('') + '</div>' : '<div class="community-empty"><h2>' + emptyTitle + '</h2>' + emptyAction + '</div>') + H.listFooter(visible.length,'post',{size:null});
  }
  function performance(row, index) {
    return {impressions: row.impressions ?? (index + 1) * 1240, clicks: row.clicks ?? (index + 1) * 112, productClicks: row.productClicks ?? (index + 1) * 32};
  }
  function analyticsMetrics(metrics) {
    return '<div class="community-metrics">' + metrics.map(([label, value]) => {
      const numeric = typeof value === 'number';
      return '<article data-community-metric><span>' + h(label) + '</span><strong' + (numeric ? '' : ' class="community-metric-status"') +
        '>' + (numeric ? value.toLocaleString('en-US') : h(value)) + '</strong></article>';
    }).join('') + '</div>';
  }
  function analyticsProducts(products) {
    const max = Math.max(1, ...products.map(item => item.clicks));
    const ranked = [...products].sort((a, b) => b.clicks - a.clicks);
    return '<section class="community-surface"><h2>Product Performance</h2>' + (ranked.map(item =>
      '<div class="community-product-bar"><span>' + h(item.title) + '</span><meter min="0" max="' + max + '" value="' + item.clicks +
      '" aria-label="' + h(item.title) + ' product clicks"></meter><strong>' + item.clicks.toLocaleString('en-US') + '</strong></div>').join('') || '<p>No product clicks this month.</p>') + '</section>';
  }
  function analytics() {
    const posts = rows();
    const visible = posts.filter(row => row.state !== 'hidden');
    const totals = posts.reduce((sum, row, index) => {
      const values = performance(row, index);
      for (const key of Object.keys(sum)) sum[key] += values[key];
      return sum;
    }, {impressions: 0, clicks: 0, productClicks: 0});
    const metrics = [['Content Collected', posts.length], ['Visible Content', visible.length], ['Published Content', visible.length], ['Impressions', totals.impressions], ['Content Clicks', totals.clicks], ['Product Clicks', totals.productClicks]];
    const productPerformance = products().map(item => ({title: item.name, clicks: posts.reduce((sum, row, index) => sum + (row.product === item.id ? performance(row, index).productClicks : 0), 0)})).filter(item => item.clicks);
    return '<p class="community-note">Current channel content inventory and sample lifetime engagement. Published reflects the currently visible sample content.</p>' + analyticsMetrics(metrics) + '<section class="community-surface"><h2>Content Performance</h2><div class="table-scroll community-table-scroll" role="region" tabindex="0" aria-label="Content performance"><table class="data-table"><thead><tr>' + ['Content', 'Platform', 'Related Product', 'Impressions', 'Clicks', 'CTR', 'Product Clicks'].map(title => '<th>' + title + '</th>').join('') + '</tr></thead><tbody>' + posts.map((row, index) => {
      const values = performance(row, index);
      return '<tr><th><img src="' + h(photo(row)) + '" alt="">' + h(row.name) + '</th><td>' + h(row.platform) + '</td><td>' + h(product(row)?.name || 'No product matched') + '</td><td>' + values.impressions.toLocaleString() + '</td><td>' + values.clicks + '</td><td>' + (values.impressions ? values.clicks / values.impressions * 100 : 0).toFixed(1) + '%</td><td>' + values.productClicks + '</td></tr>';
    }).join('') + '</tbody></table></div></section>' + analyticsProducts(productPerformance);
  }
  function liveAnalyticsReport(data) {
    const open = '<div class="community-workspace community-analytics community-live-analytics">';
    if (!data) return open + '<p role="alert">Could not read the Community report.</p>' + button('Try again', 'in-retry-analytics') + '</div>';
    if (!data.enabled) return open + '<p>Awaiting written authorization for Community.</p></div>';
    const {total, productClicks, posts, products, impressions, contentClicks} = data;
    const amazonReport = H.channel() === 'amazon';
    const metrics = [['Published & visible content', total], ['Impressions', impressions ?? 'Awaiting data source'],
      ['Content Clicks', contentClicks ?? 'Awaiting data source'], ['Product Clicks', productClicks]];
    const sources = {instagram: 'Instagram', x: 'X', product_review: 'Product review', amazon_review: 'Amazon'};
    const headings = [[amazonReport ? 'Review' : 'Content'], ['Platform'], ['Related Product'], ...(amazonReport ? [['Rating',true]] : []),
      ['Impressions',true], ['Content Clicks',true], ['CTR',true], ['Product Clicks',true]];
    const rows = posts.map(post => {
      const image = safeUrl(post.imageUrl);
      const thumbnail = image ? '<img src="' + h(image) + '" alt="" loading="lazy">' : '';
      const content = {sort:post.title,html:'<span class="community-report-content">' + thumbnail + '<span>' + h(post.title) + '</span></span>'};
      const rating = post.rating == null ? null : { value:post.rating + ' / 5', sort:post.rating };
      const ctr = post.impressions > 0 && post.contentClicks != null ? post.contentClicks / post.impressions : null;
      return [content, sources[post.source] || post.source, post.productTitle || 'No product matched', ...(amazonReport ? [rating] : []),
        post.impressions, post.contentClicks, ctr == null ? null : { value:(ctr * 100).toFixed(1) + '%', sort:ctr }, post.productClicks];
    });
    const table = posts.length ? H.analyticsTable('Content performance', headings, rows) : '<p>No visible community content yet.</p>';
    return open + '<p class="community-note">Current content inventory · Engagement this month</p>' +
      analyticsMetrics(metrics) + '<section class="community-surface"><h2>Content Performance</h2>' +
      (total > posts.length ? '<p>Showing the latest ' + h(posts.length) + ' posts and their products.</p>' : '') + table + '</section>' +
      analyticsProducts(products) + '</div>';
  }
  function updateWorkspacePresentation() {
    if (H.ctx.path.startsWith('/brand/analytics') && H.ctx.query.get('section') === 'belonging') {
      requestAnimationFrame(() => document.getElementById('analytics-belonging')?.scrollIntoView({block: 'start'}));
    }
  }
  function positionPlatformOptions() {
    const menu = document.querySelector('#community-platform-options:popover-open');
    if (!menu) return;
    const trigger = document.getElementById('community-platform-trigger');
    const {left, top, bottom, width} = trigger.getBoundingClientRect();
    const zoom = menu.currentCSSZoom || 1;
    const height = document.documentElement.clientHeight;
    const gap = 4 * zoom;
    const above = Math.max(0, top - gap);
    const below = Math.max(0, height - bottom - gap);
    menu.style.inlineSize = width / zoom + 'px';
    const opensUp = below < menu.scrollHeight * zoom && above > below;
    menu.style.maxBlockSize = (opensUp ? above : below) / zoom + 'px';
    menu.style.left = left / zoom + 'px';
    menu.style.top = opensUp ? 'auto' : (bottom + gap) / zoom + 'px';
    menu.style.bottom = opensUp ? (height - top + gap) / zoom + 'px' : 'auto';
  }
  if (hosted) {
    document.addEventListener('toggle', event => {
      if (event.target.id === 'community-platform-options') positionPlatformOptions();
    }, true);
    window.addEventListener('resize', positionPlatformOptions);
    window.addEventListener('scroll', positionPlatformOptions, {passive:true});
  }
  H.action('community-platform', el => {
    if (amazon()) return;
    const criteria = draft();
    const name = el.dataset.platform;
    criteria.platforms = criteria.platforms.includes(name) ? criteria.platforms.filter(value => value !== name) : [...criteria.platforms, name];
    if (hosted) {
      document.getElementById('community-platform-selection').textContent = platformSummary(criteria);
      updateDiscoveryActions();
      positionPlatformOptions();
      return;
    }
    persist({criteria});
    H.render();
    document.querySelector('[data-platform="' + name + '"]')?.focus();
  });
  function updateDiscoveryActions() {
    if (hosted) {
      const criteria = criteriaWithPending();
      const next = document.querySelector('[data-do="community-next-library"]');
      const repeat = document.querySelector('[data-do="community-repeat-discovery"]');
      if (next) next.disabled = !canContinueDiscovery(criteria) && !canStartDiscovery(criteria);
      if (repeat) repeat.hidden = !canRepeatDiscovery(criteria);
      return;
    }
    const start = document.querySelector('[data-do="community-discover"]');
    if (start) start.disabled = !ready(draft()) || Boolean(jobs.get(H.channel())?.running);
  }
  function updateCriteriaInput(event) {
    const input = event.target;
    const key = input.dataset?.communityTag;
    if (!criteriaKeys.includes(key)) return;
    const body = event.isComposing ? input.value : inputBody(key, input.value);
    if (body !== input.value) {
      const removed = input.value.length - body.length;
      const start = input.selectionStart;
      const end = input.selectionEnd;
      input.value = body;
      input.setSelectionRange(Math.max(0, start - removed), Math.max(0, end - removed));
    }
    pending()[key] = body;
    updateDiscoveryActions();
  }
  document.addEventListener('input', updateCriteriaInput);
  document.addEventListener('compositionend', updateCriteriaInput);
  document.addEventListener('keydown', event => {
    const key = event.target.dataset?.communityTag;
    if (!criteriaKeys.includes(key) || event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    if (!normalizeTag(key, event.target.value)) return;
    const criteria = draft();
    addTag(criteria, key, event.target.value);
    if (hosted || persist({criteria})) pending()[key] = '';
    H.render();
    document.getElementById('community-' + key)?.focus();
  });
  H.action('community-remove-tag', el => {
    const criteria = draft();
    criteria[el.dataset.key].splice(Number(el.dataset.index), 1);
    if (!hosted) persist({criteria});
    H.render();
    document.getElementById('community-' + el.dataset.key)?.focus();
  });
  if (hosted) {
    H.renderLiveCommunityAnalytics = liveAnalyticsReport;
    H.resetLiveCommunityDraft = () => {
      liveDiscovery = null;
      liveLibraryAvailable = false;
      liveError = '';
      drafts.delete('dtc');
      pendingInputs.delete('dtc');
    };
    async function writeDiscovery(action) {
      if (!liveDiscovery || liveWrite) return;
      const criteria = criteriaWithPending();
      const starting = action === 'start-discovery';
      if (starting && !canStartDiscovery(criteria)) return;
      const path = H.ctx.path;
      drafts.set('dtc', criteria);
      pendingInputs.delete('dtc');
      liveWrite = true;
      liveError = '';
      H.render();
      try {
        const saved = await H.writeLiveCommunityDiscovery({action, criteria, revision: liveDiscovery.revision});
        if (starting && saved && H.ctx.path === path) {
          history.replaceState({...history.state, communityDiscoveryNext: previewScope(saved.revision)}, '');
        }
      } catch (error) {
        if (liveDiscovery) liveError = error.message;
      } finally {
        liveWrite = false;
        if (H.ctx.path.startsWith(base)) H.render();
      }
    }
    H.action('community-save-discovery', () => writeDiscovery('save-discovery'));
    H.action('community-next-library', () => {
      if (canContinueDiscovery(criteriaWithPending())) H.go(base + '/library');
      else void writeDiscovery('start-discovery');
    });
    H.action('community-repeat-discovery', () => {
      if (canRepeatDiscovery(criteriaWithPending())) void writeDiscovery('start-discovery');
    });
    H.action('community-next-preview', () => {
      if (H.ctx.path !== base + '/library') return;
      previewProgress = previewScope();
      try { sessionStorage.setItem(previewProgressKey, previewProgress); } catch { /* Continue in this tab. */ }
      H.go(H.previewPath({mode: 'community'}));
    });
    H.renderLiveCommunity = (path, query, data, status, storefront) => {
      const index = Math.max(0, slugs.indexOf(path.slice(base.length + 1)));
      const gate = status || (!data.enabled ? '<section class="community-empty"><h2>Awaiting written authorization</h2><p>Send written authorization to Hommio to access Community.</p></section>' : '');
      if (H.channel() === 'amazon') return H.renderAmazonCommunity(index, query, data, gate, storefront, workspace);
      if (gate) return '<div class="community-workspace"><h1>Community</h1>' + gate + '</div>';
      if (data.discovery?.revision !== liveDiscovery?.revision) drafts.delete('dtc');
      liveDiscovery = data.discovery;
      if (discoveryActive(liveDiscovery?.run)) clearPreviewProgress();
      liveLibraryAvailable = libraryAvailable(data);
      const hasPosts = data.posts.length > 0;
      if (index === 2 && liveLibraryAvailable && hasPosts && previewWasOpened()) {
        queueMicrotask(() => {
          if (H.ctx.path !== path) return;
          history.replaceState(history.state, '', H.href(H.previewPath({mode: 'community'})));
          H.render();
        });
        return '';
      }
      const lastStep = liveLibraryAvailable ? 1 : 0;
      if (index > lastStep) {
        queueMicrotask(() => {
          if (H.ctx.path !== path) return;
          history.replaceState(history.state, '', H.href(base + '/' + slugs[lastStep]));
          H.render();
        });
        return '';
      }
      if (index === 0) {
        const advance = history.state?.communityDiscoveryNext;
        const sameRun = advance === previewScope();
        if (advance && (!sameRun || !discoveryActive(liveDiscovery?.run))) {
          const {communityDiscoveryNext, ...state} = history.state;
          history.replaceState(state, '');
          if (sameRun && liveDiscovery?.run?.status === 'completed' && canContinueDiscovery(criteriaWithPending())) {
            queueMicrotask(() => {
              if (H.ctx.path === path) H.go(base + '/library');
            });
          }
        }
        return stepWorkspace(index, discovery());
      }
      const back = H.link('Back', base + '/' + slugs[index - 1], {
        iconOnly: true, icon: 'arrow-left', attrs: {'aria-label': 'Back to ' + views[index - 1]}
      });
      const actions = '<div class="community-step-actions">' + back +
        (index === 1 ? nextStep(2, hasPosts, 'community-next-preview') : '') + '</div>';
      return stepWorkspace(index, library(query, data.posts), actions);
    };
    H.openLiveCommunityDetail = row => {
      if (H.channel() === 'amazon') return H.openAmazonReview(row);
      const image = safeUrl(row.imageUrl);
      H.drawer(row.name, '<div class="community-detail"><section><h3>Original Content</h3>' + (image ? '<img class="community-detail-photo" src="' + h(image) + '" alt="">' : '') +
        '<strong>' + h(row.author || 'Unknown creator') + '</strong><p>' + h(row.source) + ' · ' + h(row.postedAt?.slice(0, 10) || '') + '</p><p>' + h(row.content) +
        '</p>' + originalLink(row.url, 'Original Post Link') + '</section><section>' + related(row) + originalLink(row.productUrl, 'Product Link') + '</section></div>',
        H.ctx.query.has('detail') ? button('Back to Community', 'res-clear-detail') : '');
    };
    H.afterRender(updateWorkspacePresentation);
    return;
  }
  H.communityAnalytics = () => H.get('community-authorized', true) === false ? '' : amazon() ? amazon().analytics() :
    '<div class="community-workspace community-analytics">' + analytics() + '</div>';
  H.page(base, (path, q) => {
    if (H.get('community-authorized', true) === false) return H.head({title: 'Community'}) + H.empty('Written authorization', 'Send written authorization to Hommio to access Community.');
    if (path === base + '/analytics') {
      const query = new URLSearchParams(q);
      query.set('section', 'belonging');
      queueMicrotask(() => {
        history.replaceState(history.state, '', H.href('/brand/analytics?' + query));
        H.render();
      });
      return '';
    }
    if (amazon()) return amazon().page(path, q, {undoHtml: undo?.channel === H.channel() ? '<div class="community-undo" role="status">Review hidden. ' + button('Undo', 'community-undo') + '</div>' : ''});
    const index = Math.max(0, slugs.indexOf(path.slice(base.length + 1)));
    if(index === 2) {
      queueMicrotask(() => { if(H.ctx.path === path) H.previewCommunity(rows().filter(row => row.state !== 'hidden')); });
      return '';
    }
    return workspace(index, '<p class="community-sample">' + H.mockTag('Discovery, AI analysis, media and analytics use local sample content. All discovered posts are visible by default. Hidden posts are excluded from preview.') + ' Sample workspace</p>' + (error ? '<p role="alert">' + h(error) + '</p>' : '') + (index ? library(q) : discovery()));
  });
  H.action('community-load-sample', () => {
    if (amazon()) return;
    const image = name => './community-samples/' + name + '.webp';
    const sampleProducts = [
      {id: 'MOCK-MOSH-PEANUT', name: 'Peanut Butter Cup', imageUrl: image('peanut-cup-bar'), url: 'https://moshlife.com/products/peanut-butter-cup'},
      {id: 'MOCK-MOSH-BROWNIE', name: 'Chocolate Brownie Crunch', imageUrl: image('brownie-bar')},
      {id: 'MOCK-MOSH-BLUEBERRY', name: 'Blueberry Almond Crunch', imageUrl: image('blueberry-bar')}
    ];
    const samples = [
      {name: 'A little afternoon reset', platform: 'Instagram', author: '@mock.morningritual', image: 'peanut-cup-hero', product: sampleProducts[0].id, status: 'Visible', content: 'A quiet moment, a peanut butter cup bar, and a little fuel for the rest of the day. #MoshProtein'},
      {name: 'Chocolate in every bite', platform: 'TikTok', author: '@mock.snackbreak', image: 'brownie-hero', product: sampleProducts[1].id, video: true, content: 'The chocolate brownie crunch taste test. This is our sample afternoon snack review. #ProteinSnack'},
      {name: 'What is in my snack bag?', platform: 'YouTube', author: '@mock.everydayfuel', image: 'blueberry-hero', product: sampleProducts[2].id, status: 'Visible', video: true, content: 'Blueberry almond crunch for a busy day out. A sample look at the flavors in my snack bag.'},
      {name: 'A brighter afternoon', platform: 'X', author: '@mock.breakfastnotes', image: 'lemon-hero', content: 'A bright little break between meetings. Lemon, a warm drink, and a moment to reset.'},
      {name: 'Find your favorite flavor', platform: 'Facebook', author: '@mock.weekendclub', image: 'peanut-cup-poster', product: sampleProducts[0].id, productIds: sampleProducts.map(item => item.id), content: 'One box, a few favorites. Which MOSH flavor would you bring to a weekend picnic? #MoshProtein'},
      {name: 'Blueberry break time', platform: 'Reddit', author: '@mock.oatjournal', image: 'blueberry-bite', product: sampleProducts[2].id, content: 'A closer look at blueberry almond crunch. Sharing a sample snack idea for a busy day.'}
    ];
    const posts = samples.map((sample, index) => ({...sample, id: 'COMMUNITY-MOCK-' + (index + 1), imageUrl: image(sample.image),
      postedAt: '2026-12-0' + (index % 3 + 1) + 'T08:00:00Z', status: 'Visible',
      source: 'mockdata · ' + sample.platform, impressions: 1240 + index * 360, clicks: 112 + index * 24, productClicks: 32 + index * 8}));
    const states = {...saved().states};
    for (const row of posts) states[row.id] = 'visible';
    if (!persist({posts, sampleProducts, states})) { H.render(); return; }
    jobs.set(H.channel(), {running: false, count: posts.length, sample: true});
    H.render();
    document.querySelector('.community-result')?.scrollIntoView({block: 'center'});
  });
  H.action('community-discover', async () => {
    if (amazon()) return;
    if (jobs.get(H.channel())?.running || !ready(draft())) return;
    const criteria = structuredClone(draft());
    for (const key of criteriaKeys) addTag(criteria, key, pending()[key]);
    if (!persist({criteria})) { H.render(); return; }
    drafts.set(H.channel(), criteria);
    pendingInputs.delete(H.channel());
    const channel = H.channel();
    const job = {running: true, phase: 0};
    jobs.set(channel, job);
    for (let phase = 0; phase < 4; phase++) {
      if (H.channel() !== channel) { jobs.delete(channel); return; }
      job.phase = phase;
      if (H.ctx.path.startsWith(base)) H.render();
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (H.channel() !== channel) return;
    const failed = H.get('community-sample-unavailable-platforms', []);
    const terms = [...criteria.keywords, ...criteria.hashtags, ...criteria.accounts].map(value => value.replace(/^[#@]/, '').toLowerCase());
    const posts = H.resources('community').filter(row => {
      const platform = row.platform || (row.source?.includes('Amazon') ? 'Amazon' : 'Instagram');
      const text = [row.name, row.content, row.author, row.url, product(row)?.name].join(' ').toLowerCase();
      return criteria.platforms.includes(platform) && !failed.includes(platform) && terms.some(term => text.includes(term));
    });
    const unique = [...new Map(posts.map(row => [row.url || row.id, row])).values()];
    if (!persist({posts: unique, criteria})) { jobs.delete(channel); H.render(); return; }
    jobs.set(channel, {running: false, count: unique.length, failed: criteria.platforms.filter(name => failed.includes(name))});
    if (H.ctx.path.startsWith(base)) H.render();
  });
  function setState(id, state) {
    return persist({states: {...saved().states, [id]: state}});
  }
  H.action('community-show', el => {
    const row = rows().find(item => item.id === el.dataset.id);
    if (!row || row.state !== 'hidden') return;
    if (setState(row.id, 'visible') && undo?.id === row.id && undo.channel === H.channel()) {
      undo = null;
      clearTimeout(undoTimer);
    }
    H.render();
  });
  H.action('community-hide', async el => {
    const row = rows().find(item => item.id === el.dataset.id);
    if (!row || row.state === 'hidden') return;
    if (!setState(row.id, 'hidden')) { H.render(); return; }
    undo = {id: row.id, state: row.state, channel: H.channel()};
    clearTimeout(undoTimer);
    const exiting = el.closest('[data-community-card]');
    if (exiting && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      exiting.querySelectorAll('button').forEach(control => { control.disabled = true; });
      await exiting.animate([{opacity: 1, transform: 'scale(1)'}, {opacity: 0, transform: 'scale(.98)'}], {duration: 200, easing: 'ease-out'}).finished.catch(() => {});
    }
    H.render();
    document.querySelector('[data-do="community-undo"]')?.focus();
    undoTimer = setTimeout(() => { undo = null; if (H.ctx.path === base + '/library') H.render(); }, 6000);
  });
  H.action('community-undo', () => {
    if (!undo || undo.channel !== H.channel()) return;
    if (setState(undo.id, undo.state)) { undo = null; clearTimeout(undoTimer); }
    H.render();
  });
  const productSelectionCount = ids => ids.length + ' of ' + maxRelatedProducts + ' products selected';
  function updateProductSelection() {
    if (!productEditor) return;
    const count = document.querySelector('[data-product-count]');
    if (count) count.textContent = productSelectionCount(productEditor.ids);
    document.querySelectorAll('.community-product-option input').forEach(input => {
      input.disabled = !input.checked && productEditor.ids.length >= maxRelatedProducts;
    });
  }
  H.action('community-edit-products', el => {
    if (amazon()) return;
    const row = rows().find(item => item.id === el.dataset.id);
    if (!row) return;
    const catalog = products();
    productEditor = {id: row.id, channel: H.channel(), ids: row.productIds.filter(id => catalog.some(item => item.id === id))};
    const choices = catalog.map(item => '<label class="community-product-option" data-filter-value="' + h([item.name, item.sku, item.id].join(' ').toLowerCase()) + '">' +
      '<input type="checkbox" data-change="community-product-toggle" data-id="' + h(item.id) + '"' + (productEditor.ids.includes(item.id) ? ' checked' : '') + '>' +
      '<img src="' + h(mediaUrl(item.imageUrl) || './fieldwork-cards.webp') + '" alt=""><span><strong>' + h(item.name) + '</strong>' + (item.sku ? '<small>' + h(item.sku) + '</small>' : '') + '</span></label>').join('');
    H.dialog('Edit related products', '<div class="res-picker community-product-picker"><p>Choose up to 3 products for this post. The first selected product is the main product.</p>' +
      '<label class="community-product-search">Search products<input type="search" aria-label="Search products" placeholder="Search by name or SKU" data-input="res-filter"></label>' +
      '<p role="status" data-product-count>' + productSelectionCount(productEditor.ids) + '</p><p role="alert" hidden></p><div class="community-product-options">' + choices + '</div>' +
      '<p data-empty-filter' + (choices ? ' hidden' : '') + '>' + (catalog.length ? 'No matching products.' : 'No products available in this channel.') + '</p>' +
      (!catalog.length ? H.link('Go to Products', '/brand/resources/products') : '') + '</div>',
      '<div class="community-product-footer">' + button('Cancel', 'community-cancel-products') + button('Save changes', 'community-save-products', {}, 'primary') + '</div>');
    updateProductSelection();
    document.querySelector('.community-product-search input')?.focus();
  });
  H.action('community-product-toggle', el => {
    if (!productEditor || productEditor.channel !== H.channel()) return;
    const id = el.dataset.id;
    if (el.checked && !productEditor.ids.includes(id) && productEditor.ids.length >= maxRelatedProducts) {
      el.checked = false;
      updateProductSelection();
      return;
    }
    productEditor.ids = el.checked ? [...new Set([...productEditor.ids, id])] : productEditor.ids.filter(value => value !== id);
    updateProductSelection();
  });
  H.action('community-cancel-products', () => { productEditor = null; error = ''; H.close(); });
  H.action('community-save-products', () => {
    if (!productEditor || productEditor.channel !== H.channel() || !rows().some(row => row.id === productEditor.id)) return;
    const {id, ids} = productEditor;
    if (ids.length > maxRelatedProducts) return;
    if (!persist({productOverrides: {...saved().productOverrides, [id]: [...ids]}})) {
      const alert = document.querySelector('.community-product-picker [role="alert"]');
      if (alert) { alert.hidden = false; alert.textContent = error; }
      return;
    }
    productEditor = null;
    H.close();
    H.render();
    document.querySelector('[data-community-card="' + CSS.escape(id) + '"] [data-do="community-edit-products"]')?.focus({preventScroll: true});
  });
  H.action('community-detail', el => {
    const row = rows().find(item => item.id === el.dataset.id);
    if (!row) return;
    if (amazon()) return amazon().detail(row);
    const item = product(row);
    const original = safeUrl(row.url);
    const analysis = row.analysis || {category: 'Community story', relevance: 'Sample assessment', sentiment: 'Sample positive', summary: 'Sample content associated with this brand. Live AI analysis is awaiting integration.'};
    H.drawer(row.name, '<div class="community-detail"><section><h3>Original Content</h3><img class="community-detail-photo" src="' + h(photo(row)) + '" alt="' + h(row.name) + '"><strong>' + h(row.author) + '</strong><p>' + h(row.platform) + ' · ' + h(String(row.postedAt || row.updated || '').slice(0, 10)) + '</p><p>' + h(row.content) + '</p>' + (original ? '<a href="' + h(original) + '" target="_blank" rel="noopener">Original Post Link ↗</a>' : '') + '</section><section><h3>AI Analysis</h3><dl>' + [['Content Category', analysis.category], ['Brand Relevance', analysis.relevance], ['Product Match', item?.name || 'No product matched'], ['Sentiment', analysis.sentiment], ['AI Summary', analysis.summary]].map(([key, value]) => '<div><dt>' + key + '</dt><dd>' + h(value || 'Unavailable') + '</dd></div>').join('') + '</dl></section><section>' + related(row) + (item && safeUrl(item.url) ? '<a href="' + h(safeUrl(item.url)) + '" target="_blank" rel="noopener">Product Link ↗</a>' : '') + '</section></div>');
  });
  H.afterRender(updateWorkspacePresentation);
  if (H.ctx.path.startsWith(base) || H.ctx.path.startsWith('/brand/analytics')) H.render();
})();
