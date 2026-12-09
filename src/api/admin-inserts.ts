import type { IncomingMessage, ServerResponse } from "node:http";
import { lookupSn, openBatches, openOrders } from "../brand-console/admin-inserts.js";
import { AuthError } from "../lib/auth/errors.js";
import type { Channel } from "../hommio/brand-console.js";
import { CUSTOMER_SELECT } from "../lib/auth/getCurrentCustomer.js";
import type { CustomerRecord } from "../lib/auth/types.js";
import { getSupabase } from "../clients/supabase.client.js";
import { readRequestOrders } from "./brand-orders-read.js";
import { CARD_PAGE_SIZE, loadAudienceBatches, loadCards, loadBoxSetting, freshWorkspace, readCards } from "./brand-store.js";
import { errorJson, json, toErrorMessage } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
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
  let preloadedCustomerId: number | undefined;
  let firstBatches: ReturnType<typeof openBatches> | undefined;
  let mayHaveMoreCards = false;
  const channel = channelOf(url.searchParams.get("channel"));
  try {
    customerId = await getRequestCustomerId(req, res, req.method === "GET" && pathname === "/api/admin/batches"
      ? async authId => {
        const { data, error } = await getSupabase().from("customer")
          .select(`${CUSTOMER_SELECT}, hommio_brand_setting(default_box_capacity), orders:order(id,hommio_order_channel(channel),hommio_box(id,box_code,capacity,hommio_card(sn)))`)
          .eq("auth_user_id", authId).order("updated_at", { referencedTable: "orders", ascending: false })
          .maybeSingle<CustomerRecord & {
            hommio_brand_setting: { default_box_capacity: number } | null;
            orders: { id: number; hommio_order_channel: { channel: string } | null;
              hommio_box: { id: string; box_code: string; capacity: number; hommio_card: { sn: string }[] }[] }[];
          }>();
        if (error) throw error;
        if (!data) return null;
        const { orders, hommio_brand_setting: settings, ...identity } = data;
        preloadedCustomerId = identity.id;
        const loadedCards = orders.flatMap(order => order.hommio_box)
          .reduce((total, box) => total + box.hommio_card.length, 0);
        mayHaveMoreCards = loadedCards >= CARD_PAGE_SIZE;
        firstBatches = {
          channel, defaultCapacity: settings?.default_box_capacity ?? 1000, capacityEditable: false,
          orders: orders.filter(order => order.hommio_order_channel?.channel === channel).map(order => ({
            id: String(order.id), boxes: order.hommio_box.map(box => ({
              id: box.id, boxCode: box.box_code, orderId: String(order.id), capacity: box.capacity,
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

  if (req.method === "POST" && (pathname === "/api/admin/orders/quantity" || pathname === "/api/admin/batches")) {
    errorJson(res, 403, "Order and batch records are read-only in Brand Hub.");
    return true;
  }
  if (req.method !== "GET" || (pathname !== "/api/admin/batches" && pathname !== "/api/admin/batches/sn")) {
    errorJson(res, 405, "Method not allowed");
    return true;
  }

  try {
    res.setHeader("Cache-Control", "private, no-store");
    if (firstBatches && preloadedCustomerId === customerId) {
      // An embedded read can hit the Data API row limit. Keep its verified boxes and reload their memberships.
      if (mayHaveMoreCards) {
        const boxes = new Map(firstBatches.orders.flatMap(order => order.boxes).map(box => [box.id, box]));
        for (const box of boxes.values()) box.sns = [];
        for (const card of await readCards(customerId)) boxes.get(card.boxId)?.sns.push(card.sn);
      }
      json(res, 200, firstBatches);
      return true;
    }
    const workspace = await freshWorkspace(customerId, loadAudienceBatches, loadCards, loadBoxSetting);
    json(res, 200, pathname === "/api/admin/batches"
      ? openBatches(workspace, channel)
      : lookupSn(workspace, url.searchParams.get("sn")?.trim() ?? "", channel));
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
