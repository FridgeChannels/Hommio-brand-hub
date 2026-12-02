import type { IncomingMessage, ServerResponse } from "node:http";
import {
  applyCommunityCommand,
  openCommunity,
  type CommunityCommand,
  type CommunityMode,
  type CommunitySource,
} from "../brand-console/admin-community.js";
import type { Actor, Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { loadCommunity } from "./brand-store.js";
import { saveCommunityState } from "../repositories/hommio-brand.repo.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

function actorOf(value: unknown): Actor {
  return value === "hommio" ? "hommio" : "brand";
}

function sourcesOf(value: unknown): CommunitySource[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is CommunitySource =>
    item === "instagram" || item === "x" || item === "product_review" || item === "amazon_review");
}

function tagsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function commandFrom(body: Record<string, unknown>): CommunityCommand | null {
  const channel = channelOf(body.channel);
  if (body.action === "enable") return { action: "enable", actor: actorOf(body.actor) };
  if (body.action === "set-sync") return { action: "set-sync", channel, sync: body.sync === true };
  if (body.action === "set-mode" && (body.mode === "default" || body.mode === "custom")) {
    return { action: "set-mode", channel, mode: body.mode as CommunityMode };
  }
  if (body.action === "set-sources") return { action: "set-sources", channel, sources: sourcesOf(body.sources) };
  if (body.action === "set-tags") return { action: "set-tags", channel, tags: tagsOf(body.tags) };
  return null;
}

export async function handleAdminCommunityApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (pathname !== "/api/admin/community") return false;

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    const session = await loadCommunity(customerId);
    if (req.method === "GET") {
      json(res, 200, openCommunity(session.workspace, session.state, channelOf(url.searchParams.get("channel"))));
      return true;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const command = commandFrom(body);
      if (!command) {
        errorJson(res, 400, "Unknown action");
        return true;
      }
      const state = applyCommunityCommand(session.workspace, session.state, command);
      await saveCommunityState(customerId, state);
      json(res, 200, openCommunity(session.workspace, state, channelOf(body.channel)));
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
