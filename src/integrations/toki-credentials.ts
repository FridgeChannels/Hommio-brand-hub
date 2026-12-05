import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { getSupabase } from "../clients/supabase.client.js";
import { vaultResolveSecret } from "../clients/vault.client.js";
import { exchangeTokiGrant, TokiRefreshRejected, type TokiGrant } from "./toki-program.js";

export async function resolveTokiSecret(customerId:number,ref:string):Promise<string> {
  if (ref === "HOMMIO_TOKI_KEY_" + customerId) return vaultResolveSecret(ref);
  if (ref !== "HOMMIO_TOKI_OAUTH_" + customerId) throw new Error("Reconnect Toki for this store.");
  const owner=randomUUID(), db=getSupabase();
  const params={p_customer:customerId,p_owner:owner};
  const deadline=Date.now()+9500;
  do {
    const {data,error}=await db.rpc("hommio_toki_access",{...params,p_grant:null});
    if (error) throw new Error("Reconnect Toki for this store.");
    if (data?.refreshToken) {
      const grant=data as TokiGrant;
      let next: TokiGrant;
      try {
        next = await exchangeTokiGrant(grant, {refreshToken:grant.refreshToken});
      } catch (error) {
        if (error instanceof TokiRefreshRejected) {
          const rejected = await db.rpc("hommio_toki_reject_refresh", params);
          if (rejected.error) throw new Error("Could not record the Toki authorization change.");
        }
        throw error;
      }
      const stored=await db.rpc("hommio_toki_access",{...params,p_grant:next});
      if (stored.error) throw new Error("Toki authorization changed during renewal.");
      return next.accessToken;
    }
    if (typeof data?.accessToken==="string") return data.accessToken;
    await delay(300);
  } while (Date.now()<deadline);
  throw new Error("Toki authorization is being renewed.");
}
