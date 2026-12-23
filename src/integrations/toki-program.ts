import { createHash } from "node:crypto";
import { TOKI_API_ORIGIN, tokiHeaders, TokiCatalogShopError, type TokiConfig } from "./toki-client.js";

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
type Credentials = { clientId: string; clientSecret: string };
type GrantInput = { code: string; redirectUri: string; codeVerifier: string } | { refreshToken: string };
export type TokiGrant = Credentials & { accessToken: string; refreshToken: string; expiresAt: number };
export type TokiTier = { tier_id: string; name: string; sort_order: number | null; is_active: boolean; benefits: string[] };

export function redemptionUrl(input: unknown): string | null {
  if (input === null || input === "") return null;
  if (typeof input !== "string" || input.length > 2048) throw new Error("Enter a valid HTTPS rewards page.");
  const value = input.trim();
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("Enter a valid HTTPS rewards page."); }
  if (url.protocol !== "https:" || url.username || url.password || /[\s\\]/.test(value)) throw new Error("Enter a valid HTTPS rewards page.");
  return url.href;
}

export function tokiAuthorizeUrl(clientId: string, state: string, redirectUri: string, codeVerifier: string) {
  const url = new URL("/external/oauth/authorize", TOKI_API_ORIGIN);
  url.search = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirectUri,
    scope: "api:read api:write", state, code_challenge_method:"S256",
    code_challenge:createHash("sha256").update(codeVerifier).digest("base64url") }).toString();
  return url.href;
}

export class TokiRefreshRejected extends Error {}

export async function exchangeTokiGrant(client: Credentials, input: GrantInput, fetcher: Fetcher = fetch): Promise<TokiGrant> {
  const form = new URLSearchParams({ client_id: client.clientId, client_secret: client.clientSecret });
  if ("code" in input) {
    form.set("grant_type","authorization_code");
    form.set("code",input.code);
    form.set("redirect_uri",input.redirectUri);
    form.set("code_verifier",input.codeVerifier);
  } else {
    form.set("grant_type","refresh_token");
    form.set("refresh_token",input.refreshToken);
  }
  const response = await fetcher(TOKI_API_ORIGIN + "/external/oauth/token", { method:"POST", body:form,
    headers:{ Accept:"application/json" }, redirect:"error", cache:"no-store", signal:AbortSignal.timeout(8000) });
  if (!response.ok) {
    if ("refreshToken" in input && (response.status === 400 || response.status === 401)) {
      const failure = await response.json().catch(() => null) as {error?: string} | null;
      if (failure?.error === "invalid_grant" || failure?.error === "invalid_client") {
        throw new TokiRefreshRejected("Reconnect Toki to renew this store’s authorization.");
      }
    }
    throw new Error("Toki did not authorize this connection.");
  }
  const data = await response.json() as { access_token?:string; refresh_token?:string; expires_in?:number; scope?:string; token_type?:string };
  const refreshToken = data.refresh_token ?? ("refreshToken" in input ? input.refreshToken : null);
  if (typeof data.access_token !== "string" || !data.access_token || typeof refreshToken !== "string" || !refreshToken ||
      String(data.token_type).toLowerCase() !== "bearer" || typeof data.expires_in !== "number" || !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
    throw new Error("Toki returned an incomplete access grant.");
  }
  if (typeof data.scope === "string" && !["api:read","api:write"].every(scope=>data.scope!.split(/\s+/).includes(scope))) {
    throw new Error("Toki did not grant the requested read and write permissions.");
  }
  return { ...client, accessToken:data.access_token, refreshToken, expiresAt:Date.now()+data.expires_in*1000 };
}

export class TokiMutationRejected extends Error {
  constructor(readonly code:string) {
    super("Toki rejected the mutation: "+code);
    this.name="TokiMutationRejected";
  }
}
const definiteMutationErrors=new Set(["BAD_USER_INPUT","FORBIDDEN","NOT_FOUND","CONFLICT","UNAUTHENTICATED","GRAPHQL_VALIDATION_FAILED"]);

