import { resolveShopifyAdminToken } from "../shopify/admin-token.js";
import {
  resolveSecret,
  storeSecret,
  hasSecret,
  deleteSecret,
  shopifyAccessTokenRef,
  shopifyWebhookSecretRef,
  shopifyCustomerAccountClientSecretRef,
  klaviyoOauthTokenRef,
  klaviyoOauthRefreshRef,
} from "../clients/secrets.client.js";
import { fetchShopInfo } from "../shopify/shop.api.js";
import { fetchKlaviyoAccountInfo } from "../clients/klaviyo.client.js";
import {
  ensureKlaviyoAccessToken,
  revokeKlaviyoInstallation,
  hasKlaviyoAccountsReadScope,
} from "../klaviyo/klaviyo-oauth.tokens.js";
import * as shopifyConfigRepo from "../repositories/customer-shopify-config.repo.js";
import * as klaviyoConfigRepo from "../repositories/customer-klaviyo-config.repo.js";
import * as couponSettingsRepo from "../repositories/customer-coupon-settings.repo.js";
import { listCampaignSummariesForCustomer } from "./coupon-campaign.service.js";
import { getSupabase } from "../clients/supabase.client.js";
import { env } from "../config/env.js";
import { getKlaviyoOAuthApp } from "../klaviyo/oauth-app.js";
import { randomUUID } from "node:crypto";
import { customerSecretRef, customerSignIn } from "./customer-sign-in.js";
import { registeredCustomerCallback } from "../api/registered-card.js";
import { getShopifyMerchantOAuthApp } from "../lib/shopify-oauth-app.js";
import type { CouponModeId } from "../repositories/customer-coupon-settings.repo.js";
import type { CustomerShopifyConfig, CustomerKlaviyoConfig } from "../coupons/coupon.types.js";

export interface BrandConfigResponse {
  customerId: number;
  brandName: string;
  webhookPublicBaseUrl: string;
  consumerCustomerCallbackUrl: string | null;
  /** 服务端 SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET 是否已配置（全租户共用） */
  shopifyOAuthAppConfigured: boolean;
  shopifyStoreSelectionConfigured: boolean;
  shopifyOpenInstalledApp?: boolean;
  shopify: {
    authType: string;
    shopDomain: string;
    shopifyShopId: string | null;
    shopName: string | null;
    shopEmail: string | null;
    shopifyCustomerAccountClientId: string | null;
    oauthAppConfigured: boolean;
    accessTokenRef: string;
    apiVersion: string;
    scopes: string[];
    status: string;
    hasAccessToken: boolean;
    customerSignIn?: ReturnType<typeof customerSignIn>;
    hasShopifyCustomerAccountClientSecret: boolean;
  } | null;
  couponModes: {
    defaultMode: CouponModeId;
    modes: Record<CouponModeId, { enabled: boolean; default: boolean }>;
  };
  campaigns: Array<{
    id: string;
    key: string;
    name: string;
    discountType: string;
    value: number | null;
    minPurchaseAmount: number | null;
    startsAt: string | null;
    endsAt: string | null;
    status: string;
    mode: string;
    distributionMode: string;
    oncePerCustomer: boolean;
    shopifyUsageLimit: number | null;
    shopifyDiscountNodeId: string | null;
    codeCount: number;
    fcCreated: boolean;
    discountTarget: string | null;
  }>;
  shopifyConnection: {
    connected: boolean;
    shopName?: string;
    lastCheckedAt?: string;
  } | null;
  klaviyo: {
    oauthAppConfigured: boolean;
    hasOAuthToken: boolean;
    tokenExpiresAt: string | null;
    accountName: string | null;
    accountEmail: string | null;
    tokenExpired: boolean;
    needsReconnectForAccountProfile: boolean;
    scopes?: string[];
    segmentDirectory?: { status: string; count: number | null; syncedAt: string | null } | null;
  };
}

export interface SaveBrandConfigInput {
  customerId: number;
  shopify?: {
    shopDomain: string;
    shopifyCustomerAccountClientId?: string | null;
    shopifyCustomerAccountClientSecret?: string;
    apiVersion: string;
    scopes: string[];
    status: string;
  };
  couponModes?: {
    defaultMode: CouponModeId;
    modes: Record<CouponModeId, { enabled: boolean }>;
  };
}

