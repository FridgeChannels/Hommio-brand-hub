const assert=require('node:assert/strict');
const {test}=require('node:test');
const {chromium}=require('playwright');

test('Collection settings start with the saved sync switch and retain the authorization gate', async () => {
  const origin = process.env.HUB_PREVIEW_ORIGIN || 'http://127.0.0.1:4178';
  const browser = await chromium.launch();
  try {
    for (const width of [1161, 390]) {
      for (const channel of ['dtc', 'amazon']) {
        const context = await browser.newContext({ viewport: { width, height: 960 } });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(3000);
          const collection = page.locator('section.panel').filter({
            has: page.getByRole('heading', { name: 'Collection settings', exact: true }),
          });
          const sync = collection.getByRole('checkbox', { name: 'Sync incoming posts', exact: true });
          const paint = async () => {
            await sync.scrollIntoViewIfNeeded();
            return sync.evaluate(el => new Promise(resolve => {
              requestAnimationFrame(() => requestAnimationFrame(() => {
                const box = el.getBoundingClientRect();
                resolve({
                  time: box.width > 0 && box.top >= 0 && box.bottom <= innerHeight ? performance.now() : Infinity,
                  checked: el.checked,
                });
              }));
            }));
          };
          const community = origin + '/brand/resources/community?channel=' + channel;
          await page.goto(community, { waitUntil: 'domcontentloaded' });
          assert.equal(await collection.locator('p').filter({ hasText: 'Hommio has approved written authorization' }).count(), 0);
          assert.equal(await collection.getByText('mockdata', { exact: true }).count(), 0);
          const direct = await paint();
          assert.equal(direct.checked, true);
          await sync.uncheck();
          await page.reload();
          assert.equal(await sync.isChecked(), false);
          await page.goto(origin + '/brand/resources/products?channel=' + channel);
          if (width === 390) await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
          await page.evaluate(() => document.addEventListener('click', event => {
            window.collectionEntryStartedAt = event.timeStamp;
          }, { once: true, capture: true }));
          await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Community', exact: true }).click();
          const switched = await paint();
          const clickMs = switched.time - await page.evaluate(() => window.collectionEntryStartedAt);
          assert.equal(switched.checked, false);
          assert.ok(direct.time < 1000 && clickMs >= 0 && clickMs < 1000);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          console.log(`${width}px ${channel} sample sync on ${Math.round(direct.time)} ms direct / saved off ${Math.round(clickMs)} ms sidebar`);
          await page.evaluate(() => Hub.set('community-authorized', false));
          await page.reload();
          await page.getByRole('heading', { name: 'Written authorization', exact: true }).waitFor();
          assert.equal(await collection.count(), 0);
          assert.equal(await page.getByRole('checkbox', { name: 'Sync incoming posts', exact: true }).count(), 0);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
});

test('Community lists official accounts and connects through the shared provider flow',async()=>{
  const origin=process.env.HUB_PREVIEW_ORIGIN||'http://127.0.0.1:4178';
  const community=origin+'/brand/resources/community';
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1161,height:960}});
    page.setDefaultTimeout(3000);
    const main=page.getByRole('main');
    const accounts=main.locator('section.panel').filter({has:page.locator('.res-community-account')});
    const handle=accounts.getByText('@fieldwork.coffee',{exact:true});
    const paint=()=>handle.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const box=el.getBoundingClientRect();
      resolve(box.width>0&&box.top>=0&&box.bottom<=innerHeight?performance.now():Infinity);
    }))));
    await page.goto(community+'?channel=dtc',{waitUntil:'domcontentloaded'});
    assert.equal(await main.locator('p').filter({hasText:'Hommio has approved written authorization for this sample brand.'}).count(),0,'the marked sample-authorization paragraph is removed');
    assert.equal(await accounts.locator('.panel-head').count(),0,'the marked official-account title row is removed');
    assert.equal(await accounts.getByText('X',{exact:true}).count(),1,'the official accounts card lists X');
    const direct=await paint();
    const connect=accounts.getByRole('button',{name:'Connect X',exact:true});
    await connect.waitFor();
    assert.equal(await accounts.getByRole('button',{name:'Connect Instagram',exact:true}).count(),0);
    assert.equal(await accounts.getByRole('link',{name:'Manage X',exact:true}).count(),0);
    await page.goto(origin+'/brand/resources/products?channel=dtc');
    await page.evaluate(()=>document.addEventListener('click',event=>{window.communityClicked=event.timeStamp;},{once:true,capture:true}));
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Community',exact:true}).click();
    const switched=await paint()-await page.evaluate(()=>window.communityClicked);
    assert.ok([direct,switched].every(ms=>ms>=0&&ms<1000),[direct,switched].join(' / ')+' ms');
    console.log('DTC sample Instagram account '+Math.round(direct)+' ms direct / '+Math.round(switched)+' ms sidebar');
    await connect.click();
    await page.getByRole('dialog',{name:'Connect X'}).getByRole('button',{name:'Connect',exact:true}).click();
    assert.equal(new URL(page.url()).pathname,'/brand/resources/community');
    const manage=accounts.getByRole('link',{name:'Manage X',exact:true});
    await manage.waitFor();
    assert.equal(await connect.count(),0);
    await page.reload();
    await manage.click();
    assert.equal(new URL(page.url()).searchParams.get('provider'),'x');
    const xCard=main.locator('.in-provider').filter({has:page.getByRole('heading',{name:'X',exact:true})});
    await xCard.getByRole('button',{name:'Disconnect',exact:true}).click();
    await page.getByRole('dialog',{name:'Disconnect X'}).getByRole('button',{name:'Disconnect',exact:true}).click();
    await main.getByRole('link',{name:'Back to resource',exact:true}).click();
    await connect.waitFor();
    assert.equal(await manage.count(),0);
    await page.goto(community+'?channel=amazon');
    assert.equal(await accounts.count(),0);
    assert.equal(await main.getByText('Amazon review',{exact:true}).count(),1);
  }finally{await browser.close();}
});

