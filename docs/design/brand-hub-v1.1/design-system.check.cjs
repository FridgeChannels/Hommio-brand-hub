const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');
const { join } = require('node:path');
const { readFile } = require('node:fs/promises');
const { pathToFileURL } = require('node:url');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
const widths = [1440, 1280, 1024, 768, 390, 360];
const root = '/brand';
const paths = [
  '/analytics', '/orders', '/magnets/batches', '/magnets/campaigns', '/magnets/publications',
  '/resources/products', '/resources/quikr', '/resources/surveys', '/resources/community/discovery',
  '/resources/community/library', '/resources/community/preview', '/resources/points',
  '/resources/rewards', '/resources/segments', '/resources/membership', '/resources/recipes',
  '/settings/identity', '/settings/integrations', '/settings/account', '/setup-status',
];
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function routeThemeWorkspace(page, brand) {
  const template = await readFile(join(__dirname, 'index.html'), 'utf8');
  const shell = template.replace('<head>', '<head><base href="/brand-ui-assets/">');
  await page.route(url => url.origin === origin && url.pathname.startsWith('/brand/'), route =>
    route.request().resourceType() === 'document'
      ? route.fulfill({ contentType: 'text/html', body: shell }) : route.continue());
  await page.route('**/api/auth/me?*', route => route.fulfill({ json: {
    customer: { id: 826 }, authUser: { id: 'theme-fixture' }, access: { canWriteConfig: true },
  } }));
  await page.route('**/api/brand/identity', route => route.fulfill({ json: { brand } }));
}

test('V1.1 pages and login use the shared foundations at all six viewport widths', async () => {
  const context = await browser.newContext();
  try {
    // This layout check exercises the formal shell without sending business reads upstream.
    await context.route('**/api/**', route => route.fulfill({ status: 401, json: { error: 'Sign in' } }));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const channel of ['dtc', 'amazon']) {
        for (const path of paths) {
          await page.goto(origin + root + path + '?channel=' + channel, { waitUntil: 'domcontentloaded' });
          const style = await page.evaluate(() => {
            const css = getComputedStyle(document.documentElement);
            return {
              token: css.getPropertyValue('--primary').trim(),
              body: getComputedStyle(document.body).fontFamily,
              heading: getComputedStyle(document.querySelector('main h1, main h2')).fontFamily,
              width: document.documentElement.scrollWidth,
            };
          });
          assert.equal(style.token, '#9c432d', path);
          assert.match(style.body, /ShopifyInter/);
          assert.match(style.heading, /ShopifyInter/, path);
          assert.ok(style.width <= width + 1, `${channel} ${path} scrolls at ${width}px: ${style.width}`);
        }
      }
      await page.goto(origin + '/login', { waitUntil: 'domcontentloaded' });
      const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
      await signIn.waitFor();
      assert.ok((await signIn.boundingBox()).height >= 44);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('mobile navigation keeps keyboard focus inside, returns it, and focuses the destination', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  try {
    await page.goto(origin + root + '/analytics?channel=dtc', { waitUntil: 'domcontentloaded' });
    const menu = page.getByRole('button', { name: 'Open navigation', exact: true });
    const close = page.getByRole('button', { name: 'Close navigation', exact: true });
    assert.equal(await menu.getAttribute('aria-expanded'), 'false');
    await menu.focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.mobile-open').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.className), 'icon-btn mobile-close');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Hommio Brand Hub Analytics');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Setup Status');
    await page.keyboard.press('Escape');
    await close.waitFor({ state: 'hidden' });
    assert.equal(await menu.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Open navigation');
    await page.keyboard.press('Enter');
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Account', exact: true }).click();
    assert.match(page.url(), /settings\/account/);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'content');
  } finally {
    await page.close();
  }
});

test('shared controls expose focus, contextual choice, navigation and reduced motion', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(3000);
  await routeThemeWorkspace(page, { primaryColor: '#4FE9EB', secondaryColor: '#F5F4F5' });
  await page.route('**/api/admin/community?*', route => route.fulfill({ json: {
    channel: 'dtc', enabled: true, sync: true, mode: 'default', sources: [], tags: [], availableTags: [], posts: [],
    discovery: { revision: 1, criteria: { platforms: [], keywords: [], hashtags: [], accounts: [] }, run: null },
  } }));
  try {
    await page.goto(origin + root + '/resources/community/discovery?channel=dtc', { waitUntil: 'domcontentloaded' });
    const platform = page.getByRole('button', { name: 'Select platforms', exact: true });
    await platform.focus();
    let state = await platform.evaluate(button => {
      const css = getComputedStyle(button);
      return [css.transitionDuration, css.outlineWidth, button.getBoundingClientRect().height];
    });
    assert.equal(state[0], '0s');
    assert.equal(state[1], '2px');
    assert.ok(state[2] >= 44);
    await platform.press('Enter');
    const choice = page.getByRole('group',{name:'Platforms',exact:true}).getByRole('checkbox',{name:'Instagram',exact:true});
    assert.equal(await choice.isChecked(),false);
    await choice.press('Space');
    assert.equal(await choice.isChecked(),true);
    await page.keyboard.press('Escape');
    const palette = await platform.evaluate(button => {
      const root = getComputedStyle(document.documentElement);
      const local = getComputedStyle(button);
      const names = ['primary', 'primary-hover', 'primary-active', 'selected-background', 'interactive-focus'];
      const read = style => names.map(key => style.getPropertyValue('--' + key).trim());
      return { root: read(root), local: read(local), sample: ['sample-text', 'sample-background', 'sample-border']
        .map(key => root.getPropertyValue('--' + key).trim()) };
    });
    assert.deepEqual(palette.local, palette.root);
    assert.deepEqual(palette.sample, [palette.root[1], palette.root[3], palette.root[0]]);
    const next = page.getByRole('link', { name: 'Content Library', exact: true });
    assert.ok(await next.isEnabled());
    assert.equal(await next.getAttribute('href'), '/brand/resources/community/library');
    const pairs = [
      ['text-primary', 'background', 4.5], ['text-primary', 'surface', 4.5],
      ['text-secondary', 'surface-secondary', 4.5], ['text-tertiary', 'surface', 4.5],
      ['text-tertiary', 'background', 4.5], ['text-disabled', 'interactive-disabled', 4.5],
      ['on-cta', 'cta', 4.5], ['on-cta', 'cta-hover', 4.5], ['on-cta', 'cta-active', 4.5],
      ['on-primary', 'primary', 4.5], ['on-primary', 'primary-hover', 4.5],
      ['on-primary', 'primary-active', 4.5], ['primary-hover', 'selected-background', 4.5],
      ['border', 'surface', 3], ['border', 'surface-secondary', 3],
      ['interactive-focus', 'surface', 3], ['interactive-focus', 'background', 3],
      ['selected-border', 'selected-background', 3],
      ['success', 'success-background', 4.5], ['warning', 'warning-background', 4.5],
      ['error', 'error-background', 4.5], ['info', 'info-background', 4.5],
      ['sample-text', 'sample-background', 4.5], ['on-dark', 'inverse-surface', 4.5],
    ];
    for (const surface of [page.locator('html'), page.locator('.community-workspace')]) {
      const rendered = await surface.evaluate((element, pairs) => {
        const swatch = document.createElement('span');
        swatch.hidden = true;
        element.append(swatch);
        const colors = pairs.map(([ink, background]) => {
          swatch.style.color = 'var(--' + ink + ')';
          swatch.style.backgroundColor = 'var(--' + background + ')';
          const css = getComputedStyle(swatch);
          return [css.color, css.backgroundColor];
        });
        swatch.remove();
        return colors;
      }, pairs);
      for (const [index, [ink, background, minimum]] of pairs.entries()) {
        const ratio = contrast(...rendered[index]);
        assert.ok(ratio >= minimum, `${ink}/${background}: ${ratio.toFixed(2)} < ${minimum}`);
      }
    }
  } finally {
    await page.close();
  }
});

test('Brand identity uses CTA colors for samples while preserving a saved palette', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(2500);
  try {
    await page.route(/^http:\/\/[^/]+:5173\//, route => route.fulfill({ body: '' }));
    const url = pathToFileURL(join(__dirname, 'index.html')).href + '#/brand/settings/identity';
    const primary = page.getByRole('textbox', { name: 'Primary color', exact: true });
    const secondary = page.getByRole('textbox', { name: 'Secondary color', exact: true });
    const frame = page.locator('iframe[data-consumer-home]');
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const defaults = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return ['--primary', '--selected-background'].map(key => style.getPropertyValue(key).trim().toUpperCase());
    });
    assert.deepEqual([await primary.inputValue(), await secondary.inputValue()], defaults);
    assert.equal(await frame.getAttribute('data-accent'), defaults[0]);
    assert.equal(await frame.getAttribute('data-coupon-tint'), defaults[1]);
    const paint = () => primary.evaluate(input => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
      const rect = input.getBoundingClientRect();
      resolve(input.value && rect.top >= 0 && rect.bottom <= innerHeight ? performance.now() : Infinity);
    }))));
    const direct = await paint();
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'Analytics', exact: true }).click();
    await page.evaluate(() => document.addEventListener('click', event => { window.identityStart = event.timeStamp; }, { capture: true, once: true }));
    await nav.getByRole('link', { name: 'Brand identity', exact: true }).click();
    const switched = await paint() - await page.evaluate(() => window.identityStart);
    assert.ok(direct < 1000 && switched >= 0 && switched < 1000);
    console.log(`1280px sample Primary color: ${Math.round(direct)}/${Math.round(switched)}ms direct/sidebar`);
    await page.evaluate(() => Hub.set('identity', { primaryColor: '#8524A7', secondaryColor: '#F0EAF8', mockFields: ['secondaryColor'] }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    assert.equal(await primary.inputValue(), '#8524A7');
    assert.equal(await secondary.inputValue(), defaults[1]);
    assert.equal(await frame.getAttribute('data-accent'), '#8524A7');
  } finally {
    await page.close();
  }
});

function contrast(foreground, background) {
  const brightness = color => {
    const channels = color.match(/[\d.]+/g).slice(0, 3).map(value => Number(value) / 255);
    const linear = channels.map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
  };
  const levels = [brightness(foreground), brightness(background)].sort((a, b) => b - a);
  return (levels[0] + .05) / (levels[1] + .05);
}

