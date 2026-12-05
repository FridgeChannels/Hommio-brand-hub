import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createWorkspace } from "../../src/brand-console/workflows.js";
import {
  applyAdminInsertCommand,
  lookupSn,
  openBatches,
  openOrder,
  openOrders,
} from "../../src/brand-console/admin-inserts.js";

const admin = readFileSync(new URL("../../src/dashboard/components/admin.jsx", import.meta.url), "utf8");
const ordersPage = readFileSync(new URL("../../src/dashboard/components/brand-orders.jsx", import.meta.url), "utf8");
const batchesPage = readFileSync(new URL("../../src/dashboard/components/brand-batches.jsx", import.meta.url), "utf8");

describe("Admin Orders", () => {
  it("shows a design-locked DTC order with front and back images, and hides Amazon orders", () => {
    const workspace = createWorkspace();
    const screen = openOrders(workspace, "dtc");
    expect(screen.orders.map((order) => order.id)).toEqual(["dtc-1", "dtc-2"]);
    expect(screen.orders.map((order) => order.id)).not.toContain("amz-1");

    const locked = openOrder(workspace, "dtc-1");
    expect(locked.stage).toBe("design_approved");
    expect(locked.quantity).toBe(100000);
    expect(locked.amount).toBe("50000");
    expect(locked.modules).toEqual(["Rewards"]);
    expect(locked.template).toBe("Pilot");
    expect(locked.shipping).toBe("Austin");
    expect(locked.designs.map((design) => design.side)).toEqual(["front", "back"]);
    expect(locked.designs.map((design) => design.imageUrl)).toEqual([
      "https://cdn.example/front.png",
      "https://cdn.example/back.png",
    ]);
    expect(locked.quantityEditable).toBe(false);
    expect(locked.priceEditable).toBe(false);
  });

  it("shows the stage of a design-in-progress order and no design images", () => {
    const workspace = createWorkspace();
    const detail = openOrder(workspace, "dtc-2");
    expect(detail.stage).toBe("design_in_progress");
    expect(detail.designs).toEqual([]);
    expect(JSON.stringify(detail)).not.toContain("draft.png");
  });

  it("rejects a quantity change and leaves the quantity unchanged", () => {
    const workspace = createWorkspace();
    expect(openOrder(workspace, "dtc-1").quantityEditable).toBe(false);
    expect(() => applyAdminInsertCommand(workspace, {
      action: "set-order-quantity",
      actor: "brand",
      orderId: "dtc-1",
      quantity: 5,
    })).toThrow("不能修改订单数量");
    expect(() => applyAdminInsertCommand(workspace, {
      action: "set-order-quantity",
      actor: "hommio",
      orderId: "dtc-1",
      quantity: 5,
    })).toThrow("不能修改订单数量");
    expect(openOrder(workspace, "dtc-1").quantity).toBe(100000);
  });
});