export async function tokiManage<T>(config:TokiConfig, shop:string, query:string, variables:Record<string,unknown>, fetcher:Fetcher = fetch):Promise<T> {
  const response = await fetcher(config.apiUrl+"/external/graphql",{ method:"POST",
    headers:{ ...tokiHeaders(config.apiKey),"X-Shop-Domain":shop }, body:JSON.stringify({query,variables}),
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Toki could not authorize this operation.");
  const result = await response.json() as {data?:T & {shop?:{domain?:string}};errors?:{extensions?:{code?:unknown}}[]};
  const returnedShop = result.data?.shop?.domain;
  if (typeof returnedShop === "string" && returnedShop.toLowerCase() !== shop.toLowerCase()) {
    throw new TokiCatalogShopError("Authorize Toki for the connected Shopify store.");
  }
  if (result.errors?.length && /^mutation\b/.test(query.trimStart()) &&
      (!result.data || Object.values(result.data).every(value=>value===null))) {
    const codes=result.errors.map(error=>error?.extensions?.code);
    if(codes.every(code=>typeof code==="string" && definiteMutationErrors.has(code))) {
      throw new TokiMutationRejected(codes[0] as string);
    }
  }
  if (!result.data || result.errors?.length) throw new Error("Toki did not return a complete result. Check integration permissions.");
  return result.data as T;
}

type Shop = { id:string; domain:string };
function verifiedShop(owner:Shop, shop:string) {
  if (!owner?.id || owner.domain?.toLowerCase() !== shop.toLowerCase()) {
    throw new TokiCatalogShopError("Authorize Toki for the connected Shopify store.");
  }
  return owner.id;
}

const directoryQuery = `query HommioMemberships($after:String) {
  shop { id domain }
  memberships(first:100, after:$after) {
    nodes { id name isActive orderNumber rewards { id message } }
    pageInfo { hasNextPage endCursor }
  }
}`;
type TierPage = { shop:Shop; memberships:{nodes:{id:string;name:string;isActive:boolean;orderNumber:number|null;rewards:{id:string;message:string}[]}[];
  pageInfo:{hasNextPage:boolean;endCursor:string|null}} };

export async function readMembershipDirectory(config:TokiConfig, shop:string, fetcher:Fetcher=fetch) {
  const tiers:TokiTier[] = [];
  const cursors = new Set<string>(), ids = new Set<string>();
  let after:string|null=null, shopId:string|null=null;
  for (;;) {
    const page:TierPage = await tokiManage(config,shop,directoryQuery,{after},fetcher);
    const owner=verifiedShop(page.shop,shop);
    if (shopId && owner!==shopId) throw new Error("Toki shop changed during sync.");
    shopId=owner;
    const {nodes,pageInfo}=page.memberships;
    if (typeof pageInfo?.hasNextPage !== "boolean" || !Array.isArray(nodes)) throw new Error("Incomplete membership directory.");
    for (const tier of nodes) {
      if (!tier.id || !tier.name || ids.has(tier.id) || typeof tier.isActive!=="boolean" || !Array.isArray(tier.rewards)) throw new Error("Invalid Toki membership.");
      ids.add(tier.id);
      tiers.push({tier_id:tier.id,name:tier.name,is_active:tier.isActive,sort_order:tier.orderNumber,
        benefits:tier.rewards.map(reward=>reward.message.trim()).filter(Boolean)});
    }
    if (!pageInfo.hasNextPage) return {shopId,tiers};
    after=pageInfo.endCursor;
    if (!after || cursors.has(after)) throw new Error("Invalid membership cursor.");
    cursors.add(after);
  }
}

export async function readMemberBenefits(config:TokiConfig,shop:string,id:string,fetcher:Fetcher=fetch) {
  const data=await tokiManage<{shop:Shop;user:{id:string;activeMembership:{id:string;name:string}|null};
    userMembershipPerks:{rewards:{id:string;label:string;tier:string}[]}}>(config,shop,`query HommioMemberBenefits($id:ID!) {
    shop { id domain } user(id:$id) { id activeMembership { id name } } userMembershipPerks(userId:$id) { rewards { id label tier } }
  }`,{id},fetcher);
  verifiedShop(data.shop,shop);
  if(data.user?.id!==id) throw new TokiCatalogShopError("Toki did not verify this store customer.");
  if(!Array.isArray(data.userMembershipPerks?.rewards)) throw new Error("Membership could not be verified.");
  return {tierId:data.user.activeMembership?.id??null,tier:data.user.activeMembership?.name??null,
    availableBenefits:data.userMembershipPerks.rewards.map(perk=>perk.label.trim()).filter(Boolean)};
}

export async function readShopperTier(config:TokiConfig,shop:string,shopper:string,fetcher:Fetcher=fetch) {
  const numericId=shopper.replace(/^gid:\/\/shopify\/Customer\//,"");
  if (!/^\d+$/.test(numericId)) throw new Error("Invalid Shopify customer.");
  const data=await tokiManage<{shop:Shop;user:{id:string;shopifyCustomerId:string;activeMembership:{id:string;name:string}|null}|null}>(
    config,shop,`query HommioAudienceMember($customer:String!) {
      shop { id domain } user(externalId:$customer,allShops:false) { id shopifyCustomerId activeMembership { id name } }
    }`,{customer:numericId},fetcher);
  verifiedShop(data.shop,shop);
  if(data.user===null) return null;
  if(!data.user?.id || String(data.user.shopifyCustomerId).replace(/^gid:\/\/shopify\/Customer\//,"")!==numericId) {
    throw new TokiCatalogShopError("Toki did not verify this store customer.");
  }
  return {id:data.user.id,tierId:data.user.activeMembership?.id??null,tier:data.user.activeMembership?.name??null};
}
