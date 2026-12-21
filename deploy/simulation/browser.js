// Loaded before the normal card bundle, exclusively on the simulation origin.
(() => {
  const key = 'hommio.simulation.visit';
  const sn = location.pathname.split('/')[2];
  let visit;
  try { visit = JSON.parse(sessionStorage.getItem(key)); } catch {}
  if (!visit || visit.sn !== sn) { location.replace('/sim/p/'+encodeURIComponent(sn)); return; }
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const prefix = '/api/consumer/cards/'+sn;
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (url.origin !== location.origin || !url.pathname.startsWith(prefix+'/') || method !== 'POST') return fetchOriginal(input,init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    let payload;
    try { payload = JSON.parse(init?.body); } catch {}
    const now = performance.timeOrigin+performance.now();
    // The observer freezes its timestamp when the action occurs, before waiting for capability.
    const occurred = url.pathname.endsWith('/observation') && Number.isFinite(Date.parse(payload?.time)) ? Date.parse(payload.time) : now;
    headers.set('x-sim-visit',visit.token);
    headers.set('x-sim-elapsed',String(Math.max(0,Math.round(occurred-visit.clientStart))));
    headers.set('x-sim-executed',new Date(occurred).toISOString());
    headers.set('x-sim-action',crypto.randomUUID());
    return fetchOriginal(input,{...init,headers});
  };
})();
