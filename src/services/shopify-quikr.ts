import { parse, type DefaultTreeAdapterTypes as Html } from "parse5";
import { configuredTrackingValue, outboundPolicy } from "../api/card-outbound.js";
import { quikrDeliveryUrl, readQuikrDocumentForSearch } from "../api/card-quikr-shortcuts.js";
import { getSupabase } from "../clients/supabase.client.js";
import { invalidateQuikrSnapshot, refreshQuikrSnapshot } from "../repositories/hommio-quikr.repo.js";
import { publicStorePages, readPage, readPublic, testPage, type Reader } from "./storefront-pages.js";

const services = ["subscription","tracking","support"] as const;
type Service = typeof services[number];
type Links = Partial<Record<Service,string>>;
const names = {
  subscription: /\b(subscriptions?|subscribers?)\b|订阅|訂閱/i,
  tracking: /\b(track(ing)?|order status|order lookup|where is my order)\b|物流|查单|訂單查詢|订单查询/i,
  support: /\b(contact|support|customer (care|service)|help center|returns?|exchanges?)\b|客服|联系|聯絡|售后|退换/i,
};
const common = {
  subscription: ["manage-subscriptions","my-subscriptions"],
  tracking: ["track-order","order-tracking","track-your-order"],
  support: ["contact","contact-us"],
};

function attr(node: Html.Element, name: string) {
  return node.attrs.find(a => a.name === name)?.value ?? "";
}

// Keep controls scoped to the same visible form. In particular, ignore theme-wide
// newsletter forms and service names repeated in navigation on every page.
function inspect(html: string, navigation = false) {
  const root = parse(html);
  const headings: string[] = [], links: {href:string; label:string}[] = [];
  const forms: {fields:string[]; submit:boolean; message:boolean}[] = [];
  const ignored = new Set(["title","script","style","template","noscript","svg","dialog","iframe"]);
  if (!navigation) for (const tag of ["footer","header","nav","aside"]) ignored.add(tag);
  let refresh = false, main: Html.Element | undefined;
  function visit(node: Html.Node, form?: typeof forms[number]): string {
    if ("value" in node) return node.value;
    if (!("childNodes" in node)) return "";
    if (!("tagName" in node)) return node.childNodes.map(child => visit(child,form)).join(" ");
    const tag = node.tagName;
    if (tag === "meta" && attr(node,"http-equiv").trim().toLowerCase() === "refresh") refresh = true;
    if (ignored.has(tag) || node.attrs.some(a => ["hidden","disabled","inert"].includes(a.name)) ||
        attr(node,"aria-hidden") === "true" || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attr(node,"style"))) return "";
    if (!navigation && (tag === "main" || attr(node,"role") === "main")) main = node;
    if (tag === "form") {
      form = {fields:[], submit:false, message:false};
      forms.push(form);
    }
    if (form) {
      const type = attr(node,"type").toLowerCase();
      if ((tag === "button" && (!type || type === "submit")) || (tag === "input" && type === "submit")) form.submit = true;
      if (tag === "textarea") form.message = true;
      if (tag === "input" && !["hidden","submit","button","reset"].includes(type))
        form.fields.push(["type","name","placeholder","aria-label","id"].map(key => attr(node,key)).join(" "));
    }
    const text = node.childNodes.map(child => visit(child,form)).join(" ").replace(/\s+/g," ").trim();
    if (/^h[12]$/.test(tag)) headings.push(text);
    if (tag === "a") links.push({href:attr(node,"href"),label:text});
    return text;
  }
  let text = visit(root);
  if (main) {
    headings.length = links.length = forms.length = 0;
    text = visit(main);
  }
  return {text,links,forms,title:headings.join(" "),refresh};
}

function matches(service: Service, html: string, page: string) {
  const {text,links,forms,title,refresh} = inspect(html);
  if (refresh || !names[service].test(title) || testPage.test(title) ||
      /\b(coming soon|under construction|page not found|unavailable|access denied|not available|404)\b|敬请期待/i.test(text)) return false;
  const actions = links.filter(({href,label}) => {
    if (!label || !href || href.startsWith("#")) return false;
    try {
      const url = new URL(href,page);
      if (url.origin+url.pathname.replace(/\/$/,"") === page || /^\/account(?:\/|$)/i.test(url.pathname)) return false;
      return url.pathname !== "/" && Boolean(quikrDeliveryUrl(url.href));
    } catch { return false; }
  });
  const submitted = forms.filter(form => form.submit);
  switch (service) {
    case "subscription":
      return /\b(manage|existing subscribers?|my subscriptions?|cancel|skip|pause)\b|管理|取消|暂停/i.test(text) &&
        (actions.some(({label,href}) => /portal|recharge|manage|log in|sign in|管理|登录/i.test(label) &&
          /portal|recurring|subscription|recharge|manage|login/i.test(href)) ||
          submitted.some(form => form.fields.some(field => /email/i.test(field)) && /sign in|log in|access|登录/i.test(text)));
    case "tracking":
      return submitted.some(form => form.fields.some(field => /order|tracking|shipment|parcel|运单|订单/i.test(field))) ||
        actions.some(({label,href}) => names.tracking.test(label) && /track|parcel|order.status/i.test(href));
    case "support":
      if (/\b(policy|policies|terms)\b/i.test(title)) return false;
      return submitted.some(form => form.message && form.fields.some(field => /email/i.test(field))) ||
        /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(text) ||
        actions.some(({label,href}) => /start (a )?return|request (a )?(return|exchange)/i.test(label) && /return|exchange/i.test(href));
  }
}

