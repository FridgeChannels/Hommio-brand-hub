import { shopifyGraphql } from "../clients/shopify.client.js";
import { readCompleteRedeemCodes, type CodesConnection } from "./discount-codes.api.js";
import { buildShopifyCouponDisplay, type ShopifyCouponDisplay } from "./coupon-display.js";
import {
  inferDistributionModeFromShopifyUsageLimit,
  type CampaignStatus,
  type CouponDistributionMode,
  type DiscountTarget,
  type DiscountType,
  type FreeShippingRules,
  type ShopifyCombinesWith,
} from "../coupons/coupon.types.js";

const COMBINES_WITH_FIELDS = `
    combinesWith {
      productDiscounts
      orderDiscounts
      shippingDiscounts
    }
`;

const COUPON_DISPLAY_FIELDS = `
    asyncUsageCount
    codes(first: 2) { nodes { id code asyncUsageCount } pageInfo { hasNextPage endCursor } }
    discountClasses
    context { __typename }
    summary
`;

const CODE_DISCOUNT_FIELDS = `
  __typename
  ... on DiscountCodeBasic {
    ${COUPON_DISPLAY_FIELDS}
    title
    status
    startsAt
    endsAt
    appliesOncePerCustomer
    usageLimit
    ${COMBINES_WITH_FIELDS}
    customerGets {
      appliesOnOneTimePurchase
      items {
        __typename
        ... on AllDiscountItems { allItems }
        ... on DiscountProducts {
          products(first: 10) { nodes { id } pageInfo { hasNextPage endCursor } }
        }
      }
      value {
        __typename
        ... on DiscountPercentage { percentage }
        ... on DiscountAmount {
          amount { amount currencyCode }
          appliesOnEachItem
        }
      }
    }
    minimumRequirement {
      __typename
      ... on DiscountMinimumSubtotal {
        greaterThanOrEqualToSubtotal { amount currencyCode }
      }
      ... on DiscountMinimumQuantity {
        greaterThanOrEqualToQuantity
      }
    }
  }
  ... on DiscountCodeFreeShipping {
    ${COUPON_DISPLAY_FIELDS}
    title
    status
    startsAt
    endsAt
    appliesOncePerCustomer
    usageLimit
    ${COMBINES_WITH_FIELDS}
    destinationSelection {
      __typename
      ... on DiscountCountryAll {
        allCountries
      }
      ... on DiscountCountries {
        countries
      }
    }
    maximumShippingPrice {
      amount
      currencyCode
    }
    minimumRequirement {
      __typename
      ... on DiscountMinimumSubtotal {
        greaterThanOrEqualToSubtotal { amount currencyCode }
      }
      ... on DiscountMinimumQuantity {
        greaterThanOrEqualToQuantity
      }
    }
  }
  ... on DiscountCodeBxgy {
    ${COUPON_DISPLAY_FIELDS}
    title
    status
    startsAt
    endsAt
    appliesOncePerCustomer
    usageLimit
    ${COMBINES_WITH_FIELDS}
    customerBuys {
      value {
        __typename
        ... on DiscountQuantity { quantity }
      }
    }
    customerGets {
      value {
        __typename
        ... on DiscountOnQuantity {
          effect {
            __typename
            ... on DiscountPercentage { percentage }
          }
          quantity { quantity }
        }
      }
    }
  }
`;

const FETCH_CODE_DISCOUNT_NODES = `
  query FetchCodeDiscountNodes($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on DiscountCodeNode {
        id
        codeDiscount {
          ${CODE_DISCOUNT_FIELDS}
        }
      }
    }
  }
`;

const LIST_CODE_DISCOUNT_NODES = `
  query ListCodeDiscountNodes($first: Int!, $after: String) {
    codeDiscountNodes: discountNodes(first: $first, after: $after, query: "method:code") {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        codeDiscount: discount {
          ${CODE_DISCOUNT_FIELDS}
        }
      }
    }
  }
`;

