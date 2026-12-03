// Share the first authenticated read with the component that will render it.
// Only this document's opening route is primed. Later visits fetch the current data.
const initial = new Map();
const pending = new Map();
const resources = {
  "product-add": "products", batches: "batches", campaigns: "campaigns",
  "preview-publish": "campaigns", quikr: "quikr", community: "community",
  points: "points", discounts: "coupons", "survey-campaigns": "surveys",
  tracking: "tracking", recipes: "recipes", "setup-status": "setup-status",
};

function pageUrls(section, channel) {
  const query = "?channel=" + (channel === "amazon" ? "amazon" : "dtc");
  if (section === "discounts" && channel !== "amazon") {
    return ["/api/admin/coupons" + query, "/api/admin/coupons/wallet-settings"];
  }
  if (section === "quikr") return ["/api/admin/quikr" + query + "&view=shortcuts", "/api/admin/quikr" + query];
  if (section === "recipes") return ["/api/admin/recipes?view=published&channel=" + (channel === "amazon" ? "amazon" : "dtc")];
  if (resources[section]) return ["/api/admin/" + resources[section] + query];
  if (section === "segment-config") return ["/api/segment-coupon-config?discountType=percentage", "/api/brand-config?view=integrations"];
  if (section === "campaign-editor") return ["/api/admin/campaigns/editor" + query, "/api/admin/campaigns" + query];
  if (section === "dashboard" || section.startsWith("analytics-")) return ["/api/admin/dashboard-metrics" + query];
  if (section === "membership") return ["/api/brand-console" + query + "&view=membership"];
  if (section === "brand-collect") return ["/api/config?view=brand", "/api/admin/coupons/wallet-settings"];
  if ((section === "settings-connections" || section === "amazon") && channel === "amazon") return ["/api/reorder/amazon-setup"];
  if (["shopify", "klaviyo", "toki", "settings-connections", "amazon"].includes(section)) {
    return ["/api/admin/connections", "/api/brand-config?view=integrations"];
  }
  return [];
}

function start(url) {
  const request = fetch(url, { credentials: "same-origin", cache: "no-store" });
  pending.set(url, request);
  const clear = () => { if (pending.get(url) === request) pending.delete(url); };
  request.then(clear, clear);
  return request;
}

export function preloadDashboardPage(section, channel) {
  for (const url of pageUrls(section, channel)) {
    const request = pending.get(url) ?? start(url);
    initial.set(url, request);
    const timer = setTimeout(() => { if (initial.get(url) === request) initial.delete(url); }, 8000);
    timer.unref?.();
  }
}

export async function readDashboard(url, options = {}) {
  if (options.method && options.method !== "GET") {
    initial.clear();
    pending.clear();
    return fetch(url, options);
  }
  options.signal?.throwIfAborted();
  const request = initial.get(url) ?? pending.get(url) ?? start(url);
  initial.delete(url);
  const response = await request;
  options.signal?.throwIfAborted();
  return response.clone();
}