function normalizeShopDomain(domain: string): string {
  return domain
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
}

function buildKlaviyoDefaults(customerId: number) {
  return {
    oauthAppConfigured: Boolean(getKlaviyoOAuthApp(customerId)),
    hasOAuthToken: false,
    tokenExpiresAt: null,
    accountName: null,
    accountEmail: null,
    tokenExpired: false,
    needsReconnectForAccountProfile: false,
    segmentDirectory: null,
  };
}

function isKlaviyoTokenExpired(tokenExpiresAt: string | null | undefined): boolean {
  if (!tokenExpiresAt) return false;
  return new Date(tokenExpiresAt).getTime() <= Date.now();
}

function mapKlaviyoConfig(
  customerId: number,
  klaviyoConfig: Awaited<ReturnType<typeof klaviyoConfigRepo.getKlaviyoConfigByCustomerId>>,
  hasOAuthToken: boolean,
) {
  const defaults = buildKlaviyoDefaults(customerId);
  if (!klaviyoConfig) return defaults;

  const accountName = klaviyoConfig.account_name;
  const accountEmail = klaviyoConfig.account_email;
  const tokenExpired = hasOAuthToken && isKlaviyoTokenExpired(klaviyoConfig.token_expires_at);
  const missingAccountProfile = !accountName && !accountEmail;
  const needsReconnectForAccountProfile =
    hasOAuthToken
    && missingAccountProfile
    && (!hasKlaviyoAccountsReadScope(klaviyoConfig.scopes) || tokenExpired);

  return {
    oauthAppConfigured: defaults.oauthAppConfigured,
    hasOAuthToken,
    tokenExpiresAt: klaviyoConfig.token_expires_at,
    accountName,
    accountEmail,
    tokenExpired,
    needsReconnectForAccountProfile,
    scopes: hasOAuthToken ? [...new Set((klaviyoConfig.scopes??"").split(/[\s,]+/).filter(s=>/^[a-z0-9_-]+:(read|write)$/.test(s)))] : [],
    segmentDirectory: hasOAuthToken && klaviyoConfig.segment_sync_status ? {
      status: klaviyoConfig.segment_sync_status, count: klaviyoConfig.segment_count ?? null, syncedAt: klaviyoConfig.segment_synced_at ?? null,
    } : null,
  };
}

async function getBrandName(customerId: number): Promise<string> {
  const { data, error } = await getSupabase()
    .from("customer")
    .select("nickname, email")
    .eq("id", customerId)
    .maybeSingle();

  if (error) throw error;
  return data?.nickname || data?.email || `Customer ${customerId}`;
}

async function maybeRefreshShopProfile(
  customerId: number,
  config: CustomerShopifyConfig,
): Promise<CustomerShopifyConfig> {
  if (config.shop_name && config.shop_email) return config;
  if (!(await hasSecret(config.access_token_ref))) return config;

  try {
    const token = await resolveShopifyAdminToken(config);
    const shop = await fetchShopInfo(config.shop_domain, token, config.api_version);
    return shopifyConfigRepo.upsertShopifyConfig({
      customerId,
      shopDomain: config.shop_domain,
      shopifyShopId: shop.id,
      shopName: shop.name,
      shopEmail: shop.email,
      authType: config.auth_type,
      shopifyCustomerAccountClientId: config.shopify_customer_account_client_id,
      shopifyCustomerAccountClientSecretRef: config.shopify_customer_account_client_secret_ref,
      accessTokenRef: config.access_token_ref,
      webhookSecretRef: config.webhook_secret_ref,
      scopes: config.scopes,
      apiVersion: config.api_version,
      status: config.status,
    });
  } catch {
    return config;
  }
}

