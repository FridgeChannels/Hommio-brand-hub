(() => {
  'use strict';
  const cookieName = 'hommio_channel';
  const bannerMock = document.documentElement?.dataset?.bannerMock === 'workspace';
  const legacyKey = bannerMock ? 'hommio.banner-mock.channel' : 'hommio.brand.v11.sales-channel';
  const filePreview = location.protocol === 'file:';
  const hostedWorkspace = new URL(document.baseURI).pathname === '/brand-ui-assets/';
  if (hostedWorkspace) {
    const snapshot = document.getElementById('brand-account');
    window.brandAccount = snapshot && JSON.parse(snapshot.textContent);
  }
  const available = window.brandAccount?.channels ?? ['dtc', 'amazon'];
  const valid = value => available.includes(value);

  function readCookie() {
    return document.cookie.split(';').map(part => part.trim())
      .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  }
  function save(value) {
    if (!valid(value)) return false;
    // The standalone HTML design preview has no HTTP cookie jar.
    if (filePreview || bannerMock) {
      localStorage.setItem(legacyKey, value);
      return true;
    }
    document.cookie = cookieName + '=' + value + '; Path=/; Max-Age=31536000; SameSite=Lax' +
      (location.protocol === 'https:' ? '; Secure' : '');
    return readCookie() === value;
  }
  function read() {
    if (bannerMock) {
      try {
        const saved = localStorage.getItem(legacyKey) || readCookie();
        return valid(saved) ? saved : available[0];
      } catch { return available[0]; }
    }
    const cookie = readCookie();
    if (valid(cookie)) return cookie;
    if (cookie !== undefined) {
      save(available[0]);
      return available[0];
    }
    try {
      const old = localStorage.getItem(legacyKey) || localStorage.getItem('hommio-admin-channel');
      if (valid(old) && (filePreview || save(old))) return old;
    } catch { /* Default for a browser with storage disabled. */ }
    return available[0];
  }
  window.brandChannel = { available, read, save, valid };

  if (!hostedWorkspace || bannerMock) return;
  const authUserId = window.brandAccount?.authUser.id;
  const brandId = window.brandAccount?.customer?.id;
  let leaving = false;
  function checkIdentity(id) {
    if (!id || !authUserId || id === authUserId || leaving) return;
    leaving = true;
    document.documentElement.hidden = true;
    location.reload();
  }
  function signIn() {
    if (leaving) return;
    leaving = true;
    document.documentElement.hidden = true;
    const next = location.pathname + location.search + location.hash;
    location.replace('/login?' + new URLSearchParams({next}));
  }
  const events = typeof BroadcastChannel === 'function' ? new BroadcastChannel('hommio-workspace') : null;
  events?.addEventListener('message', event => {
    checkIdentity(event.data?.authUserId);
    if (event.data === 'logout') signIn();
    if (event.data === 'workspace') location.reload();
    if (event.data === 'channel') window.dispatchEvent(new Event('brand-channel-change'));
    if (brandId != null && event.data?.brandIdentity === brandId) window.dispatchEvent(new Event('brand-identity-change'));
    if (brandId != null && event.data?.shopifyQuikr === brandId) window.dispatchEvent(new Event('shopify-quikr-change'));
    if (brandId != null && event.data?.tokiSettings === brandId) window.dispatchEvent(new Event('toki-settings-change'));
  });
  if (authUserId) events?.postMessage({authUserId});
  window.notifyBrandTabs = event => events?.postMessage(event);

  // Older endpoints also return 401 for read-only operators. Confirm the session
  // with the identity endpoint before redirecting a failed business request.
  const request = window.fetch.bind(window);
  let checking;
  function verifySession() {
    return checking ??= request('/api/auth/me?view=account', {credentials:'same-origin', cache:'no-store'})
      .then(async response => {
        if (response.status === 401) signIn();
        else if (response.ok) {
          const account = await response.json();
          if (brandId != null && account.customer?.id !== brandId) location.reload();
          else checkIdentity(account.authUser?.id);
        }
      })
      .catch(() => {}).finally(() => { checking = undefined; });
  }
  window.fetch = async (input, options) => {
    const target = new URL(input instanceof Request ? input.url : input, location.href);
    if (brandId != null && target.origin === location.origin && target.pathname.startsWith('/api/')) {
      const headers = new Headers(options?.headers ?? (input instanceof Request ? input.headers : undefined));
      headers.set('X-Hommio-Workspace', String(brandId));
      options = {...options, headers};
    }
    const response = await request(input, options);
    if (response.status === 401) {
      const url = new URL(response.url || (input instanceof Request ? input.url : input), location.href);
      if (url.origin === location.origin && url.pathname === '/api/auth/me') signIn();
      else if (url.origin === location.origin && url.pathname.startsWith('/api/')) void verifySession();
    }
    return response;
  };
  window.addEventListener('pagehide', event => {
    if (event.persisted) document.documentElement.hidden = true;
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void verifySession();
  });
})();
