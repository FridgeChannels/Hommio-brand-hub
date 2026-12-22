import { getSupabase } from "../clients/supabase.client.js";
import type { Channel } from "../hommio/brand-console.js";

// Also supports an older database while the first-read RPCs are being upgraded.
export async function readCommunityAvailability(customerId: number, channel: Channel): Promise<boolean | null> {
  try {
    const { data, error } = await getSupabase().from("hommio_visible_community_post")
      .select("id").eq("customer_id", customerId).eq("channel", channel).limit(1);
    return error ? null : Boolean(data?.length);
  } catch {
    return null;
  }
}
