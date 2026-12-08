import { MAX_BANNER_POSITIONS, type Channel } from "../hommio/brand-console.js";
import { outboundResolver, publicUrl } from "./card-outbound.js";

import type { BrandAppearance } from "./brand-identity.js";

export interface ForYouModel {
  brand: string; channel: Channel; storefront?: unknown;
  banners: Record<string, unknown>[]; products: Record<string, unknown>[];
}

export interface ForYouPresentation {
  appearance?: BrandAppearance | null;
  dtcTag?:string; amazonTag?:string; shopOrigins?:(string|null)[];
  amazonOffers?:Record<string,boolean>; storefront?:unknown;
}

export function forYouData(model: ForYouModel, presentation: ForYouPresentation = {}) {
  const resolveOutbound=outboundResolver({...presentation,
    amazonOffers:presentation.amazonOffers ? new Map(Object.entries(presentation.amazonOffers)) : undefined});
  const appearance=presentation.appearance;
  return {
    brand: appearance?.name || model.brand,
    channel: model.channel,
    ...(appearance && {appearance}),
    storefront: model.storefront ?? presentation.storefront ?? null,
    banners: model.banners.slice(0, MAX_BANNER_POSITIONS).map((v: Record<string, unknown>) => ({
      title: v.title,
      destinationType: v.destinationType === "product" || v.destinationType === "activity"
        ? v.destinationType : undefined,
      productId: v.destinationType === "product" && typeof v.productId === "string"
        ? v.productId : undefined,
      imageUrl: publicUrl(v.imageUrl),
      alt: v.alt,
      ctaLabel: typeof v.ctaLabel === "string" ? v.ctaLabel.slice(0, 80) : null,
      detail: typeof v.detail === "string" ? v.detail.slice(0, 120) : null,
      detailCaption: typeof v.detailCaption === "string" ? v.detailCaption.slice(0, 120) : null,
      url: resolveOutbound(v.url),
      background:
        typeof v.background === "string" &&
        /^#[0-9a-f]{6}$/i.test(v.background)
          ? v.background
          : null,
    })),
    products: model.products.map((p: Record<string, unknown>) => ({
      id: p.id,
      title: p.title,
      price: typeof p.price === "string" ? p.price : null,
      ...(model.channel === "dtc" && typeof p.packSize === "number" && Number.isSafeInteger(p.packSize) &&
        p.packSize > 0 && { packSize: p.packSize }),
      imageUrl: publicUrl(p.imageUrl),
      url: resolveOutbound(p.url),
    })),
  };
}
