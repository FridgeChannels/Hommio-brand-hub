import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { CUSTOMER_SELECT } from "../lib/auth/getCurrentCustomer.js";
import type { CustomerRecord } from "../lib/auth/types.js";
import type { OrderRecord } from "../brand-console/workflows.js";
import { getRequestCustomerId } from "./tenant-context.js";

const ORDER_SELECT = "id, order_no, quantity, amount, shipping_address, hommio_order_channel(channel), order_item(id,item_name,item_type), fc_order_fulfillment(status), hommio_order_design(side,image_url)";
const LOCKED = new Set(["design_approved", "production", "quality_check", "ready_to_ship", "shipped", "delivered", "completed"]);

type JoinedOrder = {
  id: number;
  order_no: string | null;
  quantity: number;
  amount: number | string | null;
  shipping_address: string | null;
  hommio_order_channel: { channel: string } | null;
  order_item: { id: number; item_name: string; item_type: string | null }[];
  fc_order_fulfillment: { status: string } | null;
  hommio_order_design: { side: string; image_url: string }[];
};

function orderRecord(row: JoinedOrder): OrderRecord {
  const stage = row.fc_order_fulfillment?.status ?? "design_in_progress";
  const approved = LOCKED.has(stage);
  return {
    id: String(row.id),
    orderNumber: row.order_no,
    quantity: Number(row.quantity) || 0,
    amount: String(row.amount ?? ""),
    address: row.shipping_address ?? "",
    channel: row.hommio_order_channel?.channel === "amazon" ? "amazon" : "dtc",
    stage,
    designStatus: approved ? "approved" : "in_progress",
    modules: row.order_item.map(item => item.item_name),
    template: row.order_item[0]?.item_type ?? "",
    designs: approved ? row.hommio_order_design.flatMap(({ side, image_url }) =>
      side === "front" || side === "back" ? [{ side, imageUrl: image_url }] : []
    ) : [],
  };
}

async function fetchOrders(customerId: number) {
  const { data, error } = await getSupabase().from("order").select(ORDER_SELECT)
    .eq("customer_id", customerId)
    .order("updated_at", { ascending: false })
    .order("id", { referencedTable: "order_item", ascending: true })
    .returns<JoinedOrder[]>();
  if (error) throw error;
  return (data ?? []).map(orderRecord);
}

const snapshots = new Map<number, { expires: number; rows: Promise<OrderRecord[]> }>();
const MAX_AGE_MS = 30_000;

function remember(customerId: number, rows: Promise<OrderRecord[]>) {
  if (!snapshots.has(customerId) && snapshots.size >= 128) snapshots.delete(snapshots.keys().next().value!);
  const entry = { rows, expires: Date.now() + MAX_AGE_MS };
  snapshots.set(customerId, entry);
  rows.catch(() => {
    if (snapshots.get(customerId) === entry) snapshots.delete(customerId);
  });
  return rows;
}

export async function readRequestOrders(req: IncomingMessage, res: ServerResponse) {
  let joined: JoinedOrder[] | undefined;
  const customerId = await getRequestCustomerId(req, res, async authUserId => {
    // A cold session resolves its customer and that customer's orders in the same database read.
    const { data, error } = await getSupabase().from("customer")
      .select(`${CUSTOMER_SELECT}, orders:order(${ORDER_SELECT})`)
      .eq("auth_user_id", authUserId)
      .order("updated_at", { referencedTable: "orders", ascending: false })
      .order("id", { referencedTable: "orders.order_item", ascending: true })
      .maybeSingle<CustomerRecord & { orders: JoinedOrder[] }>();
    if (error) throw error;
    if (!data) return null;
    const { orders, ...customer } = data;
    joined = orders;
    return customer;
  });
  if (joined) return remember(customerId, Promise.resolve(joined.map(orderRecord)));
  const entry = snapshots.get(customerId);
  if (entry && entry.expires > Date.now()) return entry.rows;
  return remember(customerId, fetchOrders(customerId));
}
