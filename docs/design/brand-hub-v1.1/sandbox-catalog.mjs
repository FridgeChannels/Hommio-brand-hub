import { DatabaseSync } from 'node:sqlite';
import { getCurrentCustomer } from '../../../src/lib/auth/getCurrentCustomer.ts';
import { brandChannels } from '../../../src/api/brand-channel.ts';
import { readJsonBody, json, errorJson } from '../../../src/api/http.ts';
import { sandboxCatalog } from '../../../src/services/amazon-sandbox-import.ts';

import { createBatch } from './sandbox-batch.mjs';

let catalog, batch, lab;
export async function handleSandboxCatalog(req, res) {
  res.setHeader('Cache-Control','private, no-store');
  const post = req.method === 'POST';
  if ((!post && req.method !== 'GET') || !/(?:^|;\s*)hommio_channel=amazon(?:;|$)/.test(req.headers.cookie || '') ||
      (post && (req.headers.origin !== 'http://' + req.headers.host || req.headers['content-type'] !== 'application/json'))) {
    return errorJson(res,403,'Open the Amazon workspace first.');
  }
  const current = await getCurrentCustomer(req,res);
  if (!current || Number(current.customer.status)!==1 || !brandChannels(current.customer.product_line).includes('amazon')) {
    return errorJson(res,403,'Amazon administrator access required.');
  }
  const scope = current.customer.id + ':' + current.authUser.id;
  if(req.url.split('?')[0]==='/dev/amazon-sandbox/attribution'){
    if(!post && !lab)return json(res,200,{reports:[],sources:[]});
    const {createAttributionLab}=await import('./attribution-lab.mjs');
    const {ReportError}=await import('../../../src/services/amazon-attribution.ts');
    lab??=createAttributionLab();
    try{
      const store=await lab;
      const result=post?await store.run(scope,await readJsonBody(req,3000000)):{};
      return json(res,200,{...result,sources:store.sources(scope),reports:await store.reports(scope)});
    }catch(e){return errorJson(res,400,e instanceof ReportError?e.message:'Check the report format and currency.');}
  }
  if (!catalog) {
    const db = new DatabaseSync('.amazon-sandbox.sqlite');
    batch = createBatch(db);
    catalog = sandboxCatalog(db);
  }
  // A separate practice catalog keeps the saved test batch and its selections intact.
  const batchScope=req.headers['x-sandbox-session']==='replay'?scope+':replay':scope;
  let result;
  if (post) {
    let body;
    try { body = await readJsonBody(req,12000); }
    catch { return errorJson(res,400,'Invalid request.'); }
    try {
      if (body?.action==='batch') await batch.run(batchScope,body.mode);
      else if (body?.action==='reset-batch') batch.reset(batchScope);
      else if (body?.action==='pick') batch.pick(batchScope,body.target,body.id);
      else if (body?.action === 'connect') {
        const [clientId,clientSecret,refreshToken] = ['clientId','clientSecret','refreshToken'].map(key=>
          typeof body[key]==='string' ? body[key].trim() : '');
        if (!clientId || !clientSecret || !refreshToken) return errorJson(res,400,'Enter all three sandbox credentials.');
        await catalog.connect(scope,{clientId,clientSecret,refreshToken});
      } else if (body?.action === 'disconnect') catalog.disconnect(scope);
      else if (body?.action === 'sync') result = await catalog.sync(scope);
      else if (body?.action === 'select' && ['banner','quikr'].includes(body.target) && typeof body.selected==='boolean') {
        catalog.select(scope,body.target,body.selected);
      } else return errorJson(res,400,'Unknown sandbox action.');
    } catch (error) {
      const message = body?.action==='batch' && body.mode==='timeout' ? 'Simulated timeout on page 2. The last successful import was kept.' :
        /^Amazon (could not |did not |denied |catalog request )|^Connect the sandbox first/.test(error.message)
        ? error.message : 'Sandbox request failed. Try again.';
      return errorJson(res,502,message);
    }
  }
  return json(res,200,{...catalog.status(scope),batch:batch.status(batchScope),result});
}
