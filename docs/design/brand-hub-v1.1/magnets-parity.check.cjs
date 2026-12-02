// D06 · purchase, packing and content publication through actual prototype entry points.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');
const {chromium}=require('playwright');
const start=pathToFileURL(join(__dirname,'index.html')).href+'#/brand/';
let browser;
before(async()=>{browser=await chromium.launch()});
after(async()=>{await browser?.close()});
async function check(work,width=1400){
  const page=await browser.newPage({viewport:{width,height:930}});
  page.setDefaultTimeout(2200);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{await work(page);assert.deepEqual(errors,[])}finally{await page.close()}
}

test('order stage determines locked artwork; order to batches and global SN lookup preserve order, batch and every serial',()=>check(async page=>{
  await page.goto(start+'orders/ORD-1046');
  assert.equal(await page.locator('[data-fulfillment-stage]').count(),1);
  const currentStage=await page.locator('[data-fulfillment-stage]').textContent();
  assert.match(currentStage,/Awaiting Design Approval/i);
  const timeline=page.locator('summary').filter({hasText:/^Order timeline$/});
  assert.equal(await timeline.count(),1);
  await timeline.click();
  assert.ok(!(await timeline.locator('..').innerText()).includes(currentStage));
  assert.match(await page.locator('[data-design-proof]').innerText(),/after design lock/i);
  assert.equal(await page.locator('[data-design-proof] img').count(),0);
  await page.goto(start+'orders/ORD-1048');
  assert.deepEqual(await page.locator('[data-design-proof] img').evaluateAll(xs=>xs.map(x=>x.alt)),['Front design','Back design']);
  await page.getByRole('link',{name:'BATCH-1048-01',exact:true}).click();
  await page.goto(start+'magnets/batches');
  await page.getByRole('row').filter({hasText:'BATCH-1048-01'}).getByRole('link',{name:'Show SN'}).click();
  const boxes=page.locator('[data-packing-order="ORD-1048"] [data-box-id]');
  assert.ok(await boxes.count()>=2);
  const first=boxes.first();
  const boxID=await first.getAttribute('data-box-id');
  assert.equal(boxID,'BATCH-1048-01');
  assert.equal((await page.locator('main').innerText()).match(/ORD-1048/g)?.length,1);
  await first.getByText('Hide SN',{exact:true}).click();
  await first.getByText('Show SN',{exact:true}).click();
  const firstSN=await first.locator('[data-sn]').first().innerText();
  assert.equal(await first.locator('[data-sn]').count(),Number(await first.getAttribute('data-packed')));
  await page.goto(start+'magnets/batches');
  const search=page.getByLabel('Search batches or serial numbers',{exact:true});
  await search.fill(firstSN);
  const match=page.locator('main tbody tr');
  assert.equal(await match.count(),1);
  assert.match(await match.innerText(),new RegExp(boxID));
  assert.match(await match.innerText(),/ORD-1048/);
  await match.getByRole('link',{name:'Configure'}).click();
  assert.equal(await page.getByRole('textbox',{name:'Headline'}).isVisible(),true);
  await page.goto(start+'magnets/batches');
  await search.fill('absent-serial');
  assert.equal(await page.getByText('No matching batches',{exact:true}).isVisible(),true);
},390));

test('filtered fulfillment batches retain legacy links and scope SN lookup to the displayed order',()=>check(async page=>{
  await page.goto(start+'magnets/batches?order=ORD-1048&box=BOX-1048-02');
  const panel=page.locator('main');
  const open=panel.locator('[data-box-id]').filter({has:page.getByRole('button',{name:'Hide SN'})});
  assert.equal(await open.getAttribute('data-box-id'),'BATCH-1048-02');
  assert.equal(await open.locator('[data-sn]').count(),800);
  assert.equal((await panel.innerText()).match(/ORD-1048/g)?.length,1);
  await page.getByLabel('Search serial number').fill('SN-01005');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  assert.match(await page.locator('[data-sn-result]').innerText(),/BATCH-1048-02/);
  assert.equal((await panel.innerText()).match(/ORD-1048/g)?.length,1);
  await page.getByLabel('Search serial number').fill('SN-02401');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  assert.match(await page.getByRole('alert').innerText(),/this order/i);
  assert.doesNotMatch(await panel.innerText(),/BOX-|ORD-1047/i);
  await page.goto(start+'magnets/batches/BATCH-1048-02?tab=Cards');
  const search=page.getByRole('textbox',{name:/Search cards/});
  for(const id of ['BOX-1048-02','BATCH-1048-02']) {
    await search.fill(id);
    assert.equal(await page.getByRole('button',{name:'CARD-01001',exact:true}).count(),1);
  }
}));

