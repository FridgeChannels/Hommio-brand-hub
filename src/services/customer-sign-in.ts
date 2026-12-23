import { shopifyCustomerAccountClientSecretRef } from "../clients/secrets.client.js";
import type { CustomerShopifyConfig } from "../coupons/coupon.types.js";
import { registeredCustomerCallback } from "../api/registered-card.js";

export const clientIdPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export type SignInStatus = "Connect Shopify first" | "Not configured" | "Verification required" | "Verified" | "Needs attention";

// Only configurations predating explicit client types may use the historical default.
export function customerSecretRef(config: CustomerShopifyConfig): string | null {
  if (config.customer_account_type === "public" || !config.shopify_customer_account_client_id) return null;
  return config.shopify_customer_account_client_secret_ref ??
    (config.customer_account_type ? null : shopifyCustomerAccountClientSecretRef(config.customer_id));
}

export function customerSignIn(config: CustomerShopifyConfig, connected: boolean, secretPresent: boolean) {
  const clientType = config.customer_account_type ??
    (config.shopify_customer_account_client_secret_ref || secretPresent ? "confidential" : "public");
  const callback = registeredCustomerCallback();
  const id = config.shopify_customer_account_client_id;
  const revision = config.customer_account_revision;
  const status: SignInStatus = !connected ? "Connect Shopify first"
    : !id ? "Not configured"
    : !callback || !revision || !clientIdPattern.test(id) || (clientType === "confidential" && !secretPresent)
      ? "Needs attention"
    : config.customer_account_failed_at ? "Needs attention"
    : !config.customer_account_verified_at ? "Verification required"
    : config.customer_account_verified_callback === callback ? "Verified" : "Needs attention";
  return { clientType, revision, status, verifiedAt: status === "Verified" ? config.customer_account_verified_at! : null };
}
