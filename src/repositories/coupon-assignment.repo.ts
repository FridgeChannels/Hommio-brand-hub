import { getSupabase } from "../clients/supabase.client.js";
import type {
  AssignCouponToUserInput,
  FcCouponAssignment,
} from "../coupons/coupon.types.js";

export async function findAssignmentByMagnetAndCampaign(
  customerId: number,
  campaignId: string,
  magnetId: number,
): Promise<FcCouponAssignment | null> {
  const { data, error } = await getSupabase()
    .from("fc_coupon_assignment")
    .select("*")
    .eq("customer_id", customerId)
    .eq("campaign_id", campaignId)
    .eq("magnet_id", magnetId)
    .maybeSingle();

  if (error) throw error;
  return data as FcCouponAssignment | null;
}

export async function findAssignmentByUserAndCampaign(
  customerId: number,
  campaignId: string,
  fcUserId: string,
): Promise<FcCouponAssignment | null> {
  const { data, error } = await getSupabase()
    .from("fc_coupon_assignment")
    .select("*")
    .eq("customer_id", customerId)
    .eq("campaign_id", campaignId)
    .eq("fc_user_id", fcUserId)
    .maybeSingle();

  if (error) throw error;
  return data as FcCouponAssignment | null;
}

export async function insertAssignment(
  input: AssignCouponToUserInput & {
    campaignId: string;
    couponCodeId: string;
  },
): Promise<FcCouponAssignment> {
  const { data, error } = await getSupabase()
    .from("fc_coupon_assignment")
    .insert({
      customer_id: input.customerId,
      campaign_id: input.campaignId,
      coupon_code_id: input.couponCodeId,
      fc_user_id: input.fcUserId ?? null,
      magnet_id: input.magnetId ?? null,
      email: input.email ?? null,
      klaviyo_profile_id: input.klaviyoProfileId ?? null,
      shopify_customer_id: input.shopifyCustomerId ?? null,
      channel: input.channel ?? null,
      assignment_reason: input.reason ?? null,
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as FcCouponAssignment;
}

export async function findAssignmentByCouponCodeId(
  customerId: number,
  couponCodeId: string,
): Promise<FcCouponAssignment | null> {
  const { data, error } = await getSupabase()
    .from("fc_coupon_assignment")
    .select("*")
    .eq("customer_id", customerId)
    .eq("coupon_code_id", couponCodeId)
    .maybeSingle();

  if (error) throw error;
  return data as FcCouponAssignment | null;
}

export async function findBestAssignmentForRedemption(input: {
  customerId: number;
  couponCodeId: string;
  shopifyCustomerId: string;
}): Promise<Pick<FcCouponAssignment, "assignment_id" | "fc_user_id"> | null> {
  const number = /^(?:gid:\/\/shopify\/Customer\/)?([1-9]\d*)$/.exec(input.shopifyCustomerId)?.[1];
  if (!number) return null;

  const { data, error } = await getSupabase()
    .from("fc_coupon_assignment")
    .select("assignment_id,fc_user_id")
    .eq("customer_id", input.customerId)
    .eq("coupon_code_id", input.couponCodeId)
    .in("shopify_customer_id", [number, "gid://shopify/Customer/" + number])
    .limit(2);

  if (error) throw error;
  return data?.length === 1 ? data[0]! : null;
}
