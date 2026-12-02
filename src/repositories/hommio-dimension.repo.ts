import { getSupabase } from "../clients/supabase.client.js";

export interface DimensionDefRow {
  key: string;
  label: string;
  channels: string[];
  filterable: boolean;
  requires: string;
  grain: string;
}

export async function listDimensionDefs(): Promise<DimensionDefRow[]> {
  const { data, error } = await getSupabase()
    .from("hommio_dimension_def")
    .select("key, label, channels, filterable, requires, grain")
    .order("key");
  if (error) throw error;
  return (data ?? []) as DimensionDefRow[];
}
