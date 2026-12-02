import type { Channel } from "../hommio/brand-console.js";
import { openTracking } from "./admin-tracking.js";
import type { Workspace, WorkspaceProduct } from "./workflows.js";

/**
 * Products are Shopify (DTC) or Amazon SP-API only. Toki is not a product source.
 * Live OAuth/SP-API is not called here: seeds mirror the API shapes until keys exist.
 * Jump links append hommio_tracking. Brands cannot edit that tag.
 */

export interface ShopifyCatalogProduct {
  id: string;
  channel: "dtc";
  title: string;
  handle: string;
  url: string;
  tags: string[];
  productType: string;
  vendor: string;
  status: "active" | "draft" | "archived";
  imageUrl: string | null;
  price: string | null;
}

export interface AmazonCatalogProduct {
  id: string;
  channel: "amazon";
  asin: string;
  title: string;
  url: string;
  imageUrl: string | null;
  brand: string;
  productTypes: string[];
  classifications: string[];
}

export type CatalogProduct = ShopifyCatalogProduct | AmazonCatalogProduct;

export interface ProductRow {
  id: string;
  channel: Channel;
  source: "shopify" | "amazon-sp-api";
  title: string;
  jumpUrl: string;
  handle: string | null;
  tags: string[];
  productType: string | null;
  vendor: string | null;
  status: string | null;
  imageUrl: string | null;
  price: string | null;
  asin: string | null;
  brand: string | null;
  productTypes: string[];
  classifications: string[];
  matchTerms: string[];
}

export interface ProductsView {
  channel: Channel;
  source: "shopify" | "amazon-sp-api";
  manualRefresh: boolean;
  scheduledRefreshVisible: false;
  tracking: {
    label: string;
    value: string;
    editable: boolean;
  };
  products: ProductRow[];
}

export const SHOPIFY_PRODUCT_SEED: readonly ShopifyCatalogProduct[] = [
  {
    id: "p-strawberry",
    channel: "dtc",
    title: "Strawberry bar",
    handle: "strawberry-bar",
    url: "https://brand.example/products/strawberry-bar",
    tags: ["strawberry"],
    productType: "Bars",
    vendor: "Brand",
    status: "active",
    imageUrl: "https://cdn.example/strawberry-bar.jpg",
    price: "12.00",
  },
  {
    id: "shopify-mango-bar",
    channel: "dtc",
    title: "Mango bar",
    handle: "mango-bar",
    url: "https://brand.example/products/mango-bar",
    tags: ["mango", "fruit"],
    productType: "Bars",
    vendor: "Brand",
    status: "active",
    imageUrl: "https://cdn.example/mango-bar.jpg",
    price: "12.00",
  },
];

export const AMAZON_AUTHORIZED_CATALOG: readonly AmazonCatalogProduct[] = [
  {
    id: "amz-b0strawberry",
    channel: "amazon",
    asin: "B0STRAWBERRY",
    title: "Strawberry bar",
    url: "https://www.amazon.com/dp/B0STRAWBERRY",
    imageUrl: "https://cdn.example/amz-strawberry.jpg",
    brand: "Brand",
    productTypes: ["GROCERY"],
    classifications: ["Snack Bars", "Fruit"],
  },
];

const productUrls = new Map<string, string>();

export function productMatchTerms(product: Pick<WorkspaceProduct, "channel" | "title" | "tags" | "productType" | "productTypes" | "classifications">): string[] {
  if (product.channel === "amazon") {
    return uniqueLower([
      product.title,
      ...(product.productTypes || []),
      ...(product.classifications || []),
    ]);
  }
  return uniqueLower([
    product.title,
    ...(product.tags || []),
    product.productType || "",
  ]);
}

export function productMatchesQuery(
  product: Pick<WorkspaceProduct, "channel" | "title" | "tags" | "productType" | "productTypes" | "classifications">,
  text: string,
): boolean {
  const query = text.trim().toLowerCase();
  if (!query) return false;
  const title = product.title.toLowerCase();
  if (title.includes(query)) return true;
  return productMatchTerms(product).some((term) => term !== title && (query.includes(term) || term.includes(query)));
}

export function syncProducts(workspace: Workspace, catalog: readonly CatalogProduct[]): Workspace["products"] {
  for (const item of catalog) {
    if (item.channel === "dtc") {
      upsertShopify(workspace, item);
    } else {
      upsertAmazon(workspace, item);
    }
  }
  return catalog.map((item) => {
    const saved = workspace.products.find((product) => product.id === item.id);
    if (!saved) throw new Error("商品没有写入");
    return saved;
  });
}

export function refreshDtcProducts(workspace: Workspace): ProductsView {
  syncProducts(workspace, SHOPIFY_PRODUCT_SEED);
  return openProducts(workspace, "dtc");
}

export function rememberProductUrl(id: string, url: string): void {
  if (!url.trim()) return;
  productUrls.set(id, httpUrl(url));
}