test('sign-in retains the same button size while busy and reports errors beside the form', async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 900 } });
  page.setDefaultTimeout(3000);
  let respond;
  let attempt = 0;
  const pending = new Promise(resolve => { respond = resolve; });
  try {
    await routeThemeWorkspace(page, { name: 'Sign-in QA' });
    await page.route('**/api/auth/login', async route => {
      attempt++;
      if (attempt === 1) {
        await pending;
        return route.fulfill({ status: 401, json: { error: 'Please check the entered details.' } });
      }
      return route.fulfill({ json: { success: true } });
    });
    await page.goto(origin + '/login?next=%2Fbrand%2Fsettings%2Faccount%3Fchannel%3Damazon');
    const email = page.getByRole('textbox', { name: 'Email' });
    const password = page.getByLabel('Password', { exact: true });
    const submit = page.getByRole('button', { name: 'Sign in', exact: true });
    const palette = await submit.evaluate(button => {
      const css = getComputedStyle(button);
      const field = getComputedStyle(document.querySelector('[type=email]'));
      return [[css.color, css.backgroundColor], [field.borderTopColor, field.backgroundColor]];
    });
    assert.ok(contrast(...palette[0]) >= 4.5);
    assert.ok(contrast(...palette[1]) >= 3);
    assert.equal(await submit.evaluate(button => getComputedStyle(button).borderTopWidth), '0px');
    await email.fill('operator@example.test');
    await email.press('Tab');
    assert.equal(await password.evaluate(field => field.matches(':focus-visible')), true);
    await password.fill('sample-password');
    const before = await submit.boundingBox();
    await submit.click();
    const busy = page.getByRole('button', { name: 'Working…', exact: true });
    await busy.waitFor();
    assert.equal(await busy.getAttribute('aria-busy'), 'true');
    assert.ok(await busy.isDisabled());
    assert.equal(await busy.evaluate(button => getComputedStyle(button).borderTopWidth), '0px');
    const during = await busy.boundingBox();
    assert.deepEqual([during.width, during.height], [before.width, before.height]);
    respond();
    const error = page.getByRole('alert');
    await error.waitFor();
    assert.match(await error.innerText(), /Please check the entered details/);
    assert.equal(await email.inputValue(), 'operator@example.test');
    assert.equal(await password.inputValue(), 'sample-password');
    assert.ok(contrast(...await error.evaluate(el => {
      const css = getComputedStyle(el);
      return [css.color, css.backgroundColor];
    })) >= 4.5);
    await submit.click();
    await page.waitForURL('**/brand/settings/account?channel=amazon');
    assert.equal(attempt, 2);
  } finally {
    respond();
    await page.close();
  }
});

