import type { BrandAppearance } from "../api/brand-identity.js";
import { getSupabase } from "../clients/supabase.client.js";
import type { CardContext } from "../api/registered-card.js";
import type { PersonalAudience } from "../api/card-audience.js";
import { publicUrl } from "../api/card-outbound.js";

async function pointsBalance(card: CardContext) {
  const db = getSupabase();
  let total = 0;
  let cursor: string | undefined;
  // Keep historical balances accurate beyond PostgREST's per-request row limit.
  for (;;) {
    let query = db
      .from("hommio_point_ledger")
      .select("id,points")
      .eq("customer_id", card.customer_id)
      .eq("sn", card.sn)
      .order("id")
      .limit(500);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query;
    if (error) throw error;
    for (const row of data) total += row.points;
    if (data.length < 500) return total;
    cursor = data[data.length - 1]!.id;
  }
}

interface Assignment {
  assignment_id: string;
  campaign_id: string;
  campaign: {
    name: string;
    status: string;
    starts_at: string | null;
    ends_at: string | null;
    shopify_discount_node_id?: string | null;
  };
  ticket: {
    campaign_id: string;
    code: string;
    status: string;
    usage_mode: string;
    expires_at: string | null;
  };
  redemptions: { assignment_id: string }[];
}

interface Offer {
  id: string;
  title: string;
  threshold: number;
  available: boolean;
  expires_at: string | null;
}

export interface HommioWalletSnapshot {
  assignments: Assignment[];
  points: number;
  offers: Offer[];
  shop: { shop_domain: string; shopify_shop_id: string | null } | null;
}

function publicOffers(offers: Offer[]) {
  return offers.map(({ id, title, threshold, available, expires_at }) => ({
    id, title, threshold, available, expiresAt: expires_at,
  }));
}

export function assignedOffer(row: Assignment, now: number, shopDomain?: string | null) {
  const { campaign, ticket } = row;
  if (ticket.campaign_id !== row.campaign_id) return [];
  const end =
    [ticket.expires_at, campaign.ends_at]
      .filter((v): v is string => !!v)
      .sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
  const used =
    row.redemptions.length > 0 ||
    (ticket.usage_mode !== "shared" && ticket.status === "redeemed");
  const expired =
    ticket.status === "expired" ||
    campaign.status === "expired" ||
    (end && Date.parse(end) <= now);
  const ready =
    campaign.status === "active" &&
    (!campaign.starts_at || Date.parse(campaign.starts_at) <= now) &&
    (ticket.status === "assigned" ||
      (ticket.usage_mode === "shared" && ticket.status === "available"));
  const state = used
    ? "used"
    : expired
      ? "expired"
      : ready
        ? "ready"
        : "unavailable";
  const hasShopifyDiscount = state === "ready" && Boolean(campaign.shopify_discount_node_id);
  const shopUrl = hasShopifyDiscount && shopDomain && /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(shopDomain)
    ? `https://${shopDomain}/discount/${encodeURIComponent(ticket.code)}?redirect=%2Fcollections%2Fall`
    : null;
  return [
    {
      id: row.assignment_id,
      title: campaign.name,
      state,
      expiresAt: end,
      ...(state === "ready" ? { code: ticket.code } : {}),
      ...(hasShopifyDiscount ? { shopUrl } : {}),
    },
  ];
}

function walletPresentation(appearance?: BrandAppearance | null) {
  return {
    logoUrl: appearance?.wordmarkUrl || appearance?.logoUrl || null,
    shopUrl: publicUrl(appearance?.websiteUrl),
  };
}

async function readWalletAppearance(customerId: number): Promise<BrandAppearance | null> {
  const { data, error } = await getSupabase().rpc("hommio_brand_appearance", { p_customer: customerId });
  if (error?.code === "PGRST202" || error?.code === "42883") return null;
  if (error) throw error;
  return data;
}

