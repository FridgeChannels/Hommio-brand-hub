import type { ServerResponse } from "node:http";
import { brandChannelCookie } from "./brand-channel.js";

type Provider = "shopify" | "klaviyo";

export function isProviderSetupReturn(provider: Provider, requested: unknown): boolean {
  if (typeof requested !== "string") return false;
  const [path, query] = requested.split("?", 2);
  const params = new URLSearchParams(query);
  if (path === "/onboarding") return params.get("step") === provider;
  return path === "/brand/settings/integrations/" + provider && params.get("setup") === "1";
}

export function redirectToProviderPage(res: ServerResponse, provider: Provider, setup: boolean, status: string): void {
  const query = new URLSearchParams();
  if (setup) query.set("setup", "1");
  query.set(provider + "_oauth", status);
  res.writeHead(302, { "Set-Cookie": brandChannelCookie("dtc"), Location: "/brand/settings/integrations/" + provider + "?" + query, "Cache-Control": "private, no-store" });
  res.end();
}
