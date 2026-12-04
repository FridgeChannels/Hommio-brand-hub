import {ServerResponse,type IncomingMessage} from "node:http";
import {expect,it,vi} from "vitest";
import {getCurrentCustomer, rememberLoginCustomer} from "../../src/lib/auth/getCurrentCustomer.js";
import type {CustomerRecord} from "../../src/lib/auth/types.js";

const auth=vi.hoisted(()=>({getSession:vi.fn(),getClaims:vi.fn(),getUser:vi.fn()}));
vi.mock("../../src/lib/supabase/server.js",()=>({createSupabaseServer:()=>({auth})}));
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
