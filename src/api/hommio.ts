import type { IncomingMessage, ServerResponse } from "node:http";
import { createFixture } from "../hommio/fixture.js";
import {
  addShoppingItem,
  answerSurvey,
  assertCampaignInput,
  claimCoupon,
  completeAction,
  disconnectIntegration,
  matchQuikr,
  openCard,
  publishCampaign,
  recordPurchaseClick,
  reviewState,
  saveBrand,
} from "../hommio/engine.js";
import type { HommioState } from "../hommio/types.js";

const state: HommioState = createFixture();
state.campaigns[0].published = true;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

export async function handleHommioApi(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
  if (!pathname.startsWith("/api/hommio")) return false;
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    if (req.method === "GET" && pathname === "/api/hommio/state") {
      send(res, 200, reviewState(state));
      return true;
    }
    const cardMatch = pathname.match(/^\/api\/hommio\/cards\/([^/]+)$/);
    if (req.method === "GET" && cardMatch) {
      const at = new Date(url.searchParams.get("at") ?? "2026-12-01T12:00:00.000Z");
      const card = openCard(state, decodeURIComponent(cardMatch[1]), at);
      send(res, card ? 200 : 404, card ?? { error: "找不到这张卡" });
      return true;
    }
    const shoppingMatch = pathname.match(/^\/api\/hommio\/cards\/([^/]+)\/shopping$/);
    if (req.method === "POST" && shoppingMatch) {
      const body = JSON.parse(await readBody(req) || "{}") as { label?: string };
      const items = addShoppingItem(state, decodeURIComponent(shoppingMatch[1]), body.label ?? "");
      send(res, items ? 200 : 404, items ?? { error: "找不到这张卡" });
      return true;
    }
    const surveyMatch = pathname.match(/^\/api\/hommio\/cards\/([^/]+)\/survey$/);
    if (req.method === "POST" && surveyMatch) {
      const body = JSON.parse(await readBody(req) || "{}") as { questionId?: string; answer?: string };
      send(res, 200, answerSurvey(state, decodeURIComponent(surveyMatch[1]), body.questionId ?? "", body.answer ?? ""));
      return true;
    }
    const actionMatch = pathname.match(/^\/api\/hommio\/cards\/([^/]+)\/actions\/([^/]+)$/);
    if (req.method === "POST" && actionMatch) {
      send(res, 200, completeAction(state, decodeURIComponent(actionMatch[1]), decodeURIComponent(actionMatch[2])));
      return true;
    }
    const claimMatch = pathname.match(/^\/api\/hommio\/cards\/([^/]+)\/coupons\/([^/]+)\/claim$/);
    if (req.method === "POST" && claimMatch) {
      send(res, 200, claimCoupon(state, decodeURIComponent(claimMatch[1]), decodeURIComponent(claimMatch[2])));
      return true;
    }
    const clickMatch = pathname.match(/^\/api\/hommio\/cards\/([^/]+)\/purchase-click$/);
    if (req.method === "POST" && clickMatch) {
      const body = JSON.parse(await readBody(req) || "{}") as { cents?: number };
      recordPurchaseClick(state, decodeURIComponent(clickMatch[1]), new Date(), body.cents ?? 0);
      send(res, 200, { ok: true });
      return true;
    }
    if (req.method === "POST" && pathname === "/api/hommio/quikr/match") {
      const body = JSON.parse(await readBody(req) || "{}") as { text?: string };
      send(res, 200, matchQuikr(state.pages, body.text ?? ""));
      return true;
    }
    if (req.method === "POST" && pathname === "/api/hommio/campaigns") {
      const body = JSON.parse(await readBody(req) || "{}") as Record<string, unknown>;
      assertCampaignInput(body);
      send(res, 200, { ok: true });
      return true;
    }
    const publishMatch = pathname.match(/^\/api\/hommio\/campaigns\/([^/]+)\/publish$/);
    if (req.method === "POST" && publishMatch) {
      const campaign = publishCampaign(state, decodeURIComponent(publishMatch[1]));
      send(res, campaign ? 200 : 404, campaign ?? { error: "找不到活动" });
      return true;
    }
    if (req.method === "PUT" && pathname === "/api/hommio/settings") {
      const body = JSON.parse(await readBody(req) || "{}") as { website?: string; disconnect?: "shopify" | "klaviyo" };
      if (body.website) saveBrand(state, { website: body.website });
      if (body.disconnect) disconnectIntegration(state, body.disconnect);
      send(res, 200, { brand: state.brand, integrations: state.integrations });
      return true;
    }
    send(res, 404, { error: "未知接口" });
    return true;
  } catch (error) {
    send(res, 400, { error: error instanceof Error ? error.message : "请求失败" });
    return true;
  }
}
