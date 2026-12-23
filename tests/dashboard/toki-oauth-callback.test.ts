import {it,expect,vi,beforeEach} from 'vitest';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {Readable} from 'node:stream';
import {createHash} from 'node:crypto';
import {handleTokiOAuth} from '../../src/api/toki-oauth.js';
import {TokiCatalogShopError} from '../../src/integrations/toki-client.js';
const mocks=vi.hoisted(()=>({discover:vi.fn(),rpc:vi.fn(), row:vi.fn(), update:vi.fn(), grant:vi.fn(), directory:vi.fn()}));
vi.mock("../../src/services/toki-rewards.js",()=>({fillTokiRewards:mocks.discover}));
vi.mock('../../src/api/tenant-context.js',()=>({assertRequestCanWriteConfig:async()=>{},getRequestCustomerId:async()=>826}));
vi.mock('../../src/repositories/customer-shopify-config.repo.js',()=>({getShopifyConfigByCustomerId:async()=>({shop_domain:'my-test.myshopify.com'})}));
vi.mock('../../src/clients/supabase.client.js',()=>({getSupabase:()=>({rpc:mocks.rpc,from:(table:string)=>{
  const where:Record<string,unknown>={};
  const query={select(){return this},eq(key:string,value:unknown){where[key]=value;return this},maybeSingle:()=>mocks.row(table)};
  return {...query,update(values:unknown){return {...query,maybeSingle:()=>mocks.update(table,values,where),then:(resolve:(value:unknown)=>void)=>resolve(mocks.update(table,values,where))}}};
}})}));
vi.mock('../../src/integrations/toki-program.js',async original=>({...await original<typeof import('../../src/integrations/toki-program.js')>(),exchangeTokiGrant:mocks.grant,readMembershipDirectory:mocks.directory}));
beforeEach(()=>{vi.clearAllMocks()});
function call(url:string,body?:object,cookie=''){
  const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{method:body?'POST':'GET',headers:{cookie,'content-type':'application/json'}});
  const res={getHeader:vi.fn(),setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
  return handleTokiOAuth(req as IncomingMessage,res as unknown as ServerResponse,new URL(url,'https://brandhub.hommio.ai')).then(()=>res);
}
it('binds callback to the initiating browser, exchanges a verified single-use ticket and activates the same shop',async()=>{
  mocks.rpc.mockResolvedValueOnce({data:null,error:null});
  const started=await call('/api/toki/oauth/start',{clientId:'client',clientSecret:'secret',redemptionUrl:'https://brand.example/rewards'});
  const url=new URL(JSON.parse(started.end.mock.calls[0][0]).authorizeUrl);
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  const [begin, ticket]=mocks.rpc.mock.calls[0];
  expect(begin).toBe('hommio_toki_begin_pkce_auth');
  expect(ticket.p_verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(url.searchParams.get('code_challenge')).toBe(createHash('sha256').update(ticket.p_verifier).digest('base64url'));
  expect(url.href).not.toContain(ticket.p_verifier);
  const cookie=started.setHeader.mock.calls.flatMap(x=>x[0]==='Set-Cookie'?x[1]:[])[0].split(';')[0];
  const callback='/api/toki/oauth/callback?state='+url.searchParams.get('state')+'&code=ok';
  const wrong=await call(callback);
  expect(wrong.writeHead.mock.calls[0][1].Location).toContain('invalid_state');
  expect(mocks.grant).not.toHaveBeenCalled();
  mocks.rpc.mockResolvedValueOnce({data:{clientId:'client',clientSecret:'secret',shop:'my-test.myshopify.com',codeVerifier:ticket.p_verifier}}).mockResolvedValueOnce({data:null});
  mocks.grant.mockResolvedValue({accessToken:'test'}); mocks.directory.mockResolvedValue({shopId:'toki-22',tiers:[]});
  const saved=await call(callback,undefined,cookie);
  expect(saved.writeHead.mock.calls[0][1].Location).toContain('success');
  expect(mocks.discover).toHaveBeenCalledExactlyOnceWith(826,"my-test.myshopify.com");
  expect(mocks.grant.mock.calls[0][1]).toMatchObject({code:'ok',codeVerifier:ticket.p_verifier});
  expect(mocks.rpc.mock.calls.at(-1)).toEqual(['hommio_toki_activate_oauth',expect.objectContaining({p_customer:826,p_shop:'my-test.myshopify.com',p_provider_shop:'toki-22'})]);
  expect(JSON.stringify(started.end.mock.calls)).not.toContain('secret');
});

it('requires a fresh authorization if a legacy ticket has no PKCE verifier',async()=>{
  const state='a'.repeat(64);
  mocks.rpc.mockResolvedValueOnce({data:{clientId:'client',clientSecret:'secret',shop:'my-test.myshopify.com'}});
  const res=await call('/api/toki/oauth/callback?state='+state+'&code=old',undefined,'hommio_toki_consent='+state);
  expect(res.writeHead.mock.calls[0][1].Location).toContain('invalid_state');
  expect(mocks.grant).not.toHaveBeenCalled();
});

it('explains an OAuth grant belonging to another Shopify store and never activates it',async()=>{
  const state='b'.repeat(64);
  mocks.rpc.mockResolvedValueOnce({data:{clientId:'client',clientSecret:'secret',shop:'my-test.myshopify.com',codeVerifier:'a'.repeat(43)}});
  mocks.grant.mockResolvedValueOnce({accessToken:'test'});
  mocks.directory.mockRejectedValueOnce(new TokiCatalogShopError('Different shop'));
  const res=await call('/api/toki/oauth/callback?state='+state+'&code=new',undefined,'hommio_toki_consent='+state);
  expect(res.writeHead.mock.calls[0][1].Location).toContain('shop_mismatch');
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
  expect(mocks.update).toHaveBeenCalledWith('hommio_toki_oauth',{last_result:'shop_mismatch'},
    {customer_id:826,state_hash:createHash('sha256').update(state).digest('hex'),consumed:true});
});

it('reports a rejected exchange separately from a failed membership lookup',async()=>{
  const state='c'.repeat(64);
  mocks.rpc.mockResolvedValueOnce({data:{clientId:'client',clientSecret:'secret',shop:'my-test.myshopify.com',codeVerifier:'a'.repeat(43)}});
  mocks.grant.mockRejectedValueOnce(new Error('Sensitive upstream details'));
  const res=await call('/api/toki/oauth/callback?state='+state+'&code=fixture',undefined,'hommio_toki_consent='+state);
  expect(res.writeHead.mock.calls[0][1].Location).toContain('token_rejected');
  expect(JSON.stringify(res.writeHead.mock.calls)).not.toContain('Sensitive upstream details');
});

it('reads the saved authorization outcome only for the currently connected Shopify store',async()=>{
  mocks.row.mockImplementation((table:string)=>Promise.resolve({
    data:table==='hommio_integration'?null:table==='customer_shopify_config'?{shop_domain:'my-test.myshopify.com'}:
      {shop_domain:'my-test.myshopify.com',last_result:'membership_unavailable',consumed:true}
  }));
  const res=await call('/api/toki/settings');
  expect(JSON.parse(res.end.mock.calls[0][0])).toMatchObject({connected:false,authorizationResult:'membership_unavailable'});
  mocks.row.mockImplementation((table:string)=>Promise.resolve({
    data:table==='hommio_integration'?null:table==='customer_shopify_config'?{shop_domain:'replacement.myshopify.com'}:
      {shop_domain:'my-test.myshopify.com',last_result:'membership_unavailable',consumed:true}
  }));
  const replaced=await call('/api/toki/settings');
  expect(JSON.parse(replaced.end.mock.calls[0][0])).toMatchObject({authorizationResult:null});
});
it('reads only current store rewards for Quikr without loading authorization attempts',async()=>{
  const shop='my-test.myshopify.com',redemptionUrl='https://brand.example/club';
  const integration={status:'ready',toki_shop_domain:shop,toki_redemption_url:redemptionUrl,toki_reauthorization_required:false};
  mocks.row.mockImplementation(async (table:string)=>({data:table==='hommio_integration'?integration:{shop_domain:shop}}));
  const read=async()=>JSON.parse((await call('/api/toki/settings?view=rewards')).end.mock.calls[0][0]);
  expect(await read()).toEqual({connected:true,shop,redemptionUrl});
  expect(mocks.row.mock.calls.map(([table])=>table).sort()).toEqual(['customer_shopify_config','hommio_integration']);
  integration.toki_reauthorization_required=true;
  expect(await read()).toEqual({connected:false});
  integration.toki_reauthorization_required=false;
  integration.toki_shop_domain='previous.myshopify.com';
  expect(await read()).toEqual({connected:false});
});
it('saves the shared rewards page only for the current store with a still valid Toki connection',async()=>{
  const url='https://brand.example/rewards?lang=en#points';
  mocks.update.mockResolvedValueOnce({data:{toki_redemption_url:url}}).mockResolvedValueOnce({data:null});
  const res=await call('/api/toki/settings',{redemptionUrl:url});
  expect(mocks.update).toHaveBeenCalledWith('hommio_integration',{toki_redemption_url:url},{
    customer_id:826,provider:'toki',status:'ready',toki_shop_domain:'my-test.myshopify.com',toki_reauthorization_required:false
  });
  expect(JSON.parse(res.end.mock.calls[0][0])).toEqual({redemptionUrl:url});
  const stale=await call('/api/toki/settings',{redemptionUrl:''});
  expect(stale.writeHead.mock.calls[0][0]).toBe(409);
});
it('never exchanges a cancelled or missing state',async()=>{
  const res=await call('/api/toki/oauth/callback');
  expect(res.writeHead.mock.calls[0][1].Location).toContain('invalid_state');
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it('does not send credentials or create a ticket when the login origin cannot receive the configured callback',async()=>{
  const req=Object.assign(Readable.from([Buffer.from('{"clientId":"id","clientSecret":"fixture","redemptionUrl":""}')]),
    {method:'POST',headers:{'content-type':'application/json',origin:'https://other.example'}});
  const res={writeHead:vi.fn(),end:vi.fn(),setHeader:vi.fn()};
  await handleTokiOAuth(req as IncomingMessage,res as unknown as ServerResponse,new URL('https://brandhub.hommio.ai/api/toki/oauth/start'));
  expect(res.writeHead.mock.calls[0][0]).toBe(409);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it('rejects cross-site settings writes before any tenant or external operation',async()=>{
  const req={method:'POST',headers:{'content-type':'application/json','sec-fetch-site':'cross-site'}} as IncomingMessage;
  const res={writeHead:vi.fn(),end:vi.fn(),setHeader:vi.fn()};
  await handleTokiOAuth(req,res as unknown as ServerResponse,new URL('https://brandhub.hommio.ai/api/toki/settings'));
  expect(res.writeHead.mock.calls[0][0]).toBe(403);
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control','private, no-store');
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it('reports a revoked refresh grant as needing a new authorization while retaining its configured rewards page',async()=>{
  mocks.row.mockImplementation((table:string)=>Promise.resolve({data:table==='hommio_integration'?
    {status:'ready',toki_shop_domain:'my-test.myshopify.com',toki_reauthorization_required:true,secret_ref:'HOMMIO_TOKI_OAUTH_826',toki_redemption_url:'https://brand.example/rewards'}:
    {shop_domain:'my-test.myshopify.com'}}));
  const res=await call('/api/toki/settings');
  expect(JSON.parse(res.end.mock.calls[0][0])).toMatchObject({connected:false,needsReconnect:true,usesOAuth:true,redemptionUrl:'https://brand.example/rewards'});
});

it('reads the most recent successful membership import including initial OAuth',async()=>{
  const shop='my-test.myshopify.com';
  const integration={status:'ready',toki_shop_domain:shop,secret_ref:'HOMMIO_TOKI_OAUTH_826',
    checked_at:'2026-12-21T01:00:00Z',toki_memberships_synced_at:'2026-12-20T01:00:00Z'};
  mocks.row.mockImplementation(async (table:string)=>({data:table==='hommio_integration'?integration:{shop_domain:shop}}));
  const read=async()=>JSON.parse((await call('/api/toki/settings')).end.mock.calls[0][0]);
  expect((await read()).syncedAt).toBe(integration.checked_at);
  integration.toki_memberships_synced_at='2026-12-22T04:00:00Z';
  expect((await read()).syncedAt).toBe(integration.toki_memberships_synced_at);
  integration.toki_shop_domain='different.myshopify.com';
  expect((await read()).syncedAt).toBeNull();
});
