import { resolveShopifyAdminToken } from "../shopify/admin-token.js";
import { createHash } from "node:crypto";
import { ShopifyAdminAuthorizationError } from "../clients/shopify.client.js";
import { hasSecret } from "../clients/secrets.client.js";
import { getShopifyConfigByCustomerId } from "./customer-shopify-config.repo.js";

import { labeledPackSize, packInteger, shopifyDetails } from "./shopify-details.js";

type Variant = {
  id?: string;
  title?: string;
  sku: string | null;
  price: string;
  selectedOptions?: { name: string; value: string }[];
  unitPriceMeasurement?: { measuredType: string; quantityUnit: string; quantityValue: number } | null;
};
type Variants = { nodes: Variant[]; pageInfo?: { hasNextPage: boolean; endCursor: string | null } };
type Metafield = { type: string; value: string } | null;
interface ShopifyProduct {
  descriptionHtml: string;
  options: { name: string; values: string[] }[];
  publicSpecs: { type: string; value: string } | null;
  packSize?: Metafield;
  reviewRating?: Metafield;
  reviewCount?: Metafield;
  id: string;
  title: string;
  handle: string;
  tags: string[];
  vendor: string;
  productType: string;
  status: string;
  onlineStoreUrl: string | null;
  featuredImage: { url: string } | null;
  variants: Variants;
}

interface ShopifyPage {
  nodes: ShopifyProduct[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

const variantFields = `
  id title sku price
  selectedOptions { name value }
  unitPriceMeasurement { measuredType quantityUnit quantityValue }
`;

const query = `query CatalogForImport($cursor: String, $search: String) {
  products(first: 25, after: $cursor, sortKey: ID, query: $search) {
    nodes {
      id title handle tags vendor productType status onlineStoreUrl
      featuredImage { url }
      descriptionHtml options { name values }
      publicSpecs: metafield(namespace: "hommio", key: "public_specifications") { type value }
      packSize: metafield(namespace: "hommio", key: "units_per_pack") { type value }
      reviewRating: metafield(namespace: "reviews", key: "rating") { type value }
      reviewCount: metafield(namespace: "reviews", key: "rating_count") { type value }
      variants(first: 10) { nodes { ${variantFields} } pageInfo { hasNextPage endCursor } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

function shopifyPackSize(product: ShopifyProduct) {
  const metafield = product.packSize;
  const shared = metafield?.type === "number_integer" && /^\d+$/.test(metafield.value)
    ? packInteger(Number(metafield.value)) : null;
  const sizes = product.variants.nodes.map(variant => {
    const measurement = variant.unitPriceMeasurement;
    if (measurement?.measuredType === "COUNT" && measurement.quantityUnit === "ITEM") {
      const size = packInteger(measurement.quantityValue);
      if (size !== null) return size;
    }
    const optionSizes = new Set((variant.selectedOptions ?? []).flatMap(({ name, value }) => {
      const size = labeledPackSize(value, /^(?:pack(?: size)?|package size|box size|count)$/i.test(name.trim()));
      return size === null ? [] : [size];
    }));
    if (optionSizes.size > 1) return null;
    return optionSizes.values().next().value ?? labeledPackSize(variant.title ?? "") ?? shared;
  });
  const size = sizes[0] ?? null;
  return size !== null && sizes.every(value => value === size) ? size : null;
}

function productRatings({ reviewRating, reviewCount }: ShopifyProduct) {
  const missing = { shopifyRating: null, shopifyRatingCount: null };
  if (reviewRating?.type !== "rating" || reviewCount?.type !== "number_integer") return missing;
  try {
    const rating = JSON.parse(reviewRating.value) as { value?: unknown; scale_min?: unknown; scale_max?: unknown } | null;
    const score = Number(rating?.value);
    const count = Number(reviewCount.value);
    if (Number(rating?.scale_max) !== 5 || score < 1 || score > 5 || !Number.isFinite(score) ||
        !Number.isInteger(count) || count < 1 || count > 2147483647) return missing;
    return { shopifyRating: score, shopifyRatingCount: count };
  } catch {
    return missing;
  }
}

export async function shopifyCatalogSource(customerId: number) {
  const config = await getShopifyConfigByCustomerId(customerId, { activeOnly: true });
  if (!config || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(config.shop_domain) ||
      !/^20\d{2}-(01|04|07|10)$/.test(config.api_version) || !(await hasSecret(config.access_token_ref))) return null;
  return config;
}

export async function shopifyCatalogRequest(
  config: NonNullable<Awaited<ReturnType<typeof shopifyCatalogSource>>>,
  allowError: (path?: unknown[]) => boolean = () => false,
) {
  const token = await resolveShopifyAdminToken(config);
  const url = `https://${config.shop_domain}/admin/api/${config.api_version}/graphql.json`;
  return async function request<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401 || response.status === 403) {
      throw new ShopifyAdminAuthorizationError(`Shopify rejected the store authorization (HTTP ${response.status}). Reconnect Shopify and retry.`);
    }
    if (!response.ok) throw new Error(`Shopify product read failed (HTTP ${response.status}).`);
    const result = await response.json() as { data?: T; errors?: { path?: unknown[]; extensions?: { code?: string } }[] };
    const blockingErrors = result.errors?.filter(({ path }) => !allowError(path));
    if (blockingErrors?.some(({ extensions }) => extensions?.code === "ACCESS_DENIED")) {
      throw new ShopifyAdminAuthorizationError("Shopify denied catalog access. Check the app's product permissions.");
    }
    if (!result.data || blockingErrors?.length) {
      throw new Error("Shopify did not return an authorized product catalog.");
    }
    return result.data;
  };
}

