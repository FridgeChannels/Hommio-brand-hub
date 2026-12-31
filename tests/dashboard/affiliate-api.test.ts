import {expect,it,vi} from "vitest";
import { Readable } from "node:stream";
import { adminAffiliate } from "../../src/api/admin-affiliate.js";
import { forYouData } from "../../src/api/for-you-data.js";
const {session,from}=vi.hoisted(()=>({session:vi.fn(),from:vi.fn()}));
vi.mock("../../src/lib/auth/getCurrentCustomer.js",()=>({getCurrentCustomer:session}));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:()=>({from})}));
it("serves only the session brand and rejects all brand writes", async()=>{
 const insert=vi.fn().mockResolvedValue({error:null}),eq=vi.fn().mockReturnThis();
 from.mockReturnValue({insert,select:vi.fn().mockReturnThis(),eq,order:()=>({data:[]})});
 async function post(status:number,product_line='both',site='same-origin'){
   session.mockResolvedValue({customer:{id:41,status,product_line}});
   const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({customer_id:42,status:"active",dashboard_url:"https://bad.example",market:"us",platform:"Levanta"}))]),
   {method:"POST",headers:{"content-type":"application/json","sec-fetch-site":site}});
   const res={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
   await adminAffiliate(req as any,res as any);
   return res.writeHead.mock.calls[0][0];
 }
 expect(await post(5)).toBe(405);
 expect(await post(1,'dtc')).toBe(403);
 expect(await post(1,'both','cross-site')).toBe(405);
 expect(insert).not.toHaveBeenCalled();
 expect(await post(1)).toBe(405);
 expect(insert).not.toHaveBeenCalled();
 const res={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
 await adminAffiliate({method:'GET'} as any,res as any);
 expect(res.writeHead.mock.calls[0][0]).toBe(200);
 expect(eq).toHaveBeenCalledWith("customer_id",41);
});
it("resolves banner and product links for registered home without delivering hidden products",()=>{
 const url="https://www.amazon.com/dp/B000000001?smid=A";
 const link="https://go.example/product?a=1&b=2";
 const model={brand:"Demo",channel:"amazon" as const,banners:[{url,destinationType:"product"}],products:[{url}]};
 for(const active of [true,false]){
 const page=forYouData(model,{amazonOffers:{[url]:active},affiliateLinks:{[url]:link}});
 expect(page.banners[0].url).toBe(active?link:null);
 expect(page.products[0].url).toBe(active?link:null);
 }
});
