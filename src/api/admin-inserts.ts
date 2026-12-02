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
import { CUSTOMER_SELECT } from "../lib/auth/getCurrentCustomer.js";
import type { CustomerRecord } from "../lib/auth/types.js";
import { getSupabase } from "../clients/supabase.client.js";
import { readRequestOrders } from "./brand-orders-read.js";
import { createWorkspace } from "../brand-console/workflows.js";
import { loadAudienceBatches, loadCards, loadBoxSetting, freshWorkspace } from "./brand-store.js";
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

  if (req.method === "GET" && pathname === "/api/admin/orders") {
    try {
      const orders = await readRequestOrders(req, res);
      res.setHeader("Cache-Control", "private, no-store");
      json(res, 200, openOrders({ orders }, channelOf(url.searchParams.get("channel"))));
    } catch (error) {
      errorJson(res, error instanceof AuthError ? error.statusCode : 400, toErrorMessage(error, "Failed to load orders"));
    }
    return true;
  }

  let customerId = 0;
  let firstBatches: ReturnType<typeof openBatches> | undefined;
  const channel = channelOf(url.searchParams.get("channel"));
  try {
    customerId = await getRequestCustomerId(req, res, req.method === "GET" && pathname === "/api/admin/batches"
      ? async authId => {
        const { data, error } = await getSupabase().from("customer")
          .select(`${CUSTOMER_SELECT}, hommio_brand_setting(default_box_capacity), orders:order(id,hommio_order_channel(channel),hommio_box(id,capacity,hommio_card(sn)))`)
          .eq("auth_user_id", authId).order("updated_at", { referencedTable: "orders", ascending: false })
          .maybeSingle<CustomerRecord & {
            hommio_brand_setting: { default_box_capacity: number } | null;
            orders: { id: number; hommio_order_channel: { channel: string } | null;
              hommio_box: { id: string; capacity: number; hommio_card: { sn: string }[] }[] }[];
          }>();
        if (error) throw error;
        if (!data) return null;
        const { orders, hommio_brand_setting: settings, ...identity } = data;
        firstBatches = {
          channel, defaultCapacity: settings?.default_box_capacity ?? 1000, capacityEditable: false,
          orders: orders.filter(order => channelOf(order.hommio_order_channel?.channel) === channel).map(order => ({
            id: String(order.id), boxes: order.hommio_box.map(box => ({
              id: box.id, orderId: String(order.id), capacity: box.capacity,
              capacityEditable: false, sns: box.hommio_card.map(card => card.sn),
            })),
          })),
        };
        return identity;
      } : undefined);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    if (firstBatches) {
      json(res, 200, firstBatches);
      return true;
    }
    const workspace = pathname.startsWith("/api/admin/orders")
      ? createWorkspace()
      : await freshWorkspace(customerId, loadAudienceBatches, loadCards, loadBoxSetting);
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
