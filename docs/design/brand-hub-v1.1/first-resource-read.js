(() => {
  const endpoints = {
    '/brand/magnets/campaigns': '/api/admin/campaigns?view=live',
    '/brand/resources/products': '/api/admin/products?view=catalog',
    '/brand/resources/quikr': '/api/admin/quikr?view=shortcuts&delivery=1',
    '/brand/resources/community': '/api/admin/community?view=live',
    '/brand/analytics': '/api/admin/dashboard-metrics?view=live-overview',
  };
  const path = location.pathname.replace(/\/$/, '');
  const page = ['/brand/magnets/campaigns', '/brand/analytics'].find(route=>path.startsWith(route+'/')) ?? path;
  const endpoint = endpoints[page];
  if (!endpoint) return;
  const requested = new URLSearchParams(location.search).get('channel');
  let stored;
  try { stored = localStorage.getItem('hommio.brand.v11.sales-channel'); } catch { /* Browser can block storage. */ }
  const channel = (['dtc', 'amazon'].includes(requested) ? requested : stored) === 'amazon' ? 'amazon' : 'dtc';
  const url = endpoint + '&channel=' + channel;
  const response = fetch(url, { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
  window.takeInitialBrandRead = path => {
    if (path !== url) return null;
    delete window.takeInitialBrandRead;
    return response;
  };
})();
