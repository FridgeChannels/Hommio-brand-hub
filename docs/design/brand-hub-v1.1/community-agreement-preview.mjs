// Development-only fixture. Reuse the hosted Community components and the contract they display.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { communityAgreementText as text, communityAgreementVersion as version } from '../../../src/hommio/community-agreement.ts';

function preview(terms) {
  const path = location.pathname;
  const base = '/brand/resources/community';
  const key = 'hommio.local.community.preview.' + terms.sha256;
  const brandDisabled = sessionStorage.getItem(key + ".off") === "1";
  const receipt = JSON.parse(sessionStorage.getItem(key) || 'null');
  history.replaceState(null,'',path + '#' + base);
  window.brandAccount = {customer:{id:terms.brand,nickname:terms.brandName},authUser:{id:terms.actor},
    access:{canWriteConfig:true},channels:['dtc']};
  window.brandChannel = {available:['dtc'],read:()=>'dtc',valid:v=>v==='dtc',save:()=>false};
  window.fetch = async (input,init={})=>{
    const url = new URL(input.url || input,location.origin);
    const view = url.searchParams.get('view');
    if(url.pathname === '/api/auth/me') return Response.json(window.brandAccount);
    if(url.pathname !== '/api/admin/community') return Response.json({},{status:404});
    if(view === 'agreement') {
      if(init.method !== 'POST') return Response.json({...terms,receipt});
      const body = JSON.parse(init.body);
      if(receipt && body.confirmed && ['turn-off','turn-on'].includes(body.action)){
        const enabled = body.action === 'turn-on';
        sessionStorage.setItem(key + '.off',enabled?'0':'1');
        return Response.json({enabled});
      }
      if(!body.accepted || body.sha256 !== terms.sha256) return Response.json({},{status:409});
      const sample = {preview:true,id:'LOCAL-'+crypto.randomUUID(),brand_name:terms.brandName,
        customer_id:terms.brand,auth_user_id:terms.actor,channel:'dtc',accepted_at:new Date().toISOString(),
        version:terms.version,agreement_text:terms.text,sha256:terms.sha256,accepted:true};
      sessionStorage.setItem(key,JSON.stringify(sample));
      return Response.json({receipt:sample});
    }
    if(init.method === 'POST') return Response.json({error:'Discovery is read-only in this preview.'},{status:403});
    if(view === 'discovery-status') return Response.json({syncStatus:null});
    return Response.json({enabled:!!receipt&&!brandDisabled,brandDisabled,channel:'dtc',posts:[],
      discovery:{revision:0,criteria:{platforms:[],keywords:[],hashtags:[],accounts:[]}}});
  };
  document.addEventListener('DOMContentLoaded',()=>{
    // Keep the successful activation reload inside this fixture.
    const href = window.Hub.href;
    window.Hub.href = route => route === base+'/discovery' ? path+'?activated=1' : href(route);
    document.getElementById('reset-community').onclick = ()=>{
      sessionStorage.removeItem(key);
      sessionStorage.removeItem(key + '.off');
      location.replace(path + '?reset=' + Date.now());
    };
  });
}

export async function communityAgreementPreview(res) {
  const terms = {brand:1,actor:'local-preview',brandName:'Local Preview',available:true,text,version,
    sha256:createHash('sha256').update(text).digest('hex')};
  const shell = await readFile(new URL('index.html',import.meta.url),'utf8');
  // Skip unrelated editor and reporting bundles on the local preview route.
  const scripts = new Set(['workspace-context','workspace-time','hub','palette/color-tools','identity-colors',
    'resource-operations','resources','community-amazon','settings-native','community']);
  const html = shell.replace(/<script [^>]*src="\.\/([^"]+)\.js"><\/script>/g,
    (tag, name) => scripts.has(name) ? tag : '').replace('<script src="./workspace-context.js"></script>',()=>`
    <base href="/brand-ui-assets/">
    <script>(${preview.toString()})(${JSON.stringify(terms).replaceAll('<','\\u003c')})</script>
    <style>
      #preview-info { display:flex; gap:16px; align-items:center; justify-content:space-between;
        padding:10px 24px; background:#e6f4fa; color:#16425b; font-size:14px; }
      #sidebar, #topbar { pointer-events:none; opacity:.65; }
    </style>`)
    .replace('<main id="content"',`<div id="preview-info"><span><strong>Local preview</strong> · No legal acceptance or live changes</span>
      <button type="button" class="btn secondary" id="reset-community">Reset preview</button></div><main id="content"`)
    .replace('id="sidebar"','id="sidebar" inert').replace('id="topbar"','id="topbar" inert');
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; form-action 'none'; frame-ancestors 'none'"});
  res.end(html);
}