export interface ShopifyCampaignSnapshot {
  nodeId: string;
  title: string;
  discountType: DiscountType;
  value: number | null;
  currencyCode: string | null;
  minPurchaseAmount: number | null;
  minPurchaseQuantity: number | null;
  usageLimit: number | null;
  oncePerCustomer: boolean;
  shopifyUsageLimit: number | null;
  distributionMode: CouponDistributionMode;
  discountTarget: DiscountTarget | null;
  combinesWith: ShopifyCombinesWith | null;
  freeShippingRules: FreeShippingRules | null;
  startsAt: string | null;
  endsAt: string | null;
  // The issuer only distinguishes active and paused. Keep Shopify's state for the catalog.
  shopifyStatus?: string;
  status: CampaignStatus;
  noAvailableCodes?: boolean;
  shopifyDisplay?: ShopifyCouponDisplay;
  // Server-only. Display previews are deliberately limited to the first two codes.
  inventory?: {
    limit: number | null;
    used: number;
    once: boolean;
    codes: Awaited<ReturnType<typeof readCompleteRedeemCodes>>;
  };
}

type ShopifyCustomerGets = {
  items?: { __typename?: string } | null;
  value?: {
    __typename?: string;
    percentage?: number;
    amount?: { amount?: string; currencyCode?: string };
    appliesOnEachItem?: boolean;
  } | null;
};

type ShopifyMinimumRequirement = {
  __typename?: string;
  greaterThanOrEqualToSubtotal?: { amount?: string | null } | null;
  greaterThanOrEqualToQuantity?: string | number | null;
} | null;

/** Only Shopify ACTIVE maps to FC active; all other Shopify states → paused. */
export function mapShopifyCampaignStatus(status: string): CampaignStatus {
  return status === "ACTIVE" ? "active" : "paused";
}

function parseMinPurchase(minimumRequirement?: ShopifyMinimumRequirement): number | null {
  if (minimumRequirement?.__typename === "DiscountMinimumSubtotal") {
    const amount = minimumRequirement.greaterThanOrEqualToSubtotal?.amount;
    if (amount == null || amount === "") return null;
    const n = Number(amount);
    return Number.isNaN(n) ? null : n;
  }
  return null;
}

export function parseMinPurchaseQuantity(
  minimumRequirement?: ShopifyMinimumRequirement,
): number | null {
  if (minimumRequirement?.__typename === "DiscountMinimumQuantity") {
    const quantity = minimumRequirement.greaterThanOrEqualToQuantity;
    if (quantity == null || quantity === "") return null;
    const n = Number(quantity);
    return Number.isNaN(n) ? null : n;
  }
  return null;
}

function parseMinimumRequirements(minimumRequirement?: ShopifyMinimumRequirement): {
  minPurchaseAmount: number | null;
  minPurchaseQuantity: number | null;
} {
  return {
    minPurchaseAmount: parseMinPurchase(minimumRequirement),
    minPurchaseQuantity: parseMinPurchaseQuantity(minimumRequirement),
  };
}

/**
 * Shopify 对 percentage 的「整单 / 全商品」在 API 上结构相同，仅当限定商品/集合时可推断为 product。
 * fixed_amount 通过 appliesOnEachItem 区分 product / order。
 */
export function parseDiscountTargetFromCustomerGets(
  discountType: DiscountType,
  customerGets?: ShopifyCustomerGets | null,
): DiscountTarget | null {
  if (discountType !== "percentage" && discountType !== "fixed_amount") {
    return null;
  }

  const itemsTypename = customerGets?.items?.__typename;
  const valueNode = customerGets?.value;

  if (discountType === "fixed_amount" && valueNode?.__typename === "DiscountAmount") {
    return valueNode.appliesOnEachItem ? "product" : "order";
  }

  if (
    discountType === "percentage"
    && (itemsTypename === "DiscountProducts" || itemsTypename === "DiscountCollections")
  ) {
    return "product";
  }

  return null;
}

function parseCurrencyCode(
  discountType: DiscountType,
  customerGets?: ShopifyCustomerGets | null,
): string | null {
  if (discountType !== "fixed_amount") return null;
  const valueNode = customerGets?.value;
  if (valueNode?.__typename !== "DiscountAmount") return null;
  const code = valueNode.amount?.currencyCode;
  return code?.trim() ? code : null;
}

