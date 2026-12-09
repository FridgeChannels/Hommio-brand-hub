const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');
const sharp = require('sharp');

const origin = 'http://127.0.0.1:4180';
const paths = { products: '/brand/resources/products', orders: '/brand/orders' };
const shell = readFileSync(join(__dirname, 'index.html'), 'utf8')
  .replace('<head>', '<head><base href="/brand-ui-assets/">');

async function routeWorkspace(page, brand = {}) {
  await page.route(url => url.origin === origin && url.pathname.startsWith('/brand/'), route =>
    route.request().resourceType() === 'document'
      ? route.fulfill({ contentType: 'text/html', body: shell }) : route.continue());
  const responses = {
    '/api/auth/me': { customer: { id: 826, nickname: 'Visual fixture' }, access: { canWriteConfig: true } },
    '/api/brand/identity': { brand },
    '/api/admin/integration-status': { providers: { shopify: { status: 'connected' } } },
    '/api/brand-config': { shopify: { shopDomain: 'qa-shop.myshopify.com', hasAccessToken: true, status: 'active' } },
    '/api/admin/orders': { orders: [{ id: 'ORDER-8802', template: 'QA magnet', quantity: 89, stage: 'delivered', createdAt: '2026-12-04' }] },
    '/api/admin/batches': { defaultCapacity: 1000, orders: [] },
    '/api/admin/products': { products: [
      { id: 'oats', name: 'Design system oats', title: 'Design system oats', sku: 'OATS-1', price: '7.00', tags: [] },
      { id: 'tea', name: 'Design system tea', title: 'Design system tea', sku: 'TEA-2', price: '9.00', tags: [] },
    ], canWrite: true },
  };
  await page.route('**/api/**', route => {
    const payload = responses[new URL(route.request().url()).pathname];
    return route.fulfill(payload ? { json: payload } : { status: 404, json: { error: 'No fixture' } });
  });
}

async function appearance(control) {
  return control.evaluate(element => {
    const css = getComputedStyle(element);
    return {
      background: css.backgroundColor, shadow: css.boxShadow, font: css.fontFamily,
      radius: css.borderTopLeftRadius, border: css.borderTopWidth, padding: css.padding,
      height: element.getBoundingClientRect().height, outline: css.outlineWidth, offset: css.outlineOffset,
    };
  });
}

async function painted(field) {
  await field.waitFor();
  return field.evaluate(element => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const rect = element.getBoundingClientRect();
      resolve(rect.bottom > 0 && rect.top < innerHeight ? performance.now() : Infinity);
    }))));
}

test('transparent sidebar logos fill the wordmark in white, while opaque logos retain their tile', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
    const canvases = { transparent:'#00000000', opaque:'#ffffff' };
    const art = await sharp({create:{width:60,height:22,channels:3,background:'#052449'}}).png().toBuffer();
    for (const [variant,background] of Object.entries(canvases)) {
      const logo = await sharp({create:{width:110,height:36,channels:4,background}})
        .composite([{input:art,left:9,top:4}]).png().toBuffer();
      await page.route(`https://brand.example/${variant}.png`, route=>route.fulfill({body:logo,contentType:'image/png',
        headers:{'Access-Control-Allow-Origin':'*'}}));
    }
    const brand = {brandName:'Sidebar fixture',brandLogo:'https://brand.example/transparent.png'};
    await routeWorkspace(page,brand);
    const link = page.getByRole('link',{name:'Hommio Brand Hub Analytics',exact:true});
    const logo = link.getByRole('img',{name:brand.brandName,exact:true});
    for (const [width, zoom, channel] of [[809,1,'dtc'],[1259,1,'dtc'],[1920,1,'amazon'],[1150,1.5,'dtc']]) {
      await page.setViewportSize({width,height:885});
      await page.goto(origin+paths.products+'?channel='+channel);
      await page.evaluate(value=>{document.body.style.zoom=value;},zoom);
      await logo.evaluate(img=>img.decode());
      await link.evaluate(anchor=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const alignment = await logo.evaluate(img=>{
        const bounds=img.parentElement.getBoundingClientRect(), sidebar=img.closest('#sidebar').getBoundingClientRect();
        return {offset:(bounds.left+bounds.right-sidebar.left-sidebar.right)/2,position:getComputedStyle(img).objectPosition};
      });
      assert.ok(Math.abs(alignment.offset)<1,`Logo centered in the sidebar at ${width}px and ${zoom*100}% zoom`);
      assert.equal(alignment.position,'50% 50%');
      assert.equal((await appearance(link)).background,'rgba(0, 0, 0, 0)');
      const {data,info} = await sharp(await link.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true});
      let left=info.width,right=-1,top=info.height,bottom=-1;
      for(let y=0;y<info.height;y++){
        for(let x=0;x<info.width;x++){
          const offset=(y*info.width+x)*3;
          if(data[offset]<245||data[offset+1]<245||data[offset+2]<245)continue;
          left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
      }
      assert.ok(right-left+1 >= info.width*0.92,'the visible logo fills the frame width');
      assert.ok(Math.abs(left+right+1-info.width)<=2,'the visible logo is centered horizontally');
      assert.ok(Math.abs(top+bottom+1-info.height)<=2,'the visible logo is centered vertically');
      assert.ok(Math.abs((right-left+1)/(bottom-top+1)-60/22)<0.14,'the logo keeps its aspect ratio');
      assert.deepEqual(Array.from(data.subarray(0,3)),[10,10,10],'the sidebar shows through the image corners');
    }
    brand.brandLogo='https://brand.example/opaque.png';
    await page.reload();
    await logo.evaluate(img=>img.decode());
    assert.equal((await appearance(link)).background,'rgb(255, 255, 255)');
    assert.equal(await logo.evaluate(img=>getComputedStyle(img).filter),'none');
  } finally {
    await browser.close();
  }
});

