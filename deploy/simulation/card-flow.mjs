// Catalog reads carry no shopper credentials. Account and intent requests use a scoped feature transport.
// All household writes require a current visit and are committed by the simulation RPC.
import {randomUUID} from 'node:crypto';
import {registeredEvents, registeredEventProperties, validKitchenBatch} from '../../src/api/card-input.ts';
import {matchQuikrGuide, containsPrivateQuikrDetails} from '../../src/hommio/quikr-interpret.ts';
import {renderGuide} from '../../src/hommio/quikr-guide.ts';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const observation = Object.freeze({enabled:true,browserScope:'simulation'});
function fail(status, message) {
  throw Object.assign(new Error(message), {status});
}
function check(condition) {
  if (!condition) fail(400, 'Invalid card request.');
}
function active(result) {
  if (!result) fail(403, 'Simulation access is off or this visit has expired.');
  return result;
}
export function cardEvent(name, properties) {
  check(registeredEvents.includes(name));
  const fields = registeredEventProperties(properties);
  if (name === 'quikr_open') {
    delete fields.query;
    const {entry,search_id:search,parent_search_id:parent}=properties??{};
    if (['shortcut','expanded_catalog','unlinked_result'].includes(entry)) fields.entry=entry;
    if (search!==undefined) {
      check(typeof search==='string' && uuid.test(search) && parent===undefined && !fields.entry && fields.candidate_id);
      fields.search_id=search.toLowerCase();
      if(entry==='search_result')fields.entry=entry;
    } else {
      check(entry!=='search_result');
      if(parent!==undefined){
        check(typeof parent==='string' && uuid.test(parent) && entry==='expanded_catalog' && uuid.test(fields.candidate_id));
        fields.parent_search_id=parent.toLowerCase();
      }
    }
  }
  if (['product_impression','purchase_cta_click'].includes(name)) check(uuid.test(fields.product_id));
  return fields;
}

function identity({sn, brand, channel, appearance, outboundPolicy}) {
  return {sn, brand, channel, appearance, outboundPolicy};
}

function current(ticket,state) {
  return !ticket.expiresAt || !state.asOf || Date.parse(ticket.expiresAt)>Date.parse(state.asOf);
}
function wallet(page,state) {
  // Issued codes, balances and assignment IDs on this SN belong to the ordinary household.
  const tickets = Object.values(state.tickets ?? {});
  const coupons = tickets.map(ticket => ({
    id:ticket.id, title:ticket.title, expiresAt:ticket.expiresAt,
    ...(current(ticket,state)?{state:'ready',code:'SIM-'+ticket.id.slice(0,8)}:{state:'expired'})
  }));
  const offers = page.offers.filter(offer=>!state.tickets?.[offer.id] && current(offer,state));
  return {...identity(page), points:page.points===null?null:state.points, coupons, offers,
    ...(page.loyalty && {loyalty:{provider:'toki',state:'guest'}})};
}

async function guide(read,sn,text) {
  check(typeof text === 'string' && text.trim() && text.length<=500);
  const [home,menu]=await Promise.all([read(''),read('/quikr?view=menu')]);
  const entries = [
    ...home.products.map(p=>({id:'product:'+p.id,source:'product',title:p.title,url:p.url??'',details:[]})),
    ...menu.shortcuts.filter(s=>['coupons','products'].includes(s.id)).map(s=>({
      id:'shortcut:'+s.id,source:'link',title:s.label,details:[],
      url:'/p/'+sn+(s.id==='coupons'?'/coupons':'/quikr')
    }))
  ];
  return matchQuikrGuide(renderGuide(home.channel,entries), entries, text.trim());
}

