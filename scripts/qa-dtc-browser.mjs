import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const sn = process.env.HOMMIO_QA_DTC_SN?.trim().toUpperCase();
assert.match(sn ?? '', /^[A-Z0-9-]{4,80}$/, 'Set HOMMIO_QA_DTC_SN to a registered DTC test card.');

const origin = new URL(process.env.HOMMIO_QA_CONSUMER_ORIGIN || 'http://127.0.0.1:5173');
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname);
assert.ok(origin.protocol === 'https:' || (local && origin.protocol === 'http:'), 'Use an HTTPS test origin or a local HTTP origin.');
assert.equal(origin.href, `${origin.origin}/`, 'Supply the origin without credentials, a path, or query parameters.');

const base = `${origin.origin}/p/${sn}`;
const apiPath = `/api/consumer/cards/${sn}`;
const cardEndpoint = `${origin.origin}${apiPath}/quikr?view=menu`;
const limitMs = 1000;
const trace = process.argv.includes('--trace');
const runs = Number(process.env.HOMMIO_QA_PERF_RUNS ?? 1);
assert.ok(Number.isInteger(runs) && runs >= 1, 'HOMMIO_QA_PERF_RUNS must be a positive integer.');
const pages = [
  { label: 'For You', path: '', field: 'first Banner image', selector: '.recommendation .rec-photo img', kind: 'image' },
  { label: 'Shopping List', path: '/shopping', field: 'saved list item count', selector: '.market-list-heading > span', kind: 'count' },
  { label: 'Quikr', path: '/quikr', field: 'first configured shortcut', selector: '[aria-label="Suggested requests"] li button', kind: 'text' },
  { label: 'Community', path: '/community', field: 'first post title', selector: '.community-card .story-text h2', kind: 'text' },
  { label: 'Coupons', path: '/coupons', field: 'saved ready coupon count', selector: '.coupon-tabs button b', kind: 'count' },
];
const pageFilter = process.env.HOMMIO_QA_PERF_PAGE?.trim().toLowerCase();
const measuredPages = pageFilter ? pages.filter(({ label }) => label.toLowerCase() === pageFilter) : pages;
assert.ok(measuredPages.length, 'HOMMIO_QA_PERF_PAGE must match a page label in the report.');
const sourceFilter = process.env.HOMMIO_QA_PERF_SOURCE?.trim().toLowerCase();
const sourcePage = sourceFilter ? pages.find(({ label }) => label.toLowerCase() === sourceFilter) : undefined;
assert.ok(!sourceFilter || (sourcePage && !measuredPages.includes(sourcePage)),
  'HOMMIO_QA_PERF_SOURCE must match a page label outside the measured targets.');

const response = await fetch(cardEndpoint, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
assert.ok(response.ok, `DTC test card could not be read (HTTP ${response.status}).`);
const card = await response.json();
assert.equal(card.sn, sn, 'The response must belong to the selected test card.');
assert.equal(card.channel, 'dtc', 'The test card must be registered to DTC.');

async function waitForField(page, target, switched) {
  const result = await page.waitForFunction(({ selector, kind, switched }) => {
    if (switched && window.qaMenuClickedAt === undefined) return false;
    const element = document.querySelector(selector);
    if (!element) return false;
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (!rect.width || !rect.height || rect.bottom <= 0 || rect.top >= innerHeight || style.visibility !== 'visible') return false;
    if (kind === 'image') return element.complete && element.naturalWidth > 0 ? { hasData: true } : false;
    const content = element.textContent.trim();
    if (!content) return false;
    return { hasData: kind !== 'count' || Number.parseInt(content, 10) > 0 };
  }, { selector: target.selector, kind: target.kind, switched }, { polling: 'raf', timeout: 12000 });
  const { hasData } = await result.jsonValue();
  const elapsed = await page.evaluate(switched => new Promise(resolve => {
    requestAnimationFrame(() => resolve(performance.now() - (switched ? window.qaMenuClickedAt : 0)));
  }), switched);
  return { milliseconds: Math.round(elapsed), hasData, passed: hasData && elapsed <= limitMs };
}

async function traceFirstPaint(page, target, switched) {
  return page.evaluate(({ apiPath, imageSelector, switched }) => {
    const start = switched ? window.qaMenuClickedAt : 0;
    const image = imageSelector && document.querySelector(imageSelector);
    return performance.getEntriesByType('resource').flatMap(entry => {
      if (entry.responseEnd <= start) return [];
      const url = new URL(entry.name);
      const isCardApi = url.origin === location.origin &&
        (url.pathname === apiPath || url.pathname.startsWith(apiPath + '/'));
      const path = isCardApi ? url.pathname.slice(apiPath.length) : null;
      const request = path === '' ? 'home'
        : path === '/quikr' && url.searchParams.get('view') === 'menu' ? 'quikr menu'
        : path === '/shopping' && url.searchParams.get('view') === 'list' ? 'shopping list'
        : ['/shopping', '/records', '/community', '/quikr', '/me', '/earn-surveys'].includes(path) ? path.slice(1)
        : image?.currentSrc === entry.name ? 'first Banner image'
        : null;
      if (!request) return [];
      return [{
        request,
        startedMs: Math.round(entry.startTime - start),
        ...(entry.responseStart > 0 && { firstByteMs: Math.round(entry.responseStart - start) }),
        finishedMs: Math.round(entry.responseEnd - start),
      }];
    });
  }, { apiPath, imageSelector: target.kind === 'image' ? target.selector : null, switched });
}

async function measure(browser, target, switched) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  try {
    await context.route('**/*', route => ['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())
      ? route.continue()
      : route.fulfill({ status: 204 }));
    const page = await context.newPage();
    if (switched) {
      const source = sourcePage ?? (target.path ? pages[0] : pages[1]);
      await page.goto(base + source.path, { waitUntil: 'commit' });
      await waitForField(page, source, false);
      const link = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: target.label, exact: true });
      await link.evaluate(element => {
        element.addEventListener('click', () => { window.qaMenuClickedAt = performance.now(); }, { capture: true, once: true });
      });
      await link.click();
    } else {
      await page.goto(base + target.path, { waitUntil: 'commit' });
    }
    const result = await waitForField(page, target, switched);
    assert.equal(new URL(page.url()).pathname, new URL(base + target.path).pathname, 'The target page must stay on the selected DTC card.');
    return trace ? { ...result, requests: await traceFirstPaint(page, target, switched) } : result;
  } catch (error) {
    return { passed: false, error: error.message.split('\n')[0].replaceAll(sn, '[test card]') };
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  for (let run = 1; run <= runs; run++) {
    for (const target of measuredPages) {
      const direct = await measure(browser, target, false);
      const switchIn = await measure(browser, target, true);
      const source = sourcePage ?? (target.path ? pages[0] : pages[1]);
      console.log(JSON.stringify({ run, page: target.label, from: source.label, field: target.field, limitMs, direct, switchIn }));
      if (!direct.passed || !switchIn.passed) process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
