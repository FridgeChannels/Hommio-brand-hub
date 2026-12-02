import type { IncomingMessage, ServerResponse } from "node:http";
import {
  applyAdminInsertCommand,
  lookupSn,
  openBatches,
  openOrders,
  type InsertCommand,
} from "../brand-console/admin-inserts.js";
import { AuthError } from "../lib/auth/errors.js";
import type { Actor, Channel } from "../hommio/brand-console.js";
import { freshWorkspace } from "./brand-store.js";
import { insertBox, saveBoxCapacity, saveBrandCapacity } from "../repositories/hommio-brand.repo.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

function actorOf(value: unknown): Actor {
  return value === "hommio" ? "hommio" : "brand";
}

function commandFrom(body: Record<string, unknown>): InsertCommand | null {
  const actor = actorOf(body.actor);
  if (body.action === "set-box-capacity") {
    return { action: "set-box-capacity", actor, boxId: String(body.boxId ?? ""), capacity: Number(body.capacity) };
  }
  if (body.action === "set-brand-default") {
    return { action: "set-brand-default", actor, capacity: Number(body.capacity) };
  }
  if (body.action === "add-box") {
    return { action: "add-box", actor, orderId: String(body.orderId ?? "") };
  }
  if (body.action === "set-order-quantity") {
    return {
      action: "set-order-quantity",
      actor,
      orderId: String(body.orderId ?? ""),
      quantity: Number(body.quantity),
    };
  }
  return null;
}

export async function handleAdminInsertsApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  const known = pathname === "/api/admin/orders"
    || pathname === "/api/admin/orders/quantity"
    || pathname === "/api/admin/batches"
    || pathname === "/api/admin/batches/sn";
  if (!known) return false;

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    const workspace = await freshWorkspace(customerId);
    if (req.method === "GET" && pathname === "/api/admin/orders") {
      json(res, 200, openOrders(workspace, channelOf(url.searchParams.get("channel"))));
      return true;
    }
    if (req.method === "POST" && pathname === "/api/admin/orders/quantity") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const command = commandFrom({ ...body, action: "set-order-quantity" });
      if (!command) {
        errorJson(res, 400, "Unknown action");
        return true;
      }
      applyAdminInsertCommand(workspace, command);
      json(res, 200, openOrders(workspace, channelOf(body.channel)));
      return true;
    }
    if (req.method === "GET" && pathname === "/api/admin/batches") {
      json(res, 200, openBatches(workspace, channelOf(url.searchParams.get("channel"))));
      return true;
    }
    if (req.method === "GET" && pathname === "/api/admin/batches/sn") {
      json(res, 200, lookupSn(workspace, url.searchParams.get("sn")?.trim() ?? ""));
      return true;
    }
    if (req.method === "POST" && pathname === "/api/admin/batches") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const command = commandFrom(body);
      if (!command) {
        errorJson(res, 400, "Unknown action");
        return true;
      }
      applyAdminInsertCommand(workspace, command);
      if (command.action === "add-box") {
        const created = workspace.console.boxes[workspace.console.boxes.length - 1];
        const stored = await insertBox(customerId, command.orderId, created?.capacity ?? workspace.console.defaultBoxCapacity);
        if (created) created.id = stored.id;
      }
      if (command.action === "set-box-capacity") await saveBoxCapacity(customerId, command.boxId, command.capacity);
      if (command.action === "set-brand-default") await saveBrandCapacity(customerId, command.capacity);
      json(res, 200, openBatches(workspace, channelOf(body.channel)));
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
