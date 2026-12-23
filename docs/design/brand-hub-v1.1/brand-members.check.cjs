const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const path = '/brand/settings/account';
const shell = readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
function accountPage(account) {
  return {contentType:'text/html',body:shell.replace('<script src="./workspace-context.js">',
    '<script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script><script src="./workspace-context.js">')};
}

test('Account manages existing accounts and switches between Admin and Member', async () => {
  const browser = await chromium.launch({channel: process.env.HUB_CHROME_CHANNEL || 'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:960},timezoneId:'America/Los_Angeles'});
    page.setDefaultTimeout(4000);
    const team = {members:[{id:'one',email:'alex@example.test'}], workspaces:[{id:'two',name:'Shared store'}]};
    let member = false, loginId='person';
    await page.route(origin+'/brand/**', route => {
      const account = {authUser:{id:loginId,email:'admin@example.test'}, channels:['dtc'],
        customer:{id:member?9:7,nickname:member?'Shared store':'My store'},
        access:{role:member?'Member':'Admin',canWriteConfig:true,canWriteBrandInfo:!member}};
      return route.fulfill(accountPage(account));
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
    const timezone=page.getByRole('combobox',{name:'Display time zone',exact:true});
    await timezone.waitFor();
    assert.equal(await timezone.inputValue(),'auto');
    assert.equal(await page.locator('[data-current-display-zone]').textContent(),'America/Los_Angeles');
    assert.doesNotMatch(await page.locator('.in-time-preference').innerText(),/Brand operating time|Eastern Time|brand time/);
    await timezone.selectOption('America/Phoenix');
    assert.equal(await page.locator('[data-current-display-zone]').textContent(),'America/Phoenix');
    const direct = await page.evaluate(() => performance.now());
    await page.locator('#nav-settings a[href$="/settings/identity"]').click();
    const start = await page.evaluate(() => performance.now());
    await page.locator('#nav-settings a[href$="/settings/account"]').click();
    await first.waitFor();
    const switched = await page.evaluate(() => performance.now()) - start;
    assert.equal(await timezone.inputValue(),'America/Phoenix');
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
    assert.equal(await timezone.inputValue(),'America/Phoenix');
    assert.equal(await button('Add member').count(),0);
    assert.equal(await page.locator('#nav-settings a[href*="integrations"]').count(),0);
    await button('Return to my workspace').click();
    await first.waitFor();
    assert.equal(member,false);
    loginId='other-person';
    await page.goto(origin+path);
    await timezone.waitFor();
    assert.equal(await timezone.inputValue(),'auto');
    await timezone.selectOption('Pacific/Honolulu');
    await page.reload();
    await timezone.waitFor();
    assert.equal(await timezone.inputValue(),'Pacific/Honolulu');
    loginId='person';
    await page.goto(origin+path);
    await timezone.waitFor();
    assert.equal(await timezone.inputValue(),'America/Phoenix');
    await timezone.selectOption('auto');
    assert.equal(await page.locator('[data-current-display-zone]').textContent(),'America/Los_Angeles');
  } finally { await browser.close(); }
});

test('Invited members see their account without a shared card and can switch only when there are other stores', async () => {
  const browser = await chromium.launch({channel: process.env.HUB_CHROME_CHANNEL || 'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:900},timezoneId:'America/Chicago'});
    page.setDefaultTimeout(4000);
    const email = 'invited@example.test';
    const workspaces = [{id:'first',name:'First store'}];
    let current = 0;
    await page.route(origin+'/brand/**', route => route.fulfill(accountPage({
      authUser:{id:'invited',email},channels:['dtc'],
      customer:{id:9+current,nickname:workspaces[current].name},
      access:{role:'Member',sharedOnly:true,canWriteConfig:true,canWriteBrandInfo:false}
    })));
    await page.route(origin+'/api/**', route => route.fulfill({json:{}}));
    await page.route(origin+'/api/brand/members', route => {
      const req = route.request();
      if (req.method() === 'GET') return route.fulfill({json:{sharedOnly:true,workspaces}});
      assert.equal(req.headers()['x-hommio-workspace'],'9');
      assert.deepEqual(req.postDataJSON(),{action:'open',id:'second'});
      current = 1;
      return route.fulfill({json:{ok:true}});
    });
    const account = page.locator('#in-live-account');
    const switcher = account.getByRole('combobox',{name:'Switch workspace'});
    async function checkAccount() {
      await account.getByText(email,{exact:true}).waitFor();
      const elapsed = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(performance.now() - (window.accountClick || 0))))));
      await page.waitForFunction(() => !document.querySelector('.in-team[inert]'));
      assert.equal(await page.getByRole('heading',{name:'Shared workspaces'}).count(),0);
      assert.equal(await page.getByRole('button',{name:/Open workspace|Return to my workspace|Invite member/}).count(),0);
      assert.ok(await account.getByText('Member',{exact:true}).isVisible());
      assert.ok(await account.getByRole('button',{name:'Log out'}).isVisible());
      return elapsed;
    }
    await page.goto(origin+path,{waitUntil:'commit'});
    const direct = await checkAccount();
    const timezone=account.getByRole('combobox',{name:'Display time zone',exact:true});
    await timezone.waitFor();
    assert.equal(await timezone.inputValue(),'auto');
    await timezone.selectOption('America/Denver');
    assert.equal(await switcher.count(),0);
    await page.locator('#nav-settings a[href$="/settings/for-you"]').click();
    await account.waitFor({state:'detached'});
    await page.evaluate(() => document.addEventListener('click', e => {window.accountClick=e.timeStamp;},{once:true,capture:true}));
    await page.locator('#nav-settings a[href$="/settings/account"]').click();
    const switched = await checkAccount();
    console.log('Invited member email visible (ms)',{direct,switched});
    assert.ok(direct<1000 && switched<1000);
    assert.equal(await switcher.count(),0);
    workspaces.push({id:'second',name:'Second store'});
    await page.reload();
    await checkAccount();
    assert.equal(await timezone.inputValue(),'America/Denver');
    await switcher.waitFor();
    for (const [width,zoom] of [[689,1],[1150,1.5],[1280,1],[1920,1],[1440,1]]) {
      await page.setViewportSize({width,height:960});
      await page.evaluate(value => { document.body.style.zoom = value; },zoom);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.ok(await switcher.isVisible());
    }
    await switcher.selectOption({label:'Second store'});
    await account.getByRole('button',{name:'Switch',exact:true}).click();
    await account.locator('dd').filter({hasText:'Second store'}).waitFor();
    await checkAccount();
    assert.equal(await timezone.inputValue(),'America/Denver');
  } finally { await browser.close(); }
});
