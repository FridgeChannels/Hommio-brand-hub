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
    await page.getByText('Upload a brand logo to sample its colors.',{exact:true}).waitFor();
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
    await page.reload();
    await page.getByLabel('Upload brand logo').setInputFiles({name:'fieldwork-palette.png',mimeType:'image/png',buffer:Buffer.from(logo.split(',')[1],'base64')});
    await page.getByRole('button',{name:'Replace logo',exact:true}).waitFor();
    assert.equal(await page.locator('.identity-color-recommendation').count(),0,'recommendations are shown directly in the selectors');
    await page.waitForFunction(([first,second])=>document.querySelector('#identity-hex-primary').value===first &&
      document.querySelector('#identity-hex-secondary').value===second,colors,{timeout:3000});
    assert.deepEqual(await page.locator('.identity-color-line [data-hex]').evaluateAll(swatches=>swatches.map(swatch=>swatch.dataset.hex)),colors.slice(0,2));
    const pickSecondary=page.getByRole('button',{name:'Pick secondary color',exact:true});
    await pickSecondary.click();
    assert.equal(await page.locator('hex-color-picker').evaluate(picker=>picker.color.toUpperCase()),colors[1]);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(await secondary.inputValue(),colors[1]);
    await pickSecondary.click();
    const sampled=page.getByRole('button',{name:'Use logo color '+colors[0],exact:true});
    await sampled.click();
    assert.equal(await secondary.inputValue(),colors[1]);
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
    const monoLogo='data:image/png;base64,'+monoImage.toString('base64');
    const [monoPrimary]=await page.evaluate(logo=>Hub.logoSwatches(logo),monoLogo);
    await page.getByLabel('Upload brand logo').setInputFiles({name:'mono.png',mimeType:'image/png',buffer:monoImage});
    await page.waitForFunction(expected=>document.querySelector('#identity-hex-primary').value===expected,monoPrimary,{timeout:3000});
    assert.equal(await secondary.inputValue(),colors[0]);
    await pickSecondary.click();
    await page.getByTitle('Derived from the main logo color',{exact:true}).click();
    const monoSecondary=await page.locator('hex-color-picker').evaluate(picker=>picker.color.toUpperCase());
    assert.notEqual(monoSecondary,monoPrimary);
    assert.equal(await secondary.inputValue(),colors[0]);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();

    await page.reload();
    await page.getByLabel('Upload brand logo').setInputFiles({name:'mono.png',mimeType:'image/png',buffer:monoImage});
    await page.waitForFunction(([first,second])=>document.querySelector('#identity-hex-primary').value===first &&
      document.querySelector('#identity-hex-secondary').value===second,[monoPrimary,monoSecondary],{timeout:3000});

    const emptyImage=await require('sharp')({create:{width:32,height:32,channels:4,background:'#00000000'}}).png().toBuffer();
    await page.getByRole('button',{name:'Pick primary color',exact:true}).click();
    await page.getByLabel('Upload brand logo').setInputFiles({name:'empty.png',mimeType:'image/png',buffer:emptyImage});
    await page.getByText('No usable colors found in this logo.',{exact:true}).waitFor({timeout:3000});
    assert.equal(await primary.inputValue(),monoPrimary);
    assert.equal(await secondary.inputValue(),monoSecondary);
    assert.equal(await page.getByRole('button',{name:'Use initials',exact:true}).count(),0);
  } finally {await browser.close();}
});

test('Brand appearance pairs compact identity and color fields as space allows', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const url = pathToFileURL(path.join(__dirname,'index.html')).href+'#/brand/settings/identity';
    await page.goto(url);
    await page.locator('#identity-hex-primary').waitFor();
    const logo = await require('sharp')({create:{width:24,height:24,channels:3,background:'#202020'}}).png().toBuffer();
    await page.getByLabel('Upload brand logo').setInputFiles({name:'logo.png',mimeType:'image/png',buffer:logo});
    await page.getByRole('button',{name:'Replace logo',exact:true}).waitFor();
    for (const [width,zoom,paired] of [[809,1,false],[1280,1,true],[1920,1,true],[1150,1.5,false],[570,1,false]]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(value=>{document.body.style.zoom=value;},zoom);
      const layout = await page.evaluate(()=>{
        const appearance = document.querySelector('.in-identity');
        const name = document.querySelector('#in-name');
        const colors = [...appearance.querySelectorAll('.identity-color-line')];
        return {
          panel:appearance.offsetWidth, name:name.offsetWidth, colors:colors.map(element=>element.offsetWidth),
          rows:[appearance.querySelector('#in-logo-title'),name.closest('label'),...colors.map(element=>element.previousElementSibling)]
            .map(element=>Math.round(element.getBoundingClientRect().top)),
          logoActionsBesideLogo:
            appearance.querySelector('#in-logo-choose').getBoundingClientRect().left>
            appearance.querySelector('#in-current-logo').getBoundingClientRect().right,
          overflow:document.documentElement.scrollWidth>innerWidth,
        };
      });
      const size = width+' at '+zoom*100+'%';
      assert.ok(layout.panel<=610 && layout.name<=242 && layout.colors.every(value=>value<=178),
        size+' controls should be compact: '+JSON.stringify(layout));
      const [logo,name,primary,secondary] = layout.rows;
      if (paired) {
        assert.ok(Math.abs(logo-name)<=1 && Math.abs(primary-secondary)<=1 && primary>name,size);
      } else {
        assert.ok(logo<name && name<primary && primary<secondary,size);
      }
      assert.ok(layout.logoActionsBesideLogo,size+' logo actions should stay next to the artwork');
      assert.equal(layout.overflow,false,size);
    }
  } finally {await browser.close();}
});
