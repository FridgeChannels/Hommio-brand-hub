const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

test('color fields support direct hex editing, a keyboard picker and local logo sampling', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({permissions:['clipboard-read','clipboard-write']});
    const url = pathToFileURL(path.join(__dirname,'index.html')).href+'#/brand/settings/identity';
    await page.goto(url);
    const primary = page.locator('#identity-hex-primary');
    const secondary = page.locator('#identity-hex-secondary');
    await primary.waitFor({timeout:1500});
    assert.match(await primary.inputValue(), /^#[0-9A-F]{6}$/i);
    await primary.fill('abc');
    assert.equal(await page.evaluate(()=>Hub.colorValue('primary')), '#AABBCC');
    await primary.fill('#FZ0011');
    assert.equal(await primary.getAttribute('aria-invalid'), 'true');
    assert.equal(await page.evaluate(()=>Hub.colorValue('primary')), null);
    await primary.fill('10ff23');
    await page.getByRole('button',{name:'Pick primary color',exact:true}).click();
    const hs = page.locator('hex-color-picker').getByRole('slider').first();
    await hs.focus();
    await hs.press('ArrowRight');
    assert.notEqual(await page.evaluate(()=>Hub.colorValue('primary')), '#10FF23');
    await page.keyboard.press('Escape');
    await secondary.fill('f9e');
    assert.equal(await page.evaluate(()=>Hub.colorValue('secondary')), '#FF99EE');
    await page.getByRole('button',{name:'Copy secondary hex'}).click();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()), '#FF99EE');
    await primary.focus();
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.press(modifier+'+A');
    await page.keyboard.press(modifier+'+V');
    assert.equal(await primary.inputValue(), '#FF99EE');
    const {colors,logo} = await page.evaluate(async()=>{
      const canvas = document.createElement('canvas');
      canvas.width=80; canvas.height=80;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#2573a4';ctx.fillRect(0,0,40,80);
      ctx.fillStyle='#a94329';ctx.fillRect(40,0,40,80);
      const logo=canvas.toDataURL();
      return {logo, colors:await Hub.logoSwatches(logo)};
    });
    assert.ok(colors.length>=2);
    assert.ok(colors.every(color=>/^#[0-9A-F]{6}$/.test(color)));
    await page.getByRole('button',{name:'Pick secondary color'}).click();
    await page.getByLabel('Upload brand logo').setInputFiles({name:'fieldwork-palette.png',mimeType:'image/png',buffer:Buffer.from(logo.split(',')[1],'base64')});
    const sampled=page.getByRole('button',{name:'Use logo color '+colors[0]});
    await sampled.click();
    assert.equal(await secondary.inputValue(),colors[0]);
    await page.setViewportSize({width:390,height:844});
    assert.ok(await sampled.isVisible());
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  } finally {await browser.close();}
});
