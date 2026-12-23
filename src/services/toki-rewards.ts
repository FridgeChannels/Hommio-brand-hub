import { parse, type DefaultTreeAdapterTypes as Html } from "parse5";
import { getSupabase } from "../clients/supabase.client.js";
import { publicStorePages, readPage, readPublic, testPage, type Reader } from "./storefront-pages.js";

const rewardName = /(?:^|[\s_/-])(?:rewards?|loyalty|points?)(?=$|[\s_/-])|积分|積分|奖励|獎勵/i;
const ignored = new Set(["title","script","style","noscript","template","svg","nav","header","footer","aside","dialog","iframe"]);
function hasRewards(html: string) {
  const body: string[] = [], main: string[] = [], headings: string[] = [];
  let refresh = false;
  function visit(node: Html.Node, inMain = false, inHeading = false) {
    if ("tagName" in node) {
      if (node.tagName === "meta" && node.attrs.some(a => a.name === "http-equiv" && a.value.trim().toLowerCase() === "refresh")) refresh = true;
      if (ignored.has(node.tagName) || node.attrs.some(({name,value}) =>
        name === "hidden" || (name === "aria-hidden" && value === "true") ||
        (name === "style" && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(value)))) return;
      inMain ||= node.tagName === "main" || node.attrs.some(a => a.name === "role" && a.value === "main");
      inHeading ||= /^h[12]$/.test(node.tagName);
    }
    if ("value" in node) {
      body.push(node.value);
      if (inMain) main.push(node.value);
      if (inHeading) headings.push(node.value);
    }
    if ("childNodes" in node) for (const child of node.childNodes) visit(child, inMain, inHeading);
  }
  visit(parse(html));
  const text = (main.length ? main : body).join(" ").replace(/\s+/g, " ").trim();
  const title = headings.join(" ");
  if (refresh || !rewardName.test(title) || testPage.test(title) ||
      /\b(coming soon|under construction|page not found|unavailable|access denied|do not offer|cannot redeem|not redeemable)\b|敬请期待/i.test(text)) return false;
  return /\bpoints?\b|积分|積分/i.test(text) &&
    /\b(redeem|exchange|spend|turn)\b.{0,55}\b(points?|rewards?|discounts?|coupons?)\b|\buse (?:your )?points? (?:for|to redeem|towards?)\b|\bpoints?\b.{0,45}\b(redeem|redemption|discounts?|off)\b|兑换|兌換/i.test(text);
}

function locations(xml: string, origin: string, pattern: RegExp) {
  const urls = new Set<string>();
  for (const match of xml.matchAll(/<loc>\s*([^<]{1,2048})<\/loc>/gi)) {
    const url = match[1].trim().replaceAll("&amp;", "&");
    if (url.startsWith(origin + "/") && pattern.test(url.slice(origin.length))) urls.add(url);
    if (urls.size === 10) break;
  }
  return [...urls];
}

async function rewardCandidates(origin: string, pages: {handle:string; title:string}[], get: Reader, signal: AbortSignal) {
  const listed = pages.filter(({handle, title}) => {
    const name = handle + " " + title;
    return /^[a-z0-9_-]{1,255}$/.test(handle) && rewardName.test(name) && !testPage.test(name);
  }).map(({handle}) => origin + "/pages/" + handle);
  if (listed.length) return [...new Set(listed)];

  const maps = AbortSignal.any([signal, AbortSignal.timeout(3500)]);
  const index = await readPage(get, origin + "/sitemap.xml", maps, false);
  const [map] = locations(index, origin, /^\/sitemap_pages_\d+\.xml(?:\?from=\d+&to=\d+)?$/);
  const xml = map ? await readPage(get, map, maps, false) : index;
  const links = locations(xml, origin, /^\/pages\/[a-z0-9_-]*(?:reward|loyalty|points)[a-z0-9_-]*$/)
    .filter(link => !testPage.test(link.slice(origin.length)));
  if (links.length) return links;
  return ["rewards", "loyalty", "rewards-program", "loyalty-program"].map(handle => origin + "/pages/" + handle);
}

export async function discoverRewardsPage(shop: string, get: Reader = readPublic) {
  const signal = AbortSignal.timeout(8000);
  const store = await publicStorePages(shop, signal);
  if (!store) return null;
  const {origin} = store;
  const links = await rewardCandidates(origin, store.pages ?? [], get, signal);
  if (links.length > 4 || signal.aborted) return null;
  const matches = await Promise.all(links.map(async href => {
    const html = await readPage(get, href, signal, true);
    return html && hasRewards(html) ? href : null;
  }));
  const valid = matches.filter(Boolean);
  return valid.length === 1 && !signal.aborted ? valid[0] : null;
}

// Run only after a successful activation. A discovery miss must not undo the grant.
export async function fillTokiRewards(customer: number, shop: string, get?: Reader) {
  try {
    const db = getSupabase();
    const {data, error} = await db.from("hommio_integration")
      .select("status,toki_shop_domain,toki_reauthorization_required,toki_redemption_url,checked_at")
      .eq("customer_id",customer).eq("provider","toki").maybeSingle();
    if (error || data?.status !== "ready" || data.toki_shop_domain !== shop ||
        data.toki_reauthorization_required !== false || data.toki_redemption_url !== null || !data.checked_at) return;
    const url = await discoverRewardsPage(shop, get);
    if (!url) return;
    const saved = await db.rpc("hommio_fill_toki_rewards", {
      p_customer:customer, p_shop:shop, p_checked:data.checked_at, p_url:url,
    });
    if (saved.error) console.warn("Toki rewards page could not be saved", customer, saved.error.code);
  } catch {
    console.warn("Toki rewards page discovery unavailable", customer);
  }
}
