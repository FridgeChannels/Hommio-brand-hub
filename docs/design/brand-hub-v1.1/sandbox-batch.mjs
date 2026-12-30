import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { runCatalogImport } from '../../../src/services/amazon-catalog.service.ts';

const market = 'ATVPDKIKX0DER';
const account = {
  id:'00000000-0000-4000-8000-000000000001', customer_id:1, seller_id:'SBTEST01', status:'active',
  marketplace_code:'US', marketplace_id:market, marketplace_domain:'amazon.com',
};
const types = [
  ['Blueberry protein bar','PROTEIN_BAR','Snack bars','community-samples/blueberry-bar'],
  ['Brownie energy bar','SNACK_BAR','Snack bars','community-samples/brownie-bar'],
  ['Peanut butter','NUT_BUTTER','Spreads','recipe-ingredients/peanut-butter'],
  ['Rolled oats','BREAKFAST_CEREAL','Cereals','recipe-ingredients/rolled-oats'],
  ['Greek yogurt','YOGURT','Dairy','recipe-ingredients/greek-yogurt'],
  ['Dark chocolate','CHOCOLATE_CANDY','Chocolate','recipe-ingredients/chocolate-bar-pieces'],
];
const asinOf = n=>'B0SB'+String(n).padStart(6,'0');
const scenarios = new Set(['initial','update','denied','timeout','partial']);
function simulatedSeller(mode, stats) {
  // 45 eligible ASINs, one other brand, one unavailable offer and a second SKU for ASIN 1.
  const listings = Array.from({length:48},(_,i)=>{
    const n=i===47 ? 1 : i+1;
    const buyable=n!==47 && !(mode==='update' && n===2);
    const amount=i===47?'15.99':mode==='update'?'11.99':'12.99';
    return {sku:'TEST-'+i,
      offers:i===2?[]:[{marketplaceId:market,offerType:'B2C',price:{amount,currencyCode:'USD'}}],
      fulfillmentAvailability:i===47?[{fulfillmentChannelCode:'AMAZON_NA'}]:
        [{fulfillmentChannelCode:'DEFAULT',quantity:i===2?undefined:i===0?(mode==='update'?7:0):12}],
      summaries:[{asin:asinOf(n),marketplaceId:market,status:[buyable?'BUYABLE':'DISCOVERABLE']}]};
  });
  return async url=>{
    if(url.hostname==='api.amazon.com')return Response.json({access_token:'simulated'});
    const params=url.searchParams;
    if(url.hostname!=='sandbox.sellingpartnerapi-na.amazon.com'||params.get('marketplaceIds')!==market)throw Error('Unexpected scope');
    if(mode==='denied')return new Response(null,{status:403});
    if(url.pathname==='/listings/2021-08-01/items/'+account.seller_id){
      if(params.get('pageSize')!=='1' && params.get('includedData')!=='summaries,offers,fulfillmentAvailability')throw Error('Missing offer fields');
      const start=Number(params.get('pageToken')||0), end=start+Number(params.get('pageSize'));
      stats.pages++;
      if(start && mode==='timeout')throw new DOMException('Timeout','TimeoutError');
      return Response.json({numberOfResults:listings.length,items:listings.slice(start,end),
        pagination:end<listings.length?{nextToken:String(end)}:{}});
    }
    if(url.pathname==='/fba/inventory/v1/summaries' && params.get('sellerSkus')==='TEST-47' && params.get('details')==='true'){
      return Response.json({payload:{inventorySummaries:[{sellerSku:'TEST-47',asin:asinOf(1),inventoryDetails:{fulfillableQuantity:8}}]}});
    }
    if(url.pathname!=='/catalog/2022-04-01/items')throw Error('Unexpected route');
    stats.batches++;
    const items=params.get('identifiers').split(',').map(asin=>{
      const n=Number(asin.slice(4));
      const [label,type,category,image]=types[(n-1)%types.length];
      const title=label+' · '+Math.ceil(n/types.length)*2+' pack'+(mode==='update' && n===1?' (new packaging)':'');
      return {asin,summaries:[{marketplaceId:market,brand:n===46?'OTHER':'VOLTERRA',itemName:title}],
        productTypes:[{marketplaceId:market,productType:type}],
        classifications:[{marketplaceId:market,classifications:[{displayName:category}]}],
        images:n%7===0?[]:[{marketplaceId:market,images:[{variant:'MAIN',link:'https://sandbox.invalid/brand-ui-assets/'+image+'.webp'}]}]};
    });
    if(mode==='partial' && stats.batches===2)items.pop();
    return Response.json({items});
  };
}

