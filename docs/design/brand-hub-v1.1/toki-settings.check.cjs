const assert=require('node:assert/strict');
const {test}=require('node:test');
const {chromium}=require('playwright');

test('Toki settings appears after connecting and hides again after disconnecting',async()=>{
  const origin=process.env.HUB_PREVIEW_ORIGIN||'http://127.0.0.1:4178';
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width:1161,height:960}});
    page.setDefaultTimeout(3000);
    const main=page.getByRole('main');
    const card=main.locator('.in-provider').filter({has:page.getByRole('heading',{name:'Toki / Loyalty',exact:true})});
    const status=card.getByText('Disconnected',{exact:true});
    const settings=card.getByRole('link',{name:'Toki / Loyalty settings',exact:true});
    const connect=card.getByRole('button',{name:'Connect',exact:true});
    const disconnect=card.getByRole('button',{name:'Disconnect',exact:true});
    const painted=()=>status.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const box=el.getBoundingClientRect();
      resolve(box.width>0&&box.top>=0&&box.bottom<=innerHeight?performance.now():Infinity);
    }))));
    await page.goto(origin+'/brand/settings/integrations?channel=dtc',{waitUntil:'domcontentloaded'});
    const direct=await painted();
    await connect.waitFor();
    assert.equal(await settings.count(),0,'a disconnected Toki card only offers Connect');
    await connect.click();
    await page.getByRole('dialog').getByRole('button',{name:'Connect',exact:true}).click();
    await card.getByText('Connected',{exact:true}).waitFor();
    assert.equal(await connect.count(),0);
    await settings.click();
    await main.getByRole('heading',{name:'Toki / Loyalty settings',exact:true}).waitFor();
    await main.getByRole('link',{name:'Integrations',exact:true}).click();
    await disconnect.click();
    await page.getByRole('dialog').getByRole('button',{name:'Disconnect',exact:true}).click();
    await status.waitFor();
    await connect.waitFor();
    assert.equal(await settings.count(),0);
    await page.goto(origin+'/brand/settings/account?channel=dtc');
    await page.evaluate(()=>document.addEventListener('click',event=>{window.tokiClicked=event.timeStamp;},{once:true,capture:true}));
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Integrations',exact:true}).click();
    const switched=await painted()-await page.evaluate(()=>window.tokiClicked);
    assert.ok([direct,switched].every(ms=>ms>=0&&ms<1000),[direct,switched].join(' / ')+' ms');
    console.log('Toki DTC sample status '+Math.round(direct)+' ms direct / '+Math.round(switched)+' ms sidebar');
  } finally {await browser.close();}
});
