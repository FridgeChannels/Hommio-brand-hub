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

export const ANALYTICS_BOARDS = ["Overview", "Conversion", "Quikr", "Utility", "Belonging", "Rewards", "Business"];

function boardSection(board) {
  return board === "Overview" ? "dashboard" : `analytics-${board.toLowerCase()}`;
}

export function analyticsBoard(section) {
  return ANALYTICS_BOARDS.find(board => boardSection(board) === section);
}

export function buildBrandAdminNavGroups({ channel }) {
  const resources = [
    { id: "product-add", label: "Products" },
    { id: "quikr", label: "Quikr" },
    { id: "survey-campaigns", label: "Survey Content" },
    { id: "community", label: "Community" },
    { id: "points", label: "Points" },
    { id: "discounts", label: "Rewards" },
    { id: "membership", label: "Membership" },
    { id: "recipes", label: "Shopping List" },
  ];
  return [
    { label: "Orders", items: [{ id: "orders-delivery", label: "Orders" }] },
    { label: "Resources", items: resources.filter(item => channel !== "amazon" || !DTC_ONLY_SECTIONS.has(item.id)) },
    { label: "Magnets", items: [
      { id: "batches", label: "Batches" },
      { id: "campaigns", label: "Campaign", activeMatch: ["campaigns", "campaign-editor"] },
      { id: "preview-publish", label: "Preview & Publish" },
    ] },
    { label: "Analytics", items: ANALYTICS_BOARDS
      .filter(board => channel !== "amazon" || board !== "Rewards")
      .map(board => ({ id: boardSection(board), label: board })) },
    { label: "Settings", items: [
      { id: "brand-collect", label: "Brand Identity" },
      { id: "settings-connections", label: "Integrations", activeMatch: ["settings-connections", "shopify", "klaviyo", "toki", "amazon", "account", "tracking"] },
    ] },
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
  const board = analyticsBoard(section);
  if (board) return `/analytics?board=${board.toLowerCase()}`;
  if (section === "setup-status" || section === "preview-publish") return `/${section}`;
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
  if (pathname === "/analytics") {
    const board = ANALYTICS_BOARDS.find(item => item.toLowerCase() === searchParams.get("board"));
    return board ? boardSection(board) : "dashboard";
  }
  const pathMap = {
    "/setup-status": "setup-status",
    "/preview-publish": "preview-publish",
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
    analyticsBoard,
    buildBrandAdminNavGroups,
    SETTINGS_SECTION_IDS,
    PLACEHOLDER_SECTION_META,
    pathForAdminSection,
    parseAdminSectionPath,
  };
}
