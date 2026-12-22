// Run with node --import tsx --test and the isolated 9017 shop's Supabase environment.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {Readable} = require('node:stream');
const {chromium} = require('playwright');

test('same registered card answers and opens its products in both entry points', async () => {
  assert.equal(process.env.SUPABASE_URL, 'http://127.0.0.1:58531');
  const {getSupabase} = await import('../../src/clients/supabase.client.ts');
  const {handleConsumerCards} = await import('../../src/api/consumer-cards.ts');
  const register = async () => {
    const {data,error} = await getSupabase().rpc('hommio_default_quikr_card',{p_customer:9017,p_channel:'dtc'});
    if(error) throw error;
    return data;
  };
  const sn = await register();
  const consumer = 'http://127.0.0.1:5173/p/' + sn + '/quikr';
  const hub = 'http://127.0.0.1:4180';
  const browser = await chromium.launch({channel:'chrome'});
  try {
    async function check(embedded) {
      const page = await browser.newPage();
      page.setDefaultTimeout(12000);
      // Exercise the real consumer handlers against the isolated database without swapping the user's 4180 connection.
      await page.route('**/api/consumer/cards/**',async route => {
        const r = route.request();
        const url = new URL(r.url());
        assert.ok(url.pathname.startsWith('/api/consumer/cards/'+sn));
        const req = Object.assign(Readable.from(r.postDataBuffer() ? [r.postDataBuffer()] : []),{
          method:r.method(),headers:r.headers(),url:url.pathname+url.search,socket:{remoteAddress:'127.0.0.1'},
        });
        let status=200, body='';
        const headers={};
        const res={setHeader:(k,v)=>headers[k]=v,getHeader:k=>headers[k],
          writeHead:(s,h)=>{status=s;Object.assign(headers,h);},end:v=>{body=v??'';}};
        await handleConsumerCards(req,res,url);
        if(status >= 400) console.log("card response",url.pathname.split("/").at(-1),url.search,status);
        await route.fulfill({status,headers:{'content-type':'application/json'},body});
      });
      await page.addInitScript(() => {
        let first=true;
        window.SpeechRecognition=class {
          start(){
            this.onaudiostart?.();
            if(first) {
              first=false;
              this.onresult?.({results:[{0:{transcript:'Show me all products'},isFinal:true}]});
            }
          }
          abort(){}
          stop(){}
        };
      });
      let view=page;
      if(embedded) {
        await page.route('**/api/admin/component-preview/quikr-card?channel=dtc', async route =>
          route.fulfill({json:{sn:await register()}}));
        await page.goto(hub+'/brand-ui-assets/component-preview.js');
        await page.setContent('<link rel="stylesheet" href="/brand-ui-assets/engagement-preview.css"><meta name="hommio-consumer-origin" content="http://127.0.0.1:5173"><main></main>');
        await page.evaluate(()=>{ window.Hub={afterRender(){},channel:()=>'dtc',h:s=>s.replaceAll('"','&quot;'),consumerUrl:(p,o)=>new URL(p,o).href}; });
        await page.addScriptTag({url:hub+'/brand-ui-assets/component-preview.js'});
        await page.evaluate(()=>{document.querySelector('main').innerHTML=Hub.componentPreview('quikr');Hub.mountComponentPreviews();});
        view=page.frameLocator('iframe');
      } else await page.goto(consumer);
      await view.getByRole('button',{name:'All features',exact:true}).click();
      const groups=view.locator('.quikr-capabilities .quikr-topic');
      await groups.filter({hasText:'Campaigns'}).waitFor();
      const features=await groups.allInnerTexts();
      await view.getByRole('button',{name:'Back to Quikr'}).click();
      await view.getByRole('button',{name:'Tap to speak',exact:true}).click();
      const turn=view.locator('.quikr-turn').last();
      const product=turn.getByRole('link').first();
      await product.waitFor();
      const reply=await turn.innerText();
      const href=await product.getAttribute('href');
      const title=await product.innerText();
      assert.match(reply,/vanilla|cocoa/i);
      // Capture the browser's actual navigation while keeping external commerce out of the test.
      let destination;
      await page.context().route(/^https:\/\//,route=>{
        if(route.request().isNavigationRequest()) destination=route.request().url();
        return route.fulfill({contentType:'text/html',body:'Product destination'});
      });
      await product.click();
      if(!destination) {
        const target=embedded?page.frames().find(f=>f.parentFrame()):page.mainFrame();
        await target.waitForURL(url=>url.href!==consumer);
        destination=target.url();
      }
      const heading=view.getByRole('heading',{name:'Vanilla Oat Bites',exact:true});
      await heading.waitFor();
      const openedProduct=await heading.innerText();
      await page.close();
      return {features,reply,title,href,destination,openedProduct};
    }
    const direct=await check(false);
    const embedded=await check(true);
    assert.deepEqual(embedded,direct);
    console.log(JSON.stringify(direct));
  } finally {await browser.close();}
});
