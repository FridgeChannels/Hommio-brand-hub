const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
const account = '/brand/settings/account?channel=amazon';
const email = process.env.TEST_EMAIL || 'preview-test@fc.dev';
const surveyTitle = 'Amazon account acceptance survey';

async function signIn(page) {
  assert.ok(process.env.TEST_PASSWORD, 'Supply TEST_PASSWORD for the existing QA account');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(process.env.TEST_PASSWORD);
  await page.getByRole('button', {name:'Sign in', exact:true}).click();
  await page.waitForURL(url => url.pathname.startsWith('/brand/'), {timeout:30000});
}

async function visibleAt(locator) {
  await locator.waitFor({ state: 'visible' });
  return locator.evaluate(() => new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())));
  }));
}

// Sample at paint cadence so the test runner's locator retry interval is not
// counted as time during which an already rendered title was invisible.
async function surveyPaintedAt(page, title) {
  await page.waitForFunction(expected => {
    const field = document.querySelector('main .survey-title-link');
    const rect = field?.getBoundingClientRect();
    return field?.textContent === expected && rect.width > 0 && rect.height > 0 &&
      rect.top >= 0 && rect.bottom <= innerHeight;
  }, title, {polling:'raf'});
  return page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now()))));
}

async function clickMenu(page, name, width) {
  if (width <= 760) await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
  const link = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name, exact: true });
  await link.evaluate(element => element.addEventListener('click', () => {
    window.menuClickedAt = performance.now();
  }, { once: true }));
  await link.click();
  return page.evaluate(() => window.menuClickedAt);
}

test('Local Brand Hub requests authentication instead of rendering the sample account', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page = await browser.newPage();
    await page.goto(origin + account);
    const main = page.locator('main');
    assert.doesNotMatch(await main.innerText(), /jamie@fieldwork\.example|mockdata/i);
    await page.getByRole('heading', {name:'Brand sign in'}).waitFor({timeout:3000});
    assert.equal(await page.locator('#workspace, #sidebar').count(), 0);
    assert.equal(new URL(page.url()).pathname, '/login');
    assert.equal(new URL(page.url()).searchParams.get('next'), '/brand/settings/account');
    assert.equal((await page.request.get(origin + '/api/auth/me?view=account')).status(), 401);
    assert.deepEqual(await (await page.request.get(origin + '/health')).json(), { status: 'ok' });
    const foreignLogin = await page.request.post(origin + '/api/auth/login', {
      headers: { Origin: 'https://foreign.example' }, data: {},
    });
    assert.equal(foreignLogin.status(), 403);
  } finally {
    await browser.close();
  }
});

