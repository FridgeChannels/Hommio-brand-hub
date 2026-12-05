/**
 * Klaviyo 客户端
 * Klaviyo 不是券中心，仅用于用户状态判断与营销触达（文档 §1、§8）
 */

import { KlaviyoRequestError } from "../klaviyo/segments-api.js";

const KLAVIYO_API_BASE = "https://a.klaviyo.com";

export interface KlaviyoProfile {
  id: string;
  email?: string;
}

export interface KlaviyoAccountInfo {
  id: string;
  name: string;
  email: string;
  website?: string;
}

interface KlaviyoAccountsResponse {
  data?: Array<{
    id: string;
    attributes?: {
      contact_information?: {
        website_url?: string;
        organization_name?: string;
        default_sender_name?: string;
        default_sender_email?: string;
      };
    };
  }>;
}

export async function fetchKlaviyoAccountInfo(
  accessToken: string,
  apiRevision = "2026-04-15",
): Promise<KlaviyoAccountInfo> {
  const res = await fetch(`${KLAVIYO_API_BASE}/api/accounts`, {
    redirect: "error", signal: AbortSignal.timeout(8_000),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      revision: apiRevision,
      accept: "application/json",
    },
  });

  const raw = await res.text();
  let data = {} as KlaviyoAccountsResponse;
  try {
    data = JSON.parse(raw) as KlaviyoAccountsResponse;
  } catch {
    // keep empty object
  }

  if (!res.ok) {
    throw KlaviyoRequestError.from(res);
  }

  const account = data.data?.[0];
  if (data.data?.length !== 1 || !account?.id) {
    throw new Error("Klaviyo Accounts API returned no account");
  }

  const contact = account.attributes?.contact_information;
  const name = contact?.organization_name?.trim() || contact?.default_sender_name?.trim() || "";
  const email = contact?.default_sender_email?.trim() || "";

  return {
    id: account.id,
    name,
    email,
    website: contact?.website_url,
  };
}

export async function getKlaviyoProfile(
  _customerId: string,
  _fcUserId: string,
): Promise<KlaviyoProfile | null> {
  // TODO: 对接 Klaviyo API，读取用户 winback 等状态
  return null;
}