test('TikTok shares its connection and collection selection across Community and Integrations', async () => {
  const origin = process.env.HUB_PREVIEW_ORIGIN || 'http://127.0.0.1:4178';
  const browser = await chromium.launch();
  try {
    for (const width of [1161, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 960 } });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(3000);
        const main = page.getByRole('main');
        const card = main.locator('.in-provider').filter({
          has: page.getByRole('heading', { name: 'TikTok', exact: true }),
        });
        const accounts = main.locator('section.panel').filter({
          has: page.locator('.res-community-account'),
        });
        const row = accounts.locator('.res-community-account').filter({
          has: page.getByText('TikTok', { exact: true }),
        });
        const connect = row.getByRole('button', { name: 'Connect TikTok', exact: true });
        const manage = row.getByRole('link', { name: 'Manage TikTok', exact: true });
        const handle = accounts.getByText('@fieldwork.coffee', { exact: true });
        const status = text => card.getByText(text, { exact: true });
        const paint = async target => {
          await target.scrollIntoViewIfNeeded();
          return target.evaluate(el => new Promise(resolve => {
            requestAnimationFrame(() => requestAnimationFrame(() => {
              const box = el.getBoundingClientRect();
              resolve(box.width > 0 && box.top >= 0 && box.bottom <= innerHeight ? performance.now() : Infinity);
            }));
          }));
        };
        const clickAndPaint = async (link, target) => {
          await page.evaluate(() => document.addEventListener('click', event => {
            window.tiktokEntryStartedAt = event.timeStamp;
          }, { once: true, capture: true }));
          await link.click();
          return await paint(target) - await page.evaluate(() => window.tiktokEntryStartedAt);
        };
        const confirm = async (action, answer = action) => {
          await page.getByRole('dialog', { name: action + ' TikTok', exact: true })
            .getByRole('button', { name: answer, exact: true }).click();
        };

        await page.goto(origin + '/brand/settings/integrations?channel=dtc&provider=tiktok', { waitUntil: 'domcontentloaded' });
        assert.equal(await card.count(), 1, 'Integrations lists TikTok');
        const integrationDirect = await paint(status('Disconnected'));
        await card.getByRole('button', { name: 'Connect', exact: true }).click();
        await confirm('Connect', 'Cancel');
        await status('Disconnected').waitFor();
        await card.getByRole('button', { name: 'Connect', exact: true }).click();
        await confirm('Connect');
        await status('Connected').waitFor();
        await page.reload();
        await status('Connected').waitFor();

        await page.goto(origin + '/brand/resources/community?channel=dtc', { waitUntil: 'domcontentloaded' });
        assert.equal(await accounts.locator('.panel-head').count(), 0);
        assert.equal(await accounts.getByText('mockdata', { exact: true }).count(), 0);
        assert.equal(await accounts.getAttribute('aria-label'), 'Official accounts');
        const communityDirect = await paint(handle);
        await manage.waitFor();
        assert.equal(await connect.count(), 0);
        const integrationClick = await clickAndPaint(manage, status('Connected'));
        assert.equal(new URL(page.url()).searchParams.get('provider'), 'tiktok');
        await card.getByRole('button', { name: 'Disconnect', exact: true }).click();
        await confirm('Disconnect', 'Cancel');
        await status('Connected').waitFor();
        await card.getByRole('button', { name: 'Disconnect', exact: true }).click();
        await confirm('Disconnect');
        await status('Disconnected').waitFor();
        await main.getByRole('link', { name: 'Back to resource', exact: true }).click();
        await connect.waitFor();
        await connect.click();
        await confirm('Connect', 'Cancel');
        await connect.waitFor();
        await connect.click();
        await confirm('Connect');
        await manage.waitFor();
        assert.equal(new URL(page.url()).pathname, '/brand/resources/community');
        await page.reload();
        await manage.waitFor();
        assert.equal(await accounts.getByText('Instagram', { exact: true }).count(), 1);
        assert.equal(await accounts.getByRole('button', { name: 'Connect X', exact: true }).count(), 1);

        await page.locator('#ops-community-mode').selectOption('Custom');
        const sources = page.getByRole('group', { name: 'Channels', exact: true });
        await sources.getByRole('checkbox', { name: 'Instagram', exact: true }).uncheck();
        await sources.getByRole('checkbox', { name: 'TikTok', exact: true }).check();
        await page.getByRole('group', { name: 'Product tags', exact: true }).getByRole('checkbox').first().check();
        await page.getByRole('button', { name: 'Save collection settings', exact: true }).click();
        await page.reload();
        assert.ok(await sources.getByRole('checkbox', { name: 'TikTok', exact: true }).isChecked());
        assert.equal(await sources.getByRole('checkbox', { name: 'Instagram', exact: true }).isChecked(), false);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

        await page.goto(origin + '/brand/resources/products?channel=dtc');
        if (width === 390) await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
        const communityClick = await clickAndPaint(
          page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Community', exact: true }),
          handle,
        );
        const timings = [integrationDirect, integrationClick, communityDirect, communityClick];
        assert.ok(timings.every(ms => ms >= 0 && ms < 1000), timings.join(' / ') + ' ms');
        console.log(`${width}px sample TikTok status ${Math.round(integrationDirect)} / ${Math.round(integrationClick)} ms direct / manage entry; Instagram account ${Math.round(communityDirect)} / ${Math.round(communityClick)} ms direct / sidebar`);

        await page.getByLabel('Sales channel', { exact: true }).selectOption('amazon');
        await page.waitForURL(/channel=amazon/);
        assert.equal(await accounts.count(), 0);
        assert.equal(await main.getByText('Amazon review', { exact: true }).count(), 1);
        await page.goto(origin + '/brand/settings/integrations?channel=amazon');
        assert.equal(await card.count(), 0);
        await page.getByRole('heading', { name: 'Amazon', exact: true }).waitFor();
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
});
