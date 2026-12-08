import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

it("shows usable actions and management links alongside the live points controls", async () => {
  type RenderPage = (path: string, query: URLSearchParams) => string;
  const pages = new Map<string, RenderPage>();
  const afterRender: Array<(view: { path: string }) => void> = [];
  const actions = new Map<string, (el?: unknown) => void>();
  const status = { innerHTML: "" };
  const elements = new Map([
    ["points-live-loading", { isConnected: true }],
    ["points-status", status], ["points-discard", {}], ["points-save", {}], ["res-points-error", {}],
  ]);
  const path = "/brand/resources/points";
  const query = new URLSearchParams("channel=dtc");
  let savedShoppingPoints: number | null = null;
  const Hub = {
    ctx: { path, query },
    h: String,
    badge: (label: string) => label,
    button: (label: string) => `<button>${label}</button>`,
    link: (label: string, href: string) => `<a href="${href}">${label}</a>`,
    get: (_key: string, fallback: unknown) => fallback,
    head: () => "",
    columnHeaders: (columns: [string, string][]) => columns.map(([label]) => `<th>${label}</th>`).join(""),
    resources: () => [],
    channel: () => "dtc",
    readWorkspaceAccount: async () => ({ access: { canWriteConfig: true } }),
    page: (route: string, render: RenderPage) => pages.set(route, render),
    afterRender: (fn: (view: { path: string }) => void) => afterRender.push(fn),
    action: (name: string, callback: (el?: unknown) => void) => actions.set(name, callback),
    dialog: vi.fn(),
    render: vi.fn(),
  };
  runInNewContext(readFileSync("docs/design/brand-hub-v1.1/points.js", "utf8"), {
    URL, structuredClone,
    document: {
      baseURI: "http://localhost/brand-ui-assets/",
      getElementById: (id: string) => elements.get(id) ?? null,
    },
    window: { Hub },
    fetch: async () => ({
      ok: true,
      json: async () => ({
        balanceSource: "hommio",
        tokiConnected: true,
        actions: [
          { key: "add_shopping_item", label: "Add shopping list item", writable: true, enabled: false, points: savedShoppingPoints },
          { key: "complete_survey", label: "Complete survey", enabled: false },
          { key: "connect_shopify", label: "Shopify Integration", writable: true, enabled: savedShoppingPoints !== null, points: savedShoppingPoints === null ? null : 9 },
          { key: "catalog_test_action", label: "QA catalog action", writable: false },
          { key: "first_subscription", label: "Subscription", writable: false },
        ],
        coupons: [],
      }),
    }),
  });
  for (const callback of afterRender) callback({ path });
  await vi.waitFor(() => expect(Hub.render).toHaveBeenCalledOnce());

  const page = pages.get(path)!(path, query);
  elements.delete("points-live-loading");
  for (const callback of afterRender) callback({ path });
  expect(status.innerHTML).toBe("No rules configured");
  expect(page).toContain("Set points per action and daily limits per card.");
  expect(page).toContain('<a href="/brand/resources/surveys">Manage survey rewards</a>');
  expect(page).toContain('id="res-value-add_shopping_item"');
  const utility = [...page.matchAll(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/g)].find(([, rows]) => rows.includes(">Utility</h3>"))?.[1];
  expect(utility).toContain("Shopify Integration");
  expect(utility).toContain('id="res-value-connect_shopify"');
  expect(utility).toContain("Once per card");
  expect(page).not.toContain(">Belonging</h3>");
  expect(page).toContain("QA catalog action");
  expect(page).toContain("Automatic earning is unavailable for this action");
  expect(page).not.toContain('id="res-enabled-catalog_test_action"');
  expect(page).not.toContain('id="res-value-catalog_test_action"');
  expect(page).not.toContain("Subscription");
  expect(page).not.toContain('id="res-enabled-complete_survey"');
  expect(page).not.toContain('id="res-value-complete_survey"');
  actions.get("points-action")!({ dataset: { id: "add_shopping_item", field: "value" }, type: "number", value: "4", validity: {} });
  expect(status.innerHTML).toBe("Changes pending publication");
  actions.get("points-review")!();
  const review = Hub.dialog.mock.calls[0][1];
  expect(review).toContain("The shopping list rule applies to items added after publishing.");
  expect(review).not.toContain("Reaching the threshold");

  savedShoppingPoints = 0;
  elements.delete("points-status");
  elements.set("points-live-loading", { isConnected: true });
  for (const callback of afterRender) callback({ path });
  await vi.waitFor(() => expect(Hub.render).toHaveBeenCalledTimes(2));
  expect(pages.get(path)!(path, query)).toContain('id="res-value-connect_shopify" value="9"');
  elements.delete("points-live-loading");
  elements.set("points-status", status);
  for (const callback of afterRender) callback({ path });
  expect(status.innerHTML).toBe("Saved configuration");
});
