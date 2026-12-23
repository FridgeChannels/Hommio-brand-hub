import { lookup } from "node:dns";
import { BlockList, isIP } from "node:net";
import { parse, type DefaultTreeAdapterTypes as Html } from "parse5";
import { Agent } from "undici";
import { verifyPublicStorefront } from "../api/admin-storefront.js";
import { getSupabase } from "../clients/supabase.client.js";

// Use the address checked here for the actual connection. A merchant controls DNS.
const blocked = new BlockList();
for (const range of [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
  "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16",
  "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3",
]) {
  const [address, bits] = range.split("/");
  blocked.addSubnet(address, Number(bits));
}
const dispatcher = new Agent({ connect: {
  autoSelectFamily: false,
  lookup(host, _options, callback) {
    lookup(host, {family: 4}, (error, address) => {
      if (error || blocked.check(address)) return callback(error || new Error("Non-public address"), "", 4);
      callback(null, address, 4);
    });
  },
}});
type Reader = (href: string, options: RequestInit) => Promise<Response>;
const readPublic: Reader = (href, options) => {
  const init = {...options, dispatcher};
  return fetch(href, init);
};

async function readPage(get: Reader, href: string, signal: AbortSignal, html: boolean) {
  try {
    const response = await get(href, {signal, redirect: "error", credentials: "omit"});
    if (response.status !== 200 || response.redirected || !response.body ||
        (html && !/^text\/html(?:;|$)/i.test(response.headers.get("content-type") || ""))) {
      await response.body?.cancel();
      return "";
    }
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let text = "", bytes = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > 1_500_000) {
        await reader.cancel();
        return "";
      }
      text += decoder.decode(value, {stream:true});
    }
  } catch {
    return "";
  }
}

const testPage = /(?:^|[\s_/-])(?:qa\d*|test|testing|preview|staging|sandbox|demo)(?=$|[\s_/-])/i;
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
  const store = await verifyPublicStorefront(shop, signal, true);
  if (!store || store.domain !== shop) return null;
  const {origin} = store, url = new URL(origin);
  if (url.origin !== origin || url.protocol !== "https:" || url.port || isIP(url.hostname) ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname)) return null;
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
