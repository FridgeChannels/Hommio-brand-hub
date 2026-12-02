import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { openTracking, updateTracking } from "../../src/brand-console/admin-tracking.js";
import { brandView, createWorkspace } from "../../src/brand-console/workflows.js";

const page = readFileSync(new URL("../../src/dashboard/components/brand-tracking.jsx", import.meta.url), "utf8");

describe("Admin Tracking", () => {
  it("shows the configured UTM on DTC and the Attribution tag on Amazon", () => {
    const workspace = createWorkspace();
    const dtc = openTracking(workspace, "dtc");
    const amazon = openTracking(workspace, "amazon");

    expect(dtc.channel).toBe("dtc");
    expect(dtc.label).toBe("UTM");
    expect(dtc.value).toBe(workspace.tracking.dtc);
    expect(dtc.value).toBe(brandView(workspace, "dtc").tracking);
    expect(dtc.value).toBe("utm_source=hommio");

    expect(amazon.channel).toBe("amazon");
    expect(amazon.label).toBe("Attribution tag");
    expect(amazon.value).toBe(workspace.tracking.amazon);
    expect(amazon.value).toBe(brandView(workspace, "amazon").tracking);
    expect(amazon.value).toBe("tag=hommio-20");
  });

  it("rejects a brand tracking update and leaves the displayed value unchanged", () => {
    const workspace = createWorkspace();
    expect(() => updateTracking(workspace, "dtc", "utm_source=brand", "brand")).toThrow("品牌不能修改追踪标签");
    expect(() => updateTracking(workspace, "amazon", "tag=brand-20", "brand")).toThrow("品牌不能修改追踪标签");

    expect(workspace.tracking.dtc).toBe("utm_source=hommio");
    expect(workspace.tracking.amazon).toBe("tag=hommio-20");
    expect(openTracking(workspace, "dtc").value).toBe("utm_source=hommio");
    expect(openTracking(workspace, "amazon").value).toBe("tag=hommio-20");
  });

  it("lets Hommio set a tracking tag through the helper", () => {
    const workspace = createWorkspace();
    updateTracking(workspace, "dtc", "utm_source=hommio&utm_medium=card", "hommio");
    expect(openTracking(workspace, "dtc").value).toBe("utm_source=hommio&utm_medium=card");
    expect(workspace.tracking.dtc).toBe("utm_source=hommio&utm_medium=card");
    expect(openTracking(workspace, "amazon").value).toBe("tag=hommio-20");

    updateTracking(workspace, "amazon", "tag=hommio-21", "hommio");
    expect(openTracking(workspace, "amazon").value).toBe("tag=hommio-21");
    expect(openTracking(workspace, "dtc").value).toBe("utm_source=hommio&utm_medium=card");
  });

  it("exposes editable false and no input for the brand role", () => {
    const workspace = createWorkspace();
    expect(openTracking(workspace, "dtc").editable).toBe(false);
    expect(openTracking(workspace, "amazon").editable).toBe(false);
    expect(brandView(workspace, "dtc").trackingEditable).toBe(false);
    expect(brandView(workspace, "amazon").trackingEditable).toBe(false);

    expect(page).toContain("window.BrandTrackingPage = BrandTrackingPage");
    expect(page).toContain('data-tracking-editable="false"');
    expect(page).toContain("data-tracking-value");
    expect(page).toContain("UTM");
    expect(page).toContain("Attribution tag");
    expect(page).not.toMatch(/<input[\s>]/);
    expect(page).not.toContain("<textarea");
    expect(page).not.toContain("<select");
    expect(page).not.toContain("<form");
  });
});
