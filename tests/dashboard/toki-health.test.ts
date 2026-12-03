import { it, expect, vi } from "vitest";
import {Readable} from "node:stream";
import type {IncomingMessage,ServerResponse} from "node:http";
import {handleAdminConnectionsApi} from "../../src/api/admin-connections.js";
const {probe,catalog} = vi.hoisted(()=>({probe:vi.fn(),catalog:vi.fn()}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js",()=>({getShopifyConfigByCustomerId:async()=>({shop_domain:"tea.myshopify.com"})}));
vi.mock("../../src/api/tenant-context.js",()=>({getRequestCustomerId:async()=>71, assertRequestCanWriteConfig:async()=>{}}));
vi.mock("../../src/api/membership-premises.js",()=>({bindMembershipPremises:async(w:{console:{tokiConnected:boolean}})=>{w.console.tokiConnected=true;}}));
vi.mock("../../src/clients/vault.client.js",()=>({vaultResolveSecret:async(ref:string)=>ref==="HOMMIO_TOKI_KEY_71"?"qa-key":null}));
vi.mock("../../src/integrations/toki-client.js",()=>({TOKI_API_ORIGIN:"https://api.buildwithtoki.com",probeToki:probe,readTokiRedemptionCatalog:catalog}));

it("identifies a revoked saved key without changing the selected program",async()=>{
  probe.mockResolvedValue({ok:false,status:401});
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({action:"check-toki"}))]),{method:"POST",headers:{}});
  const res={writeHead:vi.fn(),end:vi.fn(),setHeader:vi.fn()};
  await handleAdminConnectionsApi(req as unknown as IncomingMessage,res as unknown as ServerResponse,"/api/admin/connections");
  expect(JSON.parse(res.end.mock.calls[0][0])).toMatchObject({connected:true,health:"key_rejected"});
  expect(probe).toHaveBeenCalledWith({apiKey:"qa-key",apiUrl:"https://api.buildwithtoki.com"});
});

it("checks that the saved key can read the catalog and reports whether the shop wallet is published",async()=>{
  probe.mockResolvedValue({ok:true,status:200});
  catalog.mockResolvedValue({walletPublished:false,entries:[{id:"tea",points:80}]});
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({action:"check-toki"}))]),{method:"POST",headers:{}});
  const res={writeHead:vi.fn(),end:vi.fn(),setHeader:vi.fn()};
  await handleAdminConnectionsApi(req as unknown as IncomingMessage,res as unknown as ServerResponse,"/api/admin/connections");
  expect(JSON.parse(res.end.mock.calls[0][0])).toMatchObject({connected:true,health:"available",walletPublished:false,rewardCount:1});
  expect(catalog).toHaveBeenCalledWith({apiKey:"qa-key",apiUrl:"https://api.buildwithtoki.com"},"tea.myshopify.com");
});