export function parseCombinesWithFromShopify(
  codeDiscount: Record<string, unknown>,
): ShopifyCombinesWith | null {
  const raw = codeDiscount.combinesWith as {
    productDiscounts?: boolean;
    orderDiscounts?: boolean;
    shippingDiscounts?: boolean;
  } | null | undefined;
  if (!raw) return null;
  return {
    productDiscounts: Boolean(raw.productDiscounts),
    orderDiscounts: Boolean(raw.orderDiscounts),
    shippingDiscounts: Boolean(raw.shippingDiscounts),
  };
}

export function parseFreeShippingRulesFromShopify(
  codeDiscount: Record<string, unknown>,
): FreeShippingRules | null {
  const destinationSelection = codeDiscount.destinationSelection as {
    __typename?: string;
    allCountries?: boolean;
    countries?: string[] | null;
    includeRestOfWorld?: boolean | null;
  } | null | undefined;

  let shippingDestination: FreeShippingRules["shippingDestination"];
  if (destinationSelection?.__typename === "DiscountCountries") {
    shippingDestination = {
      mode: "countries",
      countries: destinationSelection.countries ?? [],
      includeRestOfWorld: destinationSelection.includeRestOfWorld ?? false,
    };
  } else {
    shippingDestination = {
      mode: "all",
      countries: null,
      includeRestOfWorld: null,
    };
  }

  const rawMaxPrice = codeDiscount.maximumShippingPrice as {
    amount?: string | number | null;
    currencyCode?: string | null;
  } | null | undefined;

  let maximumShippingPrice: FreeShippingRules["maximumShippingPrice"] = null;
  if (rawMaxPrice?.amount != null && rawMaxPrice.amount !== "") {
    const amount = Number(rawMaxPrice.amount);
    if (!Number.isNaN(amount)) {
      maximumShippingPrice = {
        amount,
        currencyCode: rawMaxPrice.currencyCode?.trim() ? rawMaxPrice.currencyCode : null,
      };
    }
  }

  return { shippingDestination, maximumShippingPrice };
}

function singleUsePoolSpent(codes: CodesConnection["nodes"]): boolean {
  return codes.every(code => code !== null && code.asyncUsageCount > 0);
}

function buildSnapshotBase(
  nodeId: string,
  codeDiscount: Record<string, unknown>,
  fields: Omit<
    ShopifyCampaignSnapshot,
    | "nodeId"
    | "title"
    | "startsAt"
    | "endsAt"
    | "status"
    | "oncePerCustomer"
    | "shopifyUsageLimit"
    | "distributionMode"
    | "combinesWith"
  >,
): ShopifyCampaignSnapshot {
  const startsAt = (codeDiscount.startsAt as string | null | undefined) ?? null;
  const endsAt = (codeDiscount.endsAt as string | null | undefined) ?? null;
  const shopifyStatus = String(codeDiscount.status ?? "PAUSED").toLowerCase();
  const status = mapShopifyCampaignStatus(shopifyStatus.toUpperCase());
  const oncePerCustomer = Boolean(codeDiscount.appliesOncePerCustomer ?? true);
  const shopifyUsageLimit = parseNullableNumber(codeDiscount.usageLimit);
  // A preview only contains the first two codes. Only flag conclusive stock issues.
  const codes = codeDiscount.codes as CodesConnection | undefined;
  const complete = codes?.pageInfo?.hasNextPage === false && Array.isArray(codes.nodes);
  const noAvailableCodes = shopifyUsageLimit === 1
    ? complete && singleUsePoolSpent(codes.nodes)
    : (shopifyUsageLimit !== null && typeof codeDiscount.asyncUsageCount === "number"
      && codeDiscount.asyncUsageCount >= shopifyUsageLimit) || (complete && codes.nodes.length === 0);

  const snapshot: ShopifyCampaignSnapshot = {
    nodeId,
    title: String(codeDiscount.title ?? ""),
    startsAt,
    endsAt,
    shopifyStatus,
    status,
    ...(noAvailableCodes && {noAvailableCodes:true}),
    oncePerCustomer,
    shopifyUsageLimit,
    distributionMode: inferDistributionModeFromShopifyUsageLimit(shopifyUsageLimit),
    combinesWith: parseCombinesWithFromShopify(codeDiscount),
    ...fields,
  };
  return { ...snapshot, shopifyDisplay: buildShopifyCouponDisplay(snapshot, codeDiscount) };
}

