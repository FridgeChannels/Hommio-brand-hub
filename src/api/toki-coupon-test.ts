import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { appendSetCookies, readCookie, serializeCookie } from "../lib/supabase/cookies.js";
import { errorJson, json, readJsonBody } from "./http.js";

// Mounted only by the loopback Brand Hub development server.
const cardPath = "/api/consumer/cards/TOKI-REWARDS-QA";
const labPath = "/api/consumer/toki-coupon-test";
const cookie = "hommio_toki_coupon_test";
const card = { sn: "TOKI-REWARDS-QA", brand: "Toki Sample Shop", channel: "dtc" };
const customers = {
  alex: { name: "Alex Morgan (VIP)", tier: "VIP", balance: 150 },
  sam: { name: "Sam Taylor (Member)", tier: "Member", balance: 60 },
};
type Customer = keyof typeof customers;
type Issued = { id: string; title: string; code: string };
type Account = { balance: number; issued: Issued[] };
const offers = [
  { id: "ship", title: "Free shipping", type: "freeShipping", points: 100, segment: null },
  { id: "vip15", title: "VIP $15 off", type: "discount", points: 120, segment: "VIP" },
];
function newDemo() {
  const accounts: Record<Customer, Account> = {
    alex: { balance: customers.alex.balance, issued: [] },
    sam: { balance: customers.sam.balance, issued: [] },
  };
  return {
    syncedAt: null as string | null,
    customer: null as Customer | null,
    accounts,
  };
}
const sessions = new Map<string, ReturnType<typeof newDemo>>();
function demoSession(req: IncomingMessage, res: ServerResponse) {
  const key = readCookie(req, cookie);
  const current = key && sessions.get(key);
  if (current) return current;
  const id = randomUUID();
  const demo = newDemo();
  if (sessions.size >= 100) {
    const first = sessions.keys().next();
    if (!first.done) sessions.delete(first.value);
  }
  sessions.set(id, demo);
  appendSetCookies(res, [serializeCookie(cookie, id, { path: "/api/consumer", httpOnly: true, sameSite: "strict" })]);
  return demo;
}
function catalog(demo: ReturnType<typeof newDemo>) {
  return { syncedAt: demo.syncedAt, entries: demo.syncedAt ? offers : [] };
}
function wallet(demo: ReturnType<typeof newDemo>) {
  const id = demo.customer;
  const profile = id && customers[id];
  const account = id && demo.accounts[id];
  const redemptions = profile && account && demo.syncedAt ? offers.filter(offer =>
    (!offer.segment || offer.segment === profile.tier) && !account.issued.some(code => code.id === offer.id)) : [];
  return {
    ...card, points: null, offers: [],
    coupons: account ? account.issued.map(code => ({ ...code, state: "ready" })) : [],
    loyalty: profile && account
      ? { provider: "toki", state: "member", tier: profile.tier, balance: String(account.balance) }
      : { provider: "toki", state: "guest" },
    tokiTest: { customer: id, synced: Boolean(demo.syncedAt), redemptions },
  };
}

export async function handleTokiCouponTest(req: IncomingMessage, res: ServerResponse, path: string, port: number) {
  if (path !== labPath && path !== cardPath && !path.startsWith(cardPath + "/")) return false;
  res.setHeader("Cache-Control", "private, no-store");
  if (process.env.NODE_ENV === "production" || !/^(?:::ffff:)?(?:127\.0\.0\.1|::1)$/.test(req.socket.remoteAddress ?? "") ||
      !/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(req.headers.host ?? "") || req.headers["x-forwarded-host"]) {
    errorJson(res, 404, "The coupon demo is available on this computer.");
    return true;
  }
  const origins = [port, 5173].flatMap(p => ["127.0.0.1", "localhost"].map(host => "http://" + host + ":" + p));
  if (req.method === "POST" && (!origins.includes(req.headers.origin ?? "") ||
      req.headers["content-type"]?.split(";")[0] !== "application/json")) {
    errorJson(res, 403, "Open the local coupon demo to perform this action.");
    return true;
  }
  try {
    // Home and analytics cannot start competing test sessions while the wallet is loading.
    if (path === cardPath && req.method === "GET") json(res, 200, { ...card, banners: [], products: [] });
    else if (path === cardPath + "/events" && req.method === "POST") json(res, 200, { recorded: true });
    else if (path === cardPath + "/earn-surveys" && req.method === "GET") json(res, 200, { surveys: [] });
    else if (path === cardPath + "/me" && req.method === "GET") json(res, 200, { connected: false, canConnect: false });
    else if (path === labPath || path === cardPath + "/records") {
      const demo = demoSession(req, res);
      if (req.method === "GET") json(res, 200, path === labPath ? catalog(demo) : wallet(demo));
      else if (path === labPath && req.method === "POST") {
        const body = await readJsonBody<{ action?: string; customer?: string; id?: string }>(req, 2048);
        if (body.action === "sync") {
          demo.syncedAt = new Date().toISOString();
          json(res, 200, catalog(demo));
        } else if (body.action === "reset") {
          Object.assign(demo, newDemo());
          json(res, 200, catalog(demo));
        } else if (body.action === "sign-in" && (body.customer === "alex" || body.customer === "sam" || body.customer === "guest")) {
          demo.customer = body.customer === "guest" ? null : body.customer;
          json(res, 200, wallet(demo));
        } else if (body.action === "redeem") {
          const id = demo.customer;
          if (!id) {
            errorJson(res, 401, "Sign in as a sample customer to redeem.");
            return true;
          }
          const account = demo.accounts[id];
          const offer = offers.find(item => item.id === body.id && (!item.segment || item.segment === customers[id].tier));
          if (body.customer !== id) errorJson(res, 409, "The sample customer changed. Reload the wallet before redeeming.");
          else if (!demo.syncedAt || !offer) errorJson(res, 409, "This sample reward is unavailable.");
          else if (account.issued.some(code => code.id === offer.id)) errorJson(res, 409, "This sample reward was already redeemed.");
          else if (account.balance < offer.points) errorJson(res, 409, "You do not have enough points.");
          else {
            account.balance -= offer.points;
            account.issued.push({ id: offer.id, title: offer.title, code: "SAMPLE-" + offer.id.toUpperCase() + "-" + id.toUpperCase() });
            json(res, 200, wallet(demo));
          }
        } else errorJson(res, 400, "Choose a valid coupon test action.");
      } else errorJson(res, 405, "Method not allowed.");
    } else errorJson(res, 404, "This sample card only has a coupon wallet.");
  } catch {
    errorJson(res, 400, "Could not complete the coupon test request.");
  }
  return true;
}
