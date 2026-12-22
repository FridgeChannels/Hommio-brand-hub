import { getSupabase } from "../supabase/admin.js";
import { INVITED_ACCOUNT_STATUS } from "./types.js";
import type { CustomerRecord, WorkspaceAuthUser } from "./types.js";

/**
 * Trigger 未及时创建 customer 时，用 service role 兜底插入。
 */
export async function ensureCurrentCustomer(authUser: WorkspaceAuthUser): Promise<CustomerRecord> {
  const admin = getSupabase();
  const { data: existing, error: existingError } = await admin
    .from("customer")
    .select("id, auth_user_id, nickname, email, avatar_url, status, product_line")
    .eq("auth_user_id", authUser.id)
    .maybeSingle();

  if (existingError) throw existingError;
  const invited = authUser.app_metadata?.hommio_member_only === true;
  // Some environments create the customer automatically on auth.users insert.
  if (invited && existing && existing.status !== INVITED_ACCOUNT_STATUS) {
    const {data, error} = await admin.from("customer").update({status: INVITED_ACCOUNT_STATUS})
      .eq("auth_user_id", authUser.id).eq("id", existing.id).in("status", [1,3])
      .select("id, auth_user_id, nickname, email, avatar_url, status, product_line").single();
    if (error) throw error;
    return data as CustomerRecord;
  }
  if (existing) return existing as CustomerRecord;

  const meta = authUser.user_metadata ?? {};
  const { data, error } = await admin
    .from("customer")
    .insert({
      auth_user_id: authUser.id,
      email: authUser.email,
      product_line: "dtc",
      nickname:
        meta.nickname ??
        meta.name ??
        meta.full_name ??
        authUser.email?.split("@")[0] ??
        null,
      avatar_url: meta.avatar_url ?? null,
      status: invited ? INVITED_ACCOUNT_STATUS : 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .select("id, auth_user_id, nickname, email, avatar_url, status")
    .single();

  if (error) throw error;
  return data as CustomerRecord;
}