// Never infer item coverage from the discount title, class or appliesOnEachItem.
type ProductPage = { nodes: { id: string }[]; pageInfo?: { hasNextPage: boolean; endCursor?: string } };
type DiscountItems = { __typename?: string; allItems?: boolean; products?: ProductPage };
const moreProducts = `
  query MoreDiscountProducts($id: ID!, $after: String!) {
    node(id: $id) {
      ... on DiscountCodeNode {
        codeDiscount {
          ... on DiscountCodeBasic {
            customerGets { items {
              ... on DiscountProducts { products(first: 100, after: $after) { nodes { id } pageInfo { hasNextPage endCursor } } }
            } }
          }
        }
      }
    }
  }
`;

async function captureQuikrScope(snapshot: ShopifyCampaignSnapshot, raw: Record<string, unknown> | null | undefined,
  shop: string, token: string, version: string) {
  const gets = raw?.customerGets as { appliesOnOneTimePurchase?: boolean; items?: DiscountItems } | undefined;
  const items = gets?.items;
  if (!snapshot.shopifyDisplay || raw?.__typename !== "DiscountCodeBasic" || raw.status !== "ACTIVE" ||
      (raw.context as { __typename?: string })?.__typename !== "DiscountBuyerSelectionAll" ||
      gets?.appliesOnOneTimePurchase !== true || !items) return;
  const minimum = raw.minimumRequirement as { __typename?: string; greaterThanOrEqualToSubtotal?: { currencyCode?: string } } | null;
  const rules: NonNullable<ShopifyCouponDisplay["quikr"]> = { discountTarget: "order" };
  if (minimum) {
    const currencyCode = minimum.greaterThanOrEqualToSubtotal?.currencyCode;
    if (minimum.__typename === "DiscountMinimumSubtotal" && snapshot.minPurchaseAmount != null &&
        Number.isFinite(snapshot.minPurchaseAmount) && snapshot.minPurchaseAmount >= 0 && currencyCode && /^[A-Z]{3}$/.test(currencyCode)) {
      rules.minPurchaseAmount = snapshot.minPurchaseAmount;
      rules.currencyCode = currencyCode;
    } else if (minimum.__typename === "DiscountMinimumQuantity" && snapshot.minPurchaseQuantity != null &&
        Number.isSafeInteger(snapshot.minPurchaseQuantity) && snapshot.minPurchaseQuantity > 0) {
      rules.minPurchaseQuantity = snapshot.minPurchaseQuantity;
    } else return;
  }
  if (snapshot.endsAt) rules.validUntil = snapshot.endsAt;
  if (items.__typename === "DiscountProducts") {
    const ids = new Set<string>();
    const cursors = new Set<string>();
    let page = items.products;
    while (page) {
      for (const { id } of page.nodes) if (/^gid:\/\/shopify\/Product\/\d+$/.test(id)) ids.add(id);
      if (!page.pageInfo?.hasNextPage) break;
      const after = page.pageInfo.endCursor;
      if (!after || cursors.has(after)) return;
      cursors.add(after);
      const data = await shopifyGraphql<{ node?: { codeDiscount?: { customerGets?: { items?: DiscountItems } } } }>(
        shop, token, moreProducts, { id: snapshot.nodeId, after }, version);
      page = data.node?.codeDiscount?.customerGets?.items?.products;
    }
    if (!page || !ids.size) return;
    rules.discountTarget = "product";
    rules.productGids = [...ids];
  } else if (items.__typename !== "AllDiscountItems" || items.allItems !== true) return;
  snapshot.shopifyDisplay.quikr = rules;
}

function parseNullableNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isNaN(n) ? null : n;
}

function parseCodeDiscount(
  nodeId: string,
  codeDiscount: Record<string, unknown> | null | undefined,
): ShopifyCampaignSnapshot | null {
  if (!codeDiscount?.__typename) return null;

  const typename = codeDiscount.__typename as string;
  const minimumRequirement = codeDiscount.minimumRequirement as ShopifyMinimumRequirement;

  if (typename === "DiscountCodeBasic") {
    const customerGets = codeDiscount.customerGets as ShopifyCustomerGets | undefined;
    const valueNode = customerGets?.value;
    const minimumRequirements = parseMinimumRequirements(minimumRequirement);

    if (valueNode?.__typename === "DiscountPercentage") {
      return buildSnapshotBase(nodeId, codeDiscount, {
        discountType: "percentage",
        value: Math.round((valueNode.percentage ?? 0) * 1000) / 10,
        currencyCode: null,
        ...minimumRequirements,
        usageLimit: null,
        discountTarget: parseDiscountTargetFromCustomerGets("percentage", customerGets),
        freeShippingRules: null,
      });
    }

    if (valueNode?.__typename === "DiscountAmount") {
      const amount = valueNode.amount?.amount;
      return buildSnapshotBase(nodeId, codeDiscount, {
        discountType: "fixed_amount",
        value: amount != null ? Number(amount) : null,
        currencyCode: parseCurrencyCode("fixed_amount", customerGets),
        ...minimumRequirements,
        usageLimit: null,
        discountTarget: parseDiscountTargetFromCustomerGets("fixed_amount", customerGets),
        freeShippingRules: null,
      });
    }

    return null;
  }

  if (typename === "DiscountCodeFreeShipping") {
    return buildSnapshotBase(nodeId, codeDiscount, {
      discountType: "free_shipping",
      value: null,
      currencyCode: null,
      ...parseMinimumRequirements(minimumRequirement),
      usageLimit: null,
      discountTarget: null,
      freeShippingRules: parseFreeShippingRulesFromShopify(codeDiscount),
    });
  }

  if (typename === "DiscountCodeBxgy") {
    const customerBuys = codeDiscount.customerBuys as {
      value?: { quantity?: string | number };
    } | undefined;
    const customerGets = codeDiscount.customerGets as {
      value?: {
        effect?: { percentage?: number };
        quantity?: { quantity?: string | number };
      };
    } | undefined;

    const buyQty = Number(customerBuys?.value?.quantity ?? 1);
    const getQty = Number(customerGets?.value?.quantity?.quantity ?? 1);
    const getPercent = Math.round((customerGets?.value?.effect?.percentage ?? 1) * 1000) / 10;
    const minimumRequirements = parseMinimumRequirements(minimumRequirement);

    return buildSnapshotBase(nodeId, codeDiscount, {
      discountType: "buy_x_get_y",
      value: getPercent,
      currencyCode: null,
      minPurchaseAmount: Number.isNaN(getQty) ? null : getQty,
      minPurchaseQuantity: minimumRequirements.minPurchaseQuantity,
      usageLimit: Number.isNaN(buyQty) ? null : buyQty,
      discountTarget: null,
      freeShippingRules: null,
    });
  }

  return null;
}

type FetchCodeDiscountNodesResponse = {
  nodes: Array<{
    id?: string;
    codeDiscount?: Record<string, unknown> | null;
  } | null>;
};

const NODE_ID_BATCH_SIZE = 25;
const LIST_PAGE_SIZE = 25;
const DISCOUNT_API_VERSION = "2026-10";

