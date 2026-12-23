import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import workspaceTime from "../../src/lib/workspace-time.cjs";

it.each([
  ["2026-12-04T00:10:00Z", "Dec 3, 2026, 4:10 PM PST"],
  ["2026-07-04T00:10:00Z", "Jul 3, 2026, 5:10 PM PDT"],
])("renders %s in the user's display time zone with the local date", async (finishedAt, expected) => {
  const path = "/brand/resources/products";
  const slot = { innerHTML: "", hidden: true };
  const afterRender: ((view: { path: string }) => void)[] = [];
  const render = vi.fn();
  const Hub = {
    action() {}, page() {}, render,
    readWithRetry: async () => Response.json({ products: [] }),
    afterRender(handler: (view: { path: string }) => void) { afterRender.push(handler); },
    ctx: { path }, channel: () => "dtc", h: String, providerText: String,
    readWorkspaceAccount: async () => null, readProviderFacts: async () => ({}),
  };
  const source = readFileSync("docs/design/brand-hub-v1.1/resources.js", "utf8");
  runInNewContext(source, {
    window: { Hub, WorkspaceTime: {...workspaceTime,formatDisplay:(value:Date)=>workspaceTime.formatInZone(value,"America/Los_Angeles")}, addEventListener() {} },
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
