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
    const apply = page.getByRole('button',{name:'Apply color',exact:true});
    assert.ok(await apply.isVisible(),'the picker has an explicit confirmation');
    const pending = await page.locator('hex-color-picker').evaluate(picker=>picker.color.toUpperCase());
    assert.notEqual(pending,'#10FF23');
    assert.equal(await primary.inputValue(), '#10FF23');
    await page.keyboard.press('Escape');
    assert.equal(await primary.inputValue(), '#10FF23');
    assert.equal(await apply.count(),0);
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
      ctx.fillStyle='#2573a4';ctx.fillRect(0,0,56,80);
      ctx.fillStyle='#a94329';ctx.fillRect(56,0,24,80);
      const logo=canvas.toDataURL();
      return {logo, colors:await Hub.logoSwatches(logo)};
    });
    assert.ok(colors.length>=2);
    assert.ok(colors.every(color=>/^#[0-9A-F]{6}$/.test(color)));
    await page.getByLabel('Upload brand logo').setInputFiles({name:'fieldwork-palette.png',mimeType:'image/png',buffer:Buffer.from(logo.split(',')[1],'base64')});
    const primaryRecommendation=page.getByRole('button',{name:/^Recommended primary color #/});
    const secondaryRecommendation=page.getByRole('button',{name:/^Recommended secondary color #/});
    await primaryRecommendation.waitFor({timeout:3000});
    assert.ok((await primaryRecommendation.getAttribute('aria-label')).endsWith(colors[0]));
    assert.ok((await secondaryRecommendation.getAttribute('aria-label')).endsWith(colors[1]));
    assert.equal(await secondary.inputValue(),'#FF99EE');
    await secondaryRecommendation.click();
    assert.equal(await page.locator('hex-color-picker').evaluate(picker=>picker.color.toUpperCase()),colors[1]);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(await secondary.inputValue(),'#FF99EE');
    await secondaryRecommendation.click();
    const sampled=page.getByRole('button',{name:'Use logo color '+colors[0],exact:true});
    await sampled.click();
    assert.equal(await secondary.inputValue(),'#FF99EE');
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:900});
      await page.evaluate(value=>{document.body.style.zoom=value;},zoom);
      assert.ok(await apply.isVisible());
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    }
    await apply.click();
    assert.equal(await secondary.inputValue(),colors[0]);
    assert.equal(await apply.count(),0);

    const monoImage=await require('sharp')({create:{width:32,height:32,channels:3,background:'#202020'}}).png().toBuffer();
    await page.getByLabel('Upload brand logo').setInputFiles({name:'mono.png',mimeType:'image/png',buffer:monoImage});
    await secondaryRecommendation.and(page.getByTitle('Derived from the main logo color',{exact:true})).waitFor({timeout:3000});
    const monoPrimary=await primaryRecommendation.getAttribute('aria-label');
    const monoSecondary=await secondaryRecommendation.getAttribute('aria-label');
    assert.notEqual(monoPrimary.split(' ').at(-1),monoSecondary.split(' ').at(-1));
    assert.match(await secondaryRecommendation.getAttribute('title'),/derived/i);
    assert.equal(await secondary.inputValue(),colors[0]);

    const emptyImage=await require('sharp')({create:{width:32,height:32,channels:4,background:'#00000000'}}).png().toBuffer();
    await page.getByRole('button',{name:'Pick primary color',exact:true}).click();
    await page.getByLabel('Upload brand logo').setInputFiles({name:'empty.png',mimeType:'image/png',buffer:emptyImage});
    await page.getByText('No usable colors found in this logo.',{exact:true}).waitFor({timeout:3000});
    await primaryRecommendation.waitFor({state:'hidden'});
    await secondaryRecommendation.waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Use initials',exact:true}).click();
    await page.getByText('Upload a brand logo to sample its colors.',{exact:true}).waitFor({timeout:3000});
  } finally {await browser.close();}
});
