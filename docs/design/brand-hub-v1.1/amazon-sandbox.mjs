import { readAmazonSandbox } from '../../../src/services/amazon-catalog.service.ts';

const path = '/dev/amazon-sandbox';
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function page(content) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Amazon sandbox · HOMMIO</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f6f5;color:#20201f;font:16px/1.5 system-ui}
main{max-width:620px;margin:6vh auto;padding:clamp(20px,5vw,42px);background:white;border:1px solid #ddd;border-radius:22px}
small{font-weight:650;letter-spacing:1.5px;color:#994121}h1{font-size:28px;margin:12px 0}
p{background:#edf4f6;padding:14px;border-radius:10px;color:#305563}label,dt{display:block;font-weight:550;margin-top:16px}
input{display:block;width:100%;padding:11px;border:1px solid #aaa;border-radius:9px;margin-top:5px}
button,a{display:inline-block;border:none;background:#222;color:white;text-decoration:none;border-radius:24px;font:inherit;padding:11px 22px;margin-top:20px;cursor:pointer}
dd{margin:4px 0;overflow-wrap:anywhere}[role=alert]{background:#fff1ec;color:#852d17}
</style><main><small>HOMMIO / AMAZON US</small><h1>Catalog sandbox</h1>
<p>Static Amazon sample only. Credentials are used once. No product or account changes are saved.</p>${content}</main></html>`;
}

export async function serveSandbox(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (req.method === 'GET') {
    return res.end(page(`<form method="post" action="${path}" autocomplete="off">
      <label>LWA client ID<input name="clientId" required maxlength="500" autocomplete="off"></label>
      <label>Client secret<input type="password" name="clientSecret" required maxlength="1500" autocomplete="off"></label>
      <label>Refresh token<input type="password" name="refreshToken" required maxlength="4000" autocomplete="off"></label>
      <button>Read sample product</button></form>`));
  }
  if (req.method !== 'POST' || req.headers.origin !== 'http://' + req.headers.host ||
      req.headers['content-type'] !== 'application/x-www-form-urlencoded') return res.writeHead(403).end();
  const back = `<a href="${path}">New request</a>`;
  let body = '';
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    body += chunk;
    if (body.length > 20000) {
      req.resume();
      return res.writeHead(413).end();
    }
  }
  const form = new URLSearchParams(body);
  const [clientId,clientSecret,refreshToken] = ['clientId','clientSecret','refreshToken'].map(k=>form.get(k)?.trim());
  if (!clientId || !clientSecret || !refreshToken) return res.writeHead(400).end(page('<p role="alert">All credentials are required.</p>'+back));
  try {
    const item = await readAmazonSandbox({clientId,clientSecret,refreshToken});
    const fields = {ASIN:item.asin, Title:item.title, Brand:item.brand, Category:item.classifications.join(', '), Type:item.product_types.join(', ')};
    res.end(page('<dl>'+Object.entries(fields).map(([k,v])=>`<dt>${k}</dt><dd>${escape(v || '—')}</dd>`).join('')+'</dl>'+back));
  } catch (error) {
    const message = /^Amazon (could not |did not |denied |catalog request )/.test(error.message)
      ? error.message : 'Could not read the sandbox response.';
    res.writeHead(502).end(page('<p role="alert">'+escape(message)+'</p>'+back));
  }
}
