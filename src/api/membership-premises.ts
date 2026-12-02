import { getSupabase } from "../clients/supabase.client.js";
import { getKlaviyoConfigByCustomerId } from "../repositories/customer-klaviyo-config.repo.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import type { Workspace } from "../brand-console/workflows.js";

/** 品牌已经接上 Shopify：有店铺域名，也有访问凭证。 */
export async function shopifyIsBound(customerId: number): Promise<boolean> {
  const config = await getShopifyConfigByCustomerId(customerId);
  return Boolean(config?.shop_domain?.trim() && config.access_token_ref?.trim());
}

export async function loadTokiStatus(workspace: Workspace, customerId: number): Promise<void> {
  const { data, error } = await getSupabase()
    .from("hommio_integration")
    .select("status")
    .eq("customer_id", customerId)
    .eq("provider", "toki")
    .maybeSingle();
  if (error) throw new Error(error.message);
  workspace.console.tokiConnected = data?.status === "ready";
}

/** 会员等级圈人的前提：Shopify 已绑定，Toki 以 hommio_integration 的 ready 为准。 */
export async function bindMembershipPremises(workspace: Workspace, customerId: number): Promise<void> {
  const [shopify, klaviyo] = await Promise.all([
    shopifyIsBound(customerId),
    getKlaviyoConfigByCustomerId(customerId),
    loadTokiStatus(workspace, customerId),
  ]);
  workspace.shopifyConnected = shopify;
  workspace.klaviyoConnected = Boolean(klaviyo?.oauth_token_ref?.trim());
}
