import { shopifyCatalogRequest, type shopifyCatalogSource } from "./shopify-catalog.js";

type Source = NonNullable<Awaited<ReturnType<typeof shopifyCatalogSource>>>;
type Page<T> = { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
export type ShopifyCollectionOption = { id: string; title: string };
export type ShopifyCollectionSnapshot = { id: string; title: string | null; productIds: string[] };

export const collectionGid = /^gid:\/\/shopify\/Collection\/[0-9]+$/;
const productGid = /^gid:\/\/shopify\/Product\/[0-9]+$/;

async function readPages<T>(read: (cursor: string | null) => Promise<Page<T> | null>) {
  const entries: T[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  for (let i = 0; i < 100; i++) {
    const page = await read(cursor);
    if (page === null && i === 0) return null;
    if (!Array.isArray(page?.nodes) || typeof page.pageInfo?.hasNextPage !== "boolean") break;
    entries.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) return entries;
    cursor = page.pageInfo.endCursor;
    if (!cursor || cursors.has(cursor)) break;
    cursors.add(cursor);
  }
  throw new Error("Shopify returned an incomplete collection.");
}

export async function readShopifyCollectionOptions(source: Source): Promise<ShopifyCollectionOption[]> {
  const request = await shopifyCatalogRequest(source);
  const options = await readPages(async cursor => {
    const { collections } = await request<{ collections: Page<ShopifyCollectionOption> }>(`
      query ForYouCollectionOptions($cursor: String) {
        collections(first: 250, after: $cursor, sortKey: TITLE) {
          nodes { id title }
          pageInfo { hasNextPage endCursor }
        }
      }`, { cursor });
    return collections;
  });
  if (!options || options.some(row => !collectionGid.test(row.id) || !row.title?.trim()) ||
      new Set(options.map(row => row.id)).size !== options.length) {
    throw new Error("Shopify returned invalid collections.");
  }
  return options;
}

export async function readShopifyCollectionMembers(source: Source, ids: string[]): Promise<ShopifyCollectionSnapshot[]> {
  if (!ids.length) return [];
  const request = await shopifyCatalogRequest(source);
  const collections: ShopifyCollectionSnapshot[] = [];
  for (const id of ids) {
    if (!collectionGid.test(id)) throw new Error("Invalid Shopify collection ID.");
    let title: string | null = null;
    const members = await readPages(async cursor => {
      const { collection } = await request<{ collection: { title: string; products: Page<{ id: string }> } | null }>(`
        query ForYouCollectionMembers($id: ID!, $cursor: String) {
          collection(id: $id) {
            title
            products(first: 250, after: $cursor, sortKey: COLLECTION_DEFAULT) {
              nodes { id }
              pageInfo { hasNextPage endCursor }
            }
          }
        }`, { id, cursor });
      if (collection === null) return null;
      if (!collection?.title?.trim()) throw new Error("Shopify returned an invalid collection.");
      title ??= collection.title;
      return collection.products;
    });
    const productIds = members?.map(product => product.id) ?? [];
    if (productIds.some(id => !productGid.test(id)) || new Set(productIds).size !== productIds.length) {
      throw new Error("Shopify returned invalid collection products.");
    }
    collections.push({ id, title, productIds });
  }
  return collections;
}
