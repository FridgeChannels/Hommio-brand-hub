// Measure a saved, non-empty QA draft. Never store session cookies on disk.
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const origin='http://127.0.0.1:4180';
const [campaign,name]=process.argv.slice(2);
const [,,email,password]=readFileSync(process.env.HOMMIO_QA_LOGIN_FILE,'utf8').split('\n');
async function run(){
  assert.ok(campaign&&name,'Pass the QA draft ID and first saved Audience name.');
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const auth=await browser.newContext();
    const login=await auth.request.post(origin+'/api/auth/login',{headers:{Origin:origin},data:{email:email.trim(),password:password.trim()}});
    assert.equal(login.status(),200);
    assert.equal(Number((await (await auth.request.get(origin+'/api/auth/me?view=account')).json()).customer.id),824);
    const storageState=await auth.storageState(),results=[];
    for(const [width,height,zoom] of [[1024,768,1],[1440,900,1],[1920,1080,1],[1024,900,1.25]]){
      const context=await browser.newContext({storageState,viewport:{width,height}});
      const page=await context.newPage();
      await page.addInitScript(({zoom,name})=>{
        let start=0;
        function check(){
          const card=document.querySelector('[data-audience-card]');
          const field=card?.querySelector('[data-input="ab-name"]'),scope=card?.querySelector('[data-change="ab-scope"]');
          const matched=document.querySelector('[data-ab-live-summary] dd');
          if(field?.value===name&&scope?.value==='all'&&/^\d[\d,]*$/.test(matched?.textContent)&&matched.getBoundingClientRect().width>0){
            requestAnimationFrame(()=>{window.audienceMs=Math.round(performance.now()-start);});
          }else requestAnimationFrame(check);
        }
        addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=zoom;requestAnimationFrame(check);});
        addEventListener('click',e=>{
          if(e.target.closest('[data-do="mx-step"][data-step="1"]')){
            start=performance.now();window.audienceMs=null;requestAnimationFrame(check);
          }
        },true);
      },{zoom,name});
      const url=origin+'/brand/magnets/campaigns/'+campaign;
      async function metric(){
        await page.waitForFunction(()=>Number.isFinite(window.audienceMs));
        return page.evaluate(()=>({ms:window.audienceMs,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth}));
      }
      await page.goto(url+'?step=audience',{waitUntil:'commit'});
      const direct=await metric();
      if(direct.ms>=1000)console.log('Slow initial reads',await page.evaluate(()=>[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource').filter(r=>r.name.includes('/api/admin/campaigns'))].map(r=>[new URL(r.name).pathname,Math.round(r.responseStart),Math.round(r.responseEnd)])));
      if(process.env.HOMMIO_AUDIENCE_SCREENSHOT&&width===1440){
        await page.locator('[data-change="ab-batch"]').first().waitFor();
        await page.screenshot({path:process.env.HOMMIO_AUDIENCE_SCREENSHOT,fullPage:true});
      }
      await page.goto(url+'?step=basic',{waitUntil:'commit'});
      await page.locator('button.mx-step[data-step="1"]').click();
      const click=await metric();
      await page.locator('[data-ab-live-summary]').scrollIntoViewIfNeeded();
      if(width===1440){
        const group=page.locator('[data-audience-card]').nth(1),clauses=group.locator('.ab-clause');
        await clauses.first().getByRole('button',{name:'Add AND condition'}).click();
        assert.equal(await clauses.first().locator('select[data-key="filter"]').count(),2);
        assert.equal(await clauses.last().locator('select[data-key="filter"]').count(),1);
        await page.goto(origin+'/brand/magnets/campaigns');
        await page.getByRole('link',{name:'Create Banner',exact:true}).click();
        await page.getByLabel('Banner name',{exact:true}).fill('Unsaved audience check');
        await page.locator('button.mx-step[data-step="1"]').click();
        const fresh=page.locator('[data-audience-card]');
        assert.equal(await fresh.getByLabel('Targeting method').inputValue(),'all');
        assert.equal(await fresh.locator('.ab-filter-row').count(),0);
      }
      results.push({width,height,zoom,direct,click});
      console.log(JSON.stringify(results.at(-1)));
      await context.close();
    }
    for(const r of results){
      assert.ok(r.direct.overflow<=2&&r.click.overflow<=2,'Page overflows at '+r.width);
      assert.ok(r.direct.ms<1000&&r.click.ms<1000,'Saved Audience took over one second at '+r.width);
    }
  }finally{await browser.close();}
}
run().catch(err=>{console.error(err);process.exitCode=1;});
