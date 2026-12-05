import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { CUSTOMER_SELECT, getCurrentCustomer } from "../lib/auth/getCurrentCustomer.js";
import type { CustomerRecord } from "../lib/auth/types.js";

const orderLane = "hommio_order_channel!inner(channel)";
const sections = {
  products: ["hommio_product", "external_id,title,brand,price", "external_id", "TFPB-%"],
  orders: ["order", `order_no,quantity,currency,total_amount,order_item(item_name),${orderLane}`, "order_no", "TFPB-%"],
  boxes: ["order", `order_no,hommio_box(box_code,capacity,hommio_card(sn)),${orderLane}`, "order_no", "TFPB-%"],
  campaigns: ["hommio_campaign", "name,status,starts_at,ends_at", "name", "Trailform · %"],
  coupons: ["hommio_coupon", "external_id,title,status,starts_at,ends_at", "external_id", "TFPB-%"],
  surveys: ["hommio_survey", "title,hommio_survey_question(prompt,position,options)", "title", "Trailform · %"],
} as const;

export type SeriesSection = keyof typeof sections;

export async function readProteinSeries(req: IncomingMessage, res: ServerResponse, section: SeriesSection, channel: "dtc" | "amazon") {
  const [table, fields, key, pattern] = sections[section];
  async function read(column: "auth_user_id" | "id", identifier: string | number) {
    const channelField = table === "order" ? "records.hommio_order_channel.channel" : "records.channel";
    const { data, error } = await getSupabase().from("customer")
      .select(`${CUSTOMER_SELECT},records:${table}(${fields})`)
      .eq(column, identifier)
      .like(`records.${key}`, pattern)
      .eq(channelField, channel)
      .order(key, { referencedTable: "records" })
      .maybeSingle<CustomerRecord & { records: Record<string, unknown>[] }>();
    if (error) throw error;
    return data;
  }

  // On a cold session the account lookup also returns the visible business rows.
  let preloaded: { customerId: number; records: Record<string, unknown>[] } | undefined;
  const current = await getCurrentCustomer(req, res, async userId => {
    const row = await read("auth_user_id", userId);
    if (!row) return null;
    const { records: rows, ...customer } = row;
    preloaded = { customerId: customer.id, records: rows };
    return customer;
  });
  if (!current) return null;
  const customerId = current.customer.id;
  const records = preloaded?.customerId === customerId ? preloaded.records
    : (await read("id", customerId))?.records ?? [];
  return { account: current.customer.email ?? current.customer.nickname, records };
}
