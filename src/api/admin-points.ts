import { bindMembershipPremises } from "./membership-premises.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  configureBrandAction,
  pointsAdminView,
  setActionEnabled,
} from "../brand-console/admin-rewards.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { loadActions, freshWorkspace } from "./brand-store.js";
import { saveBrandActionRow } from "../repositories/hommio-brand.repo.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

export async function handleAdminPointsApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (!pathname.startsWith("/api/admin/points")) return false;

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    const workspace = await freshWorkspace(customerId, loadActions, bindMembershipPremises);
    if (req.method === "GET" && pathname === "/api/admin/points") {
      const channel = channelOf(url.searchParams.get("channel"));
      const view = pointsAdminView(workspace, channel);
      if (!view) {
        json(res, 200, { channel: "amazon", available: false });
        return true;
      }
      json(res, 200, view);
      return true;
    }

    if (req.method === "POST" && pathname === "/api/admin/points") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const channel = channelOf(body.channel);
      if (channel === "amazon") throw new Error("Actions are not available for Amazon");
      const action = typeof body.action === "string" ? body.action : "";
      const key = typeof body.key === "string" ? body.key.trim() : "";
      if (!key) throw new Error("Action key is required");

      if (action === "enable" || action === "disable") {
        setActionEnabled(workspace, key, action === "enable");
        await storeAction(customerId, workspace, key);
        json(res, 200, pointsAdminView(workspace, channel));
        return true;
      }

      if (action === "configure") {
        if (typeof body.points !== "number" || typeof body.maxPoints !== "number") {
          throw new Error("Points and the most one card can earn are required");
        }
        const tiers = Array.isArray(body.tiers)
          ? body.tiers.flatMap((row) => {
            if (!row || typeof row !== "object") return [];
            const record = row as Record<string, unknown>;
            if (typeof record.tier !== "string" || typeof record.points !== "number" || typeof record.maxPoints !== "number") {
              return [];
            }
            return [{ tier: record.tier, points: record.points, maxPoints: record.maxPoints }];
          })
          : [];
        configureBrandAction(workspace, key, { points: body.points, maxPoints: body.maxPoints, tiers });
        await storeAction(customerId, workspace, key);
        json(res, 200, pointsAdminView(workspace, channel));
        return true;
      }

      throw new Error("Unknown points action");
    }

    errorJson(res, 404, "Not found");
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}

async function storeAction(customerId: number, workspace: Awaited<ReturnType<typeof freshWorkspace>>, key: string): Promise<void> {
  const action = workspace.console.brandActions.find((item) => item.actionKey === key);
  if (!action) return;
  await saveBrandActionRow(customerId, {
    key,
    points: action.points,
    maxPoints: action.maxPoints,
    enabled: action.enabled,
    tiers: action.tiers,
  });
}
