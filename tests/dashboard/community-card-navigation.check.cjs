const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');

test('registered cards show Community only while their own published feed is available', async () => {
  const browser = await chromium.launch({channel:'chrome'});
  const page = await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(12000);
  const origin = process.env.HOMMIO_QA_CONSUMER_ORIGIN || 'http://127.0.0.1:5173';
  const dtc = 'COMMUNITY-NAV-DTC', amazon = 'COMMUNITY-NAV-AMAZON';
  let published = false;
  const requests = [];
  try {
    await page.route('**/api/consumer/cards/**', route => {
      const request = route.request();
      const [sn, area] = new URL(request.url()).pathname.split('/cards/')[1].split('/');
      requests.push([sn, area]);
      const identity = {sn, brand:sn, channel:sn===dtc?'dtc':'amazon', appearance:null,
        communityAvailable:sn===dtc && published, outboundPolicy:1};
      const posts = identity.communityAvailable ? [{id:'post-1',title:'Published story',body:'A story',source:'instagram',
        author:'QA',original:null,tags:[],product:null,saved:false}] : [];
      const responses = {shopping:{items:[],recipes:[]}, quikr:{shortcuts:[]}, records:{points:0,coupons:[],offers:[]},
        community:{posts}, me:{connected:false,canConnect:false}, 'earn-actions':{tasks:[]}};
      return route.fulfill({json:request.method()!=='GET'?{recorded:true}:{...identity,...(responses[area]||{
        products:[{id:'one',title:'QA product',url:null,imageUrl:null}],banners:[],
      })}});
    });
    const nav = page.getByRole('navigation',{name:'Main navigation'});
    const entry = nav.getByRole('link',{name:'Community',exact:true});
    const links = nav.getByRole('link');
    const home = origin+'/p/'+dtc;
    const started = Date.now(); await page.goto(home);
    await page.getByText('QA product',{exact:true}).waitFor();
    console.log('DTC product and navigation cold paint:',Date.now()-started,'ms');
    assert.equal(await entry.count(),0);
    assert.equal(await links.count(),4);
    assert.equal(requests.some(([,area])=>area==='community'),false,'home must not fetch the feed for navigation');
    for(const name of ['Shopping List','Quikr','Coupons','For You']){
      await nav.getByRole('link',{name,exact:true}).click();
      assert.equal(await entry.count(),0,name);
    }
    await page.goto(home+'/community?post=old');
    await page.waitForURL(home);
    assert.equal(await entry.count(),0);
    published=true;
    await page.reload();
    await entry.waitFor();
    assert.equal(await links.count(),5);
    await entry.click();
    await page.getByText('Published story',{exact:true}).waitFor();
    await nav.getByRole('link',{name:'Quikr',exact:true}).click();
    await page.getByRole('button',{name:'All features',exact:true}).click();
    await page.locator('.quikr-capabilities [data-category="community"]').waitFor();
    await page.evaluate(path=>{
      history.pushState(history.state,'',path);
      window.dispatchEvent(new PopStateEvent('popstate',{state:history.state}));
    },'/p/'+amazon);
    await page.getByText('QA product',{exact:true}).waitFor();
    assert.equal(await links.count(),3,'a different card cannot inherit the previous Community entry');
    assert.equal(await entry.count(),0);
    published=false;
    await page.goto(home+'/quikr');
    await page.getByRole('button',{name:'All features',exact:true}).click();
    await page.getByRole('heading',{name:/All features/}).last().waitFor();
    assert.equal(await page.locator('.quikr-capabilities [data-category="community"]').count(),0);
    assert.equal(await entry.count(),0);
    published=null;
    await page.goto(home);
    await page.getByText('QA product',{exact:true}).waitFor();
    assert.equal(await links.count(),4,'unknown status stays hidden');
  } finally { await browser.close(); }
});

test('community records one qualified impression per feed visit and opens separately, excluding preview cards', async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(5000);
  const events=[],origin=process.env.HOMMIO_QA_CONSUMER_ORIGIN||'http://127.0.0.1:5173';
  const posts=Array.from({length:26},(_,i)=>({id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),
    title:'Story '+i,body:'Published article '+i,source:'instagram',author:'QA',tags:[],saved:false,product:null,
    original:'https://www.instagram.com/p/qa'+i+'/'}));
  try {
    await page.context().route('https://www.instagram.com/**',r=>r.fulfill({body:'QA'}));
    await page.route('**/api/consumer/cards/**',r=>{
      const req=r.request(),[sn,area]=new URL(req.url()).pathname.split('/cards/')[1].split('/');
      if(area==='events' && req.method()==='POST')events.push(req.postDataJSON());
      return r.fulfill({json:{sn,brand:'QA',channel:'dtc',communityAvailable:true,outboundPolicy:1,posts,
        products:[],banners:[],items:[],offers:[],coupons:[],points:0,recorded:true}});
    });
    const opens=()=>events.filter(e=>e.name==='community_content_click');
    const seen=id=>events.filter(e=>e.name==='community_impression' && e.properties.post_id===id);
    const link=page.getByRole('link',{name:'Story 0',exact:true});
    const visit=async sn=>{
      await page.goto(origin+'/p/'+sn+'/community');
      await link.waitFor();
      await page.waitForTimeout(350);
      assert.equal(seen(posts[0].id).length,0);
      await page.waitForTimeout(1050);
      await link.click();
      await page.waitForTimeout(150);
    };
    await visit('QTEST-A10910BA-C335-4B3B-B627-B101673B28D4');
    assert.equal(opens().length,0);
    await visit('COMMUNITY-EVENT-QA');
    assert.equal(seen(posts[0].id).length,1);
    assert.equal(seen(posts.at(-1).id).length,0);
    assert.deepEqual(opens().map(e=>e.properties.post_id),[posts[0].id]);
    await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
    await link.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1200);
    assert.equal(seen(posts[0].id).length,1);
  } finally {await browser.close()}
});
