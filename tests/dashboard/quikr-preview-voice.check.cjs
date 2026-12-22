const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

test('local component preview starts the consumer voice session', async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const hub = 'http://127.0.0.1:4180';
    const fixture = (
      '<meta name="hommio-consumer-origin" content="http://127.0.0.1:5173"><link rel="stylesheet" href="/brand-ui-assets/engagement-preview.css"><main></main>' +
      '<script>window.Hub={afterRender(){},channel:()=>"dtc",h:s=>s.replaceAll(\'"\',\'&quot;\'),consumerUrl:(p,o)=>new URL(p,o).href}</script>' +
      '<script src="/brand-ui-assets/component-preview.js"></script>' +
      '<script>document.querySelector("main").innerHTML=Hub.componentPreview("quikr");Hub.mountComponentPreviews()</script>');
    const sn = 'QTEST-BROWSER';
    await page.route(hub + '/api/admin/component-preview/quikr-card?channel=dtc', route => {
      assert.equal(route.request().method(), 'POST');
      return route.fulfill({json:{sn}});
    });
    await page.route('**/api/consumer/cards/' + sn + '**', route => route.fulfill({json:{
      sn, channel:'dtc', brand:'Test', shortcuts:[], appearance:{}, products:[], banners:[],
    }}));
    await page.addInitScript(() => {
      window.SpeechRecognition = class {
        start() { this.onaudiostart?.(); document.body.dataset.voiceLanguage = this.lang; }
        abort() {}
      };
    });
    await page.goto(hub + '/brand-ui-assets/component-preview.js');
    await page.setContent(fixture);
    const frame = page.frameLocator('iframe');
    const speak = frame.getByRole('button',{name:'Tap to speak'});
    await speak.waitFor();
    assert.ok(page.frames().some(frame => new URL(frame.url()).pathname === '/p/' + sn + '/quikr'));
    const direct = await browser.newPage();
    await direct.route('**/api/consumer/cards/' + sn + '**', route => route.fulfill({json:{
      sn, channel:'dtc', brand:'Test', shortcuts:[], appearance:{}, products:[], banners:[],
    }}));
    await direct.goto('http://127.0.0.1:5173/p/' + sn + '/quikr');
    await direct.getByRole('navigation',{name:'Main navigation'}).waitFor();
    await direct.close();
    assert.equal(await frame.getByRole('navigation',{name:'Main navigation'}).count(),0);
    assert.ok(await speak.isEnabled(), 'Tap to speak must be enabled');
    assert.equal(await frame.locator('body').evaluate(() => document.featurePolicy.allowsFeature('microphone')),true);
    await speak.click();
    await frame.locator('body[data-voice-language="en-US"]').waitFor({state:'attached'});
  } finally { await browser.close(); }
});
