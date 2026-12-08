import { resolveShopifyAdminToken } from "../shopify/admin-token.js";
import { createHash } from "node:crypto";
import { hasSecret } from "../clients/secrets.client.js";
import { getShopifyConfigByCustomerId } from "./customer-shopify-config.repo.js";

import { shopifyDetails } from "./shopify-details.js";

type Variants = { nodes: { title?: string; sku: string | null; price: string }[]; pageInfo?: { hasNextPage: boolean; endCursor: string | null } };
type Metafield = { type: string; value: string } | null;
interface ShopifyProduct {
  descriptionHtml: string;
  options: { name: string; values: string[] }[];
  publicSpecs: { type: string; value: string } | null;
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

const query = `query CatalogForImport($cursor: String, $search: String) {
  products(first: 25, after: $cursor, sortKey: ID, query: $search) {
    nodes {
      id title handle tags vendor productType status onlineStoreUrl
      featuredImage { url }
      descriptionHtml options { name values }
      publicSpecs: metafield(namespace: "hommio", key: "public_specifications") { type value }
      reviewRating: metafield(namespace: "reviews", key: "rating") { type value }
      reviewCount: metafield(namespace: "reviews", key: "rating_count") { type value }
      variants(first: 15) { nodes { title sku price } pageInfo { hasNextPage endCursor } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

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

export async function readShopifyCatalog(customerId: number, { dailyForShop }: { dailyForShop?: string } = {}) {
  const config = await shopifyCatalogSource(customerId);
  if (!config) throw new Error("Connect Shopify to continue");
  if (dailyForShop && config.shop_domain.toLowerCase() !== dailyForShop) throw new Error("Shopify store changed before the catalog sync.");
  const token = await resolveShopifyAdminToken(config);
  const url = `https://${config.shop_domain}/admin/api/${config.api_version}/graphql.json`;
  async function request<T>(query: string, variables: Record<string,unknown>): Promise<T> {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Shopify product read failed. Check the store connection and product access.");
    const result = await response.json() as { data?: T; errors?: { path?: unknown[] }[] };
    if (!result.data || result.errors?.some(({ path }) => path?.[0] !== "products" || path[1] !== "nodes" ||
        (path[3] !== "reviewRating" && path[3] !== "reviewCount"))) {
      throw new Error("Shopify did not return an authorized product catalog.");
    }
    return result.data;
  }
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
          product(id: $id) { variants(first: 100, after: $cursor) { nodes { title sku price } pageInfo { hasNextPage endCursor } } }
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
    ...productRatings(product),
  }));
  if (dailyForShop && new Set(products.map(product => product.id)).size !== products.length)
    throw new Error("Shopify returned duplicate product IDs. Try the catalog sync again.");
  const revision = createHash("sha256").update(JSON.stringify(products)).digest("hex");
  return { products, revision };
}
