import { it, expect, vi } from "vitest";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { handleCustomerSignIn } from "../../src/api/customer-sign-in.js";
import { customerSignIn } from "../../src/services/customer-sign-in.js";

const { db, account, store } = vi.hoisted(()=>({db:vi.fn(),account:vi.fn(),store:vi.fn()}));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:db}));
vi.mock("../../src/lib/auth/getCurrentCustomer.js",()=>({getCurrentCustomer:account}));
vi.mock("../../src/clients/secrets.client.js",()=>({hasSecret:async()=>true,storeSecret:store,shopifyCustomerAccountClientSecretRef:()=>"base"}));

it("only lets a DTC Admin save and test a current configuration, with a one-time ticket scoped to the brand", async()=>{
  vi.stubEnv("HOMMIO_CONSUMER_ORIGIN","https://consumer.example");
  const shopDomain="demo.myshopify.com",clientId="35a7058d-a6dd-4aa4-814a-d281fb004c02";
  const input={shopDomain,revision:"v1",clientId,clientType:"confidential",customerId:99};
  const config={customer_id:71,shop_domain:shopDomain,status:"active",access_token_ref:"admin",customer_account_revision:"v1",
    shopify_customer_account_client_id:clientId,customer_account_type:"public",customer_account_verified_at:"2026-12-21T00:00:00Z",
    customer_account_verified_callback:"https://consumer.example/api/consumer/shopify/callback"};
  expect(customerSignIn(config as any,true,false).status).toBe("Verified");
  expect(customerSignIn({...config,customer_account_verified_callback:"https://old.example"} as any,true,false).status).toBe("Needs attention");
  const writes:any[]=[];
  db.mockReturnValue(createClient("https://fixture.supabase.co","test",{global:{fetch:async(raw,init)=>{
    const url=new URL(String(raw));
    if(init?.method==="GET")return Response.json([config]);
    const data=JSON.parse(String(init?.body));
    if(url.pathname.endsWith("hommio_default_quikr_card")){
      expect(data).toEqual({p_customer:71,p_channel:"dtc"});
      return Response.json("QTEST-11111111-1111-1111-1111-111111111111");
    }
    writes.push(data);
    if(init?.method==="PATCH"){
      expect(url.searchParams.get("customer_id")).toBe("eq.71");
      expect(url.searchParams.get("customer_account_revision")).toBe("eq.v1");
      return Response.json({customer_id:71});
    }
    return Response.json([]);
  }}}));
  async function run(body:object,method="PUT",status=1,product_line="both"){
    account.mockResolvedValue({customer:{id:71,status,product_line},authUser:{id:"test"}});
    const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{method,headers:{"content-type":"application/json"}});
    const res={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
    await handleCustomerSignIn(req as any,res as any);
    return {status:res.writeHead.mock.calls[0][0],body:JSON.parse(res.end.mock.calls[0][0])};
  }
  expect((await run(input,"POST",5)).status).toBe(403);
  expect((await run(input,"POST",1,"asin_plus")).status).toBe(403);
  expect((await run({...input,revision:"old"})).status).toBe(409);
  expect((await run(input)).status).toBe(400);
  expect((await run({...input,clientId:"admin-key"})).status).toBe(400);
  expect(writes).toHaveLength(0);
  const saved=await run({...input,clientSecret:"only-for-vault"});
  expect(saved.status).toBe(200);
  expect(JSON.stringify([writes,saved])).not.toContain("only-for-vault");
  expect(store).toHaveBeenCalledWith(writes[0].shopify_customer_account_client_secret_ref,"only-for-vault");
  expect((await run({...input,clientType:"public"})).status).toBe(200);
  expect(writes[1].shopify_customer_account_client_secret_ref).toBeNull();
  const started=await run(input,"POST");
  expect(started.status).toBe(200);
  const url=new URL(started.body.url);
  expect(url.origin).toBe("https://consumer.example");
  expect(writes[2]).toMatchObject({customer_id:71,setup_revision:"v1",shop_domain:shopDomain});
  expect(JSON.stringify(writes)).not.toContain(url.searchParams.get("setup")!);
});
