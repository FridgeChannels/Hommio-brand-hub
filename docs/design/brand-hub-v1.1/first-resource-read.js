(() => {
  const endpoints = {
    '/brand/settings/preview': '/api/admin/profile-preview?view=published',
    '/brand/settings/amazon-for-you': '/api/admin/for-you?view=products',
    '/brand/settings/for-you': '/api/admin/for-you?view=products',
    '/brand/magnets/publications': '/api/admin/campaigns?view=live',
    '/brand/magnets/campaigns': '/api/admin/campaigns?view=live',
    '/brand/resources/recipes': '/api/admin/recipes?view=published&scope=list',
    '/brand/resources/rewards': '/api/admin/coupons?view=live',
    '/brand/resources/rewards/import/shopify': '/api/admin/coupons/imports?view=live',
    '/brand/resources/segments': '/api/segment-coupon-config?view=live',
    '/brand/resources/products': '/api/admin/products?view=catalog',
    '/brand/resources/quikr': '/api/admin/quikr?view=shortcuts&delivery=1&links=1',
    '/brand/resources/community': '/api/admin/community?view=live',
    '/brand/resources/surveys': '/api/admin/surveys?view=live',
    '/brand/resources/points': '/api/admin/points?view=live',
    '/brand/resources/membership': '/api/admin/integration-status?view=membership',
    '/brand/analytics': '/api/admin/dashboard-metrics?view=live-overview',
    '/brand/setup-status': '/api/admin/setup-status?view=checklist',
    '/brand/settings/integrations': '/api/admin/integration-status',
  };
  const path = location.pathname.replace(/\/$/, '');
  const page = ['/brand/magnets/campaigns', '/brand/analytics', '/brand/resources/surveys', '/brand/resources/community'].find(route=>path.startsWith(route+'/')) ?? path;
  const query = new URLSearchParams(location.search);
  if (path === '/brand/resources/community/analytics' ||
      (path === '/brand/resources/membership' && query.get('mode') === 'test' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname))) return;
  if (page === '/brand/magnets/campaigns' && query.get('preview') === 'local') return;
  const member = window.brandAccount?.access?.role === 'Member';
  if (path === '/brand/setup-status' && (member || query.has('setup_context'))) return;
  const requested = query.get('channel');
  const channel = path==='/brand/analytics' && window.brandChannel.valid?.(requested) ? requested : window.brandChannel.read();
  if (page === '/brand/resources/community' && channel === 'amazon' && ['127.0.0.1','localhost'].includes(location.hostname)) {
    const account=window.brandAccount;
    if (['official','batch'].includes(localStorage.getItem('amazon-env:'+account?.customer?.id+':'+account?.authUser?.id))) return;
  }
  if (path === '/brand/settings/amazon-for-you' && channel !== 'amazon') return;
  if (path === '/brand/settings/preview') {
    const selection = history.state?.pageState?.recipePreview;
    const selectedRecipe = selection?.channel === channel && selection.customerId === window.brandAccount?.customer?.id
      ? selection.id : null;
    const id = query.get('mode') === 'recipe' ? query.get('id') : selectedRecipe;
    if (!id) {
      if (!query.has('channel') || query.get('channel') === channel)
        prefetchReads(['/api/admin/profile-preview/options?channel=' + channel + '&scope=picker']);
      return;
    }
    const url = '/api/admin/recipes?view=published&scope=preview&channel=' + channel;
    const pending = fetch(url, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, channel }),
    }).catch(() => null);
    window.takeInitialRecipePreview = (recipeId, recipeChannel) => {
      if (id !== recipeId || channel !== recipeChannel) return null;
      delete window.takeInitialRecipePreview;
      return pending;
    };
    return;
  }
  if (channel === 'amazon' && /^\/brand\/resources\/(rewards|recipes)(\/|$)/.test(path)) return;
  if (channel === 'amazon' && ['/brand/settings/for-you','/brand/resources/membership','/brand/resources/points','/brand/resources/segments'].includes(page)) return;
  if (history.state?.hubChannel && history.state.hubChannel !== channel) return;
  function prefetchReads(urls) {
    const requests = new Map(urls.map(url => [url, fetch(url, {credentials:'same-origin',cache:'no-store',
      ...((url.startsWith('/api/admin/products?view=catalog')||url.startsWith('/api/admin/surveys?view=live'))&&typeof AbortSignal!=='undefined'&&AbortSignal.timeout&&{signal:AbortSignal.timeout(8000)}),
    }).catch(() => null)]));
    window.takeInitialBrandRead = url => {
      const pending = requests.get(url);
      requests.delete(url);
      return pending || null;
    };
  }
  if (path === '/brand/analytics/card-evidence' && channel === 'dtc' && query.get('view') === 'quikr' &&
      query.get('sn') && document.querySelector('meta[name="hommio-card-evidence"][content="local"]')) {
    prefetchReads(['/api/admin/intelligence/evidence?' + new URLSearchParams({channel,cardSn:query.get('sn'),view:'quikr'})]);
    return;
  }
  if (path === '/brand/magnets/campaigns/default') {
    prefetchReads(['/api/admin/campaigns/default-banner?view=live&channel=' + channel + '&includeDraft=1']);
    return;
  }
  if (/^\/brand\/(?:orders|magnets\/batches)(?:\/|$)/.test(path)) {
    prefetchReads(['/api/admin/orders', '/api/admin/batches'].map(endpoint => endpoint + '?channel=' + encodeURIComponent(channel)));
    return;
  }
  const audienceUrls=page==='/brand/magnets/campaigns' && path!==page && query.get('step')==='audience'
    ? ['estimate','batches'].map(scope=>'/api/admin/campaigns/audience?view=live&channel='+channel+'&source=sn&scope='+scope)
    : page==='/brand/resources/surveys' && path!==page && !path.endsWith('/results')
      ? ['/api/admin/surveys?view=options&channel='+channel] : [];
  if(audienceUrls.length){
    const reads=new Map(audienceUrls.map(url=>[url,fetch(url,{credentials:'same-origin',cache:'no-store'}).catch(()=>null)]));
    window.takeInitialAudienceRead=url=>{
      const request=reads.get(url);
      reads.delete(url);
      if(!reads.size)delete window.takeInitialAudienceRead;
      return request||null;
    };
  }
  if (path === '/brand/magnets/campaigns/new') return;
  const provider = /^\/brand\/settings\/integrations\/(shopify|klaviyo|toki|amazon)$/.exec(path)?.[1] ||
    (path === '/brand/settings/tracking' ? (channel === 'amazon' ? 'amazon' : 'shopify') : '');
  if (provider && (provider === 'amazon') !== (channel === 'amazon')) return;
  if (provider === 'shopify') {
    const urls=['/api/admin/storefront?view=verified-domains'];
    if(!window.brandAccount)urls.push('/api/auth/me?view=account');
    if(window.brandAccount?.access?.canWriteConfig===true)urls.push('/api/brand-config?view=brand-hub-integrations');
    const requests=new Map(urls.map(url=>[url,fetch(url,{credentials:'same-origin',cache:'no-store'}).catch(()=>null)]));
    window.takeInitialBrandRead=url=>{
      const pending=requests.get(url);
      requests.delete(url);
      return pending || null;
    };
    return;
  }
  const tokiConnection = channel === 'dtc' && provider === 'toki';
  if (tokiConnection && window.brandAccount?.access?.canWriteConfig !== true) return;
  if (path === '/brand/resources/rewards/import/shopify' && channel !== 'dtc') return;
  const needsConfigAccess = provider === 'klaviyo';
  if (needsConfigAccess && window.brandAccount) {
    if (window.brandAccount.access?.canWriteConfig === true)
      prefetchReads(['/api/brand-config?view=brand-hub-integrations']);
    return;
  }
  const recipeId = /^\/brand\/resources\/recipes\/([^/]+)\/edit$/.exec(path)?.[1];
  const dtcIntegrationCards = page === '/brand/settings/integrations' && channel === 'dtc';
  const endpoint = tokiConnection ? '/api/toki/settings' :
    recipeId ? '/api/admin/recipes?view=published&scope=detail&id=' + encodeURIComponent(recipeId) : provider ? '/api/admin/integration-status?provider=' + provider : endpoints[page];
  if (!endpoint) return;
  const campaignId=page==='/brand/magnets/campaigns'&&
    /^\/brand\/magnets\/campaigns\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(path)?.[1];
  const communityScope = page === '/brand/resources/community' && channel === 'dtc'
    ? '&scope=' + (path === page || path === page+'/discovery' ? 'discovery' : 'library') : '';
  const communityLibraryQuery = communityScope === '&scope=library' ? new URLSearchParams(
    ['date','platform','page','detail'].filter(key=>query.has(key)).map(key=>[key,query.get(key)])
  ).toString() : '';
  const surveyId=page==='/brand/resources/surveys'&&path!==page?decodeURIComponent(path.slice(page.length+1).split('/')[0]):'';
  const surveyScope=page==='/brand/resources/surveys'?(surveyId&&surveyId!=='new'?'&id='+encodeURIComponent(surveyId):'&scope=list'):'';
  const url = needsConfigAccess ? '/api/auth/me?view=account' :
    tokiConnection ? endpoint :
    dtcIntegrationCards ? '/api/admin/setup-status?view=checklist&channel=dtc&scope=preferences' :
    endpoint + (endpoint.includes('?') ? '&' : '?') + 'channel=' + channel + (campaignId?'&id='+campaignId:'') +
    (page === '/brand/setup-status' ? '&readiness=1&progressive=1' : '') +
    (campaignId && query.get('edit')==='1' && !query.has('step') ? '&scope=basic' : '') +
    (path === '/brand/magnets/campaigns' ? (query.get('manage')==='priority' && window.brandAccount?.access?.canWriteConfig ? '&scope=priority' : '&scope=banner-list') : '') + surveyScope + communityScope + (communityLibraryQuery?'&'+communityLibraryQuery:'');
  if (path === '/brand/analytics') {
    const setup=channel==='dtc' ? endpoints['/brand/setup-status']+'&channel=dtc&readiness=1&progressive=1&scope=dashboard'
      : '/api/admin/integration-status?channel='+channel;
    const filters=new URLSearchParams();
    for(const key of ['range','from','to'])for(const value of query.getAll(key))filters.append(key,value);
    const counts=url+(filters.size?'&'+filters:'')+'&scope=active-households';
    prefetchReads(member?[counts]:[counts,setup]);
    return;
  }
  if (path === '/brand/resources/products') {
    const provider=channel==='amazon'?'amazon':'shopify';
    prefetchReads(window.brandAccount ? [url, '/api/admin/integration-status?provider='+provider+'&channel='+channel] : [url]);
    return;
  }
  if (page === '/brand/resources/quikr') {
    // A legacy channel link takes effect when the shell starts, after this prefetch.
    if (query.has('channel') && query.get('channel') !== channel) return;
    if (channel === 'dtc' && window.brandAccount?.access?.canWriteConfig === true) {
      prefetchReads(['/api/toki/settings?view=rewards', url]);
      return;
    }
  }
  if (communityScope === '&scope=discovery') {
    prefetchReads([url, '/api/admin/community?view=discovery-status&channel=dtc']);
    return;
  }
  const embedded = campaignId ? document.getElementById('initial-banner-detail') : null;
  const detail = embedded && JSON.parse(embedded.textContent);
  embedded?.remove();
  const readUrl = page==='/brand/resources/points' ? url+'&scope='+(query.get('tab')==='redemption'?'redemption':'earning&visible=1') : url;
  if (page === '/brand/resources/points' && query.get('tab') !== 'redemption') {
    prefetchReads([readUrl, url+'&scope=toki-activities']);
    return;
  }
  const response = detail && detail.detailId===campaignId && detail.channel===channel ? Response.json(detail) :
    fetch(readUrl, { credentials: 'same-origin', cache: 'no-store',
      ...(readUrl.startsWith('/api/admin/coupons/imports?')&&{signal:AbortSignal.timeout(8000)}),
    }).catch(() => null);
  window.takeInitialBrandRead = path => {
    if (path !== readUrl) return null;
    delete window.takeInitialBrandRead;
    return response;
  };
})();
