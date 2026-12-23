import { readBrandDisplayName } from "../repositories/brand-identity.repo.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readJsonBody, json, errorJson } from "./http.js";
import {
  assertRequestCanWriteConfig,
  configCustomerIdFor,
  getRequestCustomerId,
  requireCurrentCustomer,
} from "./tenant-context.js";
import { AuthError } from "../lib/auth/errors.js";
import { WORKSPACE_MEMBER_STATUS, WORKSPACE_READONLY_STATUS } from "../lib/auth/types.js";
import {
  getBrandConfig,
  getIntegrationConfig,
  saveBrandConfig,
  type SaveBrandConfigInput,
} from "../services/brand-config.service.js";

function maskIntegrationEmail(email: string | null | undefined): string | null {
  const address = email?.trim() ?? "";
  const separator = address.lastIndexOf("@");
  if (separator <= 0 || separator === address.length - 1) return null;
  const name = address.slice(0, separator);
  const maskedName = name.length === 1 ? "*" : name.length === 2 ? `${name[0]}*` : `${name[0]}***${name.at(-1)}`;
  return maskedName + address.slice(separator);
}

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
        shopifyOpenInstalledApp: config.shopifyOpenInstalledApp,
        shopify: shop && {
          shopDomain: shop.shopDomain,
          apiVersion: shop.apiVersion,
          scopes: shop.scopes,
          status: shop.status,
          hasAccessToken: shop.hasAccessToken,
          shopName: shop.shopName,
          maskedShopEmail: maskIntegrationEmail(shop.shopEmail),
          shopifyCustomerAccountClientId: shop.shopifyCustomerAccountClientId,
          customerSignIn: shop.customerSignIn,
          hasShopifyCustomerAccountClientSecret: shop.hasShopifyCustomerAccountClientSecret,
        },
        klaviyo: {
          oauthAppConfigured: config.klaviyo.oauthAppConfigured,
          hasOAuthToken: config.klaviyo.hasOAuthToken,
          tokenExpired: config.klaviyo.tokenExpired,
          accountName: config.klaviyo.accountName,
          maskedAccountEmail: maskIntegrationEmail(config.klaviyo.accountEmail),
          needsReconnectForAccountProfile: config.klaviyo.needsReconnectForAccountProfile,
          scopes: config.klaviyo.scopes ?? [],
          segmentDirectory: config.klaviyo.segmentDirectory,
        },
      });
      return;
    }
    const current = await requireCurrentCustomer(_req, res);
    if (current.customer.status === WORKSPACE_READONLY_STATUS || current.customer.status === WORKSPACE_MEMBER_STATUS) {
      errorJson(res, 403, "This account is read-only");
      return;
    }
    const customerId = configCustomerIdFor(current);
    const [config, actualBrandName] = await Promise.all([
      view === "integrations" ? getIntegrationConfig(customerId) : getBrandConfig(customerId),
      customerId === Number(current.customer.id) ? null : readBrandDisplayName(Number(current.customer.id)),
    ]);
    json(res, 200, actualBrandName ? { ...config, brandName: actualBrandName } : config);
  } catch (err) {
    const status = err instanceof AuthError ? err.statusCode : 500;
    errorJson(res, status, err instanceof Error ? err.message : "Failed to load config");
  }
}

export async function handlePutBrandConfig(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const body = await readJsonBody<SaveBrandConfigInput>(req);
    await assertRequestCanWriteConfig(req, res, "admin");
    const customerId = await getRequestCustomerId(req, res);
    const config = await saveBrandConfig({ ...body, customerId });
    json(res, 200, config);
  } catch (err) {
    const status = err instanceof AuthError ? err.statusCode : 500;
    errorJson(res, status, err instanceof Error ? err.message : "Failed to save config");
  }
}
