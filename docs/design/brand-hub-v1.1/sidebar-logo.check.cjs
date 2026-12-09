const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');
const sharp = require('sharp');

const origin = 'http://127.0.0.1:4180';
const paths = { products: '/brand/resources/products' };
const shell = readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');

async function routeWorkspace(page, brand) {
  await page.route(url=>url.origin===origin && url.pathname.startsWith('/brand/'),route=>
    route.fulfill({contentType:'text/html',body:shell}));
  await page.route('**/api/**',route=>{
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/brand/identity') return route.fulfill({json:{brand}});
    if (path === '/api/auth/me') return route.fulfill({json:{
      customer:{id:826,nickname:'Logo fixture'},authUser:{id:'fixture'},access:{canWriteConfig:true},channels:['dtc','amazon'],
    }});
    return route.fulfill({json:{products:[]}});
  });
}

test('transparent sidebar logos are white over the sidebar, while opaque logos retain their tile', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
    const canvases = { transparent:'#00000000', opaque:'#ffffff' };
    const art = await sharp({create:{width:60,height:22,channels:3,background:'#052449'}}).png().toBuffer();
    for (const [variant,background] of Object.entries(canvases)) {
      const logo = await sharp({create:{width:110,height:36,channels:4,background}})
        .composite([{input:art,left:25,top:7}]).png().toBuffer();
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
      assert.equal(await link.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
      const image = await sharp(await link.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true});
      const pixel=(x,y)=>Array.from(image.data.subarray((y*image.info.width+x)*3,(y*image.info.width+x)*3+3));
      assert.deepEqual(pixel(1,1),[10,10,10],'the sidebar shows through the image corners');
      assert.deepEqual(pixel(Math.floor(image.info.width/2),Math.floor(image.info.height/2)),[255,255,255],'the mark is white');
    }
    brand.brandLogo='https://brand.example/opaque.png';
    await page.reload();
    await logo.evaluate(img=>img.decode());
    assert.equal(await link.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
    assert.equal(await logo.evaluate(img=>getComputedStyle(img).filter),'none');
  } finally {
    await browser.close();
  }
});
