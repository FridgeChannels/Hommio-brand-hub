const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const {chromium}=require('playwright');

const checkEndedBanner=async (page, html) => {
  const origin = 'http://127.0.0.1:4180/brand/magnets/campaigns';
  const account = {authUser:{id:'fixture'},customer:{id:826},access:{canWriteConfig:true}};
  const rows = ['published','ended','paused'].map((status,i)=>({
    id:'ee111aa9-af2f-4b22-9654-88fc181f673'+i, name:'Winter '+i, revision:4, status,
    startsAt:'2020-01-01T00:00:00Z', endsAt:i===1?'2099-01-01T00:00:00Z':'2020-02-01T00:00:00Z',
    priority:3,audienceMode:'all',audience:[],updatedAt:'2025-01-01T00:00:00Z',
    blocks:[{block_type:'hero',payload:{imageUrl:'/api/consumer/banner-media/image.webp',alt:'Winter',destinationType:'activity',url:'https://example.org/',ctaLabel:'Details'}}]
  }));
  const writes=[];
  let imported=true;
  page.setDefaultTimeout(3500);
  await page.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html.replace('<head>',
    '<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>')}));
  await page.route('**/api/**',r=>{
    const req=r.request(),url=new URL(req.url());
    if(url.pathname==='/api/auth/me')return r.fulfill({json:account});
    if(url.pathname!=='/api/admin/campaigns')return r.fulfill({json:{}});
    if(req.method()==='GET'){
      const id=url.searchParams.get('id');
      return r.fulfill({json:{klaviyoImport:imported,campaigns:rows.filter(row=>!id||row.id===id)}});
    }
    const write=req.postDataJSON();
    writes.push(write);
    const row=rows.find(row=>row.id===write.id);
    row.draft=write.data;
    return r.fulfill({json:{id:row.id,revision:++row.revision,status:row.status}});
  });
  function check(ok,message){if(!ok)throw Error(message)}
  const name=page.locator('[data-field="name"]');
  const edit=page.getByText('Edit',{exact:true});
  const create=page.getByRole('button',{name:'Create Banner',exact:true});
  await page.goto(origin);
  await page.getByText('Winter 0',{exact:true}).waitFor();
  await create.click();
  await page.getByText('Import from Klaviyo',{exact:true}).waitFor();
  const hasAI=await page.getByText('Create with AI',{exact:true}).count();
  const entries=await edit.count();
  await page.goto(origin+'/'+rows[1].id);
  await page.getByText(/· Ended/).first().waitFor();
  check(!hasAI&&entries===3&&await edit.count()===1,'AI='+hasAI+' list edits='+entries+' detail edits='+await edit.count());
  await edit.click();
  check(await name.inputValue()==='Winter 1','manual End did not prefill');
  check(!writes.length,'opening changed a banner');
  await name.fill('Updated winter');
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.getByText('Draft saved.',{exact:true}).waitFor();
  check(writes.length===1&&writes[0].action==='draft'&&writes[0].revision===4&&writes[0].id===rows[1].id&&writes[0].data.editEnded===true&&writes[0].data.banner.ctaLabel==='Details','draft lost identity or creative');
  await page.goto(origin+'/'+rows[1].id);
  await edit.click();
  check(await name.inputValue()==='Updated winter','saved draft missing');
  imported=false;
  for(const [width,zoom] of [[820,1],[1024,1.5],[1280,1],[1920,1]]){
    await page.setViewportSize({width,height:900});
    await page.goto(origin);
    await page.getByText('Winter 0',{exact:true}).waitFor();
    await page.evaluate(value=>{document.body.style.zoom=value},zoom);
    check(await page.getByRole('link',{name:'Create Banner',exact:true}).count()===1,'manual creation missing');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'list overflow '+width);
    await page.getByRole('row').filter({hasText:'Winter 0'}).getByText('Edit',{exact:true}).click();
    check(await name.inputValue()==='Winter 0','expired banner missing');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'edit overflow '+width);
  }
  account.access.canWriteConfig=false;
  await page.goto(origin);
  await page.getByText('Winter 0',{exact:true}).waitFor();
  check(!await edit.count(),'read-only user saw Edit');
  await page.goto(origin+'/'+rows[0].id+'?edit=1');
  await page.getByText(/· Ended/).first().waitFor();
  check(!await edit.count()&&!await name.count()&&writes.length===1,'read-only user entered editor');
};

test('Ended banners edit in place, save a draft without publishing and respect write access',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  await checkEndedBanner(await browser.newPage(),readFileSync('docs/design/brand-hub-v1.1/index.html','utf8'));
});
