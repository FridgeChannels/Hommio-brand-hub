import { getSupabase } from "../clients/supabase.client.js";
import type { Channel } from "../hommio/brand-console.js";

interface AudienceEntry {
  id: string;
  name: string;
  rules: {cardScope: string; batchIds: string[]; filters: unknown[][]; exclusions: unknown[][]};
  source: string;
  updatedAt: string;
}

export async function readSharedAudiences(customerId: number, channel: Channel): Promise<AudienceEntry[]> {
  const db = getSupabase();
  const entries: AudienceEntry[] = [];
  const pageSize = 500;
  let after: string | undefined;
  do {
    let query = db.from("hommio_saved_audience").select("id,name,rules,updatedAt:updated_at")
      .eq("customer_id",customerId).eq("channel",channel).in("rules->>cardScope",["all","batches"])
      .order("id").limit(pageSize);
    if (after) query = query.gt("id",after);
    const {data,error} = await query;
    if (error) throw error;
    for (const row of data ?? []) entries.push({...row,source:"saved"});
    after = data?.length === pageSize ? data[data.length-1].id : undefined;
  } while (after);
  return entries.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}
