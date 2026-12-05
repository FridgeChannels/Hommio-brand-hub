import type { CardContext } from "./registered-card.js";
import type { PersonalAudience } from "./card-audience.js";
import { getSupabase } from "../clients/supabase.client.js";

export async function claimCardCoupon(card: CardContext, couponId: string, personal?: PersonalAudience) {
  if (card.toki) return {status:409,body:{error:"Toki redemptions are managed by your store's rewards program."}};
  const { data, error } = personal ? await getSupabase().rpc("hommio_card_personal_action",{
    ...personal.args,p_action:"claim",p_id:couponId,
  }) : await getSupabase().rpc("hommio_claim_card_coupon", {
    p_customer: card.customer_id,
    p_sn: card.sn,
    p_coupon: couponId,
  });
  if (error) throw error;
  switch (data) {
    case "claimed":
      return { status: 200, body: { claimed: true } };
    case "missing":
      return { status: 404, body: { error: "Coupon not found." } };
    case "points":
      return {
        status: 409,
        body: { error: "You need more points to unlock this coupon." },
      };
    case "unavailable":
      return {
        status: 409,
        body: { error: "This coupon is no longer available." },
      };
    default:
      throw new Error("Unexpected coupon claim result");
  }
}
