const origin = "https://a.klaviyo.com";

export interface KlaviyoAccess { accessToken: string; revision: string }
export interface SegmentSnapshot { segment_id: string; name: string; is_active: boolean; is_processing: boolean }

export class KlaviyoRequestError extends Error {
  static from(response: Response) {
    return new KlaviyoRequestError(response.status,retrySeconds(response.headers.get("Retry-After")));
  }
  constructor(readonly status: number, readonly retryAfterSeconds: number) {
    super("Klaviyo request failed (" + status + ")");
  }
}

function retrySeconds(value: string | null) {
  if (!value) return 60;
  const seconds = /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - Date.now()) / 1000;
  return Number.isFinite(seconds) ? Math.max(1, Math.ceil(seconds)) : 60;
}

interface Resource { type: string; id: string; attributes?: Record<string,unknown> }

async function* pages(access: KlaviyoAccess, first: URL, type: string, beforeRequest?: () => Promise<void>) {
  let next: URL | null = first;
  const seen = new Set<string>();
  while (next) {
    // A pagination link carries a merchant bearer token; only follow the same endpoint.
    if (next.origin !== origin || next.pathname.replace(/\/$/,"") !== first.pathname.replace(/\/$/,"")
      || next.username || next.password || next.hash || seen.has(next.href)) throw new Error("Invalid Klaviyo pagination");
    seen.add(next.href);
    await beforeRequest?.();
    const response = await fetch(next.href, {
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8_000),
      headers: { Authorization: "Bearer " + access.accessToken, revision: access.revision, accept: "application/vnd.api+json" },
    });
    if (!response.ok) throw KlaviyoRequestError.from(response);
    const page = await response.json() as {data?: Resource[]; links?: {next?: unknown}};
    if (!Array.isArray(page?.data) || !page.links || !Object.hasOwn(page.links, "next")) throw new Error("Incomplete Klaviyo page");
    for(const row of page.data) {
      if(row?.type !== type || typeof row.id !== "string" || !row.id) throw new Error("Invalid Klaviyo resource");
      yield row;
    }
    const link: unknown = page.links.next;
    if (link !== null && typeof link !== "string") throw new Error("Invalid Klaviyo pagination");
    next = link === null ? null : new URL(link as string,first);
  }
}

export async function fetchKlaviyoSegments(access: KlaviyoAccess): Promise<SegmentSnapshot[]> {
  const url = new URL("/api/segments",origin);
  url.searchParams.set("fields[segment]","name,is_active,is_processing");
  const rows = new Map<string,SegmentSnapshot>();
  for await(const {id,attributes} of pages(access,url,"segment")) {
    if (typeof attributes?.name !== "string" || !attributes.name || typeof attributes.is_active !== "boolean"
      || typeof attributes.is_processing !== "boolean" || id === "fc:all") throw new Error("Invalid Klaviyo segment");
    rows.set(id,{segment_id:id,name:attributes.name,is_active:attributes.is_active,is_processing:attributes.is_processing});
  }
  return [...rows.values()];
}

export async function fetchShopperSegments(access: KlaviyoAccess, authenticatedEmail: string, mappedId?: string,
  beforeRelationRequest?: () => Promise<void>): Promise<{profileId: string; segments: string[]} | null> {
  const email = authenticatedEmail.trim().toLowerCase();
  if (!email) return null;
  let profileId = mappedId;
  if (!profileId) {
    const url = new URL("/api/profiles",origin);
    url.searchParams.set("fields[profile]","email");
    url.searchParams.set("filter","equals(email," + JSON.stringify(email) + ")");
    for await(const profile of pages(access,url,"profile")) {
      if (profileId || typeof profile.attributes?.email !== "string" || profile.attributes.email.toLowerCase() !== email) return null;
      profileId = profile.id;
    }
  }
  if (!profileId) return null;
  const url = new URL("/api/profiles/" + encodeURIComponent(profileId) + "/relationships/segments",origin);
  const segments = new Set<string>();
  try {
    for await(const row of pages(access,url,"segment",beforeRelationRequest)) segments.add(row.id);
  } catch(error) {
    // A merged/deleted Klaviyo profile can invalidate a previously verified ID.
    if (mappedId && error instanceof KlaviyoRequestError && error.status === 404) {
      return fetchShopperSegments(access,email,undefined,beforeRelationRequest);
    }
    throw error;
  }
  return {profileId,segments:[...segments]};
}
