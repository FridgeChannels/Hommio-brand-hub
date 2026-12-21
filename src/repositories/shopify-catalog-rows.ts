import type { readShopifyCatalog } from "./shopify-catalog.js";

type Catalog = Awaited<ReturnType<typeof readShopifyCatalog>>;

export function shopifyCatalogRow(product: Catalog["products"][number]) {
  return {
    external_id: product.id,
    title: product.title,
    tags: product.tags,
    url: product.url,
    handle: product.handle,
    vendor: product.vendor,
    product_type: product.productType,
    status: product.status,
    image_url: product.imageUrl,
    price: product.price,
    shopify_sku: product.sku,
    shopify_pack_size: product.packSize,
    quikr_details: product.quikrDetails,
    quikr_source: product.quikrSource,
    shopify_rating: product.shopifyRating,
    shopify_rating_count: product.shopifyRatingCount,
  };
}
