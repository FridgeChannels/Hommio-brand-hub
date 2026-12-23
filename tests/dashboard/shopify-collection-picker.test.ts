import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

it("shows one picker and requires confirmation to persist a saved Shopify collection even when live discovery fails", async () => {
  const source = readFileSync("docs/design/brand-hub-v1.1/featured-products.js", "utf8");
  const featured = { id: "gid://shopify/Collection/11", title: "Featured", enabled: true };
  const sixPack = { id: "gid://shopify/Collection/22", title: "6-Packs", enabled: false };
  const data = { connected: true, rule: "recommended", selectedId: featured.id, revision: "test-revision", collections: [featured, sixPack] };
  const actions = new Map<string, (el: { value: string }) => void>();
  const panel = { innerHTML: "", querySelector: () => null };
  let render: (route: { path: string }) => void = () => {};
  const hub = {
    beforeNavigate:vi.fn(),page: vi.fn(), channel: () => "dtc", h: String, link: String, button: (label: string) => label,
    readWorkspaceAccount: async () => ({ access: { canWriteConfig: true } }),
    action: (name: string, fn: (el: { value: string }) => void) => actions.set(name, fn),
    afterRender: (fn: typeof render) => { render = fn; },
  };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(data))
    .mockResolvedValueOnce(Response.json({products:[{title:"Featured"}]}))
    .mockResolvedValueOnce(Response.json({ error: "Reconnect Shopify.", reconnectRequired: true }, { status: 502 }))
    .mockResolvedValueOnce(Response.json({products:[{title:"Six cans"}]}))
    .mockResolvedValueOnce(Response.json({ ...data, selectedId: sixPack.id, collections: [
      { ...featured, enabled: false }, { ...sixPack, enabled: true },
    ] }));
  runInNewContext(source, {
    window: { Hub: hub,addEventListener:vi.fn() }, document: { baseURI: "http://localhost/brand-ui-assets/", getElementById: () => panel },
    URL, fetch,
  });
  render({ path: "/brand/settings/for-you" });
  await vi.waitFor(() => expect(panel.innerHTML).toContain("Showing previously synced collections. We couldn't refresh your Shopify collections."));
  expect(panel.innerHTML).toContain("Check Shopify connection");
  expect(panel.innerHTML).not.toMatch(/Reconnect Shopify|load more collections/);
  expect(panel.innerHTML.match(/<select\b/g)).toHaveLength(1);
  expect(panel.innerHTML).not.toMatch(/Hommio recommendations|Price: low to high|Rating: high to low/);
  expect(panel.innerHTML).toContain("6-Packs");
  expect(panel.innerHTML).not.toMatch(/Move up|Move down|Display name|Save collections|Enabled/);
  await actions.get("featured-choice")?.({ value: sixPack.id });
  expect(panel.innerHTML).toContain("Six cans");
  expect(fetch.mock.calls.some(([,opts])=>opts?.method==="POST")).toBe(false);
  await actions.get("featured-save")?.({value:""});
  expect(JSON.parse(fetch.mock.calls[4][1].body)).toEqual({ collectionId: sixPack.id, revision: "test-revision" });
  expect(panel.innerHTML).toContain('value="' + sixPack.id + '" selected');
});
