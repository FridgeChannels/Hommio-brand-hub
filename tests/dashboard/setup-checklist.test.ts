import { describe, expect, it } from "vitest";
import { deriveConditionalTasks, deriveSetupChecklist, type ChecklistFacts } from "../../src/hommio/setup-checklist.js";
import { parseSetupTask, setupTaskDestination } from "../../src/hommio/setup-checklist.js";

const empty: ChecklistFacts = {
  store: "disconnected", products: false, coupons: false, subscription: false, loyalty: false,
  batch: "empty", published: false, campaign: null,
  choices: { subscription: null, loyalty: null }, attempts: {},
};

describe("Brand Hub Setup", () => {
  it("reports seven DTC tasks and never treats Shopify authorization as synchronization", () => {
    const first = deriveSetupChecklist("dtc", empty);
    expect(first.tasks.map(task => task.id)).toEqual(["shopify", "products", "coupons", "subscription", "loyalty", "batch", "publish"]);
    expect(first.core).toEqual({ completed: 0, total: 3, complete: false });
    expect(first.next.id).toBe("shopify");
    const running = deriveSetupChecklist("dtc", { ...empty, store: "connected", attempts: { products: "running" } });
    expect(running.tasks.find(task => task.id === "products")?.status).toBe("Syncing");
    expect(running.core.completed).toBe(1);
    expect(running.next.id).not.toBe("products");
  });

  it("excludes N/A from progress and recognizes saved Excel coupons without Shopify", () => {
    const result = deriveSetupChecklist("dtc", { ...empty, coupons: true, choices: { subscription: false, loyalty: true } });
    expect(result.tasks.find(task => task.id === "subscription")).toMatchObject({ status: "Not Applicable", complete: false });
    expect(result.tasks.find(task => task.id === "loyalty")).toMatchObject({ status: "Not Connected", pending: true });
    expect(result.tasks.find(task => task.id === "coupons")?.status).toBe("Imported");
    expect(result.additional).toEqual({ completed: 0, total: 1, reviewed: false });
  });

  it("shares the same conditional states for integration cards and checklist tasks", () => {
    const configured = { ...empty, subscription: true, loyalty: true };
    expect(deriveConditionalTasks(configured)).toMatchObject({
      subscription: { applicable: true, complete: true, status: "Configured" },
      loyalty: { applicable: true, complete: false, status: "Not Connected", pending: true },
    });
    const skipped = { ...configured, store: "connected" as const, choices: { subscription: false, loyalty: true } };
    const tasks = deriveConditionalTasks(skipped);
    expect(tasks).toMatchObject({ subscription: { status: "Not Applicable", complete: false, configured: true }, loyalty: { status: "Connected", complete: true } });
    expect(deriveSetupChecklist("dtc", skipped).tasks.find(task => task.id === "subscription")).toMatchObject({ status: tasks.subscription.status, complete: tasks.subscription.complete });
    expect(deriveConditionalTasks({ ...skipped, choices: { ...skipped.choices, subscription: true } }).subscription.status).toBe("Configured");
  });

  it("marks coupon import inapplicable as soon as Toki is bound", () => {
    const result = deriveSetupChecklist("dtc", { ...empty, store: "connected", products: true, coupons: true,
      tokiBound: true, choices: { subscription: false, loyalty: true } });
    expect(result.tasks.find(task => task.id === "coupons")).toMatchObject({ status: "Not Applicable", applicable: false, action: "—" });
    expect(result.core).toMatchObject({ completed: 2, total: 2 });
    expect(result.next.id).toBe("loyalty");
  });

  it("keeps Campaign creation independent and blocks only selected unconfigured batches", () => {
    const resources = { ...empty, store: "connected" as const, products: true, coupons: true,
      choices: { subscription: false, loyalty: false } };
    const draft = { id: "selected-campaign", name: "Summer", ready: false, batchBlocked: false };
    expect(deriveSetupChecklist("dtc", resources).next.id).toBe("publish");
    expect(deriveSetupChecklist("dtc", { ...resources, campaign: draft }).next).toMatchObject({ id: "publish", label: "Continue Banner" });
    const ready = deriveSetupChecklist("dtc", { ...resources, campaign: { ...draft, ready: true } });
    expect(ready.launch).toBe("Ready to Publish");
    expect(ready.next.id).toBe("publish");
    expect(deriveSetupChecklist("dtc", { ...resources, campaign: { ...draft, batchBlocked: true } }).next.id).toBe("batch");
    expect(deriveSetupChecklist("dtc", { ...resources, campaign: { ...draft, ready: true }, published: true }).complete).toBe(true);
    expect(deriveSetupChecklist("dtc", { ...resources, store: "attention", published: true })).toMatchObject({
      complete: false, launch: "Published", next: { id: "shopify" },
    });
  });

  it("shows a retry for failed operations without claiming launch success", () => {
    const result = deriveSetupChecklist("dtc", { ...empty, store: "connected", products: true,
      attempts: { coupons: "failed", publish: "failed" } });
    expect(result.next).toMatchObject({ id: "coupons", action: "Retry" });
    expect(result.launch).toBe("Failed");
    expect(result.complete).toBe(false);
  });

  it("validates task IDs and derives allowlisted destinations from server facts", () => {
    expect(parseSetupTask("https://elsewhere.test/")).toBeNull();
    expect(parseSetupTask("subscription", "amazon")).toBeNull();
    expect(setupTaskDestination("coupons", "dtc")).toBe("/brand/resources/rewards/import");
    expect(setupTaskDestination("publish", "dtc", "id?x=1", true)).toBe("/brand/magnets/campaigns/id%3Fx%3D1?step=review");
  });
});

describe("independent Excel coupon inventory", () => {
  it("validates the existing workbook columns and rejects duplicate or empty stock", async () => {
    const { parseCouponWorkbookRows } = await import("../../src/coupons/import-workbook.js");
    const row = { name: "Welcome reward", code: "WELCOME", inventory: 20, expires: "2099-01-30" };
    expect(parseCouponWorkbookRows([row])).toEqual([{ title: "Welcome reward", code: "WELCOME", inventory: 20, endsAt: "2099-01-30T23:59:59.999Z" }]);
    expect(() => parseCouponWorkbookRows([row, { ...row, code: "welcome" }])).toThrow("selected row 2");
    expect(() => parseCouponWorkbookRows([{ ...row, inventory: 0 }])).toThrow("inventory");
    expect(() => parseCouponWorkbookRows([{ ...row, expires: "2099-02-31" }])).toThrow("validity");
  });
});
