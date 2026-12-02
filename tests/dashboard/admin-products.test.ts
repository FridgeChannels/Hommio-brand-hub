import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { openTracking } from "../../src/brand-console/admin-tracking.js";
import {
  AMAZON_AUTHORIZED_CATALOG,
  SHOPIFY_PRODUCT_SEED,
  openProducts,
  recommendedProductJump,
  refreshDtcProducts,
  syncProducts,
} from "../../src/brand-console/admin-products.js";
import { createWorkspace, setTracking } from "../../src/brand-console/workflows.js";

const page = readFileSync(new URL("../../src/dashboard/components/brand-products.jsx", import.meta.url), "utf8");

describe("Admin products", () => {
  it("adds a Shopify seed product that is missing locally when DTC is refreshed, with its tags", () => {
    const workspace = createWorkspace();
    const localIds = new Set(workspace.products.filter((product) => product.channel === "dtc").map((product) => product.id));
    const missing = SHOPIFY_PRODUCT_SEED.filter((item) => item.channel === "dtc" && !localIds.has(item.id));

    expect(missing.length).toBeGreaterThan(0);
    expect(missing.every((item) => item.tags.length > 0)).toBe(true);
    expect(workspace.products.some((product) => product.id === "p-strawberry" && product.tags.includes("strawberry"))).toBe(true);

    const beforeCount = workspace.products.length;
    const view = refreshDtcProducts(workspace);

    expect(workspace.products.length).toBe(beforeCount + missing.length);
    for (const item of missing) {
      expect(workspace.products.filter((product) => product.id === item.id)).toEqual([
        expect.objectContaining({ channel: "dtc", title: item.title, tags: item.tags }),
      ]);
      expect(view.products).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: item.id, channel: "dtc", title: item.title, tags: item.tags }),
      ]));
    }
    expect(workspace.products.filter((product) => product.id === "p-strawberry")).toHaveLength(1);
    expect(view.channel).toBe("dtc");
    expect(view.source).toBe("shopify");
    expect(view.manualRefresh).toBe(true);
    expect(view.scheduledRefreshVisible).toBe(false);
    expect(view.products.some((product) => product.channel === "amazon")).toBe(false);
    expect(view.products.find((product) => product.id === "shopify-mango-bar")).toMatchObject({
      productType: "Bars",
      vendor: "Brand",
      status: "active",
      handle: "mango-bar",
      tags: ["mango", "fruit"],
      matchTerms: expect.arrayContaining(["mango bar", "mango", "fruit", "bars"]),
    });
    expect(page).toContain("data-product-type");
    expect(page).toContain("Product type");

    const merged = syncProducts(workspace, SHOPIFY_PRODUCT_SEED);
    expect(workspace.products.length).toBe(beforeCount + missing.length);
    expect(merged.map((product) => product.id)).toEqual(expect.arrayContaining(missing.map((item) => item.id)));

    expect(page).toContain("window.BrandProductsPage = BrandProductsPage");
    expect(page).toContain("Refresh from Shopify");
    expect(page).toContain('data-product-refresh');
    expect(page).toContain("/api/admin/products");
    expect(page).not.toMatch(/scheduled refresh/i);
    expect(page).not.toMatch(/\bcron\b/i);
  });

  it("rejects a brand change to UTM or Attribution and leaves the displayed value unchanged", () => {
    const workspace = createWorkspace();
    const dtcBefore = workspace.tracking.dtc;
    const amazonBefore = workspace.tracking.amazon;

    expect(() => setTracking(workspace, "dtc", "utm_source=brand", "brand")).toThrow("品牌不能修改追踪标签");
    expect(() => setTracking(workspace, "amazon", "tag=brand-20", "brand")).toThrow("品牌不能修改追踪标签");

    expect(workspace.tracking.dtc).toBe(dtcBefore);
    expect(workspace.tracking.amazon).toBe(amazonBefore);
    expect(openProducts(workspace, "dtc").tracking).toEqual({
      label: "UTM",
      value: dtcBefore,
      editable: false,
    });
    expect(openProducts(workspace, "amazon").tracking).toEqual({
      label: "Attribution tag",
      value: amazonBefore,
      editable: false,
    });
    expect(openTracking(workspace, "dtc").value).toBe(dtcBefore);
    expect(openTracking(workspace, "amazon").value).toBe(amazonBefore);
    expect(openProducts(workspace, "dtc").tracking.value).toBe(openTracking(workspace, "dtc").value);
    expect(openProducts(workspace, "amazon").tracking.value).toBe(openTracking(workspace, "amazon").value);

    expect(page).toContain('data-tracking-editable="false"');
    expect(page).toContain("data-tracking-value");
    expect(page).toContain("UTM");
    expect(page).toContain("Attribution tag");
    expect(page).not.toMatch(/<(input|textarea|select)\b/);
    expect(page).not.toContain("<form");
  });

  it("puts the configured UTM on a DTC jump and the Attribution tag on an Amazon jump", () => {
    const workspace = createWorkspace();
    refreshDtcProducts(workspace);

    const strawberry = recommendedProductJump(workspace, "dtc", "p-strawberry");
    expect(strawberry).toContain(workspace.tracking.dtc);
    expect(strawberry).toMatch(/[?&]utm_source=hommio(?:&|$)/);
    expect(openProducts(workspace, "dtc").products.find((product) => product.id === "p-strawberry")?.jumpUrl).toBe(strawberry);

    const amazon = openProducts(workspace, "amazon");
    expect(amazon.source).toBe("amazon-sp-api");
    expect(amazon.manualRefresh).toBe(false);
    expect(amazon.products.length).toBe(AMAZON_AUTHORIZED_CATALOG.length);
    expect(amazon.products.every((product) => product.channel === "amazon")).toBe(true);
    for (const product of amazon.products) {
      const jump = recommendedProductJump(workspace, "amazon", product.id);
      expect(jump).toContain(workspace.tracking.amazon);
      expect(jump).toMatch(/[?&]tag=hommio-20(?:&|$)/);
      expect(product.jumpUrl).toBe(jump);
      expect(product.tags).toEqual([]);
      expect(product.asin).toBeTruthy();
      expect(product.classifications.length).toBeGreaterThan(0);
      expect(product.matchTerms).toEqual(
        expect.arrayContaining(
          [product.title, ...product.productTypes, ...product.classifications].map((value) => value.toLowerCase()),
        ),
      );
    }
    expect(amazon.products.some((product) => product.id === "p-strawberry")).toBe(false);
    expect(page).toContain("data-product-asin");
    expect(page).toContain("Classifications");
    expect(page).not.toContain('tags: ["authorized"]');

    setTracking(workspace, "dtc", "utm_source=hommio&utm_medium=card", "hommio");
    const updated = recommendedProductJump(workspace, "dtc", "p-strawberry");
    expect(updated).toContain("utm_source=hommio");
    expect(updated).toContain("utm_medium=card");
    expect(workspace.tracking.amazon).toBe("tag=hommio-20");

    expect(page).toContain("data-product-jump");
    expect(page).toContain("data-product-tags");
    expect(page).toContain("brand-list-card");
    expect(page).toContain("brand-list-card-facts");
  });
});
