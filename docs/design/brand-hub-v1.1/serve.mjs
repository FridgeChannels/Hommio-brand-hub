// The dev entry serves the live workspace. Run this file directly for the design preview.
import 'tsx/esm';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {serveQuikrDiscovery} from './quikr-discovery.mjs';
const preview = Boolean(process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url);
const port = Number(process.argv[2] || process.env.PORT || 4180);
process.env.PORT = String(port);
const { handleRequest } = await import('../../../src/index.ts');
const { handleTokiCouponTest } = await import('../../../src/api/toki-coupon-test.ts');
const { brandWorkspaceDestination } = await import('../../../src/api/brand-workspace-routes.ts');
const { serveProteinSeries } = await import('./protein-series.mjs');
const { handleAdminProductsApi } = await import('../../../src/api/admin-products.ts');
const { handleAdminRecipesApi } = await import('../../../src/api/admin-recipes.ts');
const { handleAuthLogin } = await import('../../../src/api/auth/handlers.ts');
const { primeSessionVerification } = await import('../../../src/lib/auth/getCurrentCustomer.ts');
const { brandChannelCookie } = await import('../../../src/api/brand-channel.ts');
const { serveStatic } = await import('../../../src/api/serve-static.ts');
const { errorJson, json } = await import('../../../src/api/http.ts');
const { generateBannerArtwork } = await import('../../../src/services/campaign-banner.service.ts');
import { readFile } from 'node:fs/promises';

const bannerMock = !preview && process.env.NODE_ENV !== 'production' && process.env.HOMMIO_BANNER_MOCK === '1';
const mockBannerPath = /^\/brand\/magnets\/campaigns(?:\/[a-z0-9-]+)*\/?$/i;
const mockAccount = {authUser:{id:'banner-sample'},customer:{id:0,nickname:'Sample Brand'},access:{canWriteConfig:true},channels:['dtc','amazon']};

