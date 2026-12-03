import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  buildBrandAdminNavGroups,
  collectNavItemIds,
  pathForAdminSection,
  parseAdminSectionPath,
  CHANNEL_STORAGE_KEY,
  getStoredChannel,
  setStoredChannel,
} from "../../src/dashboard/lib/brand-admin-nav.js";

describe("Brand admin navigation", () => {
  const baseConn = { shopifyReady: true, klaviyoReady: true, productLine: "both" };

  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });
  });

  it("includes Batches, Campaigns, and Quikr on DTC", () => {
    const groups = buildBrandAdminNavGroups({ channel: "dtc", connections: baseConn, onboardingGroups: [] });
    const ids = collectNavItemIds(groups);
    expect(ids).toContain("batches");
    expect(ids).toContain("campaigns");
    expect(ids).toContain("quikr");
  });

  it("hides Points on Amazon", () => {
    const groups = buildBrandAdminNavGroups({ channel: "amazon", connections: baseConn, onboardingGroups: [] });
    const ids = collectNavItemIds(groups);
    expect(ids).not.toContain("points");
    expect(ids).not.toContain("membership");
    expect(ids).toContain("quikr");
  });

  it("shows Points and Membership on DTC", () => {
    const groups = buildBrandAdminNavGroups({ channel: "dtc", connections: baseConn, onboardingGroups: [] });
    const ids = collectNavItemIds(groups);
    expect(ids).toContain("points");
    expect(ids).toContain("membership");
  });

  it("groups the Brand Hub destinations in business order", () => {
    const groups = buildBrandAdminNavGroups({ channel: "dtc" });
    expect(groups.map(group => group.label)).toEqual(["Orders", "Resources", "Magnets", "Analytics", "Settings"]);
    expect(groups.map(group => group.items.map(item => item.label))).toEqual([
      ["Orders"],
      ["Products", "Quikr", "Survey Content", "Community", "Points", "Rewards", "Membership", "Shopping List"],
      ["Batches", "Campaign", "Preview & Publish"],
      ["Overview", "Conversion", "Quikr", "Utility", "Belonging", "Rewards", "Business"],
      ["Brand Identity", "Integrations"],
    ]);
    for (const id of [...collectNavItemIds(groups), "setup-status", "campaign-editor", "recipes", "tracking"]) {
      const url = new URL(pathForAdminSection(id), "http://localhost");
      expect(parseAdminSectionPath(url.pathname, url.searchParams)).toBe(id);
    }
    expect(new Set(collectNavItemIds(groups)).size).toBe(collectNavItemIds(groups).length);
  });

  it("persists channel in localStorage", () => {
    expect(getStoredChannel()).toBe("dtc");
    setStoredChannel("amazon");
    expect(getStoredChannel()).toBe("amazon");
    setStoredChannel("dtc");
    expect(getStoredChannel()).toBe("dtc");
  });
});