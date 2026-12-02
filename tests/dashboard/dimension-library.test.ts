import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { audienceOptions } from "../../src/brand-console/admin-campaigns.js";
import { surveyAdminView } from "../../src/brand-console/admin-surveys.js";
import { applyDimensionLibrary, createWorkspace, importKlaviyoEvent } from "../../src/brand-console/workflows.js";
import { connectToki } from "../../src/hommio/brand-console.js";

const campaignApi = readFileSync(new URL("../../src/api/admin-campaigns.ts", import.meta.url), "utf8");
const surveyApi = readFileSync(new URL("../../src/api/admin-surveys.ts", import.meta.url), "utf8");

function offered(workspace: ReturnType<typeof createWorkspace>, channel: "dtc" | "amazon" = "dtc") {
  return audienceOptions(workspace, channel).dimensions.map((item) => ({
    key: item.key,
    label: item.label,
  }));
}

describe("Dimension library", () => {
  it("keeps one library and shows the always-on rows to Campaign and Survey together", () => {
    const workspace = createWorkspace();
    const stored = workspace.console.dimensions.map((item) => item.key);

    expect(stored).toEqual(expect.arrayContaining([
      "shopping_ingredient",
      "city",
      "membership_tier",
      "device",
      "visited",
      "product_click",
      "visit_time",
      "hommio_action",
      "survey_answer",
    ]));

    const visible = offered(workspace);
    expect(visible).toEqual([
      { key: "shopping_ingredient", label: "Shopping list ingredient" },
      { key: "city", label: "City" },
    ]);
    expect(surveyAdminView(workspace, "dtc").dimensions).toEqual(visible);
    expect(offered(workspace, "amazon")).toEqual(visible);
  });

  it("shows Membership tier on Campaign and Survey only after Shopify and Toki are both connected", () => {
    const workspace = createWorkspace();
    expect(offered(workspace).map((item) => item.key)).not.toContain("membership_tier");
    workspace.shopifyConnected = true;
    expect(surveyAdminView(workspace, "dtc").dimensions.map((item) => item.key)).not.toContain("membership_tier");
    connectToki(workspace.console);
    const visible = offered(workspace);
    expect(visible).toContainEqual({ key: "membership_tier", label: "Membership tier" });
    expect(surveyAdminView(workspace, "dtc").dimensions).toEqual(visible);
    expect(offered(workspace, "amazon").map((item) => item.key)).not.toContain("membership_tier");
  });

  it("adds a Klaviyo event to the same library and hides it when Klaviyo is not connected", () => {
    const workspace = createWorkspace();
    expect(offered(workspace).map((item) => item.key)).not.toContain("klaviyo_opened_email");
    importKlaviyoEvent(workspace, "Opened email");
    expect(offered(workspace)).toContainEqual({ key: "klaviyo_opened_email", label: "Opened email" });
    expect(surveyAdminView(workspace, "dtc").dimensions).toEqual(offered(workspace));
    workspace.klaviyoConnected = false;
    expect(offered(workspace).map((item) => item.key)).not.toContain("klaviyo_opened_email");
    expect(surveyAdminView(workspace, "dtc").dimensions.map((item) => item.key)).not.toContain("klaviyo_opened_email");
  });

  it("uses the database library for Campaign and Survey", () => {
    const workspace = createWorkspace();
    applyDimensionLibrary(workspace, [
      { key: "city", label: "City", channels: ["dtc", "amazon"], filterable: true, requires: "always" },
      { key: "pantry", label: "Pantry", channels: ["dtc"], filterable: true, requires: "always" },
      { key: "device", label: "Device", channels: ["dtc", "amazon"], filterable: false, requires: "always" },
    ]);

    expect(workspace.console.dimensions.map((item) => item.key)).toEqual(["city", "pantry", "device"]);
    const visible = offered(workspace);
    expect(visible).toEqual([
      { key: "city", label: "City" },
      { key: "pantry", label: "Pantry" },
    ]);
    expect(surveyAdminView(workspace, "dtc").dimensions).toEqual(visible);
    expect(offered(workspace, "amazon").map((item) => item.key)).toEqual(["city"]);
    expect(campaignApi).toContain("loadDimensionLibrary");
    expect(surveyApi).toContain("loadDimensionLibrary");
  });
});