async function maybeRefreshKlaviyoProfile(
  customerId: number,
  config: CustomerKlaviyoConfig,
): Promise<CustomerKlaviyoConfig> {
  if (config.account_name || config.account_email) return config;
  if (!hasKlaviyoAccountsReadScope(config.scopes)) return config;

  const tokenResult = await ensureKlaviyoAccessToken(customerId, config);
  if (!tokenResult) return config;

  try {
    const account = await fetchKlaviyoAccountInfo(
      tokenResult.accessToken,
      tokenResult.config.api_revision,
    );
    return klaviyoConfigRepo.upsertKlaviyoConfig({
      customerId,
      expectedTokenRef: config.oauth_token_ref ?? undefined,
      accountName: account.name || null,
      accountEmail: account.email || null,
    });
  } catch (err) {
    console.error("[brand-config] failed to refresh klaviyo account profile", err);
    return tokenResult.config;
  }
}

export async function getIntegrationConfig(
  customerId: number,
  { refreshProfiles = true } = {},
): Promise<Omit<BrandConfigResponse, "campaigns" | "couponModes">> {
  // The normal references are deterministic. Start their existence checks alongside the settings rows.
  // Custom references from older accounts still use the stored value.
  const checks = new Map<string, Promise<{ present: boolean } | { error: unknown }>>();
  const check = (ref: string) => {
    const result = hasSecret(ref).then(present => ({ present }), error => ({ error }));
    checks.set(ref, result);
    return result;
  };
  for (const ref of [shopifyAccessTokenRef(customerId), shopifyCustomerAccountClientSecretRef(customerId), klaviyoOauthTokenRef(customerId)]) check(ref);
  const present = async (ref: string) => {
    const result = await (checks.get(ref) ?? check(ref));
    if ("error" in result) throw result.error;
    return result.present;
  };
  const [brandName, shopifyConfig, klaviyoConfig] = await Promise.all([
    getBrandName(customerId),
    shopifyConfigRepo.getShopifyConfigByCustomerId(customerId),
    klaviyoConfigRepo.getKlaviyoConfigByCustomerId(customerId),
  ]);
  const klaviyoTokenRef =
    klaviyoConfig?.oauth_token_ref ?? (klaviyoConfig ? klaviyoOauthTokenRef(customerId) : null);

  const signInRef = shopifyConfig && customerSecretRef(shopifyConfig);
  const [hasAccessToken, hasShopifyCustomerAccountClientSecret, klaviyoHasOAuthToken] =
    await Promise.all([
      shopifyConfig ? present(shopifyConfig.access_token_ref) : Promise.resolve(false),
      signInRef ? present(signInRef) : false,
      klaviyoTokenRef?.startsWith("KLAVIYO_") ? present(klaviyoTokenRef) : Boolean(klaviyoTokenRef),
    ]);

  if (refreshProfiles && shopifyConfig) {
    if (!shopifyConfig.webhook_tenant_key) {
      void shopifyConfigRepo.ensureWebhookTenantKey(customerId, shopifyConfig).catch(() => {});
    }
    if (!shopifyConfig.shop_name || !shopifyConfig.shop_email) {
      void maybeRefreshShopProfile(customerId, shopifyConfig).catch(() => {});
    }
  }

  if (refreshProfiles && klaviyoConfig && klaviyoHasOAuthToken && !klaviyoConfig.account_name && !klaviyoConfig.account_email) {
    void maybeRefreshKlaviyoProfile(customerId, klaviyoConfig).catch(() => {});
  }

  const merchantApp = getShopifyMerchantOAuthApp(customerId);
  const shopify = shopifyConfig
    ? {
        authType: shopifyConfig.auth_type,
        shopDomain: shopifyConfig.status === "revoked" && merchantApp?.requiredShop
          ? merchantApp.requiredShop : shopifyConfig.shop_domain,
        shopifyShopId: shopifyConfig.shopify_shop_id,
        shopName: shopifyConfig.shop_name,
        shopEmail: shopifyConfig.shop_email,
        shopifyCustomerAccountClientId: shopifyConfig.shopify_customer_account_client_id,
        oauthAppConfigured: Boolean(merchantApp),
        accessTokenRef: shopifyConfig.access_token_ref,
        apiVersion: shopifyConfig.api_version,
        scopes: shopifyConfig.scopes,
        status: shopifyConfig.status,
        hasAccessToken: hasAccessToken && (!merchantApp?.requiredShop || Boolean(shopifyConfig.shopify_shop_id)),
        customerSignIn: customerSignIn(shopifyConfig, shopifyConfig.status==="active" && hasAccessToken &&
          (!merchantApp?.requiredShop || Boolean(shopifyConfig.shopify_shop_id)), hasShopifyCustomerAccountClientSecret),
        hasShopifyCustomerAccountClientSecret,
      }
    : null;

  const klaviyo = mapKlaviyoConfig(customerId, klaviyoConfig, klaviyoHasOAuthToken);

  return {
    customerId,
    brandName,
    webhookPublicBaseUrl: env.shopifyAppHost.replace(/\/$/, ""),
    consumerCustomerCallbackUrl: registeredCustomerCallback(),
    shopifyOAuthAppConfigured: Boolean(merchantApp),
    shopifyOpenInstalledApp: merchantApp?.installUrl === "https://admin.shopify.com/",
    shopifyStoreSelectionConfigured: Boolean(merchantApp?.installUrl || merchantApp?.requiredShop),
    shopify,
    klaviyo,
    shopifyConnection: null,
  };
}

