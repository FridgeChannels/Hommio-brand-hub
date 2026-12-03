(() => {
  const endpoints = {
    '/brand/magnets/publications': '/api/admin/campaigns?view=live',
    '/brand/magnets/campaigns': '/api/admin/campaigns?view=live',
    '/brand/resources/recipes': '/api/admin/recipes?view=published&scope=list',
    '/brand/resources/rewards': '/api/admin/coupons?view=live',
    '/brand/resources/segments': '/api/segment-coupon-config?view=live',
    '/brand/resources/products': '/api/admin/products?view=catalog',
    '/brand/resources/quikr': '/api/admin/quikr?view=shortcuts&delivery=1',
    '/brand/resources/community': '/api/admin/community?view=live',
    '/brand/resources/surveys': '/api/admin/surveys?view=live',
    '/brand/resources/points': '/api/admin/points?view=live',
    '/brand/resources/membership': '/api/admin/integration-status?view=membership',
    '/brand/analytics': '/api/admin/dashboard-metrics?view=live-overview',
    '/brand/settings/integrations': '/api/admin/integration-status',
  };
  const path = location.pathname.replace(/\/$/, '');
  const page = ['/brand/magnets/campaigns', '/brand/analytics', '/brand/resources/surveys', '/brand/resources/community'].find(route=>path.startsWith(route+'/')) ?? path;
  const query = new URLSearchParams(location.search);
  if (path === '/brand/resources/community/analytics' ||
      (path === '/brand/resources/membership' && query.get('mode') === 'test' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname))) return;
  if (path === '/brand/magnets/campaigns/new' || (page === '/brand/magnets/campaigns' && query.get('preview') === 'local')) return;
  const requested = query.get('channel');
  let stored;
  try { stored = localStorage.getItem('hommio.brand.v11.sales-channel') || localStorage.getItem('hommio-admin-channel'); } catch { /* Browser can block storage. */ }
  const channel = (['dtc', 'amazon'].includes(requested) ? requested : stored) === 'amazon' ? 'amazon' : 'dtc';
  const provider = /^\/brand\/settings\/integrations\/(shopify|klaviyo|toki|amazon)$/.exec(path)?.[1] ||
    (path === '/brand/settings/tracking' ? (channel === 'amazon' ? 'amazon' : 'shopify') : '');
  if (provider && (provider === 'amazon') !== (channel === 'amazon')) return;
  const recipeId = /^\/brand\/resources\/recipes\/([^/]+)\/edit$/.exec(path)?.[1];
  const endpoint = recipeId ? '/api/admin/recipes?view=published&scope=detail&id=' + encodeURIComponent(recipeId) : provider ? '/api/admin/integration-status?provider=' + provider + (provider === 'shopify' ? '&view=shop' : '') : endpoints[page];
  if (!endpoint) return;
  const url = endpoint + (endpoint.includes('?') ? '&' : '?') + 'channel=' + channel;
  const response = fetch(url, { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
  window.takeInitialBrandRead = path => {
    if (path !== url) return null;
    delete window.takeInitialBrandRead;
    return response;
  };
})();