test('populated preview pages show their business fields without page overflow or delay', async () => {
  const { pathToFileURL } = require('node:url');
  const { join } = require('node:path');
  const file = pathToFileURL(join(__dirname, 'index.html')).href + '#';
  const fixtures = [
    ['/orders', 'Orders', '2,400'],
    ['/magnets/batches', 'Batches', 'BATCH-1048-01'],
    ['/magnets/campaigns', 'Banner', 'Morning ritual'],
    ['/resources/products', 'Products', 'Daybreak blend'],
    ['/resources/quikr', 'Quikr', /fieldwork\.example\/products\/daybreak-blend/],
    ['/resources/rewards', 'Coupons', 'Morning ritual · 10% off'],
    ['/resources/segments', null, 'New subscribers'],
    ['/resources/points', 'Points', { input: 'Points for Tap a card' }],
    ['/settings/identity', 'Brand identity', { selector: '#in-name' }],
    ['/setup-status', 'Setup Status', 'Sample data'],
  ];
  for (const width of [1440, 1280, 1024, 768, 390, 360]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(3000);
    try {
      for (const [path, menu, label] of fixtures) {
        const start = file + root;
        const main = page.locator('main');
        const field = label.input ? main.getByLabel(label.input, { exact: true }).first() : label.selector ? main.locator(label.selector) :
          main.getByText(label, { exact: typeof label === 'string' }).first();
        const paint = () => field.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
          const bounds = el.getBoundingClientRect();
          resolve(bounds.top < innerHeight && bounds.bottom > 0 && bounds.left < innerWidth && bounds.right > 0 &&
            (!(el instanceof HTMLInputElement) || el.value !== '') ? performance.now() : Infinity);
        }))));
        await page.goto('about:blank');
        await page.goto(start + path, { waitUntil: 'domcontentloaded' });
        await field.waitFor();
        const direct = await paint();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${path} at ${width}px`);
        const clickInto = async link => {
          await link.evaluate(el => el.addEventListener('click', () => {
            performance.mark('design-destination');
          }, { once: true }));
          await link.click();
          await field.waitFor();
          return await paint() - await page.evaluate(() => performance.getEntriesByName('design-destination').at(-1).startTime);
        };
        let switched;
        if (menu) {
          await page.goto(start + '/analytics');
          if (width <= 760) await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
          const scope = path === '/setup-status' ? page.locator('#sidebar') : page.getByRole('navigation', { name: 'Main navigation' });
          switched = await clickInto(scope.getByRole('link', { name: menu, exact: true }));
        }
        console.log(`${width}px preview ${path} ${Math.round(direct)}/${switched === undefined ? '—' : Math.round(switched)} ms`);
        assert.ok(direct < 1000 && (switched === undefined || switched < 1000), `${path} at ${width}px: ${direct}/${switched} ms`);
      }
    } finally {
      await page.close();
    }
  }
});

test('zoomed workspace keeps the skip link, scrolling table and action labels accessible', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' });
  try {
    await routeBrandShell(page);
    const responses = {
      '/api/auth/me': { customer: { id: 824 }, access: { canWriteConfig: true } },
      '/api/admin/orders': { orders: [{ id: 'ORDER-1', template: 'QA magnet', quantity: 6, stage: 'delivered' }] },
      '/api/admin/batches': { defaultCapacity: 1000, orders: [] },
    };
    await page.route('**/api/**', route => route.fulfill({ json: responses[new URL(route.request().url()).pathname] || {} }));
    await page.goto(origin + root + '/orders?channel=dtc', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    const skip = page.getByRole('link', { name: 'Skip to content', exact: true });
    await page.keyboard.press('Tab');
    assert.equal(await skip.evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'content');
    const table = page.getByRole('region', { name: 'Fulfillment records', exact: true });
    await table.getByRole('columnheader', { name: /Quantity/ }).waitFor();
    await table.focus();
    assert.ok(await table.evaluate(el => el.scrollWidth > el.clientWidth));
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.activeElement.scrollLeft > 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  } finally {
    await page.close();
  }
});

test('formal recipe and segment views use current records, retain their routes and fit narrow windows', async () => {
  const recipe = { id: 'recipe-1', title: 'Oat and berry bowl', enabled: true, ingredients: [
    { name: 'Oats', aliases: ['rolled oats'], amount: '1 cup', product: { id: 'product-1', title: 'Oat bars' } },
  ] };
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(3500);
    try {
      await page.route('**/api/**', async route => {
        const url = new URL(route.request().url());
        const channel = url.searchParams.get('channel');
        switch (url.pathname) {
          case '/api/admin/recipes':
            return route.fulfill({ json: { recipes: [{ ...recipe, title: channel === 'amazon' ? 'Amazon oat cup' : recipe.title }],
              products: [{ id: 'product-1', title: 'Oat bars' }] } });
          case '/api/segment-coupon-config':
            return route.fulfill({ json: { segmentMode: 'all_only',
              items: [{ segmentId: 'fc:all', segmentActive: true, config: { isDefault: true, campaignIds: [] } }], campaigns: [] } });
          case '/api/admin/coupons':
            return route.fulfill({ json: { channel, coupons: [] } });
          default:
            return route.fulfill({ status: 401, json: { error: 'Sign in' } });
        }
      });
      const main = page.locator('main');
      const goto = suffix => page.goto(origin + root + suffix, { waitUntil: 'domcontentloaded' });
      const visible = field => field.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
        const bounds = el.getBoundingClientRect();
        resolve(bounds.top < innerHeight && bounds.bottom > 0 ? performance.now() : Infinity);
      }))));
      const clickField = async (link, field) => {
        await page.evaluate(() => document.addEventListener('click', () => performance.mark('formal-design-click'), { capture: true, once: true }));
        await link.click();
        return await visible(field) - await page.evaluate(() => performance.getEntriesByName('formal-design-click').at(-1).startTime);
      };
      await goto('/resources/segments?channel=dtc');
      const segment = main.getByText('All shoppers', { exact: true });
      const segmentDirect = await visible(segment);
      await goto('/settings/integrations/klaviyo?channel=dtc');
      assert.equal(await main.locator('a[href*="/brand/resources/segments"]').count(), 0);
      for (const channel of ['dtc', 'amazon']) {
        await goto('/resources/recipes?channel=' + channel);
        const name = channel === 'amazon' ? 'Amazon oat cup' : recipe.title;
        const title = main.getByText(name, { exact: true });
        const cookingDirect = await visible(title);
        await main.getByRole('searchbox', { name: 'Search recipes' }).fill('absent');
        await main.getByRole('status').getByText('No recipes match these filters.').waitFor();
        await main.getByRole('searchbox', { name: 'Search recipes' }).fill('Oats');
        const edit = main.getByRole('button', { name: 'Edit ' + name });
        await edit.focus();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Edit recipe' });
        assert.equal(await dialog.getByLabel('Recipe title').inputValue(), name);
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(await edit.evaluate(button => button === document.activeElement), true);
        await goto('/analytics?channel=' + channel);
        if (width === 390) await page.getByRole('button', { name: 'Open navigation' }).click();
        const cookingClick = await clickField(page.getByRole('navigation', { name: 'Main navigation' })
          .getByRole('link', { name: 'Shopping list', exact: true }), title);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        assert.ok(cookingDirect < 1000 && cookingClick < 1000);
        console.log(`${width}px fixture ${channel} recipe ${Math.round(cookingDirect)}/${Math.round(cookingClick)} ms`);
      }
      assert.ok(segmentDirect < 1000);
      console.log(`${width}px fixture DTC segment ${Math.round(segmentDirect)} ms (direct)`);
    } finally {
      await page.close();
    }
  }
});

test('Amazon tracking stays in the first viewport in a 390px browser window', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const destination = 'https://www.amazon.com/dp/B0AAAA0001?maas=maas_tracking_qa&tag=maas';
  try {
    await page.route('**/api/admin/integration-status?*', route => route.fulfill({ json: {
      channel: 'amazon', providers: { amazon: { status: 'unknown', configured: true } },
    } }));
    await page.route('**/api/admin/tracking?*', route => route.fulfill({ json: {
      channel: 'amazon', value: destination, editable: false,
    } }));
    await page.goto(origin + '/brand/settings/tracking?channel=amazon', { waitUntil: 'domcontentloaded' });
    const value = page.locator('[data-tracking-value]').getByText(destination, { exact: true });
    await value.waitFor();
    const evidence = await value.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
      const bounds = el.getBoundingClientRect();
      resolve({ paintedAt: performance.now(), top: bounds.top, bottom: bounds.bottom, viewport: innerHeight });
    }))));
    assert.ok(evidence.top >= 0 && evidence.bottom <= evidence.viewport);
    assert.ok(evidence.paintedAt < 1000);
  } finally {
    await page.close();
  }
});

test('Brand Hub pairs a dark sidebar with a white workspace on direct entry and sidebar navigation', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.route('**/api/**', route => route.fulfill({ status: 401, json: { error: 'Sign in' } }));
    await routeThemeWorkspace(page, { primaryColor: '#123456', secondaryColor: '#664433' });
    const white = 'rgb(255, 255, 255)';
    const background = selector => page.locator(selector).evaluate(el => getComputedStyle(el).backgroundColor);
    const verifyWorkspace = async () => {
      for (const selector of ['body', '.workspace-main', '#topbar']) {
        assert.equal(await background(selector), white, selector);
      }
      assert.equal(await background('#sidebar'), 'rgb(10, 10, 10)');
      const mainBackground = await background('#content');
      assert.ok([white, 'rgba(0, 0, 0, 0)'].includes(mainBackground), '#content');
    };
    await page.goto(origin + root + '/resources/recipes');
    await verifyWorkspace();
    const menu = page.getByRole('navigation', { name: 'Main navigation' });
    for (const [label, path] of [['Analytics', '/analytics'], ['Community', '/resources/community']]) {
      await menu.getByRole('link', { name: label, exact: true }).click();
      await page.waitForURL(origin + root + path);
      await verifyWorkspace();
    }
    await page.goto(origin + '/login');
    assert.equal(await background('body'), white);
  } finally {
    await page.close();
  }
});

test('provider settings use icon-only return links on desktop and at 150% zoom', async () => {
  const page = await browser.newPage({ viewport: { width: 809, height: 749 } });
  page.setDefaultTimeout(5000);
  try {
    await routeBrandShell(page);
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { customer: { nickname: 'QA brand' }, access: { canWriteConfig: true } } });
      if (url.pathname === '/api/brand-config') return route.fulfill({ json: { shopify: { shopDomain: 'qa-shop.myshopify.com', hasAccessToken: true, status: 'active' } } });
      return route.fulfill({ status: 401, json: { error: 'Sign in' } });
    });
    for (const [provider, channel, label, destination] of [
      ['shopify', 'dtc', 'Integrations', '/settings/integrations'], ['klaviyo', 'dtc', 'Integrations', '/settings/integrations'],
      ['toki', 'dtc', 'Integrations', '/settings/integrations'], ['amazon', 'amazon', 'Back to Community', '/resources/community'],
    ]) {
      for (const [width, zoom] of [[809, 1], [1280, 1], [1920, 1], [1150, 1.5]]) {
        await page.setViewportSize({ width, height: 749 });
        const params = new URLSearchParams({ channel });
        if (provider === 'amazon') params.set('returnTo', root + destination);
        await page.goto(`${origin}${root}/settings/integrations/${provider}?${params}`);
        await page.evaluate(value => { document.body.style.zoom = value; }, zoom);
        const heading = page.locator('main .heading-title');
        const back = heading.getByRole('link', { name: label, exact: true });
        assert.equal((await back.innerText()).trim(), '', 'the return link displays only its arrow');
        assert.equal(await back.locator('svg[aria-hidden="true"]').count(), 1);
        const dimensions = await back.evaluate(el => {
          const style = getComputedStyle(el);
          const bounds = el.getBoundingClientRect();
          return { width: bounds.width, height: bounds.height, right: bounds.right,
            titleLeft: el.nextElementSibling.getBoundingClientRect().left, border: style.borderTopWidth };
        });
        assert.equal(dimensions.border, '0px');
        assert.ok(dimensions.width === 32 * zoom && dimensions.height === 32 * zoom && dimensions.right < dimensions.titleLeft);
        await back.focus();
        assert.ok(await back.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid'));
        await back.press('Enter');
        await page.waitForURL(url => url.pathname === root + destination);
        assert.equal(await page.getByRole('combobox', { name: 'Sales channel' }).inputValue(), channel);
      }
    }
  } finally {
    await page.close();
  }
});

test('formal DTC Coupons removes the segment header action while retaining import and inventory', async () => {
  const page = await browser.newPage({ viewport: { width: 809, height: 749 } });
  try {
    await routeThemeWorkspace(page, {name:'Coupon QA'});
    await page.route('**/api/**', route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/api/auth/me' || pathname === '/api/brand/identity') return route.fallback();
      if (pathname === '/api/admin/integration-status') return route.fulfill({json:{providers:{toki:{status:'disconnected'}}}});
      if (pathname === '/api/admin/coupons') {
        return route.fulfill({ json: { source: 'shopify', canWrite: false, coupons: [
          { id: 'coupon-1', title: 'QA pantry fixture', source: 'shopify', externalId: '', asins: [], unlocks: [],
            shopifyDisplay: { codes: ['PANTRY-QA'] } },
        ] } });
      }
      if (pathname === '/api/segment-coupon-config') {
        return route.fulfill({ json: { segmentMode: 'all_only', campaigns: [],
          items: [{ segmentId: 'fc:all', segmentActive: true, config: { isDefault: true, campaignIds: [] } }] } });
      }
      return route.fulfill({ status: 401, json: { error: 'Sign in' } });
    });
    const main = page.getByRole('main');
    const field = main.getByText('PANTRY-QA', { exact: true });
    const verifyHeader = async () => {
      const header = main.locator('.page-head');
      await header.getByRole('link', { name: 'Import from Shopify', exact: true }).waitFor();
      assert.equal(await header.getByRole('link', { name: 'Segment coupons', exact: true }).count(), 0);
    };
    const paintedAt = async () => {
      await field.waitFor();
      const painted=await field.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const bounds=el.getBoundingClientRect();
        resolve({visible:bounds.top<innerHeight&&bounds.bottom>0,ms:performance.now()});
      }))));
      assert.ok(painted.visible,'Coupon code is outside the viewport');
      return painted.ms;
    };
    await page.goto(origin + root + '/resources/rewards?channel=dtc');
    await verifyHeader();
    const direct = await paintedAt();
    assert.match(await main.getByRole('link', { name: 'Import from Shopify', exact: true }).getAttribute('href'), /\/import\/shopify\?sync=1$/);
    assert.equal(await main.getByRole('columnheader', { name: 'Issued / Used' }).count(), 1);

    await page.goto(origin + root + '/settings/integrations/klaviyo?channel=dtc');
    assert.equal(await main.locator('a[href*="/brand/resources/segments"]').count(), 0, 'Klaviyo omits the segment shortcut');
    await page.goto(origin + root + '/resources/segments?channel=dtc');
    await main.getByText('All shoppers', { exact: true }).waitFor();
    await page.evaluate(() => document.addEventListener('click', () => performance.mark('coupons-sidebar'), { capture: true, once: true }));
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Coupons', exact: true }).click();
    await verifyHeader();
    const switched = await paintedAt() - await page.evaluate(() => performance.getEntriesByName('coupons-sidebar')[0].startTime);
    assert.ok(direct < 1000 && switched < 1000, `Coupon title direct/sidebar: ${direct}/${switched} ms`);
    console.log(`809px formal DTC coupon title: ${Math.round(direct)}/${Math.round(switched)} ms (direct/sidebar)`);
  } finally {
    await page.close();
  }
});

async function routeBrandShell(page) {
  const html = (await readFile(join(__dirname, 'index.html'), 'utf8')).replace('<head>', '<head><base href="/brand-ui-assets/">');
  await page.route(origin + root + '/**', route => route.fulfill({ contentType: 'text/html', body: html }));
}

test('Brand Hub hides content panel borders while keeping table lines and controls visible', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(3500);
  const order = { id: '156', template: 'QA magnet', quantity: 6, stage: 'design_in_progress' };
  const responses = {
    '/api/auth/me': { customer: { id: 824, nickname: 'Panel fixture' }, access: { canWriteConfig: true } },
    '/api/admin/orders': { orders: [order, { ...order, id: '157', stage: 'delivered' }] },
    '/api/admin/batches': { defaultCapacity: 1000, orders: [{ id: order.id, boxes: [{ id: 'QA-BATCH', quantity: 1, sns: ['QA-CARD'] }] }] },
    '/api/admin/products': { products: [{ id: 'product-1', title: 'QA oats', sku: 'PANEL-OATS', tags: [] }] },
    '/api/admin/recipes': { recipes: [{ id: 'recipe-1', title: 'QA oat bowl', enabled: true }] },
    '/api/admin/quikr': { shortcuts: [] },
    '/api/admin/community': { enabled: true, sync: true, posts: [], availableTags: [], discovery: {
      revision: 1, criteria: { platforms: ['Instagram'], keywords: ['QA roasted oats'], hashtags: [], accounts: [] }, run: null,
    } },
  };
  try {
    await routeBrandShell(page);
    await page.route('**/api/**', route => route.fulfill({ json: responses[new URL(route.request().url()).pathname] || {} }));
    const main = page.locator('main');
    const orders = origin + root + '/orders';
    const orderLink = page.getByRole('link', { name: order.id, exact: true });
    const orderQuantity = main.getByRole('row').filter({ has: orderLink }).getByRole('cell', { name: '6', exact: true });
    const sidebar = page.getByRole('navigation', { name: 'Main navigation' });
    const paint = async field => {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      return field.evaluate(el => {
        const rect = el.getBoundingClientRect();
        if (rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth) return performance.now();
        throw new Error(`${el.textContent} outside the viewport at ${rect.x}, ${rect.y}`);
      });
    };
    const clickAndPaint = async (control, field) => {
      const start = performance.now();
      await control.click();
      await field.waitFor();
      await paint(field);
      return performance.now() - start;
    };
    const verifyPanels = async label => {
      const borders = await main.locator(':is(.panel, .order-paper, .community-surface):visible').evaluateAll(panels => panels.map(panel => {
        const style = getComputedStyle(panel);
        return [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth];
      }));
      assert.ok(borders.length > 0, label + ' has content panels');
      for (const border of borders) assert.deepEqual(border, ['0px', '0px', '0px', '0px'], label);
    };

    await page.goto(orders + '?channel=dtc');
    await orderQuantity.waitFor();
    const direct = await paint(orderQuantity);
    await verifyPanels('Orders');
    const filter = main.getByRole('combobox', { name: 'Filter by status' });
    const borderWidth = (item, side = 'bottom') => item.evaluate((el, edge) => parseFloat(getComputedStyle(el).getPropertyValue('border-' + edge + '-width')), side);
    assert.ok(await borderWidth(filter) > 0);
    assert.ok(await borderWidth(main.locator('tbody tr').first().getByRole('cell').first()) > 0);
    assert.ok(await borderWidth(main.locator('.list-footer'), 'top') > 0);
    await filter.selectOption({ label: 'Design In Progress' });
    assert.equal(await main.locator('tbody tr').count(), 1);
    await filter.selectOption('');
    const table = main.getByRole('region', { name: 'Fulfillment records' });
    for (const [width, zoom] of [[809, ''], [1920, ''], [1150, '150%']]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(value => { document.body.style.zoom = value; }, zoom);
      await verifyPanels(`Orders ${width}px`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.equal(await table.evaluate(el => getComputedStyle(el).borderTopLeftRadius), '12px');
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => { document.body.style.zoom = ''; });
    const detailQuantity = main.locator('.order-items-table').getByRole('cell', { name: '6', exact: true });
    const detailClick = await clickAndPaint(orderLink, detailQuantity);
    await verifyPanels('Order detail');
    await page.goto(orders + '/' + order.id);
    await detailQuantity.waitFor();
    const detailDirect = await paint(detailQuantity);
    const orderClick = await clickAndPaint(sidebar.getByRole('link', { name: 'Orders', exact: true }), orderQuantity);
    assert.ok([direct, orderClick, detailDirect, detailClick].every(ms => ms >= 0 && ms < 1000));
    console.log(`1280px Orders direct/sidebar ${Math.round(direct)}/${Math.round(orderClick)} ms, detail direct/row ${Math.round(detailDirect)}/${Math.round(detailClick)} ms`);

    const lists = [
      ['Batches', '/magnets/batches', main.getByRole('link', { name: 'QA-BATCH', exact: true })],
      ['Products', '/resources/products', main.getByText('QA oats', { exact: true })],
      ['Recipes', '/resources/recipes', main.getByRole('link', { name: 'QA oat bowl', exact: true })],
      ['Quikr', '/resources/quikr', main.getByText('/me?tab=earn', { exact: true })],
      ['Community', '/resources/community', main.getByRole('button', { name: 'Remove QA roasted oats', exact: true })],
    ];
    for (const [name, path, field] of lists) {
      await page.goto(origin + root + path);
      await field.waitFor();
      const first = await paint(field);
      await verifyPanels(name);
      await sidebar.getByRole('link', { name: 'Orders', exact: true }).click();
      const viaSidebar = await clickAndPaint(sidebar.getByRole('link', { name, exact: true }), field);
      assert.ok(first < 1000 && viaSidebar >= 0 && viaSidebar < 1000, `${name} ${first}/${viaSidebar} ms`);
      console.log(`${name} direct/sidebar ${Math.round(first)}/${Math.round(viaSidebar)} ms`);
    }
  } finally {
    await page.close();
  }
});

test('formal Campaign Review omits the in-page consumer and SN preview', async () => {
  const page = await browser.newPage({ viewport: { width: 809, height: 749 } });
  const path = '/brand/magnets/campaigns';
  const name = 'Saved review campaign';
  const id = '0db96ae6-b6cc-446d-aea7-a976da6211ed';
  const groupedId = '2722dfd6-4c8a-4fab-983a-e020c0635a71';
  const groupId = 'b45f9295-7f9c-4842-ba87-fe2820262efc';
  const previewRequests = [];
  try {
    await routeBrandShell(page);
    await page.route('**/api/**', route => {
      const request = route.request();
      switch (new URL(request.url()).pathname) {
        case '/api/auth/me': return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true } } });
        case '/api/admin/campaigns':
          return route.fulfill({ json: { campaigns: [
            { id, name, status: 'ended', startsAt: '2026-12-02T03:30:00Z', endsAt: '2026-12-02T04:16:00Z',
              audienceMode: 'all', priority: 7, audience: [], blocks: [] },
            { id: groupedId, name: 'Registered audience campaign', status: 'published', startsAt: '2026-12-02T03:30:00Z', endsAt: '2031-12-02T04:16:00Z',
              audienceMode: 'groups', audienceVersion: 'sn-v1', priority: 3, audience: [], blocks: [],
              audienceGroups: [{ id: groupId, name: 'Registered audience', cardScope: 'all', filters: [] }],
              audienceSummary: { unique: 30, total: 30, overlap: 0, groups: [{ id: groupId, matching: 30, final: 30 }] } },
          ] } });
        case '/api/admin/campaigns/audience':
          return route.fulfill({ json: { filters: [], batches: [] } });
        case '/api/admin/campaigns/counts':
          return route.fulfill({ json: { counts: { [id]: 5 } } });
        case '/api/admin/campaigns/preview':
          previewRequests.push([request.method(), request.postDataJSON()]);
          return route.fulfill({ json: { channel: 'dtc', products: [{ title: 'Saved card product' }] } });
        default:
          return route.fulfill({ status: 401, json: { error: 'Sign in' } });
      }
    });
    const review = page.getByRole('region', { name: 'Banner review', exact: true });
    const verifyReview = async () => {
      await review.getByRole('heading', { name: 'Creative', exact: true }).waitFor();
      for (const label of ['Consumer experience preview', 'Registered card SN', 'Preview by SN']) {
        assert.equal(await page.getByText(label, { exact: true }).count(), 0, label);
      }
      assert.equal(await page.locator('main iframe, [data-mx-sn-form]').count(), 0);
    };
    const field = review.getByText(name, { exact: true });
    const paintedAt = () => field.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
      const bounds = el.getBoundingClientRect();
      resolve(bounds.top < innerHeight && bounds.bottom > 0 ? performance.now() : Infinity);
    }))));
    await page.goto(origin + path + '/' + id + '?channel=dtc');
    await field.waitFor();
    const direct = await paintedAt();
    await verifyReview();

    await page.goto(origin + path + '?channel=dtc');
    const entry = page.getByRole('main').getByRole('link', { name, exact: true });
    await entry.waitFor();
    await page.evaluate(() => document.addEventListener('click', () => performance.mark('campaign-review-click'), { capture: true, once: true }));
    await entry.click();
    const switched = await paintedAt() - await page.evaluate(() => performance.getEntriesByName('campaign-review-click')[0].startTime);
    await verifyReview();
    assert.equal(new URL(page.url()).pathname, path + '/' + id);
    await page.goto(origin + path + '/' + groupedId + '?step=review&channel=dtc');
    await review.getByRole('heading', { name: 'Audience Summary', exact: true }).waitFor();
    assert.ok(await review.getByText('Registered audience', { exact: true }).isVisible());
    await verifyReview();
    assert.deepEqual(previewRequests, []);
    assert.ok(direct < 1000 && switched < 1000, `Campaign name direct/list: ${direct}/${switched} ms`);
    console.log(`809px formal DTC Campaign Review: ${Math.round(direct)}/${Math.round(switched)} ms (direct/list)`);
  } finally {
    await page.close();
  }
});

test('Campaigns shows Active rows first without changing group order or the status filter', async () => {
  const page = await browser.newPage({ viewport: { width: 809, height: 749 } });
  const path = '/brand/magnets/campaigns';
  const records = [
    { id: 'review-ended', name: 'Campaign expired', status: 'active', endsAt: '2001-01-01T00:00:00Z' },
    { id: 'review-active-a', name: 'Campaign active A', status: 'active' },
    { id: 'review-draft', name: 'Campaign draft', status: 'draft' },
    { id: 'review-active-b', name: 'Campaign active B', status: 'active' },
    { id: 'review-paused', name: 'Campaign paused', status: 'paused' },
  ].map(row => ({
    startsAt: '2000-01-01T00:00:00Z', endsAt: '2099-01-01T00:00:00Z',
    priority: 4, audienceMode: 'all', audience: [], blocks: [], ...row,
  }));
  const expected = ['Campaign active A', 'Campaign active B', 'Campaign expired', 'Campaign draft', 'Campaign paused'];
  try {
    await routeBrandShell(page);
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true } } });
      if (url.pathname === '/api/admin/campaigns') {
        assert.equal(url.searchParams.get('channel'), 'dtc');
        return route.fulfill({ json: { campaigns: records } });
      }
      if (url.pathname === '/api/admin/campaigns/counts') return route.fulfill({ json: { counts: {} } });
      return route.fulfill({ status: 401, json: { error: 'Sign in' } });
    });
    const main = page.getByRole('main');
    const firstActive = main.getByRole('link', { name: expected[0], exact: true });
    const status = main.getByRole('combobox', { name: 'Filter by status' });
    const names = () => main.locator('tbody td:first-child a').allTextContents();
    const paintedAt = () => firstActive.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
      const bounds = el.getBoundingClientRect();
      resolve(bounds.top < innerHeight && bounds.bottom > 0 ? performance.now() : Infinity);
    }))));
    await page.goto(origin + path + '?channel=dtc');
    await firstActive.waitFor();
    const direct = await paintedAt();
    assert.equal(await status.inputValue(), '');
    assert.deepEqual(await names(), expected);

    await status.selectOption('Paused');
    assert.deepEqual(await names(), ['Campaign paused']);
    await main.getByRole('button', { name: 'Clear filters', exact: true }).click();
    assert.deepEqual(await names(), expected);

    await page.goto(origin + '/brand/analytics?channel=dtc');
    await page.evaluate(() => document.addEventListener('click', () => performance.mark('campaign-sidebar'), { capture: true, once: true }));
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Banner', exact: true }).click();
    const switched = await paintedAt() - await page.evaluate(() => performance.getEntriesByName('campaign-sidebar')[0].startTime);
    assert.deepEqual(await names(), expected);
    assert.ok(direct < 1000 && switched < 1000, `First active campaign direct/sidebar: ${direct}/${switched} ms`);
    console.log(`809px formal DTC first Active campaign: ${Math.round(direct)}/${Math.round(switched)} ms (direct/sidebar)`);
  } finally {
    await page.close();
  }
});

test('Campaign entity Actions groups the commands and preserves End confirmation', async () => {
  const page = await browser.newPage({ viewport: { width: 809, height: 749 } });
  page.setDefaultTimeout(3500);
  const path = '/brand/magnets/campaigns';
  const name = 'QA cream-box campaign';
  const id = '29d3bbaa-6b6f-4b07-b534-bfa3ca15822a';
  let statusWrites = 0;
  try {
    await routeBrandShell(page);
    await page.route('**/api/**', route => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      if (request.method() !== 'GET') statusWrites++;
      if (pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true } } });
      if (pathname === '/api/admin/campaigns') return route.fulfill({ json: { campaigns: [{
        id, name, status: 'active', startsAt: '2026-01-01T00:00:00Z', endsAt: '2099-01-01T00:00:00Z',
        audienceMode: 'all', priority: 4, audience: [], blocks: [],
      }] } });
      if (pathname === '/api/admin/campaigns/counts') return route.fulfill({ json: { counts: { [id]: 7 } } });
      if (pathname === '/api/admin/campaigns/editor') return route.fulfill({ json: { batches: [], dimensions: [] } });
      return route.fulfill({ status: 401, json: { error: 'Sign in' } });
    });
    const main = page.getByRole('main');
    const trigger = main.getByRole('button', { name: 'Actions for ' + name, exact: true });
    const panel = page.getByRole('group', { name: 'Actions for ' + name, exact: true });
    const state = button => button.evaluate(el => document.activeElement === el);
    await page.goto(origin + path + '/' + id + '?channel=dtc');
    await main.locator('.mx-review-layout').getByText(name, { exact: true }).waitFor();
    assert.equal(await main.locator('.heading-actions').getByRole('button').count(), 1);
    assert.equal((await trigger.innerText()).trim(), '');
    assert.equal(await trigger.locator('svg circle').count(), 3);
    await trigger.press('Enter');
    await panel.waitFor();
    assert.deepEqual(await panel.getByRole('button').allTextContents(), ['Pause', 'End', 'Edit']);
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
    assert.ok(await state(panel.getByRole('button', { name: 'Pause' })));
    await page.keyboard.press('ArrowDown');
    assert.ok(await state(panel.getByRole('button', { name: 'End', exact: true })));
    await page.keyboard.press('Enter');
    const confirm = page.getByRole('dialog', { name: 'End Banner?', exact: true });
    await confirm.waitFor();
    await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
    await confirm.waitFor({ state: 'hidden' });
    assert.ok(await state(trigger));
    assert.equal(statusWrites, 0);

    await trigger.click();
    await panel.waitFor();
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    assert.ok(await state(trigger));
    await trigger.click();
    await main.getByRole('heading', { name, exact: true }).click();
    await panel.waitFor({ state: 'hidden' });
    await trigger.click();
    await panel.getByRole('button', { name: 'Edit', exact: true }).click();
    await main.getByRole('textbox', { name: 'Banner name', exact: true }).waitFor();
    assert.equal(statusWrites, 0);
  } finally {
    await page.close();
  }
});

test('Recipe row Actions stays inside the viewport beyond the table scroll boundary', async () => {
  const page = await browser.newPage({ viewport: { width: 809, height: 749 } });
  page.setDefaultTimeout(3500);
  try {
    await routeBrandShell(page);
    await page.route('**/api/**', route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true } } });
      if (pathname === '/api/admin/recipes') return route.fulfill({ json: {
        recipes: [{ id: 'recipe-check', title: 'QA mixed oats', totalTime: 15, servings: 4, enabled: true }],
      } });
      return route.fulfill({ status: 401, json: { error: 'Sign in' } });
    });
    await page.goto(origin + '/brand/resources/recipes?channel=dtc');
    const main = page.getByRole('main');
    const row = main.getByRole('row').filter({ hasText: 'QA mixed oats' });
    await row.waitFor();
    assert.equal(await row.getByRole('button', { name: 'Preview QA mixed oats', exact: true }).count(), 0);
    const trigger = row.getByRole('button', { name: 'Actions for QA mixed oats', exact: true });
    const menu = page.getByRole('group', { name: 'Actions for QA mixed oats', exact: true });
    for (const [width,zoom] of [[809,1],[1130,1],[1920,1],[1150,1.5]]) {
      await page.setViewportSize({width,height:749});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      await trigger.click();
      await menu.getByRole('link', { name: 'Edit QA mixed oats', exact: true }).waitFor();
      await menu.getByRole('button', { name: 'Preview QA mixed oats', exact: true }).waitFor();
      await menu.getByRole('button', { name: 'Unpublish QA mixed oats', exact: true }).waitFor();
      assert.ok(await menu.evaluate(el => {
        const rect = el.getBoundingClientRect();
        const center = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight && el.contains(center);
      }), `menu is visible at ${width} px and ${zoom*100}%`);
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden' });
    }
  } finally {
    await page.close();
  }
});

test('Shopify coupon list displays coupon attributes and unlock rules without opening a drawer', async () => {
  const page = await browser.newPage({ viewport: { width: 809, height: 749 } });
  page.setDefaultTimeout(3500);
  const title = 'QA linked coupon';
  const coupon = { id: 'linked-coupon', title, source: 'shopify', shopifyLinked: true,
    externalId: 'gid://shopify/DiscountCodeNode/4488', campaignStatus: 'active', asins: [],
    unlocks: [{conditionKey:'points',audience:'everyone',points:120}],
    shopifyDisplay: {codes:['MAGNET-SHIP'],type:'Free shipping',classes:['Shipping discount'],
      details:['All customers','Minimum purchase of $50.00'],hasMoreCodes:false} };
  const requests = [];
  try {
    await routeBrandShell(page);
    await page.route('**/api/**', route => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      if (pathname.startsWith('/api/admin/coupons')) requests.push([request.method(),pathname]);
      if (pathname === '/api/auth/me') return route.fulfill({json:{customer:{nickname:'Coupon QA'},access:{canWriteConfig:true}}});
      if (pathname === '/api/admin/coupons') {
        return route.fulfill({ json: { source: 'shopify', shop: 'fixture.myshopify.com', canWrite: true, coupons: [coupon] } });
      }
      return route.fulfill({ status: 401, json: { error: 'Sign in' } });
    });
    await page.goto(origin + root + '/resources/rewards?channel=dtc');
    const list = page.locator('#res-list-rewards table');
    await list.getByText('MAGNET-SHIP',{exact:true}).waitFor();
    assert.deepEqual(await list.getByRole('columnheader').allTextContents(), ['Code','Type','Details','Source','Unlock conditions']);
    await list.getByText('MAGNET-SHIP',{exact:true}).waitFor();
    await list.getByText('Free shipping',{exact:true}).waitFor();
    await list.getByText('Minimum purchase of $50.00',{exact:true}).waitFor();
    await list.getByText('120 points',{exact:true}).waitFor();
    await page.getByRole('searchbox',{name:'Search Coupon inventory'}).fill('MAGNET-SHIP');
    assert.equal(await list.locator('tbody tr:visible').count(),1);
    assert.equal(await list.locator('tbody button, tbody a, tbody [data-do]').count(),0);
    await list.getByText('MAGNET-SHIP',{exact:true}).click();
    await list.getByText('All customers',{exact:true}).click();
    assert.equal(await page.getByRole('dialog').count(),0);
    assert.deepEqual(requests,[['GET','/api/admin/coupons']]);
  } finally {
    await page.close();
  }
});

test('Shopify coupon list fills missing codes after showing saved rules and reports an expired grant', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(3500);
  const display = { codes: [], type: 'Free shipping', classes: ['Shipping discount'], details: ['All customers'], hasMoreCodes: false };
  const coupon = { id: 'missing-code', title: 'Internal discount title', source: 'shopify',
    externalId: 'gid://shopify/DiscountCodeNode/4488', asins: [], unlocks: [], shopifyDisplay: display };
  let release, expire = false;
  const reply = new Promise(resolve => { release = resolve; });
  try {
    await routeBrandShell(page);
    await page.route('**/api/**', async route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/api/auth/me') return route.fulfill({ json: { customer: { nickname: 'Coupon QA' } } });
      if (pathname === '/api/admin/coupons') return route.fulfill({ json: { source: 'shopify', coupons: [coupon], needsShopifyCodes: true } });
      if (pathname === '/api/admin/coupons/shopify-codes') {
        await reply;
        return expire ? route.fulfill({ status: 409, json: { code: 'shopify_reauthorization_required' } }) :
          route.fulfill({ json: { displays: { [coupon.id]: { ...display, codes: ['REAL-CODE'] } } } });
      }
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto(origin + root + '/resources/rewards');
    const table = page.locator('#res-list-rewards table');
    const code = table.getByText('REAL-CODE', { exact: true });
    await table.getByText('All customers', { exact: true }).waitFor();
    const search = page.getByRole('searchbox', { name: 'Search Coupon inventory' });
    await search.fill('REAL-CODE');
    release();
    await code.waitFor();
    assert.equal(await search.inputValue(), 'REAL-CODE');
    assert.equal(await search.evaluate(el=>el===document.activeElement), true);
    expire = true;
    await page.reload();
    await page.getByRole('status').getByText(/Shopify authorization.*missing coupon codes/i).waitFor();
    await table.getByText('All customers', { exact: true }).waitFor();
    assert.equal(await table.getByText('Internal discount title', { exact: true }).count(), 0);
  } finally {
    release();
    await page.close();
  }
});

test('Campaign Review shows the saved Banner destination under Creative', async () => {
  const page = await browser.newPage({ viewport: { width: 809, height: 749 } });
  page.setDefaultTimeout(3000);
  const path = root + '/magnets/campaigns';
  const id = '0db96ae6-b6cc-446d-aea7-a976da6211ed';
  const productId = 'c9b490ca-5bce-467c-9a90-615e6f91088c';
  const productCampaign = '29d3bbaa-6b6f-4b07-b534-bfa3ca15822a';
  const blankCampaign = '22345678-1234-4234-8234-123456789000';
  const removedCampaign = 'e44c7b66-da4d-488e-9201-6ce4b5acc9ea';
  const removedProduct = '90564d61-02da-4052-8a71-9a4d6091359b';
  const productUrl = 'https://example.test/product/qa-granola';
  const destination = 'https://example.test/campaigns/campaign-banner-with-a-long-path-and-no-spaces?offer=launch';
  const record = (campaignId, name, banner) => ({
    id: campaignId, name, status: 'ended', startsAt: '2026-12-02T03:30:00Z', endsAt: '2026-12-02T04:16:00Z',
    audienceMode: 'all', priority: 97, audience: [], blocks: banner ? [{ block_type: 'hero', payload: banner }] : [],
  });
  try {
    await routeBrandShell(page);
    await page.route('**/api/**', route => {
      const { pathname, searchParams } = new URL(route.request().url());
      if (pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true } } });
      if (pathname === '/api/admin/campaigns') return route.fulfill({ json: { campaigns: [
        record(id, 'Activity Banner', { destinationType: 'activity', url: destination }),
        record(productCampaign, 'Product Banner', { destinationType: 'product', productId }),
        record(removedCampaign, 'Removed Product Banner', { destinationType: 'product', productId: removedProduct }),
        record(blankCampaign, 'Banner without a page', { destinationType: 'activity', url: 'javascript:void(0)' }),
      ] } });
      if (pathname === '/api/admin/campaigns/banner-page') {
        const page = searchParams.get('productId') === productId && searchParams.get('channel') === 'amazon'
          ? { title: 'QA granola', url: productUrl } : null;
        return route.fulfill({ json: { page } });
      }
      if (pathname === '/api/admin/campaigns/counts') return route.fulfill({ json: { counts: {} } });
      return route.fulfill({ status: 401, json: { error: 'Sign in' } });
    });
    const basic = page.locator('.mx-review-layout .panel').filter({
      has: page.getByRole('heading', { name: 'Basic information', exact: true }),
    });
    const labels = basic.locator('dt');
    const creative = page.locator('.mx-review-layout .panel').filter({
      has: page.getByRole('heading', { name: 'Creative', exact: true }),
    });
    const bannerPage = creative.locator('dl > div').filter({ has: page.locator('dt').filter({ hasText: /^(Banner destination|Product)$/ }) });
    const activity = bannerPage.getByRole('link', { name: destination, exact: true });
    const verifyActivity = async () => {
      await basic.getByText('Activity Banner', { exact: true }).waitFor();
      assert.deepEqual(await labels.allTextContents(), ['Banner name', 'Priority', 'Starts', 'Ends']);
      assert.equal(await activity.getAttribute('href'), destination);
      const bounds = await activity.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 809);
      return activity.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
    };
    await page.goto(origin + path + '/' + id + '?channel=dtc');
    const direct = await verifyActivity();
    await page.goto(origin + path + '?channel=dtc');
    await page.evaluate(() => document.addEventListener('click', () => performance.mark('banner-page-list-click'), { capture: true, once: true }));
    await page.getByRole('link', { name: 'Activity Banner', exact: true }).click();
    const switched = await verifyActivity() - await page.evaluate(() => performance.getEntriesByName('banner-page-list-click')[0].startTime);
    assert.ok(direct < 1000 && switched < 1000, `Banner page direct/list: ${direct}/${switched} ms`);
    console.log(`809px Banner page direct/list: ${Math.round(direct)}/${Math.round(switched)} ms`);

    await page.goto(origin + path + '/' + productCampaign + '?channel=amazon');
    const product = bannerPage.getByRole('link', { name: 'QA granola', exact: true });
    assert.equal(await product.getAttribute('href'), productUrl);
    await page.goto(origin + path + '/' + removedCampaign + '?channel=dtc');
    await bannerPage.getByText('Product unavailable', { exact: true }).waitFor();
    assert.equal(await bannerPage.getByRole('link').count(), 0);
    await page.goto(origin + path + '/' + blankCampaign + '?channel=dtc');
    await bannerPage.getByText('Not set', { exact: true }).waitFor();
    assert.equal(await bannerPage.getByRole('link').count(), 0);
  } finally {
    await page.close();
  }
});

test('Banner list shows one Matched Magnet column and the selected card preview numbers at most five placements', async () => {
  const page = await browser.newPage({ viewport: { width: 809, height: 749 } });
  page.setDefaultTimeout(3000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const path = root + '/magnets/campaigns';
  const active = '29d3bbaa-6b6f-4b07-b534-bfa3ca15822a';
  const ended = '0db96ae6-b6cc-446d-aea7-a976da6211ed';
  const sn = 'QA-PLACEMENTS';
  const names = ['First card Banner', 'Second card Banner', 'Third card Banner',
    'Fourth card Banner', 'Fifth card Banner', 'Sixth card Banner'];
  const records = [
    { id: ended, name: 'Historical campaign', status: 'ended', priority: 97 },
    { id: active, name: 'Active campaign', status: 'published', priority: -4, audienceMode: 'groups',
      audienceGroups: [{ name: 'All' }], audienceSummary: { unique: 6 } },
  ].map(row => ({
    startsAt: '2000-01-01T00:00:00Z', endsAt: '2099-01-01T00:00:00Z', updatedAt: '2024-02-03T00:00:00Z',
    audienceMode: 'all', audience: [], blocks: [], ...row,
  }));
  try {
    await routeBrandShell(page);
    await page.route('**/api/**', route => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      if (pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true } } });
      if (pathname === '/api/admin/campaigns') return route.fulfill({ json: { campaigns: records } });
      if (pathname === '/api/admin/campaigns/counts') return route.fulfill({ json: { counts: {} } });
      if (pathname === '/api/admin/campaigns/preview') {
        assert.deepEqual(request.postDataJSON(), { sn });
        return route.fulfill({ json: { sn, channel: 'dtc', banners: names.map(title => ({ title })) } });
      }
      return route.fulfill({ status: 401, json: { error: 'Sign in' } });
    });
    await page.goto(origin + path + '?channel=dtc');
    const activeLink = page.getByRole('link', { name: 'Active campaign', exact: true });
    await activeLink.waitFor().catch(async error => {
      throw new Error([error.message, ...pageErrors, await page.locator('main').innerText()].join('\n'));
    });
    const headers = ['Banner', 'Audience Name', 'Matched Magnet', 'Status', 'Last updated', 'Manage'];
    assert.deepEqual(await page.getByRole('columnheader').allTextContents(), headers);
    const audienceHeader = page.getByRole('columnheader', { name: 'Audience Name', exact: true });
    assert.match(await audienceHeader.getByRole('button', { name: 'About Audience Name', exact: true })
      .getAttribute('aria-description'), /saved audience names or criteria/);
    const row = name => page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
    const checkCells = async (name, matched, status) => {
      const cells = row(name).getByRole('cell');
      assert.equal(await cells.count(), headers.length);
      assert.equal(await cells.nth(headers.indexOf('Matched Magnet')).innerText(), matched);
      assert.equal(await cells.nth(headers.indexOf('Status')).innerText(), status);
      assert.match(await cells.nth(headers.indexOf('Last updated')).innerText(), /2024/);
    };
    await checkCells('Active campaign', '6', 'Active');
    assert.equal(await row('Active campaign').getByRole('cell').nth(1).innerText(), 'All');
    await checkCells('Historical campaign', '—', 'Ended');

    const status = page.getByRole('combobox', { name: 'Filter by status' });
    await status.selectOption('Ended');
    await row('Historical campaign').waitFor();
    assert.equal(await row('Active campaign').count(), 0);
    await checkCells('Historical campaign', '—', 'Ended');
    await status.selectOption('');
    await page.goto(origin + root + '/magnets/preview?mode=campaign&id=' + active + '&live=1&channel=dtc');
    const preview = page.getByRole('main');
    await preview.getByRole('heading', { name: 'Live preview', exact: true }).waitFor();
    await preview.getByRole('textbox', { name: 'Registered card SN' }).fill(sn);
    await preview.getByRole('button', { name: 'Preview by SN', exact: true }).click();
    await preview.getByRole('heading', { name: 'Banner placements', exact: true }).waitFor();
    assert.deepEqual(await preview.locator('ol li span').allTextContents(),
      names.slice(0, 5).map((name, index) => '#' + (index + 1) + ' · ' + name));
  } finally {
    await page.close();
  }
});

test('native dropdowns share the arrow inset and keep the Campaign status filter keyboard operable', async () => {
  const page = await browser.newPage({ viewport: { width: 809, height: 749 } });
  page.setDefaultTimeout(3000);
  const path = root + '/magnets/campaigns';
  const records = [
    { id: 'active-inset', name: 'Active arrow fixture', status: 'published' },
    { id: 'ended-inset', name: 'Ended arrow fixture', status: 'ended' },
  ].map(row => ({
    startsAt: '2000-01-01T00:00:00Z', endsAt: '2099-01-01T00:00:00Z',
    priority: 1, audienceMode: 'all', audience: [], blocks: [], ...row,
  }));
  try {
    await routeBrandShell(page);
    await page.route('**/api/**', route => {
      switch (new URL(route.request().url()).pathname) {
        case '/api/auth/me': return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true } } });
        case '/api/admin/campaigns': return route.fulfill({ json: { campaigns: records } });
        case '/api/admin/campaigns/counts': return route.fulfill({ json: { counts: {} } });
        case '/api/admin/recipes': return route.fulfill({ json: { recipes: [
          { id: 'inset-recipe', title: 'Arrow fixture recipe', enabled: true, updatedAt: '2026-12-03T04:00:00Z' },
        ] } });
        default: return route.fulfill({ status: 401, json: { error: 'Sign in' } });
      }
    });
    const read = control => control.evaluate(el => {
      const css = getComputedStyle(el);
      return {
        appearance: css.appearance, image: css.backgroundImage, position: css.backgroundPositionX,
        size: css.backgroundSize, padding: css.paddingInlineEnd, outline: css.outlineStyle,
      };
    });
    const verify = async control => {
      const style = await read(control);
      assert.equal(style.appearance, 'none');
      assert.notEqual(style.image, 'none');
      assert.match(style.position, /^(right 12px|calc\(100% - 12px\))$/);
      assert.equal(style.size, '16px');
      assert.equal(style.padding, '36px');
    };
    await page.goto(origin + path + '?channel=dtc');
    const filter = page.getByRole('combobox', { name: 'Filter by status', exact: true });
    const channel = page.getByRole('combobox', { name: 'Sales channel', exact: true });
    for (const width of [809, 1280, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      await verify(filter);
      await verify(channel);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await filter.focus();
    assert.equal((await read(filter)).outline, 'solid');
    await filter.press('e');
    assert.equal(await filter.inputValue(), 'Ended');
    assert.equal(await page.getByRole('link', { name: 'Active arrow fixture', exact: true }).count(), 0);
    await page.getByRole('link', { name: 'Ended arrow fixture', exact: true }).waitFor();

    await page.emulateMedia({ forcedColors: 'active' });
    const forcedColors = await read(filter);
    assert.equal(forcedColors.appearance, 'auto');
    assert.equal(forcedColors.image, 'none');
    await page.emulateMedia({ forcedColors: 'none' });
    await page.goto(origin + root + '/resources/recipes?channel=dtc');
    await verify(page.getByRole('combobox', { name: 'Status', exact: true }));
  } finally {
    await page.close();
  }
});

test('page-level list search sits beside the title and filters its original records across channels', async () => {
  const campaign = { id: 'search-campaign', name: 'Searchable campaign', status: 'Draft', lifecycleState: 'draft',
    priority: 4, audienceMode: 'all', audience: [], blocks: [] };
  const payloads = {
    '/api/admin/orders': { orders: [{ id: 'search-order', template: 'Searchable magnet', quantity: 1, stage: 'design_in_progress' }] },
    '/api/admin/batches': { defaultCapacity: 1000, orders: [{ id: 'search-order', boxes: [{ id: 'search-batch', quantity: 1, sns: ['SEARCH-SN'] }] }] },
    '/api/admin/campaigns': { campaigns: [campaign] },
    '/api/admin/campaigns/counts': { counts: {} },
    '/api/admin/products': { products: [{ id: 'search-product', title: 'Searchable product', tags: [], asin: 'B000000001', sku: 'SEARCH-SKU' }] },
    '/api/admin/coupons': { coupons: [{ id: 'search-coupon', title: 'Searchable coupon', externalId: 'SEARCH-COUPON', asins: [], unlocks: [] }] },
    '/api/admin/surveys': { surveys: [{ id: 'search-survey', title: 'Searchable survey', lifecycleState: 'draft', audience: [], questions: [] }] },
    '/api/admin/recipes': { recipes: [{ id: 'search-recipe', title: 'Searchable recipe', enabled: true }] },
  };
  const lists = [
    ['/orders', 'Orders', 'search-order'], ['/magnets/batches', 'Batches', 'search-batch'],
    ['/magnets/campaigns', 'Banner', 'Searchable campaign'], ['/resources/products', 'Products', 'Searchable product'],
    ['/resources/rewards', 'Coupons', 'Searchable coupon'], ['/resources/surveys', 'Survey', 'Searchable survey'],
    ['/resources/recipes', 'Recipes', 'Searchable recipe'],
  ];
  for (const [width, channel] of [[809, 'dtc'], [809, 'amazon'], [1440, 'dtc'], [1440, 'amazon']]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(2500);
    try {
      await page.route('**/api/**', route => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/api/admin/coupons') {
          const source = channel === 'amazon' ? 'amazon' : 'shopify';
          return route.fulfill({ json: { source, coupons: payloads[pathname].coupons.map(row => ({ ...row, source })) } });
        }
        return Object.hasOwn(payloads, pathname)
          ? route.fulfill({ json: payloads[pathname] })
          : route.fulfill({ status: 401, json: { error: 'Sign in' } });
      });
      const main = page.locator('main');
      const header = main.locator('.page-head');
      const search = header.getByRole('searchbox');
      const paint = field => field.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        resolve(rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth ? performance.now() : Infinity);
      }))));
      for (const [path, menuLabel, fieldLabel] of lists) {
        const field = main.locator('tbody').getByText(fieldLabel, { exact: true }).first();
        await page.goto(origin + root + path + '?channel=' + channel, { waitUntil: 'commit' });
        await field.waitFor();
        const direct = await paint(field);
        await search.waitFor();
        const searchRect = await search.boundingBox();
        const titleRect = await header.locator('h1').boundingBox();
        assert.ok(searchRect.x >= titleRect.x + titleRect.width && searchRect.y < titleRect.y + titleRect.height,
          `${width}px ${channel} ${path} search must sit to the right of the title`);
        await search.fill('unmatched-search-fixture');
        await field.waitFor({ state: 'hidden' });
        assert.ok(await search.evaluate(el => el === document.activeElement), `${path} retains search focus`);
        await search.fill(fieldLabel);
        await field.waitFor();
        assert.equal(await main.getByRole('searchbox').count(), 1);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

        await page.goto(origin + root + '/settings/account?channel=' + channel, { waitUntil: 'domcontentloaded' });
        const link = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: menuLabel, exact: true });
        await link.evaluate(el => el.addEventListener('click', () => performance.mark('page-search-nav'), { once: true }));
        await link.click();
        await field.waitFor();
        const viaSidebar = await paint(field) - await page.evaluate(() => performance.getEntriesByName('page-search-nav').at(-1).startTime);
        assert.ok(direct < 1000 && viaSidebar < 1000, `${width}px ${channel} ${path}: ${direct}/${viaSidebar}ms`);
        console.log(`${width}px ${channel} ${path}: ${Math.round(direct)}/${Math.round(viaSidebar)}ms`);
      }
    } finally {
      await page.close();
    }
  }
});

test('Campaigns date filter shows English dates and calendar in Chinese browsers', async () => {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 809, height: 749 } });
  page.setDefaultTimeout(3500);
  const records = [
    { id: 'previous', name: 'Previous campaign', startsAt: '2026-10-01T00:00:00Z', endsAt: '2026-11-30T23:59:59Z' },
    { id: 'overlap', name: 'Overlapping campaign', startsAt: '2026-11-29T00:00:00Z', endsAt: '2026-12-04T23:59:59Z' },
    { id: 'following', name: 'Following campaign', startsAt: '2026-12-16T00:00:00Z', endsAt: '2027-01-02T23:59:59Z' },
  ].map(row => ({ priority: 1, status: 'active', audienceMode: 'all', audience: [], blocks: [], ...row }));
  let releaseCounts;
  const countsPending = new Promise(resolve => { releaseCounts = resolve; });
  try {
    await routeBrandShell(page);
    await page.clock.setFixedTime(new Date('2026-12-03T12:00:00Z'));
    await page.route('**/api/**', route => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 824, nickname: 'Date filter fixture' }, access: { canWriteConfig: true } } });
      if (pathname === '/api/admin/campaigns') return route.fulfill({ json: { campaigns: records } });
      if (pathname === '/api/admin/campaigns/counts') {
        return countsPending.then(() => route.fulfill({ json: { counts: { overlap: 17 } } }));
      }
      return route.fulfill({ status: 401, json: { error: 'Sign in' } });
    });
    const main = page.getByRole('main');
    const dateFilter = main.getByText('Date filter', { exact: true });
    for (const channel of ['amazon', 'dtc']) {
      await page.goto(origin + '/brand/magnets/campaigns?channel=' + channel);
      await main.getByRole('link', { name: 'Overlapping campaign', exact: true }).waitFor();
      for (const [width, zoom] of [[809, 1], [1440, 1], [1920, 1], [1150, 1.5]]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(value => { document.documentElement.style.zoom = value; }, zoom);
        const controls = await dateFilter.evaluate(summary => {
          const status = summary.closest('.mx-filter').querySelector('select');
          const border = element => {
            const style = getComputedStyle(element);
            return [
              ...['Top', 'Right', 'Bottom', 'Left'].map(side => [
                style['border' + side + 'Width'],
                style['border' + side + 'Style'],
                style['border' + side + 'Color'],
              ]),
              style.borderRadius,
            ];
          };
          return {
            dateBorder: border(summary),
            statusBorder: border(status),
            heightDifference: Math.abs(summary.getBoundingClientRect().height - status.getBoundingClientRect().height),
            withinViewport: summary.getBoundingClientRect().right <= innerWidth,
          };
        });
        assert.deepEqual(controls.dateBorder, controls.statusBorder, 'Date filter uses the status filter border');
        assert.ok(controls.heightDifference <= 1, 'The two filter controls have the same height');
        assert.ok(controls.withinViewport, 'Date filter remains visible in the toolbar');
      }
    }
    await dateFilter.press('Enter');
    const from = main.getByLabel('From date', { exact: true });
    const through = main.getByLabel('Through date', { exact: true });
    for (const date of [from, through]) {
      assert.equal(await date.getAttribute('placeholder'), 'YYYY/MM/DD');
      assert.equal(await date.inputValue(), '');
    }

    const names = () => main.locator('tbody td:first-child a').allTextContents();
    await from.fill('2026/12/01');
    await from.press('Enter');
    assert.equal(await from.inputValue(), '2026/12/01');
    assert.deepEqual((await names()).sort(), ['Following campaign', 'Overlapping campaign']);

    await main.getByRole('button', { name: 'Open Through date calendar', exact: true }).click();
    const calendar = main.getByRole('group', { name: 'Through date calendar', exact: true });
    await calendar.getByText('December 2026', { exact: true }).waitFor();
    releaseCounts();
    const countColumn = (await main.getByRole('columnheader').allTextContents()).indexOf('Matched Magnet');
    assert.ok(countColumn >= 0);
    const matchingRow = main.getByRole('row').filter({ has: page.getByRole('link', { name: 'Overlapping campaign', exact: true }) });
    await matchingRow.getByRole('cell').nth(countColumn).getByText('17', { exact: true }).waitFor();
    assert.equal(await calendar.isVisible(), true, 'The counts response must leave the calendar open');
    await calendar.getByRole('button', { name: 'Previous month', exact: true }).click();
    await calendar.getByText('November 2026', { exact: true }).waitFor();
    await calendar.getByRole('button', { name: 'Next month', exact: true }).click();
    await calendar.getByRole('button', { name: 'Wednesday, December 2, 2026', exact: true }).press('ArrowRight');
    await page.keyboard.press('Enter');
    assert.equal(await through.inputValue(), '2026/12/03');
    assert.deepEqual(await names(), ['Overlapping campaign']);

    await through.fill('2026/02/30');
    await through.press('Enter');
    await main.getByRole('alert').getByText('Enter a valid date in YYYY/MM/DD format.', { exact: true }).waitFor();
    assert.deepEqual(await names(), ['Overlapping campaign']);
    await main.getByRole('button', { name: 'Open Through date calendar', exact: true }).click();
    await calendar.getByRole('button', { name: 'Clear', exact: true }).click();
    assert.equal(await through.inputValue(), '');
    assert.equal(await from.inputValue(), '2026/12/01');
    assert.deepEqual((await names()).sort(), ['Following campaign', 'Overlapping campaign']);
    await main.locator('.page-head').getByRole('button', { name: 'Clear filters', exact: true }).click();
    assert.equal((await names()).length, 3);
    await main.getByText('Date filter', { exact: true }).click();
    assert.equal(await from.inputValue(), '');
    assert.equal(await through.inputValue(), '');
  } finally {
    releaseCounts();
    await page.close();
  }
});

test('Campaign wizard uses Previous and Next with directional icons and keeps the step flow', async () => {
  const page = await browser.newPage({ viewport: { width: 809, height: 749 } });
  page.setDefaultTimeout(3500);
  const path = '/brand/magnets/campaigns';
  const id = 'wizard-arrows';
  const record = {
    id, name: 'Wizard navigation fixture', status: 'draft', startsAt: '2026-12-01T00:00:00Z',
    endsAt: '2027-01-01T00:00:00Z', priority: 4, audienceMode: 'all', audience: [], blocks: [],
  };
  try {
    await routeBrandShell(page);
    const localDraft = {
      id, name: record.name, priority: record.priority, localOnly: true,
      start: '2026-12-01', startTime: '00:00', end: '2027-01-01', endTime: '00:00',
      conditions: [], status: 'Draft', audienceMode: 'groups', audienceGroups: [],
    };
    await page.addInitScript(draft => localStorage.setItem(
      'hommio.brand.v11.audience.sample.824.campaigns', JSON.stringify({ [draft.id]: draft }),
    ), localDraft);
    await page.route('**/api/**', route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true } } });
      if (pathname === '/api/admin/campaigns') return route.fulfill({ json: { campaigns: [record] } });
      if (pathname === '/api/admin/campaigns/counts') return route.fulfill({ json: { counts: {} } });
      if (pathname === '/api/admin/campaigns/banner-products') return route.fulfill({ json: { products: [{ id: 'wizard-product', title: 'Preview product' }] } });
      if (pathname === '/api/admin/campaigns/editor') return route.fulfill({ json: { batches: [], dimensions: [] } });
      return route.fulfill({ status: 401, json: { error: 'Sign in' } });
    });
    await page.goto(origin + path + '/' + id + '?preview=local&channel=dtc');
    const main = page.getByRole('main');
    const navigation = main.getByRole('navigation', { name: 'Banner steps' });
    const current = navigation.locator('[aria-current="step"]');
    const footer = main.locator('.mx-wizard-foot');
    const previous = footer.getByRole('button', { name: 'Previous', exact: true });
    const next = footer.getByRole('button', { name: 'Next', exact: true });
    const placement = button => button.evaluate(el => {
      const text = Array.from(el.childNodes).find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      const range = document.createRange();
      range.selectNodeContents(text);
      const label = range.getBoundingClientRect();
      const icon = el.querySelector('svg').getBoundingClientRect();
      return icon.right <= label.left ? 'before' : icon.left >= label.right ? 'after' : 'overlapping';
    });
    await navigation.getByRole('button', { name: /Audience/ }).click();
    assert.match(await current.innerText(), /Audience/);
    assert.deepEqual(await footer.getByRole('button').allTextContents(), ['Previous', 'Next']);
    for (const width of [809, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      assert.equal(await previous.locator('svg path').getAttribute('d'), 'M20 12H5m6-6-6 6 6 6');
      assert.equal(await next.locator('svg path').getAttribute('d'), 'M4 12h15m-6-6 6 6-6 6');
      assert.equal(await placement(previous), 'before');
      assert.equal(await placement(next), 'after');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }

    await previous.press('Enter');
    assert.match(await current.innerText(), /Basic Information/);
    await main.locator('.page-head').getByRole('link', { name: 'Back to banners', exact: true }).waitFor();
    assert.equal(await footer.getByRole('link', { name: 'Back to banners', exact: true }).count(),0);
    await next.press('Enter');
    assert.match(await current.innerText(), /Audience/);
    const audience=main.getByRole('region',{name:'Audience 1',exact:true});
    await audience.getByRole('combobox',{name:'Filter by',exact:true}).selectOption('purchase_intent');
    await audience.getByRole('combobox',{name:'Value',exact:true}).selectOption('High');
    await audience.getByRole('button',{name:'Check audience size',exact:true}).click();
    await audience.locator('.ab-result > dl dd').filter({hasText:/^18$/}).waitFor();
    await next.click();
    assert.match(await current.innerText(), /Creative/);
    await main.getByRole('combobox',{name:'Product',exact:true}).selectOption('wizard-product');
    await main.getByLabel('Upload Image',{exact:true}).waitFor();
    assert.equal(await main.getByRole('heading',{name:'Audience 1',exact:true}).count(),0);
    await previous.click();
    assert.match(await current.innerText(), /Audience/);
  } finally {
    await page.close();
  }
});

test('filled buttons keep their backgrounds and hide their borders in Brand Hub', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(4000);
  try {
    await routeThemeWorkspace(page, { name: 'Button QA', primaryColor: '#4FE9EB', secondaryColor: '#CFCCCC' });
    await page.route('**/api/admin/products?*', route => route.fulfill({ json: {
      products: [{ id: 'qa-product', title: 'Button QA product', price: '10.00', tags: [] }], canWrite: true,
    } }));
    await page.goto(origin + root + '/resources/products?channel=dtc');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--cta').trim() === '#4FE9EB');
    const sync = page.getByRole('button', { name: 'Sync products', exact: true });
    const paint = locator => locator.evaluate(element => {
      const css = getComputedStyle(element);
      return { border: css.borderTopColor === 'rgba(0, 0, 0, 0)' ? '0px' : css.borderTopWidth,
        background: css.backgroundColor, shadow: css.boxShadow,
        outline: css.outlineStyle, height: element.getBoundingClientRect().height };
    });
    const initial = await paint(sync);
    assert.equal(initial.background, 'rgb(79, 233, 235)');
    assert.equal(initial.border, '0px');
    await sync.focus();
    assert.equal((await paint(sync)).outline, 'solid');
    await sync.hover();
    const hover = await paint(sync);
    assert.notEqual(hover.background, initial.background);
    assert.equal(hover.border, initial.border);
    await page.mouse.down();
    const pressed = await paint(sync);
    await page.mouse.move(0, 0);
    await page.mouse.up();
    assert.notEqual(pressed.background, hover.background);
    assert.equal(pressed.border, initial.border);
    assert.equal(pressed.height, initial.height);

    await page.evaluate(() => {
      const section = document.createElement('section');
      section.setAttribute('aria-label', 'Button variants');
      section.innerHTML = `
        <button class="btn danger">Destructive</button>
        <button class="btn tertiary">Tertiary</button>
        <button class="btn primary" disabled>Disabled CTA</button>
        <button class="btn secondary" aria-pressed="true">Selected</button>
        <div class="heading-actions"><button class="btn secondary">Page action</button></div>
        <button class="btn ghost">Ghost</button>
        <button class="btn link">Link action</button>
        <button class="icon-btn" aria-label="Close"></button>
        <button class="qk-remove">Remove</button>
        <button class="survey-row-action">Move</button>
        <button class="res-forward">Open</button>
        <div class="mx-calendar-days"><button>Day</button></div>
        <div class="hub-action-items"><ul><li><button>Menu action</button></li></ul></div>
        <input aria-label="Filter results">
        <div class="in-provider-config"><div class="in-config-section"><button class="btn primary">Connect integration</button></div></div>
        <div class="amazon-sync-actions"><button class="btn secondary">Refresh reviews</button></div>
        <div class="community-platforms"><button aria-pressed="true">Selected platform</button></div>
        <button class="survey-wizard-step" aria-current="step">Current survey step</button>
      `;
      document.body.append(section);
    });
    const variants = page.getByRole('region', { name: 'Button variants' });
    for (const label of ['Destructive', 'Disabled CTA', 'Selected', 'Connect integration', 'Refresh reviews', 'Selected platform', 'Current survey step']) {
      const state = await paint(variants.getByRole('button', { name: label, exact: true }));
      assert.equal(state.border, initial.border, label);
      assert.notEqual(state.background, 'rgba(0, 0, 0, 0)', label);
    }
    const disabled = variants.getByRole('button', { name: 'Disabled CTA' });
    assert.ok(await disabled.isDisabled());
    assert.deepEqual(await disabled.evaluate(button => {
      const css = getComputedStyle(button);
      return [css.opacity, css.cursor];
    }), ['1', 'not-allowed']);
    for (const label of ['Page action', 'Tertiary', 'Ghost', 'Link action', 'Close', 'Remove', 'Move', 'Open', 'Day', 'Menu action']) {
      const action = await paint(variants.getByRole('button', { name: label, exact: true }));
      assert.equal(action.background, 'rgb(235, 235, 235)', label);
      assert.equal(action.border, '0px', label);
      if (label === 'Page action') assert.notEqual(action.shadow, 'none');
    }
    assert.notEqual((await paint(variants.getByRole('textbox', { name: 'Filter results' }))).border, initial.border);
    for (const [width, zoom] of [[809, 1], [1920, 1], [1150, 1.5]]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(value => { document.documentElement.style.zoom = value; }, zoom);
      assert.equal((await paint(sync)).border, initial.border);
      assert.ok(await sync.evaluate(button => button.getBoundingClientRect().right <= innerWidth));
    }
  } finally {
    await page.close();
  }
});
