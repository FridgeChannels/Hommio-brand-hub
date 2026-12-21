const { chromium } = require('playwright');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
(async () => {
  const origin = 'https://tapnext.hommio.ai';
  const sn = process.env.SIM_TEST_SN;
  assert.match(sn || '', /^[A-Z0-9-]{4,80}$/);
  const run = randomUUID().slice(0,8);
  const label = 'Simulation check '+run;
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const writes=[];
    async function visit(device,at) {
      const context=await browser.newContext({viewport:{width:390,height:844}});
      const page=await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror',e=>console.error(e.message));
      page.on('request',r=>{if(r.method()==='POST')writes.push(new URL(r.url()).pathname);});
      const entry=await page.goto(origin+'/sim/p/'+sn);
      assert.equal(entry.status(),200);
      await page.getByLabel('Simulated time').fill(at);
      await page.getByLabel('Device ID').fill(device);
      await page.getByRole('button',{name:'Open card'}).click();
      await page.waitForURL(origin+'/sim/app/p/'+sn);
      await page.getByRole('navigation',{name:'Main navigation'}).waitFor();
      console.log('Card rendered for',device);
      await page.goto(origin+'/sim/app/p/'+sn+'/shopping');
      return page;
    }
    const a=await visit('qa-shared-'+run+'-A','2026-03-15 08:30:00');
    await a.getByRole('textbox',{name:'Add an item'}).fill(label);
    await a.getByRole('button',{name:'Add item',exact:true}).click();
    await a.getByText(label,{exact:true}).first().waitFor();
    const b=await visit('qa-shared-'+run+'-B','2026-04-15 10:00:00');
    await b.getByText(label,{exact:true}).first().waitFor();
    assert.ok(writes.some(p=>p.endsWith('/observation')));
    assert.ok(writes.every(p=>p.startsWith('/sim/')));
    console.log('Two-device shared list confirmed',run,'total simulation POST requests',writes.length);
  } finally {await browser.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