test('campaign saves exact minute, validates a same-day range, combines several products, chooses channel offer and previews the result',()=>check(async page=>{
  await page.goto(start+'magnets/campaigns/new');
  const main=page.locator('main');
  await main.getByLabel('Campaign name',{exact:true}).fill('Midday tasting');
  assert.equal(await main.locator('input[type="datetime-local"]').count(),2);
  await main.getByLabel('Starts',{exact:true}).fill('2026-12-04T10:17');
  await main.getByLabel('Ends',{exact:true}).fill('2026-12-04T10:16');
  await main.getByRole('button',{name:'Continue to Audience'}).click();
  assert.match(await main.getByRole('alert').innerText(),/after/i);
  await main.getByLabel('Ends',{exact:true}).fill('2026-12-04T18:43');
  await main.getByLabel('Priority',{exact:true}).fill('1');
  await main.getByRole('button',{name:'Continue to Audience'}).click();
  await main.getByRole('button',{name:'Continue to Experience'}).click();
  await main.locator('.mx-exp-title strong').getByText('Coupons',{exact:true}).waitFor();
  assert.equal(await main.locator('.mx-exp-title strong').getByText('Rewards',{exact:true}).count(),0);
  const product=main.locator('.mx-exp-row').filter({hasText:'Product Recommendation'});
  await product.getByRole('checkbox').check();
  await product.getByRole('button',{name:'Add product'}).click();
  await page.locator('dialog[open]').getByRole('button',{name:/La Mesa/}).click();
  assert.match(await product.innerText(),/Daybreak blend/);
  assert.match(await product.innerText(),/La Mesa/);
  const rewards=main.locator('.mx-exp-row').filter({hasText:'Coupons'});
  await rewards.getByRole('checkbox').check();
  await rewards.getByLabel('Offer type').selectOption('store_promotion');
  await rewards.getByRole('button',{name:'Choose resource'}).click();
  const picked=page.locator('dialog[open] .res-choice').first();
  const promo=await picked.locator('strong').innerText();await picked.click();
  await main.getByRole('button',{name:'Continue to Review & Publish'}).click();
  assert.match(await main.innerText(),/10:17/);
  assert.match(await main.innerText(),/18:43/);
  await main.getByRole('button',{name:'Preview experience'}).click();
  const phone=main.locator('.mx-device');
  assert.match(await phone.innerText(),/Daybreak blend/);
  assert.match(await phone.innerText(),/La Mesa/);
  assert.ok((await phone.innerText()).includes(promo));
  await main.getByRole('button',{name:'Back to campaign'}).click();
  await main.getByRole('button',{name:'Publish campaign',exact:true}).click();
  await page.locator('dialog[open]').getByRole('button',{name:'Confirm publish',exact:true}).click();
  assert.ok((await main.innerText()).includes('Scheduled'));
  await page.reload();
  assert.match(await main.innerText(),/18:43/);
}));

