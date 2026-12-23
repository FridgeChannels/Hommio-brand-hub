import { fillTokiRewards } from "../services/toki-rewards.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { disconnectTokiConnection, openConnections, rememberTokiReady } from "../brand-console/admin-connections.js";
import { vaultResolveSecret } from "../clients/vault.client.js";
import type { Workspace } from "../brand-console/workflows.js";
import { freshWorkspace } from "./brand-store.js";
import { probeToki, readTokiRedemptionCatalog, TOKI_API_ORIGIN, TokiCatalogAccessError, TokiCatalogShopError } from "../integrations/toki-client.js";
import { getSupabase } from "../clients/supabase.client.js";
import { AuthError } from "../lib/auth/errors.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { bindMembershipPremises, loadTokiStatus } from "./membership-premises.js";

async function connectionWorkspace(customerId: number, statusOnly: boolean): Promise<Workspace> {
  const workspace = await freshWorkspace(customerId, statusOnly ? loadTokiStatus : bindMembershipPremises);
  rememberTokiReady(workspace);
  return workspace;
}

export async function handleAdminConnectionsApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): Promise<boolean> {
  if (pathname !== "/api/admin/connections") return false;

  let customerId = 0;
  try {
    if (req.method === "POST") await assertRequestCanWriteConfig(req, res, "admin");
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    if (req.method === "GET") {
      const workspace = await connectionWorkspace(customerId, true);
      json(res, 200, openConnections(workspace));
      return true;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<Record<string, unknown>>(req,16_384);
      if (body.action === "disconnect-toki") {
        if (req.headers["sec-fetch-site"] === "cross-site" || req.headers["content-type"]?.split(";")[0] !== "application/json") {
          errorJson(res,403,"Use Brand Hub to disconnect Toki.");
          return true;
        }
        const workspace = await connectionWorkspace(customerId,true);
        const {error} = await getSupabase().rpc("hommio_disconnect_toki",{p_customer:customerId});
        if (error) errorJson(res,503,"Could not disconnect Toki. Try again.");
        else json(res,200,disconnectTokiConnection(workspace));
        return true;
      }
      const workspace = await connectionWorkspace(customerId,false);
      if (body.action === "check-toki") {
        if (!workspace.console.tokiConnected) {
          errorJson(res,409,"This brand has not activated Toki points.");
          return true;
        }
        const key = await vaultResolveSecret("HOMMIO_TOKI_KEY_"+customerId).catch(()=>null);
        if (!key) {
          json(res,200,{connected:true,health:"key_missing"});
          return true;
        }
        const config = {apiKey:key,apiUrl:TOKI_API_ORIGIN};
        const check = await probeToki(config).catch(()=>null);
        if (!check?.ok) {
          const health = check?.status===401 || check?.status===403 ? "key_rejected" : "unavailable";
          json(res,200,{connected:true,health});
          return true;
        }
        const shop = (await getShopifyConfigByCustomerId(customerId,{activeOnly:true}))?.shop_domain?.toLowerCase();
        if (!shop) {
          json(res,200,{connected:true,health:"shop_mismatch"});
          return true;
        }
        try {
          const {walletPublished,entries} = await readTokiRedemptionCatalog(config,shop);
          json(res,200,{connected:true,health:"available",walletPublished,rewardCount:entries.length});
        } catch (error) {
          const health = error instanceof TokiCatalogShopError ? "shop_mismatch" :
            error instanceof TokiCatalogAccessError ? "catalog_denied" : "unavailable";
          json(res,200,{connected:true,health});
        }
        return true;
      }
      if (body.action === "connect-toki") {
        const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
        if(!apiKey || !workspace.shopifyConnected) {
          errorJson(res,400,"Connect the Shopify store and enter a Toki merchant API key."); return true;
        }
        const shop = (await getShopifyConfigByCustomerId(customerId,{activeOnly:true}))?.shop_domain?.toLowerCase();
        if (!shop) {
          errorJson(res,409,"Connect the Shopify store before activating Toki.");
          return true;
        }
        const started = new Date().toISOString();
        const config = { apiKey, apiUrl:TOKI_API_ORIGIN };
        const [keyCheck, catalogCheck] = await Promise.allSettled([
          probeToki(config), readTokiRedemptionCatalog(config, shop),
        ]);
        if (catalogCheck.status === "rejected") {
          const reason = catalogCheck.reason;
          if (reason instanceof TokiCatalogShopError) errorJson(res,409,reason.message);
          else if (reason instanceof TokiCatalogAccessError) errorJson(res,403,"Toki did not authorize Manage API reads for this shop. Check the merchant key and shop permissions.");
          else errorJson(res,503,"Toki did not return a complete priced redemption directory. Try again.");
          return true;
        }
        if (keyCheck.status === "rejected" || !keyCheck.value.ok) {
          errorJson(res,422,"Toki could not verify merchant REST permissions for this key.");
          return true;
        }
        const { shopId, entries, storefrontUrl, walletPublished } = catalogCheck.value;
        const { error } = await getSupabase().rpc("hommio_activate_toki_catalog", {
          p_customer:customerId, p_key:apiKey, p_shop:shop, p_toki_shop_id:shopId, p_started:started,
          p_entries:entries, p_storefront_url:storefrontUrl, p_wallet_published:walletPublished,
        });
        if(error){
          errorJson(res,error.code==="55000"?409:503,error.code==="55000"?error.message:"Could not securely activate this loyalty program."); return true;
        }
        await fillTokiRewards(customerId,shop);
        workspace.console.tokiConnected=true;
        rememberTokiReady(workspace);
        json(res,200,{...openConnections(workspace),walletPublished,rewardCount:entries.length}); return true;
      }
      errorJson(res, 400, "Unknown action");
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
