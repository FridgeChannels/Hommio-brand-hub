"use strict";
var BrandHubSetup = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/dashboard/lib/setup-status.js
  var setup_status_exports = {};
  __export(setup_status_exports, {
    setupTasks: () => setupTasks
  });
  function connectionTask(label, ready, section, impact) {
    return {
      label,
      section,
      impact,
      status: ready == null ? "Unknown" : ready ? "Connected" : "Not Connected",
      ready: ready === true
    };
  }
  function catalogTask(label, value, section, impacts) {
    const labels = { available: "Catalog available", sample: "Sample data", empty: "Not Started" };
    return {
      label,
      section,
      status: labels[value] || "Unknown",
      ready: value === "available",
      impact: impacts[value] || "Catalog readiness could not be checked."
    };
  }
  function setupTasks(channel, facts) {
    const amazon = channel === "amazon";
    return [
      connectionTask(
        amazon ? "Amazon Connection" : "Shopify Connection",
        facts.store,
        "settings-connections",
        amazon ? "Authorizes access to the Amazon catalog and promotions." : "Authorizes product imports from your Shopify store."
      ),
      catalogTask("Product Sync", facts.products, "product-add", {
        available: "Saved products are available for recommendations.",
        sample: "Only sample products are available for recommendations.",
        empty: "Product recommendations need a catalog."
      }),
      ...amazon ? [] : [
        { label: "Recharge Connection", status: "Link only", section: "quikr", impact: "Add a subscription URL in Quikr to direct customers to your portal." },
        connectionTask("Loyalty Integration", facts.loyalty, "toki", "Tier-based membership requires Shopify and Toki.")
      ],
      catalogTask("Coupons Import", facts.rewards, "discounts", {
        available: "Review imported coupons and their availability in Coupons.",
        sample: "Only sample coupons are available in Coupons.",
        empty: "Campaigns need a coupon catalog before you can select a reward."
      }),
      {
        label: "Batch Configuration",
        section: "batches",
        status: facts.batches == null ? "Unknown" : facts.batches ? "Batches available" : "Not Started",
        ready: facts.batches === true,
        impact: "Batches identify the cards that can receive a campaign."
      },
      {
        label: "Preview & Publish",
        section: "preview-publish",
        status: facts.published == null ? "Unknown" : facts.published ? "Published" : "Not Published",
        ready: facts.published === true,
        impact: facts.published ? "Published campaigns apply to matching cards during their scheduled window." : "Publish a campaign to update the experience for its audience."
      }
    ];
  }
  return __toCommonJS(setup_status_exports);
})();