async function loadInventory(snapshot: ShopifyCampaignSnapshot, raw: Record<string, unknown>,
  shopDomain: string, accessToken: string, version = DISCOUNT_API_VERSION) {
  const used = raw.asyncUsageCount;
  if (typeof used !== "number" || !Number.isSafeInteger(used) || used < 0)
    throw new Error("Shopify returned incomplete discount codes.");
  snapshot.inventory = {
    limit: snapshot.shopifyUsageLimit, used, once: snapshot.oncePerCustomer,
    codes: await readCompleteRedeemCodes(shopDomain,accessToken,version,snapshot.nodeId,raw.codes as CodesConnection),
  };
  // A discount's aggregate usage cannot tell us which single-use codes remain.
  if (snapshot.shopifyUsageLimit === 1 && singleUsePoolSpent(snapshot.inventory.codes)) {
    snapshot.noAvailableCodes = true;
  }
}

type ListCodeDiscountNodesResponse = {
  codeDiscountNodes: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: Array<{
      id?: string;
      codeDiscount?: Record<string, unknown> | null;
    } | null>;
  };
};

export async function fetchAllShopifyCodeDiscountSnapshots(
  shopDomain: string,
  accessToken: string,
  apiVersion?: string,
  inventoryIds?: ReadonlySet<string>,
): Promise<{ snapshots: Map<string, ShopifyCampaignSnapshot>; skipped: number }> {
  const snapshots = new Map<string, ShopifyCampaignSnapshot>();
  const cursors = new Set<string>();
  let skipped = 0;
  let after: string | null = null;

  while (true) {
    const data: ListCodeDiscountNodesResponse = await shopifyGraphql<ListCodeDiscountNodesResponse>(
      shopDomain,
      accessToken,
      LIST_CODE_DISCOUNT_NODES,
      { first: LIST_PAGE_SIZE, after },
      apiVersion ?? DISCOUNT_API_VERSION,
    );

    const connection: ListCodeDiscountNodesResponse["codeDiscountNodes"] = data.codeDiscountNodes;
    for (const node of connection.nodes) {
      if (!node?.id) continue;
      const parsed = parseCodeDiscount(node.id, node.codeDiscount);
      if (!parsed) {
        skipped += 1;
        continue;
      }
      if (inventoryIds?.has(node.id)) await loadInventory(parsed,node.codeDiscount!,shopDomain,accessToken,apiVersion);
      await captureQuikrScope(parsed, node.codeDiscount, shopDomain, accessToken, apiVersion ?? DISCOUNT_API_VERSION);
      snapshots.set(node.id, parsed);
    }

    if (!connection.pageInfo.hasNextPage) break;

    const nextCursor = connection.pageInfo.endCursor;
    if (!nextCursor || cursors.has(nextCursor)) {
      throw new Error("Shopify returned an incomplete discount list.");
    }
    cursors.add(nextCursor);
    after = nextCursor;
  }

  return { snapshots, skipped };
}

export async function fetchShopifyCodeDiscountSnapshotsByNodeIds(
  shopDomain: string,
  accessToken: string,
  nodeIds: string[],
  apiVersion?: string,
  withInventory = false,
): Promise<Map<string, ShopifyCampaignSnapshot>> {
  const snapshots = new Map<string, ShopifyCampaignSnapshot>();
  if (nodeIds.length === 0) return snapshots;

  for (let i = 0; i < nodeIds.length; i += NODE_ID_BATCH_SIZE) {
    const batch = nodeIds.slice(i, i + NODE_ID_BATCH_SIZE);
    const data: FetchCodeDiscountNodesResponse = await shopifyGraphql<FetchCodeDiscountNodesResponse>(
      shopDomain,
      accessToken,
      FETCH_CODE_DISCOUNT_NODES,
      { ids: batch },
      apiVersion ?? DISCOUNT_API_VERSION,
    );

    for (const node of data.nodes) {
      if (!node?.id) continue;
      const parsed = parseCodeDiscount(node.id, node.codeDiscount);
      if (!parsed) continue;
      if (withInventory) await loadInventory(parsed,node.codeDiscount!,shopDomain,accessToken,apiVersion);
      await captureQuikrScope(parsed, node.codeDiscount, shopDomain, accessToken, apiVersion ?? DISCOUNT_API_VERSION);
      snapshots.set(node.id, parsed);
    }
  }

  return snapshots;
}
