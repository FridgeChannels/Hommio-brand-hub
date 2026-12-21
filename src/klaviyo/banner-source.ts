import { parse, type DefaultTreeAdapterMap } from "parse5";
import { AuthError } from "../lib/auth/errors.js";
import { getKlaviyoConfigByCustomerId } from "../repositories/customer-klaviyo-config.repo.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { checkedKlaviyoAccess, klaviyoAccountMatchesShop } from "./segment-sync.js";
import { fetchKlaviyoAccountInfo } from "../clients/klaviyo.client.js";

type Element = DefaultTreeAdapterMap["element"];
type Node = DefaultTreeAdapterMap["node"];
const sourceId = /^[a-zA-Z0-9_-]{1,128}$/;
const invalid = (message: string) => new AuthError(message, 422);

function words(node: Node): string {
  if ("value" in node && node.nodeName === "#text") return node.value;
  if ("tagName" in node && ["script","style","head","template"].includes(node.tagName)) return "";
  return "childNodes" in node ? node.childNodes.map(words).join("") : "";
}

export function bannerContent(html: string) {
  if (!html || html.length > 600_000) throw invalid("The source email has no supported content.");
  const elements: Element[] = [];
  function walk(node: Node) {
    if ("tagName" in node) {
      if (["head","script","style","template"].includes(node.tagName)) return;
      elements.push(node);
    }
    if ("childNodes" in node) node.childNodes.forEach(walk);
  }
  walk(parse(html));
  const label = (node: Element) => words(node).replace(/\s+/g," ").trim();
  const links = elements.filter(el => el.tagName === "a");
  const heading = elements.find(el => ["h1","h2"].includes(el.tagName));
  const href = links[0]?.attrs.find(attr => attr.name === "href")?.value;
  if (!heading || !label(heading) || links.length !== 1 || !label(links[0]) || !href || !URL.canParse(href))
    throw invalid("Choose an email with one heading and one clear action.");
  const url = new URL(href);
  if (url.protocol !== "https:" || url.username || url.password || /[{}]/.test(href))
    throw invalid("The email needs a public HTTPS destination.");
  const detail = elements.filter(el => el.tagName === "p").map(label).filter(t => t && t !== label(links[0])).join(" ");
  const title = label(heading), ctaLabel = label(links[0]);
  if (title.length > 100 || detail.length > 120 || ctaLabel.length > 80)
    throw invalid("This email needs shorter Banner copy before import.");
  return {title,detail,ctaLabel,url:url.href};
}

export function campaignAudience(definition: { included?: unknown; excluded?: unknown }) {
  function ids(value: unknown) {
    if (!Array.isArray(value) || value.length > 20 || !value.every(id=>typeof id === "string" && sourceId.test(id)))
      throw invalid("The source audience is incomplete or unsupported.");
    return [...new Set(value as string[])];
  }
  const included = ids(definition.included), excluded = ids(definition.excluded);
  if (!included.length) throw invalid("Choose a campaign with a defined included audience.");
  return {included,excluded};
}

// A brand explicitly selects the sources and card eligible for this limited release.
export function bannerPilot(customer: number) {
  const campaignIds = (process.env.KLAVIYO_BANNER_CAMPAIGN_IDS ?? "").split(",").map(id=>id.trim()).filter(Boolean);
  const sn = process.env.KLAVIYO_BANNER_TEST_SN ?? "";
  if (String(customer) !== process.env.KLAVIYO_BANNER_WORKSPACE_ID || !/^[A-Z0-9-]{4,80}$/.test(sn)
    || !campaignIds.length || campaignIds.length > 20 || !campaignIds.every(id=>sourceId.test(id)))
    throw new AuthError("Klaviyo Banner import is not enabled for this workspace.", 403);
  return {campaignIds:[...new Set(campaignIds)],sn};
}

interface Resource {
  type:string; id:string;
  attributes?: {definition?:{name?:string; archived?:boolean; included?:unknown; excluded?:unknown; details?:{channel?:string;template_id?:string}}; html?:string};
  relationships?: Record<string,{data?: Resource[] | Resource | null}>;
}
function only(row: Resource, relation: string) {
  const children = row.relationships?.[relation]?.data;
  if (!Array.isArray(children) || children.length !== 1 || !sourceId.test(children[0].id))
    throw invalid("Choose a campaign with one email audience, message and variation.");
  return children[0].id;
}
export async function campaignReader(customer: number) {
  const pilot = bannerPilot(customer);
  const [config,shop] = await Promise.all([getKlaviyoConfigByCustomerId(customer),getShopifyConfigByCustomerId(customer)]);
  if (!shop || shop.status !== "active" || !config?.oauth_token_ref)
    throw new AuthError("Connect this store to Shopify and Klaviyo first.",409);
  const access = await checkedKlaviyoAccess(customer,config.oauth_token_ref);
  if (!access) throw new AuthError("Reconnect Klaviyo in Settings.",409);
  const account = await fetchKlaviyoAccountInfo(access.accessToken, access.revision);
  if (!await klaviyoAccountMatchesShop(account.website,shop.shop_domain))
    throw new AuthError("The connected Klaviyo account must match this store.",409);
  async function read(type:string,id:string,include?:string) {
    if (!sourceId.test(id)) throw invalid("Invalid Klaviyo resource ID.");
    const url = new URL("https://a.klaviyo.com/api/"+type+"s/"+id+"/");
    if (include) url.searchParams.set("include",include);
    const res = await fetch(url,{
      headers:{Authorization:"Bearer "+access!.accessToken,revision:"2026-10-15",accept:"application/vnd.api+json"},
      redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)
    });
    if ([401,403].includes(res.status)) throw new AuthError("Reconnect Klaviyo with campaign and template read access.",409);
    if (!res.ok) throw new AuthError("Klaviyo could not confirm the source. Try again later.",503);
    const row = (await res.json() as {data?:Resource}).data;
    if (row?.type !== type || row.id !== id) throw invalid("Incomplete Klaviyo source.");
    return row;
  }
  async function header(id:string,include?:string) {
    if (!pilot.campaignIds.includes(id)) throw new AuthError("Choose an enabled campaign.",404);
    const campaign = await read("campaign",id,include);
    const def = campaign.attributes?.definition;
    if (!def?.name || def.archived !== false) throw invalid("This campaign is unavailable or archived.");
    return {campaign,name:def.name};
  }
  return {
    async list() { return Promise.all(pilot.campaignIds.map(async id => ({id,name:(await header(id)).name}))); },
    async source(id:string) {
      const {campaign,name} = await header(id,"campaign-audiences,campaign-messages");
      const audience = await read("campaign-audience",only(campaign,"campaign-audiences"),"campaign-messages");
      const message = await read("campaign-message",only(audience,"campaign-messages"),"campaign-variations");
      if (message.id !== only(campaign,"campaign-messages")) throw invalid("The audience and email do not match.");
      const variation = await read("campaign-variation",only(message,"campaign-variations"));
      const details = variation.attributes?.definition?.details;
      if (details?.channel !== "email" || !details.template_id) throw invalid("The email template is unavailable.");
      const template = await read("template",details.template_id);
      return {customer,shop:shop.shop_domain,account:account.id,campaignId:id,messageId:message.id,variationId:variation.id,
        templateId:template.id,name,sn:pilot.sn,...campaignAudience(audience.attributes?.definition ?? {}),...bannerContent(template.attributes?.html ?? "")};
    }
  };
}
