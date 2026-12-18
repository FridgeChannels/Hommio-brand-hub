import type { PostgrestError } from "@supabase/supabase-js";

// Each query needs a stable, unique order across the database's 1,000-row limit.
export async function readCouponPages<Row>(query: {
  range(from: number, to: number): PromiseLike<{ data: Row[] | null; error: PostgrestError | null }>;
}) {
  const size = 1000;
  const rows: Row[] = [];
  for (let offset = 0; ; offset += size) {
    const { data, error } = await query.range(offset, offset + size - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < size) return { data: rows, error: null };
  }
}
