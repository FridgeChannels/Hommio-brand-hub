import { getSupabase } from "../clients/supabase.client.js";
import type { CustomerKlaviyoConfig } from "../coupons/coupon.types.js";

const DEFAULT_API_REVISION = "2026-04-15";
const DEFAULT_SCOPES = "accounts:read profiles:read segments:read";

export async function getKlaviyoConfigByCustomerId(
  customerId: number,
): Promise<CustomerKlaviyoConfig | null> {
  const { data, error } = await getSupabase()
    .from("customer_klaviyo_config")
    .select("*")
    .eq("customer_id", customerId)
    .maybeSingle();

  if (error) throw error;
  return data as CustomerKlaviyoConfig | null;
}

export async function upsertKlaviyoConfig(input: {
  customerId: number;
  expectedTokenRef?: string;
  apiRevision?: string;
  scopes?: string | null;
  oauthTokenRef?: string | null;
  oauthRefreshRef?: string | null;
  tokenExpiresAt?: string | null;
  accountName?: string | null;
  accountEmail?: string | null;
}): Promise<CustomerKlaviyoConfig> {
  const now = new Date().toISOString();
  const values = {
    api_revision: input.apiRevision,
    scopes: input.scopes,
    oauth_token_ref: input.oauthTokenRef,
    oauth_refresh_ref: input.oauthRefreshRef,
    token_expires_at: input.tokenExpiresAt,
    account_name: input.accountName,
    account_email: input.accountEmail,
    updated_at: now,
  };
  const db = getSupabase().from("customer_klaviyo_config");
  const write = input.expectedTokenRef !== undefined
    ? db.update(values).eq("customer_id",input.customerId).eq("oauth_token_ref",input.expectedTokenRef)
    : db.upsert({customer_id:input.customerId, ...values,
        api_revision: input.apiRevision ?? DEFAULT_API_REVISION, scopes: input.scopes ?? DEFAULT_SCOPES},
      {onConflict:"customer_id",defaultToNull:false});
  const {data,error} = await write.select("*").single();
  if (error) throw error;
  return data as CustomerKlaviyoConfig;
}

export async function releaseKlaviyoConfig(existing: CustomerKlaviyoConfig): Promise<boolean> {
  const { data, error } = await getSupabase().rpc("hommio_disconnect_klaviyo", {
    p_customer: existing.customer_id,
    p_access_ref: existing.oauth_token_ref,
    p_refresh_ref: existing.oauth_refresh_ref,
  });
  if (error) throw error;
  return data === true;
}
