import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import sharp from 'sharp';
import { handleBrandIdentity } from '../../src/api/brand-identity.js';

const mocks = vi.hoisted(() => ({ context: vi.fn(), database: vi.fn(), upload: vi.fn() }));
vi.mock('../../src/api/tenant-context.js', () => ({ getRequestBrandInfoContext: mocks.context }));
vi.mock('../../src/clients/supabase.client.js', () => ({ getSupabase: mocks.database }));
vi.mock('../../src/brand-collect/lib/storage.js', () => ({ uploadImage: mocks.upload }));

const brand = {brandName:'First Brand',brandLogo:'https://images.test/logo.png',brandWordmarkUrl:'https://images.test/wordmark.png',brandWebsite:'https://shop.test/',primaryColor:'#123456',secondaryColor:'#AABBCC'};
const stored = {brand_name:'First Brand',brand_logo_url:brand.brandLogo,brand_wordmark_url:brand.brandWordmarkUrl,website_url:brand.brandWebsite,primary_color:'#123456',secondary_color:'#AABBCC'};
const rpc=vi.fn(), upsert=vi.fn();
async function invoke(method: string, payload = {}, logoSample = false) {
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]),{method}) as unknown as IncomingMessage;
  const res={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
  await handleBrandIdentity(req,res as unknown as ServerResponse,logoSample);
  return {status:res.writeHead.mock.calls[0][0],headers:res.writeHead.mock.calls[0][1],body:res.end.mock.calls[0][0]};
}
async function run(method: string, payload = {}) {
  const {status,body}=await invoke(method,payload);
  return {status,body:JSON.parse(body)};
}
beforeEach(()=> {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue({customerId:826,status:1});
  mocks.database.mockReturnValue({rpc,from:(table: string)=>{expect(table).toBe('hommio_brand_setting');return {upsert}}});
  rpc.mockResolvedValue({data:null,error:null});
  upsert.mockResolvedValue({error:null});
});
afterEach(()=> {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it('saves all six fields for the authenticated brand without existing cards, and clears its logos',async()=>{
  expect(await run('POST',{...brand,customerId:99})).toMatchObject({status:200});
  expect(upsert).toHaveBeenCalledWith({...stored,customer_id:826},{onConflict:'customer_id'});
  expect((await run('POST',{...brand,brandWordmarkUrl:'',brandLogo:''})).status).toBe(200);
  expect(upsert.mock.lastCall?.[0]).toMatchObject({brand_logo_url:null,brand_wordmark_url:null});
});
it('reads the same scoped presentation used by the live card and preview',async()=>{
  rpc.mockResolvedValue({data:{name:brand.brandName,logoUrl:brand.brandLogo,wordmarkUrl:brand.brandWordmarkUrl,websiteUrl:brand.brandWebsite,primaryColor:brand.primaryColor,secondaryColor:brand.secondaryColor},error:null});
  expect((await run('GET')).body.brand).toEqual({...brand,website:brand.brandWebsite,brandWebsite:undefined});
  expect(rpc).toHaveBeenCalledWith('hommio_brand_appearance',{p_customer:826});
});
it('provides workspace branding and theme to a bound read-only member',async()=>{
  mocks.context.mockResolvedValue({customerId:826,status:4});
  rpc.mockResolvedValue({data:{name:brand.brandName,logoUrl:brand.brandLogo,wordmarkUrl:brand.brandWordmarkUrl,websiteUrl:brand.brandWebsite,
    primaryColor:brand.primaryColor,secondaryColor:brand.secondaryColor},error:null});
  expect(await run('GET')).toEqual({status:200,body:{brand:{brandName:brand.brandName,brandLogo:brand.brandLogo,
    primaryColor:brand.primaryColor,secondaryColor:brand.secondaryColor},canSave:false}});
  expect(rpc).toHaveBeenCalledWith('hommio_brand_appearance',{p_customer:826});
  expect((await invoke('GET',{},true)).status).toBe(403);
  expect((await run('POST',brand)).status).toBe(403);
  expect(upsert).not.toHaveBeenCalled();
});
it('makes a bounded same-origin sample of the authenticated brand’s managed logo',async()=>{
  vi.stubEnv('S3_BUCKET','qa-image-bucket');
  vi.stubEnv('AWS_DEFAULT_REGION','us-east-1');
  vi.stubEnv('S3_KEY_PREFIX','brand-colors');
  vi.stubEnv('S3_CUSTOM_DOMAIN','');
  const logoUrl='https://qa-image-bucket.s3.us-east-1.amazonaws.com/brand-colors/logos/391a00c9-74f4-4e32-82f2-af7b88ca9ec4.png';
  const png=await sharp({create:{width:320,height:80,channels:3,background:'#202020'}}).png().toBuffer();
  const fetchLogo=vi.fn(async()=>new Response(Uint8Array.from(png),{headers:{'Content-Length':String(png.length)}}));
  vi.stubGlobal('fetch',fetchLogo);
  rpc.mockResolvedValue({data:{logoUrl},error:null});
  const result=await invoke('GET',{url:'https://other.test/logo.png',customerId:99},true);
  expect(result.status).toBe(200);
  expect(result.headers).toMatchObject({'Content-Type':'image/png'});
  expect(await sharp(result.body).metadata()).toMatchObject({width:160,height:40,format:'png'});
  expect(rpc).toHaveBeenCalledWith('hommio_brand_appearance',{p_customer:826});
  expect(fetchLogo).toHaveBeenCalledWith(logoUrl,expect.objectContaining({redirect:'error'}));
  for(const other of ['https://other.test/brand-colors/logos/391a00c9-74f4-4e32-82f2-af7b88ca9ec4.png',logoUrl.replace('/logos/','/images/'),logoUrl+'?x=1']){
    rpc.mockResolvedValue({data:{logoUrl:other},error:null});
    expect((await invoke('GET',{},true)).status).toBe(404);
  }
  expect(fetchLogo).toHaveBeenCalledTimes(1);
  rpc.mockResolvedValue({data:{logoUrl},error:null});
  fetchLogo.mockResolvedValueOnce(new Response(new Uint8Array(800 * 1024 + 1)));
  expect((await invoke('GET',{},true)).status).toBe(413);
});
it('rejects malformed themes, unsafe images, and unauthorized edits before writes or uploads',async()=>{
  for(const edit of [{brandName:' '},{brandWordmarkUrl:'javascript:alert(1)'},{brandLogo:'data:image/svg+xml;base64,aaaa'},{primaryColor:'#123'},{brandWebsite:'https://pass@x.test'}]){
    expect((await run('POST',{...brand,...edit})).status).toBe(400);
  }
  mocks.context.mockResolvedValue({customerId:826,status:2});
  expect((await run('POST',brand)).status).toBe(403);
  expect(upsert).not.toHaveBeenCalled();
  expect(mocks.upload).not.toHaveBeenCalled();
});
