import { afterEach, expect, it, vi } from "vitest";
import type { IncomingMessage, ServerResponse } from "node:http";
import { cardGroups } from "../../src/api/card-groups.js";

const rpc=vi.hoisted(()=>vi.fn().mockResolvedValue({data:{version:1},error:null}));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:()=>({rpc})}));
afterEach(()=>{vi.unstubAllEnvs();rpc.mockClear();});

it("reads the real-store group contract when live mode is enabled",async()=>{
  vi.stubEnv("HOMMIO_P0A_ENABLED","1");vi.stubEnv("HOMMIO_LOCAL_QUIKR_TRACE","");
  const req={method:"GET",headers:{}} as IncomingMessage;
  const res={writeHead:vi.fn(),end:vi.fn(),setHeader:vi.fn()} as unknown as ServerResponse;
  await cardGroups(req,res,new URL("https://brandhub.hommio.ai/api/admin/intelligence/card-groups?op=stores"),826);
  expect(rpc).toHaveBeenCalledWith("hommio_first_store_groups",expect.objectContaining({k:826,op:"stores"}));
});

it("shows the shared Brand Hub pilot only to the configured brand",async()=>{
  const {pilotWorkspaceEnabled}=await import("../../src/api/intelligence-pilot.js");
  vi.stubEnv("HOMMIO_LOCAL_QUIKR_TRACE","");vi.stubEnv("HOMMIO_P0A_ENABLED","1");
  vi.stubEnv("HOMMIO_P0A_CUSTOMER_ID","826");
  expect(pilotWorkspaceEnabled(826)).toBe(true);expect(pilotWorkspaceEnabled(825)).toBe(false);
  vi.stubEnv("HOMMIO_P0A_ENABLED","0");expect(pilotWorkspaceEnabled(826)).toBe(false);
});
