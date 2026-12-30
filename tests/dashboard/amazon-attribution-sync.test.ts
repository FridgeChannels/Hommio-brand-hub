import {it,expect,vi,afterEach} from 'vitest';
import {attributionAction,pollAttribution,startAttributionSync} from '../../src/services/amazon-attribution-sync.js';
import {adminAttribution} from '../../src/api/admin-amazon-attribution.js';
const {db,current,secret,save,remove}=vi.hoisted(()=>({db:vi.fn(),current:vi.fn(),secret:vi.fn(),save:vi.fn(),remove:vi.fn()}));
vi.mock('../../src/clients/supabase.client.js',()=>({getSupabase:db}));
vi.mock('../../src/lib/auth/getCurrentCustomer.js',()=>({getCurrentCustomer:current}));
vi.mock('../../src/clients/secrets.client.js',()=>({resolveSecret:secret,storeSecret:save,deleteSecret:remove}));
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.clearAllMocks();});
it('scans on startup, claims once across instances and advances six hours, including the thirty-day lookback',async()=>{
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-29T12:00:00Z'));
  const source={id:'1',customer_id:42,market:'US',campaign:'HOMMIO',secret_ref:'ref',next_poll:'2026-12-29T11:00:00Z'};
  const rpc=vi.fn().mockResolvedValue({data:1});
  let claimed=false;
  const q={select:()=>q,lte:()=>q,order:()=>q,eq:()=>q,update:vi.fn(()=>q),limit:()=>({data:[source]}),
    maybeSingle:()=>{const data=claimed?null:{id:'1'};claimed=true;return {data};}};
  db.mockReturnValue({from:()=>q,rpc});
  secret.mockResolvedValue(JSON.stringify({profile:'123',clientId:'id',clientSecret:'hidden',refreshToken:'test'}));
  const fetcher=vi.fn(async(url,init)=>{
    if(url.includes('auth/o2'))return Response.json({access_token:'test'});
    if(url.includes('profiles'))return Response.json([{profileId:123,countryCode:'US',currencyCode:'USD'}]);
    expect(JSON.parse(init.body)).toMatchObject({startDate:'20261130',endDate:'20261229',groupBy:'ADGROUP'});
    return Response.json({reports:[{date:'20261228',campaignId:'HOMMIO',adGroupId:'quikr',attributedSales14d:10,attributedPurchases14d:1},
      {campaignId:'Other',attributedSales14d:999}]});
  });
  vi.stubGlobal('fetch',fetcher);
  const stop=startAttributionSync();
  try{
    await vi.advanceTimersByTimeAsync(2);
    await pollAttribution();
    expect(q.update).toHaveBeenCalledWith({next_poll:'2026-12-29T18:00:00.000Z'});
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][1]).toMatchObject({p_customer:42,p_ref:'ref',p_origin:'api',p_rows:[{sales:'10',purchases:1}]});
    expect(JSON.stringify(rpc.mock.calls)).not.toContain('hidden');
  }finally{stop();}
});
it('denies logged out, DTC-only, member and cross-site uploads before accessing data',async()=>{
  for(const [customer,status] of [[null,401],[{status:1,product_line:'dtc'},403],[{status:3,product_line:'both'},403],[{status:1,product_line:'both'},403]]){
    current.mockResolvedValue(customer?{customer}:null);
    const response={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
    await adminAttribution({method:'POST',headers:{'sec-fetch-site':'cross-site','content-type':'application/json'}} as any,response as any);
    expect(response.writeHead.mock.calls[0][0]).toBe(status);
    expect(db).not.toHaveBeenCalled();
  }
});
it('verifies the Ads profile before saving, scopes the report, then disconnects without deleting revenue',async()=>{
  const rpc=vi.fn().mockResolvedValue({data:1});
  let source:any;
  const q={match:()=>q,eq:()=>q,select:()=>q,maybeSingle:()=>({data:null}),
    single:()=>({data:source}),update:vi.fn(()=>q),upsert:(payload:any)=>{source={...payload,id:'abc'};return q;}};
  db.mockReturnValue({from:()=>q,rpc});
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-12-29T12:00:00Z'));
  let countryCode='UK';
  vi.stubGlobal('fetch',vi.fn(async url=>{
    if(url.includes('auth/o2'))return Response.json({access_token:'fixture'});
    if(url.endsWith('/v2/profiles'))return Response.json([{profileId:123,countryCode,currencyCode:'USD'}]);
    return Response.json({reports:[{campaignId:'HOMMIO',adGroupId:'banner',date:new Date().toISOString().slice(0,10),
      attributedSales14d:20,attributedPurchases14d:1}]});
  }));
  const body={action:'connect',market:'US',campaign:'HOMMIO',profile:'123',clientId:'app',clientSecret:'hidden',refreshToken:'mock'};
  await expect(attributionAction(42,body)).rejects.toThrow(/profile/);
  expect(save).not.toHaveBeenCalled();
  countryCode='US';
  expect(await attributionAction(42,body)).toEqual({days:1,rows:1});
  expect(save).toHaveBeenCalledOnce();
  expect(source.customer_id).toBe(42);
  expect(source.clientSecret).toBeUndefined();
  expect(rpc.mock.calls[0][1].p_ref).toBe(source.secret_ref);
  await attributionAction(42,{action:'stop',id:'abc'});
  expect(remove).toHaveBeenCalledWith(source.secret_ref);
  expect(q.update).toHaveBeenCalledWith({next_poll:null,secret_ref:null,last_error:null});
  expect(rpc).toHaveBeenCalledOnce();
});