test('Account and Amazon Survey render the corresponding live fields on direct and menu navigation', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const session = await browser.newContext();
    const loginPage = await session.newPage();
    await loginPage.goto(origin + account);
    await signIn(loginPage);
    await loginPage.locator('main').getByText(email, {exact:true}).waitFor();
    const state = await session.storageState();
    await session.close();
    for (const width of [1024, 1440, 1920, 760, 390]) {
      const context = await browser.newContext({ storageState:state, viewport: { width, height: 960 } });
      const page = await context.newPage();
      page.setDefaultTimeout(3000);
      const surveyReads = [];

      await page.route('**/api/admin/surveys?*', route => {
        const query = new URL(route.request().url()).searchParams;
        surveyReads.push([query.get('view'), query.get('channel')]);
        return route.fulfill({ json: { surveys: [{
          id: '123', title: surveyTitle, lifecycleState: 'draft', questions: [], audience: [],
        }] } });
      });
      const main = page.locator('main');
      const renderedEmail = main.getByText(email, { exact: true });
      const renderedSurvey = main.getByRole('button', { name: surveyTitle, exact: true });
      const navigate = path => page.goto(origin + path, { waitUntil: 'domcontentloaded' });

      await navigate('/brand/resources/surveys');
      const surveyDirect = await visibleAt(renderedSurvey);
      const accountClick = await clickMenu(page, 'Account', width);
      const accountSwitched = await visibleAt(renderedEmail) - accountClick;
      assert.equal(new URL(page.url()).searchParams.has('channel'), false);
      assert.doesNotMatch(await main.innerText(), /jamie@fieldwork\.example|mockdata/i);

      await navigate('/brand/settings/account');
      const accountDirect = await visibleAt(renderedEmail);
      const surveyClick = await clickMenu(page, 'Survey', width);
      const surveySwitched = await visibleAt(renderedSurvey) - surveyClick;
      assert.ok(surveyReads.length >= 2);
      assert.ok(surveyReads.every(([view, channel]) => view === 'live' && channel === 'amazon'));
      for (const elapsed of [accountDirect, accountSwitched, surveyDirect, surveySwitched]) {
        assert.ok(elapsed >= 0 && elapsed < 1000, `Field visible after ${elapsed} ms`);
      }
      console.log(`${width}px Account ${Math.round(accountDirect)}/${Math.round(accountSwitched)} ms, Amazon Survey ${Math.round(surveyDirect)}/${Math.round(surveySwitched)} ms (direct/menu)`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

test('channel and logout stay consistent across menus, reloads, history and other tabs', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(origin + '/brand/settings/account?section=profile');
    await signIn(page);
    assert.equal(new URL(page.url()).search, '?section=profile');
    const accountField = page.locator('main').getByText(email,{exact:true});
    await accountField.waitFor();
    // A denied business read must keep a valid operator in the workspace.
    // Then remove the session in this isolated tab group to model its expiry.
    const expiring = await browser.newContext({storageState:await context.storageState()});
    const expiredPage = await expiring.newPage();
    await expiredPage.goto(origin+'/brand/settings/account');
    await expiredPage.route('**/api/admin/surveys?*', route=>route.fulfill({status:401,json:{error:'Read-only'}}));
    const stillSignedIn=expiredPage.waitForResponse(response=>response.url().includes('/api/auth/me?view=account') && response.status()===200);
    await expiredPage.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Survey',exact:true}).click();
    await stillSignedIn;
    assert.equal(new URL(expiredPage.url()).pathname,'/brand/resources/surveys');
    await expiredPage.unroute('**/api/admin/surveys?*');
    await expiredPage.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Account',exact:true}).click();
    await expiring.clearCookies();
    await expiredPage.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Survey',exact:true}).click();
    await expiredPage.getByRole('heading',{name:'Brand sign in'}).waitFor();
    assert.equal(new URL(expiredPage.url()).searchParams.get('next'),'/brand/resources/surveys');
    await expiring.close();
    const second = await context.newPage();
    await second.goto(origin + '/brand/settings/account');
    const channel = p => p.getByLabel('Sales channel');
    const selected = (p,value) => p.waitForFunction(v => document.querySelector('[aria-label="Sales channel"]')?.value === v,value);
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Points',exact:true}).click();
    await channel(page).selectOption('amazon');
    await selected(page,'amazon');
    await page.waitForURL('**/brand/analytics');
    await selected(second,'amazon');
    assert.equal((await context.cookies()).find(cookie=>cookie.name==='hommio_channel')?.value,'amazon');
    assert.equal(await page.locator('#sidebar a[href*="channel="]').count(),0);
    await page.goBack();
    await selected(page,'amazon');
    await page.reload();
    await selected(page,'amazon');
    const menu=page.getByRole('navigation',{name:'Main navigation'});
    assert.equal(await menu.getByRole('link',{name:'Points',exact:true}).count(),0);
    await channel(page).selectOption('dtc');
    await selected(second,'dtc');
    await accountField.waitFor();
    await page.getByRole('button',{name:'Log out'}).click();
    await Promise.all([page.waitForURL('**/login?**'),second.waitForURL('**/login?**')]);
    await page.goBack();
    await page.getByRole('heading',{name:'Brand sign in'}).waitFor();
    assert.equal(await page.locator('#sidebar').count(),0);
    await page.goto(origin + '/brand/settings/account');
    await page.getByRole('heading',{name:'Brand sign in'}).waitFor();
    assert.equal(await page.locator('#sidebar').count(),0);
  } finally { await browser.close(); }
});

test('every visible sidebar entry opens within the selected channel', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:960}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/brand/settings/account');
    await signIn(page);
    const nav = page.getByRole('navigation',{name:'Main navigation'});
    const channel = page.getByLabel('Sales channel');
    for (const selected of ['dtc','amazon']) {
      if (await channel.inputValue() !== selected) {
        await Promise.all([page.waitForEvent('domcontentloaded'),channel.selectOption(selected)]);
      }
      await channel.waitFor();
      const entries = await nav.locator('a[href]').evaluateAll(links => links.map(link => ({
        label:link.textContent.trim(), path:link.getAttribute('href'),
      })));
      assert.ok(entries.length >= 12);
      const apiErrors = new Set();
      const observe = response => {
        const url = new URL(response.url());
        if (url.pathname.startsWith('/api/') && response.status() >= 400) apiErrors.add(url.pathname+' '+response.status());
      };
      page.on('response',observe);
      for (const entry of entries) {
        assert.equal(new URL(entry.path,origin).searchParams.has('channel'),false);
        await nav.locator('a').filter({hasText:new RegExp('^'+entry.label+'$')}).click();
        await page.locator('main h1').first().waitFor();
        assert.equal(new URL(page.url()).searchParams.has('channel'),false);
        assert.equal(await channel.inputValue(),selected);
        assert.doesNotMatch(await page.locator('main h1').first().innerText(),/Page unavailable/i);
      }
      page.off('response',observe);
      console.log(selected+' sidebar '+entries.length+' entries; API errors seen: '+([...apiErrors].join(', ')||'none'));
      const surveyResponse = await page.request.get(origin+'/api/admin/surveys?view=live&channel='+selected);
      assert.equal(surveyResponse.status(),200);
      const surveys = (await surveyResponse.json()).surveys;
      if (surveys.length) {
        const title=surveys[0].title;
        await page.goto(origin+'/brand/resources/surveys',{waitUntil:'domcontentloaded'});
        const direct=await surveyPaintedAt(page,title);
        console.log('Direct document / first data response (ms)',await page.evaluate(()=>[
          Math.round(performance.getEntriesByType('navigation')[0].responseEnd),
          ...performance.getEntriesByType('resource').filter(r=>r.name.includes('/api/admin/surveys?')).map(r=>[Math.round(r.startTime),Math.round(r.responseEnd)])
        ]));
        await nav.getByRole('link',{name:'Account',exact:true}).click();
        const start=await clickMenu(page,'Survey',1440);
        const menu=await surveyPaintedAt(page,title)-start;
        console.log(selected+' stored Survey title '+Math.round(direct)+'/'+Math.round(menu)+' ms (direct/menu)');
        assert.ok(direct<1000 && menu<1000);
      } else console.log(selected+' stored Survey list empty');
    }
    assert.deepEqual(errors,[]);
    await page.evaluate(()=>{document.documentElement.style.zoom='150%';});
    await channel.selectOption('dtc');
    await page.locator('main h1').first().waitFor();
    assert.equal(await channel.inputValue(),'dtc');
  } finally {await browser.close();}
});
