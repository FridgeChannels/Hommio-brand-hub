/** 线上 Shopify 店铺里 Toki 钱包的挂载点。等级、会员卡和权益由这段模块自己画。 */
export const TOKI_WALLET_ROOT_ID = "toki-shopify-integration-embed-wallet-v2-root";
export const TOKI_WALLET_SETTINGS_ID = "toki-shopify-integration-embed-wallet-v2-settings";
export const TOKI_STOREFRONT_CONFIG_URL = "https://api.buildwithtoki.com/integrations/shopify/config";
export const TOKI_STOREFRONT_CONFIG_HEADER = "x-shopify-shop-domain";

export function tokiWalletMount(input: { shopDomain: string | null; designId: string | null }) {
  return {
    shopDomain: input.shopDomain,
    designId: input.designId,
    rootId: TOKI_WALLET_ROOT_ID,
    settingsId: TOKI_WALLET_SETTINGS_ID,
    configUrl: TOKI_STOREFRONT_CONFIG_URL,
    configHeader: TOKI_STOREFRONT_CONFIG_HEADER,
  };
}