export function openStoredProducts(workspace: Workspace, channel: Channel): ProductsView {
  const tracking = openTracking(workspace, channel);
  const source = channel === "dtc" ? "shopify" as const : "amazon-sp-api" as const;
  return {
    channel,
    source,
    manualRefresh: channel === "dtc",
    scheduledRefreshVisible: false,
    tracking: {
      label: tracking.label,
      value: tracking.value,
      editable: tracking.editable,
    },
    products: workspace.products
      .filter((product) => product.channel === channel)
      .map((product) => present(workspace, channel, product, source)),
  };
}

export function openProducts(workspace: Workspace, channel: Channel): ProductsView {
  if (channel === "amazon") syncProducts(workspace, AMAZON_AUTHORIZED_CATALOG);
  const tracking = openTracking(workspace, channel);
  const source = channel === "dtc" ? "shopify" as const : "amazon-sp-api" as const;
  return {
    channel,
    source,
    manualRefresh: channel === "dtc",
    scheduledRefreshVisible: false,
    tracking: {
      label: tracking.label,
      value: tracking.value,
      editable: tracking.editable,
    },
    products: workspace.products
      .filter((product) => product.channel === channel)
      .map((product) => present(workspace, channel, product, source)),
  };
}

export function recommendedProductJump(workspace: Workspace, channel: Channel, productId: string): string {
  const product = workspace.products.find((item) => item.id === productId && item.channel === channel);
  if (!product) throw new Error("找不到商品");
  const tracking = openTracking(workspace, channel).value;
  const url = withTracking(destinationFor(product.id), tracking);
  if (channel === "dtc" && !/[?&]utm_/.test(url)) throw new Error("DTC 跳转必须带上 UTM");
  if (channel === "amazon" && !/[?&]tag=/.test(url)) throw new Error("Amazon 跳转必须带上 Attribution tag");
  return url;
}

function present(
  workspace: Workspace,
  channel: Channel,
  product: WorkspaceProduct,
  source: ProductRow["source"],
): ProductRow {
  return {
    id: product.id,
    channel: product.channel,
    source,
    title: product.title,
    jumpUrl: recommendedProductJump(workspace, channel, product.id),
    handle: product.handle,
    tags: product.channel === "dtc" ? [...product.tags] : [],
    productType: product.productType,
    vendor: product.vendor,
    status: product.status,
    imageUrl: product.imageUrl,
    price: product.price,
    asin: product.asin,
    brand: product.brand,
    productTypes: [...(product.productTypes || [])],
    classifications: [...(product.classifications || [])],
    matchTerms: productMatchTerms(product),
  };
}

function upsertShopify(workspace: Workspace, item: ShopifyCatalogProduct): void {
  if (item.status !== "active") return;
  const id = item.id.trim();
  const title = item.title.trim();
  if (!id || !title) throw new Error("商品缺少编号或名称");
  const destination = httpUrl(item.url);
  productUrls.set(id, destination);
  const row: WorkspaceProduct = {
    id,
    channel: "dtc",
    title,
    tags: [...item.tags],
    handle: item.handle,
    productType: item.productType,
    vendor: item.vendor,
    status: item.status,
    imageUrl: item.imageUrl,
    price: item.price,
    asin: null,
    brand: null,
    productTypes: [],
    classifications: [],
  };
  const index = workspace.products.findIndex((product) => product.id === id);
  if (index >= 0) {
    if (workspace.products[index].channel !== "dtc") throw new Error("商品编号和渠道不一致");
    workspace.products[index] = row;
    return;
  }
  workspace.products.push(row);
}

function upsertAmazon(workspace: Workspace, item: AmazonCatalogProduct): void {
  const id = item.id.trim();
  const title = item.title.trim();
  const asin = item.asin.trim();
  if (!id || !title || !asin) throw new Error("商品缺少编号或名称");
  const destination = httpUrl(item.url);
  productUrls.set(id, destination);
  const row: WorkspaceProduct = {
    id,
    channel: "amazon",
    title,
    tags: [],
    handle: null,
    productType: null,
    vendor: null,
    status: null,
    imageUrl: item.imageUrl,
    price: null,
    asin,
    brand: item.brand,
    productTypes: [...item.productTypes],
    classifications: [...item.classifications],
  };
  const index = workspace.products.findIndex((product) => product.id === id);
  if (index >= 0) {
    if (workspace.products[index].channel !== "amazon") throw new Error("商品编号和渠道不一致");
    workspace.products[index] = row;
    return;
  }
  workspace.products.push(row);
}

function destinationFor(productId: string): string {
  const known = productUrls.get(productId)
    ?? SHOPIFY_PRODUCT_SEED.find((item) => item.id === productId)?.url
    ?? AMAZON_AUTHORIZED_CATALOG.find((item) => item.id === productId)?.url;
  if (!known) throw new Error("找不到商品链接");
  return known;
}

function withTracking(destination: string, tracking: string): string {
  const url = new URL(httpUrl(destination));
  for (const [key, value] of new URLSearchParams(tracking).entries()) {
    if (key) url.searchParams.set(key, value);
  }
  return url.toString();
}

function httpUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("商品链接必须是完整的 http 地址");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("商品链接必须是完整的 http 地址");
  }
  return url.toString();
}

function uniqueLower(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const next = value.trim().toLowerCase();
    if (!next || seen.has(next)) continue;
    seen.add(next);
    out.push(next);
  }
  return out;
}
