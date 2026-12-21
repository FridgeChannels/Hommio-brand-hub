import { setTimeout as delay } from "node:timers/promises";
import { verifyPublishedSources } from "./check-sources.js";

// Single independent process. Keep requests to the provider off the storefront read path.
while (true) {
  try {
    await verifyPublishedSources();
  } catch {
    console.warn("[klaviyo-source] Could not poll published banners");
  }
  await delay(60_000);
}
