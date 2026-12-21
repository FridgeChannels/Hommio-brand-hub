/** Phase 0 live localhost acceptance. The only business mutations are UI actions on the fixture card. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const runtime = path.join(JSON.parse(fs.readFileSync(path.join(here,'local-drill-result.json'))).runtime, 'stack-runtime/manual-card');
const dockerHost = 'unix:///Users/markbai/.colima/h02t/docker.sock';
const sql = statement => execFileSync('docker',['--host',dockerHost,'exec','-i','supabase_db_h02t-handson',
  'psql','-XqAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1'],{encoding:'utf8',input:statement+'\n',timeout:10000}).trim();
const ui = 'http://127.0.0.1:5173', hub = 'http://127.0.0.1:4180';
const card = 'SHARED-LOCAL', home = ui+'/p/'+card, shopping = '/api/consumer/cards/'+card+'/shopping';
const scope = "customer_id=1 and sn='SHARED-LOCAL'";
const readbackOnly = process.argv.includes('--readback');
const result = readbackOnly ? JSON.parse(fs.readFileSync(path.join(runtime,'browser-observations.json'))) : {card, ui, hub, localProject:'h02t-handson', started:new Date().toISOString(), list:[]};
const checkUUID = id => {assert.match(id,/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/); return id;};
const read = (table,where,fields) => JSON.parse(sql('select row_to_json(r) from (select '+fields+' from public.'+table+' where '+scope+' and '+where+') r'));
const profile = JSON.parse(fs.readFileSync(path.join(runtime,'test-brand-login.json')));
const browser = await chromium.launch({channel:'chrome'});
const consumer = await browser.newContext({serviceWorkers:'block'});
const blocked = new Set();
async function useLocalOrigins(ctx) {
  await ctx.route('**/*',route=>{
    const u=new URL(route.request().url());
    if([ui,hub].includes(u.origin)) return route.continue();
    blocked.add(u.origin);return route.abort();
  });
}
await useLocalOrigins(consumer);
const page = await consumer.newPage();
page.setDefaultTimeout(12000);
let admin;
const report = path.join(here,'manual-card-result.json');
function persist() { fs.writeFileSync(path.join(runtime,'browser-observations.json'),JSON.stringify(result,null,2)+'\n'); }
function refresh() { sql("select public.hommio_refresh_banner_audience_snapshot(1,'dtc')"); }
async function brandCount() {
  // A fresh merchant session also verifies this result after a new login.
  const merchant = await browser.newContext({serviceWorkers:'block'});
  await useLocalOrigins(merchant);
  admin = await merchant.newPage();
  admin.setDefaultTimeout(12000);
  await admin.goto(hub+'/login?redirectedFrom=/brand/analytics',{waitUntil:'domcontentloaded'});
  await admin.locator('input[type=email]').fill(profile.email);
  await admin.locator('input[type=password]').fill(profile.password);
  const login=admin.waitForResponse(r=>r.url()===hub+'/api/auth/login'&&r.request().method()==='POST');
  await admin.locator('button[type=submit]').click();
  assert.equal((await login).status(),200,'local merchant login');
  await admin.waitForURL(hub+'/brand/analytics',{waitUntil:'domcontentloaded'});
  const me=await merchant.request.get(hub+'/api/auth/me');
  assert.equal(me.status(),200);
  result.brandLogin='Local GoTrue and Brand Hub session';persist();console.log('Merchant login verified');
  await admin.goto(hub+'/brand/magnets/campaigns/new?step=audience',{waitUntil:'domcontentloaded'});
  await admin.getByLabel('Targeting method').first().waitFor();
  await admin.getByRole('button',{name:'Add Filter',exact:true}).click();
  await admin.locator('[data-key="filter"]').first().selectOption('shopping_list_interest');
  const cold = admin.locator('input[data-key="value"][value="item:cold brew"]');
  await cold.waitFor();
  const label = (await cold.locator('..').innerText()).trim();
  const estimate = admin.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/audience/preview')&&r.request().method()==='POST' && JSON.stringify(r.request().postDataJSON()).includes('item:cold brew'));
  await cold.check();
  const response=await estimate, data=await response.json();
  assert.equal(response.status(),200);
  await admin.waitForFunction(n=>document.querySelector('.ab-summary-total dd')?.textContent===String(n),data.unique);
  return {label,displayed:Number(await admin.locator('.ab-summary-total dd').innerText()),snapshotId:data.snapshotId,lastUpdated:data.lastUpdated};
}
async function change(action) {
  const wait=page.waitForResponse(r=>new URL(r.url()).pathname===shopping && r.request().method()==='POST');
  await action();
  const response=await wait; console.log('Shopping commit HTTP',response.status());const payload=response.request().postDataJSON();
  assert.equal(response.status(),200); assert.equal(payload.changes.length,1);
  const op=checkUUID(payload.operationId), change=payload.changes[0], id=checkUUID(change.id);
  const parent=read('hommio_list_operation',"operation_id='"+op+"'","operation_id,request,created_at");
  assert.deepEqual(parent.request.changes,payload.changes);
  const child=read('hommio_list_operation',"jsonb_typeof(request)='array' and request->>0='"+id+"' and request->>1='"+change.action+"' and created_at='"+parent.created_at+"'","operation_id,request,created_at");
  const item=read('hommio_list_item',"id='"+id+"'","id,label,purchased,revision");
  const returned=(await response.json()).items.find(row=>row.id===id);
  assert.equal(returned.revision,item.revision); assert.equal(returned.label,item.label);
  assert.equal(child.request[2],change.label); assert.equal(item.label,change.label);
  result.list.push({http:response.status(),action:change.action,requestOperationId:op,storedBatchId:parent.operation_id,
    storedChildId:child.operation_id,item,committedAt:parent.created_at});persist();
}
try {
  assert.equal(sql("select count(*) from hommio_card where "+scope),'1');
  console.log('Local card registration verified');
  if (readbackOnly) {
    assert.equal(result.card,card); assert.equal(result.list.length,2); assert.equal(result.brandBefore.displayed,0);
    const openId=checkUUID(result.open.requestEventId);
    assert.equal(read('hommio_event',"id='"+openId+"'","id,name").name,'open_card');
    for (const op of result.list) {
      for (const id of [op.requestOperationId,op.storedChildId]) {
        assert.equal(read('hommio_list_operation',"operation_id='"+checkUUID(id)+"'","operation_id").operation_id,id);
      }
    }
    assert.deepEqual(read('hommio_list_item',"id='"+checkUUID(result.list[1].item.id)+"'","id,label,purchased,revision"),result.list[1].item);
  } else {
    refresh(); result.brandBefore=await brandCount();
    assert.equal(result.brandBefore.displayed,0,'start with no pending Cold Brew on this card');
    console.log('Initial brand count',result.brandBefore.displayed);persist();
    const open=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/consumer/cards/'+card+'/events' &&
        r.request().method()==='POST' && r.request().postDataJSON().name==='open_card');
    await page.goto(home,{waitUntil:'domcontentloaded'});console.log('Consumer card opened');
    const response=await open, id=checkUUID(response.request().postDataJSON().id);
    assert.equal(response.status(),200); console.log('Open event response',id,response.status());
    const row=read('hommio_event',"id='"+id+"'","id,name,channel,occurred_at");
    assert.equal(row.id,id); assert.equal(row.name,'open_card'); assert.equal(row.channel,'dtc');
    result.open={http:response.status(),requestEventId:id,row};persist();
    console.log('Open event row verified');
    const listLink=page.locator('a[href$="/shopping"]').first();
    if(await listLink.count()) await listLink.click(); else await page.goto(home+'/shopping',{waitUntil:'domcontentloaded'});
    const add=page.getByRole('textbox',{name:'Add an item'});
    await add.fill('Vanilla trial');await change(()=>page.getByRole('button',{name:'Add item',exact:true}).click());
    await page.getByRole('button',{name:'Edit Vanilla trial'}).click();
    const editor=page.getByRole('textbox',{name:'Item text'});
    await editor.fill('Cold Brew');await change(()=>editor.press('Enter'));
    assert.equal(result.list[0].item.id,result.list[1].item.id);
    assert.equal(result.list[1].item.revision,2);
    const again=await consumer.request.get(ui+shopping+'?view=list');
    assert.equal(again.status(),200);
    assert.equal((await again.json()).items.find(i=>i.id===result.list[1].item.id)?.label,'Cold Brew');
  }
  if (!readbackOnly) refresh();
  result.brandAfter=await brandCount();assert.equal(result.brandAfter.displayed,1);
  result.privateListDeltas=Number(sql('select count(*) from hi.list_delta'));assert.equal(result.privateListDeltas,0);
  result.snapshotRefresh=readbackOnly ? 'read back the latest existing local snapshot' : 'existing database refresh function invoked before each brand-page measurement';
  result.blockedExternalBrowserOrigins=[...blocked];result.finished=new Date().toISOString();
  if (!readbackOnly || !fs.existsSync(report)) fs.writeFileSync(report,JSON.stringify(result,null,2)+'\n');
  persist(); console.log(JSON.stringify(result));
} catch (e) {
  console.error('Brand view', (await admin?.locator('body').innerText({timeout:2000}).catch(()=>'' ) ?? '').slice(-1000));
  persist();console.error('At',new URL(admin?.url() ?? 'about:blank').pathname,new URL(page.url()).pathname, 'completed steps', Object.keys(result));
  throw e;
} finally {await browser.close();}
