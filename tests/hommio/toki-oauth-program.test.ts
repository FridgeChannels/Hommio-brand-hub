import { expect, it, vi } from 'vitest';
import { tokiAuthorizeUrl, exchangeTokiGrant, redemptionUrl, readMembershipDirectory, readMemberBenefits } from '../../src/integrations/toki-program.js';

const config = { apiUrl: 'https://api.buildwithtoki.com', apiKey: 'fixture-token' };
const shop = 'my-store.myshopify.com';

it('starts merchant consent at TOKI, requests activity permissions and keeps the secret on the server', async () => {
  const redirectUri='https://brandhub.hommio.ai/api/toki/oauth/callback';
  const codeVerifier='a'.repeat(43);
  const url = new URL(tokiAuthorizeUrl('client','random-state',redirectUri,codeVerifier));
  expect(url.origin + url.pathname).toBe('https://api.buildwithtoki.com/external/oauth/authorize');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id:'client',state:'random-state',redirect_uri:redirectUri,scope:'api:read api:write',response_type:'code' });
  const request=vi.fn(async()=>Response.json({ access_token:'a',refresh_token:'r',token_type:'Bearer',expires_in:3600 }));
  const grant=await exchangeTokiGrant({clientId:'client',clientSecret:'test-secret'}, {code:'fixture-code',redirectUri,codeVerifier}, request);
  expect(grant.accessToken).toBe('a');
  expect(grant.refreshToken).toBe('r');
  expect(request.mock.calls[0][0]).toBe('https://api.buildwithtoki.com/external/oauth/token');
  expect(String(request.mock.calls[0][1].body)).toContain('grant_type=authorization_code');
  expect(new URLSearchParams(String(request.mock.calls[0][1].body)).get('code_verifier')).toBe(codeVerifier);
  await expect(exchangeTokiGrant({clientId:'client',clientSecret:'secret'}, {refreshToken:'old'}, async()=>Response.json({access_token:'a',token_type:'mac'}))).rejects.toThrow();
});

it('retains the exact HTTPS merchant destination including fragment and rejects invalid schemes and credentials',()=>{
  expect(redemptionUrl('https://shop.example/rewards?lang=en#coupons')).toBe('https://shop.example/rewards?lang=en#coupons');
  expect(redemptionUrl('')).toBeNull();
  for(const invalid of ['http://shop.example','https://password@shop.example','javascript:void(0)','/rewards'])
    expect(()=>redemptionUrl(invalid)).toThrow();
});

it('reads all pages, enforces the Shopify shop and keeps only explicit reward descriptions', async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(Response.json({data:{shop:{id:'shop-1',domain:shop},memberships:{nodes:[{id:'gold',name:'Gold',isActive:true,orderNumber:2,rewards:[{id:'r1',message:'Double points'}]}],pageInfo:{hasNextPage:true,endCursor:'page2'}}}}))
    .mockResolvedValueOnce(Response.json({data:{shop:{id:'shop-1',domain:shop},memberships:{nodes:[],pageInfo:{hasNextPage:false,endCursor:null}}}}));
  const directory=await readMembershipDirectory(config,shop,fetcher);
  expect(directory.tiers).toEqual([{tier_id:'gold',name:'Gold',is_active:true,sort_order:2,benefits:['Double points']}]);
  expect(JSON.parse(fetcher.mock.calls[1][1].body).variables.after).toBe('page2');
  await expect(readMembershipDirectory(config,shop,async()=>Response.json({data:{shop:{id:'x',domain:'other.myshopify.com'},memberships:{nodes:[],pageInfo:{hasNextPage:false}}}}))).rejects.toThrow();
});

it('reads the verified member main tier and distinguishes personal perks from published tier descriptions',async()=>{
  const result=await readMemberBenefits(config,shop,'member-1',async()=>Response.json({data:{shop:{id:'shop-1',domain:shop},user:{id:'member-1',activeMembership:{id:'gold',name:'Gold'}},userMembershipPerks:{rewards:[{id:'r2',label:'Free shipping',tier:'Gold'}]}}}));
  expect(result).toEqual({tierId:'gold',tier:'Gold',availableBenefits:['Free shipping']});
});

it('resolves a targeting tier with a single store-scoped query and verifies the returned Shopify identity',async()=>{
  const {readShopperTier}=await import('../../src/integrations/toki-program.js');
  const fetcher=vi.fn(async()=>Response.json({data:{shop:{id:'s',domain:shop},user:{id:'u',shopifyCustomerId:'42',activeMembership:{id:'gold',name:'Gold'}}}}));
  expect(await readShopperTier(config,shop,'gid://shopify/Customer/42',fetcher)).toEqual({id:'u',tierId:'gold',tier:'Gold'});
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetcher.mock.calls[0][1].body).query).not.toContain('userMembershipPerks');
  await expect(readShopperTier(config,shop,'43',fetcher)).rejects.toThrow();
});

it('preserves an explicit store mismatch even when Toki sends partial GraphQL results',async()=>{
  const {TokiCatalogShopError}=await import('../../src/integrations/toki-client.js');
  const result={data:{shop:{id:'other',domain:'other.myshopify.com'}},errors:[{message:'Perks unavailable'}]};
  await expect(readMemberBenefits(config,shop,'member-1',async()=>Response.json(result))).rejects.toBeInstanceOf(TokiCatalogShopError);
});
