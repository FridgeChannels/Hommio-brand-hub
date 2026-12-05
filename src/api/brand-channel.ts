import { serializeCookie } from "../lib/supabase/cookies.js";
import type { CustomerProductLine } from "../lib/auth/types.js";
import type { Channel } from "../hommio/brand-console.js";

export function isBrandChannel(value: unknown): value is Channel {
  return value === "dtc" || value === "amazon";
}

export function brandChannels(productLine: CustomerProductLine | null | undefined): readonly [Channel, ...Channel[]] {
  if (productLine === "both") return ["dtc", "amazon"];
  return [productLine === "asin_plus" ? "amazon" : "dtc"];
}

export function brandChannelCookie(channel: Channel) {
  return serializeCookie("hommio_channel", channel, {
    path: "/", maxAge: 31_536_000, sameSite: "lax", secure: process.env.NODE_ENV === "production",
  });
}
