import { getSupabase } from "../clients/supabase.client.js";

export interface CardContext {
  customer_id: number;
  sn: string;
  channel: "dtc" | "amazon";
  brand: string;
  box_id: string;
  toki?: boolean;
  tier_targeted?: boolean;
  needs?: import("./card-audience.js").PersonalNeeds;
}

export function consumerOrigin() {
  const value =
    process.env.HOMMIO_CONSUMER_ORIGIN ||
    (process.env.NODE_ENV === "production" ? "" : "http://127.0.0.1:5173");
  const origin = new URL(value);
  if (
    origin.protocol !== "https:" &&
    !(
      origin.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(origin.hostname)
    )
  )
    throw new Error("Invalid consumer origin");
  return origin.origin;
}

export async function cardContext(sn: string, area?: "home"|"survey"|"reward"): Promise<CardContext | null> {
  if(area) {
    const target=await getSupabase().rpc("hommio_card_target_context",{p_sn:sn,p_area:area});
    if(!target.error)return target.data as CardContext|null;
    if(target.error.code!=="PGRST202"&&target.error.code!=="42883")throw target.error;
  }
  let { data, error } = await getSupabase().rpc("hommio_card_program_context",{p_sn:sn}).maybeSingle<CardContext>();
  if (error?.code==="PGRST202" || error?.code==="42883") {
    ({data,error}=await getSupabase().rpc("hommio_card_context",{p_sn:sn}).maybeSingle<CardContext>());
  }
  if (error) throw error;
  return data;
}

export function registeredCustomerCallback(): string | null {
  try {
    const origin = new URL(consumerOrigin());
    if (origin.protocol !== "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)) return null;
    return origin.origin + "/api/consumer/shopify/callback";
  } catch {
    return null;
  }
}

export async function registeredCardUrl(sn: string | null | undefined): Promise<string | null> {
  if (!sn || !process.env.HOMMIO_CONSUMER_ORIGIN) return null;
  const card = await cardContext(sn.trim().toUpperCase());
  return card ? consumerOrigin() + "/p/" + encodeURIComponent(card.sn) : null;
}
