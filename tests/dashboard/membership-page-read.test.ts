import type { IncomingMessage, ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { handleBrandConsoleApi } from "../../src/api/brand-console.js";
const { identity } = vi.hoisted(() => ({ identity: vi.fn(async () => 32) }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: identity }));
vi.mock("../../src/api/membership-premises.js", () => ({
  loadTokiStatus: async (workspace: {console: {tokiConnected: boolean}}, id: number) => { workspace.console.tokiConnected = id === 32; },
}));
it("reads the signed-in brand's actual Toki state for Membership", async () => {
  const read = async () => {
    const res = { writeHead: vi.fn(), end: vi.fn() };
    await handleBrandConsoleApi({method:"GET",url:"/api/brand-console?view=membership&channel=dtc"} as IncomingMessage, res as unknown as ServerResponse, "/api/brand-console");
    return JSON.parse(res.end.mock.calls[0][0]);
  };
  expect((await read()).membership.source).toBe("toki");
  identity.mockResolvedValueOnce(33);
  expect((await read()).membership.consumer).toBeNull();
});

it.each([
  ["connected", "connected", "Club Gold", undefined],
  ["connected", "disconnected", "Connect Toki", "toki"],
  ["connected", "refresh_required", "Reconnect Toki", "toki"],
  ["connected", "unknown", "Check again", undefined],
  ["disconnected", "disconnected", "Connect Shopify", "shopify"],
  ["disconnected", "connected", "Connect Shopify", "shopify"],
])("renders a single Membership view for Shopify %s and Toki %s", async (shopify, toki, expected, provider) => {
  const path = "/brand/resources/membership";
  const query = new URLSearchParams("view=connections");
  const pages = new Map<string, () => string>();
  const handlers: ((view: {path:string}) => void)[] = [];
  const render = vi.fn();
  const Hub = {
    ctx: {path, query},
    page: (route: string, callback: () => string) => pages.set(route, callback),
    afterRender: (handler: (view: {path:string}) => void) => handlers.push(handler),
    action: () => {}, render, channel: () => "dtc",
    h: String, badge: String, providerText: String,
    head: ({ title, actions = "" }: { title: string; actions?: string }) => `<header><h1>${title}</h1>${actions}</header>`,
    providerConnectedLink: (label: string, href: string) => `<a href="${href}">${label} Connected</a>`,
    columnHeaders: (columns: [string, string][]) => columns.map(([label]) => `<th>${label}</th>`).join(""),
    link: (label: string, href: string) => `<a href="${href}">${label}</a>`,
    button: (label: string) => `<button>${label}</button>`,
  };
  const script = readFileSync(new URL("../../docs/design/brand-hub-v1.1/resources.js", import.meta.url), "utf8");
  runInNewContext(script, {
    URL, URLSearchParams, clearTimeout, window: { Hub, addEventListener() {} }, location: new URL("http://127.0.0.1:4180" + path),
    document: {baseURI:"http://127.0.0.1:4180/brand-ui-assets/", addEventListener() {}, querySelector:()=>null,
      getElementById:(id: string) => id === "membership-loading" ? {isConnected:true} : null},
    fetch: async () => ({ok:true,json:async () => ({providers:{shopify:{status:shopify},toki:{status:toki}},
      membershipLevels:[{name:"Club Gold",benefits:["Early access"]}]})}),
  });
  for (const handler of handlers) handler({path});
  await vi.waitFor(() => expect(render).toHaveBeenCalledOnce());
  const html = pages.get(path)!();
  expect(html).toContain(expected);
  expect(html).not.toContain("membership-views");
  expect(html).not.toContain(">Connections</h2>");
  if (provider) expect(html).toContain(`href="/brand/settings/integrations/${provider}">${expected}</a>`);
  if (shopify === "connected" && toki === "connected") {
    expect(html).toContain('href="/brand/settings/integrations/toki">Toki Connected</a></header>');
    expect(html).toContain("Early access");
    expect(html).toContain('aria-label="Membership levels"');
    expect(html).not.toContain('<div class="panel-head">');
  } else {
    expect(html).not.toContain("Toki Connected");
    expect(html).not.toContain("Club Gold");
  }
});
