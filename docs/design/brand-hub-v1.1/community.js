(function communityWorkspace() {
  'use strict';
  const hosted = new URL(document.baseURI).pathname === '/brand-ui-assets/';
  const H = window.Hub;
  const {h} = H;
  const base = '/brand/resources/community';
  const libraryPath = base + '/library';
  const syncStatusUrl = '/api/admin/community?view=discovery-status&channel=dtc';
  const amazon = () => H.channel() === 'amazon' && H.amazonCommunity;
  const platforms = ['Instagram', 'TikTok', 'YouTube', 'X', 'Facebook', 'Reddit'];
  const maxRelatedProducts = 3;
  const views = ['Discovery', 'Content Library', 'Consumer Preview'];
  const slugs = ['discovery', 'library', 'preview'];
  const titles = [H.communityLabel, ...views.slice(1)];
  const descriptions = [
    'Discover relevant social content for your brand with AI.',
    'Your AI-curated collection of brand-related social content.',
    'See how visible social content appears in your Hommio consumer experience.'
  ];
  const drafts = new Map();
  const pendingInputs = new Map();
  const criteriaKeys = ['keywords', 'hashtags', 'accounts'];
  const discoveryTermRules = {
    hashtags: {pattern: /^[\p{L}\p{N}_]+$/u, message: 'Hashtags can only contain letters, numbers, and underscores.'},
    accounts: {pattern: /^[\p{L}\p{N}_.-]+$/u, message: 'Account handles can only contain letters, numbers, periods, underscores, and hyphens.'}
  };
  const checkedDiscoveryTerms = new Set();
  const jobs = new Map();
  let error = '';
  let liveDiscovery = null;
  let liveWrite = false;
  let liveError = '';
  let discoveryValidationAttempted = false;
  let syncWatch;
  let editingNextRules = false;
  let editBaseline;
  let editCycle;
  let syncRulesPending = false;
  let discoverySaved=false;
  let leaveDiscovery;
  let undo = null;
  let undoTimer;
  let productEditor = null;
  const safeUrl = value => {
    try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; }
    catch { return ''; }
  };
  function saved() { return amazon() ? amazon().saved() : H.get('community-workspace', {}); }
  function discoveryBaseline() {
    return editBaseline || liveDiscovery?.criteria;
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
    return '<div class="community-workspace' + className + '"><nav class="community-navigation" aria-label="' + h(H.communityLabel) + ' workspaces">' +
      views.map((title, position) => '<a href="' + h(H.href(base + '/' + slugs[position])) + '" aria-current="' +
        (position === index ? 'page' : 'false') + '">' + title + '</a>').join('') +
      '</nav>' + heading + body + '</div>';
  }
  function dtcWorkspace(index, body) {
    const sections = [base, base + '/library'].map((path, position) =>
      '<a href="' + h(H.href(path)) + '"' + (index === position ? ' class="tab active" aria-current="page"' : ' class="tab"') + '>' + views[position] + '</a>'
    ).join('');
    return '<div class="community-workspace community-dtc">' + H.head({title:H.communityLabel}) +
      '<nav class="tabs community-section-tabs" aria-label="' + h(H.communityLabel) + ' sections">' + sections +
      '</nav>' + body + '</div>';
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
  function invalidDiscoveryTerm(key, tags) {
    return tags.some(tag => !discoveryTermRules[key].pattern.test(tag.slice(1)));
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
    discoveryValidationAttempted = missing.platforms || missing.search;
  }
  function showDiscoveryTermErrors(criteria, submitting = false) {
    const searchError = !document.getElementById('community-search-error').hidden;
    let firstInvalid;
    for (const key of criteriaKeys) {
      const field = document.getElementById('community-' + key);
      const errorId = 'community-' + key + '-error';
      const termError = document.getElementById(errorId);
      const invalid = termError && (submitting || checkedDiscoveryTerms.has(key)) && invalidDiscoveryTerm(key, criteria[key]);
      if (termError) termError.hidden = !invalid;
      if (invalid) {
        checkedDiscoveryTerms.add(key);
        field.setAttribute('aria-invalid', 'true');
        firstInvalid ??= field;
      } else field.removeAttribute('aria-invalid');
      field.setAttribute('aria-describedby', 'community-hint-' + key +
        (searchError ? ' community-search-error' : '') + (invalid ? ' ' + errorId : ''));
    }
    return firstInvalid;
  }
  const ruleLabels = {platforms:'Platforms',keywords:'Keywords',hashtags:'Hashtags',accounts:'Accounts'};
  function ruleChanges(current, next) {
    return Object.entries(ruleLabels).flatMap(([key,label]) => {
      const before = current?.[key] || [];
      const after = next?.[key] || [];
      const without = (items, others) => items.filter(value => !others.some(other =>
        other.toLowerCase() === value.toLowerCase()));
      return [
        {key,label:label + ' added',kind:'added',values:without(after,before)},
        {key,label:label + ' removed',kind:'removed',values:without(before,after)},
      ].filter(change => change.values.length);
    });
  }
  function discoveryChanged(criteria) {
    return ruleChanges(copyCriteria(discoveryBaseline()),criteria).length > 0;
  }
  function configuredDiscovery() {
    return liveDiscovery && !Object.values(missingDiscoveryFields(copyCriteria(liveDiscovery.criteria))).some(Boolean);
  }
  function discoveryWriteUnavailable() {
    return !liveDiscovery || liveWrite || syncRulesPending || window.brandAccount?.access?.canWriteConfig === false;
  }
  function discoverySaveDisabled(criteria) {
    if (discoveryWriteUnavailable() || cycleNeedsConfirmation()) return true;
    if (!editingNextRules) return false;
    return Object.values(missingDiscoveryFields(criteria)).some(Boolean) || !discoveryChanged(criteria);
  }
  const businessDate = window.WorkspaceTime.day;
  function scheduleTime(value) {
    const time=window.WorkspaceTime;
    return '<time datetime="' + h(value) + '">' + h(time.formatDisplay(value)) + '</time>';
  }
  function scheduledDate(date) {
    return window.WorkspaceTime.format(date);
  }
  function effectiveDate(rules = liveDiscovery?.nextRules) {
    const time = syncWatch?.value?.nextDiscoveryAt;
    if (Number.isFinite(Date.parse(time)) && (!rules?.effectiveOn || rules.effectiveOn === businessDate(new Date(time)))) {
      return scheduleTime(time);
    }
    return rules?.effectiveOn ? '<time datetime="' + h(rules.effectiveOn) + '">' +
      h(scheduledDate(rules.effectiveOn)) + '</time>' : '';
  }
  function cycleDate(run = syncWatch?.value) {
    return run?.scheduledOn || (Number.isFinite(Date.parse(run?.startedAt)) ? businessDate(new Date(run.startedAt)) : '');
  }
  function cycleNeedsConfirmation() {
    return editingNextRules && Boolean(cycleDate()) && editCycle !== cycleDate();
  }
  const syncReadReasons = {
    status_setup_required: 'Daily sync status hasn’t been set up in this environment. Contact Hommio to finish setup.',
    status_access_denied: 'Hommio needs to restore access to the daily sync status service.',
    status_read_failed: 'The daily sync service couldn’t load the latest status. This page will check again automatically.',
    sign_in_required: 'Sign in again to check the daily sync status.',
    account_access_denied: 'Your account doesn’t have permission to read the daily sync status.',
    network_unavailable: 'Couldn’t reach the sync status service. This page will check again automatically.',
    invalid_status: 'The sync service returned a status this page couldn’t read. This page will check again automatically.',
  };
  const discoveryStates = {
    running:['Discovery in progress','Discovering','spinner'],
    queued:['Discovery scheduled','Scheduled','clock'],
    scheduled:['Discovery scheduled','Scheduled','clock'],
    completed:['Discovery completed','Completed','check'],
    partial:['Discovery partially completed','Partially completed','warning'],
    partially_completed:['Discovery partially completed','Partially completed','warning'],
    failed:['Discovery failed','Failed','alert'],
    interrupted:['Discovery failed','Failed','alert'],
    unavailable:['Discovery status unavailable','Status unavailable','info'],
    absent:['Not run yet','No discovery record','calendar'],
  };
  function statusLabel(status, compact = false) {
    const state = Object.hasOwn(discoveryStates,status) ? discoveryStates[status] : discoveryStates.unavailable;
    const icon = state[2] === 'spinner' ? '<span class="community-sync-spinner" aria-hidden="true"></span>' : H.icon(state[2],16);
    return '<strong class="community-status-label">' + icon + state[compact ? 1 : 0] + '</strong>';
  }
  function syncRunTime(label, value) {
    return '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>';
  }
  function syncRunDetails(run) {
    if (run?.status !== 'completed' && run?.status !== 'running') return '';
    const started = Number.isFinite(Date.parse(run.startedAt)) ? scheduleTime(run.startedAt) : '';
    if (run.status === 'running' && !started) return '';
    const finished = Number.isFinite(Date.parse(run.finishedAt)) ? scheduleTime(run.finishedAt) : '';
    return '<dl class="community-sync-window">' + syncRunTime('Started',started || 'Start time unavailable') +
      (run.status === 'completed' ? syncRunTime('Finished',finished || 'Finish time unavailable') : '') + '</dl>';
  }
  function estimatedWindow(data) {
    const at = data?.nextWindowAt;
    if (!Number.isFinite(Date.parse(at))) return '';
    const note = data.skippedCompletedDay ? ' This brand has already completed the current business day.' : '';
    return '<span>Next estimated run: ' + scheduleTime(at) + '.' + note + '</span>';
  }
  function syncContent(run) {
    if (run === undefined) return '<span>Checking discovery status…</span>';
    const reason = run?.status === 'unavailable' && (Object.hasOwn(syncReadReasons,run.reason) ?
      syncReadReasons[run.reason] : syncReadReasons.status_read_failed);
    const description = reason || (!run ? 'HOMMIO runs discovery automatically each day using your saved rules.' :
      run.status === 'interrupted' ? 'This discovery was interrupted.' :
      run.status === 'failed' ? 'The last run failed. Your rules are still saved.' : 'HOMMIO runs discovery daily.');
    const date = effectiveDate(null);
    const count = run?.insertedCount;
    const outcome = run?.status === 'completed' && Number.isInteger(count) && count >= 0
      ? '<span class="community-sync-count">' + count + (count === 1 ? ' new post' : ' new posts') + '</span>' : '';
    return '<div class="community-sync-summary">' + statusLabel(run?.status || 'absent') + outcome + '</div>' +
      (syncRunDetails(run) || '<span>' + h(description) + '</span>') +
      (date ? '<span>Next discovery: ' + date + '</span>' : run?.status === 'unavailable' ? '' : estimatedWindow(syncWatch));
  }
  function resultsLink() {
    const date = cycleDate();
    const url = libraryPath + (date ? '?date=' + encodeURIComponent(date) : '');
    return '<a class="btn ghost community-view-results" href="' + h(H.href(url)) +
      '">View results ' + H.icon('arrow-right',16) + '</a>';
  }
  function editNotice() {
    const date = effectiveDate();
    const warning = cycleNeedsConfirmation() ?
      '<div class="community-cycle-notice" role="status"><strong>A new discovery cycle has started.</strong>' +
      '<p>Your changes will apply to the following discovery.</p>' +
      button('Confirm new cycle','community-confirm-cycle',{disabled:syncRulesPending || liveWrite}) + '</div>' : '';
    const timing = date ? 'Changes take effect on ' + date + '.' : 'Changes take effect when the next discovery starts.';
    return '<p class="community-rule-note community-discovery-note">' + timing + '</p>' + warning;
  }
  function updateDiscoveryStatus() {
    const current = document.getElementById('community-sync-value');
    if (current) {
      const content = syncContent(syncWatch?.value);
      if (current.innerHTML !== content) current.innerHTML = content;
    }
    const results = document.querySelector('.community-view-results');
    if (results) {
      const date = cycleDate();
      results.href = H.href(libraryPath + (date ? '?date=' + encodeURIComponent(date) : ''));
    }
    const edit = document.querySelector('[data-do="community-edit-next"]');
    if (edit) edit.disabled = discoveryWriteUnavailable();
    const notice = document.getElementById('community-edit-notice');
    if (notice) {
      const content = editNotice();
      if (notice.innerHTML !== content) notice.innerHTML = content;
      updateDiscoveryActions();
    }
  }
  function watchDiscoverySync() {
    if (!document.querySelector('[data-community-discovery]') && !document.querySelector('[data-community-discovery-loading]')) {
      clearTimeout(syncWatch?.timer);
      syncWatch?.controller.abort();
      syncWatch = undefined;
      return;
    }
    if (syncWatch) return;
    const watch = {controller:new AbortController(), value:undefined, timer:undefined};
    syncWatch = watch;
    async function refresh() {
      try {
        const initial = await window.takeInitialBrandRead?.(syncStatusUrl);
        const response = initial || await fetch(syncStatusUrl, {
          credentials:'same-origin', cache:'no-store', signal:watch.controller.signal,
        });
        const result = await response.json().catch(() => null);
        const run = result?.syncStatus;
        watch.nextWindowAt = result?.nextWindowAt;
        watch.skippedCompletedDay = result?.skippedCompletedDay;
        if (!response.ok) {
          const reason = ({401:'sign_in_required',403:'account_access_denied'})[response.status] || result?.reason;
          watch.value = {status:'unavailable', reason};
        } else {
          watch.value = run === null || Object.hasOwn(discoveryStates,run?.status) ? run :
            {status:'unavailable', reason:'invalid_status'};
        }
      } catch {
        watch.value = {status:'unavailable', reason:'network_unavailable'};
      }
      if (syncWatch !== watch) return;
      const revision = watch.value?.rulesRevision;
      if (liveDiscovery && Number.isInteger(revision) && revision > liveDiscovery.revision) {
        syncRulesPending = true;
        H.refreshLiveCommunityDiscovery();
      }
      updateDiscoveryStatus();
      watch.timer = setTimeout(refresh, watch.value?.status === 'running' ? 4000 : 12000);
    }
    refresh();
  }
  function discovery() {
    const configured = hosted && configuredDiscovery();
    const sync = configured ? '<section class="community-sync" aria-label="Discovery status">' +
      '<div id="community-sync-value" role="status">' + syncContent(syncWatch?.value) + '</div>' +
      (editingNextRules || discoverySaved ? '' : resultsLink()) + '</section>' : '';
    const message = hosted && (liveError || (!liveDiscovery ? 'Discovery rules unavailable.' : ''));
    const feedback = message ? '<p class="community-discovery-status" role="alert">' + h(message) + '</p>' : '';
    const surface = '<div class="community-discovery"' + (hosted ? ' data-community-discovery' : '') + '>' + sync;
    if (configured && !editingNextRules) {
      const savedRules = liveDiscovery.nextRules;
      const active = copyCriteria(liveDiscovery.criteria);
      const changes = savedRules ? ruleChanges(active,copyCriteria(savedRules.criteria)) : [];
      const upcoming = changes.length ? '<section class="community-upcoming" aria-labelledby="community-upcoming-title">' +
        '<h2 id="community-upcoming-title">Upcoming changes</h2><p class="community-rule-note">Effective ' +
        (effectiveDate(savedRules) || 'when the next discovery starts') + '</p>' +
        ruleFields(changes) + '</section>' : '';
      const next=discoverySaved?H.guide('Your preferences are saved. HOMMIO will automatically discover matching content every day.',link('Open Content Library','library'),'success'):'';
      return next + surface + '<section class="community-discovery-summary" aria-labelledby="community-discovery-summary-title">' +
        '<header class="community-section-heading"><h2 id="community-discovery-summary-title">Discovery rules</h2>' +
        button('Change Rules','community-edit-next',{disabled:discoveryWriteUnavailable()},'secondary') + '</header>' +
        recordedRules(active) + '<p class="community-rule-note community-lock-note community-discovery-note">' + H.icon('lock',16) +
        'Your current rules carry over automatically. Saved changes take effect when the next discovery starts.</p></section>' +
        upcoming + feedback + '</div>';
    }
    if (hosted && !liveDiscovery) return surface + feedback + '</div>';
    const criteria = draft();
    const job = hosted ? null : jobs.get(H.channel());
    const fields = [
      {key: 'keywords', label: 'Keywords', prefix: '', example: 'BrandName', hint: 'Add a brand name, product type, keyword or URL. Press Enter to add more.'},
      {key: 'hashtags', label: 'Hashtags', prefix: '#', example: 'BrandName', hint: 'Type a hashtag and press Enter to add it.'},
      {key: 'accounts', label: 'Accounts', prefix: '@', example: 'BrandHandle', hint: 'Type an account handle and press Enter to add it.'}
    ].map(({key, label, prefix, example, hint}) => {
      const tags = criteria[key].map((tag, position) => '<span>' + h(tag) +
        button('×', 'community-remove-tag', {'aria-label': 'Remove ' + tag, 'data-key': key, 'data-index': position}) + '</span>').join('');
      const adornment = prefix ? '<span class="community-input-prefix" aria-hidden="true">' + prefix + '</span>' : '';
      const termError = hosted && discoveryTermRules[key] ?
        discoveryFieldError('community-' + key + '-error', discoveryTermRules[key].message) : '';
      return '<div class="community-field"><label for="community-' + key + '">' + label + '</label>' +
        '<div class="community-tag-input">' + tags + '<div class="community-input-entry">' + adornment +
        '<input id="community-' + key + '" value="' + h(inputBody(key, pending()[key])) + '" data-community-tag="' + key +
        '" placeholder="' + h(example) + '" aria-describedby="community-hint-' + key + '"></div></div>' +
        termError + '<p id="community-hint-' + key + '">' + hint + '</p></div>';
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
    const disabled = hosted && discoveryWriteUnavailable();
    const submission = hosted && criteriaWithPending();
    const changed = hosted && discoveryChanged(submission);
    const save = hosted ? button(liveWrite ? 'Saving…' : editingNextRules ? 'Save changes' : 'Save settings', 'community-save-discovery',
      {disabled:discoverySaveDisabled(submission)}, 'primary') : '';
    const next = hosted
      ? editingNextRules ? button('Cancel', 'community-cancel-next', {disabled:liveWrite}, 'ghost') : ''
      : button(job?.running ? 'Discovering…' : 'Start Discovery', 'community-discover', {
        disabled: !ready(criteria) || job?.running
      }, 'primary');
    const platformPicker = hosted ? discoveryPlatformPicker(criteria) : '<h2>Select Platforms</h2><div class="community-platforms">' + platforms.map(name =>
      '<button type="button" data-do="community-platform" data-platform="' + name + '" aria-pressed="' + criteria.platforms.includes(name) + '"' + (job?.running ? ' disabled' : '') + '><span class="community-platform-mark" aria-hidden="true"><img src="./platform-icons/' + name.toLowerCase() + '.svg" alt="" width="24" height="24"></span><strong>' + name + '</strong><span class="community-check" aria-hidden="true">' + (criteria.platforms.includes(name) ? '✓' : '') + '</span></button>').join('') +
      '</div>';
    const dirtyNote = hosted ? '<p id="community-unsaved" class="res-sr" role="status"' + (changed && !liveWrite ? '' : ' hidden') + '>Unsaved changes</p>' : '';
    const actions = '<div class="community-start">' + next + save + dirtyNote + '</div>';
    const searchFields = hosted ? '<div id="community-search-criteria" role="group" aria-labelledby="community-criteria-heading" aria-describedby="' + searchDescription + '">' +
      '<h2 class="community-criteria-heading" id="community-criteria-heading">Search Criteria' + requiredMark + '</h2>' +
      '<p id="community-search-requirement">Add at least one keyword, hashtag or account.</p>' +
      discoveryFieldError('community-search-error', 'Enter at least one keyword, hashtag or account.') + fields + '</div>' :
      '<h2 class="community-criteria-heading">Search Criteria</h2>' + fields;
    const formHeading = editingNextRules ? '<h2>Edit next discovery rules</h2><div id="community-edit-notice">' + editNotice() + '</div>' :
      hosted&&!disabled ? H.guide('Choose where to look, then add a keyword, hashtag or account to find relevant posts.',
        button('Choose platforms','community-choose-platforms')) : '';
    return surface + '<section class="community-surface">' + formHeading +
      '<fieldset' + (disabled ? ' disabled' : '') + '>' + platformPicker + searchFields + '</fieldset>' + actions + feedback +
      '</section>' + result + '</div>';
  }
  function card(row) {
    const image = hosted ? safeUrl(row.imageUrl) : photo(row);
    const media = image ? '<img src="' + h(image) + '" alt="' + h(row.name || 'Community post') + '" loading="lazy">' : '';
    const source = '<span class="community-source" role="img" aria-label="' + h(row.platform) + '" title="' + h(row.platform) + '">' + (platforms.includes(row.platform) ? '<img src="./platform-icons/' + row.platform.toLowerCase() + '.svg" alt="" aria-hidden="true" width="20" height="20">' : h(row.platform)) + '</span>';
    const action = row.state === 'hidden' ? button('恢复显示', 'community-show', {'data-id': row.id}) : button('不展示', 'community-hide', {'data-id': row.id});
    const cover = '<div class="community-card-cover"><button type="button" class="community-media' + (!media ? ' community-media-text' : '') + '" data-do="community-detail" data-id="' + h(row.id) + '" aria-label="Open content ' + h(row.name) + '">' + (media || '<strong>' + h(row.name) + '</strong>') + source + (row.video ? '<span class="community-video" aria-label="Video">▶</span>' : '') + '</button>' +
      (hosted ? '' : '<div class="community-card-actions">' + action + '</div>') + '</div>';
    return '<article class="community-card" data-community-card="' + h(row.id) + '">' + cover + '<div class="community-card-body"><div class="community-creator">' + (hosted ? creator(row) : '<strong>' + h(row.author || 'Unknown creator') + '</strong>') + '<time>' + h(window.WorkspaceTime.displayDay(row.postedAt || row.updated)) + '</time></div><p class="community-caption">' + h(row.content || row.name) + '</p>' + related(row, !hosted) + '</div></article>';
  }
  function postPlatform(name) {
    if (!name) return '—';
    const icon = platforms.includes(name) ? platformLogo(name, 18) :
      name === 'Product review' ? H.icon('product', 18) : '';
    return '<span class="community-post-platform">' + icon + h(name) + '</span>';
  }
  function publishedDate(value) {
    return Number.isFinite(Date.parse(value)) ? '<time datetime="' + h(value) + '">' +
      h(scheduledDate(window.WorkspaceTime.displayDay(value))) + '</time>' : '';
  }
  function postRow(row) {
    const content = button(row.title?.trim() || row.name, 'community-detail', {'data-id':row.id}, 'ghost') +
      (row.content ? '<p class="community-post-excerpt">' + h(row.content) + '</p>' : '') +
      (row.author ? '<small>' + h(row.author) + '</small>' : '');
    return '<tr data-post-id="' + h(row.id) + '"><td>' + content + '</td><td>' + postPlatform(row.platform) +
      '</td><td>' + (publishedDate(row.postedAt) || '—') + '</td></tr>';
  }
  function publishedPostsTable(posts) {
    return '<div class="table-scroll community-post-scroll"><table class="data-table community-post-table" aria-label="Discovered posts">' +
      '<thead><tr><th scope="col">Content</th><th scope="col">Platform</th><th scope="col">Published</th></tr></thead>' +
      '<tbody>' + posts.map(postRow).join('') + '</tbody></table></div>';
  }
  function libraryCount(count) {
    return count.toLocaleString('en-US') + (count === 1 ? ' post' : ' posts');
  }
  function ruleFields(fields) {
    return '<dl class="community-rule-fields">' + fields.filter(({values}) => values?.length).map(({key,label,kind,values}) =>
      '<div><dt>' + label + '</dt><dd><ul role="list">' + values.map(value => {
        const icon = key === 'platforms' && platforms.includes(value) ? platformLogo(value,16) : '';
        const sign = kind ? '<span aria-hidden="true">' + (kind === 'added' ? '+' : '−') + '</span>' : '';
        return '<li' + (kind ? ' class="community-rule-' + kind + '"' : '') + '>' + sign + icon + h(value) + '</li>';
      }).join('') + '</ul></dd></div>').join('') + '</dl>';
  }
  function recordedRules(criteria) {
    return criteria ? ruleFields(Object.entries(ruleLabels).map(([key,label]) => ({key,label,values:criteria[key]}))) :
      '<p>Discovery rules unavailable</p>';
  }
  const ruleNouns = {platforms:'platform',keywords:'keyword',hashtags:'hashtag',accounts:'account'};
  let rulesOpen = true;
  function dailyRules(runs) {
    if (!runs.length) return '';
    const totals = Object.keys(ruleLabels).flatMap(key => {
      const count = new Set(runs.flatMap(run => run.criteria?.[key] || [])).size;
      return count ? [count + ' ' + ruleNouns[key] + (count > 1 ? 's' : '')] : [];
    });
    const body = runs.length === 1 ? recordedRules(runs[0].criteria) : runs.map((run,index) =>
      '<section class="community-recorded-run"><h3>Run ' + (runs.length - index) + ' · ' +
      statusLabel(run.status,true) + '</h3>' + recordedRules(run.criteria) + '</section>').join('');
    return '<section class="community-daily-rules"><h2><button type="button" class="btn ghost community-rules-toggle" ' +
      'data-do="community-toggle-rules" aria-controls="community-day-rules" aria-expanded="' + rulesOpen + '">' +
      '<span>Discovery rules</span><span class="community-rule-totals"' + (rulesOpen || !totals.length ? ' hidden' : '') +
      '> · ' + totals.join(' · ') + '</span>' + H.icon('chevron-down',16) + '</button></h2>' +
      '<div id="community-day-rules"' + (rulesOpen ? '' : ' hidden') + '>' + body + '</div></section>';
  }
  H.action('community-toggle-rules', el => {
    rulesOpen = !rulesOpen;
    el.setAttribute('aria-expanded',rulesOpen);
    el.querySelector('.community-rule-totals').hidden = rulesOpen || el.querySelector('.community-rule-totals').textContent === ' · ';
    document.getElementById('community-day-rules').hidden = !rulesOpen;
  });
  function changeCalendarDay(date, offset) {
    const day = new Date(date + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() + offset);
    return day.toISOString().slice(0,10);
  }
  function libraryUrl(date, platform = '', page = 1) {
    const query = new URLSearchParams({date});
    if (platform) query.set('platform',platform);
    if (page > 1) query.set('page',page);
    return libraryPath + '?' + query;
  }
  let restoreLibraryFocus = '';
  function chooseDay(date, source) {
    restoreLibraryFocus = source.id;
    H.go(libraryUrl(date));
  }
  H.action('community-select-date', el => chooseDay(el.dataset.date,el));
  H.action('community-select-platform', el => {
    restoreLibraryFocus = el.id;
    H.go(libraryUrl(el.dataset.date,el.value));
  });
  // Native date inputs emit change for valid intermediate digits. Keep the same
  // element (and active date segment) until the keyboard edit is committed.
  let editingDate;
  let typedDigits = 0;
  function commitLibraryDate(field, restoreFocus) {
    editingDate = undefined;
    if (!field.validity.valid || !field.value || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(field.value)) {
      field.value = field.defaultValue;
      return;
    }
    if (field.value === field.defaultValue) return;
    if (restoreFocus) chooseDay(field.value,field);
    else H.go(libraryUrl(field.value));
  }
  document.addEventListener('keydown', event => {
    const field = event.target;
    if (field.id !== 'community-sync-date') return;
    // Chromium tabs to its internal picker before leaving a fully typed date.
    if (event.key === 'Tab' && field === editingDate && typedDigits === 8) {
      commitLibraryDate(field,false);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      commitLibraryDate(field,true);
    } else if (event.key === 'Escape') {
      editingDate = undefined;
      field.value = field.defaultValue;
    } else if (event.altKey && event.key === 'ArrowDown') {
      editingDate = undefined;
    } else if (/^(\d|Backspace|Delete|ArrowUp|ArrowDown)$/.test(event.key)) {
      typedDigits = /^\d$/.test(event.key) ? (editingDate === field ? typedDigits + 1 : 1) : 0;
      editingDate = field;
    }
  });
  document.addEventListener('pointerdown', event => {
    if (event.target.id === 'community-sync-date') editingDate = undefined;
  });
  document.addEventListener('change', event => {
    const field = event.target;
    if (field.id === 'community-sync-date' && field !== editingDate) commitLibraryDate(field,true);
  });
  document.addEventListener('focusout', event => {
    if (event.target === editingDate) commitLibraryDate(event.target,false);
  });
  H.afterRender(() => {
    if (!restoreLibraryFocus) return;
    if (H.ctx.path === libraryPath) {
      const target = document.getElementById(restoreLibraryFocus);
      if (target && !target.disabled) target.focus({preventScroll:true});
      else document.getElementById('community-sync-date')?.focus({preventScroll:true});
      if (document.querySelector('.community-library-skeleton')) return;
    }
    restoreLibraryFocus = '';
  });
  function datePicker(day, today, status, hasUndated = false) {
    const date = day === 'unknown' ? today : day;
    const iconButton = (id,label,icon,target,disabled) => '<button type="button" id="' + id +
      '" class="icon-btn" aria-label="' + label + '" data-do="community-select-date" data-date="' +
      h(target) + '"' + (disabled ? ' disabled' : '') + '>' + H.icon(icon,16) + '</button>';
    return '<div class="community-library-date"><div class="community-date-controls">' +
      iconButton('community-date-prev','Previous day','arrow-left',changeCalendarDay(date,-1),false) +
      '<input type="date" id="community-sync-date" aria-label="Discovery date" max="' + h(today) +
      '" value="' + h(day === 'unknown' ? '' : day) + '" required>' +
      iconButton('community-date-next','Next day','arrow-right',changeCalendarDay(date,1),date >= today) +
      (day === today ? '' : button('Today','community-select-date',{id:'community-date-today','data-date':today},'ghost')) +
      (hasUndated && day !== 'unknown' ? '<a href="' + h(H.href(libraryUrl('unknown'))) + '">No recorded sync date</a>' : '') +
      '</div><div id="community-day-status" role="status">' + (status ? statusLabel(status,true) : '') + '</div></div>';
  }
  function libraryState(title, description, icon, action = '') {
    return '<section class="community-library-state">' + H.icon(icon,20) + '<h2>' + title +
      '</h2><p>' + description + '</p>' + action + '</section>';
  }
  function libraryLoading(query, failed) {
    const today = businessDate(new Date());
    const requested = query.get('date');
    const day = requested === 'unknown' || (/^\d{4}-\d{2}-\d{2}$/.test(requested) &&
      Number.isFinite(Date.parse(requested)) && requested <= today) ? requested : today;
    const body = failed ? libraryState('Couldn’t load posts','Try again.','alert',
      button('Try again','res-community-retry',{},'secondary')) :
      '<div class="community-library-skeleton" role="status"><span class="res-sr">Loading content…</span>' +
      '<i class="qk-skeleton"></i><i class="qk-skeleton"></i><i class="qk-skeleton"></i></div>';
    return datePicker(day,today,failed ? 'unavailable' : '') + body;
  }
  function dailyLibrary(posts, data) {
    const {days = [],day,platform,page,pageCount,runs = [],today = businessDate(new Date())} = data;
    const status = runs[0]?.status || 'absent';
    const url = (source = platform, number = 1) => h(H.href(libraryUrl(day,source,number)));
    const picker = datePicker(day,today,status,days.some(item => item.date === 'unknown'));
    const estimate = data.configured === false ? '' : estimatedWindow(data);
    if (day !== 'unknown' && !runs.length) {
      if (data.configured === false) return picker + libraryState('Save discovery rules',
        'Choose platforms and search criteria to join daily discovery.', 'calendar', link('Set up discovery','discovery'));
      return picker + libraryState('No discovery record',
        'No run was recorded for this date. HOMMIO checks your saved rules daily.','calendar',estimate);
    }
    const options = ['', ...(data.platforms || [])].map(name =>
      '<option value="' + h(name) + '"' + (name === platform ? ' selected' : '') + '>' + h(name || 'All') + '</option>').join('');
    const filter = '<label class="community-post-filter">Platform<select id="community-post-platform" ' +
      'data-change="community-select-platform" data-date="' + h(day) + '">' + options + '</select></label>';
    const heading = '<header class="community-sync-posts"><h2>' + (day === 'unknown' ? 'Posts without a recorded discovery date' : 'Discovered posts') +
      '</h2><div class="community-post-controls"><p id="community-day-count" role="status">' + libraryCount(data.count) +
      '</p>' + filter + '</div></header>';
    const hint = status === 'running' ? '<p class="community-updating-hint">New content updates automatically.</p>' : '';
    const pages = pageCount > 1 ? '<nav class="community-sync-pages" aria-label="Post pages">' +
      (page > 1 ? '<a href="' + url(platform,page-1) + '">Previous page</a>' : '') +
      '<span>Page ' + page + ' of ' + pageCount + '</span>' +
      (page < pageCount ? '<a href="' + url(platform,page+1) + '">Next page</a>' : '') + '</nav>' : '';
    const empty = status === 'failed' || status === 'interrupted'
      ? libraryState('Discovery failed','This run did not finish. HOMMIO will check your saved rules again automatically.','alert',estimate)
      : platform ? libraryState('No posts from this platform','Try selecting another platform.','search') :
      (status === 'running' || status === 'queued' || status === 'scheduled') ? libraryState('No posts discovered yet',
        'New matching content will appear here automatically.','search') :
        libraryState('No matching posts found','No matching posts are visible for this date.','search',estimate);
    return picker + '<div id="community-library-body">' + dailyRules(runs) + '<section>' + heading + hint +
      (posts.length ? publishedPostsTable(posts) : empty) + pages + '</section></div>';
  }
  function patchDailyLibrary(posts, data) {
    const workspace = document.querySelector('.community-dtc');
    const picker = workspace?.querySelector('.community-library-date');
    if (!picker) return;
    const template = document.createElement('template');
    template.innerHTML = dailyLibrary(posts,data);
    const nextPicker = template.content.querySelector('.community-library-date');
    const replace = (current,next) => {
      if (current && next && !current.isEqualNode(next)) current.replaceWith(next);
    };
    replace(picker.querySelector('#community-day-status'),nextPicker.querySelector('#community-day-status'));
    if (picker.querySelector('input').max !== data.today) {
      replace(picker.querySelector('.community-date-controls'),nextPicker.querySelector('.community-date-controls'));
    }
    const current = workspace.querySelector('#community-library-body');
    const next = template.content.querySelector('#community-library-body');
    if (!current || !next) {
      const following = picker.parentElement.querySelector('.community-library-state');
      if (!current && !next) replace(following,nextPicker.nextElementSibling);
      else if (!current && next && following) following.replaceWith(next);
      else if (current && !next && nextPicker.nextElementSibling) current.replaceWith(nextPicker.nextElementSibling);
      return;
    }
    replace(current.querySelector('.community-daily-rules'),next.querySelector('.community-daily-rules'));
    const liveHint = current.querySelector('.community-updating-hint');
    const nextHint = next.querySelector('.community-updating-hint');
    if (liveHint && !nextHint) liveHint.remove();
    else if (nextHint && !liveHint) current.querySelector('.community-sync-posts').after(nextHint);
    const count = current.querySelector('#community-day-count');
    const nextCount = next.querySelector('#community-day-count').textContent;
    if (count.textContent !== nextCount) count.textContent = nextCount;
    const filter = current.querySelector('#community-post-platform');
    const nextFilter = next.querySelector('#community-post-platform');
    const focusedFilter = document.activeElement === filter;
    replace(filter,nextFilter);
    if (focusedFilter && !filter.isConnected) nextFilter.focus({preventScroll:true});
    const footer = current.querySelector('.community-sync-pages');
    const nextFooter = next.querySelector('.community-sync-pages');
    if (footer && !nextFooter) footer.remove();
    else if (!footer && nextFooter) current.lastElementChild.append(nextFooter);
    else replace(footer,nextFooter);
    const currentRows = current.querySelector('tbody');
    const nextRows = next.querySelector('tbody');
    if (currentRows && nextRows) {
      const rows = new Map([...currentRows.rows].map(row => [row.dataset.postId,row]));
      const anchor = [...rows.values()].find(row => row.getBoundingClientRect().bottom > 0 && row.getBoundingClientRect().top < innerHeight);
      const top = anchor?.getBoundingClientRect().top;
      let position = currentRows.firstElementChild;
      for (const incoming of [...nextRows.rows]) {
        const previous = rows.get(incoming.dataset.postId);
        rows.delete(incoming.dataset.postId);
        const row = previous && previous.isEqualNode(incoming) ? previous : incoming;
        if (previous && previous !== row) {
          if (position === previous) position = previous.nextElementSibling;
          previous.remove();
        }
        if (row !== position) currentRows.insertBefore(row,position);
        position = row.nextElementSibling;
      }
      for (const row of rows.values()) row.remove();
      if (anchor?.isConnected && top < 0) window.scrollBy(0,anchor.getBoundingClientRect().top - top);
    } else replace(current.querySelector('.community-post-scroll, .community-library-state'),
      next.querySelector('.community-post-scroll, .community-library-state'));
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
  function analyticsProducts(products, period='this month') {
    const max = Math.max(1, ...products.map(item => item.clicks));
    const ranked = [...products].sort((a, b) => b.clicks - a.clicks);
    return '<section class="community-surface"><h2>Product Performance</h2>' + (ranked.map(item =>
      '<div class="community-product-bar"><span>' + h(item.title) + '</span><meter min="0" max="' + max + '" value="' + item.clicks +
      '" aria-label="' + h(item.title) + ' product clicks"></meter><strong>' + item.clicks.toLocaleString('en-US') + '</strong></div>').join('') || '<p>No product clicks ' + period + '.</p>') + '</section>';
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
  function liveAnalyticsReport(data, period='this month') {
    const open = '<div class="community-workspace community-analytics community-live-analytics">'+
      (data?.sandbox?H.amazonEnvironment.badge:'');
    if (!data) return open + '<p role="alert">' + h(H.loadError('the '+H.communityLabel+' report')) + '</p>' + button('Try again', 'in-retry-analytics') + '</div>';
    if (!data.enabled) return open + '<p>Community is off.</p>' + H.link('Open Community',base) + '</div>';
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
      ['Impressions','Counted once per feed visit when at least half the post is on screen for one continuous second.',true],
      ['Content Clicks','Clicks that open the original post. Product clicks are counted separately.',true],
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
    const measurement = impressions != null && contentClicks != null
      ? ' · Impressions and content clicks include only events recorded since tracking began.' : '';
    return open + '<p class="community-note">Current content inventory · Engagement ' + period + measurement + '</p>' +
      analyticsMetrics(metrics) + '<section class="community-surface"><h2>Content Performance</h2>' +
      (total > posts.length ? '<p>Showing the latest ' + h(posts.length) + ' posts and their products.</p>' : '') + table + '</section>' +
      analyticsProducts(products, period) + '</div>';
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
  H.action('community-choose-platforms',()=>{
    const picker=document.getElementById('community-platform-trigger');
    picker?.focus();
    picker?.click();
  });
  H.afterRender(({path})=>{if(path!==base&&path!==base+'/discovery')discoverySaved=false;});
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
      if (editingNextRules || discoveryValidationAttempted) showDiscoveryErrors(missingDiscoveryFields(criteria));
      showDiscoveryTermErrors(criteria);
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
    const tag = normalizeTag(key, event.target.value);
    if (!tag) return;
    if (hosted && discoveryTermRules[key] && invalidDiscoveryTerm(key, [tag])) {
      checkedDiscoveryTerms.add(key);
      updateDiscoveryActions();
      return;
    }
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
      checkedDiscoveryTerms.clear();
      editBaseline = next ? copyCriteria(liveDiscovery.nextRules?.criteria || liveDiscovery.criteria) : undefined;
      editCycle = next ? cycleDate() : undefined;
      drafts.delete('dtc');
      pendingInputs.delete('dtc');
    }
    H.resetLiveCommunityDraft = () => {
      liveDiscovery = null;
      syncRulesPending = false;
      clearTimeout(syncWatch?.timer);
      syncWatch?.controller.abort();
      syncWatch = undefined;
      resetDiscoveryEdit();
    };
    H.action('community-edit-next', () => {
      if (discoveryWriteUnavailable() || !configuredDiscovery()) return;
      resetDiscoveryEdit(true);
      H.render();
      document.getElementById('community-keywords')?.focus({preventScroll:true});
    });
    H.action('community-confirm-cycle', () => {
      if (syncRulesPending || liveWrite) return;
      editCycle = cycleDate();
      updateDiscoveryStatus();
      document.getElementById('community-keywords')?.focus({preventScroll:true});
    });
    const hasDirtyDiscovery = () => document.querySelector('[data-community-discovery]') &&
      (liveWrite || (liveDiscovery && discoveryChanged(criteriaWithPending())));
    H.beforeNavigate(proceed => {
      if (!hasDirtyDiscovery()) {
        if (editingNextRules) resetDiscoveryEdit();
        return false;
      }
      if (liveWrite) return true;
      leaveDiscovery = proceed;
      H.dialog('Discard unsaved changes?', '',
        button('Keep editing','shell-close',{autofocus:true},'ghost') +
        button('Discard changes','community-discard-draft',{},'primary'));
      return true;
    });
    H.action('community-discard-draft', () => {
      const proceed = leaveDiscovery;
      leaveDiscovery = undefined;
      resetDiscoveryEdit();
      H.close();
      proceed?.();
    });
    window.addEventListener('beforeunload', event => {
      if (hasDirtyDiscovery()) { event.preventDefault(); event.returnValue = true; }
    });
    H.action('community-cancel-next', () => {
      if (liveWrite) return;
      resetDiscoveryEdit();
      H.render();
      document.querySelector('[data-do="community-edit-next"]')?.focus({preventScroll:true});
    });
    async function writeDiscovery() {
      const criteria = criteriaWithPending();
      if (discoverySaveDisabled(criteria)) return;
      const missing = missingDiscoveryFields(criteria);
      showDiscoveryErrors(missing);
      const invalidTerm = showDiscoveryTermErrors(criteria, true);
      const field = missing.platforms ? document.getElementById('community-platform-trigger') :
        missing.search ? document.getElementById('community-keywords') : invalidTerm;
      if (field) {
        field.focus({preventScroll:true});
        field.scrollIntoView({block:'nearest'});
        return;
      }
      liveWrite = true;
      liveError = '';
      H.render();
      try {
        const payload = editingNextRules ?
          {action:'save-next-discovery', criteria, revision:liveDiscovery.revision, nextRevision:liveDiscovery.nextRules?.revision ?? null} :
          {action:'save-discovery', criteria, revision:liveDiscovery.revision};
        const saved = await H.writeLiveCommunityDiscovery(payload);
        if (saved) {
          discoverySaved=H.ctx.path===base||H.ctx.path===base+'/discovery';
          const date = document.createElement('template');
          date.innerHTML = effectiveDate(saved.nextRules);
          resetDiscoveryEdit();
          if (payload.action === 'save-next-discovery') {
            const timing = date.content.textContent;
            H.toast('Discovery rules updated.',timing ? 'Changes will take effect on ' + timing + '.' :
              'Changes will take effect when the next discovery starts.');
          } else H.toast('Discovery settings saved.');
        }
      } catch (error) {
        if (liveDiscovery) liveError = error.message;
        if (error.status === 409) H.refreshLiveCommunityDiscovery();
      } finally {
        liveWrite = false;
        if (H.ctx.path.startsWith(base)) H.render();
      }
    }
    H.action('community-save-discovery', writeDiscovery);
    document.addEventListener('error', event => {
      if (!(event.target instanceof HTMLImageElement)) return;
      if (event.target.matches('.community-author-avatar img')) event.target.remove();
    }, true);
    function canManageAgreement() {
      return !window.brandAccount || (window.brandAccount.access?.canWriteConfig === true && window.brandAccount.access.role !== 'Member');
    }
    function activationPanel(brandDisabled) {
      if (brandDisabled) {
        return '<section class="community-surface community-activation"><h2>Community is off</h2>' +
          (H.amazonEnvironment?.active()?H.amazonEnvironment.badge+'<p>Community is off for this Amazon preview. Your settings are saved.</p>':
          '<p>Shoppers can’t see Community or its posts on DTC or Amazon. Your settings are saved.</p>') +
          (canManageAgreement() ? button('Turn on Community','community-turn-on',{},'primary') :
            '<p>Ask your brand administrator to turn Community back on.</p>') + '</section>';
      }
      const action = canManageAgreement()
        ? button('Get started','community-agreement',{},'primary')
        : '<p>Ask your brand administrator to enable Community here.</p>';
      const amazon = H.channel() === 'amazon';
      return '<section class="community-surface community-activation"><h2>Bring your Community to life</h2>' +
        '<p>' + (amazon ? 'Help shoppers discover your products through relevant customer reviews.' :
          'Keep shoppers inspired with relevant posts and product experiences, automatically discovered by HOMMIO.') + '</p>' +
        '<ol><li><strong>' + (amazon ? 'Feature relevant reviews.</strong> Community displays eligible reviews from your Amazon store.' :
          'Set your preferences.</strong> Define what content is relevant to your brand.') + '</li>' +
        '<li><strong>' + (amazon ? 'Keep your Community up to date.</strong> Eligible reviews appear automatically as content becomes available.' :
          'Stay up to date automatically.</strong> HOMMIO discovers matching content daily and updates your Community.') + '</li>' +
        '<li><strong>Stay in control.</strong> ' + (amazon ? 'View reviews' : 'View discovered content, update your preferences') +
          ', or turn off Community at any time.</li></ol>' +
        '<p class="community-notice">Enabling Community applies to your brand’s DTC and Amazon channels. Eligible content may appear automatically on customer cards, including existing content.</p>' +
        action + '</section>';
    }
    function downloadReceipt(record) {
      const link = document.createElement('a');
      link.download = 'community-receipt-' + record.id + '.json';
      link.href = URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href),10000);
    }
    H.action('community-agreement',async () => {
      const channel = H.channel();
      const path = '/api/admin/community?view=agreement&channel=' + channel;
      const title = 'Enable Community';
      H.dialog(title,'<p role="status" data-agreement-loading>Loading authorization…</p>');
      const dialog = document.getElementById('overlay');
      const loading = dialog.querySelector('[data-agreement-loading]');
      let terms;
      try {
        terms = await H.settingsRequest(path);
        const account = window.brandAccount;
        if (!terms.text || !terms.version || !terms.actor || !terms.sha256 || !terms.brand ||
          (account && (Number(account.customer.id) !== terms.brand || account.authUser.id !== terms.actor))) throw new Error();
      } catch {
        if (dialog.open && loading.isConnected) H.dialog(title,'<p class="community-notice" role="alert">Could not load this brand’s Community authorization. Refresh Community and try again.</p>');
        return;
      }
      if (!dialog.open || !loading.isConnected || H.channel() !== channel) return;
      const {brand,actor,version,sha256,receipt} = terms;
      const paragraphs = terms.text.trim().split(/\n\n+/);
      const canAccept = !receipt && terms.available === true && paragraphs.length === 5 && paragraphs[0] === title;
      const [,intro,items,notice,statement] = paragraphs;
      const context = receipt ? 'Community has already been activated for this brand. Reload Community to check its status.' :
        'Community activation is currently unavailable. Contact HOMMIO support.';
      const body = '<div class="community-terms"><strong>' + h(terms.brandName) + '</strong>' +
        (canAccept ? '<p>' + h(intro) + '</p><ul>' +
          items.split('\n').map(item=>'<li>' + h(item) + '</li>').join('') + '</ul>' +
          '<p class="community-notice">' + H.icon('info',16) + '<span>' + h(notice) + '</span></p>' :
          '<p class="community-notice">' + h(context) + '</p>') + '</div>';
      const confirmation = canAccept ?
        '<label class="community-consent"><input type="checkbox"><span>' + h(statement) + '</span></label>' +
        '<div data-agreement-error aria-live="polite"></div>' : '';
      H.dialog(title,body,confirmation +
        '<button type="button" class="btn secondary" data-do="shell-close">Cancel</button>' +
        (canAccept ? '<button type="button" class="btn primary" disabled data-accept>Agree &amp; enable</button>' : ''));
      if (!canAccept) return;
      const check = dialog.querySelector('input[type="checkbox"]');
      const submit = dialog.querySelector('[data-accept]');
      const feedback = dialog.querySelector('[data-agreement-error]');
      check.onchange = () => { submit.disabled = !check.checked; };
      submit.onclick = async () => {
        if (!check.checked || submit.disabled || !dialog.open || H.channel() !== channel) return;
        check.disabled = submit.disabled = true;
        submit.textContent = 'Activating…';
        feedback.replaceChildren();
        try {
          const saved = await H.settingsRequest(path,'POST',{accepted:true,brand,brandName:terms.brandName,actor,version,sha256});
          if (!saved.receipt?.id) throw new Error();
          if (H.ctx.path.startsWith(base) && H.channel() === channel) location.assign(H.href(base + '/discovery'));
        } catch (err) {
          const stale = [401,403,409].includes(err.status);
          check.disabled = submit.disabled = stale;
          submit.textContent = 'Agree & enable';
          feedback.innerHTML = '<p role="alert" class="community-notice">' + (stale
            ? 'Your access or the authorization changed. Reload Community and review it again.'
            : 'Could not confirm activation. Try again or reload Community to check.') + '</p>';
          feedback.scrollIntoView({block:'nearest'});
        }
      };
    });
    function communitySwitch() {
      return canManageAgreement() ? '<div class="community-switch">' +
        button('Turn off Community','community-turn-off',{},'danger') + '</div>' : '';
    }
    function confirmCommunityChange(enabled) {
      const account = window.brandAccount;
      if (!canManageAgreement() || !account) return;
      const brand = Number(account.customer.id), actor = account.authUser.id;
      const channel = H.channel();
      const path = '/api/admin/community?view=agreement&channel=' + channel;
      const label = enabled ? 'Turn on Community' : 'Turn off Community';
      const sandbox = channel === 'amazon' && H.amazonEnvironment?.active();
      const description = sandbox ? 'This changes only the Amazon Sandbox preview.' : enabled
        ? 'Community will resume on DTC and Amazon using your saved settings. Shoppers may see eligible posts and reviews again.'
        : 'Shoppers on DTC and Amazon will no longer see the Community tab or its existing posts and reviews. New content discovery will stop.';
      H.dialog(label + '?',
        '<p>' + description + '</p>' +
        (enabled ? '' : '<p>Your settings and content will be saved.</p>') +
        '<span data-receipt></span><div data-switch-error aria-live="polite"></div>',
        '<button type="button" class="btn secondary" autofocus data-do="shell-close">Cancel</button>' +
        '<button type="button" class="btn ' + (enabled ? 'primary' : 'danger') + '" data-confirm-switch>' + label + '</button>');
      const dialog = document.getElementById('overlay');
      const confirm = dialog.querySelector('[data-confirm-switch]');
      const feedback = dialog.querySelector('[data-switch-error]');
      const receiptSlot = dialog.querySelector('[data-receipt]');
      // Receipt access is optional. Never block turning off Community on an agreement read.
      if (!sandbox) H.settingsRequest(path).then(terms => {
        if (!dialog.open || !receiptSlot.isConnected || terms.brand !== brand || terms.actor !== actor || !terms.receipt?.id) return;
        receiptSlot.innerHTML = '<button type="button" class="btn link">Download receipt</button>';
        receiptSlot.firstChild.onclick = () => downloadReceipt(terms.receipt);
      }).catch(() => {});
      confirm.onclick = async () => {
        if (confirm.disabled || !dialog.open || H.channel() !== channel || !canManageAgreement()) return;
        confirm.disabled = true;
        confirm.textContent = enabled ? 'Turning on…' : 'Turning off…';
        feedback.replaceChildren();
        try {
          const result = sandbox ? (await H.amazonEnvironment.community()).setting({action:'set-enabled',enabled})
            : await H.settingsRequest(path,'POST',{
            action:enabled ? 'turn-on' : 'turn-off',confirmed:true,brand,actor
          });
          if (result.enabled !== enabled) throw new Error();
          if (H.ctx.path.startsWith(base)) location.reload();
        } catch (error) {
          const stale = [401,403,409].includes(error.status);
          confirm.disabled = stale;
          confirm.textContent = label;
          feedback.innerHTML = '<p role="alert" class="community-notice">' + (stale
            ? 'Your access or Community status changed. Reload the page to check.'
            : 'Couldn’t confirm the change. Try again or reload Community to check.') + '</p>';
        }
      };
    }
    H.action('community-turn-off',() => confirmCommunityChange(false));
    H.action('community-turn-on',() => confirmCommunityChange(true));
    H.renderLiveCommunity = (path, query, data, status, storefront, readFailure) => {
      const index = Math.max(0, slugs.indexOf(path.slice(base.length + 1)));
      const gate = status || (!data.enabled ? activationPanel(data.brandDisabled) : '');
      if (H.channel() === 'amazon') return H.renderAmazonCommunity(index, query, data, gate, storefront, workspace) +
        (gate ? '' : communitySwitch());
      if (status && index === 1 && readFailure !== 'auth') {
        return dtcWorkspace(1,libraryLoading(query,Boolean(readFailure)));
      }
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
        const revision = syncWatch?.value?.rulesRevision;
        syncRulesPending = Number.isInteger(revision) && revision > data.discovery?.revision;
        liveDiscovery = data.discovery;
        return dtcWorkspace(index, discovery()) + communitySwitch();
      }
      return dtcWorkspace(index, data.library ? dailyLibrary(data.posts,data.library) : library(query,data.posts)) + communitySwitch();
    };
    H.patchLiveCommunityLibrary = patchDailyLibrary;
    H.openLiveCommunityDetail = row => {
      if (H.channel() === 'amazon') return H.openAmazonReview(row);
      const image = (value, alt, className = '') => {
        const url = safeUrl(value);
        return url ? '<img class="' + className + '" src="' + h(url) + '" alt="' + alt + '" referrerpolicy="no-referrer">' : '';
      };
      const fields = [
        ['Platform',row.platform && postPlatform(row.platform)], ['Published',publishedDate(row.postedAt)],
        ['Author handle',row.author && h(row.author)], ['Author name',row.authorDisplayName && h(row.authorDisplayName)],
        ['Rating',row.rating != null ? h(row.rating) : ''], ['Product',row.productTitle && h(row.productTitle)],
        ['Product ID',row.productId && h(row.productId)], ['Post ID',row.id && h(row.id)],
      ].filter(([,value]) => value).map(([label,value]) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('');
      H.drawer(row.name, '<div class="community-detail"><section>' +
        image(row.imageUrl,'Post image','community-detail-photo') +
        (row.content ? '<p class="community-full-post">' + h(row.content) + '</p>' : '') +
        image(row.authorAvatarUrl,'Author avatar','community-detail-avatar') +
        '<dl class="community-detail-fields">' + fields + '</dl>' +
        image(row.productImage,'Product image','community-detail-product') +
        originalLink(row.productUrl,'View product') + '</section></div>',
        originalLink(row.url,'View original post') +
        (H.ctx.query.has('detail') ? button('Back to ' + H.communityLabel,'res-clear-detail') : ''));
    };
    H.afterRender(updateWorkspacePresentation);
    H.afterRender(watchDiscoverySync);
    H.afterRender(updateDiscoveryActions);
    return;
  }
  H.communityAnalytics = () => H.get('community-authorized', true) === false ? '' : amazon() ? amazon().analytics() :
    '<div class="community-workspace community-analytics">' + analytics() + '</div>';
  H.page(base, (path, q) => {
    if (H.get('community-authorized', true) === false) return H.head({title: H.communityLabel}) + H.empty('Written authorization', 'Send written authorization to Hommio to access ' + H.communityLabel + '.');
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
    H.drawer(row.name, '<div class="community-detail"><section><h3>Original Content</h3><img class="community-detail-photo" src="' + h(photo(row)) + '" alt="' + h(row.name) + '"><strong>' + h(row.author) + '</strong><p>' + h(row.platform) + ' · ' + h(window.WorkspaceTime.displayDay(row.postedAt || row.updated)) + '</p><p>' + h(row.content) + '</p>' + (original ? '<a href="' + h(original) + '" target="_blank" rel="noopener">Original Post Link ↗</a>' : '') + '</section><section><h3>AI Analysis</h3><dl>' + [['Content Category', analysis.category], ['Brand Relevance', analysis.relevance], ['Product Match', item?.name || 'No product matched'], ['Sentiment', analysis.sentiment], ['AI Summary', analysis.summary]].map(([key, value]) => '<div><dt>' + key + '</dt><dd>' + h(value || 'Unavailable') + '</dd></div>').join('') + '</dl></section><section>' + related(row) + (item && safeUrl(item.url) ? '<a href="' + h(safeUrl(item.url)) + '" target="_blank" rel="noopener">Product Link ↗</a>' : '') + '</section></div>');
  });
  H.afterRender(updateWorkspacePresentation);
  if (H.ctx.path.startsWith(base) || H.ctx.path.startsWith('/brand/analytics')) H.render();
})();
