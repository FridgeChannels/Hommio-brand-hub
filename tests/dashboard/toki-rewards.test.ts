import { beforeEach, expect, it, vi } from "vitest";
import { discoverRewardsPage, fillTokiRewards } from "../../src/services/toki-rewards.js";

const mocks=vi.hoisted(()=>({store:vi.fn(),read:vi.fn(),rpc:vi.fn()}));
vi.mock("../../src/api/admin-storefront.js",()=>({verifyPublicStorefront:mocks.store}));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:()=>({
  rpc:mocks.rpc,
  from:()=>({select(){return this},eq(){return this},maybeSingle:mocks.read}),
})}));
const origin="https://tea.example", shop="tea.myshopify.com";
const valid='<main><h1>Tea Rewards</h1><p>Earn 5 points per dollar. Sign in to redeem your points for discounts.</p></main>';
const html=(body:string,status=200,type="text/html")=>new Response(body,{status,headers:{"Content-Type":type}});
const ready={status:"ready",toki_shop_domain:shop,toki_reauthorization_required:false,toki_redemption_url:null,checked_at:"2026-12-23T08:30:45.123456Z"};
beforeEach(()=>{
  vi.resetAllMocks();
  mocks.store.mockResolvedValue({origin,domain:shop});
  mocks.read.mockResolvedValue({data:ready});
  mocks.rpc.mockResolvedValue({data:true});
});

it("checks only same-store public pages and accepts a custom handle in Shopify's page sitemap",async()=>{
  const get=vi.fn(async (href:string,options:RequestInit)=>{
    expect(options.redirect).toBe("error");
    if(href===origin+"/sitemap.xml")return html('<loc>https://bad.example/sitemap_pages_2.xml</loc><loc>'+origin+'/sitemap_pages_1.xml?from=1&amp;to=5</loc>');
    if(href===origin+"/sitemap_pages_1.xml?from=1&to=5")return html(
      '<loc>https://other.example/pages/rewards</loc><loc>'+origin+'/pages/referral-rewards?token=123</loc><loc>'+origin+'/pages/tea-rewards</loc>');
    return href===origin+"/pages/tea-rewards"?html(valid):html("missing",404);
  });
  await expect(discoverRewardsPage(shop,get)).resolves.toBe(origin+"/pages/tea-rewards");
  expect(get.mock.calls.every(([u])=>u.startsWith(origin+"/")&&!u.includes("token"))).toBe(true);
});

it.each([
  ["empty",'<h1>Rewards</h1>'],["placeholder",'<h1>Rewards</h1><p>Coming soon. Redeem points for discounts.</p>'],
  ["navigation",'<nav>Redeem points for rewards</nav><main>Shop our teas</main>'],
  ["hidden",'<main><h1>Rewards</h1><div hidden>Redeem your points for discounts.</div><script>redeem your points</script></main>'],
  ["unrelated",'<main><h1>Shipping</h1>Reward points are excluded.</main>'],
  ["login",'<main><h1>Sign in</h1>Sign in to redeem points for rewards.</main>'],
  ["not found",valid,404],["redirect",valid,302],["not HTML",valid,200,"application/json"],
  ["oversized",valid+" ".repeat(2_100_000)],
] as const)("rejects %s",async(_,body,status=200,type="text/html")=>{
  mocks.store.mockResolvedValueOnce({origin,domain:shop,pages:[{handle:"rewards",title:"Tea Rewards"}]});
  await expect(discoverRewardsPage(shop,async()=>html(body,status,type))).resolves.toBeNull();
});

it("writes verified public HTML with a same-connection guard, even if the sitemap fails",async()=>{
  await fillTokiRewards(7,shop,async href=>{
    if(href.endsWith("/pages/rewards"))return html(valid);
    throw new Error("offline");
  });
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("hommio_fill_toki_rewards",{
    p_customer:7,p_shop:shop,p_checked:ready.checked_at,p_url:origin+"/pages/rewards",
  });
});

it("never overwrites a merchant address or fills after a store change or revoked authorization",async()=>{
  for(const extra of [{toki_redemption_url:origin+"/merchant"},{toki_shop_domain:"other.myshopify.com"},{toki_reauthorization_required:true},{status:"missing_secret"}]){
    mocks.read.mockResolvedValueOnce({data:{...ready,...extra}});
    await fillTokiRewards(7,shop);
  }
  expect(mocks.store).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("leaves discovery failures and unverified origins for manual entry without breaking activation",async()=>{
  const get=vi.fn(async()=>html(valid));
  for(const bad of ["https://127.0.0.1","http://tea.example","https://localhost","https://[::1]"]){
    mocks.store.mockResolvedValueOnce({domain:shop,origin:bad});
    await fillTokiRewards(7,shop,get);
  }
  mocks.store.mockRejectedValueOnce(new Error("unavailable"));
  await fillTokiRewards(7,shop,get);
  expect(get).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("uses public Shopify page titles for custom handles and excludes QA even with redeemable content",async()=>{
  mocks.store.mockResolvedValueOnce({origin,domain:shop,pages:[
    {handle:"hommio-qa826-rewards",title:"Old Tea QA Rewards"},
    {handle:"tea-circle",title:"Tea Loyalty Rewards"},
    {handle:"contact",title:"Contact"},
  ]});
  const get=vi.fn(async()=>html(valid));
  expect(await discoverRewardsPage(shop,get)).toBe(origin+"/pages/tea-circle");
  expect(get).toHaveBeenCalledTimes(1);
});

it("does not guess between multiple valid destinations or accept an unrelated store page",async()=>{
  const get=async(href:string)=>html(href.endsWith("sitemap.xml")
    ? '<loc>'+origin+'/pages/a-rewards</loc><loc>'+origin+'/pages/b-rewards</loc>':valid);
  expect(await discoverRewardsPage(shop,get)).toBeNull();
  for (const markup of [
    '<main><h1>QA Rewards</h1>Redeem 100 points for rewards</main>',
    '<main><h1>Membership Rewards</h1>Use your card to earn points on purchases.</main>',
    '<main><h1>Rewards</h1>We do not offer points redemption.</main>',
    '<h1>Shop all</h1><main>Earn points with tea.</main><footer>Redeem points for rewards</footer>',
  ]) expect(await discoverRewardsPage(shop,async()=>html(markup))).toBeNull();
});

it.each([
  '<main><h1>Rewards</h1>Use your card to earn points on purchases.</main>',
  '<main><h1>Rewards</h1>We do not offer points redemption.</main>',
  '<main><h1>Rewards</h1>Redeem your points for discounts. Coming soon.</main>',
  '<main><h1>Rewards</h1><p hidden>Redeem points for rewards</p></main>',
  '<main><h1>Rewards</h1>Earn points every day.</main><footer>Redeem your points for rewards</footer>',
  '<main><h1>Login</h1>Sign in to redeem your points.</main>',
  '<main><h1>Rewards</h1>Redeem your points for discounts.</main><meta http-equiv="refresh" content="0;url=/">',
])("rejects a single unsuitable page: %s",async body=>{
  mocks.store.mockResolvedValueOnce({origin,domain:shop,pages:[{handle:"rewards",title:"Tea Rewards"}]});
  expect(await discoverRewardsPage(shop,async()=>html(body))).toBeNull();
});