describe("Admin Batches", () => {
  it("returns the saved DTC box code separately from its navigation ID", () => {
    const workspace = createWorkspace();
    const original = workspace.console.boxes[0];
    Object.assign(original, { code: "WAREHOUSE-QA-01" });
    const boxes = openBatches(workspace, "dtc").orders.flatMap(order => order.boxes);
    expect(boxes.find(box => box.id === original.id)).toMatchObject({
      id: original.id, boxCode: "WAREHOUSE-QA-01",
    });
  });

  it("keeps a box at 800 after the brand default becomes 1200, and new boxes use 1200", () => {
    const workspace = createWorkspace();
    const before = openBatches(workspace, "dtc");
    expect(before.defaultCapacity).toBe(1000);
    const first = before.orders.find((order) => order.id === "dtc-1")?.boxes[0];
    expect(first?.capacity).toBe(1000);

    applyAdminInsertCommand(workspace, {
      action: "set-box-capacity",
      actor: "hommio",
      boxId: first!.id,
      capacity: 800,
    });
    applyAdminInsertCommand(workspace, {
      action: "set-brand-default",
      actor: "hommio",
      capacity: 1200,
    });
    applyAdminInsertCommand(workspace, {
      action: "add-box",
      actor: "hommio",
      orderId: "dtc-1",
    });

    const after = openBatches(workspace, "dtc");
    const boxes = after.orders.find((order) => order.id === "dtc-1")?.boxes ?? [];
    expect(after.defaultCapacity).toBe(1200);
    expect(boxes.map((box) => box.capacity)).toEqual([800, 1200]);
    expect(openBatches(workspace, "amazon").orders.flatMap((order) => order.boxes).map((box) => box.id))
      .not.toContain(first!.id);
  });

  it("rejects a brand capacity change and leaves the numbers unchanged", () => {
    const workspace = createWorkspace();
    const screen = openBatches(workspace, "dtc");
    const box = screen.orders.find((order) => order.id === "dtc-1")?.boxes[0];
    expect(screen.capacityEditable).toBe(false);
    expect(box?.capacityEditable).toBe(false);

    expect(() => applyAdminInsertCommand(workspace, {
      action: "set-box-capacity",
      actor: "brand",
      boxId: box!.id,
      capacity: 800,
    })).toThrow("品牌不能修改箱规");
    expect(() => applyAdminInsertCommand(workspace, {
      action: "set-brand-default",
      actor: "brand",
      capacity: 1200,
    })).toThrow("品牌不能修改箱规");
    expect(() => applyAdminInsertCommand(workspace, {
      action: "add-box",
      actor: "brand",
      orderId: "dtc-1",
    })).toThrow("品牌不能修改箱规");

    const after = openBatches(workspace, "dtc");
    expect(after.defaultCapacity).toBe(1000);
    expect(after.orders.find((order) => order.id === "dtc-1")?.boxes.map((item) => item.capacity)).toEqual([1000]);
  });

  it("lists every SN in a box, and an SN resolves to that box only", () => {
    const workspace = createWorkspace();
    const box = openBatches(workspace, "dtc").orders.find((order) => order.id === "dtc-1")?.boxes[0];
    expect(box?.sns).toEqual(["SN-A1", "SN-A2"]);

    applyAdminInsertCommand(workspace, {
      action: "add-box",
      actor: "hommio",
      orderId: "dtc-1",
    });

    const found = lookupSn(workspace, "SN-A1");
    expect(found.boxId).toBe(box!.id);
    expect(found.orderId).toBe("dtc-1");
    expect(found.sns).toEqual(["SN-A1", "SN-A2"]);

    const boxes = openBatches(workspace, "dtc").orders.find((order) => order.id === "dtc-1")?.boxes ?? [];
    const other = boxes.find((item) => item.id !== box!.id);
    expect(other).toBeTruthy();
    expect(found.boxId).not.toBe(other!.id);
    expect(other!.sns).toEqual([]);
    expect(lookupSn(workspace, "SN-A2").boxId).toBe(box!.id);
  });
});

describe("Admin Orders and Batches pages", () => {
  it("renders channel orders without a quantity editor", () => {
    expect(admin).toMatch(/<BrandOrdersPage[^>]*channel=\{channel\}/);
    expect(admin).not.toContain("<OrdersDeliveryPage");
    expect(ordersPage).toContain("/api/admin/orders");
    expect(ordersPage).not.toContain("/api/fc-orders");
    expect(ordersPage).toContain("data-order-id");
    expect(ordersPage).toContain("data-order-quantity");
    expect(ordersPage).toContain("data-order-amount");
    expect(ordersPage).toContain("data-purchased-modules");
    expect(ordersPage).toContain("data-product-template");
    expect(ordersPage).toContain("data-shipping");
    expect(ordersPage).toContain("data-fulfillment-stage");
    expect(ordersPage).toContain("data-design-side");
    expect(ordersPage).toContain("Purchased modules");
    expect(ordersPage).toContain("Product template");
    expect(ordersPage).toContain("Fulfillment stage");
    expect(ordersPage).toContain("brand-list-card");
    expect(ordersPage).toContain("brand-list-card-facts");
    expect(ordersPage).toContain("data-list-stage");
    expect(ordersPage).toContain("data-list-quantity");
    expect(ordersPage).toContain("data-list-amount");
    expect(ordersPage).not.toContain('type="number"');
    expect(ordersPage).not.toContain("<input");
  });

  it("replaces the Batches placeholder with a read-only box view and SN lookup", () => {
    expect(admin).toMatch(/<BrandBatchesPage[^>]*channel=\{channel\}/);
    expect(batchesPage).toContain("/api/admin/batches");
    expect(batchesPage).toContain("data-default-capacity");
    expect(batchesPage).toContain("data-box-id");
    expect(batchesPage).toContain("data-box-capacity");
    expect(batchesPage).toContain("brand-list-card");
    expect(batchesPage).toContain("brand-list-card-facts");
    expect(batchesPage).toContain("data-box-sn-count");
    expect(batchesPage).toContain("data-sn");
    expect(batchesPage).toContain("data-sn-lookup");
    expect(batchesPage).toContain("Brand default capacity");
    expect(batchesPage).not.toContain('type="number"');
    expect(batchesPage).not.toContain("capacityEditable &&");
  });
});
