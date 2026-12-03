const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
const account = '/brand/settings/account?channel=amazon';
const surveys = '/brand/resources/surveys?channel=amazon';
const email = 'operator@example.test';
const surveyTitle = 'Amazon account acceptance survey';

async function visibleAt(locator) {
  await locator.waitFor({ state: 'visible' });
  return locator.evaluate(() => new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())));
  }));
}

async function clickMenu(page, name, width) {
  if (width === 390) await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
  const link = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name, exact: true });
  await link.evaluate(element => element.addEventListener('click', () => {
    window.menuClickedAt = performance.now();
  }, { once: true }));
  await link.click();
  return page.evaluate(() => window.menuClickedAt);
}

test('Local Brand Hub requests authentication instead of rendering the sample account', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(origin + account);
    const main = page.locator('main');
    assert.doesNotMatch(await main.innerText(), /jamie@fieldwork\.example|mockdata/i);
    const signIn = main.getByRole('link', { name: 'Sign in', exact: true });
    await signIn.click({ timeout: 3000 });
    assert.equal(new URL(page.url()).pathname, '/login');
    assert.equal(new URL(page.url()).searchParams.get('next'), account);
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
  const browser = await chromium.launch();
  try {
    for (const width of [1161, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 960 } });
      const page = await context.newPage();
      page.setDefaultTimeout(3000);
      const surveyReads = [];
      await page.route('**/api/auth/me?view=account', route => route.fulfill({ json: {
        customer: { nickname: 'Acceptance brand' }, authUser: { email }, access: { canWriteConfig: true },
      } }));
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

      await navigate(surveys);
      const surveyDirect = await visibleAt(renderedSurvey);
      const accountClick = await clickMenu(page, 'Account', width);
      const accountSwitched = await visibleAt(renderedEmail) - accountClick;
      assert.equal(new URL(page.url()).searchParams.get('channel'), 'amazon');
      assert.doesNotMatch(await main.innerText(), /jamie@fieldwork\.example|mockdata/i);

      await navigate(account);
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
