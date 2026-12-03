import type { ServerResponse } from "node:http";
import { env } from "../config/env.js";
import { errorJson, json } from "./http.js";
import { registeredCardUrl } from "./registered-card.js";
import {
  resolveTapContextBySn,
  TapContextError,
} from "../services/tap-context.service.js";

export async function handleGetTapContext(
  res: ServerResponse,
  sn: string | null,
): Promise<void> {
  try {
    if (!sn?.trim()) {
      errorJson(res, 400, "sn is required");
      return;
    }

    const cardUrl = await registeredCardUrl(sn);
    if (cardUrl) {
      res.setHeader("Cache-Control", "private, no-store");
      json(res, 409, { error: "Open this card in the registered experience.", url: cardUrl });
      return;
    }
    const context = await resolveTapContextBySn(sn);
    json(res, 200, {
      sn: context.sn,
      magnetId: context.magnetId,
      customerId: context.customerId,
      shopDomain: context.shopDomain,
      shopifyBound: context.shopifyBound,
      boundShopifyCustomerId: context.boundShopifyCustomerId,
      shopifyAppHost: env.shopifyAppHost,
    });
  } catch (err) {
    const status = err instanceof TapContextError ? err.statusCode : 500;
    errorJson(res, status, err instanceof Error ? err.message : "Failed to resolve tap context");
  }
}
