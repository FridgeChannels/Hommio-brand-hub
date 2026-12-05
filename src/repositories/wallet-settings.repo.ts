import type { BrandAppearance } from "../api/brand-identity.js";
import { getSupabase } from "../clients/supabase.client.js";

export interface WalletSettings {
  logoUrl: string | null;
  shopUrl: string | null;
}

function publicUrl(value: unknown, field: string): string | null {
  if (value === null || value === "") return null;
  if (typeof value === "string" && value.length <= 4096) {
    const address = value.trim();
    if (!address) return null;
    if (/^https:\/\//i.test(address) && !/[\s\\]/.test(address)) {
      try {
        const url = new URL(address);
        if (url.protocol === "https:" && !url.username && !url.password)
          return url.href;
      } catch {
        /* Supply a field-specific message for malformed addresses. */
      }
    }
  }
  throw new Error(
    field + " must be a full HTTPS URL without account credentials.",
  );
}

export function parseWalletSettings(input: {
  logoUrl?: unknown;
  shopUrl?: unknown;
}): WalletSettings {
  return {
    logoUrl: publicUrl(input.logoUrl, "Points card logo"),
    shopUrl: publicUrl(input.shopUrl, "Shop Now destination"),
  };
}

export function walletPresentation(
  settings: WalletSettings,
  domain: unknown,
): WalletSettings {
  const shopifyStore =
    typeof domain === "string" &&
    /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(domain)
      ? "https://" + domain
      : null;
  return {
    logoUrl: settings.logoUrl,
    shopUrl: settings.shopUrl ?? shopifyStore,
  };
}

export async function readWalletSettings(
  customerId: number,
): Promise<WalletSettings> {
  const { data, error } = await getSupabase()
    .from("hommio_brand_setting")
    .select("wallet_logo_url,wallet_shop_url")
    .eq("customer_id", customerId)
    .maybeSingle();
  if (error) throw error;
  return {
    logoUrl: data?.wallet_logo_url ?? null,
    shopUrl: data?.wallet_shop_url ?? null,
  };
}

export async function readWalletBrandSettings(customerId: number): Promise<WalletSettings & {appearance: BrandAppearance | null}> {
  const {data, error} = await getSupabase().rpc("hommio_wallet_brand_settings", {p_customer:customerId});
  if (error?.code === "PGRST202" || error?.code === "42883") {
    return {...await readWalletSettings(customerId), appearance:null};
  }
  if (error || !data) throw error ?? new Error("Missing wallet brand settings.");
  return {logoUrl:data.logoUrl ?? null,shopUrl:data.shopUrl ?? null,appearance:data.appearance ?? null};
}

export async function saveWalletSettings(
  customerId: number,
  input: { logoUrl?: unknown; shopUrl?: unknown },
): Promise<WalletSettings> {
  const settings = parseWalletSettings(input);
  const { error } = await getSupabase().from("hommio_brand_setting").upsert(
    {
      customer_id: customerId,
      wallet_logo_url: settings.logoUrl,
      wallet_shop_url: settings.shopUrl,
    },
    { onConflict: "customer_id" },
  );
  if (error) throw error;
  return settings;
}
