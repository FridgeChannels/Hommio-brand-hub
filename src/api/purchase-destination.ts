import { getSupabase } from "../clients/supabase.client.js";
import type { outboundPolicy } from "./card-outbound.js";

type LinkIssue = ReturnType<ReturnType<typeof outboundPolicy>["inspect"]>["linkIssue"];

// Check catalog ownership independently of the public domains allowed for links.
export async function activeShopDomain(customerId: number) {
  const { data, error } = await getSupabase().from("customer_shopify_config").select("shop_domain")
    .eq("customer_id", customerId).eq("status", "active").maybeSingle();
  if (error) throw error;
  return data?.shop_domain?.toLowerCase() ?? null;
}

export function destinationIssue(issue: LinkIssue) {
  switch (issue) {
    case "tracking_not_configured": return "HOMMIO tracking is not configured. Contact HOMMIO to set it up.";
    case "domain_not_verified": return "The domain is not verified for this store. Check the Shopify domain in Setup.";
    case "redirect_not_allowed": return "Use a direct link without a redirect.";
    case "invalid_url": return "Enter a valid HTTPS destination.";
    default: return "Choose a supported purchase destination for this channel.";
  }
}
