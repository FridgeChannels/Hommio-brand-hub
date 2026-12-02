/**
 * Pure navigation builder for logged-in FridgeChannel Admin (src/dashboard).
 * Loaded in the browser via admin.html module script → window.BrandAdminNav.
 */

export const CHANNEL_STORAGE_KEY = "hommio-admin-channel";

const DTC_ONLY_SECTIONS = new Set(["points", "membership"]);

export function getStoredChannel() {
  if (typeof localStorage === "undefined") return "dtc";
  const value = localStorage.getItem(CHANNEL_STORAGE_KEY);
  return value === "amazon" ? "amazon" : "dtc";
}

export function setStoredChannel(channel) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(CHANNEL_STORAGE_KEY, channel === "amazon" ? "amazon" : "dtc");
}

export function collectNavItemIds(groups) {
  return groups.flatMap((group) => group.items.map((item) => item.id));
}

function topLevel(channel) {
  return [
    { id: "dashboard", label: "Dashboard", iconKey: "navDashboard" },
    { id: "hommio-intelligence", label: "hommio Intelligence", iconKey: "sparkle" },
  ];
}

function insertsManagement() {
  return [
    { id: "orders-delivery", label: "Orders", iconKey: "navOrders" },
    { id: "batches", label: "Batches", iconKey: "navProduct" },
  ];
}

function campaignManagement() {
  return [
    { id: "campaigns", label: "Campaigns", iconKey: "navCoupons" },
    { id: "campaign-editor", label: "Campaign Editor", iconKey: "navSurveys" },
  ];
}

function resources(channel) {
  const items = [
    { id: "product-add", label: "Products", iconKey: "navProduct" },
    { id: "discounts", label: "Coupons", iconKey: "navCoupons" },
    { id: "survey-campaigns", label: "Surveys", iconKey: "navSurveys" },
    { id: "recipes", label: "Recipes", iconKey: "navBrand" },
    { id: "community", label: "Community", iconKey: "navSegments" },
    { id: "points", label: "Actions", iconKey: "navDashboard" },
    { id: "membership", label: "Membership", iconKey: "navAccounts" },
    { id: "quikr", label: "Quikr", iconKey: "settings" },
  ];
  if (channel === "amazon") {
    return items.filter((item) => !DTC_ONLY_SECTIONS.has(item.id));
  }
  return items;
}

function settingsGroup() {
  return [
    { id: "brand-collect", label: "Brand", iconKey: "navBrand" },
    {
      id: "settings-connections",
      label: "Connections",
      iconKey: "navAccounts",
      activeMatch: ["settings-connections", "shopify", "klaviyo", "toki", "amazon", "account"],
    },
    { id: "tracking", label: "Tracking", iconKey: "settings" },
  ];
}

/**
 * @param {{ channel: 'dtc' | 'amazon', connections: object, onboardingGroups?: object[] }} options
 */
export function buildBrandAdminNavGroups({ channel, onboardingGroups = [] }) {
  return [
    ...onboardingGroups,
    { label: null, items: topLevel(channel) },
    { label: "Inserts Management", items: insertsManagement() },
    { label: "Campaign Management", items: campaignManagement() },
    { label: "Resources", items: resources(channel) },
    { label: "Settings", items: settingsGroup(), settings: true },
  ];
}

export const SETTINGS_SECTION_IDS = new Set([
  "brand-collect",
  "settings-connections",
  "shopify",
  "klaviyo",
  "toki",
  "amazon",
  "account",
  "tracking",
]);

export const PLACEHOLDER_SECTION_META = {
  "hommio-intelligence": {
    title: "hommio Intelligence",
    lead: "This is a placeholder. Consumer intelligence and household insights will ship here in a later release.",
  },
};

export function pathForAdminSection(section) {
  if (section === "dashboard") return "/";
  if (section === "brand-collect") return "/brand-collect";
  if (section === "orders-delivery") return "/orders-delivery";
  if (section === "segment-config") return "/segment-config";
  if (section === "survey-campaigns") return "/survey-campaigns";
  if (section === "product-add") return "/product-add";
  if (section === "dashboard-pre") return "/dashboard-pre";
  const slug = section === "hommio-intelligence" ? "/hommio-intelligence" : `/${section}`;
  if (
    [
      "batches",
      "campaigns",
      "campaign-editor",
      "recipes",
      "community",
      "points",
      "membership",
      "quikr",
      "tracking",
      "discounts",
      "hommio-intelligence",
    ].includes(section)
  ) {
    return slug;
  }
  if (section === "shopify" || section === "klaviyo" || section === "toki" || section === "amazon" || section === "account") {
    return `/brand-config?section=${section}`;
  }
  if (section === "settings-connections") return "/brand-config?section=settings-connections";
  return `/brand-config?section=${section}`;
}

export function parseAdminSectionPath(pathname, searchParams, options = {}) {
  const { isOnboardingRoute } = options;
  if (isOnboardingRoute?.()) return "onboarding";
  const pathMap = {
    "/": "dashboard",
    "/dashboard": "dashboard",
    "/orders-delivery": "orders-delivery",
    "/dashboard-pre": "dashboard-pre",
    "/brand-collect": "brand-collect",
    "/product-add": "product-add",
    "/segment-config": "segment-config",
    "/survey-campaigns": "survey-campaigns",
    "/hommio-intelligence": "hommio-intelligence",
    "/batches": "batches",
    "/campaigns": "campaigns",
    "/campaign-editor": "campaign-editor",
    "/recipes": "recipes",
    "/community": "community",
    "/points": "points",
    "/membership": "membership",
    "/quikr": "quikr",
    "/tracking": "tracking",
    "/discounts": "discounts",
  };
  if (pathMap[pathname]) return pathMap[pathname];
  const fromQuery = searchParams.get("section");
  if (fromQuery === "coupon-modes") return "shopify";
  if (fromQuery === "campaigns") return "discounts";
  const known = new Set([
    "dashboard",
    "orders-delivery",
    "brand-collect",
    "product-add",
    "discounts",
    "survey-campaigns",
    "segment-config",
    "shopify",
    "klaviyo",
    "toki",
    "amazon",
    "account",
    "settings-connections",
    "tracking",
    "batches",
    "campaigns",
    "campaign-editor",
    "recipes",
    "community",
    "points",
    "membership",
    "quikr",
    "hommio-intelligence",
  ]);
  if (fromQuery && known.has(fromQuery)) return fromQuery;
  return "dashboard";
}

if (typeof window !== "undefined") {
  window.BrandAdminNav = {
    CHANNEL_STORAGE_KEY,
    getStoredChannel,
    setStoredChannel,
    collectNavItemIds,
    buildBrandAdminNavGroups,
    SETTINGS_SECTION_IDS,
    PLACEHOLDER_SECTION_META,
    pathForAdminSection,
    parseAdminSectionPath,
  };
}