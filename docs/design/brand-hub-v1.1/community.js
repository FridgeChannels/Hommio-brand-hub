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
  const slugs = ['discovery', 'library', 'preview'];
  const titles = [H.realVoiceLabel, ...views.slice(1)];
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
  let liveWrite = false;
  let liveError = '';
  let discoveryValidationAttempted = false;
  let syncWatch;
  let editingNextRules = false;
  let undo = null;
  let undoTimer;
  let productEditor = null;
  const safeUrl = value => {
    try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; }
    catch { return ''; }
  };
  function saved() { return amazon() ? amazon().saved() : H.get('community-workspace', {}); }
  function discoveryBaseline() {
    return (editingNextRules ? liveDiscovery?.nextRules?.criteria : null) || liveDiscovery?.criteria;
  }
  function copyCriteria(source) {
    const criteria = {platforms: [...(source?.platforms || [])]};
    for (const key of criteriaKeys) {
      criteria[key] = [];
      for (const value of source?.[key] || []) addTag(criteria, key, value);
    }
    return criteria;
  }
  function draft() {
    const channel = H.channel();
    if (!drafts.has(channel)) {
      drafts.set(channel, copyCriteria(hosted ? discoveryBaseline() : saved().criteria));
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
  function workspace(index, body, headings = titles, summaries = descriptions, className = '', controls) {
    const heading=controls?H.head({title:headings[index],desc:summaries[index],...controls}):
      '<header class="community-heading"><h1>' + headings[index] + '</h1><p>' + summaries[index] + '</p></header>';
    return '<div class="community-workspace' + className + '"><nav class="community-navigation" aria-label="' + h(H.realVoiceLabel) + ' workspaces">' +
      views.map((title, position) => '<a href="' + h(H.href(base + '/' + slugs[position])) + '" aria-current="' +
        (position === index ? 'page' : 'false') + '">' + title + '</a>').join('') +
      '</nav>' + heading + body + '</div>';
  }
  function dtcWorkspace(index, body) {
    const sections = [base, base + '/library'].map((path, position) =>
      '<a href="' + h(H.href(path)) + '"' + (index === position ? ' aria-current="page"' : '') + '>' + views[position] + '</a>'
    ).join('');
    return '<div class="community-workspace community-dtc"><nav class="community-navigation" aria-label="' +
      h(H.realVoiceLabel) + ' sections">' + sections + '</nav>' + H.head({title:views[index]}) + body + '</div>';
  }
  function creator(row) {
    const name = row.authorDisplayName?.trim() || row.author?.trim() || 'Unknown creator';
    const image = safeUrl(row.authorAvatarUrl);
    const initial = Array.from(name.replace(/^@/, ''))[0] || '?';
    return '<span class="community-author"><span class="community-author-avatar" aria-hidden="true"><span>' +
      h(initial.toUpperCase()) + '</span>' + (image ? '<img src="' + h(image) + '" alt="" referrerpolicy="no-referrer">' : '') +
      '</span><strong>' + h(name) + '</strong></span>';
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
  function platformLogo(name, size) {
    return '<img src="./platform-icons/' + name.toLowerCase() + '.svg" alt="" width="' + size + '" height="' + size + '">';
  }
  function platformSummary(criteria) {
    return criteria.platforms.map(name => '<span class="community-selected-platform">' +
      (platforms.includes(name) ? platformLogo(name, 18) : '') + h(name) + '</span>').join(' ') || 'None selected';
  }
  const requiredMark = '<sup class="community-required-mark" aria-hidden="true">*</sup>';
  const platformDescription = 'community-platform-selection community-platform-requirement';
  const searchDescription = 'community-search-requirement';
  function discoveryFieldError(id, message) {
    return '<p id="' + id + '" class="community-field-error" role="alert" hidden>' + message + '</p>';
  }
  function discoveryPlatformPicker(criteria) {
    const choices = platforms.map(name => '<label><input type="checkbox" data-change="community-platform" data-platform="' + name + '"' +
      (criteria.platforms.includes(name) ? ' checked' : '') + '>' +
      platformLogo(name, 20) + '<span>' + name + '</span></label>').join('');
    return '<div class="community-platform-picker"><button type="button" class="btn secondary community-platform-trigger" id="community-platform-trigger"' +
      ' popovertarget="community-platform-options" aria-labelledby="community-platform-label" aria-describedby="' + platformDescription + '">' +
      '<span id="community-platform-label">Select platforms' + requiredMark + '</span><span id="community-platform-selection">' + platformSummary(criteria) + '</span>' +
      H.icon('chevron-down', 16) + '</button><div id="community-platform-options" class="community-platform-options" popover="auto" role="group" aria-label="Platforms">' +
      choices + '</div><span id="community-platform-requirement" class="res-sr">At least one platform is required.</span>' +
      discoveryFieldError('community-platform-error', 'Select at least one platform.') + '</div>';
  }
  function missingDiscoveryFields(criteria) {
    return {
      platforms: !criteria.platforms.length,
      search: !criteriaKeys.some(key => criteria[key].length)
    };
  }
  function showDiscoveryErrors(missing) {
    const fields = [
      ['community-platform-trigger', platformDescription, 'community-platform-selection community-platform-error', 'community-platform-error', missing.platforms],
      ['community-search-criteria', searchDescription, 'community-search-error', 'community-search-error', missing.search]
    ];
    for (const [fieldId, description, errorDescription, errorId, invalid] of fields) {
      const field = document.getElementById(fieldId);
      if (invalid) field.setAttribute('aria-invalid', 'true');
      else field.removeAttribute('aria-invalid');
      field.setAttribute('aria-describedby', invalid ? errorDescription : description);
      document.getElementById(errorId).hidden = !invalid;
    }
    document.getElementById(searchDescription).hidden = missing.search;
    for (const key of criteriaKeys) {
      document.getElementById('community-' + key).setAttribute('aria-describedby',
        'community-hint-' + key + (missing.search ? ' community-search-error' : ''));
    }
    discoveryValidationAttempted = missing.platforms || missing.search;
  }
  function discoveryChanged(criteria) {
    if (!liveDiscovery) return false;
    const saved = discoveryBaseline() || {};
    return ['platforms', ...criteriaKeys].some(key => JSON.stringify(criteria[key] || []) !== JSON.stringify(saved[key] || []));
  }
  function discoveryReadOnly() {
    return !editingNextRules && (syncWatch?.running || Boolean(liveDiscovery?.nextRules));
  }
  function discoveryWriteUnavailable() {
    return !liveDiscovery || !syncWatch?.checked || liveWrite || window.brandAccount?.access?.canWriteConfig === false;
  }
  function discoveryWriteBlocked() {
    return discoveryWriteUnavailable() || discoveryReadOnly();
  }
  function discoverySaveDisabled(criteria) {
    if (discoveryWriteBlocked()) return true;
    const missing = missingDiscoveryFields(criteria);
    return !missing.platforms && !missing.search && !discoveryChanged(criteria);
  }
  function syncTime(label, time) {
    if (!time || !Number.isFinite(Date.parse(time))) return '';
    const formatted = new Intl.DateTimeFormat('en', {
      dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Shanghai',
    }).format(new Date(time));
    return '<span>' + label + ' <time datetime="' + h(time) + '">' + h(formatted) + '</time> (UTC+8)</span>';
  }
  function scheduledDate(date) {
    return new Intl.DateTimeFormat('en', {dateStyle:'medium', timeZone:'UTC'}).format(new Date(date + 'T00:00:00Z'));
  }
  function syncContent(run) {
    if (run === undefined) return '<span>Checking sync status…</span>';
    if (run?.status === 'running') {
      return '<strong><span class="community-sync-spinner" aria-hidden="true"></span>Collecting posts…</strong>' +
        syncTime('Started', run.startedAt);
    }
    if (run?.status === 'completed') {
      const count = Number(run.insertedCount);
      const result = count ? count.toLocaleString() + (count === 1 ? ' new post' : ' new posts') : 'No new posts';
      return '<strong>Sync complete · ' + h(result) + '</strong>' + syncTime('Completed', run.finishedAt);
    }
    if (run?.status === 'failed' || run?.status === 'interrupted') {
      return '<strong class="community-sync-warning">Sync ' + run.status + '</strong>' +
        syncTime('Ended', run.finishedAt) +
        (syncTime('Last successful sync', run.lastSuccessAt) || '<span>No successful sync recorded</span>');
    }
    if (run) return '<strong>Sync status unavailable</strong>';
    const saved = liveDiscovery?.criteria;
    const searchable = saved?.platforms?.length && criteriaKeys.some(key => saved[key]?.length);
    return '<strong>' + (searchable ? 'Waiting for first sync' : 'Save a platform and at least one search criterion') + '</strong>';
  }
  function watchDiscoverySync() {
    const node = document.getElementById('community-sync-value');
    if (!node) {
      clearTimeout(syncWatch?.timer);
      syncWatch?.controller.abort();
      syncWatch = undefined;
      return;
    }
    if (syncWatch) return;
    const watch = {controller:new AbortController(), value:undefined, running:false, checked:false, timer:undefined};
    syncWatch = watch;
    async function refresh() {
      const wasRunning = watch.running;
      const firstRead = !watch.checked;
      try {
        const response = await fetch('/api/admin/community?view=discovery-status&channel=dtc', {
          credentials:'same-origin', cache:'no-store', signal:watch.controller.signal,
        });
        if (!response.ok) throw new Error('Sync status unavailable');
        watch.value = (await response.json()).syncStatus;
        watch.running = watch.value?.status === 'running';
      } catch {
        watch.value = {status:'unavailable'};
      }
      if (syncWatch !== watch) return;
      watch.checked = true;
      if (liveDiscovery?.nextRules && liveDiscovery.nextRules.revision === watch.value?.rulesRevision) {
        H.refreshLiveCommunityDiscovery();
      }
      if (firstRead || (wasRunning !== watch.running && !editingNextRules)) {
        H.render();
      } else {
        const current = document.getElementById('community-sync-value');
        const content = syncContent(watch.value);
        if (current && current.innerHTML !== content) current.innerHTML = content;
      }
      watch.timer = setTimeout(refresh, watch.running ? 4000 : 12000);
    }
    refresh();
  }
  function discovery() {
    const readOnly = hosted && discoveryReadOnly();
    const criteria = readOnly ? copyCriteria(liveDiscovery?.criteria) : draft();
    const job = hosted ? null : jobs.get(H.channel());
    const fields = [
      {key: 'keywords', label: 'Keywords', prefix: '', example: 'BrandName', hint: 'Add a brand name, product type, keyword or URL. Press Enter to add more.'},
      {key: 'hashtags', label: 'Hashtags', prefix: '#', example: 'BrandName', hint: 'Type a hashtag and press Enter to add it.'},
      {key: 'accounts', label: 'Accounts', prefix: '@', example: 'BrandHandle', hint: 'Type an account handle and press Enter to add it.'}
    ].map(({key, label, prefix, example, hint}) => {
      const tags = criteria[key].map((tag, position) => '<span>' + h(tag) +
        button('×', 'community-remove-tag', {'aria-label': 'Remove ' + tag, 'data-key': key, 'data-index': position}) + '</span>').join('');
      const adornment = prefix ? '<span class="community-input-prefix" aria-hidden="true">' + prefix + '</span>' : '';
      return '<div class="community-field"><label for="community-' + key + '">' + label + '</label>' +
        '<div class="community-tag-input">' + tags + '<div class="community-input-entry">' + adornment +
        '<input id="community-' + key + '" value="' + h(readOnly ? '' : inputBody(key, pending()[key])) + '" data-community-tag="' + key +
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
    const disabled = hosted && discoveryWriteBlocked();
    const message = hosted && (liveError || (!liveDiscovery ? 'Discovery requires a database update.' : ''));
    const submission = hosted && criteriaWithPending();
    const changed = hosted && !readOnly && discoveryChanged(submission);
    const scheduled = liveDiscovery?.nextRules;
    const tomorrow = syncWatch?.running || !scheduled;
    const save = hosted && !readOnly ? button(liveWrite ? 'Saving…' : editingNextRules ?
      (tomorrow ? 'Save tomorrow’s rules' : 'Save scheduled rules') : 'Save settings', 'community-save-discovery',
      {disabled:discoverySaveDisabled(submission)}, 'primary') : '';
    const next = hosted
      ? editingNextRules ? button('Cancel', 'community-cancel-next', {disabled:liveWrite}) :
        readOnly ? button(tomorrow ? 'Update rules for tomorrow' : 'Update scheduled rules',
          'community-edit-next', {disabled:discoveryWriteUnavailable()}) : ''
      : button(job?.running ? 'Discovering…' : 'Start Discovery', 'community-discover', {
        disabled: !ready(criteria) || job?.running
      }, 'primary');
    const platformPicker = hosted ? discoveryPlatformPicker(criteria) : '<h2>Select Platforms</h2><div class="community-platforms">' + platforms.map(name =>
      '<button type="button" data-do="community-platform" data-platform="' + name + '" aria-pressed="' + criteria.platforms.includes(name) + '"' + (job?.running ? ' disabled' : '') + '><span class="community-platform-mark" aria-hidden="true"><img src="./platform-icons/' + name.toLowerCase() + '.svg" alt="" width="24" height="24"></span><strong>' + name + '</strong><span class="community-check" aria-hidden="true">' + (criteria.platforms.includes(name) ? '✓' : '') + '</span></button>').join('') +
      '</div>';
    const sync = hosted ? '<section class="community-sync" aria-labelledby="community-sync-heading"><h2 id="community-sync-heading">Content sync</h2>' +
      '<div id="community-sync-value" role="status">' + syncContent(syncWatch?.value) + '</div></section>' : '';
    const scheduledNotice = scheduled ?
      'Scheduled for ' + h(scheduledDate(scheduled.effectiveOn)) + ' (UTC+8).' : '';
    const ruleNotice = editingNextRules ?
      (scheduledNotice || 'These changes apply to tomorrow’s sync (UTC+8).') + ' The current sync keeps its original rules.' :
      (syncWatch?.running ? 'The current sync uses these rules and they are locked. ' : '') + scheduledNotice;
    const dirtyNote = hosted ? '<p id="community-unsaved" role="status"' + (changed && !liveWrite ? '' : ' hidden') + '>Unsaved changes</p>' : '';
    const actions = '<div class="community-start">' + save + next + dirtyNote + '</div>';
    const searchFields = hosted ? '<div id="community-search-criteria" role="group" aria-labelledby="community-criteria-heading" aria-describedby="' + searchDescription + '">' +
      '<h2 class="community-criteria-heading" id="community-criteria-heading">Search Criteria' + requiredMark + '</h2>' +
      '<p id="community-search-requirement">Add at least one keyword, hashtag or account.</p>' +
      discoveryFieldError('community-search-error', 'Enter at least one keyword, hashtag or account.') + fields + '</div>' :
      '<h2 class="community-criteria-heading">Search Criteria</h2>' + fields;
    return sync + '<div class="community-discovery"><section class="community-surface">' +
      (hosted && ruleNotice ? '<p class="community-rule-note">' + ruleNotice + '</p>' : '') +
      (readOnly ? actions : '') +
      '<fieldset' + (disabled ? ' disabled' : '') + (readOnly ? ' class="community-locked-rules"' : '') + '>' +
      platformPicker + searchFields + '</fieldset>' +
      (readOnly ? '' : actions) +
      (message ? '<div class="community-discovery-status"><p role="' + (liveError ? 'alert' : 'status') + '">' +
        h(message) + '</p></div>' : '') +
      '</section>' + result + '</div>';
  }
  function card(row) {
    const image = hosted ? safeUrl(row.imageUrl) : photo(row);
    const media = image ? '<img src="' + h(image) + '" alt="' + h(row.name || 'Community post') + '" loading="lazy">' : '';
    const source = '<span class="community-source" role="img" aria-label="' + h(row.platform) + '" title="' + h(row.platform) + '">' + (platforms.includes(row.platform) ? '<img src="./platform-icons/' + row.platform.toLowerCase() + '.svg" alt="" aria-hidden="true" width="20" height="20">' : h(row.platform)) + '</span>';
    const action = row.state === 'hidden' ? button('恢复显示', 'community-show', {'data-id': row.id}) : button('不展示', 'community-hide', {'data-id': row.id});
    const cover = '<div class="community-card-cover"><button type="button" class="community-media' + (!media ? ' community-media-text' : '') + '" data-do="community-detail" data-id="' + h(row.id) + '" aria-label="Open content ' + h(row.name) + '">' + (media || '<strong>' + h(row.name) + '</strong>') + source + (row.video ? '<span class="community-video" aria-label="Video">▶</span>' : '') + '</button>' +
      (hosted ? '' : '<div class="community-card-actions">' + action + '</div>') + '</div>';
    return '<article class="community-card" data-community-card="' + h(row.id) + '">' + cover + '<div class="community-card-body"><div class="community-creator">' + (hosted ? creator(row) : '<strong>' + h(row.author || 'Unknown creator') + '</strong>') + '<time>' + h(String(row.postedAt || row.updated || '').slice(0, 10)) + '</time></div><p class="community-caption">' + h(row.content || row.name) + '</p>' + related(row, !hosted) + '</div></article>';
  }
  const postColumns = [
    ['Title', 'Title of the original post.'],
    ['Post text', 'Text from the original post.'],
    ['Platform', 'Platform that published the post.'],
    ['Posted at', 'Date the post was originally published.'],
    ['Original post', 'Link to the source post.'],
    ['Author handle', 'Account handle on the original platform.'],
    ['Author name', 'Display name of the author.'],
    ['Author avatar', 'Public profile picture of the author.'],
    ['Post image', 'Image associated with the post.'],
    ['Rating', 'Star rating, when available.'],
    ['Product title', 'Title of the linked catalog product.'],
    ['Product link', 'Link to the associated product page.'],
    ['Product image', 'Image of the linked catalog product.'],
    ['Product ID', 'Identifier of the linked catalog product.'],
    ['Post ID', 'Identifier of this published post in RealVoice.'],
  ];
  function postText(value) {
    return value == null || value === '' ? '—' : h(value);
  }
  function postImage(value, label) {
    const url = safeUrl(value);
    return url ? '<img data-community-table-image src="' + h(url) + '" alt="' + label + '" width="40" height="40" loading="lazy" referrerpolicy="no-referrer">' : '—';
  }
  function postPlatform(name) {
    if (!name) return '—';
    const icon = platforms.includes(name) ? platformLogo(name, 18) :
      name === 'Product review' ? H.icon('product', 18) : '';
    return '<span class="community-post-platform">' + icon + h(name) + '</span>';
  }
  function postRow(row) {
    const attrs = {'data-id':row.id};
    const excerpt = row.content && (row.content.length > 70 || row.content.includes('\n'));
    const text = '<p class="community-post-excerpt">' + postText(row.content) + '</p>' +
      (excerpt ? button('Read more', 'community-detail', attrs, 'ghost') : '');
    const cells = [
      row.title ? button(row.title, 'community-detail', attrs, 'ghost') : '—',
      text, postPlatform(row.platform),
      row.postedAt ? '<time datetime="' + h(row.postedAt) + '">' + h(row.postedAt.slice(0, 10)) + '</time>' : '—',
      originalLink(row.url, 'Original post') || '—',
      postText(row.author), postText(row.authorDisplayName),
      postImage(row.authorAvatarUrl, 'Author avatar'), postImage(row.imageUrl, 'Post image'),
      postText(row.rating), postText(row.productTitle), originalLink(row.productUrl, 'Product link') || '—',
      postImage(row.productImage, 'Product image'), postText(row.productId), postText(row.id),
    ];
    return '<tr>' + cells.map(cell => '<td>' + cell + '</td>').join('') + '</tr>';
  }
  function publishedPostsTable(posts) {
    return '<div class="table-scroll community-post-scroll" role="region" aria-label="Published posts" tabindex="0">' +
      '<table class="data-table community-post-table" aria-label="Published posts"><thead><tr>' +
      H.columnHeaders(postColumns) + '</tr></thead><tbody>' + posts.map(postRow).join('') + '</tbody></table></div>';
  }
  function libraryCount(count) {
    return count.toLocaleString('en-US') + (count === 1 ? ' post' : ' posts');
  }
  function dailyLibrary(posts, data) {
    const {days,day,platform,page,pageCount} = data;
    const url = ({date = day, source = platform, number = 1} = {}) => {
      const query = new URLSearchParams();
      if (date) query.set('date',date);
      if (source) query.set('platform',source);
      if (number > 1) query.set('page',number);
      return h(H.href(base + '/library' + (query.size ? '?' + query : '')));
    };
    const filters = ['', ...(data.platforms || platforms)].map(name => {
      const icon = platforms.includes(name) ? platformLogo(name, 18) : '';
      return '<a href="' + url({source:name}) + '"' + (name === platform ? ' aria-current="page"' : '') +
        '>' + icon + h(name || 'All') + '</a>';
    }).join('');
    const dates = days.map(({date,count}) => '<a href="' + url({date}) + '"' +
      (date === day ? ' aria-current="page"' : '') + '>' +
      (date === 'unknown' ? '<span>No recorded sync date</span>' :
        '<time datetime="' + h(date) + '">' + h(scheduledDate(date)) + '</time>') +
      ' <strong>' + libraryCount(count) + '</strong></a>').join('');
    const history = dates ? '<section class="community-sync-history"><header><h2>Sync history</h2>' +
      '<p>Beijing time (UTC+8)</p></header><nav class="community-sync-dates" aria-label="Sync dates">' + dates + '</nav></section>' : '';
    const heading = day ? '<h2 class="community-sync-posts">' +
      (day === 'unknown' ? 'Posts without a recorded sync date' : 'Posts from ' + h(scheduledDate(day))) + '</h2>' : '';
    const pages = pageCount > 1 ? '<nav class="community-sync-pages" aria-label="Post pages">' +
      (page > 1 ? '<a href="' + url({number:page-1}) + '">Previous page</a>' : '') +
      '<span>Page ' + page + ' of ' + pageCount + '</span>' +
      (page < pageCount ? '<a href="' + url({number:page+1}) + '">Next page</a>' : '') + '</nav>' : '';
    const empty = '<section class="community-empty"><h2>' + (day ? 'No posts for this sync date' : 'No content yet.') + '</h2>' +
      (platform ? '<a href="' + url({source:''}) + '">Clear platform filter</a>' :
        (!day ? '<p>Posts appear here after a scheduled sync.</p>' : '')) + '</section>';
    return '<div class="community-library-toolbar"><nav class="community-filters" aria-label="Content platforms">' +
      filters + '</nav><p class="community-post-count">' + libraryCount(data.total) + ' across all dates</p></div>' + history +
      heading + (posts.length ? publishedPostsTable(posts) + pages : empty);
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
    const filters = [['', hosted ? 'All' : 'All Platforms'], ...names.map(name => [name, name])].map(([key, title]) => {
      const icon = platforms.includes(key) ? platformLogo(key, 18) : '';
      return '<a href="' + url(key) + '" aria-current="' + (key === platform ? 'page' : 'false') + '">' + icon + h(title) + '</a>';
    }).join('');
    const emptyTitle = platform ? 'No ' + (tab === 'hidden' ? 'hidden content' : 'content') + ' from ' + h(platform) + ' yet.' : 'No ' + (tab === 'hidden' ? 'hidden content' : 'content') + ' yet.';
    const emptyAction = platform ? '<a href="' + url('') + '">Clear platform filter</a>' : hosted
      ? '<p>Posts appear here after a scheduled sync.</p>'
      : tab === 'all' ? link('Go to Discovery', 'discovery') : '<p>Your hidden content will appear here.</p>';
    if (hosted) {
      return '<div class="community-library-toolbar"><nav class="community-filters" aria-label="Content platforms">' +
        filters + '</nav><p class="community-post-count">' + visible.length + (visible.length === 1 ? ' post' : ' posts') + '</p></div>' +
        (visible.length ? publishedPostsTable(visible) :
          '<section class="community-empty"><h2>' + emptyTitle + '</h2>' + emptyAction + '</section>');
    }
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
    const headers = H.columnHeaders([
      ['Content','The post being measured.'],
      ['Platform','The original platform for the post.'],
      ['Related Product','The catalog product linked to the post.'],
      ['Impressions','The sample number of times shoppers saw this post.'],
      ['Clicks','The sample number of clicks on the post itself.'],
      ['CTR','Clicks on the post divided by its impressions, shown as a percentage.'],
      ['Product Clicks','The sample number of clicks from the post to its linked product.']
    ]);
    return '<p class="community-note">Current channel content inventory and sample lifetime engagement. Published reflects the currently visible sample content.</p>' + analyticsMetrics(metrics) + '<section class="community-surface"><h2>Content Performance</h2><div class="table-scroll community-table-scroll" role="region" tabindex="0" aria-label="Content performance"><table class="data-table"><thead><tr>' + headers + '</tr></thead><tbody>' + posts.map((row, index) => {
      const values = performance(row, index);
      return '<tr><th><img src="' + h(photo(row)) + '" alt="">' + h(row.name) + '</th><td>' + h(row.platform) + '</td><td>' + h(product(row)?.name || 'No product matched') + '</td><td>' + values.impressions.toLocaleString() + '</td><td>' + values.clicks + '</td><td>' + (values.impressions ? values.clicks / values.impressions * 100 : 0).toFixed(1) + '%</td><td>' + values.productClicks + '</td></tr>';
    }).join('') + '</tbody></table></div></section>' + analyticsProducts(productPerformance);
  }
  function liveAnalyticsReport(data) {
    const open = '<div class="community-workspace community-analytics community-live-analytics">';
    if (!data) return open + '<p role="alert">Could not read the ' + h(H.realVoiceLabel) + ' report.</p>' + button('Try again', 'in-retry-analytics') + '</div>';
    if (!data.enabled) return open + '<p>Awaiting written authorization for ' + h(H.realVoiceLabel) + '.</p></div>';
    const {total, productClicks, posts, products, impressions, contentClicks} = data;
    const amazonReport = H.channel() === 'amazon';
    const metrics = [['Published & visible content', total], ['Impressions', impressions ?? 'Awaiting data source'],
      ['Content Clicks', contentClicks ?? 'Awaiting data source'], ['Product Clicks', productClicks]];
    const sources = {instagram: 'Instagram', x: 'X', product_review: 'Product review', amazon_review: 'Amazon'};
    const headings = [
      [amazonReport?'Review':'Content','The title of the published post or review.'],
      ['Platform','The original platform or source of the content.'],
      ['Related Product','The catalog product associated with the content.'],
      ...(amazonReport?[['Rating','The rating the reviewer gave the item, out of five stars.',true]]:[]),
      ['Impressions','The number of recorded views of this content in the report period.',true],
      ['Content Clicks','The number of recorded clicks on the content in the report period.',true],
      ['CTR','Content clicks divided by impressions, shown as a percentage.',true],
      ['Product Clicks','The number of recorded clicks from this content to a product in the report period.',true]
    ];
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
      document.getElementById('community-platform-selection').innerHTML = platformSummary(criteria);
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
      const save = document.querySelector('[data-do="community-save-discovery"]');
      const note = document.getElementById('community-unsaved');
      if (!save || !note) return;
      const criteria = criteriaWithPending();
      save.disabled = discoverySaveDisabled(criteria);
      note.hidden = !discoveryChanged(criteria) || liveWrite;
      if (discoveryValidationAttempted) showDiscoveryErrors(missingDiscoveryFields(criteria));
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
    function resetDiscoveryEdit(next = false) {
      editingNextRules = next;
      liveError = '';
      discoveryValidationAttempted = false;
      drafts.delete('dtc');
      pendingInputs.delete('dtc');
    }
    H.resetLiveCommunityDraft = () => {
      liveDiscovery = null;
      resetDiscoveryEdit();
    };
    H.action('community-edit-next', () => {
      if (discoveryWriteUnavailable() || !discoveryReadOnly()) return;
      resetDiscoveryEdit(true);
      H.render();
      document.getElementById('community-keywords')?.focus({preventScroll:true});
    });
    H.action('community-cancel-next', () => {
      if (liveWrite) return;
      resetDiscoveryEdit();
      H.render();
      document.querySelector('[data-do="community-edit-next"]')?.focus({preventScroll:true});
    });
    async function writeDiscovery() {
      if (discoveryWriteBlocked()) return;
      const criteria = criteriaWithPending();
      const missing = missingDiscoveryFields(criteria);
      if (missing.platforms || missing.search) {
        showDiscoveryErrors(missing);
        const field = document.getElementById(missing.platforms ? 'community-platform-trigger' : 'community-keywords');
        field.focus({preventScroll:true});
        field.scrollIntoView({block:'nearest'});
        return;
      }
      drafts.set('dtc', criteria);
      pendingInputs.delete('dtc');
      liveWrite = true;
      liveError = '';
      H.render();
      try {
        const payload = editingNextRules ?
          {action:'save-next-discovery', criteria, revision:liveDiscovery.revision, nextRevision:liveDiscovery.nextRules?.revision ?? null} :
          {action:'save-discovery', criteria, revision:liveDiscovery.revision};
        await H.writeLiveCommunityDiscovery(payload);
        if (payload.action === 'save-next-discovery') resetDiscoveryEdit();
      } catch (error) {
        if (liveDiscovery) liveError = error.message;
      } finally {
        liveWrite = false;
        if (H.ctx.path.startsWith(base)) H.render();
      }
    }
    H.action('community-save-discovery', writeDiscovery);
    document.addEventListener('error', event => {
      if (!(event.target instanceof HTMLImageElement)) return;
      if (event.target.matches('.community-author-avatar img')) event.target.remove();
      else if (event.target.matches('[data-community-table-image]')) event.target.replaceWith('—');
    }, true);
    H.renderLiveCommunity = (path, query, data, status, storefront) => {
      const index = Math.max(0, slugs.indexOf(path.slice(base.length + 1)));
      const gate = status || (!data.enabled ? '<section class="community-empty"><h2>Awaiting written authorization</h2><p>Send written authorization to Hommio to access ' + h(H.realVoiceLabel) + '.</p></section>' : '');
      if (H.channel() === 'amazon') return H.renderAmazonCommunity(index, query, data, gate, storefront, workspace);
      if (gate) return dtcWorkspace(index === 2 ? 1 : index, gate);
      if (index === 2) {
        queueMicrotask(() => {
          if (H.ctx.path !== path) return;
          history.replaceState(history.state, '', H.href(base + '/library'));
          H.render();
        });
        return '';
      }
      if (index === 0) {
        if (data.discovery?.revision !== liveDiscovery?.revision) resetDiscoveryEdit();
        liveDiscovery = data.discovery;
        return dtcWorkspace(index, discovery());
      }
      return dtcWorkspace(index, data.library ? dailyLibrary(data.posts,data.library) : library(query,data.posts));
    };
    H.openLiveCommunityDetail = row => {
      if (H.channel() === 'amazon') return H.openAmazonReview(row);
      const image = safeUrl(row.imageUrl);
      H.drawer(row.name, '<div class="community-detail"><section><h3>Original Content</h3>' + (image ? '<img class="community-detail-photo" src="' + h(image) + '" alt="">' : '') +
        creator(row) + '<p>' + h(row.source) + ' · ' + h(row.postedAt?.slice(0, 10) || '') + '</p><p>' + h(row.content) +
        '</p>' + originalLink(row.url, 'Original Post Link') + '</section><section>' + related(row) + originalLink(row.productUrl, 'Product Link') + '</section></div>',
        H.ctx.query.has('detail') ? button('Back to ' + H.realVoiceLabel, 'res-clear-detail') : '');
    };
    H.afterRender(updateWorkspacePresentation);
    H.afterRender(watchDiscoverySync);
    H.afterRender(() => {
      if (discoveryValidationAttempted && document.getElementById('community-search-criteria')) {
        showDiscoveryErrors(missingDiscoveryFields(criteriaWithPending()));
      }
    });
    return;
  }
  H.communityAnalytics = () => H.get('community-authorized', true) === false ? '' : amazon() ? amazon().analytics() :
    '<div class="community-workspace community-analytics">' + analytics() + '</div>';
  H.page(base, (path, q) => {
    if (H.get('community-authorized', true) === false) return H.head({title: H.realVoiceLabel}) + H.empty('Written authorization', 'Send written authorization to Hommio to access ' + H.realVoiceLabel + '.');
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
