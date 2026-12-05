import {ServerResponse,type IncomingMessage} from "node:http";
import {expect,it,vi} from "vitest";
import {forgetCurrentCustomer, getCurrentCustomer, rememberLoginCustomer} from "../../src/lib/auth/getCurrentCustomer.js";
import type {CustomerRecord} from "../../src/lib/auth/types.js";
import { getRequestBrandInfoContext, getRequestConfigCustomerId, getRequestCustomerId, workspaceAccount } from "../../src/api/tenant-context.js";

const auth=vi.hoisted(()=>({getSession:vi.fn(),getClaims:vi.fn(),getUser:vi.fn()}));
const db=vi.hoisted(()=>({from:vi.fn()}));
vi.mock("../../src/lib/supabase/server.js",()=>({createSupabaseServer:()=>({auth})}));
vi.mock("../../src/lib/supabase/admin.js",()=>({getSupabase:()=>db}));
it("reuses the login account once, only after verifying the same user",async()=>{
 const customer={id:824,auth_user_id:"qa"} as CustomerRecord;
 const req={headers:{}} as IncomingMessage,res=new ServerResponse(req);
 const lookup=vi.fn(async(id:string)=>({...customer,auth_user_id:id}));
 auth.getSession.mockResolvedValue({data:{session:null}});
 rememberLoginCustomer(customer);
 auth.getUser.mockResolvedValue({data:{user:null}});
 expect(await getCurrentCustomer(req,res,lookup)).toBeNull();
 auth.getUser.mockResolvedValue({data:{user:{id:"other"}}});
 expect((await getCurrentCustomer(req,res,lookup))?.customer.auth_user_id).toBe("other");
 auth.getUser.mockResolvedValue({data:{user:{id:"qa"}}});
 expect((await getCurrentCustomer(req,res,lookup))?.customer).toBe(customer);
 expect(lookup.mock.calls).toEqual([["other"]]);
 await getCurrentCustomer(req,res,lookup);
 expect(lookup.mock.calls).toEqual([["other"],["qa"]]);
});

it("rechecks a server-confirmed account when no signed expiry was recorded", async () => {
 const req={headers:{cookie:"fixture=server-confirmed"}} as IncomingMessage;
 const res=new ServerResponse(req);
 const account={id:"server-confirmed",email:"official@example.test"};
 const lookup=vi.fn().mockResolvedValue({id:827,auth_user_id:account.id,status:1});
 auth.getSession.mockResolvedValue({data:{session:null}});
 auth.getUser.mockResolvedValueOnce({data:{user:account}}).mockResolvedValueOnce({data:{user:null}});
 try {
  expect((await getCurrentCustomer(req,res,lookup))?.authUser.email).toBe(account.email);
  expect(await getCurrentCustomer(req,res,lookup)).toBeNull();
  expect(lookup).toHaveBeenCalledTimes(1);
 } finally {
  forgetCurrentCustomer(req);
 }
});

it("binds the DTC read-only session to its assigned workspace and rechecks revocation", async () => {
 const actor={id:"member-id",email:"reader@example.test"};
 const member:CustomerRecord={id:829,auth_user_id:actor.id,nickname:"Internal member",email:actor.email,avatar_url:null,status:4};
 const brand:CustomerRecord={id:824,auth_user_id:"owner-id",nickname:"Brand A",email:"owner@example.test",avatar_url:null,status:1,product_line:"dtc"};
 let binding:{workspace:CustomerRecord}|null={workspace:brand};
 function request(method="GET") {
  const req={headers:{cookie:"member=session"},method} as IncomingMessage;
  return [req,new ServerResponse(req)] as const;
 }
 const scope=vi.fn();
 db.from.mockImplementation((table:string)=>{
  const builder={select:()=>builder,eq:(column:string,value:unknown)=>{scope(table,column,value);return builder;},
   maybeSingle:async()=>({data:table==="customer"?member:binding,error:null})};
  return builder;
 });
 const expires = Math.floor(Date.now() / 1000) + 120;
 auth.getSession.mockResolvedValue({data:{session:{user:actor,access_token:"test-session",expires_at:expires}}});
 auth.getClaims.mockClear().mockResolvedValue({data:{claims:{sub:actor.id,email:actor.email,exp:expires}}});
 expect(await getRequestConfigCustomerId(...request())).toBe(824);
 const current=await getCurrentCustomer(...request());
 expect(current).not.toBeNull();
 expect(workspaceAccount(current!)).toMatchObject({
  authUser:actor,customer:{id:824,auth_user_id:actor.id,email:actor.email,nickname:"Brand A"},
  access:{configCustomerId:824,canWriteConfig:false,canWriteBrandInfo:false},
 });
 expect(scope).toHaveBeenCalledWith("hommio_brand_readonly_member","member_customer_id",829);
 expect(await getRequestBrandInfoContext(...request())).toMatchObject({customerId:824,customerScopedBrandInfo:true});
 await expect(getRequestCustomerId(...request("POST"))).rejects.toMatchObject({statusCode:403});
 binding=null;
 expect(await getCurrentCustomer(...request())).toBeNull();
 expect(auth.getClaims).toHaveBeenCalledTimes(1);
});
