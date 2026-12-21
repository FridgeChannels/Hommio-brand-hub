import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

it.each([
  ["2026-12-04T00:10:00Z", "7:10 PM EST"],
  ["2026-07-04T00:10:00Z", "8:10 PM EDT"],
])("renders %s as an Eastern time without a date", async (finishedAt, expected) => {
  const path = "/brand/resources/products";
  const slot = { innerHTML: "", hidden: true };
  const afterRender: ((view: { path: string }) => void)[] = [];
  const render = vi.fn();
  const Hub = {
    action() {}, page() {}, render,
    afterRender(handler: (view: { path: string }) => void) { afterRender.push(handler); },
    ctx: { path }, channel: () => "dtc", h: String, providerText: String,
  };
  const source = readFileSync("docs/design/brand-hub-v1.1/resources.js", "utf8");
  runInNewContext(source, {
    window: { Hub, addEventListener() {} },
    location: new URL("http://localhost:4180" + path),
    document: {
      baseURI: "http://localhost:4180/brand-ui-assets/",
      addEventListener() {},
      getElementById: () => null,
      querySelector: (selector: string) => selector === "[data-product-sync-notice]" ? slot : null,
    },
    URL, clearTimeout,
    fetch: async (url: string) => Response.json(url.includes("view=daily-sync")
      ? { dailySyncNotice: { finishedAt, added: 0, updated: 10, removed: 0 } }
      : { products: [] }),
  });
  for (const handler of afterRender) handler({ path });
  await vi.waitFor(() => expect(render).toHaveBeenCalledOnce());
  for (const handler of afterRender) handler({ path });
  await vi.waitFor(() => expect(slot.hidden).toBe(false));
  expect(slot.innerHTML.replace(/\s+/g, " ")).toContain(`<time datetime="${finishedAt}">${expected}</time>`);
});