async function retryConnection<T>(signal: AbortSignal, read: () => Promise<T>) {
  try {
    return await read();
  } catch (error) {
    if (signal.aborted || !(error instanceof TypeError)) throw error;
    const code = (error.cause as {code?:string} | undefined)?.code;
    if (error.cause && !["ECONNRESET","EAI_AGAIN","ETIMEDOUT","UND_ERR_SOCKET"].includes(code ?? "")) throw error;
    return read();
  }
}

export async function discoverServicePages(shop: string, needed: readonly Service[], get: Reader = readPublic): Promise<Links> {
  const found: Links = {};
  try {
    const signal = AbortSignal.timeout(7000);
    const store = await retryConnection(signal,() => publicStorePages(shop,signal));
    const request: Reader = (href,options) => retryConnection(options.signal ?? signal,() => get(href,options));
    if (!store || signal.aborted) return found;
    const {origin} = store;
    const candidates = new Map<string,string>();
    function add(href:string,label:string) {
      if (!/^\/(pages|apps)\/[a-z0-9_-]{1,255}\/?$/.test(href) || testPage.test(href+" "+label)) return;
      const path = href.replace(/\/$/,"");
      candidates.set(origin+path, [candidates.get(origin+path),path.split("/").pop(),label].join(" ").replace(/[-_]/g," "));
    }
    for (const page of store.pages ?? []) add("/pages/"+page.handle,page.title);
    const home = await readPage(request,origin+"/",AbortSignal.any([signal,AbortSignal.timeout(2000)]),true);
    if (home) {
      for (const {href,label} of inspect(home,true).links) {
        add(href.startsWith(origin+"/") ? href.slice(origin.length) : href,label);
      }
    }
    const reads = new Map<string,Promise<string>>();
    async function verify(service: Service, urls: string[]) {
      const results = await Promise.all(urls.map(async href => {
        if (!reads.has(href)) {
          const deadline = AbortSignal.any([signal,AbortSignal.timeout(3500)]);
          reads.set(href,readPage(request,href,deadline,true));
        }
        const html = await reads.get(href);
        return html && matches(service,html,href) ? href : null;
      }));
      return results.filter(href => href !== null);
    }
    await Promise.all(needed.map(async service => {
      const listed = [...candidates].filter(([,name]) => names[service].test(name)).map(([href]) => href);
      if (listed.length > 4) return;
      let valid = await verify(service,listed);
      if (!valid.length && !signal.aborted) {
        const fallback = common[service].map(handle => origin+"/pages/"+handle).filter(url => !listed.includes(url));
        valid = await verify(service,fallback.slice(0,4-listed.length));
      }
      if (valid.length === 1 && !signal.aborted) found[service] = valid[0];
    }));
  } catch {
    // A failed public read should leave the shortcut available for manual entry.
  }
  return found;
}

export async function fillShopifyQuikr(customer: number, shop: string, get?: Reader) {
  try {
    const db = getSupabase();
    const [config,tracking,existing] = await Promise.all([
      db.from("customer_shopify_config").select("status,shop_domain,installed_at").eq("customer_id",customer).eq("status","active").maybeSingle(),
      db.from("hommio_tracking").select("tag").eq("customer_id",customer).eq("channel","dtc").maybeSingle(),
      db.from("hommio_quikr_link").select("shortcut,url").eq("customer_id",customer).eq("channel","dtc").not("shortcut","is",null),
    ]);
    const grant = config.data, tag = tracking.data?.tag;
    if (config.error || tracking.error || existing.error || grant?.status !== "active" || grant.shop_domain !== shop ||
        !grant.installed_at || !configuredTrackingValue("dtc",tag) || !existing.data) return;
    const needed = services.filter(id => !existing.data.some(row => row.shortcut === id && row.url != null));
    if (!needed.length) return;
    const links = await discoverServicePages(shop,needed,get);
    const first = Object.values(links)[0];
    if (!first) return;
    const origin = new URL(first).origin;
    const policy = outboundPolicy({shopOrigins:[origin],dtcTag:tag});
    for (const id of needed) if (!policy.resolve(quikrDeliveryUrl(links[id]))) delete links[id];
    if (!Object.keys(links).length) return;
    const result = await db.rpc("hommio_fill_shopify_quikr",{
      p_customer:customer,p_shop:shop,p_installed:grant.installed_at,p_origin:origin,p_tag:tag,p_links:links,
    });
    if (result.error) console.warn("Could not save Shopify service pages",customer,result.error.code);
    if (result.data > 0) {
      invalidateQuikrSnapshot(customer,"dtc");
      refreshQuikrSnapshot(customer,"dtc",() => readQuikrDocumentForSearch(customer,"dtc"));
    }
  } catch {
    console.warn("Shopify service page discovery unavailable",customer);
  }
}
