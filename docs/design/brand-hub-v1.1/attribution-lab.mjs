import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import {forYouData} from '../../../src/api/for-you-data.ts';
import {outboundResolver} from '../../../src/api/card-outbound.ts';
import { automaticAttribution, adsReport, uploadedReport, reportScope, importArgs, ReportError } from '../../../src/services/amazon-attribution.ts';
import time from '../../../src/lib/workspace-time.cjs';

const migration=name=>readFile(new URL('../../../supabase/migrations/'+name+'.sql',import.meta.url),'utf8');
export async function createAttributionLab(){
  const db=new PGlite();
  const facts=await migration('20261201240000_hommio_dashboard_facts');
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table customer(id bigint generated always as identity primary key, scope text unique);
    ${facts.match(/create table if not exists public\.hommio_attribution_report [^;]+;/i)[0]}
    ${await migration('20261201250000_hommio_attribution_report_sample')}
    ${await migration('20261229183000_amazon_attribution')}
    create table reorder_selling_account(customer_id bigint,seller_id text,marketplace_code text,status text,storefront_url text,unique(customer_id,seller_id));
    create table hommio_channel_content(customer_id bigint,channel text,storefront_origin text,storefront_shop_domain text);
    create table hommio_tracking(customer_id bigint,channel text,tag text);
    create table customer_shopify_config(customer_id bigint,shop_domain text,status text);
    create function hommio_brand_appearance(bigint) returns jsonb language sql as $$select null::jsonb$$;
    create function hommio_amazon_catalog_offers(bigint) returns jsonb language sql as $$
      select jsonb_build_object('https://www.amazon.com/dp/B0SB000001?smid=SBTEST01',true)
    $$;
    ${await migration('20261230095500_amazon_auto_tags')}
  `);
  async function reports(key){
    const {rows}=await db.query(`select source,period_start::text as start,period_end::text as "end",
      currency,attributed_revenue::float8 as revenue,attributed_orders as orders
      from hommio_attribution_report join customer on customer.id=customer_id
      where scope=$1 and channel='amazon' and not sample order by period_start`,[key]);
    return rows;
  }
  async function journey(key){
    const customer=(await db.query('insert into customer(scope) values($1) on conflict(scope) do update set scope=excluded.scope returning id',[key])).rows[0].id;
    const auth={profile:'123',clientId:'demo',clientSecret:'demo',refreshToken:'demo'};
    const now=new Date(),clicks=[];
    const transport=async(url,init)=>{
      if(url==='https://api.amazon.com/auth/o2/token')return Response.json({access_token:'demo'});
      if(url.endsWith('/v2/profiles'))return Response.json([{profileId:123,countryCode:'US',currencyCode:'USD',accountInfo:{id:'SBTEST01',type:'seller'}}]);
      if(init.headers['Amazon-Advertising-API-Scope']!=='123')throw Error('Wrong profile');
      if(url.endsWith('/attribution/publishers'))return Response.json({publisher:[{name:'HOMMIO',macroEnabled:false,id:'9'}]});
      if(url.endsWith('/attribution/tags/nonMacroTemplateTag?publisherIds=9'))
        return Response.json({advertiserAttributionTagMap:{demo:{9:'?maas=maas_adg_api_demo_static_9_99&ref_=aa_maas&tag=maas&aa_campaignid={campaignId}&aa_adgroupid={adGroupId}&aa_creativeid={creativeId}'}}});
      if(!url.endsWith('/attribution/report'))throw Error('Unexpected request');
      const {cursorId}=JSON.parse(init.body);
      // Only three of the five simulated visits result in a purchase.
      const conversions=clicks.map((click,i)=>({campaignId:click.campaign,adGroupId:click.group,
        date:time.day(now),attributedSales14d:i<3?29.99:0,attributedPurchases14d:i<3?1:0}));
      return Response.json({reports:cursorId?conversions.slice(2):conversions.slice(0,2),cursorId:cursorId?null:'second'});
    };
    const tag=await automaticAttribution(customer,'US',auth,transport);
    await db.query("insert into reorder_selling_account values($1,'SBTEST01','US','active','https://www.amazon.com/stores/DEMO') on conflict do nothing",[customer]);
    await db.query(`insert into hommio_amazon_ads_source(customer_id,market,campaign,profile,secret_ref,next_poll,seller_id,publisher_id,tag_template)
      values($1,'US',$2,'123','fixture',now(),$3,$4,$5)
      on conflict(customer_id,market,campaign) do update set next_poll=now(),tag_template=excluded.tag_template`,
      [customer,tag.campaign,tag.seller,tag.publisher,tag.template]);
    const presentation=(await db.query("select hommio_for_you_presentation($1,'amazon') page",[customer])).rows[0].page;
    const url=Object.keys(presentation.amazonOffers)[0];
    const page=forYouData({channel:'amazon',brand:'Test',products:[{url}],banners:[{url}]},presentation);
    const resolve=outboundResolver({...presentation,amazonOffers:new Map(Object.entries(presentation.amazonOffers))});
    const destinations=[page.banners[0].url,page.products[0].url,...['quikr','community','shopping_list'].map(source=>resolve(url,source))];
    for(const destination of destinations){
      const params=new URL(destination).searchParams;
      if(params.get('maas')!=='maas_adg_api_demo_static_9_99'||params.get('smid')!=='SBTEST01'||!params.get('aa_creativeid'))throw Error('Missing tag');
      clicks.push({campaign:params.get('aa_campaignid'),group:params.get('aa_adgroupid'),creative:params.get('aa_creativeid')});
    }
    const scope=reportScope(tag);
    const rows=await adsReport(scope,auth,transport,now);
    const args=importArgs(customer,scope,'api',now.toISOString(),rows,'fixture');
    const days=await publish(args);
    return {days,rows:rows.length,clicks:clicks.length,groups:clicks.map(c=>c.group),campaign:tag.campaign};
  }
  async function publish(args){
    const result=await db.query('select hommio_import_amazon_attribution($1,$2,$3,$4,$5,$6,$7::jsonb,$8) as days',
      Object.values(args).map(v=>Array.isArray(v)?JSON.stringify(v):v));
    return result.rows[0].days;
  }
  // Lives as long as this in-memory report database. No credentials leave the lab.
  const connections=new Map();
  const sources=key=>[...(connections.get(key)?.values()||[])];
  async function run(key,body){
    if(body.action==='profiles')return {profiles:[{id:'123',market:'US',name:'VOLTERRA US · SBTEST01'}]};
    if(body.action==='campaigns')return {campaigns:['HOMMIO']};
    if(body.action==='cancel')return {};
    if(body.action==='confirm'||((body.action==='sync'||body.action==='stop')&&body.id)){
      const records=connections.get(key)||new Map();
      const current=records.get(body.id);
      if(body.action!=='confirm'&&!current?.next_poll)throw new ReportError('Connect the Ads account first.');
      if(body.action==='stop'){
        current.next_poll=null;
        if(current.seller_id)await db.query('update hommio_amazon_ads_source set next_poll=null where customer_id=(select id from customer where scope=$1) and campaign=$2',[key,current.campaign]);
        return {stopped:true};
      }
      if(body.action==='confirm'&&body.profile!=='123')throw new ReportError('Choose the US seller account.');
      const campaign=current?(current.seller_id?null:current.campaign):body.campaign;
      const result=campaign?await run(key,{action:'sync',market:'US',campaign}):await journey(key);
      const id=campaign?'campaign:'+campaign:'seller:SBTEST01';
      records.set(id,{id,market:'US',profile:'123',campaign:campaign||result.campaign,
        seller_id:campaign?null:'SBTEST01',matched:!campaign,last_success:new Date().toISOString(),next_poll:true});
      connections.set(key,records);
      return result;
    }
    if(body.action==='journey')return journey(key);
    const scope=reportScope(body);
    const now=new Date(),today=time.day(now);
    const transport=async(url,init)=>{
      if(url==='https://api.amazon.com/auth/o2/token')return Response.json({access_token:'demo'});
      if(url.endsWith('/v2/profiles'))return Response.json([{profileId:123,countryCode:scope.market,currencyCode:scope.currency}]);
      const {cursorId,groupBy,metrics}=JSON.parse(init.body);
      if(!url.endsWith('/attribution/report')||groupBy!=='ADGROUP'||metrics!=='attributedSales14d,attributedPurchases14d'||
        init.headers['Amazon-Advertising-API-Scope']!=='123')throw Error('Unexpected Ads request');
      if(cursorId && body.action==='fail')return new Response(null,{status:503});
      return Response.json({cursorId:cursorId?null:'page-2',reports:[{campaignId:scope.campaign,
        adGroupId:cursorId?'For You':'Banner',date:today.replaceAll('-',''),
        attributedSales14d:cursorId?29.99:59.98,attributedPurchases14d:cursorId?1:2}]});
    };
    if(!['import','sync','fail'].includes(body.action))throw new ReportError('Unknown sandbox action.');
    const manual=body.action==='import';
    const rows=manual?await uploadedReport(scope,body):await adsReport(scope,
      {profile:'123',clientId:'demo',clientSecret:'demo',refreshToken:'demo'},transport,now);
    const customer=(await db.query('insert into customer(scope) values($1) on conflict(scope) do update set scope=excluded.scope returning id',[key])).rows[0].id;
    const args=importArgs(customer,scope,manual?(body.xlsx?'xlsx':'csv'):'api',now.toISOString(),rows);
    return {days:await publish(args),rows:rows.length};
  }
  async function databaseRows(key,customer){
    return (await db.query(`select r.id,channel,source,currency,attributed_revenue,attributed_orders,imported_at,sample, $2::int as customer_id, period_start::text as period_start,
      period_end::text as period_end from hommio_attribution_report r join customer c on c.id=r.customer_id
      where c.scope=$1 order by r.period_start`,[key,customer])).rows;
  }
  return {run,reports,sources,databaseRows,get today(){return time.day(new Date());},close:()=>db.close()};
}
