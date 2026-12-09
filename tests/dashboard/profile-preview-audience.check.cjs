const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const {chromium} = require('playwright');

const origin = 'http://127.0.0.1:4180';
const previewPath = '/brand/settings/preview';
const startsAt = '2090-12-10T10:00:00.000Z';
const imageUrl = 'https://fixture.example/banner.png';
const group = (id, name, batchIds = [], filters = []) => ({
  id, name, batchIds, filters, cardScope: batchIds.length ? 'batches' : 'all', type: 'custom', exclusions: [],
});
const buyers = group('buyers', 'Repeat buyers', ['box-one', 'box-two'], [
  [{filter:'purchase_history', operator:'is', values:['Repeat']}, {filter:'engagement_level', operator:'is', values:['Highly Active']}],
  [{filter:'purchase_history', operator:'is', values:['First-time']}],
]);
const editorSnapshot = {startsAt,endsAt:'2090-12-15T10:00:00.000Z',audienceGroups:[buyers,group('everyone','Holiday shoppers')]};
const scene = (channel, draft, groupId) => {
  const hero = title => ({title, alt:title, imageUrl,url:'https://fixture.example/activity'});
  const product={id:'product',title:'Featured magnet',price:'$11.00',imageUrl,url:null};
  const published = {home:{brand:'QA brand', channel, appearance:{websiteUrl:'https://fixture.example',primaryColor:'#4FE9EB',secondaryColor:'#F5F4F5'},products:[product], banners:[hero('Channel welcome')]}, placements:[
    {campaignId:'published', campaign:'Channel welcome', groupId:'buyers', position:1, priority:5},
  ]};
  const projected = draft && {home:{...published.home,appearance:{...published.home.appearance,primaryColor:'#721620'},banners:[...published.home.banners, hero(groupId==='buyers'?'December draft':'Holiday shoppers offer')]}, placements:[
    ...published.placements,{campaignId:'saved-draft',campaign:'December draft',groupId,position:2,priority:1,draft:true},
  ]};
  return {session:'PREVIEW-HUB-'+crypto.randomUUID().toUpperCase(),at:draft?startsAt:new Date().toISOString(),expiresAt:Date.now()+300_000,published,projected};
};

