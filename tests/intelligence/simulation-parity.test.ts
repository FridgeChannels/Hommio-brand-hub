import {describe,expect,it,vi} from 'vitest';
import {simulationCard, cardEvent} from '../../deploy/simulation/card-flow.mjs';

const sn='TEST-CARD';
const id='00000000-0000-4000-8000-000000000001';
const visit={p_sn:sn,p_token:id};
const identity={sn,brand:'Kitchen',channel:'dtc',appearance:{name:'Kitchen'},outboundPolicy:1};
const shopping={...identity,items:[{label:'private'}],recipes:[{id}],recommendations:[{id:'personal'}]};
const content:Record<string,unknown>={
 '':{...identity,storefront:{domain:'store.myshopify.com'},products:[{id}],banners:[{productId:id}],hasReadyCoupon:true},
 '/shopping':shopping,
 '/community':{...identity,posts:[{id,saved:true}]},
 '/records':{...identity,points:75,coupons:[{code:'real'}],offers:[{id,title:'Offer',threshold:10,available:true}]},
 '/quikr?view=menu':{...identity,shortcuts:[{id:'products',label:'Shop'}]}
};
function session(allowed=true){
 const read=vi.fn(async (path:string)=>content[path]);
 const rpc=vi.fn(async (op:string)=>{
  if(op==='hommio_sim_allowed')return allowed;
  if(op==='hommio_sim_shopping')return {kitchenVersion:1,items:[{label:'sim'}]};
  if(op==='state')return {saved:[],points:0};
  return null;
 });
 return {read,rpc,visit};
}
describe('same registered card, simulated household',()=>{
 it('uses published products, storefront and banner, with no guest wallet hint',async()=>{
  const s=session();
  const home=await simulationCard(s,'home','GET',new URLSearchParams());
  expect(home.storefront.domain).toBe('store.myshopify.com');
  expect(home.banners[0].productId).toBe(id);
  expect(home.hasReadyCoupon).toBe(false);
 });
 it('returns published recipes and only simulation list items',async()=>{
  const s=session();
  const result=await simulationCard(s,'shopping','GET',new URLSearchParams('view=list'));
  expect(result.items).toEqual([{label:'sim'}]);
  expect(result.recipes).toEqual([{id}]);
  expect(result.recommendations).toEqual([]);
 });
 it('routes community, coupons and shortcuts through the guest reads without real saved state',async()=>{
  const s=session(),params=new URLSearchParams();
  const posts=await simulationCard(s,'community','GET',params);
  expect(posts.posts).toEqual([{id,saved:false}]);
  const wallet=await simulationCard(s,'records','GET',params);
  expect(wallet.coupons).toEqual([]);
  expect(wallet.points).toBe(0);
  expect(wallet.offers[0].id).toBe(id);
  const menu=await simulationCard(s,'quikr','GET',new URLSearchParams('view=menu'));
  expect(menu.shortcuts[0].id).toBe('products');
 });
 it('denies a closed visit before reading anything and rejects live account calls',async()=>{
  const s=session(false);
  await expect(simulationCard(s,'community','GET',new URLSearchParams())).rejects.toMatchObject({status:403});
  expect(s.read).not.toHaveBeenCalled();
  const open=session();
  await expect(simulationCard(open,'connect','GET',new URLSearchParams())).rejects.toMatchObject({status:403});
  expect(open.read).not.toHaveBeenCalled();
 });
 it('uses registered event fields and rejects arbitrary event names',()=>{
  expect(cardEvent('recommendation_click',{product_id:id,secret:'x'})).toEqual({source:'registered_card',product_id:id});
  expect(()=>cardEvent('paid',{})).toThrow();
 });
});

it('keeps the P0-A observation fields and accepted events aligned with the production contract', async()=>{
  const {readFile}=await import('node:fs/promises');
  const source=await readFile('supabase/intelligence/p0a-v1/observations.sql','utf8');
  const migration=await readFile('supabase/migrations/20261221035652_hommio_simulation_parity.sql','utf8');
  const fields=source.slice(source.indexOf(' or event_name not in ('),source.indexOf(' select id into strict def'));
  expect(fields.length).toBeGreaterThan(1000);
  expect(migration).toContain(fields);
});

it('distinguishes a disabled Quikr archive from a failed search, without recording originals',async()=>{
 const s=session();
 const response=await simulationCard(s,'quikr','POST',new URLSearchParams('view=conversation'),{step:'open'});
 expect(response).toEqual({state:'unavailable'});
 expect(s.read).not.toHaveBeenCalled();
 expect(s.rpc).toHaveBeenCalledTimes(1);
});
it('does not turn an ordinary household reward into earned or eligible simulator points',async()=>{
 const s=session();
 s.read.mockResolvedValueOnce({provider:'hommio',tasks:[{key:'open_card',points:10,progress:3,state:'completed'},{key:'purchase_completed',points:10}]});
 const actions=await simulationCard(s,'earn-actions','GET',new URLSearchParams());
 expect(actions.tasks.map(task=>task.state)).toEqual(['syncing','needs_account']);
 expect(actions.tasks[0]).not.toHaveProperty('progress');
});
it('validates DTC only product actions against the actual card channel',async()=>{
 const s=session();
 s.read.mockResolvedValueOnce({channel:'retail',products:[{id}]});
 await expect(simulationCard(s,'events','POST',new URLSearchParams(),{id,name:'purchase_cta_click',properties:{product_id:id}},{p_ms:3})).rejects.toMatchObject({status:400});
});

it('preserves an expanded catalog origin and rejects ambiguous or incomplete Quikr links',()=>{
 const candidate_id='11111111-1111-4111-8111-111111111111';
 expect(cardEvent('quikr_open',{entry:'expanded_catalog',candidate_id,parent_search_id:id})).toEqual({
  source:'registered_card',entry:'expanded_catalog',candidate_id,parent_search_id:id
 });
 expect(()=>cardEvent('quikr_open',{search_id:id,parent_search_id:id,candidate_id})).toThrow();
 expect(()=>cardEvent('quikr_open',{entry:'search_result',candidate_id})).toThrow();
 expect(()=>cardEvent('quikr_open',{search_id:'bad',candidate_id})).toThrow();
});
