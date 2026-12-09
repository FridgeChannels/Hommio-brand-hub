import { createHash } from "node:crypto";
import { getSupabase } from "../clients/supabase.client.js";
import workspaceTime from "../lib/workspace-time.cjs";

export function parseCouponWorkbookRows(input: unknown) {
  if (!Array.isArray(input) || !input.length || input.length > 100) throw new Error("Select 1 to 100 workbook rows.");
  const codes = new Set<string>();
  return input.map((row, index) => {
    const title = typeof row?.name === "string" ? row.name.trim() : "";
    const code = typeof row?.code === "string" ? row.code.trim() : "";
    const day = typeof row?.expires === "string" ? row.expires : "";
    const inventory = row?.inventory;
    const expires = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(workspaceTime.endOfDay(day)) : NaN;
    if (!title || title.length > 200 || !/^[!-~]{1,128}$/.test(code) || !Number.isSafeInteger(inventory) ||
        inventory < 1 || inventory > 2_147_483_647 || !Number.isFinite(expires) ||
        workspaceTime.day(expires) !== day || expires <= Date.now() || codes.has(code.toUpperCase()))
      throw new Error("Check the name, unique code, inventory and future validity on selected row " + (index + 1) + ".");
    codes.add(code.toUpperCase());
    return { title, code, inventory: inventory as number, endsAt: new Date(expires).toISOString() };
  });
}

/** Store workbook codes in the same FC inventory used by the DTC wallet. */
export async function importCouponWorkbookRows(customerId: number, rows: ReturnType<typeof parseCouponWorkbookRows>) {
  const db = getSupabase();
  const existing = await db.from("fc_coupon_code").select("code,fc_coupon_campaign(campaign_key)")
    .eq("customer_id", customerId).in("code", rows.map(row => row.code));
  if (existing.error) throw existing.error;
  const keyFor = (code: string) => "excel:" + createHash("sha256").update(code.toUpperCase()).digest("hex");
  const conflicts = (existing.data ?? []).some(row => {
    const issuer = row.fc_coupon_campaign as unknown as { campaign_key?: string } | null;
    return issuer?.campaign_key !== keyFor(row.code);
  });
  if (conflicts) throw new Error("A workbook code already belongs to another coupon. Remove it and retry.");

  const issuers = rows.map(row => ({
    customer_id: customerId, campaign_key: keyFor(row.code), name: row.title, discount_type: "fixed_amount",
    distribution_mode: row.inventory > 1 ? "shared_code" : "unique_pool", status: "draft", ends_at: row.endsAt,
  }));
  // The identifier is stable across retries. Re-imports never reset assignment or redeem state.
  const insert = await db.from("fc_coupon_campaign").upsert(issuers, {
    onConflict: "customer_id,campaign_key", ignoreDuplicates: true,
  });
  if (insert.error) throw insert.error;
  const { data, error } = await db.from("fc_coupon_campaign").select("campaign_id,campaign_key,distribution_mode")
    .eq("customer_id", customerId).in("campaign_key", issuers.map(issuer => issuer.campaign_key));
  if (error) throw error;
  const map = new Map((data ?? []).map(issuer => [issuer.campaign_key, issuer]));
  const currentCodes = await db.from("fc_coupon_code").select("code,campaign_id").eq("customer_id", customerId)
    .in("campaign_id", [...map.values()].map(issuer => issuer.campaign_id));
  if (currentCodes.error) throw currentCodes.error;
  const byCampaign = new Map((currentCodes.data ?? []).map(row => [row.campaign_id, row.code]));
  const codes = rows.map((row, index) => {
    const issuer = map.get(issuers[index]!.campaign_key);
    if (!issuer || issuer.distribution_mode !== issuers[index]!.distribution_mode)
      throw new Error("An existing coupon uses a different code distribution mode.");
    const existingCode = byCampaign.get(issuer.campaign_id);
    if (existingCode && existingCode.toUpperCase() !== row.code.toUpperCase())
      throw new Error("An existing coupon already has a different workbook code.");
    return { coupon_code_id: issuer.campaign_id, customer_id: customerId, campaign_id: issuer.campaign_id, code: existingCode ?? row.code, status: "available",
      usage_mode: issuer.distribution_mode === "shared_code" ? "shared" : "unique", expires_at: row.endsAt };
  });
  const inventory = await db.from("fc_coupon_code").upsert(codes, { onConflict: "customer_id,code", ignoreDuplicates: true });
  if (inventory.error) throw inventory.error;
  const confirmed = await db.from("fc_coupon_code").select("code,campaign_id").eq("customer_id", customerId).in("code", codes.map(row => row.code));
  if (confirmed.error) throw confirmed.error;
  const stored = new Map((confirmed.data ?? []).map(row => [row.code, row.campaign_id]));
  if (codes.some(row => stored.get(row.code) !== row.campaign_id))
    throw new Error("A workbook code could not be stored. Review duplicates and try again.");

  // 'shopify' is the existing DTC coupon wallet route. The external ID records Excel provenance.
  const catalog = await db.from("hommio_coupon").upsert(rows.map((row, index) => ({
    customer_id: customerId, channel: "dtc", source: "shopify", external_id: issuers[index]!.campaign_key,
    title: row.title, campaign_id: codes[index]!.campaign_id, ends_at: row.endsAt, status: "active",
    enabled: false, claim_limit: row.inventory,
  })), { onConflict: "customer_id,source,external_id", ignoreDuplicates: true });
  if (catalog.error) throw catalog.error;
  return rows.length;
}
