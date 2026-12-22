const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

test('Account manages existing accounts and switches between Admin and Member', async () => {
  const browser = await chromium.launch({channel: process.env.HUB_CHROME_CHANNEL || 'chrome'});
  const origin = 'http://127.0.0.1:4180';
  const path = '/brand/settings/account';
  const shell = readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
  try {
    const page = await browser.newPage({viewport:{width:1440,height:960}});
    page.setDefaultTimeout(4000);
    const team = {members:[{id:'one',email:'alex@example.test'}], workspaces:[{id:'two',name:'Shared store'}]};
    let member = false;
    await page.route(origin+'/brand/**', route => {
      const account = {authUser:{id:'person',email:'admin@example.test'}, channels:['dtc'],
        customer:{id:member?9:7,nickname:member?'Shared store':'My store'},
        access:{role:member?'Member':'Admin',canWriteConfig:true,canWriteBrandInfo:!member}};
      return route.fulfill({contentType:'text/html',body:shell.replace('<script src="./workspace-context.js">',
        '<script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script><script src="./workspace-context.js">')});
    });
    await page.route(origin+'/api/**', route => route.fulfill({json:{}}));
    await page.route(origin+'/api/brand/members', route => {
      const req = route.request();
      const input = req.postDataJSON() || {};
      if (req.method() === 'POST') assert.equal(req.headers()['x-hommio-workspace'],member?'9':'7');
      if (input.action === 'add') team.members.push({id:'new',email:input.email});
      if (input.action === 'remove') team.members = team.members.filter(row => row.id !== input.id);
      if (input.action === 'open') member = true;
      if (input.action === 'home') member = false;
      return route.fulfill({json:team});
    });
    const button = name => page.getByRole('button',{name,exact:true});
    const first = page.getByText('alex@example.test',{exact:true});
    await page.goto(origin+path,{waitUntil:'commit'});
    await first.waitFor();
    const direct = await page.evaluate(() => performance.now());
    await page.locator('#nav-settings a[href$="/settings/identity"]').click();
    const start = await page.evaluate(() => performance.now());
    await page.locator('#nav-settings a[href$="/settings/account"]').click();
    await first.waitFor();
    const switched = await page.evaluate(() => performance.now()) - start;
    console.log('First member visible (ms)', {direct, switched});
    for (const [width,zoom] of [[809,1],[1150,1.5],[1920,1],[1440,1]]) {
      await page.setViewportSize({width,height:960});
      await page.evaluate(value => { document.body.style.zoom = value; },zoom);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.ok(await button('Add member').isVisible());
    }
    await page.getByLabel('Member email').fill('new@example.test');
    await button('Add member').click();
    await page.getByText('new@example.test',{exact:true}).waitFor();
    await button('Remove').last().click();
    await button('Remove member').click();
    await page.getByText('new@example.test',{exact:true}).waitFor({state:'detached'});
    await button('Open workspace').click();
    await button('Return to my workspace').waitFor();
    await page.getByText('Member',{exact:true}).waitFor();
    assert.equal(await button('Add member').count(),0);
    assert.equal(await page.locator('#nav-settings a[href*="integrations"]').count(),0);
    await button('Return to my workspace').click();
    await first.waitFor();
    assert.equal(member,false);
  } finally { await browser.close(); }
});
