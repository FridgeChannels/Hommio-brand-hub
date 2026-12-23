import {beforeEach,expect,it,vi} from "vitest";
import {discoverServicePages,fillShopifyQuikr} from "../../src/services/shopify-quikr.js";
const mock=vi.hoisted(()=>({store:vi.fn(),rows:vi.fn(),rpc:vi.fn(),refresh:vi.fn(),invalidate:vi.fn()}));
vi.mock("../../src/api/admin-storefront.js",()=>({verifyPublicStorefront:mock.store}));
vi.mock("../../src/repositories/hommio-quikr.repo.js",()=>({invalidateQuikrSnapshot:mock.invalidate,refreshQuikrSnapshot:mock.refresh}));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:()=>({
  rpc:mock.rpc,from:(table:string)=>({select(){return this},eq(){return this},not(){return this},
    maybeSingle:()=>mock.rows(table),then:(resolve:Function)=>resolve(mock.rows(table))})
})}));
const shop='tea.myshopify.com',origin='https://tea.example', installed='2026-12-23T05:00:00Z';
const valid={
  'tea-club':'<main><h1>Manage subscriptions</h1>Existing subscribers can skip or cancel deliveries.<a href="/tools/recurring/login/">Open portal</a></main>',
  'track-order':'<main><h1>Track your order</h1><form><label>Order number<input name="order_number"></label><button>Track order</button></form></main>',
  'contact':'<main><h1>Contact us</h1><form><input type="email"><textarea name="message"></textarea><button>Send message</button></form></main>',
};
const all=['subscription','tracking','support'] as const;
const pages=Object.keys(valid).map(handle=>({handle,title:handle==='tea-club'?'Manage subscriptions':handle}));
const reader=(bodies:Record<string,string>)=>vi.fn(async(href:string,options:RequestInit)=>{
  const slug=href.slice(origin.length).split('/').pop()!;
  return new Response(bodies[slug]||'missing',{status:bodies[slug]?200:404,headers:{'content-type':'text/html'}});
});
const state:Record<string,any>={};
beforeEach(()=>{
  vi.resetAllMocks();
  mock.store.mockResolvedValue({domain:shop,origin,pages});
  Object.assign(state,{customer_shopify_config:{shop_domain:shop,status:'active',installed_at:installed},
    hommio_tracking:{tag:'utm_source=brand'},hommio_quikr_link:[]});
  mock.rows.mockImplementation(table=>({data:state[table]}));
  mock.rpc.mockResolvedValue({data:2,error:null});
});
it('checks purpose, not just a reachable URL, and handles a partial match',async()=>{
  const get=reader(valid);
  expect(await discoverServicePages(shop,all,get)).toEqual({subscription:origin+'/pages/tea-club',tracking:origin+'/pages/track-order',support:origin+'/pages/contact'});
  expect(get.mock.calls.every(([u,o])=>u.startsWith(origin+'/')&&o.redirect==='error'&&o.credentials==='omit')).toBe(true);
  expect(await discoverServicePages(shop,all,reader({...valid,'track-order':'<h1>Track order</h1>Shipping takes 3 days.'})))
    .toEqual({subscription:origin+'/pages/tea-club',support:origin+'/pages/contact'});
});
it('rejects a subscription ad, a generic login, placeholders, header links, policy-only pages and hidden forms',async()=>{
  for(const invalid of [
    {'tea-club':'<h1>Subscribe and save</h1><a href="/products/tea">Buy now</a>','track-order':'<h1>Sign in</h1><form>Email<input><button>Submit</button></form>',contact:'<h1>Returns policy</h1>We accept returns within 30 days.'},
    {'tea-club':'<h1>Manage subscriptions</h1>Coming soon.<a href="/manage">Manage subscriptions</a>','track-order':'<main><h1>Track your order</h1><form hidden>Order number<input><button>Track order</button></form></main>',contact:'<footer>Contact support at email@tea.example</footer><main><h1>Contact</h1>Contact</main>'},
  ])expect(await discoverServicePages(shop,all,reader(invalid))).toEqual({});
});
it('finds direct same-store service links in navigation and ignores private or external destinations',async()=>{
  mock.store.mockResolvedValue({domain:shop,origin,pages:[]});
  const get=reader({'':'<nav><a href="/apps/parcel">Track my order</a><a href="https://other.example/help">Contact</a><a href="/pages/club?token=abc">Manage subscription</a></nav>',parcel:valid['track-order']});
  expect(await discoverServicePages(shop,all,get)).toEqual({tracking:origin+'/apps/parcel'});
  expect(get.mock.calls.every(([u])=>u.startsWith(origin+'/')&&!u.includes('?'))).toBe(true);
});
it('leaves equal candidates, redirects, wrong origins and timeouts for manual entry',async()=>{
  mock.store.mockResolvedValueOnce({domain:shop,origin,pages:[...pages,{handle:'contact-us',title:'Contact'}]});
  expect(await discoverServicePages(shop,['support'],reader({...valid,'contact-us':valid.contact}))).toEqual({});
  expect(await discoverServicePages(shop,all,async()=>new Response('login',{status:302}))).toEqual({});
  mock.store.mockResolvedValueOnce({domain:shop,origin:'https://127.0.0.1',pages});
  const get=reader(valid);
  expect(await discoverServicePages(shop,all,get)).toEqual({});
  expect(get).not.toHaveBeenCalled();
  await fillShopifyQuikr(9,shop,async()=>{throw Error('timeout')});
  expect(mock.rpc).not.toHaveBeenCalled();
});
it('fills only empty shortcuts and refreshes the DTC guide after a guarded write',async()=>{
  state.hommio_quikr_link=[{shortcut:'support',url:origin+'/existing',title:'Our support'}];
  const get=reader(valid);
  await fillShopifyQuikr(9,shop,get);
  expect(mock.rpc).toHaveBeenCalledExactlyOnceWith('hommio_fill_shopify_quikr',{
    p_customer:9,p_shop:shop,p_installed:installed,p_origin:origin,p_tag:'utm_source=brand',
    p_links:{subscription:origin+'/pages/tea-club',tracking:origin+'/pages/track-order'}
  });
  expect(get.mock.calls.some(([u])=>u.endsWith('/contact'))).toBe(false);
  expect(mock.invalidate).toHaveBeenCalledWith(9,'dtc');
  expect(mock.refresh).toHaveBeenCalledWith(9,'dtc',expect.any(Function));
});
it('stops when disconnected, switched, untracked or fully configured',async()=>{
  const get=reader(valid);
  await fillShopifyQuikr(9,'other.myshopify.com',get);
  state.customer_shopify_config.status='revoked';await fillShopifyQuikr(9,shop,get);
  state.customer_shopify_config.status='active';state.hommio_tracking=null;await fillShopifyQuikr(9,shop,get);
  state.hommio_tracking={tag:'utm_source=brand'};state.hommio_quikr_link=all.map(shortcut=>({shortcut,url:origin+'/manual'}));
  await fillShopifyQuikr(9,shop,get);
  expect(mock.store).not.toHaveBeenCalled();
  expect(mock.rpc).not.toHaveBeenCalled();
});
it('does not mistake a self-link, a generic account or a policy disclaimer for customer service',async()=>{
  expect(await discoverServicePages(shop,all,reader({
    'tea-club':'<h1>Manage subscriptions</h1><a href="/account/login">Sign in</a>',
    'track-order':'<h1>Track your order</h1><a href="/pages/track-order">Track order</a>',
    contact:'<h1>Returns policy</h1>We do not accept returns. Privacy inquiries: privacy@tea.example',
  }))).toEqual({});
});
it('checks common service pages when the listed pages are only ads or policies',async()=>{
  mock.store.mockResolvedValueOnce({domain:shop,origin,pages:[{handle:'returns-policy',title:'Returns policy'}]});
  expect(await discoverServicePages(shop,['support'],reader({'returns-policy':'<h1>Returns policy</h1>30 days.',contact:valid.contact})))
    .toEqual({support:origin+'/pages/contact'});
});
it('prioritizes listed pages, retries a transient transport error once and avoids unrelated probes',async()=>{
  const get=reader(valid);
  get.mockRejectedValueOnce(new TypeError('temporary network interruption'));
  expect(await discoverServicePages(shop,all,get)).toEqual({subscription:origin+'/pages/tea-club',tracking:origin+'/pages/track-order',support:origin+'/pages/contact'});
  expect(get.mock.calls.filter(([u])=>u.endsWith('/contact-us')||u.endsWith('/my-subscriptions'))).toHaveLength(0);
  const contact=reader(valid);
  const first=contact.getMockImplementation()!;
  let tries=0;
  const retry=async(href:string,options:RequestInit)=>{
    if(href.endsWith('/contact')&&++tries===1)throw new TypeError('temporary network interruption');
    return first(href,options);
  };
  expect(await discoverServicePages(shop,['support'],retry)).toEqual({support:origin+'/pages/contact'});
  expect(tries).toBe(2);
});
it('recovers from a transient storefront directory connection failure',async()=>{
  mock.store.mockRejectedValueOnce(new TypeError('fetch failed',{cause:{code:'ECONNRESET'}}));
  expect(await discoverServicePages(shop,['support'],reader(valid))).toEqual({support:origin+'/pages/contact'});
  expect(mock.store).toHaveBeenCalledTimes(2);
});