const assets = new Map([
  ['workspace-context.js','text/javascript'],
  ['help-center.js','text/javascript'],['help-center.css','text/css'],['help-guide.js','text/javascript'],
  ['community.js','text/javascript'],['community.css','text/css'],
  ['community-amazon.js','text/javascript'],
  ['platform-icons/amazon.svg','image/svg+xml'],
  ['platform-icons/instagram.svg','image/svg+xml'],
  ['platform-icons/tiktok.svg','image/svg+xml'],
  ['platform-icons/youtube.svg','image/svg+xml'],
  ['platform-icons/x.svg','image/svg+xml'],
  ['platform-icons/facebook.svg','image/svg+xml'],
  ['platform-icons/reddit.svg','image/svg+xml'],

  ['community-samples/peanut-cup-hero.webp','image/webp'],
  ['community-samples/brownie-hero.webp','image/webp'],
  ['community-samples/blueberry-hero.webp','image/webp'],
  ['community-samples/lemon-hero.webp','image/webp'],
  ['community-samples/peanut-cup-poster.webp','image/webp'],
  ['community-samples/blueberry-bite.webp','image/webp'],
  ['community-samples/peanut-cup-bar.webp','image/webp'],
  ['community-samples/brownie-bar.webp','image/webp'],
  ['community-samples/blueberry-bar.webp','image/webp'],

  ['quikr-destinations.js','text/javascript'],
  ['protein-series.css','text/css'],['hub.js','text/javascript'],['resources.js','text/javascript'],['magnets.js','text/javascript'],['order-record.js','text/javascript'],
  ['insights.js','text/javascript'],['settings-native.js','text/javascript'],['tokens.css','text/css'],['hub.css','text/css'],
  ['resources.css','text/css'],['magnets.css','text/css'],['insights.css','text/css'],
  ['survey-question-library.js','text/javascript'],['survey-question-presets.js','text/javascript'],
  ['hommio.png','image/png'],['fieldwork-cards.webp','image/webp'],['shopify-logo.png','image/png'],
  ['identity-colors.js','text/javascript'],['identity-colors.css','text/css'],['palette/color-tools.js','text/javascript'],
  ['consumer-preview.js','text/javascript'],['component-preview.js','text/javascript'],
  ['amazon-resources.js','text/javascript'],['resource-operations.js','text/javascript'],['coupon-parity.js','text/javascript'],['coupon-parity.css','text/css'],
  ['points.js','text/javascript'],['points.css','text/css'],
  ['coupon-workbook.js','text/javascript'],['metric-library.js','text/javascript'],['setup-rules.js','text/javascript'],
  ['operations.js','text/javascript'],['operations.css','text/css'],['segments.js','text/javascript']
]);
const localOrigins = ['http://localhost:'+port, 'http://127.0.0.1:'+port];
const loginOrigins = new Set(localOrigins);
const qaLoginOrigin = URL.parse(process.env.HOMMIO_DEV_LOGIN_ORIGIN ?? '');
if (!preview && qaLoginOrigin?.protocol === 'https:' && qaLoginOrigin.href === `${qaLoginOrigin.origin}/`) {
  loginOrigins.add(qaLoginOrigin.origin);
}
const signInAssets = new Set(['/brand-ui-assets/tokens.css','/brand-ui-assets/hub.css','/brand-ui-assets/login.css','/brand-ui-assets/hommio.png']);
const server = http.createServer(async (request,response) => {
  const url = new URL(request.url || '/', 'http://localhost');
  const {pathname} = url;
  if (pathname === '/dev/amazon-sandbox/community-preview' || pathname === '/dev/amazon-sandbox' || pathname === '/dev/amazon-sandbox/catalog') {
    if (preview || process.env.NODE_ENV === 'production' || request.socket.remoteAddress !== '127.0.0.1' ||
        !localOrigins.includes('http://' + request.headers.host)) return response.writeHead(404).end();
    try {
      if (pathname.endsWith('/community-preview')) {
        if (request.method !== 'GET') return response.writeHead(405).end();
        const {serveCommunityPreview}=await import('./sandbox-community-preview.mjs');
        return await serveCommunityPreview(response);
      }
      if (pathname.endsWith('/catalog')) {
        const {handleSandboxCatalog} = await import('./sandbox-catalog.mjs');
        return await handleSandboxCatalog(request, response);
      }
      const {serveSandbox} = await import('./amazon-sandbox.mjs');
      return await serveSandbox(request, response);
    } catch {
      return response.writeHead(500).end();
    }
  }
  if (!preview && process.env.NODE_ENV !== 'production' && request.method === 'GET' &&
      pathname === '/preview/community-agreement' && localOrigins.includes('http://' + request.headers.host) &&
      request.socket.remoteAddress === '127.0.0.1') {
    try {
      const {communityAgreementPreview} = await import('./community-agreement-preview.mjs');
      await communityAgreementPreview(response);
    } catch {
      response.writeHead(503).end('Local Community preview could not be loaded.');
    }
    return;
  }
  if (bannerMock && ['GET','HEAD'].includes(request.method) && mockBannerPath.test(pathname)) {
    try {
      const html = (await readFile(new URL('index.html',import.meta.url),'utf8'))
        .replace('<html lang="en">','<html lang="en" data-banner-mock="workspace">')
        .replace('<head>',`<head><base href="/brand-ui-assets/">
          <script id="brand-account" type="application/json">${JSON.stringify(mockAccount)}</script>
          <script src="./banner-ai-mock.js"></script>`)
        .replace('href="#content"', `href="${pathname}#content"`);
      response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(html);
    } catch {
      response.writeHead(503).end('Banner sample workspace could not be loaded.');
    }
    return;
  }
  if (pathname === '/api/auth/login' && request.method === 'POST') {
    if (!loginOrigins.has(request.headers.origin)) {
      response.writeHead(403).end();
      return;
    }
    response.setHeader('Cache-Control','private, no-store');
    await handleAuthLogin(request,response);
    return;
  }
  if (!preview) {
    if (await handleTokiCouponTest(request,response,pathname,port)) return;
    await handleRequest(request,response);
    return;
  }
  if ((pathname === '/' || pathname === '/login') && (url.searchParams.has('code') || url.searchParams.has('token_hash'))) {
    await handleRequest(request,response);
    return;
  }
  if (request.method === 'GET' || request.method === 'HEAD') {
    const destination=brandWorkspaceDestination(pathname,url.searchParams);
    if(destination){
      if (['dtc','amazon'].includes(destination.channel)) response.setHeader('Set-Cookie',brandChannelCookie(destination.channel));
      response.writeHead(302,{Location:destination.path,'Cache-Control':'no-store'}).end();
      return;
    }
  }
  if (pathname === '/api/preview/campaigns/banner' && request.method === 'POST') {
    if (!localOrigins.includes(request.headers.origin)) {
      response.writeHead(403).end();
      return;
    }
    response.setHeader('Cache-Control','private, no-store');
    try {
      const image=await generateBannerArtwork(480);
      json(response,200,{imageUrl:'data:image/png;base64,'+image.toString('base64')});
    } catch(error) {
      errorJson(response,400,error instanceof Error?error.message:'Could not generate the Banner.');
    }
    return;
  }
  if (request.method === 'GET' && pathname === '/api/admin/products' && url.searchParams.get('view') === 'catalog') {
    response.setHeader('Cache-Control','private, no-store');
    await handleAdminProductsApi(request,response,pathname,url);
    return;
  }
  if (pathname === '/api/admin/recipes' && url.searchParams.get('view') === 'published') {
    if (request.method === 'POST' && !localOrigins.includes(request.headers.origin)) {
      response.writeHead(403).end();
      return;
    }
    response.setHeader('Cache-Control','private, no-store');
    await handleAdminRecipesApi(request,response,pathname,url);
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    await handleRequest(request,response);
    return;
  }
  if (pathname === '/brand/protein-bars') {
    await serveProteinSeries(request,response,url);
    return;
  }
  if (pathname === '/api/preview/quikr-destinations' && request.method === 'GET') {
    await serveQuikrDiscovery(request,response,url);
    return;
  }
  if (pathname === '/login' || signInAssets.has(pathname) || /^\/dashboard-assets\/login-[A-Z0-9]+\.js$/.test(pathname)) {
    if (!await serveStatic(pathname,response)) response.writeHead(404).end();
    return;
  }
  const filename = pathname.slice(1);
  if(pathname==='/' || pathname==='/index.html' || pathname.startsWith('/brand/')){
    const html=(await readFile(new URL('index.html',import.meta.url),'utf8')).replace('<head>', '<head>\n  <base href="/">');
    response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(html);
    return;
  }
  if (/^(?:recipe-(?:editor|preview|presentation)\.(?:js|css)|recipe-ingredients\/[a-z-]+\.webp)$/.test(filename)) {
    await serveStatic('/brand-ui-assets/' + filename, response);
    return;
  }
  const type=assets.get(filename);
  if(!type){await handleRequest(request,response);return;}
  try{
    const data=await readFile(new URL(filename,import.meta.url));
    response.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache'}).end(data);
  }catch{response.writeHead(404).end();}
});
if (!preview && !bannerMock) {
  const {startBannerJobs}=await import("../../../src/services/banner-ai.ts");
  server.once("close",startBannerJobs());
}
void primeSessionVerification();
setInterval(primeSessionVerification,9*60_000).unref();
server.listen(port,'127.0.0.1',()=>console.log('Brand Hub pages and backend at http://127.0.0.1:'+server.address().port+'/brand/analytics'));
