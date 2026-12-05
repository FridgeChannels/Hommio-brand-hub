import type { IncomingMessage, ServerResponse } from "node:http";
import { readJsonBody, json, errorJson, toErrorMessage } from "./http.js";
import {
  assertRequestCanWriteConfig,
  getRequestConfigCustomerId,
  getRequestCustomerId,
  requireCurrentCustomer,
} from "./tenant-context.js";
import { getSupabase } from "../clients/supabase.client.js";
import { CUSTOMER_SELECT } from "../lib/auth/getCurrentCustomer.js";
import { WORKSPACE_READONLY_STATUS, type CustomerRecord } from "../lib/auth/types.js";
import { PACKAGE_PRESENCE_CODE } from "../constants/package-segment.js";
import { AuthError } from "../lib/auth/errors.js";
import {
  listSegmentCouponConfig,
  resolveSegmentCouponRows,
  type SegmentCouponRows,
  saveSegmentCouponConfig,
  setDefaultSegmentCouponConfig,
  type SaveSegmentCouponConfigInput,
} from "../services/segment-coupon-config.service.js";
import type { SegmentDiscountType } from "../repositories/segment-coupon-config.repo.js";

const VALID_DISCOUNT_TYPES = new Set<SegmentDiscountType>([
  "percentage",
  "fixed_amount",
  "free_shipping",
]);

function parseDiscountType(url: URL): SegmentDiscountType {
  const raw = url.searchParams.get("discountType") ?? "percentage";
  if (!VALID_DISCOUNT_TYPES.has(raw as SegmentDiscountType)) {
    throw new Error(`Invalid discountType: ${raw}`);
  }
  return raw as SegmentDiscountType;
}

type SegmentCustomer = CustomerRecord & Omit<SegmentCouponRows, "presenceMode"> & {
  packages: { plan: { code: string } }[];
};

async function readSegmentCustomer(authUserId: string, discountType: SegmentDiscountType) {
  const { data, error } = await getSupabase().from("customer")
    .select([
      CUSTOMER_SELECT,
      "packages:customer_packages(plan:packages!inner(code))",
      "segments:klaviyo_segment!klaviyo_segment_customer_id_fkey(segment_id,name,is_active,is_processing,synced_at)",
      "configs:fc_segment_coupon_config(*)",
      "campaigns:fc_coupon_campaign(id:campaign_id,key:campaign_key,name,discountType:discount_type,value,minPurchaseAmount:min_purchase_amount,startsAt:starts_at,endsAt:ends_at,status)",
      "bindings:fc_coupon_campaign_segments(status,klaviyo_segment_id,campaign_id)",
    ].join(","))
    .eq("auth_user_id", authUserId)
    .eq("packages.is_active", true)
    .or("ends_at.is.null,ends_at.gt.now()", { referencedTable: "packages" })
    .eq("configs.discount_type", discountType)
    .eq("campaigns.status", "active")
    .order("created_at", { referencedTable: "campaigns", ascending: false })
    .order("priority", { referencedTable: "bindings", ascending: false })
    .maybeSingle<SegmentCustomer>();
  if (error) throw error;
  return data;
}

export async function handleGetSegmentCouponConfig(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<void> {
  try {
    const discountType = parseDiscountType(url);
    if (url.searchParams.get("view") === "live") {
      const customerId = await getRequestCustomerId(req,res);
      res.setHeader("Cache-Control","private, no-store");
      json(res,200,await listSegmentCouponConfig(customerId,discountType,{persistDefaults:false}));
      return;
    }
    let rows: SegmentCouponRows | undefined;
    const customerId = await getRequestConfigCustomerId(req, res, async authId => {
      const data = await readSegmentCustomer(authId, discountType);
      if (!data) return null;
      const { packages, segments, configs, campaigns, bindings, ...customer } = data;
      // Read-only accounts show the configured demo workspace. Resolve that scope before using any rows.
      if (Number(customer.status) === 1) {
        if (packages.length > 1) throw new Error("More than one active package");
        rows = { presenceMode: !packages.length || packages[0].plan.code === PACKAGE_PRESENCE_CODE, segments, configs, campaigns, bindings };
      }
      return customer;
    });
    const data = rows ? await resolveSegmentCouponRows(customerId, discountType, rows)
      : await listSegmentCouponConfig(customerId, discountType, {
        persistDefaults: (await requireCurrentCustomer(req, res)).customer.status !== WORKSPACE_READONLY_STATUS,
      });
    json(res, 200, data);
  } catch (err) {
    const status = err instanceof AuthError ? 401 : 400;
    errorJson(res, status, toErrorMessage(err, "Failed to load segment config"));
  }
}

export async function handlePutSegmentCouponConfig(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const body = await readJsonBody<SaveSegmentCouponConfigInput>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const discountType = body.discountType ?? "percentage";
    if (!VALID_DISCOUNT_TYPES.has(discountType)) {
      throw new Error(`Invalid discountType: ${discountType}`);
    }
    if (!Array.isArray(body.items) || body.items.length === 0) {
      throw new Error("items must be a non-empty array");
    }

    const data = await saveSegmentCouponConfig({
      ...body,
      customerId,
      discountType,
    });
    json(res, 200, data);
  } catch (err) {
    const status = err instanceof AuthError ? 401 : 400;
    errorJson(res, status, toErrorMessage(err, "Failed to save segment config"));
  }
}

interface SetDefaultSegmentCouponConfigBody {
  segmentId: string;
  discountType?: SegmentDiscountType;
}

export async function handlePostSegmentCouponConfigDefault(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const body = await readJsonBody<SetDefaultSegmentCouponConfigBody>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const discountType = body.discountType ?? "percentage";
    if (!VALID_DISCOUNT_TYPES.has(discountType)) {
      throw new Error(`Invalid discountType: ${discountType}`);
    }
    if (!body.segmentId?.trim()) {
      throw new Error("segmentId is required");
    }

    const data = await setDefaultSegmentCouponConfig(
      customerId,
      body.segmentId.trim(),
      discountType,
    );
    json(res, 200, data);
  } catch (err) {
    const status = err instanceof AuthError ? 401 : 400;
    errorJson(res, status, toErrorMessage(err, "Failed to set default segment"));
  }
}