test('Preview uses saved audiences and runs the registered card pages in an isolated session', async t => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      const context = await browser.newContext({viewport:{width,height:900}});
      await context.grantPermissions(['local-network-access'],{origin});
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      const shell = readFileSync(join(__dirname,'../../docs/design/brand-hub-v1.1/index.html'),'utf8').replace('<head>',
        '<head><base href="/brand-ui-assets/"><meta name="hommio-consumer-origin" content="http://127.0.0.1:5173">');
      const requests = [], mutations = [], sectionReads = [];
      const audienceSessions = new Map();
      await page.addInitScript(({zoom,path})=>{
        if(window!==window.top)return;
        let start=0;
        addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=zoom);
        addEventListener('click',e=>{if(e.target.closest('a')?.pathname===path){start=performance.now();delete window.previewMs;}},true);
        new MutationObserver(()=>{
          if(window.previewMs===undefined&&document.querySelector('[data-preview-root][data-ready-channel]'))
            requestAnimationFrame(()=>{if(window.previewMs===undefined)window.previewMs=Math.round(performance.now()-start);});
        }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-ready-channel']});
      },{zoom,path:previewPath});
      await page.route(url=>url.origin===origin&&url.pathname.startsWith('/brand/'),r=>r.fulfill({contentType:'text/html',body:shell}));
      await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:826,nickname:'QA brand',channels:['dtc','amazon']},channels:['dtc','amazon'],access:{canWriteConfig:true}}}));
      await page.route('https://fixture.example/banner.png',r=>r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOiTXhwAAAAASUVORK5CYII=','base64')}));
      await page.route('**/api/admin/profile-preview**',r=>{
        const request=r.request(),url=new URL(request.url());
        const body=request.postDataJSON(),channel=body?.channel||url.searchParams.get('channel');
        if(url.pathname.endsWith('/section')){
          const section=url.searchParams.get('page');
          const preview=url.searchParams.get('preview');
          assert.ok(audienceSessions.has(preview),'Use the active preview card');
          sectionReads.push({section,channel,method:request.method(),preview});
          if(section==='community'&&sectionReads.filter(read=>read.section===section).length===1)return r.fulfill({status:503,json:{error:'Try again.'}});
          if(section==='shopping')return r.fulfill({json:{recipes:[{id:'recipe',title:'Published recipe',body:'Preview recipe step',description:'Preview recipe description',imageUrl,ingredients:[]}]}});
          if(section==='community')return r.fulfill({json:{posts:[{id:'story',title:'Published story',body:'Preview story body',source:'instagram',imageUrl,author:'QA creator',time:null,rating:null,tags:[],product:null}]}});
          if(section==='quikr')return r.fulfill({json:{shortcuts:[{id:'products',label:'Find a product',url:null},{id:'support',label:'Ask the QA store',url:'https://fixture.example/contact'},...(channel==='dtc'?[{id:'coupons',label:'Find coupons',url:null}]:[])]}});
          if(section==='quikr-search'){
            assert.equal(body.question,'Where is shop help?');
            return r.fulfill({json:{explanation:'Here is help from the QA store.',result:{id:'shortcut:support',source:'link',title:'Ask the QA store',url:'https://fixture.example/contact'}}});
          }
          return r.fulfill({json:{surveys:audienceSessions.get(preview)==='buyers'?[{id:'survey',title:'Repeat buyers survey',points:12,
            questions:[{id:'rating',prompt:'Would you buy again?',required:true,options:['Yes','No']}]}]:[]}});
        }
        if(url.pathname.endsWith('/options'))return r.fulfill({json: channel==='amazon'?{batches:[],filters:[],drafts:[],publishedGroups:{}}:{
          batches:[{id:'box-one',label:'Winter B01'},{id:'box-two',label:'Winter B02'}],
          filters:[
            {key:'purchase_history',label:'Purchase History',options:[{value:'Repeat',label:'Repeat buyer'},{value:'First-time',label:'First-time buyer'}]},
            {key:'engagement_level',label:'Engagement Level',options:[{value:'Highly Active',label:'Highly Active'}]},
          ],
          publishedGroups:{published:[buyers]},publishedNames:{published:'Channel welcome'},
          drafts:[{id:'saved-draft',name:'December draft',...editorSnapshot}],
        }});
        requests.push({channel,body});
        const selection=body?.box?'buyers':'everyone',result=scene(channel,body?.draft,selection);
        audienceSessions.set(result.session,selection);
        return r.fulfill({json:result});
      });
      page.on('request',r=>{
        const path=new URL(r.url()).pathname;
        if(path.startsWith('/api/consumer/cards/')||(r.method()==='POST'&&path.endsWith('/campaigns'))||
          (r.isNavigationRequest()&&new URL(r.url()).origin==='https://fixture.example'))mutations.push(path);
      });
      const audience=page.getByLabel('Audience',{exact:true}),draft=page.getByLabel('Banner Draft',{exact:true});
      const frame=page.frameLocator('iframe[title="Consumer For You"]');
      const welcome=frame.getByRole('heading',{name:'Channel welcome',exact:true});
      const measured=async()=>{
        await welcome.waitFor().catch(async error=>{
          throw new Error(await page.locator('main').first().innerText()+'\n'+await frame.locator('body').innerText(),{cause:error});
        });
        await page.waitForFunction(()=>Number.isFinite(window.previewMs));
        return page.evaluate(()=>window.previewMs);
      };
      await page.goto(origin+previewPath,{waitUntil:'commit'});
      const direct=await measured();
      assert.equal(await frame.locator('.registered-shell').evaluate(node=>getComputedStyle(node).getPropertyValue('--accent').trim()),'#4FE9EB');
      await audience.selectOption({label:'Repeat buyers'});
      const scope=page.getByRole('region',{name:'Audience scope'});
      await scope.getByText('Winter B01', {exact:false}).waitFor();
      assert.match(await scope.innerText(),/Winter B02/);
      assert.match(await scope.innerText(),/Purchase History.*Repeat buyer\s+AND\s+Engagement Level.*Highly Active\s+OR\s+Purchase History/s);
      assert.deepEqual(requests.at(-1).body.facts,{purchase_history:['Repeat'],engagement_level:['Highly Active']});
      for(const name of ['Preview channel','Batch','Preview time','Profile tags'])assert.equal(await page.getByLabel(name,{exact:true}).count(),0,name);
      assert.equal(await page.getByRole('button',{name:/^(Published|With draft|Add profile tag)$/}).count(),0);

      assert.equal(await draft.count(),0);
      await page.evaluate(snapshot=>window.Hub.openProfilePreview({draft:{id:'saved-draft',snapshot}}),editorSnapshot);
      const draftTitle=frame.getByRole('heading',{name:'December draft',exact:true});
      await draftTitle.waitFor();
      const image=frame.getByRole('img',{name:'December draft',exact:true});
      await image.waitFor();
      assert.ok(await image.evaluate(el=>el.complete&&el.naturalWidth>0));
      assert.equal(await frame.locator('.registered-shell').evaluate(node=>getComputedStyle(node).getPropertyValue('--accent').trim()),'#721620');
      assert.equal(requests.at(-1).body.at,startsAt);
      assert.equal(requests.at(-1).body.box,'box-one');
      if(width===1280){
        const navigation=frame.getByRole('navigation',{name:'Main navigation'});
        const dialog=frame.getByRole('dialog');
        assert.deepEqual(sectionReads,[],'Other sections must wait until selected');
        await frame.getByRole('button',{name:'Explore',exact:true}).click();
        await dialog.getByText('Destination · fixture.example',{exact:true}).waitFor();
        assert.equal(await dialog.getByRole('button',{name:'Close',exact:true}).evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(114, 22, 32)');
        await dialog.getByRole('button',{name:'Close',exact:true}).click();
        await frame.getByRole('button',{name:/Featured magnet/}).click();
        await dialog.getByText('$11.00',{exact:true}).waitFor();
        await dialog.getByRole('button',{name:'Close',exact:true}).click();
        const websiteTitle=frame.getByRole('heading',{name:'More QA brand',exact:true})
          .getByRole('button',{name:'More QA brand',exact:true});
        assert.equal(await websiteTitle.count(),1,'Preview opens the website from the same heading as the registered card');
        assert.ok((await websiteTitle.boundingBox()).height>=44);
        await websiteTitle.click();
        await dialog.getByRole('heading',{name:'Brand website',exact:true}).waitFor();
        await dialog.getByRole('button',{name:'Close',exact:true}).click();
        await page.locator('.pp-phone').evaluate(el=>el.scrollIntoView({block:'end'}));
        await navigation.getByRole('link',{name:'Shopping List',exact:true}).click();
        await frame.getByRole('heading',{name:'Shopping List',exact:true}).waitFor();
        assert.equal(await frame.locator('.market-masthead').evaluate(el=>getComputedStyle(el).display),'flex');
        const add=frame.getByRole('textbox',{name:'Add an item',exact:true});
        await add.fill('Preview apples');
        await add.press('Enter');
        const purchased=frame.getByRole('checkbox',{name:'Preview apples purchased',exact:true});
        await purchased.click();
        await frame.getByRole('checkbox',{name:'Preview apples purchased',checked:true}).waitFor();
        await frame.getByRole('link',{name:'Recipes',exact:true}).click();
        await frame.getByRole('button',{name:'Published recipe',exact:true}).click();
        await frame.getByRole('heading',{name:'Published recipe',exact:true}).waitFor();
        await navigation.getByRole('link',{name:'Community',exact:true}).click();
        await frame.getByRole('button',{name:'Try again',exact:true}).click();
        await frame.getByRole('button',{name:'Search community',exact:true}).click();
        await frame.getByRole('searchbox',{name:'Search posts',exact:true}).fill('QA creator');
        await frame.getByRole('button',{name:'Save post: Published story',exact:true}).click();
        await frame.getByRole('link',{name:'Published story',exact:true}).click();
        await frame.getByRole('button',{name:'Back to Community',exact:true}).click();
        await navigation.getByRole('link',{name:'Quikr',exact:true}).click();
        await frame.getByRole('button',{name:'Ask the QA store',exact:true}).waitFor();
        assert.equal(await frame.locator('.registered-quikr').evaluate(el=>getComputedStyle(el).display),'grid');
        assert.equal(await frame.getByText('Use Type to try search in this preview.',{exact:true}).count(),0);
        await page.getByText('Use Type to try search in this preview.',{exact:true}).waitFor();
        await frame.getByRole('button',{name:'Type',exact:true}).click();
        await frame.getByRole('textbox',{name:'Ask Quikr',exact:true}).fill('Where is shop help?');
        await frame.getByRole('button',{name:'Search',exact:true}).click();
        await frame.getByText('Here is help from the QA store.',{exact:true}).waitFor();
        await navigation.getByRole('link',{name:'Coupons',exact:true}).click();
        const wallet=page.getByLabel('Wallet scenario',{exact:true});
        await wallet.selectOption('coupon');
        await frame.getByRole('heading',{name:'Sample · 10% off',exact:true}).waitFor();
        assert.equal(await frame.locator('.member-home').evaluate(el=>getComputedStyle(el).paddingBottom),'18px');
        assert.equal(await frame.getByLabel('Wallet scenario',{exact:true}).count(),0);
        await wallet.selectOption('earn');
        await frame.getByRole('group',{name:'Coupon lists'}).getByRole('button',{name:'Earn points',exact:true}).click();
        await frame.getByText('Repeat buyers survey',{exact:true}).click();
        await frame.getByRole('radio',{name:'Yes',exact:true}).check();
        await frame.getByRole('button',{name:'Submit answers',exact:true}).click();
        await frame.getByText('Survey submitted. 12 points earned.',{exact:true}).waitFor();
        await navigation.getByRole('link',{name:'For You',exact:true}).click();
        await draftTitle.waitFor();
        await navigation.getByRole('link',{name:'Shopping List',exact:true}).click();
        await frame.getByRole('button',{name:'Purchased (1)',exact:true}).click();
        await frame.getByRole('checkbox',{name:'Preview apples purchased',checked:true}).waitFor();
        await navigation.getByRole('link',{name:'For You',exact:true}).click();
        await draftTitle.waitFor();
        assert.deepEqual(sectionReads.map(({section,channel,method})=>[section,channel,method]),[
          ['shopping','dtc','GET'],['community','dtc','GET'],['community','dtc','GET'],
          ['quikr','dtc','GET'],['quikr-search','dtc','POST'],['surveys','dtc','GET'],
        ]);
      }
      await audience.selectOption({label:'Holiday shoppers'});
      await scope.getByText('All registered cards in this channel',{exact:true}).waitFor();
      assert.deepEqual(requests.at(-1).body.facts,{});
      assert.equal(requests.at(-1).body.box,null);
      if(width===1280){
        const nav=frame.getByRole('navigation',{name:'Main navigation'});
        await frame.getByRole('heading',{name:'Holiday shoppers offer',exact:true}).waitFor();
        await page.locator('.pp-phone').evaluate(el=>el.scrollIntoView({block:'end'}));
        await nav.getByRole('link',{name:'Shopping List',exact:true}).click();
        await frame.getByRole('textbox',{name:'Add an item',exact:true}).waitFor();
        assert.equal(await frame.getByRole('checkbox',{name:'Preview apples purchased'}).count(),0);
        await nav.getByRole('link',{name:'Coupons',exact:true}).click();
        await frame.getByRole('heading',{name:'No coupons ready yet',exact:true}).waitFor();
        assert.equal(await page.getByLabel('Wallet scenario',{exact:true}).inputValue(),'guest');
        const surveysResponse=page.waitForResponse(r=>r.url().includes('page=surveys'));
        await frame.getByRole('group',{name:'Coupon lists'}).getByRole('button',{name:'Earn points',exact:true}).click();
        assert.deepEqual(await (await surveysResponse).json(),{surveys:[]});
        assert.equal(await frame.getByText('Repeat buyers survey',{exact:true}).count(),0);
      }
      await page.getByRole('link',{name:'Preview',exact:true}).click();
      await welcome.waitFor();
      assert.equal(await draftTitle.count(),0);

      if(width===1280){
        await page.getByLabel('Sales channel',{exact:true}).selectOption('amazon');
        await page.locator('[data-ready-channel="amazon"]').waitFor();
        await scope.waitFor();
        assert.equal(await draft.count(),0);
        assert.equal(await audience.locator('option').count(),1);
        assert.equal(requests.at(-1).channel,'amazon');
        assert.equal(await frame.getByRole('link',{name:'Coupons',exact:true}).count(),0);
        await frame.getByRole('link',{name:'Community',exact:true}).click();
        await frame.getByText('Published story',{exact:true}).waitFor();
        assert.equal(sectionReads.at(-1).channel,'amazon');
        await page.getByLabel('Sales channel',{exact:true}).selectOption('dtc');
        await page.locator('[data-ready-channel="dtc"]').waitFor();
      }

      await page.getByRole('link',{name:'Brand identity',exact:true}).click();
      await page.getByRole('link',{name:'Preview',exact:true}).click();
      const click=await measured();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
      assert.ok(direct<1000&&click<1000,'One-second fixture target');
      assert.deepEqual(mutations,[]);
      t.diagnostic(width+'px '+zoom+'x nonempty Banner painted in '+direct+' ms direct / '+click+' ms click');
      await context.close();
    }
  } finally {await browser.close();}
});