test('DS01 renders the Shopify visual rules on the existing Products workflow', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [width, zoom] of [[809, 1], [1440, 1], [1920, 1], [1150, 1.5]]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
      page.setDefaultTimeout(5000);
      await routeWorkspace(page);
      await page.goto(origin + paths.products + '?channel=dtc', { waitUntil: 'domcontentloaded' });
      await page.evaluate(value => { document.body.style.zoom = value; }, zoom);
      const product = page.getByText('Design system oats', { exact: true });
      const direct = await painted(product);
      const title = page.getByRole('heading', { name: 'Products', exact: true });
      assert.equal((await appearance(page.locator('#sidebar'))).background, 'rgb(10, 10, 10)');
      assert.equal((await appearance(page.locator('.workspace-main'))).radius, '16px');
      assert.match((await appearance(title)).font, /ShopifyInter/);
      assert.equal(await title.evaluate(element => getComputedStyle(element).fontSize), '26px');
      assert.equal(await page.evaluate(async () => (await document.fonts.load('13px ShopifyInter')).some(font => font.status === 'loaded')), true);

      const sync = page.getByRole('button', { name: 'Sync products', exact: true });
      const button = await appearance(sync);
      assert.equal(button.background, 'rgb(16, 16, 16)');
      assert.equal(button.radius, '9999px');
      assert.equal(button.height, 28 * zoom);
      assert.equal(button.padding, '4px 12px 4px 6px');
      assert.equal(button.border, '0px');
      assert.notEqual(button.shadow, 'none');

      const search = page.getByPlaceholder('Search Product');
      await search.fill('TEA-2');
      await page.getByText('Design system tea', { exact: true }).waitFor();
      await product.waitFor({ state: 'hidden' });
      await search.clear();
      await product.waitFor();

      await page.keyboard.press('Tab');
      await sync.focus();
      assert.equal(await sync.evaluate(element => element.matches(':focus-visible')), true);
      const focus = await appearance(sync);
      assert.equal(focus.outline, '2px');
      assert.ok(Math.abs(parseFloat(focus.offset) * zoom - Math.floor(zoom)) < 0.01);
      await sync.click();
      const dialog = page.getByRole('dialog', { name: 'Sync products' });
      await dialog.waitFor();
      assert.equal((await appearance(dialog)).radius, '24px');
      const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
      const secondary = await appearance(cancel);
      assert.equal(secondary.background, 'rgb(235, 235, 235)');
      assert.equal(secondary.border, '0px');
      await cancel.click();
      await dialog.waitFor({ state: 'hidden' });

      const nav = page.getByRole('navigation', { name: 'Main navigation' });
      await nav.getByRole('link', { name: 'Orders', exact: true }).click();
      await page.getByRole('cell', { name: '89', exact: true }).waitFor();
      await page.evaluate(() => document.addEventListener('click', event => { window.fixtureNavStart = event.timeStamp; }, { capture: true, once: true }));
      await nav.getByRole('link', { name: 'Products', exact: true }).click();
      const switched = await painted(product) - await page.evaluate(() => window.fixtureNavStart);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.ok(direct < 1000 && switched >= 0 && switched < 1000);
      console.log(`Products fixture ${width}px @ ${zoom}: direct ${Math.round(direct)}ms, sidebar ${Math.round(switched)}ms`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test('DS01 retains configured brand color and the existing sign-in entry', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await routeWorkspace(page, { primaryColor: '#4FE9EB', secondaryColor: '#F4F5F6' });
    await page.goto(origin + paths.products + '?channel=dtc');
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--cta') === '#4FE9EB');
    const sync = await appearance(page.getByRole('button', { name: 'Sync products', exact: true }));
    assert.equal(sync.background, 'rgb(79, 233, 235)');
    assert.equal(sync.radius, '9999px');
    await page.goto(origin + '/login?redirectedFrom=' + encodeURIComponent(paths.products));
    const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
    await signIn.waitFor();
    const login = await appearance(signIn);
    assert.equal(login.radius, '9999px');
    assert.ok(login.height >= 44);
    assert.equal(login.background, 'rgb(16, 16, 16)');
  } finally {
    await browser.close();
  }
});