test('audience attributes follow the channel and provider readiness; Amazon orders and serials are isolated',()=>check(async page=>{
  await page.goto(start+'magnets/campaigns/new');
  const read=()=>page.evaluate(()=>window.Hub.audienceAttributes().map(x=>x.key));
  const attrs=await read();
  assert.ok(attrs.includes('city') && attrs.includes('shopping_ingredient'));
  assert.ok(!attrs.includes('membership_tier'));
  await page.getByLabel('Campaign name',{exact:true}).fill('Local brewing');
  await page.getByRole('button',{name:'Continue to Audience'}).click();
  await page.getByLabel('Attribute',{exact:true}).selectOption('city');
  await page.getByLabel('Value',{exact:true}).selectOption('Austin');
  const count=await page.locator('.mx-pair-metric strong').first().innerText();
  assert.ok(Number(count.replaceAll(',',''))>0);
  await page.getByLabel('Sales channel',{exact:true}).selectOption('amazon');
  await page.waitForFunction(()=>window.Hub.channel()==='amazon');
  await page.goto(start+'orders');
  assert.match(await page.locator('main').innerText(),/AMZ-1048/);
  assert.doesNotMatch(await page.locator('main').innerText(),/ORD-1048/);
  const amazon=await read();
  assert.ok(amazon.includes('city') && !amazon.includes('klaviyo_opened_email') && !amazon.includes('membership_tier'));
  await page.goto(start+'magnets/batches');
  await page.getByLabel('Search batches or serial numbers').fill('SN-00001');
  assert.equal(await page.locator('main tbody tr').count(),0);
}));

test('order list retains purchase amount, shipping address and distinct fulfillment stage; card serial opens its fulfillment batch',()=>check(async page=>{
  await page.goto(start+'orders');
  const record=page.locator('tbody tr').filter({hasText:'ORD-1046'});
  assert.match(await record.innerText(),/Awaiting Design Approval/);
  assert.match(await record.innerText(),/\$2,080\.00/);
  assert.match(await record.innerText(),/18 Alder Street/);
  await page.goto(start+'magnets/batches/BATCH-1048-02?tab=Cards');
  await page.getByRole('textbox',{name:/Search cards/}).fill('sn-01005');
  const selected=page.getByRole('button',{name:'CARD-01005',exact:true});
  await selected.click();
  const boxLink=page.locator('dialog[open]').getByRole('link',{name:'BATCH-1048-02',exact:true});
  assert.equal(await page.locator('dialog[open] dt').filter({hasText:/^Batch$/}).count(),1);
  assert.doesNotMatch(await page.locator('dialog[open]').innerText(),/Experience batch|Fulfillment batch/);
  await boxLink.click();
  const box=page.locator('[data-box-id="BATCH-1048-02"]');
  assert.equal(await box.getByRole('button',{name:'Hide SN'}).count(),1);
  assert.equal(await box.locator('[data-sn]').count(),800);
  assert.ok((await box.locator('[data-sn]').allTextContents()).includes('SN-01005'));
}));

test('the signed-in channel resolves the published winning campaign for the exact physical SN',()=>check(async page=>{
  await page.goto(start+'magnets/campaigns');
  const find=sn=>page.evaluate(sn=>window.Hub.winningCampaignForSn(sn)?.id??null,sn);
  assert.equal(await find(' sn-00001 '),'CMP-012');
  assert.equal(await find('SN-00002'),null);
  assert.equal(await find('AMZ-SN-00001'),null);
  assert.equal(await find('SN-doesnotexist'),null);
  const row=page.locator('tbody tr').filter({hasText:'CMP-012'});
  await row.getByRole('button',{name:'Pause',exact:true}).click();
  const confirm=page.locator('dialog[open]');
  if(await confirm.count())await confirm.getByRole('button',{name:/pause/i}).click();
  assert.equal(await find('SN-00001'),null);
}));

