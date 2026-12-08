import { env } from "../config/env.js";

export interface ShopifyGraphqlResponse<T> {
  data?: T;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
}

export class ShopifyAdminAuthorizationError extends Error {}

export async function shopifyGraphql<T>(
  shopDomain: string,
  accessToken: string,
  query: string,
  variables?: Record<string, unknown>,
  apiVersion?: string,
  requestPolicy?: Pick<RequestInit, "redirect" | "signal">,
): Promise<T> {
  const version = apiVersion ?? env.shopifyApiVersion;
  const url = `https://${shopDomain}/admin/api/${version}/graphql.json`;

  const res = await fetch(url, {
    ...requestPolicy,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": accessToken,
    },
    body: JSON.stringify({ query, variables }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new ShopifyAdminAuthorizationError(`Shopify GraphQL HTTP ${res.status}: ${await res.text()}`);
  }
  if (!res.ok) {
    throw new Error(`Shopify GraphQL HTTP ${res.status}: ${await res.text()}`);
  }

  const json = (await res.json()) as ShopifyGraphqlResponse<T>;

  if (json.errors?.length) {
    const message = `Shopify GraphQL errors: ${json.errors.map((e) => e.message).join(", ")}`;
    if (json.errors.some(error => error.extensions?.code === "ACCESS_DENIED")) {
      throw new ShopifyAdminAuthorizationError(message);
    }
    throw new Error(message);
  }

  if (!json.data) {
    throw new Error("Shopify GraphQL returned no data");
  }

  return json.data;
}
