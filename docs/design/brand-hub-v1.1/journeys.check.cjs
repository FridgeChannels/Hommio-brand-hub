const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const start = pathToFileURL(path.resolve(__dirname, 'index.html')).href;

test('Dashboard offers setup destinations, preserves browser history and measures painted sample data', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(start);
    await page.getByRole('heading', { name: 'Brand overview' }).waitFor({timeout: 3000});
    const metric = page.locator('[data-metric="households"] strong');
    assert.match(await metric.innerText(), /\d/);
    await page.getByRole('link', {name:'Import products', exact:true}).first().click();
    assert.match(page.url(), /brand\/resources\/products/);
    await page.goBack();
    await metric.waitFor();
    await page.getByRole('link',{name:'View orders',exact:true}).click();
    await page.getByRole('heading',{name:/Order/i}).first().waitFor();
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Dashboard',exact:true}).click();
    await metric.waitFor();
    const errors = await page.locator('main').getByText('Page unavailable').count();
    assert.equal(errors, 0);
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('button',{name:'Open navigation'}).click();
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Batches',exact:true}).click();
    assert.match(page.url(), /brand\/magnets\/batches/);
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'运营配置',exact:true}).waitFor();
    assert.match(await page.locator('#topbar .bread').innerText(), /运营配置/);
    await page.getByRole('button',{name:'Open navigation'}).click();
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Campaigns',exact:true}).click();
    assert.match(await page.locator('#topbar .bread').innerText(), /运营配置/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth), true);
  } finally {
    await browser.close();
  }
});

test('first-run setup returns to its next task and a completed workspace opens the daily dashboard',async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    const faults=[];page.on('pageerror',error=>faults.push(error.message));
    page.setDefaultTimeout(4500);
    const paint=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
    const startUp=process.env.BRAND_HUB_URL||start;
    await page.goto(startUp,{waitUntil:'domcontentloaded'});
    const households=page.locator('[data-metric="households"] strong');
    await households.getByText('3,015',{exact:true}).waitFor();
    console.log('Dashboard direct · 3,015 sample households · '+Math.round(await paint())+' ms');
    for(const [task,action] of [['Import products','Sync products'],['Import coupons','Import coupons']]){
      await page.getByRole('link',{name:task,exact:true}).click();
      await page.getByRole('button',{name:action,exact:true}).click();
      if(task==='Import coupons'){
        await page.getByRole('link',{name:'Shopify',exact:true}).click();
        await page.getByRole('checkbox',{name:'Select Coffee club welcome',exact:true}).check();
      }else await page.getByRole('button',{name:'Review import',exact:true}).click();
      await page.getByRole('button',{name:'Confirm import',exact:true}).click();
      await page.evaluate(()=>document.addEventListener('click',()=>{window.testClickAt=performance.now();},{once:true,capture:true}));
      await page.getByRole('link',{name:'Back to Dashboard',exact:true}).click();
      await households.getByText('3,015',{exact:true}).waitFor();
      console.log('Return from '+task+' · visible '+Math.round(await paint()-await page.evaluate(()=>window.testClickAt))+' ms after click');
    }
    await page.getByRole('link',{name:'Set brand identity',exact:true}).click();
    await page.getByRole('button',{name:'Save brand identity',exact:true}).click();
    assert.equal(await page.locator('.setup-panel,.setup-reminder').count(),0);
    await page.reload();
    await page.getByRole('heading',{name:'Household activity',exact:true}).waitFor();
    assert.equal(await page.locator('.setup-panel,.setup-reminder').count(),0);
    await page.getByLabel('Dashboard reporting period').selectOption('7');
    assert.notEqual(await households.innerText(),'3,015');
    assert.deepEqual(faults,[]);
  }finally{await browser.close();}
});
