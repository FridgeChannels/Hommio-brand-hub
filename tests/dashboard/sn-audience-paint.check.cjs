// Measure saved rules on registered QA records from sn-audience-live.check.cjs.
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const [campaign,survey]=process.argv.slice(2);
const origin='http://127.0.0.1:4180';
const [,,email,password]=readFileSync(process.env.HOMMIO_QA_LOGIN_FILE,'utf8').split('\n');
async function run(){
  if(!campaign||!survey)throw new Error('Pass the QA campaign and survey IDs.');
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const auth=await browser.newContext();
    const login=await auth.request.post(origin+'/api/auth/login',{headers:{Origin:origin},data:{email:email.trim(),password:password.trim()}});
    if(!login.ok())throw new Error('QA sign-in '+login.status()+', retry after '+(login.headers()['retry-after']||'unspecified')+' '+(await login.text()).slice(0,160));
    assert.equal(Number((await (await auth.request.get(origin+'/api/auth/me?view=account')).json()).customer.id),824);
    const storageState=await auth.storageState();
    const layouts=[[1024,768,1],[1440,900,1],[1920,1080,1],[1050,900,1.25]];
    for(const [width,height,zoom] of layouts){
      for(const feature of ['campaign','survey']){
        const ctx=await browser.newContext({storageState,viewport:{width,height}});
        const page=await ctx.newPage();
        await page.addInitScript(({zoom,feature})=>{
          const clock=()=>performance.now();
          let start=0;
          addEventListener('click',event=>{
            if(event.target.closest('[data-do="mx-step"][data-step="1"],[data-do="res-survey-open"]')){
              start=clock();window.rulePaint=null;requestAnimationFrame(check);
            }
          },true);
          function check(){
            if(document.documentElement)document.documentElement.style.zoom=zoom;
            const result=feature==='campaign'?document.querySelector('.ab-review-segments small'):
              document.querySelector('[data-survey-dimension-value="shopping_list_interest"]');
            if(result && result.getBoundingClientRect().width>0 && (feature==='campaign'?new URL(location.href).searchParams.get('step')==='audience'&&result.textContent.includes('item:'):result.selectedOptions[0]?.value.startsWith('item:'))){
              requestAnimationFrame(()=>{window.rulePaint=Math.round(clock()-start);});
            }else requestAnimationFrame(check);
          }
          requestAnimationFrame(check);
        },{zoom,feature});
        const root=feature==='campaign'?'/brand/magnets/campaigns':'/brand/resources/surveys';
        const id=feature==='campaign'?campaign:survey;
        async function getMetric(){
          await page.waitForFunction(()=>Number.isFinite(window.rulePaint),{},{timeout:10000});
          const data=await page.evaluate(()=>({ms:window.rulePaint,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth}));
          assert.ok(data.overflow<=2,'Horizontal page overflow '+data.overflow);return data.ms;
        }
        await page.goto(origin+root+'/'+id+(feature==='campaign'?'?step=audience':''),{waitUntil:'commit'});
        const direct=await getMetric();
        await page.goto(origin+root+(feature==='campaign'?'/'+id+'?step=review':''),{waitUntil:'domcontentloaded'});
        const button=feature==='campaign'?page.locator('button.mx-step[data-step="1"]'):page.locator('button[data-do="res-survey-open"][data-id="'+id+'"]');
        await button.click();
        const click=await getMetric();
        console.log(JSON.stringify({feature,width,height,zoom,direct,click}));
        await ctx.close();
      }
    }
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
