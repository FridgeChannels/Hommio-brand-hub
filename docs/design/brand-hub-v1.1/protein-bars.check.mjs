import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.PROTEIN_TEST_ORIGIN || 'http://127.0.0.1:4178';
const path = '/brand/protein-bars';
test('the series requires a signed-in brand', async () => {
  const response = await fetch(base + path, { redirect: 'manual' });
  assert.equal(response.status, 302);
  assert.ok(response.headers.get('location').startsWith('/login?redirectedFrom='));
});

test('the preview operator can inspect the stored series and switch channels', async () => {
  assert.ok(process.env.TEST_PASSWORD, 'Set the existing preview account TEST_PASSWORD');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(base + path);
    await page.locator('input[type=email]').fill('preview-test@fc.dev');
    await page.locator('input[type=password]').fill(process.env.TEST_PASSWORD);
    await page.locator('button[type=submit]').click();
    await page.getByText('海盐黑巧蛋白棒 · 6 支装', {exact:true}).waitFor();
    await page.getByRole('link', {name:'Amazon', exact:true}).click();
    await page.getByText('可可榛果蛋白棒 · 12 支装', {exact:true}).waitFor();
    assert.equal(await page.getByText('海盐黑巧蛋白棒 · 6 支装', {exact:true}).count(), 0);
    for (const [tab, value] of [['磁卡订单','TFPB-AMAZON-001'],['箱子与 SN','TFPB-AMAZON-B01'],['活动','Trailform · 组合装上新'],['优惠券','组合装尝鲜券'],['问卷','你最想在组合装里加哪一种口味？']]) {
      await page.getByRole('link', {name:tab,exact:true}).click();
      await page.getByText(value, {exact:true}).waitFor();
      assert.doesNotMatch(await page.locator('body').innerText(), /mockdata|Fieldwork Coffee/i);
    }
    await page.reload();
    await page.getByText('你最想在组合装里加哪一种口味？', {exact:true}).waitFor();
  } finally { await browser.close(); }
});

test('the workspace sidebar omits the protein series', async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1161, 390]) {
      const page = await browser.newPage({viewport: {width, height: 960}});
      const started = Date.now();
      await page.goto(base + '/brand/settings/integrations/shopify');
      const shop = page.getByText('fieldwork-coffee.myshopify.com', {exact:true});
      await shop.waitFor();
      const directMs = Date.now() - started;
      const nav = page.getByRole('navigation', {name:'Main navigation'});
      if (width === 390) await page.getByRole('button', {name:'Open navigation'}).click();
      assert.equal(await nav.locator('a[href*="/brand/protein-bars"]').count(), 0);
      await nav.getByRole('link', {name:'Integrations', exact:true}).click();
      const clickStart = Date.now();
      await page.getByRole('link', {name:'Shopify settings', exact:true}).click();
      await shop.waitFor();
      const clickMs = Date.now() - clickStart;
      console.log(width + 'px sample shop direct ' + directMs + 'ms, click ' + clickMs + 'ms');
      assert.ok(directMs < 1000 && clickMs < 1000);
      await page.getByLabel('Sales channel').selectOption('amazon');
      if (width === 390) await page.getByRole('button', {name:'Open navigation'}).click();
      await nav.getByRole('button', {name:'Orders', exact:true}).waitFor();
      assert.equal(await nav.getByRole('link', {name:'蛋白棒系列', exact:true}).count(), 0);
      await page.close();
    }
  } finally { await browser.close(); }
});