export function hommioWalletRecords(card: CardContext, snapshot: HommioWalletSnapshot, appearance?: BrandAppearance | null) {
  const now = Date.now();
  const shopDomain = snapshot.shop?.shopify_shop_id ? snapshot.shop.shop_domain : null;
  return {
    sn: card.sn,
    brand: appearance?.name || card.brand,
    ...(appearance && { appearance }),
    channel: card.channel,
    coupons: snapshot.assignments.flatMap(row => assignedOffer(row, now, shopDomain)),
    points: snapshot.points,
    offers: publicOffers(snapshot.offers),
    ...walletPresentation(appearance),
  };
}

async function issuedCoupons(card: CardContext, shop: PromiseLike<{data: {shop_domain: string; shopify_shop_id: string | null} | null}>) {
  const now = Date.now();
  const coupons = [];
  let cursor: string | undefined;
  for (;;) {
    let query = getSupabase()
      .from("fc_coupon_assignment")
      .select(
        `assignment_id,campaign_id,
        magnet:magnet!inner(registration:hommio_card!hommio_card_physical_owner_fk!inner(sn,customer_id)),
        campaign:fc_coupon_campaign!inner(customer_id,name,status,starts_at,ends_at,shopify_discount_node_id),
        ticket:fc_coupon_code!inner(customer_id,campaign_id,code,status,usage_mode,expires_at),
        redemptions:fc_coupon_redemption(assignment_id,customer_id)`,
      )
      .eq("customer_id", card.customer_id)
      .eq("magnet.registration.sn", card.sn)
      .eq("magnet.registration.customer_id", card.customer_id)
      .eq("campaign.customer_id", card.customer_id)
      .eq("ticket.customer_id", card.customer_id)
      .eq("redemptions.customer_id", card.customer_id)
      .order("assignment_id")
      .limit(500);
    if (cursor) query = query.gt("assignment_id", cursor);
    const { data, error } = await query.returns<Assignment[]>();
    if (error) throw error;
    const { data: store } = await shop;
    for (const row of data) coupons.push(...assignedOffer(row, now, store?.shopify_shop_id ? store.shop_domain : null));
    if (data.length < 500) return coupons;
    cursor = data[data.length - 1]!.assignment_id;
  }
}

export async function cardCouponOffers(card: CardContext, audience?: Promise<PersonalAudience | undefined>) {
  const personal=await audience;
  return personal
    ? getSupabase().rpc("hommio_card_personal_action",{...personal.args,p_action:"offers"})
    : getSupabase().rpc("hommio_card_coupon_offers",{p_customer:card.customer_id,p_sn:card.sn});
}

export async function cardRecords(card: CardContext, audience?: Promise<PersonalAudience | undefined>) {
  const db = getSupabase();
  const dtc = card.channel === "dtc";
  if (!dtc)
    return {
      sn: card.sn,
      brand: card.brand,
      channel: card.channel,
      points: null,
      coupons: [],
      offers: [],
      shopUrl: null,
      logoUrl: null,
    };
  const shopRead = db.from("customer_shopify_config").select("shop_domain,shopify_shop_id")
    .eq("customer_id", card.customer_id).eq("status", "active").maybeSingle()
    .then(result => result);
  const [coupons, integration, balance, offers, shop, appearance] = await Promise.all([
    card.toki ? [] : issuedCoupons(card, shopRead),
    typeof card.toki === "boolean" ? {data:{status:card.toki ? "ready" : null},error:null} : db
      .from("hommio_integration")
      .select("status")
      .eq("customer_id", card.customer_id)
      .eq("provider", "toki")
      .maybeSingle(),
    card.toki ? null : pointsBalance(card),
    card.toki ? {data:[],error:null} : cardCouponOffers(card,audience),
    shopRead,
    readWalletAppearance(card.customer_id),
  ]);
  if (integration.error || offers.error || shop.error)
    throw integration.error ?? offers.error ?? shop.error;
  return {
    sn: card.sn,
    brand: appearance?.name || card.brand,
    ...(appearance && { appearance }),
    channel: card.channel,
    coupons:integration.data?.status === "ready" ? [] : coupons,
    ...(integration.data?.status === "ready" ? { toki: true } : {}),
    points: integration.data?.status === "ready" ? null : balance,
    offers: publicOffers(integration.data?.status === "ready" ? [] : offers.data ?? []),
    ...walletPresentation(appearance),
  };
}
