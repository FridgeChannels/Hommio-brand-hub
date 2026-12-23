import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { deleteSecret, hasSecret, shopifyCustomerAccountClientSecretRef, storeSecret } from "../clients/secrets.client.js";
import { AuthError } from "../lib/auth/errors.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { clientIdPattern, customerSecretRef } from "../services/customer-sign-in.js";
import { brandChannels } from "./brand-channel.js";
import { errorJson, json, readJsonBody } from "./http.js";
import { registeredCustomerCallback } from "./registered-card.js";
import { requireCurrentCustomer } from "./tenant-context.js";

export async function handleCustomerSignIn(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Cache-Control","private, no-store");
  try {
    if (req.headers["sec-fetch-site"] === "cross-site" || req.headers["content-type"]?.split(";")[0] !== "application/json")
      return errorJson(res,403,"Same-origin JSON required.");
    const {customer} = await requireCurrentCustomer(req,res);
    if (customer.status !== 1 || !brandChannels(customer.product_line).includes("dtc"))
      return errorJson(res,403,"A DTC administrator is required.");
    const customerId = Number(customer.id);
    const body = await readJsonBody<Record<string,unknown>>(req,16_384).catch(()=>null);
    if (!body) return errorJson(res,400,"Invalid settings request.");
    const shop = await getShopifyConfigByCustomerId(customerId,{activeOnly:true});
    if (!shop?.customer_account_revision || shop.customer_account_revision !== body.revision ||
        shop.shop_domain !== body.shopDomain || !shop.access_token_ref || !await hasSecret(shop.access_token_ref))
      return errorJson(res,409,"Check your Shopify connection and reload the settings.");
    const db = getSupabase();
    const base = shopifyCustomerAccountClientSecretRef(customerId);
    const previous = shop.shopify_customer_account_client_secret_ref;
    const savedRef = customerSecretRef(shop);
    const existingSecret = async () => savedRef && await hasSecret(savedRef);

    if (req.method === "PUT") {
      const {clientType,clientId} = body;
      const secret = typeof body.clientSecret === "string" ? body.clientSecret.trim() : "";
      if (typeof clientId !== "string" || !clientIdPattern.test(clientId) ||
          (clientType !== "public" && clientType !== "confidential") || (clientType === "public" && secret))
        return errorJson(res,400,"Check the Customer Account client type and UUID.");
      let ref: string | null = null;
      if (clientType === "confidential") {
        if (secret) {
          ref = base+"_"+randomUUID();
          await storeSecret(ref,secret);
        } else {
          if (!savedRef || shop.shopify_customer_account_client_id !== clientId || !await hasSecret(savedRef))
            return errorJson(res,400,"Enter the secret for this confidential client.");
          ref = savedRef;
        }
      }
      const {data,error} = await db.from("customer_shopify_config").update({
        customer_account_type:clientType, shopify_customer_account_client_id:clientId,
        shopify_customer_account_client_secret_ref:ref, updated_at:new Date().toISOString(),
      }).eq("customer_id",customerId).eq("shop_domain",shop.shop_domain).eq("status","active")
        .eq("customer_account_revision",shop.customer_account_revision).select("customer_id").maybeSingle();
      if (error) throw error;
      if (!data) {
        if (secret && ref) await deleteSecret(ref);
        return errorJson(res,409,"Settings changed. Reload the page before saving.");
      }
      if (previous && previous !== ref && previous.startsWith(base+"_"))
        await deleteSecret(previous).catch(()=>undefined);
      return json(res,200,{saved:true});
    }

    const callback = registeredCustomerCallback();
    if (!callback || !clientIdPattern.test(shop.shopify_customer_account_client_id ?? "") ||
        ((shop.customer_account_type === "confidential" || previous) && !await existingSecret()))
      return errorJson(res,409,"Save valid Customer Account credentials and a public callback before testing.");
    const {data:sn,error} = await db.rpc("hommio_default_quikr_card",{p_customer:customerId,p_channel:"dtc"});
    if (error || !/^QTEST-[A-F0-9-]{36}$/.test(sn)) throw new Error("Test card unavailable");
    const ticket = randomBytes(32).toString("base64url");
    const issued = await db.from("hommio_device_oauth").insert({
      state_hash:createHash("sha256").update("setup:"+ticket).digest("hex"),
      browser_hash:randomBytes(32).toString("hex"),verifier:"",customer_id:customerId,sn,
      shop_domain:shop.shop_domain,setup_revision:shop.customer_account_revision,setup_callback_url:callback,
      expires_at:new Date(Date.now()+120_000).toISOString(),
    });
    if (issued.error) throw issued.error;
    const url = new URL("/api/consumer/cards/"+sn+"/connect",callback);
    url.searchParams.set("setup",ticket);
    return json(res,200,{url:url.href});
  } catch (err) {
    if (err instanceof AuthError) return errorJson(res,err.statusCode,err.message);
    return errorJson(res,500,"Customer sign-in settings are temporarily unavailable. Try again.");
  }
}
