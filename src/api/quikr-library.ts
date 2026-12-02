import { replacePublishedCampaigns } from "../brand-console/admin-campaigns.js";
import { openQuikr, quikrEntries, refreshProducts } from "../brand-console/admin-quikr.js";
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
  await loadCouponCatalog(workspace, customerId);
  const products = await listStoredProducts(customerId);
  refreshProducts(workspace, "dtc", products.filter((product) => product.channel === "dtc"));
  refreshProducts(workspace, "amazon", products.filter((product) => product.channel === "amazon"));
  const campaigns = await listStoredCampaigns(customerId);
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
  const rows = await listQuikrLinks(customerId);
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
  workspace: Workspace,
  customerId: number,
  channel: Channel,
): Promise<void> {
  const view = openQuikr(workspace, channel);
  await saveQuikrDocument(customerId, channel, view.document, quikrEntries(workspace, channel));
}
