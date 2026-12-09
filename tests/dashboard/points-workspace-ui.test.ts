import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

it("shows usable actions and management links alongside the live points controls", async () => {
  type RenderPage = (path: string, query: URLSearchParams) => string;
  const pages = new Map<string, RenderPage>();
  const afterRender: Array<(view: { path: string }) => void> = [];
  const elements = new Map([
    ["points-live-loading", { isConnected: true }],
  ]);
  const path = "/brand/resources/points";
  const query = new URLSearchParams("channel=dtc");
  let savedShoppingPoints: number | null = null;
  const Hub = {
    ctx: { path, query },
    h: String,
    icon: () => "",
    badge: (label: string) => label,
    setTokiBinding: vi.fn(),
    button: (label: string, _action: string, options?: { attrs?: Record<string, string> }) =>
      `<button${Object.entries(options?.attrs ?? {}).map(([key, value]) => ` ${key}="${value}"`).join("")}>${label}</button>`,
    link: (label: string, href: string, options?: { attrs?: { target?: string } }) =>
      `<a href="${href}"${options?.attrs?.target ? ` target="${options.attrs.target}"` : ""}>${label}</a>`,
    get: (_key: string, fallback: unknown) => fallback,
    head: () => "",
    columnHeaders: (columns: [string, string][]) => columns.map(([label]) => `<th>${label}</th>`).join(""),
    resources: () => [],
    channel: () => "dtc",
    readWorkspaceAccount: async () => ({ access: { canWriteConfig: true } }),
    page: (route: string, render: RenderPage) => pages.set(route, render),
    afterRender: (fn: (view: { path: string }) => void) => afterRender.push(fn),
    action: vi.fn(),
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
        tokiConnected: false,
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
  expect(page).toContain("Edit rules");
  expect(page).toContain("Coupon Redemption Rules");
  expect(Hub.setTokiBinding).toHaveBeenCalledWith(false);
  expect(page).toContain('Manage survey rewards');
  expect(page).toContain('aria-controls="points-survey-rewards"');
  expect(page).toContain('id="points-survey-rewards"');
  expect(page).toContain('Add shopping list item');
  expect(page).not.toContain('id="res-value-add_shopping_item"');
  const utility = [...page.matchAll(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/g)].find(([, rows]) => rows.includes(">Utility</h3>"))?.[1];
  expect(utility).toContain("Shopify Integration");
  expect(utility).toContain('Inactive');
  expect(utility).toContain("Once per card");
  expect(page).not.toContain(">Belonging</h3>");
  expect(page).toContain("QA catalog action");
  expect(page).toContain("Automatic earning is unavailable for this action");
  expect(page).not.toContain('id="res-enabled-catalog_test_action"');
  expect(page).not.toContain('id="res-value-catalog_test_action"');
  expect(page).not.toContain("Subscription");
  expect(page).not.toContain('id="res-enabled-complete_survey"');
  expect(page).not.toContain('id="res-value-complete_survey"');
  savedShoppingPoints = 0;
  elements.set("points-live-loading", { isConnected: true });
  for (const callback of afterRender) callback({ path });
  await vi.waitFor(() => expect(Hub.render).toHaveBeenCalledTimes(2));
  expect(pages.get(path)!(path, query)).toContain('+9');
});
