// Service-role operations only. No operator actions are exposed to brand sessions.
import {readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {getSupabase} from '../src/clients/supabase.client.ts';
import {parseLinks,reviewedUrl} from '../src/services/affiliate.ts';

const {positionals:[action],values:v}=parseArgs({allowPositionals:true,options:{
  ...Object.fromEntries(['brand','market','platform','seller','file','host','partner','dashboard','asin'].map(k=>[k,{type:'string'}])),
  apply:{type:'boolean'}
}});
const customer=Number(v.brand),market=v.market;
const read=async query=>{
  const {data,error}=await query;
  if(error)throw Error(error.message);
  return data;
};
async function main(){
  if(!['list','create','review','publish','pause','end','disable'].includes(action)||!Number.isSafeInteger(customer)||customer<=0)
    throw Error('Usage: node --import tsx scripts/affiliate.mjs list|create|review|publish|pause|end|disable --brand ID [--market US --platform Levanta] [--apply]');
  const db=getSupabase(),programs='hommio_affiliate_partnership';
  const rows=await read(db.from(programs).select('id,platform,market,status,partner_id,verified_at').eq('customer_id',customer));
  if(action==='list')return console.table(rows);
  if(action==='create'){
    const platform=v.platform?.trim();
    if(!platform||platform.length>60||!market||!/^[A-Z]{2}$/.test(market))throw Error('Provide --platform and a two-letter --market.');
    if(rows.some(p=>p.market===market&&p.status!=='ended'))throw Error('A partnership already exists in this market.');
    const record={customer_id:customer,market,platform};
    if(!v.apply)return console.log('Dry run. Add --apply to create internal record.',record);
    return console.table([await read(db.from(programs).insert(record).select('id,market,platform,status').single())]);
  }
  const program=rows.find(p=>p.status!=='ended'&&p.market===market&&p.platform===v.platform);
  if(!program)throw Error('No matching partnership.');
  console.table([{customer,...program}]);
  if(['pause','end'].includes(action)){
    if(!v.apply)return console.log('Dry run. Add --apply to confirm.');
    const status=action==='pause'?'paused':'ended';
    return console.table([await read(db.from(programs).update({status}).eq('id',program.id).eq('status',program.status).select('status').single())]);
  }
  if(!v.seller)throw Error('Specify --seller.');
  const products=[];
  for(let start=0;;start+=500){
    const batch=await read(db.from('hommio_product').select('id,asin,url').eq('customer_id',customer).eq('channel','amazon')
      .eq('status','active').eq('amazon_marketplace',market).eq('amazon_seller_id',v.seller).order('id').range(start,start+499));
    products.push(...batch);
    if(batch.length<500)break;
  }
  if(action==='review'){
    const links=await read(db.rpc('hommio_affiliate_links',{p_customer:customer}));
    const missing=products.filter(p=>!links[p.url]);
    console.log({active:products.length,missing:missing.length});
    return console.table(missing.map(({asin})=>({asin})));
  }
  if(action==='disable'){
    const product=products.find(p=>p.asin===v.asin);
    if(!product)throw Error('Check --asin.');
    if(!v.apply)return console.log('Dry run. Add --apply to disable',product.asin);
    return console.table([await read(db.from('hommio_affiliate_link').delete().eq('partnership_id',program.id)
      .eq('product_id',product.id).select('product_id').single())]);
  }
  if(!v.file||!v.partner?.trim()||!v.host||!v.dashboard)throw Error('Provide --file --partner --host --dashboard.');
  const dashboard=new URL(v.dashboard);
  reviewedUrl(v.dashboard,dashboard.host);
  if(dashboard.search||dashboard.hash)throw Error('Use a stable dashboard URL without session or query information.');
  const links=await parseLinks(await readFile(v.file,'utf8'),v.host);
  const available=new Map(products.map(p=>[p.asin,p]));
  for(const row of links){
    const item=available.get(row.asin);
    if(!item)throw Error('Unknown ASIN for seller: '+row.asin);
    if(/(^|\.)amazon\./.test(v.host)&&new URL(item.url).hostname!==v.host)throw Error('Wrong Amazon market.');
  }
  console.log({seller:v.seller,active:products.length,replacement:links.length,missing:products.length-links.length});
  if(!v.apply)return console.log('Dry run. Verify platform approval, destinations and missing links before --apply.');
  const imported=await read(db.rpc('hommio_affiliate_publish',{p_customer:customer,p_market:market,p_platform:v.platform,
    p_seller:v.seller,p_dashboard:v.dashboard,p_host:v.host,p_partner:v.partner,p_rows:links}));
  console.log({imported});
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
