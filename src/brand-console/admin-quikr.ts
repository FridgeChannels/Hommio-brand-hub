import type { Channel } from "../hommio/brand-console.js";
import { listCampaigns, openCampaignCard } from "./admin-campaigns.js";
import {
  brandView,
  couponCatalogSource,
  createWorkspace,
  quikrMatch,
  type Workspace,
  type WorkspaceCoupon,
} from "./workflows.js";

const DOC_SECTIONS = [
  { purpose: "subscribe", title: "Subscribe" },
  { purpose: "unsubscribe", title: "Unsubscribe" },
  { purpose: "cart", title: "Cart" },
  { purpose: "products", title: "Products" },
  { purpose: "campaign", title: "Campaign" },
] as const;

export type QuikrLink = {
  purpose: string;
  title: string;
  url: string;
  maintainable: true;
};

export type QuikrProduct = {
  id: string;
  title: string;
  tags: string[];
  productType: string | null;
  productTypes: string[];
  classifications: string[];
  matchTerms: string[];
  url: string | null;
};

export type QuikrCandidate = {
  title: string;
  url: string;
  source: "link" | "product" | "campaign" | "coupon" | "recharge";
};

export type QuikrView = {
  channel: Channel;
  document: string;
  documentEditable: false;
  products: QuikrProduct[];
  links: QuikrLink[];
  recharge: {
    connected: boolean;
    customerScope: boolean;
    customerLoggedIn: false;
    cancelWithAdminToken: false;
  };
  autoNavigate: false;
};

export type CatalogProduct = {
  id: string;
  title: string;
  tags?: string[];
  productType?: string;
  productTypes?: string[];
  classifications?: string[];
  url?: string;
  asin?: string;
  brand?: string;
  handle?: string;
  vendor?: string;
  status?: string;
  imageUrl?: string | null;
  price?: string | null;
};

export type RechargeGate = {
  connected?: boolean;
  customerLoggedIn?: boolean;
  customerScope?: boolean;
};

export type QuikrMatchInput = {
  channel: Channel;
  text: string;
  sn?: string;
  at?: Date;
  adminToken?: string;
  recharge?: RechargeGate;
};

export type QuikrEntry = {
  id: string;
  source: "product" | "coupon" | "campaign" | "link";
  title: string;
  url: string;
};

export type QuikrMatchResult = {
  candidates: QuikrCandidate[];
  found: boolean;
  message?: "Not found";
  autoNavigate: false;
  cancelApiCalled: false;
};

const urlsByWorkspace = new WeakMap<Workspace, Map<string, string>>();

export function createAdminQuikr(): { workspace: Workspace } {
  return { workspace: createWorkspace() };
}

export function openQuikr(workspace: Workspace, channel: Channel): QuikrView {
  const view = brandView(workspace, channel);
  const urls = urlsFor(workspace);
  return {
    channel: view.channel,
    document: channelDocument(workspace, channel, view.products.map((product) => product.title), view.links.map((link) => link.title)),
    documentEditable: false,
    products: view.products.map((product) => {
      const matchTerms = product.channel === "amazon"
        ? [product.title, ...(product.productTypes || []), ...(product.classifications || [])]
        : [product.title, ...(product.tags || []), product.productType || ""];
      return {
        id: product.id,
        title: product.title,
        tags: product.channel === "dtc" ? [...product.tags] : [],
        productType: product.productType,
        productTypes: [...(product.productTypes || [])],
        classifications: [...(product.classifications || [])],
        matchTerms: matchTerms.map((term) => term.trim().toLowerCase()).filter(Boolean),
        url: tracked(workspace, channel, urls.get(productKey(channel, product.id)) ?? null),
      };
    }),
    links: view.links.map((link) => ({
      purpose: link.purpose,
      title: link.title,
      url: link.url,
      maintainable: true as const,
    })),
    recharge: {
      connected: workspace.recharge.connected,
      customerScope: workspace.recharge.customerScope,
      customerLoggedIn: false,
      cancelWithAdminToken: false,
    },
    autoNavigate: false,
  };
}

