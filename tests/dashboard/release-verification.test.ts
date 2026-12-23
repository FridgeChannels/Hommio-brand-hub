import { it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { brandWorkspaceDestination } from '../../src/api/brand-workspace-routes.js';
import { outboundPolicy } from '../../src/api/card-outbound.js';
import { resolveDefaultBanner } from '../../src/api/for-you-data.js';
import { readStoreActivities } from '../../src/integrations/toki-activities.js';
import { tokiWallet } from '../../src/api/card-loyalty.js';
import { handleKlaviyoSync } from '../../src/api/klaviyo-oauth.js';
import { AuthError } from '../../src/lib/auth/errors.js';

const m=vi.hoisted(()=>({banner:vi.fn(),db:vi.fn(),auth:vi.fn(),sync:vi.fn()}));
vi.mock('../../src/clients/supabase.client.js',()=>({getSupabase:m.db}));
vi.mock('../../src/repositories/default-banner.repo.js',async original=>({...await original<typeof import('../../src/repositories/default-banner.repo.js')>(),readDefaultBanner:m.banner}));
vi.mock('../../src/repositories/hommio-brand.repo.js',async original=>({...await original<typeof import('../../src/repositories/hommio-brand.repo.js')>(),listActiveCatalogProducts:async()=>[{title:'Cherry Eclipse',url:'https://store.test/products/c',image_url:'https://cdn.test/cherry.png'}]}));
vi.mock('../../src/api/tenant-context.js',()=>({getRequestCustomerId:async()=>833,assertRequestCanWriteConfig:m.auth}));
vi.mock('../../src/klaviyo/segment-sync.js',()=>({refreshKlaviyoDirectory:m.sync}));
const ui=(name:string)=>readFileSync('docs/design/brand-hub-v1.1/'+name+'.js','utf8');

it.each(['/brand/setup','/brand/setup/'])('redirects authenticated %s to the canonical checklist',p=>{
  expect(brandWorkspaceDestination(p,new URLSearchParams('channel=dtc&next=bad'))).toEqual({path:'/brand/setup-status',channel:'dtc'});
});
it('uses the registered card household key and never a fabricated household number',()=>{
  expect(ui('magnets')).not.toContain("card.live?'—':card.id");
  expect(ui('magnets')).toContain('Card-based household');
});
it('uses the store default language for verified product paths only',()=>{
 const {resolve}=outboundPolicy({shopOrigins:['https://store.test'],dtcTag:'utm_source=hommio&utm_medium=nfc'});
 expect(resolve('https://store.test/zh/products/berry?variant=19#more')).toBe('https://store.test/products/berry?variant=19&utm_source=hommio&utm_medium=nfc#more');
 expect(resolve('https://store.test/zh/pages/contact')).toContain('/zh/pages/');
 expect(resolve('https://foreign.test/zh/products/berry')).toBeNull();
});
it('uses product art only for the default placeholder',async()=>{
 const dest={destinationType:'product',productId:'12345678-1234-4123-8123-123456789012'};
 m.banner.mockResolvedValueOnce({...dest,imageUrl:'/api/consumer/banner-media/default-banner.webp',alt:'Hommio welcome artwork'});
 expect(await resolveDefaultBanner(833,'dtc')).toMatchObject({imageUrl:'https://cdn.test/cherry.png',alt:'Cherry Eclipse',title:'Cherry Eclipse'});
 m.banner.mockResolvedValueOnce({...dest,imageUrl:'https://cdn.test/custom.png',alt:'Brand'});
 expect(await resolveDefaultBanner(833,'dtc')).toMatchObject({imageUrl:'https://cdn.test/custom.png',alt:'Brand'});
});
it('reads active same-store Toki rewards without granting or adopting unrelated rules',async()=>{
 const activity={id:'act',status:'active',configuration:{alias:'hommio'+'a'.repeat(32),display:{name:'Tap at least 4 times per month'},limits:{completionsLimit:{__typename:'TokiCompletionsLimitPerMonth',amount:'1',dayOfMonth:1,resetType:'dayOfMonth'}},configuration:{rewards:[{configuration:{amount:'15'}}]}}};
 const fetcher=vi.fn(async()=>Response.json({data:{shop:{domain:'store.test'},activities:{nodes:[activity,{...activity,id:'draft',status:'draft'}],pageInfo:{hasNextPage:false}}}}));
 const config={apiUrl:'https://toki.test',apiKey:'test'};
 expect(await readStoreActivities(config,'store.test',new Set(),fetcher)).toEqual([{name:'Tap at least 4 times per month',points:15,limit:'perMonth'}]);
 expect(await readStoreActivities(config,'store.test',new Set(['act']),fetcher)).toEqual([]);
 expect(JSON.stringify(fetcher.mock.calls)).not.toContain('mutation');
 await expect(readStoreActivities(config,'other.test',new Set(),fetcher)).rejects.toThrow();
});
it('returns only public active tiers to guests of the same store',async()=>{
 const q={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),data:[{name:'Gold',benefits:['Earn 5 points'],tier_id:'private'}]};
 m.db.mockReturnValue({rpc:async()=>({data:'store.test'}),from:()=>q});
 expect(await tokiWallet({headers:{}} as never,{customer_id:833,sn:'TEST',channel:'dtc'} as never,true)).toEqual({provider:'toki',state:'guest',levels:[{name:'Gold',benefits:['Earn 5 points']}]});
 expect(q.eq.mock.calls).toEqual(expect.arrayContaining([['customer_id',833],['shop_domain','store.test'],['is_active',true]]));
});
it('shows the granted scopes from the account rather than a fixed list',()=>{
 expect(ui('insights')).not.toContain('<code>accounts:read</code>');
 expect(ui('settings-native')).toContain('klaviyo.scopes');
 expect(ui('settings-native')).toContain('Sync now');
});
it('manual segment refresh checks administrator permission before syncing',async()=>{
 const req={headers:{host:'brand.test',origin:'https://brand.test','content-type':'application/json'},method:'POST'};
 const res={writeHead:vi.fn(),end:vi.fn(),setHeader:vi.fn()};
 m.auth.mockRejectedValueOnce(new AuthError('Denied',403));
 await handleKlaviyoSync(req as never,res as never);
 expect(m.auth).toHaveBeenCalledWith(req,res,'admin');
 expect(res.writeHead.mock.calls[0][0]).toBe(403);
 expect(m.sync).not.toHaveBeenCalled();
 m.sync.mockResolvedValueOnce({status:'ready',count:17,syncedAt:'2026-12-22T09:30:00Z'});
 await handleKlaviyoSync(req as never,res as never);
 expect(m.sync).toHaveBeenCalledWith(833);
 expect(res.writeHead.mock.calls[1][0]).toBe(200);
});

it('reuses the current DTC home product for a default banner and falls back for a different product',async()=>{
 const productId='12345678-1234-4123-8123-123456789012';
 const product={id:productId,title:'Current flavor',url:'https://store.test/products/current',imageUrl:'https://cdn.test/fresh.png',price:'10.00',packSize:6};
 const banner={destinationType:'product',productId,imageUrl:'/api/consumer/banner-media/default-banner.webp'};
 m.banner.mockResolvedValueOnce(banner).mockResolvedValueOnce(banner);
 expect(await resolveDefaultBanner(833,'dtc',[],['https://store.test'],[product])).toMatchObject({imageUrl:product.imageUrl,alt:product.title,url:product.url,detailCaption:'Box of 6'});
 expect(await resolveDefaultBanner(833,'dtc',[],['https://store.test'],[{...product,id:'other'}])).toMatchObject({alt:'Cherry Eclipse'});
});
