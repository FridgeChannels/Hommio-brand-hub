import {
  authenticateShopifyWebhook,
  parseShopifyOrderPayload,
  type ShopifyWebhookRequest,
  type ShopifyWebhookResult,
} from "./shopify-webhook.shared.js";
import {
  handleShopifyOrderPaymentNotification,
  SHOPIFY_ORDER_PAYMENT_TOPICS,
} from "../../services/shopify-order-payment.service.js";
import { observeShopifyPurchaseDelivery, settleShopifyPurchasePoints } from "../../services/shopify-purchase-points.js";

import { localQuikrTraceEnabled } from "../local-quikr-trace.js";
import { recordOrderObservation } from "../../services/shopify-order-observation.js";

/**
 * 处理 Shopify 订单支付状态 Webhook（orders/paid、orders/updated）
 */
export async function handleShopifyOrdersPaymentWebhook(
  req: ShopifyWebhookRequest,
  tenantKey: string,
): Promise<ShopifyWebhookResult> {
  const topic = req.headers["x-shopify-topic"];
  if (!topic || !SHOPIFY_ORDER_PAYMENT_TOPICS.includes(topic as typeof SHOPIFY_ORDER_PAYMENT_TOPICS[number])) {
    console.log("[shopify-orders-payment] ignored unsupported topic");
    return { status: 200, body: "OK" };
  }

  const auth = await authenticateShopifyWebhook(req, tenantKey);
  if (!auth.ok) {
    console.log(
      "[shopify-orders-payment] auth failed (request received, signature not verified)",
      auth.result,
    );
    return auth.result;
  }

  const order = parseShopifyOrderPayload(req.rawBody);
  const orderContext = {
    customerId: auth.customerId,
    shopDomain: auth.shopDomain,
    topic,
    orderId: order.id,
  };
  console.log("[shopify-orders-payment] received", orderContext);

  const result = await handleShopifyOrderPaymentNotification(
    auth.customerId,
    order,
    topic,
  );
  await settleShopifyPurchasePoints(auth.customerId, auth.shopDomain, order, topic);
  await observeShopifyPurchaseDelivery(auth.customerId, auth.shopDomain, order, topic);

  if (localQuikrTraceEnabled()) await recordOrderObservation(auth.customerId, auth.shopDomain, order);

  const couponRedemption = result.redemption
    ? {
        discountCodeCount: result.redemption.discountCodes.length,
        matchedCouponCount: result.redemption.redeemedCount,
        alreadyRedeemedCount: result.redemption.items.filter((item) => item.matched && item.alreadyRedeemed).length,
      }
    : null;

  console.log("[shopify-orders-payment] handled", {
    ...orderContext,
    financialStatus: result.financialStatus,
    processed: result.processed,
    couponRedemption,
  });

  return { status: 200, body: "OK" };
}