export function addBrandLink(
  workspace: Workspace,
  input: { channel: Channel; purpose: string; title: string; url: string },
): QuikrLink[] {
  const purpose = input.purpose.trim().toLowerCase();
  const title = input.title.trim();
  if (!purpose) throw new Error("Link purpose is required");
  if (!title) throw new Error("Link title is required");
  workspace.links.push({
    channel: input.channel,
    purpose,
    title,
    url: httpUrl(input.url),
  });
  return openQuikr(workspace, input.channel).links;
}

export function refreshProducts(
  workspace: Workspace,
  channel: Channel,
  catalog: CatalogProduct[],
): QuikrProduct[] {
  const urls = urlsFor(workspace);
  for (const product of workspace.products) {
    if (product.channel === channel) urls.delete(productKey(channel, product.id));
  }
  workspace.products = workspace.products.filter((product) => product.channel !== channel);
  for (const item of catalog) {
    const id = item.id.trim();
    const title = item.title.trim();
    if (!id || !title) throw new Error("Product id and title are required");
    if (channel === "amazon") {
      workspace.products.push({
        id,
        channel,
        title,
        tags: [],
        handle: null,
        productType: null,
        vendor: null,
        status: null,
        imageUrl: item.imageUrl ?? null,
        price: null,
        asin: (item.asin || id).trim(),
        brand: item.brand?.trim() || null,
        productTypes: (item.productTypes || []).map((value) => value.trim()).filter(Boolean),
        classifications: (item.classifications || []).map((value) => value.trim()).filter(Boolean),
      });
    } else {
      workspace.products.push({
        id,
        channel,
        title,
        tags: (item.tags || []).map((tag) => tag.trim().toLowerCase()).filter(Boolean),
        handle: item.handle?.trim() || null,
        productType: item.productType?.trim() || null,
        vendor: item.vendor?.trim() || null,
        status: item.status?.trim() || "active",
        imageUrl: item.imageUrl ?? null,
        price: item.price ?? null,
        asin: null,
        brand: null,
        productTypes: [],
        classifications: [],
      });
    }
    const rawUrl = item.url?.trim();
    if (rawUrl) urls.set(productKey(channel, id), httpUrl(rawUrl));
  }
  return openQuikr(workspace, channel).products;
}

export function matchQuikrIntent(workspace: Workspace, input: QuikrMatchInput): QuikrMatchResult {
  const previous = {
    connected: workspace.recharge.connected,
    customerLoggedIn: workspace.recharge.customerLoggedIn,
    customerScope: workspace.recharge.customerScope,
  };
  const flags = {
    connected: input.recharge?.connected ?? previous.connected,
    customerLoggedIn: input.recharge?.customerLoggedIn ?? false,
    customerScope: input.recharge?.customerScope ?? previous.customerScope,
  };
  workspace.recharge.connected = flags.connected;
  workspace.recharge.customerLoggedIn = flags.customerLoggedIn;
  workspace.recharge.customerScope = flags.customerScope;
  try {
    const query = input.text.trim().toLowerCase();
    const channel = input.channel;
    const links = workspace.links.filter((link) => link.channel === channel);
    const products = workspace.products.filter((product) => product.channel === channel);
    const urls = urlsFor(workspace);
    const candidates: QuikrCandidate[] = [];

    for (const hit of quikrMatch(workspace, channel, input.text)) {
      if (hit.url.startsWith("product:")) {
        const id = hit.url.slice("product:".length);
        const product = products.find((item) => item.id === id);
        if (!product) continue;
        const url = tracked(workspace, channel, urls.get(productKey(channel, id)) ?? null) ?? hit.url;
        candidates.push({ title: product.title, url, source: "product" });
        continue;
      }
      const link = links.find((item) => item.url === hit.url);
      if (!link || !linkMatches(query, link.purpose, link.title)) continue;
      candidates.push({ title: link.title, url: link.url, source: "link" });
    }

    for (const section of DOC_SECTIONS) {
      if (!linkMatches(query, section.purpose, section.title)) continue;
      const link = links.find((item) => item.purpose.toLowerCase() === section.purpose);
      if (!link) continue;
      candidates.push({ title: link.title, url: link.url, source: "link" });
    }

    const campaign = campaignCandidate(workspace, channel, query, input.sn, input.at);
    if (campaign) candidates.push(campaign);

    for (const coupon of usableCoupons(workspace, channel)) {
      if (!textMatches(query, coupon.title)) continue;
      candidates.push({
        title: coupon.title,
        url: couponJump(workspace, channel, coupon),
        source: "coupon",
      });
    }

    const listed = dedupe(candidates).filter((item) => inLibrary(workspace, channel, urls, item));
    return {
      candidates: listed,
      found: listed.length > 0,
      message: listed.length > 0 ? undefined : "Not found",
      autoNavigate: false,
      cancelApiCalled: adminTokenCancels(input.adminToken),
    };
  } finally {
    workspace.recharge.connected = previous.connected;
    workspace.recharge.customerLoggedIn = previous.customerLoggedIn;
    workspace.recharge.customerScope = previous.customerScope;
  }
}

