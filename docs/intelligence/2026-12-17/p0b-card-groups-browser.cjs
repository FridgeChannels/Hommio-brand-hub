const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const host='http://127.0.0.1:4180',url=host+'/brand/analytics/card-groups';
 const creds=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
 const browser=await chromium.launch({channel:'chrome'});
 try{
   const page=await browser.newPage({serviceWorkers:'block'});
   await page.route('**/*',r=>new URL(r.request().url()).origin===host?r.continue():r.abort());
   await page.goto(host+'/login');await page.locator('[type=email]').fill(creds.email);await page.locator('[type=password]').fill(creds.password);
   await page.locator('button[type=submit]').click();await page.waitForURL(host+'/brand/**');
   await page.goto(url);const root=page.locator('#card-groups'),store=root.locator('[name=store]'),select=root.locator('[name=group]');
   await store.selectOption('81196562-ac21-40b1-a328-ab0d48025405');await select.locator('option').first().waitFor({state:'attached'});
   await root.locator('[name=label]').fill('List demand · '+Date.now());
   await root.getByRole('button',{name:'Save version'}).click();
   await root.getByText(/Version saved/).waitFor();
   const group=await select.inputValue(),summary=await root.locator('[data-report]').innerText();assert.ok(group);assert.match(summary,/\d+ included/);
   await root.getByRole('button',{name:'Recalculate membership'}).click();await root.getByText(/^0 membership observations/).waitFor();
   await root.locator('[data-kind=include] input[type=number]').fill('2');await root.getByRole('button',{name:'Save version'}).click();
   await root.getByText(/Version saved/).waitFor();await page.reload();await store.selectOption('81196562-ac21-40b1-a328-ab0d48025405');
   await select.selectOption(group);await root.locator('[data-report] h2').waitFor();assert.equal(await root.locator('details ol li').count(),2);
   console.log(JSON.stringify({group,summary,versions:2,repeatedChanges:0}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
