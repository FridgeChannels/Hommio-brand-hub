// Preload once in the Brand Hub server. Never start this from a consumer or a development server.
import { syncDueStorefronts } from "../services/storefront-sync.js";

async function poll() {
  try { await syncDueStorefronts(); }
  catch { console.error("Could not process Shopify domain checks"); }
  finally { setTimeout(poll, 15_000).unref(); }
}
void poll();
