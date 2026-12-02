import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  buildBrandAdminNavGroups,
  collectNavItemIds,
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

  it("groups navigation like the brand console demo", () => {
    const groups = buildBrandAdminNavGroups({ channel: "dtc", connections: baseConn, onboardingGroups: [] });
    const labels = groups.map((g) => g.label).filter(Boolean);
    expect(labels).toContain("Inserts Management");
    expect(labels).toContain("Campaign Management");
    expect(labels).toContain("Resources");
    expect(labels).toContain("Settings");
  });

  it("persists channel in localStorage", () => {
    expect(getStoredChannel()).toBe("dtc");
    setStoredChannel("amazon");
    expect(getStoredChannel()).toBe("amazon");
    setStoredChannel("dtc");
    expect(getStoredChannel()).toBe("dtc");
  });
});