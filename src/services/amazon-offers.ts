export type ListingDetails = {
  sku?: string;
  offers?: { marketplaceId: string; offerType: string; price?: { amount: string | number; currencyCode: string } }[];
  fulfillmentAvailability?: { fulfillmentChannelCode: string; quantity?: number }[];
};

const units = (n?: number) => n != null && Number.isSafeInteger(n) && n >= 0 ? n : null;

export function listingOffers(item: ListingDetails, marketplace: string) {
  const price = item.offers?.find(o => o.marketplaceId === marketplace && o.offerType === "B2C")?.price;
  const valid = price && /^[A-Z]{3}$/.test(price.currencyCode) && /^\d+(\.\d+)?$/.test(String(price.amount));
  const channels = item.fulfillmentAvailability?.length ? item.fulfillmentAvailability : [null];
  return channels.map(row => ({
    sku: item.sku ?? "", price: valid ? String(price.amount) : null, currency: valid ? price.currencyCode : null,
    channel: row?.fulfillmentChannelCode ?? null, quantity: units(row?.quantity),
  }));
}

type Inventory = {
  payload?: { inventorySummaries?: { sellerSku: string; asin: string; inventoryDetails?: { fulfillableQuantity?: number } }[] };
  pagination?: { nextToken?: string };
};

export async function completeFbaStock(
  call: <T>(path: string, query: Record<string,string>) => Promise<T>, marketplace: string,
  products: { asin: string; amazon_offers: ReturnType<typeof listingOffers> }[], deadline: AbortSignal,
) {
  const pending = products.flatMap(product => product.amazon_offers
    .filter(o => o.channel?.startsWith("AMAZON_") && o.quantity === null && o.sku && !o.sku.includes(","))
    .map(offer => ({ asin: product.asin, offer })));
  for (let offset = 0; offset < pending.length; offset += 50) {
    const batch = pending.slice(offset, offset + 50);
    const tokens = new Set<string>();
    let nextToken: string | undefined;
    do {
      deadline.throwIfAborted();
      let page: Inventory;
      try {
        page = await call<Inventory>("/fba/inventory/v1/summaries", {
          granularityType: "Marketplace", granularityId: marketplace, details: "true",
          sellerSkus: batch.map(row => row.offer.sku).join(","), ...(nextToken && { nextToken }),
        });
      } catch (error) {
        // FBA inventory is a separate permission from the seller catalog.
        if (error instanceof Error && error.message.startsWith("Amazon denied access")) {
          console.warn("Amazon FBA inventory access unavailable");
          return;
        }
        throw error;
      }
      if (!Array.isArray(page.payload?.inventorySummaries)) throw new Error("Invalid Amazon inventory response.");
      for (const row of page.payload.inventorySummaries) {
        const match = batch.find(x => x.asin === row.asin && x.offer.sku === row.sellerSku);
        if (match) match.offer.quantity = units(row.inventoryDetails?.fulfillableQuantity);
      }
      nextToken = page.pagination?.nextToken;
      if (nextToken && tokens.has(nextToken)) throw new Error("Incomplete Amazon inventory response.");
      if (nextToken) tokens.add(nextToken);
    } while (nextToken);
  }
}