const migration=name=>readFile(new URL('../../../supabase/migrations/'+name+'.sql',import.meta.url),'utf8');
export async function createScratchDatabase(){
  const pg=new PGlite();
  const base=await migration('20261201120000_hommio_brand_console');
  const features=await migration('20261201260000_hommio_feature_fields');
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create table customer(id bigint primary key);
    insert into customer values(1);
    create table reorder_selling_account(id uuid, customer_id bigint, seller_id text, status text,
      marketplace_code text, marketplace_id text, marketplace_domain text, primary key(id,customer_id));
    insert into reorder_selling_account values('${account.id}',1,'SBTEST01','active','US','${market}','amazon.com');
    ${base.match(/create table if not exists public\.hommio_product \([^;]+;/i)[0]}
    ${features.match(/alter table public\.hommio_product\s+[^;]+;/i)[0]}
    ${await migration('20261202230200_hommio_catalog_source_fields')}
    ${await migration('20261203100259_hommio_amazon_catalog')}
    ${await migration('20261229180000_amazon_stock')}
  `);
  return pg;
}

export function createBatch(db){
  db.exec('CREATE TABLE IF NOT EXISTS sandbox_batch(scope TEXT PRIMARY KEY, snapshot TEXT NOT NULL)');
  const get=db.prepare('SELECT snapshot FROM sandbox_batch WHERE scope=?');
  const save=db.prepare('INSERT OR REPLACE INTO sandbox_batch(scope,snapshot) VALUES (?,?)');
  const pending=new Set();
  let scratch;
  function status(scope){
    const stored=get.get(scope);
    return stored?JSON.parse(stored.snapshot):{rows:[],banner:null,quikr:null};
  }
  function idle(scope){
    if(pending.has(scope))throw Error('Sandbox import in progress.');
  }
  function pick(scope,target,id){
    idle(scope);
    const state=status(scope);
    if(!['banner','quikr'].includes(target)||!state.rows.some(r=>r.id===id && r.status==='active'))throw Error('Unavailable sample.');
    state[target]=id;
    save.run(scope,JSON.stringify(state));
  }
  async function run(scope,mode){
    idle(scope);
    if(!scenarios.has(mode))throw Error('Unknown scenario.');
    pending.add(scope);
    try {
      const state=status(scope);
      const stats={pages:0,batches:0};
      const started=new Date().toISOString();
      const publish=async(name,p)=>{
        if(name!=='hommio_save_amazon_catalog')throw Error('Unexpected operation');
        scratch??=createScratchDatabase();
        const pg=await scratch;
        // Each transaction sees exactly one local snapshot. Never use the live Supabase client.
        return pg.transaction(async tx=>{
          await tx.exec('truncate hommio_product,hommio_amazon_catalog_sync');
          await tx.query('insert into hommio_product select * from jsonb_populate_recordset(null::hommio_product,$1::jsonb)',[JSON.stringify(state.rows)]);
          const result=await tx.query('select hommio_save_amazon_catalog($1,$2,$3,$4,$5,$6,$7,$8::jsonb) as result',
            [p.p_customer,p.p_account,p.p_seller,p.p_marketplace,p.p_domain,p.p_marketplace_code,p.p_started_at,JSON.stringify(p.p_products)]);
          state.rows=(await tx.query('select * from hommio_product order by asin')).rows;
          return {data:result.rows[0].result,error:null};
        });
      };
      const result=await runCatalogImport(account,{brand:'VOLTERRA',clientId:'test',clientSecret:'test',refreshToken:'test'},
        started,publish,simulatedSeller(mode,stats));
      for(const key of ['banner','quikr']){
        if(!state.rows.some(r=>r.id===state[key]&&r.status==='active'))state[key]=null;
      }
      state.stats={...stats,...result,started,mode};
      save.run(scope,JSON.stringify(state));
      return state.stats;
    } finally {pending.delete(scope);}
  }
  return {status,run,pick,reset(scope){idle(scope);db.prepare('DELETE FROM sandbox_batch WHERE scope=?').run(scope);}};
}
