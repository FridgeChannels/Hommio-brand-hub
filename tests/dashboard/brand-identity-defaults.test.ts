import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { it, expect, vi, beforeEach } from 'vitest';
import { handleBrandIdentity } from '../../src/api/brand-identity.js';

const mocks = vi.hoisted(() => ({ context: vi.fn(), database: vi.fn(), upload: vi.fn() }));
vi.mock('../../src/api/tenant-context.js', () => ({ getRequestBrandInfoContext: mocks.context }));
vi.mock('../../src/clients/supabase.client.js', () => ({ getSupabase: mocks.database }));
vi.mock('../../src/brand-collect/lib/storage.js', () => ({ uploadImage: mocks.upload }));

const brand = {brandName:'First Brand',brandLogo:'https://images.test/logo.png',brandWordmarkUrl:'https://images.test/wordmark.png',brandWebsite:'https://shop.test/',primaryColor:'#123456',secondaryColor:'#AABBCC'};
const stored = {brand_name:'First Brand',brand_logo_url:brand.brandLogo,brand_wordmark_url:brand.brandWordmarkUrl,website_url:brand.brandWebsite,primary_color:'#123456',secondary_color:'#AABBCC'};
const rpc=vi.fn(), upsert=vi.fn();
async function run(method: string, payload = {}) {
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]),{method}) as unknown as IncomingMessage;
  const res={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
  await handleBrandIdentity(req,res as unknown as ServerResponse);
  return {status:res.writeHead.mock.calls[0][0],body:JSON.parse(res.end.mock.calls[0][0])};
}
beforeEach(()=> {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue({customerId:826,status:1});
  mocks.database.mockReturnValue({rpc,from:(table: string)=>{expect(table).toBe('hommio_brand_setting');return {upsert}}});
  rpc.mockResolvedValue({data:null,error:null});
  upsert.mockResolvedValue({error:null});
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
it('rejects malformed themes, unsafe images, and unauthorized edits before writes or uploads',async()=>{
  for(const edit of [{brandName:' '},{brandWordmarkUrl:'javascript:alert(1)'},{brandLogo:'data:image/svg+xml;base64,aaaa'},{primaryColor:'#123'},{brandWebsite:'https://pass@x.test'}]){
    expect((await run('POST',{...brand,...edit})).status).toBe(400);
  }
  mocks.context.mockResolvedValue({customerId:826,status:2});
  expect((await run('POST',brand)).status).toBe(403);
  expect(upsert).not.toHaveBeenCalled();
  expect(mocks.upload).not.toHaveBeenCalled();
});