// Measure visible business text across two frames. A page heading or hidden table cell is insufficient.
function installPaintMeasure({dest,selector,expected}) {
  function measure(start) {
    window.magnetPaint=new Promise(resolve=>{
      let previous=false;
      function frame() {
        const elapsed=performance.now()-start;
        const correctRoute=location.pathname+location.search===dest;
        const node=correctRoute && [...document.querySelectorAll(selector)].find(e=>e.textContent.trim()===expected);
        let visible=false;
        if(node){
          const range=document.createRange();
          range.selectNodeContents(node);
          const runs=[...range.getClientRects()];
          visible=runs.length>0 && runs.every(r=>r.width>0 && r.height>0 && r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight &&
            [r.left+1,r.right-1].every(x=>node.contains(document.elementFromPoint(x,r.top+r.height/2))));
        }
        if(visible&&previous)return resolve(elapsed);
        if(elapsed>1500)return resolve(null);
        previous=visible;
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  }
  if(location.pathname+location.search===dest)measure(0);
  document.addEventListener('click',event=>{
    const anchor=event.target.closest('a');
    if(anchor)measure(event.timeStamp);
  },true);
}

const localOrigin=process.env.BRAND_HUB_PREVIEW_URL||'http://127.0.0.1:4178';
for(const width of [1440,390]){
  test('direct and clicked nonempty order batch, directory and campaign fields paint within one second at '+width+'px',async t=>{
    const paths=[
      {dest:'/brand/magnets/batches/configure?batch=BATCH-1048-01&batch=BATCH-1048-02',from:'/brand/magnets/batches',selector:'[data-config-batch]',expected:'BATCH-1048-01',link:'a[href*="/batches/configure?"]',choose:true},
      {dest:'/brand/magnets/batches/BATCH-1048-01?tab=Experience&edit=1',from:'/brand/magnets/batches',selector:'[data-config-batch]',expected:'BATCH-1048-01',link:'a[href*="BATCH-1048-01?tab=Experience"]'},
      {dest:'/brand/magnets/batches?order=ORD-1048&batch=BATCH-1048-01',from:'/brand/magnets/batches',selector:'.mx-box-line strong',expected:'BATCH-1048-01',link:'a[href*="order=ORD-1048"]'},
      {dest:'/brand/magnets/batches',from:'/brand/magnets/batches?order=ORD-1048',selector:'main tbody .mx-textlink',expected:'BATCH-1048-01',link:'nav a[href$="/magnets/batches"]'},
      {dest:'/brand/magnets/campaigns',from:'/brand/magnets/campaigns/CMP-012',selector:'.mx-chip',expected:'Morning brewer',link:'#topbar .bread a[href$="/magnets/campaigns"]'},
      {dest:'/brand/magnets/campaigns/CMP-012',from:'/brand/magnets/campaigns',selector:'main dd',expected:'Coffee ritual is Morning brewer',link:'main a[data-path$="/CMP-012"]'},
    ];
    for(const row of paths){
      for(const mode of ['Direct','Click']){
        const context=await browser.newContext({viewport:{width,height:width===390?844:950}});
        try {
          await context.addInitScript(installPaintMeasure,row);
          const page=await context.newPage();
          await page.goto(localOrigin+(mode==='Direct'?row.dest:row.from));
          if(mode==='Click'){
            if(row.choose){
              for(const id of ['BATCH-1048-01','BATCH-1048-02']) await page.getByLabel('Select '+id,{exact:true}).check();
            }
            const target=page.locator(row.link).first();
            if(row.link.startsWith('nav ') && width===390) await page.getByRole('button',{name:'Open navigation'}).click();
            await target.click();
          }
          await page.waitForURL(localOrigin+row.dest);
          const elapsed=await page.evaluate(()=>window.magnetPaint);
          assert.ok(Number.isFinite(elapsed)&&elapsed<1000,mode+' '+row.expected+' '+elapsed+'ms');
          t.diagnostic(mode+' '+row.dest+' '+row.expected+' '+Math.round(elapsed)+' ms');
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        } finally {await context.close()}
      }
    }
  });
}

test('scheduled campaigns can choose an enabled future offer that is valid on the effective day',()=>check(async page=>{
  await page.goto(start+'magnets/campaigns/new');
  // Existing store promotion data, with an upcoming offer and one that ends before the campaign.
  await page.evaluate(()=>{
    const H=window.Hub,base=H.resources('promotions')[0];
    H.set('coupon-promotions',[
      {...base,id:'MIDWINTER',name:'Midwinter brew offer',starts:'2026-12-15',expires:'2026-12-21'},
      {...base,id:'THISWEEK',name:'This week only',starts:'2026-12-01',expires:'2026-12-06'}
    ]);
  });
  await page.getByLabel('Campaign name',{exact:true}).fill('Midwinter');
  await page.getByLabel('Starts',{exact:true}).fill('2026-12-16T09:30');
  await page.getByLabel('Ends',{exact:true}).fill('2026-12-17T10:15');
  await page.getByRole('button',{name:'Continue to Audience'}).click();
  await page.getByRole('button',{name:'Continue to Experience'}).click();
  const rewards=page.locator('.mx-exp-row').filter({hasText:'Coupons'});
  await rewards.getByRole('checkbox').check();
  await rewards.getByLabel('Offer type').selectOption('store_promotion');
  await rewards.getByRole('button',{name:'Choose resource'}).click();
  const choices=page.locator('dialog[open]');
  assert.equal(await choices.getByRole('button',{name:/Midwinter brew offer/}).count(),1);
  assert.equal(await choices.getByRole('button',{name:/This week only/}).count(),0);
  await choices.getByRole('button',{name:/Midwinter brew offer/}).click();
  await page.getByRole('button',{name:'Continue to Review & Publish'}).click();
  assert.match(await page.locator('.mx-check').filter({hasText:'Resource availability'}).innerText(),/Pass/);
  assert.deepEqual(await page.evaluate(()=>Hub.campaignOffers('store_promotion').map(x=>x.id)),['THISWEEK']);
}));

test('equal-priority household campaigns sharing a date compete only while their minute ranges overlap',()=>check(async page=>{
  await page.goto(start+'magnets/campaigns');
  await page.getByRole('link',{name:'Morning ritual',exact:true}).click();
  await page.getByRole('button',{name:'Edit campaign',exact:true}).click();
  assert.equal(await page.getByLabel('Starts',{exact:true}).inputValue(),'2026-11-20T00:00');
  assert.equal(await page.getByLabel('Ends',{exact:true}).inputValue(),'2026-12-31T23:59');
  await page.getByLabel('Starts',{exact:true}).fill('2026-12-08T08:00');
  await page.getByLabel('Ends',{exact:true}).fill('2026-12-08T09:00');
  await page.getByRole('button',{name:'Continue to Audience'}).click();
  await page.getByRole('button',{name:'Continue to Experience'}).click();
  await page.getByRole('button',{name:'Continue to Review & Publish'}).click();
  await page.getByRole('button',{name:'Publish campaign',exact:true}).click();
  await page.getByRole('button',{name:'Confirm publish',exact:true}).click();
  await page.goto(start+'magnets/campaigns/new');
  await page.getByLabel('Campaign name',{exact:true}).fill('Second morning');
  await page.getByLabel('Starts',{exact:true}).fill('2026-12-08T09:01');
  await page.getByLabel('Ends',{exact:true}).fill('2026-12-08T11:00');
  await page.getByLabel('Priority',{exact:true}).fill('2');
  async function review(){
    await page.getByRole('button',{name:'Continue to Audience'}).click();
    await page.getByRole('button',{name:'Continue to Experience'}).click();
    await page.locator('.mx-exp-row').filter({hasText:'First Screen'}).getByRole('checkbox').check();
    await page.getByRole('button',{name:'Continue to Review & Publish'}).click();
  }
  await review();
  const conflict=page.locator('.mx-check').filter({hasText:'Campaign priority conflicts'});
  assert.match(await conflict.innerText(),/Pass/);
  await page.getByRole('button',{name:'Back to edit',exact:true}).click();
  await page.getByLabel('Starts',{exact:true}).fill('2026-12-08T09:00');
  await review();
  assert.match(await conflict.innerText(),/Equal priority with Morning ritual/);
}));

test('Amazon campaign phones can choose catalog products, channel coupons and a store promotion',()=>check(async page=>{
  await page.goto(start+'magnets/campaigns');
  await page.getByLabel('Sales channel',{exact:true}).selectOption('amazon');
  await page.waitForFunction(()=>window.Hub.channel()==='amazon');
  await page.goto(start+'magnets/campaigns/new');
  await page.getByLabel('Campaign name',{exact:true}).fill('Refill');
  await page.getByRole('button',{name:'Continue to Audience'}).click();
  await page.getByRole('button',{name:'Continue to Experience'}).click();
  const products=page.locator('.mx-exp-row').filter({hasText:'Product Recommendation'});
  await products.getByRole('checkbox').check();
  await products.getByRole('button',{name:'Add product'}).click();
  await page.locator('dialog[open]').getByRole('button',{name:/La Mesa/}).click();
  const rewards=page.locator('.mx-exp-row').filter({hasText:'Coupons'});
  await rewards.getByRole('checkbox').check();
  await rewards.getByRole('button',{name:'Choose resource'}).click();
  await page.locator('dialog[open]').getByRole('button',{name:/Daybreak refill coupon/}).click();
  await rewards.getByLabel('Offer type').selectOption('store_promotion');
  await rewards.getByRole('button',{name:'Choose resource'}).click();
  const picker=page.locator('dialog[open]');
  assert.equal(await picker.getByRole('button',{name:/Roastery bundle offer/}).count(),0);
  await picker.getByRole('button',{name:/Winter coffee refill/}).click();
  const review=page.getByRole('button',{name:'Continue to Review & Publish'});
  await review.click();
  assert.match(await page.locator('.mx-check').filter({hasText:'Resource availability'}).innerText(),/Pass/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
},390));

const bulkStart=process.env.BRAND_HUB_PREVIEW_URL ? new URL('/brand/',localOrigin).href : start;

test('bulk configuration edits only chosen fields on the selected batches and survives reopening',()=>check(async page=>{
  const ids=['BATCH-1048-01','BATCH-1047-01','BATCH-1048-03'];
  const [first,second,other]=ids;
  await page.goto(bulkStart+'magnets/batches');
  const drafts=()=>page.evaluate(ids=>ids.map(id=>window.Hub.get('mx.batchdraft.'+id,null)),ids);
  await page.evaluate(id=>window.Hub.set('mx.batchdraft.'+id,{screen:'Local message',utility:'existing-survey'}),second);
  const selectBox=id=>page.getByRole('checkbox',{name:'Select '+id,exact:true}).check();
  const open=()=>page.getByRole('link',{name:'Configure selected (2)',exact:true}).click();
  const main=page.getByRole('main');
  await selectBox(first);
  await page.getByLabel('Search batches or serial numbers').fill(second);
  await selectBox(second);
  await open();
  await main.getByRole('heading',{name:'Batch configuration',exact:true}).waitFor();
  assert.equal(await page.getByRole('dialog').count(),0);
  const editorUrl=page.url();
  assert.ok(editorUrl.includes('/magnets/batches/configure?'));
  await page.reload();
  const header=main.getByRole('table',{name:'Batch information'});
  const headerRows=header.locator('tbody tr');
  assert.equal(await headerRows.count(),2);
  assert.match(await headerRows.nth(0).innerText(),/BATCH-1048-01[\s\S]*Daily ritual magnet[\s\S]*ORD-1048[\s\S]*1,000/);
  assert.match(await headerRows.nth(1).innerText(),/BATCH-1047-01[\s\S]*Brew guide magnet[\s\S]*ORD-1047[\s\S]*1,000/);
  assert.equal(await main.getByRole('heading',{name:'Default experience',exact:true}).count(),1);
  assert.match(await main.innerText(),new RegExp(first));
  assert.match(await main.innerText(),new RegExp(second));
  assert.equal(await main.getByLabel('Headline',{exact:true}).getAttribute('placeholder'),'Multiple values');
  await main.getByLabel('Headline',{exact:true}).fill('Shared welcome');
  assert.equal(await main.getByLabel('First Screen',{exact:true}).isChecked(),true);
  await main.getByRole('link',{name:'Cancel',exact:true}).click();
  assert.deepEqual(await drafts(),[null,{screen:'Local message',utility:'existing-survey'},null]);
  await open();
  await main.getByLabel('First Screen',{exact:true}).check();
  await main.getByRole('button',{name:'Save drafts',exact:true}).click();
  assert.equal(await main.getByRole('alert').isVisible(),true);
  await main.getByLabel('Headline',{exact:true}).fill('Shared welcome');
  await main.locator('.mx-exp-row').filter({hasText:'Product Recommendation'}).getByRole('button',{name:'Choose resource'}).click();
  const productChoice=page.getByRole('dialog').locator('.res-choice').first();
  const product=await productChoice.getAttribute('data-id');
  await productChoice.click();
  assert.equal(await main.getByLabel('Product Recommendation',{exact:true}).isChecked(),true);
  await main.getByRole('button',{name:'Save drafts',exact:true}).click();
  await main.getByRole('heading',{name:'Batches',exact:true}).waitFor();
  await page.reload();
  const [a,b,c]=await drafts();
  assert.equal(a.screen,'Shared welcome');assert.equal(a.product,product);
  assert.deepEqual(b,{screen:'Shared welcome',utility:'existing-survey',product});
  assert.equal(c,null);
  await page.goto(bulkStart+'magnets/batches/'+second+'?tab=Experience');
  assert.match(await page.locator('main').innerText(),/Shared welcome/);
  await page.goto(bulkStart+'magnets/batches?order=ORD-1048');
  await page.getByLabel('Select all visible batches').check();
  await page.getByRole('link',{name:'Configure selected (3)'}).click();
  assert.doesNotMatch(await main.innerText(),new RegExp(second));
  assert.match(await main.innerText(),new RegExp(other));
  await main.getByRole('link',{name:'Cancel'}).click();
  await main.getByRole('heading',{name:'Order Batches',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
},390));

test('bulk publish confirms only the selected changes and keeps unrelated drafts, versions and channels separate',()=>check(async page=>{
  const ids=['BATCH-1048-01','BATCH-1048-02','BATCH-1048-03'];
  await page.goto(bulkStart+'magnets/batches?order=ORD-1048');
  for(const id of ids.slice(0,2)) await page.getByLabel('Select '+id,{exact:true}).check();
  await page.evaluate(id=>Hub.set('mx.batchdraft.'+id,{screen:'Old draft',utility:'My unpublished survey'}),ids[0]);
  await page.getByRole('link',{name:'Configure selected (2)'}).click();
  const modal=page.getByRole('dialog');
  const main=page.getByRole('main');
  await main.getByLabel('First Screen',{exact:true}).check();
  await main.getByLabel('Headline').fill('Welcome both boxes');
  await main.getByRole('button',{name:'Review and publish'}).click();
  await modal.getByRole('button',{name:'Back to edit'}).click();
  assert.equal(await main.getByLabel('Headline').inputValue(),'Welcome both boxes');
  await main.getByRole('button',{name:'Review and publish'}).click();
  assert.match(await modal.innerText(),/1,800 cards/);
  assert.match(await modal.innerText(),/Welcome both boxes/);
  assert.doesNotMatch(await modal.innerText(),/My unpublished survey/);
  assert.equal(await page.evaluate(id=>Hub.get('mx.batch.'+id,null),ids[0]),null);
  await modal.getByRole('button',{name:'Confirm publish'}).click();
  await modal.waitFor({state:'hidden'});
  await page.reload();
  const getStates=()=>page.evaluate(ids=>ids.map(id=>({published:Hub.get('mx.batch.'+id,null),draft:Hub.get('mx.batchdraft.'+id,null)})),ids);
  const [a,b,c]=await getStates();
  for(const state of [a,b]){
    assert.equal(state.published.v,3);
    assert.equal(state.published.values.screen,'Welcome both boxes');
    assert.equal(state.published.history[1].v,2);
    assert.notEqual(state.published.values.utility,'My unpublished survey');
  }
  assert.equal(a.draft.utility,'My unpublished survey');
  assert.equal(a.draft.screen,'Welcome both boxes');
  assert.equal(b.draft,null);assert.deepEqual(c,{published:null,draft:null});
  await page.getByLabel('Sales channel').selectOption('amazon');
  await page.waitForFunction(()=>Hub.channel()==='amazon');
  assert.ok((await getStates()).every(state=>!state.published&&!state.draft));
}));
