import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { CUSTOMER_SELECT } from "../lib/auth/getCurrentCustomer.js";
import type { CustomerRecord } from "../lib/auth/types.js";
import type { DemoOrderDetails, OrderRecord } from "../brand-console/workflows.js";
import type { FcOrderFulfillmentRow, FcOrderItemRow, FcOrderRow } from "../repositories/fc-order.repo.js";
import { getRequestCustomerId } from "./tenant-context.js";

const ORDER_SELECT = [
  "id,customer_id,order_no,quantity,amount,shipping_address,remark,receiver_name,created_at,shipping_fee,tax_fee,total_amount,currency",
  "hommio_order_channel(channel)",
  "order_item(id,item_name,item_type,quantity,unit_price,subtotal)",
  "fc_order_fulfillment(status,invoice_number,carrier,tracking_number,shipped_at,estimated_delivery_start,estimated_delivery_end,delivered_at,updated_at,action_required,next_action_title,next_action_description,next_action_due_at,events:fc_order_fulfillment_event(event_type,description,occurred_at))",
  "hommio_order_design(side,image_url)",
  "demo_boxes:hommio_box!hommio_box_order_fkey(id,box_code,created_at)",
].join(",");
const LOCKED = new Set(["design_approved", "production", "quality_check", "ready_to_ship", "shipped", "delivered", "completed"]);

type JoinedOrder = Pick<FcOrderRow, "id" | "customer_id" | "order_no" | "quantity" | "amount" | "shipping_address"
  | "receiver_name" | "created_at" | "shipping_fee" | "tax_fee" | "total_amount" | "currency"> & {
  remark: string | null;
  hommio_order_channel: { channel: string } | null;
  order_item: Pick<FcOrderItemRow, "id" | "item_name" | "item_type" | "quantity" | "unit_price" | "subtotal">[];
  fc_order_fulfillment: Pick<FcOrderFulfillmentRow, "status" | "invoice_number" | "carrier" | "tracking_number"
    | "shipped_at" | "estimated_delivery_start" | "estimated_delivery_end" | "delivered_at" | "updated_at"
    | "action_required" | "next_action_title" | "next_action_description" | "next_action_due_at"> & {
      events: { event_type: string; description: string | null; occurred_at: string }[];
    } | null;
  hommio_order_design: { side: string; image_url: string }[];
  demo_boxes: { id: string; box_code: string; created_at: string }[];
};

function demoDetails(row: JoinedOrder): DemoOrderDetails | undefined {
  const expected = (row.customer_id === 824 && row.id === 150) || (row.customer_id === 826 && row.id === 156);
  const delivery = row.fc_order_fulfillment;
  if (!expected || row.remark !== "Hommio demo order" || row.hommio_order_channel?.channel !== "dtc" ||
    !row.created_at || !delivery?.invoice_number?.startsWith("DEMO-")) return;

  const cents = (value: number | string) => Math.round(Number(value) * 100);
  const events = [...delivery.events].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  const payment = events.find(event => event.event_type === "demo_payment");
  return {
    createdAt: row.created_at,
    recipientName: row.receiver_name,
    updated: delivery.updated_at,
    charges: {
      currency: row.currency,
      subtotal: cents(row.amount),
      shipping: row.shipping_fee == null ? null : cents(row.shipping_fee),
      tax: row.tax_fee == null ? null : cents(row.tax_fee),
      total: cents(row.total_amount),
      lines: row.order_item.map(item => ({ name: item.item_name, kind: item.item_type,
        count: item.quantity, unit: cents(item.unit_price), amount: cents(item.subtotal) })),
      payment: payment ? { status: "Paid", method: payment.description, at: payment.occurred_at,
        paid: cents(row.total_amount), invoice: delivery.invoice_number } : null,
    },
    shipment: {
      carrier: delivery.carrier, number: delivery.tracking_number, shippedAt: delivery.shipped_at,
      estimatedStart: delivery.estimated_delivery_start?.slice(0, 10) ?? null,
      estimatedEnd: delivery.estimated_delivery_end?.slice(0, 10) ?? null, deliveredAt: delivery.delivered_at,
    },
    action: delivery.action_required ? {
      title: delivery.next_action_title, description: delivery.next_action_description, due: delivery.next_action_due_at,
    } : null,
    productionEvents: events.filter(event => LOCKED.has(event.event_type)).map(event => ({
      stage: event.event_type.replaceAll("_", " ").replace(/\b\w/g, letter => letter.toUpperCase()),
      at: event.occurred_at,
    })),
    boxes: row.demo_boxes.map(box => ({ id: box.id, code: box.box_code, createdAt: box.created_at })),
  };
}

function orderRecord(row: JoinedOrder): OrderRecord {
  const stage = row.fc_order_fulfillment?.status ?? "design_in_progress";
  const approved = LOCKED.has(stage);
  const demo = demoDetails(row);
  return {
    id: String(row.id),
    orderNumber: row.order_no,
    quantity: Number(row.quantity) || 0,
    amount: String(row.amount ?? ""),
    totalAmount: row.total_amount == null ? null : String(row.total_amount),
    currency: row.currency ?? null,
    address: row.shipping_address ?? "",
    channel: row.hommio_order_channel?.channel === "amazon" ? "amazon" : "dtc",
    ...(!row.hommio_order_channel && { channelRegistrationPending: true as const }),
    stage,
    designStatus: approved ? "approved" : "in_progress",
    modules: row.order_item.map(item => item.item_name),
    template: row.order_item[0]?.item_type ?? "",
    designs: approved ? row.hommio_order_design.flatMap(({ side, image_url }) =>
      side === "front" || side === "back" ? [{ side, imageUrl: image_url }] : []
    ) : [],
    demo,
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
  let joined: { customerId: number; orders: JoinedOrder[] } | undefined;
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
    joined = { customerId: customer.id, orders };
    return customer;
  });
  if (joined?.customerId === customerId) return remember(customerId, Promise.resolve(joined.orders.map(orderRecord)));
  const entry = snapshots.get(customerId);
  if (entry && entry.expires > Date.now()) return entry.rows;
  return remember(customerId, fetchOrders(customerId));
}
