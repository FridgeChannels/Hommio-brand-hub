import { lookup } from "node:dns";
import { BlockList, isIP } from "node:net";
import { Agent } from "undici";
import { verifyPublicStorefront } from "../api/admin-storefront.js";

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
export type Reader = (href: string, options: RequestInit) => Promise<Response>;
export const readPublic: Reader = (href, options) => {
  const init = {...options, dispatcher};
  return fetch(href, init);
};

export async function readPage(get: Reader, href: string, signal: AbortSignal, html: boolean) {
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

export const testPage = /(?:^|[\s_/-])(?:qa\d*|test|testing|preview|staging|sandbox|demo)(?=$|[\s_/-])/i;

export async function publicStorePages(shop: string, signal: AbortSignal) {
  const store = await verifyPublicStorefront(shop, signal, true);
  if (!store || store.domain !== shop) return null;
  const {origin} = store, url = new URL(origin);
  if (url.origin !== origin || url.protocol !== "https:" || url.port || isIP(url.hostname) ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname)) return null;
  return store;
}