function campaignCandidate(
  workspace: Workspace,
  channel: Channel,
  query: string,
  sn: string | undefined,
  at: Date | undefined,
): QuikrCandidate | null {
  const serial = sn?.trim();
  if (!serial) return null;
  const card = openCampaignCard(workspace, serial, at ?? new Date());
  if (card.phase !== "campaign" || !card.campaignId) return null;
  const campaign = listCampaigns(workspace, channel).find((item) => item.id === card.campaignId);
  if (!campaign) return null;
  const hero = heroTitle(campaign.blocks);
  if (!textMatches(query, campaign.name) && !textMatches(query, hero)) return null;
  return {
    title: campaign.name,
    url: `campaign:${campaign.id}`,
    source: "campaign",
  };
}

function inLibrary(
  workspace: Workspace,
  channel: Channel,
  urls: Map<string, string>,
  candidate: QuikrCandidate,
): boolean {
  if (candidate.source === "recharge") return false;
  if (candidate.source === "link") {
    return workspace.links.some((link) => link.channel === channel && link.url === candidate.url);
  }
  if (candidate.source === "product") {
    return workspace.products.some((product) => {
      if (product.channel !== channel) return false;
      const stored = urls.get(productKey(channel, product.id));
      const jump = tracked(workspace, channel, stored ?? null) ?? `product:${product.id}`;
      return candidate.url === jump || candidate.url === `product:${product.id}`;
    });
  }
  if (candidate.source === "coupon") {
    return usableCoupons(workspace, channel).some((coupon) => candidate.url === couponJump(workspace, channel, coupon));
  }
  if (candidate.source === "campaign") {
    return listCampaigns(workspace, channel).some((campaign) => candidate.url === `campaign:${campaign.id}`);
  }
  return false;
}

function linkMatches(query: string, purpose: string, title: string): boolean {
  const normalizedPurpose = purpose.trim().toLowerCase();
  const normalizedTitle = title.trim().toLowerCase();
  if (subscribeOnlyInsideUnsubscribe(query)) {
    const purposeIsSubscribe = normalizedPurpose === "subscribe";
    const titleIsSubscribe = normalizedTitle === "subscribe";
    if (purposeIsSubscribe && titleIsSubscribe) return false;
  }
  return textMatches(query, normalizedPurpose) || textMatches(query, normalizedTitle);
}

function subscribeOnlyInsideUnsubscribe(query: string): boolean {
  if (!query.includes("unsubscribe")) return false;
  return !query.replace(/unsubscribe/g, " ").includes("subscribe");
}

function textMatches(query: string, label: string): boolean {
  const value = label.trim().toLowerCase();
  if (!query || !value) return false;
  if (query.includes(value)) return true;
  if (query.length < 3) return false;
  return value.includes(query);
}

function heroTitle(blocks: { block_type: string; payload: unknown }[]): string {
  const hero = blocks.find((block) => block.block_type === "hero");
  const payload = hero?.payload;
  if (!payload || typeof payload !== "object" || !("title" in payload)) return "";
  const title = payload.title;
  return typeof title === "string" ? title : "";
}

