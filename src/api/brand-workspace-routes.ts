const home = "/brand/analytics";
const integrations = "/brand/settings/integrations";
const campaigns = "/brand/magnets/campaigns";
const batches = "/brand/magnets/batches";
const orders = "/brand/orders";
const rewards = "/brand/resources/rewards";
const analytics = "/brand/analytics";

const oldPages = new Map(Object.entries({
  "/": home, "/index.html": home, "/brand": home, "/admin.html": home, "/console": home,
  "/hommio": home, "/dashboard": home, "/dashboard-pre": home,
  "/brand/setup": "/brand/setup-status", "/brand/setup/": "/brand/setup-status",
  "/setup-status": "/brand/setup-status", "/preview-publish": "/brand/magnets/publications",
  "/campaigns": campaigns, "/magnets": batches, "/batches": batches, "/orders-delivery": orders,
  "/product-add": "/brand/resources/products", "/segment-config": "/brand/resources/segments",
  "/survey-campaigns": "/brand/resources/surveys", "/discounts": rewards, "/recipes": "/brand/resources/recipes",
  "/community": "/brand/resources/community", "/points": "/brand/resources/points",
  "/membership": "/brand/resources/membership", "/quikr": "/brand/resources/quikr",
  "/brand-collect": "/brand/settings/identity", "/tracking": "/brand/settings/tracking",
  "/analytics": analytics, "/customer-intelligence": analytics, "/customer-insights": analytics,
  "/customers": analytics, "/hommio-intelligence": home,
}));
const reorderMenus = new Map(Object.entries({
  analytics, overview: analytics, orders, batches, products: "/brand/resources/products",
  discounts: rewards, surveys: "/brand/resources/surveys", preview: "/brand/magnets/context-preview",
}));

/** Translate bookmarked brand screens. Only parameters understood by the destination survive. */
export function brandWorkspaceDestination(pathname: string, query: URLSearchParams) {
  if (pathname.replace(/\/$/, "") === "/brand/dashboard") {
    const next = new URLSearchParams(query);
    next.delete("channel");
    return { path: analytics + (next.size ? "?" + next : ""), channel: query.get("channel") };
  }
  let page = oldPages.get(pathname);
  let channel = query.get("channel");
  const next = new URLSearchParams();
  const copy = (key: string) => {
    const value = query.get(key);
    if (value) next.set(key, value);
  };
  const onboardingBookmark = (pathname === "/" || pathname === "/brand-config") && query.get("section") === "onboarding";
  if (pathname === "/onboarding" || onboardingBookmark) {
    const step = query.get("step");
    if (step === "brand") page = "/brand/settings/identity";
    else if (step === "shopify" || step === "klaviyo") {
      page = integrations + "/" + step;
      channel = "dtc";
      copy(step + "_oauth");
    } else page = "/brand/setup-status";
    if (page !== "/brand/setup-status") next.set("setup", "1");
  } else if (pathname === "/brand-config") {
    const section = query.get("section") || (query.has("shopify_oauth") ? "shopify" : query.has("klaviyo_oauth") ? "klaviyo" : "");
    if (["shopify", "coupon-modes", "klaviyo", "toki", "amazon"].includes(section)) {
      const provider = section === "coupon-modes" ? "shopify" : section;
      page = integrations + "/" + provider;
      channel = provider === "amazon" ? "amazon" : "dtc";
      copy(provider + "_oauth");
    } else if (section === "account") page = "/brand/settings/account";
    else if (section === "campaigns") page = rewards;
    else page = (section && oldPages.get("/" + section)) || integrations;
  } else if (pathname === "/campaign-editor") {
    const id = query.get("id");
    page = !id ? campaigns + "/new" : /^[a-z0-9_-]+$/i.test(id) ? campaigns + "/" + id : campaigns;
  } else if (pathname === "/reorder" || pathname.startsWith("/reorder/")) {
    const [, , menu, detail] = pathname.split("/");
    channel = "amazon";
    page = !menu || menu === "index.html" ? analytics : reorderMenus.get(menu);
    if (menu === "settings") page = detail === "data-sources" ? analytics : integrations + "/amazon";
    if (menu === "orders" || (menu === "products" && detail === "orders-batches")) {
      page = query.get("view") === "batches" ? batches : orders;
      if (menu === "orders" && detail) {
        try { next.set("order", decodeURIComponent(detail)); } catch { /* Use the list for unreadable bookmarks. */ }
      }
    }
    if (menu === "discounts" && detail === "new") {
      next.set("create", query.get("kind") === "amazon_coupon" ? "coupon" : "promotion");
    } else if (menu === "products" && detail === "new") {
      next.set("create", "product");
    } else if (detail && /^[0-9a-f-]{36}$/i.test(detail)) {
      if (menu === "discounts") next.set("detail", detail);
      if (menu === "products") next.set("sellerProduct", detail);
    }
    if (menu === "preview" && query.has("batch")) {
      next.set("mode", "reorder");
      copy("batch");
      for (const discount of query.getAll("discount").slice(0, 50)) next.append("discount", discount);
      copy("selection");
    }
  }
  if (!page) return null;
  if (page === orders && !next.has("order")) copy("order");
  if (page === batches) { copy("order"); copy("batch"); }
  if (page === "/brand/magnets/publications" && query.get("tab") === "batches") next.set("tab", "batches");
  return { path: page + (next.size ? "?" + next : ""), channel };
}
