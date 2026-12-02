import { describe, expect, it } from "vitest";
import { setupTasks } from "../../src/dashboard/lib/setup-status.js";

const pending = { store: false, loyalty: false, products: "empty", rewards: "empty", batches: false, published: false };

describe("Setup Status", () => {
  it("puts sales connections first and explains the impact and destination of each DTC task", () => {
    const tasks = setupTasks("dtc", pending);
    expect(tasks.map(task => task.label)).toEqual(["Shopify Connection", "Product Sync", "Recharge Connection", "Loyalty Integration", "Rewards Import", "Batch Configuration", "Preview & Publish"]);
    expect(tasks.map(task => task.status)).toEqual(["Not Connected", "Not Started", "Link only", "Not Connected", "Not Started", "Not Started", "Not Published"]);
    expect(tasks[0].section).toBe("settings-connections");
    expect(tasks.every(task => task.impact && task.section)).toBe(true);
  });

  it("distinguishes sample catalogs, saved resources, published content and failed checks", () => {
    const tasks = setupTasks("dtc", { ...pending, store: true, loyalty: null, products: "sample", rewards: "available", published: true, batches: true });
    expect(tasks.map(task => task.status)).toEqual(["Connected", "Sample data", "Link only", "Unknown", "Catalog available", "Batches available", "Published"]);
  });

  it("shows only Amazon dependencies when switching channels", () => {
    expect(setupTasks("amazon", pending).map(task => task.label)).toEqual([
      "Amazon Connection", "Product Sync", "Rewards Import", "Batch Configuration", "Preview & Publish",
    ]);
  });
});
