import type { BrandAppearance } from "../api/brand-identity.js";
import type { ShopifyCouponDisplay } from "../shopify/coupon-display.js";
import { getSupabase } from "../clients/supabase.client.js";
import type { CardContext } from "../api/registered-card.js";
import type { PersonalAudience } from "../api/card-audience.js";
import { publicUrl } from "../api/card-outbound.js";

async function pointsBalance(card: CardContext) {
  const db = getSupabase();
  const memberBalance = await db.rpc("hommio_point_balance",{p_customer:card.customer_id,p_sn:card.sn});
  if (!memberBalance.error && typeof memberBalance.data === "number") return memberBalance.data;
  if (memberBalance.error && memberBalance.error.code !== "PGRST202" && memberBalance.error.code !== "42883") throw memberBalance.error;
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
  points: number | null;
  offers: Offer[];
  tokiReady?: boolean | null;
  shop: { shop_domain: string; shopify_shop_id: string | null } | null;
}

function publicOffers(offers: Offer[]) {
  return offers.map(({ id, title, threshold, available, expires_at }) => ({
    id, title, threshold, available, expiresAt: expires_at,
  }));
}

// Internal linkage only. A ready ticket's public ID is its assignment ID.
const ticketCampaign = new WeakMap<object, string>();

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
  const issued = {
    id: row.assignment_id,
    title: campaign.name,
    state,
    expiresAt: end,
    ...(state === "ready" ? { code: ticket.code } : {}),
    ...(hasShopifyDiscount ? { shopUrl } : {}),
  };
  if (hasShopifyDiscount) ticketCampaign.set(issued, row.campaign_id);
  return [issued];
}

type Rule = NonNullable<ShopifyCouponDisplay["quikr"]>;
type ScopeRow = { coupon: { id: string; campaign_id: string }; rule: Rule | null };

export async function quikrWallet(card: CardContext, wallet: Pick<ReturnType<typeof hommioWalletRecords>, "coupons" | "offers">,
  visibleProducts: () => Promise<string[]>) {
  // Only extend cards already authorized by the wallet. Never serialize display codes or Shopify IDs.
  const coupons = wallet.coupons.map(({ id, title, state, expiresAt }) => ({ id, title, state, expiresAt }));
  const offers = wallet.offers;
  const issued = new Set(wallet.coupons.map(c => ticketCampaign.get(c)).filter(Boolean));
  const available = new Set(offers.filter(o => o.available).map(o => o.id));
  if (!issued.size && !available.size) return { coupons, offers };
  try {
    const db = getSupabase();
    const { data, error } = await db.from("hommio_shopify_coupon_display")
      .select("rule:display->quikr,coupon:hommio_coupon!inner(id,campaign_id)")
      .eq("customer_id", card.customer_id).eq("coupon.customer_id", card.customer_id)
      .eq("coupon.channel", "dtc").eq("coupon.source", "shopify");
    if (error) return { coupons, offers };
    const rows = ((data ?? []) as unknown as ScopeRow[]).filter(({ coupon, rule }) =>
      rule && coupon?.campaign_id && (available.has(coupon.id) || issued.has(coupon.campaign_id)));
    const products = new Map<string, string>();
    if (rows.some(row => row.rule?.discountTarget === "product")) {
      const visible: string[] = await visibleProducts().catch(() => []);
      if (visible.length) {
        const result = await db.from("hommio_product").select("id,external_id")
          .eq("customer_id", card.customer_id).eq("channel", "dtc").in("id", visible);
        if (!result.error) for (const item of result.data ?? []) {
          if (visible.includes(item.id)) products.set(item.external_id, item.id);
        }
      }
    }
    // QUIKR also shows published catalog items outside the home recommendations
    // for non-personalized DTC cards. Match the consumer catalog's publication rules.
    const remaining = [...new Set(rows.flatMap(({ rule }) => rule?.productGids ?? []))]
      .filter(gid => !products.has(gid));
    if (remaining.length) {
      const context = await db.rpc("hommio_card_target_context", { p_sn: card.sn, p_area: "home" });
      const homeCard = context.data;
      if (!context.error && homeCard?.sn === card.sn && homeCard.customer_id === card.customer_id &&
          homeCard.channel === "dtc" && homeCard.tier_targeted === false && homeCard.needs &&
          !Object.values(homeCard.needs).some(Boolean)) {
        for (let start = 0; start < remaining.length; start += 100) {
          const result = await db.from("hommio_product").select("id,title,external_id,product_type,tags,quikr_details")
            .eq("customer_id", card.customer_id).eq("channel", "dtc").in("status", ["active", "published"])
            .in("external_id", remaining.slice(start, start + 100));
          for (const item of result.data ?? []) {
            if (!item.title?.trim() || /[<>@]|https?:|[\x00-\x1f]/i.test(item.title)) continue;
            const labels = [item.product_type, ...(item.tags ?? [])].join(" ");
            if (/\b(?:private|hidden|unpublished|internal[- ]only|staff[- ]only|unlisted)\b/i.test(labels)) continue;
            const conceptCopy = /\b(?:concept|not[- ]for[- ]sale|pending[- ]verification)\b/i.test(labels);
            if (!conceptCopy && (item.quikr_details ?? []).some((line: string) => /internal (?:review|only)/i.test(line))) continue;
            products.set(item.external_id, item.id);
          }
        }
      }
    }
    function scope(rule?: Rule | null) {
      if (!rule || (rule.validUntil != null && !(Date.parse(rule.validUntil) > Date.now()))) return {};
      const { discountTarget, minPurchaseAmount, minPurchaseQuantity, currencyCode } = rule;
      if (minPurchaseAmount != null && (!Number.isFinite(minPurchaseAmount) || minPurchaseAmount < 0 ||
          typeof currencyCode !== "string" || !/^[A-Z]{3}$/.test(currencyCode))) return {};
      if (minPurchaseQuantity != null && (!Number.isSafeInteger(minPurchaseQuantity) || minPurchaseQuantity < 1)) return {};
      const productIds = discountTarget === "product" && Array.isArray(rule.productGids)
        ? rule.productGids.flatMap(gid => products.get(gid) ?? []) : undefined;
      if (discountTarget === "order" ? rule.productGids != null : !productIds?.length) return {};
      return { restrictions: { discountTarget, productIds, minPurchaseAmount, minPurchaseQuantity,
        currencyCode: minPurchaseAmount != null ? currencyCode : undefined } };
    }
    return {
      coupons: coupons.map((coupon, i) => {
        const campaign = ticketCampaign.get(wallet.coupons[i]!);
        const matching = rows.filter(row => row.coupon.campaign_id === campaign);
        return matching.length === 1 ? { ...coupon, ...scope(matching[0]?.rule) } : coupon;
      }),
      offers: offers.map(offer => offer.available
        ? { ...offer, ...scope(rows.find(row => row.coupon.id === offer.id)?.rule) } : offer),
    };
  } catch { return { coupons, offers }; }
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
    issuedCoupons(card, shopRead),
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
    coupons,
    ...(integration.data?.status === "ready" ? { toki: true } : {}),
    points: integration.data?.status === "ready" ? null : balance,
    offers: publicOffers(integration.data?.status === "ready" ? [] : offers.data ?? []),
    ...walletPresentation(appearance),
  };
}
