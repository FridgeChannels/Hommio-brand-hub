import { createHash } from "node:crypto";
import { hasSecret, resolveSecret } from "../clients/secrets.client.js";
import { getShopifyConfigByCustomerId } from "./customer-shopify-config.repo.js";

interface ShopifyProduct {
  id: string;
  title: string;
  handle: string;
  tags: string[];
  vendor: string;
  productType: string;
  status: string;
  onlineStoreUrl: string | null;
  featuredImage: { url: string } | null;
  variants: { nodes: { sku: string | null; price: string }[] };
}

interface ShopifyPage {
  nodes: ShopifyProduct[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

const query = `query CatalogForImport($cursor: String) {
  products(first: 100, after: $cursor, sortKey: ID) {
    nodes {
      id title handle tags vendor productType status onlineStoreUrl
      featuredImage { url }
      variants(first: 1) { nodes { sku price } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

export async function shopifyCatalogSource(customerId: number) {
  const config = await getShopifyConfigByCustomerId(customerId, { activeOnly: true });
  if (!config || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(config.shop_domain) ||
      !/^20\d{2}-(01|04|07|10)$/.test(config.api_version) || !(await hasSecret(config.access_token_ref))) return null;
  return config;
}

export async function readShopifyCatalog(customerId: number) {
  const config = await shopifyCatalogSource(customerId);
  if (!config) throw new Error("Connect Shopify to continue");
  const token = await resolveSecret(config.access_token_ref);
  const url = `https://${config.shop_domain}/admin/api/${config.api_version}/graphql.json`;
  const nodes: ShopifyProduct[] = [];
  let cursor: string | null = null;
  for (let count = 0; count < 25; count++) {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query, variables: { cursor } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Shopify product read failed. Check the store connection and product access.");
    const result = await response.json() as { data?: { products?: ShopifyPage }; errors?: unknown[] };
    const page = result.data?.products;
    if (result.errors?.length || !page || !Array.isArray(page.nodes)) throw new Error("Shopify did not return an authorized product catalog.");
    nodes.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) break;
    if (!page.pageInfo.endCursor || count === 24) throw new Error("Shopify catalog exceeds the size of this import.");
    cursor = page.pageInfo.endCursor;
  }
  const products = nodes.map(product => ({
    id: product.id,
    title: product.title,
    channel: "dtc" as const,
    status: product.status.toLowerCase(),
    tags: product.tags,
    url: product.onlineStoreUrl,
    handle: product.handle,
    vendor: product.vendor,
    productType: product.productType,
    imageUrl: product.featuredImage?.url ?? null,
    price: product.variants.nodes[0]?.price ?? null,
    sku: product.variants.nodes[0]?.sku ?? null,
  }));
  const revision = createHash("sha256").update(JSON.stringify(products)).digest("hex");
  return { products, revision };
}
