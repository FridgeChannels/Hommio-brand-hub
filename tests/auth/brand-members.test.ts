import { ServerResponse, type IncomingMessage } from "node:http";
import { expect, it, vi } from "vitest";
import { assertRequestCanWriteConfig, assertRequestCanWriteBrandInfo, workspaceAccount } from "../../src/api/tenant-context.js";
import type { CurrentCustomer } from "../../src/lib/auth/types.js";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/auth/getCurrentCustomer.js", () => ({ getCurrentCustomer: lookup }));

function identity(status: number) {
  return { authUser: { id: "actor" }, customer: { id: 88, auth_user_id: "actor", status } } as CurrentCustomer;
}

it("allows routine member writes and reserves brand settings and membership for Admin", async () => {
  const req = { method: "POST" } as IncomingMessage;
  const res = new ServerResponse(req);
  const member = identity(5);
  lookup.mockResolvedValue(member);
  expect(workspaceAccount(member).access).toMatchObject({
    role: "Member", canWriteConfig: true, canWriteBrandInfo: false,
  });
  await expect(assertRequestCanWriteConfig(req, res)).resolves.toBeUndefined();
  await expect(assertRequestCanWriteConfig(req, res, "admin")).rejects.toMatchObject({statusCode:403});
  await expect(assertRequestCanWriteBrandInfo(req, res)).rejects.toMatchObject({statusCode:403});
  lookup.mockResolvedValue(identity(1));
  expect(workspaceAccount(identity(1)).access.role).toBe("Admin");
  await expect(assertRequestCanWriteConfig(req, res, "admin")).resolves.toBeUndefined();
  for (const status of [2, 3, 4]) {
    lookup.mockResolvedValue(identity(status));
    await expect(assertRequestCanWriteConfig(req, res)).rejects.toThrow();
    await expect(assertRequestCanWriteConfig(req, res, "admin")).rejects.toThrow();
  }
});

import { Readable } from "node:stream";
import { handleBrandMembers } from "../../src/api/brand-members.js";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/supabase/admin.js", () => ({getSupabase: () => ({rpc})}));

it("limits management to the current admin and selects only verified grants", async () => {
  const id = "a0000000-0000-0000-0000-000000000001";
  async function send(status: number, input?: object, origin = "https://brand.test") {
    lookup.mockResolvedValue(identity(status));
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(input ?? {}))]),{
      method: input ? "POST" : "GET", headers: {origin, host:"brand.test","content-type":"application/json"},
    }) as unknown as IncomingMessage;
    const res = new ServerResponse(req);
    await handleBrandMembers(req, res);
    return {status:res.statusCode,cookie:res.getHeader("Set-Cookie")};
  }
  for (const status of [2,3,4,5]) {
    expect((await send(status)).status).toBe(403);
    expect((await send(status,{action:"add",email:"someone@example.test"})).status).toBe(403);
    expect((await send(status,{action:"remove",id})).status).toBe(403);
  }
  expect((await send(1,{action:"remove",id},"https://other.test")).status).toBe(403);
  expect((await send(1,{action:"add",email:"bad"})).status).toBe(400);
  expect((await send(1,{action:"add",email:"test@example.test",role:"Admin"})).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValue({data:{members:[],workspaces:[]}});
  expect((await send(1,{action:"add",email:" Person@EXAMPLE.test "})).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("hommio_brand_team",{p_actor:"actor",p_action:"add",p_email:"person@example.test",p_membership:null});
  rpc.mockResolvedValue({data:null});
  expect((await send(1,{action:"open",id})).cookie).toBeUndefined();
  rpc.mockResolvedValue({data:{id:91}});
  expect((await send(1,{action:"open",id})).cookie).toEqual([expect.stringContaining("hommio_team="+id)]);
  expect((await send(5,{action:"home"})).cookie).toEqual([expect.stringContaining("Max-Age=0")]);
});