export async function getBrandConfig(customerId: number): Promise<BrandConfigResponse> {
  const settings = couponSettingsRepo.getCouponSettings(customerId);
  const [integration, couponSettings, campaigns] = await Promise.all([
    getIntegrationConfig(customerId), settings,
    settings.then(value => listCampaignSummariesForCustomer(customerId, value)),
  ]);
  const defaultMode = couponSettings.default_mode;
  const modes = Object.fromEntries(
    (Object.keys(couponSettings.modes) as CouponModeId[]).map((id) => [
      id,
      {
        enabled: couponSettings.modes[id]?.enabled ?? false,
        default: id === defaultMode,
      },
    ]),
  ) as Record<CouponModeId, { enabled: boolean; default: boolean }>;

  return { ...integration, couponModes: { defaultMode, modes }, campaigns };
}

export async function saveBrandConfig(input: SaveBrandConfigInput): Promise<BrandConfigResponse> {
  if (input.shopify) {
    const s = input.shopify;
    const shopDomain = normalizeShopDomain(s.shopDomain);

    const merchantApp = getShopifyMerchantOAuthApp(input.customerId);
    if (merchantApp?.requiredShop && merchantApp.requiredShop !== shopDomain) {
      throw new Error("Use the registered development store for this brand.");
    }
    const accessTokenRef = shopifyAccessTokenRef(input.customerId);
    const existing = await shopifyConfigRepo.getShopifyConfigByCustomerId(input.customerId);
    const baseRef = shopifyCustomerAccountClientSecretRef(input.customerId);
    const customerAccountClientSecretRef = s.shopifyCustomerAccountClientSecret ? baseRef+"_"+randomUUID()
      : existing?.shopify_customer_account_client_secret_ref ?? baseRef;
    const webhookSecretRef = shopifyWebhookSecretRef(input.customerId);
    const legacyWebhookRef = existing?.webhook_secret_ref;

    if (s.shopifyCustomerAccountClientSecret) {
      await storeSecret(
        customerAccountClientSecretRef,
        s.shopifyCustomerAccountClientSecret,
      );
    }

    if (merchantApp?.clientSecret && !(await hasSecret(webhookSecretRef))) {
      await storeSecret(webhookSecretRef, merchantApp.clientSecret);
    }

    if (
      legacyWebhookRef &&
      legacyWebhookRef !== webhookSecretRef &&
      (await hasSecret(legacyWebhookRef)) &&
      !(await hasSecret(webhookSecretRef))
    ) {
      const legacyValue = await resolveSecret(legacyWebhookRef);
      await storeSecret(webhookSecretRef, legacyValue);
    }

    let shopifyShopId: string | null = null;
    let shopName: string | null | undefined;
    let shopEmail: string | null | undefined;
    if (await hasSecret(accessTokenRef)) {
      try {
        const token = await resolveShopifyAdminToken({
          customer_id: input.customerId,
          shop_domain: shopDomain,
          access_token_ref: accessTokenRef,
        });
        const shop = await fetchShopInfo(shopDomain, token, s.apiVersion);
        shopifyShopId = shop.id;
        shopName = shop.name;
        shopEmail = shop.email;
      } catch {
        // 保存配置不因连接测试失败而中断
      }
    }

    const shouldPersistCustomerAccountClientSecretRef =
      Boolean(s.shopifyCustomerAccountClientSecret) ||
      (Boolean(s.shopifyCustomerAccountClientId) && existing?.customer_account_type !== "public" &&
        existing?.shop_domain === shopDomain && existing.shopify_customer_account_client_id === s.shopifyCustomerAccountClientId &&
        (await hasSecret(customerAccountClientSecretRef)));
    const shouldPersistWebhookSecretRef = await hasSecret(webhookSecretRef);
    const hasAccessToken = await hasSecret(accessTokenRef);
    const status = hasAccessToken
      ? "active"
      : (s.status ?? existing?.status ?? "active");

    await shopifyConfigRepo.upsertShopifyConfig({
      customerId: input.customerId,
      shopDomain,
      shopifyShopId,
      shopName,
      shopEmail,
      authType: "oauth",
      shopifyAppClientId: null,
      shopifyAppClientSecretRef: null,
      shopifyCustomerAccountClientId: s.shopifyCustomerAccountClientId ?? null,
      shopifyCustomerAccountClientSecretRef: shouldPersistCustomerAccountClientSecretRef
        ? customerAccountClientSecretRef
        : null,
      accessTokenRef,
      webhookSecretRef: shouldPersistWebhookSecretRef
        ? webhookSecretRef
        : existing?.webhook_secret_ref === webhookSecretRef
          ? webhookSecretRef
          : null,
      scopes: s.scopes,
      apiVersion: s.apiVersion,
      status,
    });
  }

  if (input.couponModes) {
    await couponSettingsRepo.upsertCouponSettings({
      customerId: input.customerId,
      defaultMode: input.couponModes.defaultMode,
      modes: input.couponModes.modes,
    });
  }

  return getBrandConfig(input.customerId);
}

