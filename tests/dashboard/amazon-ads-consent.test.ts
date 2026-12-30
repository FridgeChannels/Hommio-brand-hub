import {it,vi,expect,afterEach} from 'vitest';
import {startConsent,finishConsent,adsSelection,adsConfigured} from '../../src/api/amazon-ads-consent.js';
const {rpc,connect}=vi.hoisted(()=>({rpc:vi.fn(),connect:vi.fn()}));
vi.mock('../../src/clients/supabase.client.js',()=>({getSupabase:()=>({rpc})}));
vi.mock('../../src/services/amazon-attribution-sync.js',()=>({attributionAction:connect}));
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks();});
const owner={customer:42,user:'admin'};
const headers=new Map();
const res={getHeader:(key:string)=>headers.get(key),setHeader:(key:string,value:any)=>headers.set(key,value)} as any;
const cookie=()=>headers.get('Set-Cookie').at(-1).split(';')[0];
const req=(value='')=>({headers:{origin:'https://hub.example',cookie:value}} as any);
function setup(){
  headers.clear();
  const vault=new Map();
  rpc.mockImplementation(async(_,p)=>{
    const data=vault.get(p.p_key)??null;
    if(p.p_action==='save')vault.set(p.p_key,p.p_value);
    if(p.p_action==='take')vault.delete(p.p_key);
    return {data};
  });
  vi.stubEnv('AMAZON_ADS_CLIENT_ID','client');
  vi.stubEnv('AMAZON_ADS_CLIENT_SECRET','private');
  vi.stubEnv('AMAZON_ADS_REDIRECT_URI','https://hub.example/api/admin/amazon-attribution/callback');
}
it('binds the one-time grant to the current admin and browser, lists profiles and campaigns without sharing tokens',async()=>{
  setup();
  expect(adsConfigured()).toBe(true);
  const {authorizeUrl}=await startConsent(req(),res,owner,'NA');
  const url=new URL(authorizeUrl),browser=req(cookie());
  expect(url.origin).toBe('https://www.amazon.com');
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(url.searchParams.get('scope')).toBe('advertising::campaign_management');
  const params=new URLSearchParams({state:url.searchParams.get('state')!,code:'example'});
  const fetcher=vi.fn(async(url,init)=>{
    if(url.includes('o2/token')){
      if(init.body.get('grant_type')==='authorization_code')expect(init.body.get('code_verifier')).toHaveLength(43);
      return Response.json({access_token:'access',refresh_token:'hidden'});
    }
    if(url.endsWith('/profiles'))return Response.json([{profileId:33,countryCode:'US',currencyCode:'USD',accountInfo:{name:'Studio'}}]);
    return Response.json({reports:[{campaignId:'HOMMIO'},{campaignId:'HOMMIO'},{campaignId:'Spring'}]});
  });
  vi.stubGlobal('fetch',fetcher);
  for(const who of [{customer:43,user:'admin'},{customer:42,user:'other'}])
    await expect(finishConsent(browser,res,who,params)).rejects.toThrow();
  await expect(finishConsent(req(),res,owner,params)).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
  await finishConsent(browser,res,owner,params);
  await expect(finishConsent(browser,res,owner,params)).rejects.toThrow();
  const selection=req(cookie());
  const profiles=await adsSelection(selection,res,owner,{action:'profiles'});
  expect(profiles).toMatchObject({profiles:[{id:'33',name:'Studio',market:'US'}]});
  expect(JSON.stringify(profiles)).not.toContain('hidden');
  await expect(adsSelection(selection,res,owner,{action:'campaigns',profile:'99'})).rejects.toThrow();
  expect(await adsSelection(selection,res,owner,{action:'campaigns',profile:'33'})).toEqual({campaigns:['HOMMIO','Spring']});
  await adsSelection(selection,res,owner,{action:'confirm',profile:'33',campaign:'Spring'});
  expect(connect).toHaveBeenCalledWith(42,expect.objectContaining({market:'US',profile:'33',campaign:'Spring',refreshToken:'hidden',action:'connect'}));
  await expect(adsSelection(selection,res,owner,{action:'profiles'})).rejects.toThrow();
});
it('rejects wrong origin and state, consumes a cancelled attempt without exchanging a code',async()=>{
  setup();
  const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
  await expect(startConsent({headers:{origin:'https://other.example'}} as any,res,owner,'EU')).rejects.toThrow();
  const {authorizeUrl}=await startConsent(req(),res,owner,'EU');
  const url=new URL(authorizeUrl),browser=req(cookie());
  expect(url.origin).toBe('https://eu.account.amazon.com');
  await expect(finishConsent(browser,res,owner,new URLSearchParams({state:'f'.repeat(43),code:'fake'}))).rejects.toThrow();
  const params=new URLSearchParams({state:url.searchParams.get('state')!,error:'access_denied'});
  expect(await finishConsent(browser,res,owner,params)).toBe('cancelled');
  await expect(finishConsent(browser,res,owner,params)).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
it('persists short-lived references only, atomically takes a ticket and purges expired Vault entries',async()=>{
  const {PGlite}=await import('@electric-sql/pglite');
  const {readFileSync}=await import('node:fs');
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon;create role authenticated;create role service_role;
      create table public.mock_vault(id text primary key,v text);
      create function fc_vault_store_secret(text,text) returns void language sql as $$insert into public.mock_vault values($1,$2)$$;
      create function fc_vault_resolve_secret(text) returns text language sql as $$select v from public.mock_vault where id=$1$$;
      create function fc_vault_delete_secret(text) returns void language sql as $$delete from public.mock_vault where id=$1$$;
      ${readFileSync('supabase/migrations/20261230094500_amazon_ads_consent.sql','utf8')}
    `);
    const run=async(action:string)=>(await db.query('select hommio_ads_consent_ticket($1,$2,$3) result',[action,'a'.repeat(64),'temp'])).rows[0].result;
    await run('save');
    expect(await run('read')).toBe('temp');
    expect(await run('take')).toBe('temp');
    expect(await run('take')).toBeNull();
    await run('save');
    await db.exec("update hommio_ads_consent set expires_at=now()-interval '1 minute'");
    expect(await run('read')).toBeNull();
    await run('purge');
    expect((await db.query('select * from public.mock_vault')).rows).toHaveLength(0);
    await db.exec('set role anon');
    await expect(run('read')).rejects.toThrow(/permission denied/);
  }finally{await db.close();}
},30000);
