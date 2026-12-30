import {it,expect,vi,afterEach} from 'vitest';
import {startConsent,finishConsent,adsSelection} from '../../src/api/amazon-ads-consent.js';
import {attributionAction,pollAttribution} from '../../src/services/amazon-attribution-sync.js';
import {outboundResolver} from '../../src/api/card-outbound.js';
const {db,vault}=vi.hoisted(()=>({db:vi.fn(),vault:new Map<string,string>()}));
vi.mock('../../src/clients/supabase.client.js',()=>({getSupabase:db}));
vi.mock('../../src/clients/secrets.client.js',()=>({
  resolveSecret:(key:string)=>vault.get(key),deleteSecret:(key:string)=>vault.delete(key),
  storeSecret:(key:string,value:string)=>vault.set(key,value)
}));
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.useRealTimers();vault.clear();});
it('activates on profile confirmation alone, polls a later conversion, reconnects and stops',async()=>{
  vi.useFakeTimers({toFake:['Date']});
  vi.setSystemTime(new Date('2026-12-29T10:00:00Z'));
  vi.stubEnv('AMAZON_ADS_CLIENT_ID','client');
  vi.stubEnv('AMAZON_ADS_CLIENT_SECRET','test');
  vi.stubEnv('AMAZON_ATTRIBUTION_PUBLISHER_ID','9');
  vi.stubEnv('AMAZON_ADS_REDIRECT_URI','https://hub.example/api/admin/amazon-attribution/callback');
  const store='https://www.amazon.com/stores/Test/page/EXAMPLE';
  let source:any,report:any;
  const tags=()=>source?.secret_ref&&source.next_poll?[{store,market:source.market,seller:source.seller_id,
    campaign:source.campaign,template:source.tag_template,publisher:source.publisher_id}]:[];
  const q={select:()=>q,eq:()=>q,match:()=>q,order:()=>q,lte:()=>q,limit:()=>({data:[source]}),
    single:()=>({data:source}),maybeSingle:()=>({data:source}),update:(values:any)=>{source={...source,...values};return q;},
    upsert:(values:any)=>{source={...values,id:'fixture'};return q;}};
  const published=vi.fn();
  db.mockReturnValue({from:()=>q,rpc:async(name:string,p:any)=>{
    if(name==='hommio_amazon_auto_tags')return {data:tags()};
    if(name==='hommio_import_amazon_attribution'){published(p);return {data:1};}
    const data=vault.get(p.p_key)??null;
    if(p.p_action==='save')vault.set(p.p_key,p.p_value);
    if(p.p_action==='take')vault.delete(p.p_key);
    return {data};
  }});
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
    if(url.includes('o2/token'))return Response.json({access_token:'mock',refresh_token:'mock'});
    if(url.endsWith('/profiles'))return Response.json([{profileId:33,countryCode:'US',currencyCode:'USD',accountInfo:{type:'seller',id:'SELLER824'}}]);
    if(url.endsWith('/publishers'))return Response.json({publisher:[{id:'9',name:'HOMMIO',macroEnabled:false}]});
    if(url.includes('nonMacroTemplateTag'))return Response.json({advertiserAttributionTagMap:{A:{9:
      '?maas=maas_adg_api_123_static_9_99&ref_=aa_maas&tag=maas&aa_campaignid={campaignId}&aa_adgroupid={adGroupId}&aa_creativeid={creativeId}'}}});
    return Response.json({reports:report?[report]:[]});
  }));
  const owner={customer:42,user:'admin'};
  const headers=new Map();
  const res={getHeader:(key:string)=>headers.get(key),setHeader:(key:string,value:any)=>headers.set(key,value)} as any;
  const req=()=>({headers:{origin:'https://hub.example',cookie:headers.get('Set-Cookie')?.at(-1).split(';')[0]}} as any);
  const confirm=async()=>{
    const {authorizeUrl}=await startConsent(req(),res,owner,'NA');
    await finishConsent(req(),res,owner,new URLSearchParams({state:new URL(authorizeUrl).searchParams.get('state')!,code:'demo'}));
    expect(await adsSelection(req(),res,owner,{action:'confirm',profile:'33'})).toMatchObject({automatic:true,matched:true,days:0});
  };
  await confirm();
  const first=source;
  await confirm();
  expect(source.campaign).toBe(first.campaign);
  expect(vault.has(first.secret_ref)).toBe(false);
  expect(published).not.toHaveBeenCalled();
  const link=()=>outboundResolver({amazonAutoTags:tags()})(store,'banner');
  const params=new URL(link()!).searchParams;
  expect(params.get('aa_adgroupid')).toBe('banner');
  report={date:'20261229',campaignId:params.get('aa_campaignid'),adGroupId:params.get('aa_adgroupid'),attributedSales14d:29.99,attributedPurchases14d:1};
  vi.setSystemTime(new Date(source.next_poll));
  await pollAttribution();
  expect(published).toHaveBeenCalledWith(expect.objectContaining({p_customer:42,p_ref:source.secret_ref,
    p_rows:[expect.objectContaining({sales:'29.99',purchases:1})]}));
  await attributionAction(42,{action:'stop',id:'fixture'});
  expect(link()).toBeNull();
  expect(vault.size).toBe(0);
});
