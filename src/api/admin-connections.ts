import type { IncomingMessage, ServerResponse } from "node:http";
import {
  connectTokiKey,
  disconnectTokiConnection,
  openConnections,
} from "../brand-console/admin-connections.js";
import { rememberTokiReady } from "../brand-console/admin-connections.js";
import { createWorkspace, type Workspace } from "../brand-console/workflows.js";
import type { Actor } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";
import { bindMembershipPremises } from "./membership-premises.js";
import { saveTokiConnection } from "./brand-store.js";

export const adminConnectionsWorkspace: Workspace = createWorkspace();

async function connectionWorkspace(customerId: number): Promise<Workspace> {
  const workspace = createWorkspace();
  await bindMembershipPremises(workspace, customerId);
  rememberTokiReady(workspace);
  adminConnectionsWorkspace.console.tokiConnected = workspace.console.tokiConnected;
  return workspace;
}

function actorOf(value: unknown): Actor {
  return value === "hommio" ? "hommio" : "brand";
}

export async function handleAdminConnectionsApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): Promise<boolean> {
  if (pathname !== "/api/admin/connections") return false;

  let customerId = 0;
  try {
    if (req.method === "POST") await assertRequestCanWriteConfig(req, res);
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    const workspace = await connectionWorkspace(customerId);
    if (req.method === "GET") {
      json(res, 200, openConnections(workspace));
      return true;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const actor = actorOf(body.actor);
      if (body.action === "connect-toki") {
        const apiKey = typeof body.apiKey === "string" ? body.apiKey : "";
        const view = await connectTokiKey(workspace, apiKey, actor);
        if (view.toki.connected) await saveTokiConnection(customerId, "ready");
        else if (apiKey.trim()) await saveTokiConnection(customerId, "rejected");
        adminConnectionsWorkspace.console.tokiConnected = view.toki.connected;
        json(res, 200, view);
        return true;
      }
      if (body.action === "disconnect-toki") {
        const view = disconnectTokiConnection(workspace);
        await saveTokiConnection(customerId, "missing_secret");
        adminConnectionsWorkspace.console.tokiConnected = false;
        json(res, 200, view);
        return true;
      }
      errorJson(res, 400, "Unknown action");
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