export async function disconnectShopifyAuthorization(
  customerId: number,
): Promise<BrandConfigResponse> {
  const existing = await shopifyConfigRepo.getShopifyConfigByCustomerId(customerId);
  if (!existing) {
    throw new Error("Shopify is not configured");
  }
  if (existing.status !== "active" || !(await shopifyConfigRepo.releaseShopifyConfig(existing))) {
    throw new Error("The Shopify connection changed. Refresh and try again.");
  }
  if (env.secretsProvider === "env") await deleteSecret(existing.access_token_ref);

  return getBrandConfig(customerId);
}

export async function disconnectKlaviyoAuthorization(
  customerId: number,
): Promise<BrandConfigResponse> {
  const existing = await klaviyoConfigRepo.getKlaviyoConfigByCustomerId(customerId);
  if (!existing) return getBrandConfig(customerId);

  const legacyAccessRef = klaviyoOauthTokenRef(customerId);
  const accessRef = existing.oauth_token_ref ?? legacyAccessRef;
  const refreshRef = existing.oauth_refresh_ref ??
    (accessRef === legacyAccessRef ? klaviyoOauthRefreshRef(customerId) : null);
  if (!refreshRef || !(await hasSecret(refreshRef))) {
    if (!existing.oauth_token_ref && !existing.oauth_refresh_ref && !(await hasSecret(accessRef))) {
      return getBrandConfig(customerId);
    }
    throw new Error("The refresh token is missing. Reconnect through the Klaviyo installation link, then try Disconnect again.");
  }

  await revokeKlaviyoInstallation(customerId, await resolveSecret(refreshRef));
  if (!(await klaviyoConfigRepo.releaseKlaviyoConfig(existing))) {
    throw new Error("The Klaviyo connection changed. Refresh and try again.");
  }
  if (env.secretsProvider === "env") {
    await deleteSecret(accessRef);
    await deleteSecret(refreshRef);
  }

  return getBrandConfig(customerId);
}

