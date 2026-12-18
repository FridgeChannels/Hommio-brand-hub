import type { DiscountTarget, DiscountType, FreeShippingRules, ShopifyCombinesWith, FcCouponCampaign } from "../coupons/coupon.types.js";

export interface ShopifyCouponDisplay {
  codes: string[];
  hasMoreCodes: boolean;
  quikr?: {
    discountTarget: "order" | "product";
    productGids?: string[];
    validUntil?: string;
    minPurchaseAmount?: number;
    currencyCode?: string;
    minPurchaseQuantity?: number;
  };
  type: string;
  classes: string[];
  details: string[];
}

interface DiscountRules {
  discountType: DiscountType;
  value: number | null;
  currencyCode: string | null;
  minPurchaseAmount: number | null;
  minPurchaseQuantity: number | null;
  usageLimit: number | null;
  shopifyUsageLimit: number | null;
  oncePerCustomer: boolean;
  discountTarget: DiscountTarget | null;
  freeShippingRules: FreeShippingRules | null;
  combinesWith: ShopifyCombinesWith | null;
  startsAt: string | null;
  endsAt: string | null;
}

interface ShopifyDisplayFields {
  codes?: { nodes?: { code?: string }[]; pageInfo?: { hasNextPage?: boolean } };
  summary?: string;
  discountClasses?: string[];
  context?: { __typename?: string };
  minimumRequirement?: { greaterThanOrEqualToSubtotal?: { currencyCode?: string } };
}

const discountClasses = {
  ORDER: "Order discount",
  PRODUCT: "Product discount",
  SHIPPING: "Shipping discount",
} as const;
const customerEligibility: Record<string, string> = {
  DiscountBuyerSelectionAll: "All customers",
  DiscountCustomers: "Selected customers",
  DiscountCustomerSegments: "Selected customer segments",
  DiscountMarkets: "Selected markets",
};
const regions = new Intl.DisplayNames("en", { type: "region" });

function money(amount: number, currency?: string | null): string {
  return currency && /^[A-Z]{3}$/.test(currency)
    ? amount.toLocaleString("en-US", { style: "currency", currency })
    : amount.toLocaleString("en-US");
}

export function buildShopifyCouponDisplay(rules: DiscountRules, remote?: ShopifyDisplayFields): ShopifyCouponDisplay {
  const inferredClass = rules.discountType === "free_shipping" ? "SHIPPING"
    : rules.discountType === "buy_x_get_y" || rules.discountTarget === "product" ? "PRODUCT"
    : rules.discountTarget === "order" ? "ORDER" : null;
  const classes = (remote?.discountClasses ?? (inferredClass ? [inferredClass] : []))
    .filter((value): value is keyof typeof discountClasses => Object.hasOwn(discountClasses, value))
    .map(value => discountClasses[value]);
  const type = rules.discountType === "free_shipping" ? "Free shipping"
    : rules.discountType === "buy_x_get_y" ? "Buy X get Y"
    : classes.includes(discountClasses.PRODUCT) ? "Amount off products"
    : classes.includes(discountClasses.ORDER) ? "Amount off order"
    : rules.discountType === "fixed_amount" ? "Fixed amount discount" : "Percentage discount";

  const details: string[] = [];
  const summary = remote?.summary?.trim();
  if (summary && summary.toLowerCase() !== type.toLowerCase()) details.push(summary);
  else if (rules.discountType === "percentage" && rules.value != null) details.push(`${rules.value}% off`);
  else if (rules.discountType === "fixed_amount" && rules.value != null) details.push(`${money(rules.value, rules.currencyCode)} off`);
  else if (rules.discountType === "buy_x_get_y" && rules.value != null && rules.usageLimit != null && rules.minPurchaseAmount != null) {
    details.push(`Buy ${rules.usageLimit}, get ${rules.minPurchaseAmount} at ${rules.value}% off`);
  }
  const eligibility = customerEligibility[remote?.context?.__typename ?? ""];
  if (eligibility) details.push(eligibility);
  const shipping = rules.freeShippingRules;
  if (shipping?.shippingDestination.mode === "countries") {
    const countries = (shipping.shippingDestination.countries ?? []).map(code => /^[A-Z]{2}$/.test(code) ? regions.of(code) ?? code : code);
    if (shipping.shippingDestination.includeRestOfWorld) countries.push("Rest of world");
    if (countries.length) details.push(countries.join(", "));
  }
  if (shipping?.maximumShippingPrice) {
    const { amount, currencyCode } = shipping.maximumShippingPrice;
    details.push(`Exclude shipping rates over ${money(amount, currencyCode)}`);
  }
  if (rules.discountType !== "buy_x_get_y" && rules.minPurchaseAmount != null) {
    const currency = remote?.minimumRequirement?.greaterThanOrEqualToSubtotal?.currencyCode
      ?? rules.currencyCode ?? shipping?.maximumShippingPrice?.currencyCode;
    details.push(`Minimum purchase of ${money(rules.minPurchaseAmount, currency)}`);
  }
  if (rules.minPurchaseQuantity != null) details.push(`Minimum quantity of ${rules.minPurchaseQuantity}`);

  const uses = rules.shopifyUsageLimit;
  if (uses != null) details.push(`Limit of ${uses} ${uses === 1 ? "use" : "uses"}${rules.oncePerCustomer ? ", one per customer" : ""}`);
  else if (rules.oncePerCustomer) details.push("One use per customer");
  if (rules.combinesWith) {
    const combinations = Object.entries(rules.combinesWith).flatMap(([key, allowed]) =>
      allowed ? [key.replace("Discounts", " discounts")] : []);
    details.push(combinations.length ? `Combines with ${combinations.join(", ")}` : "Can’t combine with other discounts");
  }
  const start = rules.startsAt?.slice(0, 10), end = rules.endsAt?.slice(0, 10);
  if (start) details.push(`Active from ${start}${end ? ` to ${end}` : ""}`);
  else if (end) details.push(`Active through ${end}`);

  return {
    codes: [...new Set(remote?.codes?.nodes?.flatMap(node => node.code ? [node.code] : []) ?? [])],
    hasMoreCodes: remote?.codes?.pageInfo?.hasNextPage === true,
    type, classes, details: [...new Set(details)],
  };
}

export function savedDiscountDisplay(campaign: (FcCouponCampaign & { synced_codes?: {code:string}[]; local_codes?: {code:string}[] }) | undefined) {
  if (!campaign?.discount_type) return undefined;
  const display = buildShopifyCouponDisplay({
    discountType: campaign.discount_type, discountTarget: campaign.discount_target,
    value: campaign.value, currencyCode: campaign.currency_code,
    minPurchaseAmount: campaign.min_purchase_amount, minPurchaseQuantity: campaign.min_purchase_quantity,
    usageLimit: campaign.usage_limit, shopifyUsageLimit: campaign.shopify_usage_limit,
    oncePerCustomer: campaign.once_per_customer, combinesWith: campaign.shopify_combines_with,
    freeShippingRules: campaign.shopify_free_shipping_rules, startsAt: campaign.starts_at, endsAt: campaign.ends_at,
  });
  const storedCodes = campaign.shopify_discount_node_id ? campaign.synced_codes : campaign.local_codes;
  const codes = [...new Set((storedCodes ?? []).map(row => row.code))];
  return {...display,codes:codes.slice(0,2),hasMoreCodes:codes.length > 2};
}