export async function readShopifyCatalog(customerId: number, { dailyForShop }: { dailyForShop?: string } = {}) {
  const config = await shopifyCatalogSource(customerId);
  if (!config) throw new Error("Connect Shopify to continue");
  if (dailyForShop && config.shop_domain.toLowerCase() !== dailyForShop) throw new Error("Shopify store changed before the catalog sync.");
  const request = await shopifyCatalogRequest(config, path => path?.[0] === "products" && path[1] === "nodes" &&
    ["reviewRating", "reviewCount", "packSize"].includes(String(path[3])));
  const profileObservedAt = new Date().toISOString();
  const nodes: ShopifyProduct[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  for (let count = 0; count < 100; count++) {
    const {products: page}: {products: ShopifyPage} = await request(query, {cursor, ...(dailyForShop && {search: "status:active,draft"})});
    if (!Array.isArray(page?.nodes) || typeof page.pageInfo?.hasNextPage !== "boolean") {
      throw new Error("Shopify returned an incomplete product catalog.");
    }
    for (const product of page.nodes) {
      if (dailyForShop && product.status !== "ACTIVE") {
        if (product.status === "DRAFT") nodes.push(product);
        continue;
      }
      let tail = product.variants.pageInfo;
      const seen = new Set<string>();
      while (tail?.hasNextPage) {
        if (!tail.endCursor || seen.has(tail.endCursor)) throw new Error("Shopify returned an incomplete variant list.");
        seen.add(tail.endCursor);
        const next = await request<{product: {variants: Variants} | null}>(`query MoreVariants($id: ID!, $cursor: String!) {
          product(id: $id) { variants(first: 100, after: $cursor) { nodes { ${variantFields} } pageInfo { hasNextPage endCursor } } }
        }`, {id: product.id, cursor: tail.endCursor});
        if (!next.product?.variants.pageInfo) throw new Error("The Shopify product changed. Preview again.");
        product.variants.nodes.push(...next.product.variants.nodes);
        tail = next.product.variants.pageInfo;
      }
      nodes.push(product);
    }
    if (!page.pageInfo.hasNextPage) break;
    if (!page.pageInfo.endCursor || cursors.has(page.pageInfo.endCursor)) {
      throw new Error("Shopify returned an incomplete product catalog.");
    }
    if (count === 99) throw new Error("Shopify catalog exceeds the size of this import.");
    cursors.add(page.pageInfo.endCursor);
    cursor = page.pageInfo.endCursor;
  }
  const products = nodes.map(product => ({
    id: product.id,
    title: product.title,
    channel: "dtc" as const,
    status: product.status === "UNLISTED" ? "archived" : product.status.toLowerCase(),
    tags: product.tags,
    url: product.onlineStoreUrl,
    quikrDetails: shopifyDetails(product),
    quikrSource: `https://${config.shop_domain.toLowerCase()}/products/${encodeURIComponent(product.handle)}`,
    handle: product.handle,
    vendor: product.vendor,
    productType: product.productType,
    imageUrl: product.featuredImage?.url ?? null,
    price: product.variants.nodes[0]?.price ?? null,
    sku: product.variants.nodes[0]?.sku ?? null,
    packSize: shopifyPackSize(product),
    ...productRatings(product),
  }));
  if (dailyForShop && new Set(products.map(product => product.id)).size !== products.length)
    throw new Error("Shopify returned duplicate product IDs. Try the catalog sync again.");
  const binding = { shop: config.shop_domain.toLowerCase(), updatedAt: config.updated_at };
  const revision = createHash("sha256").update(JSON.stringify([binding, products])).digest("hex");
  if (!dailyForShop) return { products, revision, binding };
  // Only complete, unambiguous provider snapshots can withdraw a missing variant.
  const profileRows = nodes.flatMap(p => {
    if (p.status !== "ACTIVE" || !p.variants.pageInfo || p.variants.nodes.length===0) return [];
    const variants = p.variants.nodes.map(v => ({
      ref:v.id, sku:v.sku, options:Object.fromEntries((v.selectedOptions ?? []).map(o=>[o.name,o.value]))
    }));
    if (variants.some((v,i)=>!v.ref || !/^gid:\/\/shopify\/ProductVariant\/[0-9]+$/.test(v.ref)
      || !Array.isArray(p.variants.nodes[i].selectedOptions)
      || Object.keys(v.options).length!==p.variants.nodes[i].selectedOptions!.length)
      || new Set(variants.map(v=>v.ref)).size!==variants.length) return [];
    return [{gid:p.id,variants}];
  });
  return {products,revision,binding,profileRows,profileObservedAt};
}
