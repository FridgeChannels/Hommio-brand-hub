type Provider = "shopify" | "klaviyo";

export function isProviderSetupReturn(provider: Provider, requested: unknown): boolean {
  if (typeof requested !== "string") return false;
  const [path, query] = requested.split("?", 2);
  const params = new URLSearchParams(query);
  if (path === "/onboarding") return params.get("step") === provider;
  return path === "/brand/settings/integrations/" + provider && params.get("setup") === "1";
}

export function providerReturnPage(provider: Provider, setup: boolean, status: string): string {
  const query = new URLSearchParams({channel: "dtc"});
  if (setup) query.set("setup", "1");
  query.set(provider + "_oauth", status);
  return "/brand/settings/integrations/" + provider + "?" + query;
}
