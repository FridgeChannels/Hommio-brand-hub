import { readQuikrDocumentForSearch } from "./card-quikr-shortcuts.js";
import { loadTracking } from "./brand-store.js";
import { loadTokiStatus } from "./membership-premises.js";
import { replacePublishedCampaigns } from "../brand-console/admin-campaigns.js";
import { refreshProducts } from "../brand-console/admin-quikr.js";
import { loadCouponCatalog } from "./coupon-catalog.js";
import type { Channel } from "../hommio/brand-console.js";
import {
  insertQuikrLink,
  listQuikrLinks,
  listStoredCampaigns,
  listStoredProducts,
  saveQuikrDocument,
} from "../repositories/hommio-quikr.repo.js";
import type { Workspace } from "../brand-console/workflows.js";

/** Quikr 页的链接、商品和券以库里的行为准。说明按当前渠道重写。 */
export async function loadQuikrLibrary(workspace: Workspace, customerId: number): Promise<void> {
  const [products, campaigns, rows] = await Promise.all([
    listStoredProducts(customerId),
    listStoredCampaigns(customerId),
    listQuikrLinks(customerId),
    loadCouponCatalog(workspace, customerId),
    loadTracking(workspace, customerId),
    loadTokiStatus(workspace, customerId),
  ]);
  refreshProducts(workspace, "dtc", products.filter((product) => product.channel === "dtc"));
  refreshProducts(workspace, "amazon", products.filter((product) => product.channel === "amazon"));
  replacePublishedCampaigns(workspace, campaigns.map((row) => ({
    id: row.id,
    channel: row.channel,
    name: row.name,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    status: "published" as const,
    audience: [],
    blocks: [],
  })));
  workspace.links = rows.map((row) => ({
    channel: row.channel,
    purpose: row.purpose,
    title: row.title,
    url: row.url,
  }));
}

export async function storeQuikrLink(
  customerId: number,
  link: { channel: Channel; purpose: string; title: string; url: string },
): Promise<void> {
  await insertQuikrLink(customerId, link);
}

export async function storeQuikrDocument(
  _workspace: Workspace,
  customerId: number,
  channel: Channel,
): Promise<void> {
  const guide = await readQuikrDocumentForSearch(customerId, channel);
  await saveQuikrDocument(customerId, channel, guide.body, guide.entries);
}
