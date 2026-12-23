import { getSupabase } from "../clients/supabase.client.js";

/** The explicitly saved Brand identity name, scoped to the verified brand. */
export async function readConfiguredBrandName(customerId: number): Promise<string | null> {
  const { data, error } = await getSupabase().from("hommio_brand_setting")
    .select("brand_name").eq("customer_id", customerId).maybeSingle<{ brand_name: string | null }>();
  if (error) throw error;
  return data?.brand_name?.trim() || null;
}

export async function readBrandDisplayName(customerId: number): Promise<string> {
  return await readConfiguredBrandName(customerId) ?? "Brand";
}
