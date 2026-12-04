import type { IncomingMessage, ServerResponse } from "node:http";
import { readJsonBody, json, errorJson } from "./http.js";
import {
  assertRequestCanWriteConfig,
  getRequestConfigCustomerId,
  getRequestCustomerId,
} from "./tenant-context.js";
import { AuthError } from "../lib/auth/errors.js";
import {
  getBrandConfig,
  getIntegrationConfig,
  saveBrandConfig,
  type SaveBrandConfigInput,
} from "../services/brand-config.service.js";

export async function handleGetBrandConfig(
  _req: IncomingMessage,
  res: ServerResponse,
  _url: URL,
): Promise<void> {
  try {
    const view = _url.searchParams.get("view");
    if (view === "brand-hub-integrations") {
      res.setHeader("Cache-Control", "private, no-store");
      const customerId = await getRequestCustomerId(_req, res);
      const config = await getIntegrationConfig(customerId, { refreshProfiles: false });
      const shop = config.shopify;
      json(res, 200, {
        legacyCustomerCallbackUrl: config.webhookPublicBaseUrl ? `${config.webhookPublicBaseUrl}/shopify/customer/callback` : null,
        consumerCustomerCallbackUrl: config.consumerCustomerCallbackUrl,
        shopifyOAuthAppConfigured: config.shopifyOAuthAppConfigured,
        shopifyStoreSelectionConfigured: config.shopifyStoreSelectionConfigured,
        shopify: shop && {
          shopDomain: shop.shopDomain,
          apiVersion: shop.apiVersion,
          scopes: shop.scopes,
          status: shop.status,
          hasAccessToken: shop.hasAccessToken,
          shopifyCustomerAccountClientId: shop.shopifyCustomerAccountClientId,
          hasShopifyCustomerAccountClientSecret: shop.hasShopifyCustomerAccountClientSecret,
        },
        klaviyo: { oauthAppConfigured: config.klaviyo.oauthAppConfigured, hasOAuthToken: config.klaviyo.hasOAuthToken },
      });
      return;
    }
    const customerId = await getRequestConfigCustomerId(_req, res);
    const config = view === "integrations"
      ? await getIntegrationConfig(customerId) : await getBrandConfig(customerId);
    json(res, 200, config);
  } catch (err) {
    const status = err instanceof AuthError ? 401 : 500;
    errorJson(res, status, err instanceof Error ? err.message : "Failed to load config");
  }
}

export async function handlePutBrandConfig(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const body = await readJsonBody<SaveBrandConfigInput>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const config = await saveBrandConfig({ ...body, customerId });
    json(res, 200, config);
  } catch (err) {
    const status = err instanceof AuthError ? 401 : 500;
    errorJson(res, status, err instanceof Error ? err.message : "Failed to save config");
  }
}
