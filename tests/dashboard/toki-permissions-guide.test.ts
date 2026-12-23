import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";

it("shows the named Toki permissions and OAuth scopes on the hosted binding page", () => {
  const pages = new Map<string, (path: string, query: URLSearchParams) => string>();
  const hub = {
    get: (_key: string, fallback: unknown) => fallback,
    page: (path: string, render: (path: string, query: URLSearchParams) => string) => pages.set(path, render),
    action: () => {}, afterRender: () => {}, h: String, href: String, head: () => "", link: () => "", backLink: () => "", icon: () => "",
    tokiConnectionCard: (guide: string) => guide + "<p>Toki connection form</p>",
  };
  runInNewContext(readFileSync("docs/design/brand-hub-v1.1/insights.js", "utf8"), {
    window: { Hub: hub }, document: { baseURI: "https://brandhub.hommio.ai/brand-ui-assets/" }, URL, URLSearchParams,
  });
  const path = "/brand/settings/integrations";
  const page = pages.get(path)!(path + "/toki", new URLSearchParams());
  expect(page).toContain('aria-label="Toki permissions"');
  expect(page).toContain("<strong>Rewards program</strong> — Read and Write");
  expect(page).toContain("<strong>Members</strong> — Read");
  expect(page).toContain("<strong>Approvals</strong> — Read and Write");
  expect(page).toContain("<strong>Paid memberships</strong> — Read");
  expect(page).toContain("<strong>Merchant settings</strong> — Read");
  expect(page).toContain("minimum permission set is still being verified");
  expect(page).toContain("Verified test configuration (32 of 33 permissions)");
  expect(page).toContain("Dashboard — Read was unchecked");
  for (const resource of ["Referrals", "Wallet passes", "Alliances", "Exclusive products", "Campaigns", "Integrations", "Design", "Community", "Team settings", "Social settings", "Billing settings"]) {
    expect(page).toContain(resource);
  }
  expect(page).toContain("Save settings");
  expect(page).toMatch(/api:read.*api:write/s);
});