function dedupe(items: QuikrCandidate[]): QuikrCandidate[] {
  const seen = new Set<string>();
  const out: QuikrCandidate[] = [];
  for (const item of items) {
    const key = `${item.source}\n${item.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function adminTokenCancels(adminToken: string | undefined): false {
  void adminToken;
  return false;
}

function urlsFor(workspace: Workspace): Map<string, string> {
  let urls = urlsByWorkspace.get(workspace);
  if (!urls) {
    urls = new Map();
    urlsByWorkspace.set(workspace, urls);
  }
  return urls;
}

function channelDocument(
  workspace: Workspace,
  channel: Channel,
  productTitles: string[],
  linkTitles: string[],
): string {
  const coupons = usableCoupons(workspace, channel).map((coupon) => coupon.title);
  const campaigns = listCampaigns(workspace, channel).map((campaign) => campaign.name);
  const lines = [
    `# ${channel === "amazon" ? "Amazon" : "DTC"}`,
    "## Products",
    ...productTitles.map((title) => `- ${title}`),
    "## Coupons",
    ...coupons.map((title) => `- ${title}`),
    "## Campaigns",
    ...campaigns.map((title) => `- ${title}`),
    "## Links",
    ...linkTitles.map((title) => `- ${title}`),
  ];
  return lines.join("\n");
}

function usableCoupons(workspace: Workspace, channel: Channel): WorkspaceCoupon[] {
  const source = couponCatalogSource(workspace, channel);
  return workspace.coupons.filter((coupon) => (
    coupon.channel === channel && coupon.source === source && coupon.enabled !== false
  ));
}

export function quikrEntries(workspace: Workspace, channel: Channel): QuikrEntry[] {
  const urls = urlsFor(workspace);
  const used = new Set<string>();
  const entries: QuikrEntry[] = [];
  const push = (entry: QuikrEntry) => {
    let id = entry.id;
    let n = 2;
    while (used.has(id)) id = `${entry.id}:${n++}`;
    used.add(id);
    entries.push({ ...entry, id });
  };
  for (const product of workspace.products.filter((item) => item.channel === channel)) {
    push({
      id: `product:${product.id}`,
      source: "product",
      title: product.title,
      url: tracked(workspace, channel, urls.get(productKey(channel, product.id)) ?? null) ?? `product:${product.id}`,
    });
  }
  for (const coupon of usableCoupons(workspace, channel)) {
    push({
      id: `coupon:${coupon.id}`,
      source: "coupon",
      title: coupon.title,
      url: couponJump(workspace, channel, coupon),
    });
  }
  for (const campaign of listCampaigns(workspace, channel)) {
    push({
      id: `campaign:${campaign.id}`,
      source: "campaign",
      title: campaign.name,
      url: `campaign:${campaign.id}`,
    });
  }
  for (const link of workspace.links.filter((item) => item.channel === channel)) {
    push({
      id: `link:${link.purpose.trim().toLowerCase()}`,
      source: "link",
      title: link.title,
      url: link.url,
    });
  }
  return entries;
}

function couponJump(workspace: Workspace, channel: Channel, coupon: WorkspaceCoupon): string {
  const asin = coupon.asins[0];
  if (channel === "amazon" && asin) {
    return tracked(workspace, channel, `https://www.amazon.com/dp/${asin}`) ?? `coupon:${coupon.id}`;
  }
  return `coupon:${coupon.id}`;
}

function tracked(workspace: Workspace, channel: Channel, url: string | null): string | null {
  if (!url) return null;
  const tag = workspace.tracking[channel]?.trim();
  if (!tag || !/^https?:/i.test(url)) return url;
  const query = tag.replace(/^\?/, "");
  if (url.includes(query)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}${query}`;
}

function productKey(channel: Channel, id: string): string {
  return `${channel}:${id}`;
}

function httpUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Link URL must be an http(s) address");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Link URL must be an http(s) address");
  }
  return url.toString();
}