export async function simulationCard({read,rpc,visit,features},area,method,params,input,clock) {
  const sn=visit.p_sn;
  const get=method==='GET';
  const post=method==='POST';
  const view=params.get('view');
  const state=async()=>active(await rpc('state',visit));
  const record=async(operation,id,name,data)=> {
    check(uuid.test(id) && Number.isSafeInteger(clock?.p_ms) && clock.p_ms>=0);
    return active(await rpc(operation,{...visit,...clock,p_id:id,p_name:name,p_data:data}));
  };
  // The transaction that accepts each write also checks the current generation.
  if (post && (area==='events'||area==='observation')) {
    const {id,name,properties}=input;
    check(typeof name==='string' && /^[a-z_]{1,80}$/.test(name));
    if(area==='observation'){
      check(Number.isFinite(Date.parse(input.time)) && properties && typeof properties==='object');
      return record('event',id,'observation.'+name,properties);
    }
    const fields=cardEvent(name,properties);
    if(name==='product_impression'||name==='purchase_cta_click'){
      active(await rpc('hommio_sim_allowed',visit));
      const home=await read('');
      check(home.channel==='dtc');
      if(name==='product_impression')check(home.products.some(p=>p.id===fields.product_id));
    }
    return record('event',id,'events.'+name,fields);
  }
  if(get && area==='home'){
    const household=await state();
    const home=await read('');
    return {...identity(home),products:home.products,banners:home.banners,storefront:home.storefront,
      initialHeroImage:home.initialHeroImage,hasReadyCoupon:Object.values(household.tickets??{}).some(t=>current(t,household))};
  }
  active(await rpc('hommio_sim_allowed',visit));
  if(features && ((get && ['me','connect','earn-actions'].includes(area)) ||
     (post && ['disconnect','quikr/intent'].includes(area))))return features();
  if(get && area==='observation')return observation;
  if(get && area==='product'){
    const product=params.get('productId');
    check(uuid.test(product));
    return read('/product?productId='+product+(view==='destination'?'&view=destination':''));
  }
  if(post && area==='purchase-intent'){
    check(uuid.test(input.productId));
    return {}; // Guests have no linked purchase token.
  }
  if(area==='shopping' && (get||post)){
    if(post)check(input.action==='batch' && validKitchenBatch(input,true) && Number.isSafeInteger(clock?.p_ms) && clock.p_ms>=0);
    // A failed catalog read must not turn a successful commit into a failed submission.
    const page=await read('/shopping');
    const list=active(await rpc('hommio_sim_shopping',{...visit,p_ms:0,...clock,
      p_operation:post?input.operationId:null,p_body:post?input:null}));
    return {...identity(page),...list,recipes:page.recipes,recipeListPortions:true,recommendations:[]};
  }
  if(post && area==='recipe-read'){
    check(uuid.test(input.recipeId));
    const page=await read('/shopping');
    check(page.channel==='dtc' && page.recipes?.some(recipe=>recipe.id===input.recipeId));
    if(!input.attempt){
      const attempt=randomUUID();
      await record('event',attempt,'operation.recipe_attempt',{recipe_id:input.recipeId});
      return {attempt};
    }
    check(uuid.test(input.attempt));
    return record('apply',input.attempt,'recipe.read',{recipeId:input.recipeId,completed:true});
  }
  if(area==='community' && (get||post)){
    const page=await read('/community');
    if(post){
      check(typeof input.saved==='boolean' && uuid.test(input.postId) && page.posts.some(p=>p.id===input.postId));
      return record('apply',input.operationId??randomUUID(),'community.save',{postId:input.postId,saved:input.saved});
    }
    const household=await state();
    return {...identity(page),bookmarkOperationIds:true,
      posts:page.posts.map(p=>({...p,saved:!!household.saved[p.id]}))};
  }
  if(area==='quikr'){
    if(get && ['voice','original'].includes(view))return {enabled:false};
    if(post && view==='conversation' && ['open','close'].includes(input.step))return {state:'unavailable'};
    if(get && view==='menu')return read('/quikr?view=menu');
    if(get && !view)return read('/quikr');
    if(post && !view){
      const result=await guide(read,sn,input.text);
      const searchId=randomUUID();
      await record('event',searchId,'events.quikr_search',{
        query:containsPrivateQuikrDetails(input.text)?'[private details omitted]':input.text.trim(),
        outcome:result.found?'hit':'none',result_ids:result.results.map(r=>r.id)
      });
      return {...result,searchId};
    }
  }

  if(get && area==='records'){
    const [page,household]=await Promise.all([read('/records'),state()]);
    return wallet(page,household);
  }
  if(get && area==='earn-actions'){
    const page=await read('/earn-actions');
    // Only legacy offline callers without a feature transport reach this path.
    // Do not expose an ordinary shopper's progress as simulated achievement.
    return {provider:page.provider,state:page.state,tasks:page.tasks.map(({key,points,target,unit})=>({
      key,points,target,unit,state:key==='purchase_completed'?'needs_account':'syncing'
    }))};
  }
  if(get && area==='earn-surveys'){
    const [page,household]=await Promise.all([read('/earn-surveys'),state()]);
    return {surveys:page.surveys.filter(s=>!household.surveys[s.id])};
  }
  const surveyId=area.match(/^earn-surveys\/([\da-f-]{36})$/i)?.[1];
  if(post && surveyId){
    const page=await read('/earn-surveys');
    const survey=page.surveys.find(s=>s.id===surveyId && !s.requiresLogin);
    check(survey && (!survey.formVersion || input.formVersion===survey.formVersion) && Array.isArray(input.answers));
    const result=await record('apply',input.operationId,'survey.submit',{surveyId,answers:input.answers,points:survey.points});
    return {state:'completed',points:result.points};
  }
  const offerId=area.match(/^coupons\/([\da-f-]{36})\/claim$/i)?.[1];
  if(post && offerId){
    const page=await read('/records');
    const offer=page.offers.find(o=>o.id===offerId && o.available);
    check(offer && !page.loyalty && page.points!==null);
    await record('apply',offerId,'coupon.claim',{id:offerId,title:offer.title,threshold:offer.threshold,expiresAt:offer.expiresAt});
    return {claimed:true};
  }
  fail(403,'External actions are unavailable in simulation.');
}
