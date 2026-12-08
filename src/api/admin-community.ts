import type { IncomingMessage, ServerResponse } from "node:http";
import {
  applyCommunityCommand,
  openCommunity,
  type CommunityCommand,
  type CommunityMode,
  type CommunitySource,
} from "../brand-console/admin-community.js";
import type { Channel } from "../hommio/brand-console.js";
import { discoveryCriteria, discoveryPromptVersion, platformSources } from "../hommio/community-discovery.js";
import { AuthError } from "../lib/auth/errors.js";
import { getSupabase } from "../clients/supabase.client.js";
import { loadCommunity } from "./brand-store.js";
import { saveCommunityState } from "../repositories/hommio-brand.repo.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

function sourcesOf(value: unknown): CommunitySource[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is CommunitySource =>
    item === "instagram" || item === "x" || item === "product_review" || item === "amazon_review");
}

function tagsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function commandFrom(body: Record<string, unknown>): CommunityCommand | null {
  const channel = channelOf(body.channel);
  if (body.action === "set-sync") return { action: "set-sync", channel, sync: body.sync === true };
  if (body.action === "set-mode" && (body.mode === "default" || body.mode === "custom")) {
    return { action: "set-mode", channel, mode: body.mode as CommunityMode };
  }
  if (body.action === "set-sources") return { action: "set-sources", channel, sources: sourcesOf(body.sources) };
  if (body.action === "set-tags") return { action: "set-tags", channel, tags: tagsOf(body.tags) };
  return null;
}

function catalogTags(customerId: number, channel: Channel) {
  return getSupabase().from("hommio_product").select("tags").eq("customer_id", customerId).eq("channel", channel);
}

function distinctTags(rows: { tags: unknown }[] | null): string[] {
  return [...new Set((rows ?? []).flatMap(row => tagsOf(row.tags).map(tag => tag.trim()).filter(Boolean)))].sort();
}

const communityPostFields = "id, title, author, body, source, source_url, rating, image_url, posted_at, product_id, product_title, product_url, product_image";
const communityAuthorFields = ", author_display_name, author_avatar_url";
const librarySources: Record<string, string> = { ...platformSources, "Product review": "product_review" };
const libraryBatchSize = 400;
const libraryPageSize = 25;
const localCaptureDate = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"});

type LibraryRead<T> = { data: T[] | null; error: {code?: string} | null };

async function libraryRows<T>(read: (from: number, to: number) => PromiseLike<LibraryRead<T>>): Promise<LibraryRead<T>> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += libraryBatchSize) {
    const {data, error} = await read(offset, offset + libraryBatchSize - 1);
    if (error || !data) return {data:null,error};
    rows.push(...data);
    if (data.length < libraryBatchSize) return {data:rows,error:null};
  }
}

async function readDiscoveryLibrary(customerId: number, res: ServerResponse, query: URLSearchParams) {
  const db = getSupabase();
  const setting = db.from("hommio_community_setting").select("enabled")
    .eq("customer_id",customerId).eq("channel","dtc").maybeSingle();
  const visible = () => db.from("hommio_visible_community_post");
  const [access, visibleRows, associations, runs] = await Promise.all([
    setting,
    libraryRows<{id:string;source:string;posted_at:string|null}>((from,to) => visible().select("id,source,posted_at")
      .eq("customer_id",customerId).eq("channel","dtc").order("id").range(from,to)),
    libraryRows<{id:string;discovery_run_id:string}>((from,to) => db.from("hommio_community_post").select("id,discovery_run_id")
      .eq("customer_id",customerId).eq("channel","dtc").not("discovery_run_id","is",null).order("id").range(from,to)),
    libraryRows<{id:string;scheduled_on?:string|null;finished_at:string|null}>(async (from,to) => {
      const read = <Fields extends string>(fields:Fields) => db.from("hommio_community_discovery_run").select(fields)
        .eq("customer_id",customerId).eq("channel","dtc").eq("status","completed").order("id").range(from,to);
      const result = await read("id,scheduled_on,finished_at");
      return result.error?.code === "42703" ? read("id,finished_at") : result;
    }),
  ]);
  if (access.error) return errorJson(res,503,"Could not read Community from the database.");
  if (!access.data?.enabled) return json(res,200,{channel:"dtc",enabled:false,posts:[]});
  if (!visibleRows.data || !associations.data || !runs.data) {
    return errorJson(res,503,"Could not read the content sync history.");
  }

  const visiblePosts = visibleRows.data;
  const grouped = new Map<string, typeof visiblePosts>();
  const runDates = new Map<string,string>();
  for (const run of runs.data) {
    const date = run.scheduled_on || (run.finished_at ? localCaptureDate.format(new Date(run.finished_at)) : "");
    if (!date) continue;
    runDates.set(run.id,date);
    grouped.set(date,[]);
  }
  const postRuns = new Map(associations.data.map(post => [post.id,post.discovery_run_id]));
  const requestedPlatform = query.get("platform") || "";
  const platform = Object.hasOwn(librarySources,requestedPlatform) ? requestedPlatform : "";
  const availablePlatforms = Object.keys(librarySources).filter(name => name !== "Product review" ||
    platform === name || visiblePosts.some(post => post.source === librarySources[name]));
  for (const post of visiblePosts) {
    if (platform && post.source !== librarySources[platform]) continue;
    const date = runDates.get(postRuns.get(post.id) ?? "") ?? "unknown";
    if (!grouped.has(date)) grouped.set(date,[]);
    grouped.get(date)!.push(post);
  }
  const days = [...grouped].map(([date,posts]) => ({date,count:posts.length}))
    .sort((a,b) => (a.date === "unknown" ? 1 : b.date === "unknown" ? -1 : b.date.localeCompare(a.date)));
  const requestedDay = query.get("date") || "";
  const detail = query.get("detail");
  const linkedDay = detail ? [...grouped].find(([,posts]) => posts.some(post=>post.id === detail))?.[0] : undefined;
  const day = grouped.has(requestedDay) ? requestedDay :
    (linkedDay || days.find(item=>item.count > 0)?.date || days[0]?.date || "");
  const posts = grouped.get(day) || [];
  posts.sort((a,b) => (b.posted_at || "").localeCompare(a.posted_at || "") || a.id.localeCompare(b.id));
  const count = posts.length;
  const pageCount = Math.max(1,Math.ceil(count/libraryPageSize));
  const linkedPage = detail ? Math.floor(posts.findIndex(post=>post.id===detail)/libraryPageSize)+1 : 1;
  const requestedPage = Number(query.get("page") || linkedPage);
  const page = Math.min(pageCount,Number.isSafeInteger(requestedPage) ? Math.max(1,requestedPage) : 1);
  const ids = posts.slice((page-1)*libraryPageSize,page*libraryPageSize).map(post=>post.id);
  const library = {days,day,platform,platforms:availablePlatforms,count,total:days.reduce((sum,item)=>sum+item.count,0),page,pageCount};
  if (!ids.length) return json(res,200,{channel:"dtc",enabled:true,library,posts:[]});

  const readDetails = (fields:string) => visible().select(fields)
    .eq("customer_id",customerId).eq("channel","dtc").in("id",ids)
    .order("posted_at",{ascending:false,nullsFirst:false}).order("id");
  const detailed = await readDetails(communityPostFields+communityAuthorFields);
  const detailResult = detailed.error?.code === "42703" ? await readDetails(communityPostFields) : detailed;
  if (detailResult.error) return errorJson(res,503,"Could not read the posts for this sync date.");
  json(res,200,{channel:"dtc",enabled:true,library,posts:detailResult.data ?? []});
}

async function readLiveCommunity(customerId: number, channel: Channel, res: ServerResponse, scope: string | null) {
  const db = getSupabase();
  const discoveryOnly = channel === "dtc" && scope === "discovery";
  const settingFields = discoveryOnly ? "enabled" : "enabled, sync_enabled, mode, sources, tags";
  const readDiscovery = channel === "dtc";
  const discoveryFields = settingFields + ", discovery_criteria, discovery_revision";
  const readSetting = (fields: string) => db.from("hommio_community_setting").select(fields)
    .eq("customer_id", customerId).eq("channel", channel).maybeSingle();
  const readPosts = (fields: string) => db.from("hommio_visible_community_post").select(fields)
    .eq("customer_id", customerId).eq("channel", channel)
    .order("posted_at", { ascending: false, nullsFirst: false }).order("id").limit(100);
  const [current, posts, catalog] = await Promise.all([
    readSetting(readDiscovery ? discoveryFields + ", discovery_next" : settingFields),
    discoveryOnly ? null : readPosts(channel === "dtc" ? communityPostFields + communityAuthorFields : communityPostFields),
    channel === "dtc" && !discoveryOnly ? catalogTags(customerId, channel) : null,
  ]);
  const beforeMigration = readDiscovery && current.error?.code === "42703";
  const [setting, feed] = await Promise.all([
    beforeMigration ? readSetting(discoveryFields).then(previous =>
      previous.error?.code === "42703" ? readSetting(settingFields) : previous) : current,
    channel === "dtc" && posts?.error?.code === "42703" ? readPosts(communityPostFields) : posts,
  ]);
  if (setting.error || feed?.error || catalog?.error) {
    errorJson(res, 503, "Could not read Community from the database.");
    return;
  }
  const saved = setting.data as {
    enabled: boolean; sync_enabled: boolean; mode: string; sources: string[]; tags: string[];
    discovery_criteria?: ReturnType<typeof discoveryCriteria>; discovery_revision?: number;
    discovery_next?: {criteria: ReturnType<typeof discoveryCriteria>; effectiveOn: string; revision: number} | null;
  } | null;
  json(res, 200, {
    channel,
    enabled: saved?.enabled === true,
    sync: saved?.sync_enabled === true,
    mode: saved?.mode ?? null,
    sources: saved?.sources ?? [],
    tags: saved?.tags ?? [],
    availableTags: saved?.enabled ? distinctTags(catalog?.data ?? null) : [],
    discovery: saved?.enabled && saved.discovery_criteria ? {
      criteria: saved.discovery_criteria,
      revision: saved.discovery_revision,
      nextRules: saved.discovery_next ?? null,
    } : null,
    posts: saved?.enabled ? feed?.data ?? [] : [],
  });
}

async function saveDiscovery(res: ServerResponse, customerId: number, channel: Channel, body: Record<string, unknown>) {
  if (channel !== "dtc") return errorJson(res, 400, "Social Discovery is available for DTC.");
  const criteria = discoveryCriteria(body.criteria);
  const missing = [];
  if (!criteria.platforms.length) missing.push("Select at least one platform.");
  if (!criteria.keywords.length && !criteria.hashtags.length && !criteria.accounts.length) {
    missing.push("Enter at least one keyword, hashtag or account.");
  }
  if (missing.length) return errorJson(res, 400, missing.join(" "));
  const revision = body.revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0 || revision > 2147483647) {
    return errorJson(res, 400, "Refresh Discovery to load the current settings.");
  }
  const schedule = body.action === "save-next-discovery";
  const nextRevision = body.nextRevision ?? null;
  if (schedule && nextRevision !== null && (typeof nextRevision !== "number" ||
      !Number.isInteger(nextRevision) || nextRevision < 1 || nextRevision > 2147483647)) {
    return errorJson(res, 400, "Refresh Discovery to load the scheduled rules.");
  }
  const parameters = { p_customer: customerId, p_criteria: criteria, p_revision: revision };
  const db = getSupabase();
  const { data, error } = await (schedule ?
    db.rpc("hommio_save_next_community_discovery", { ...parameters, p_next_revision: nextRevision }) :
    db.rpc("hommio_save_community_discovery", { ...parameters, p_start: false, p_prompt_version: discoveryPromptVersion }));
  if (error || !data) return errorJson(res, 503, "Discovery settings are unavailable.");
  if (data.error === "authorization") return errorJson(res, 403, "Community requires written authorization.");
  if (data.error === "revision") return errorJson(res, 409, "Another session changed Discovery settings. Refresh before saving again.");
  if (data.error === "running") return errorJson(res, 409, "A sync is running. Use Update rules for tomorrow.");
  if (data.error === "scheduled") return errorJson(res, 409, "Future rules are already scheduled. Use Update scheduled rules.");
  if (data.error === "no_daily_run") return errorJson(res, 409, "The sync has changed. Refresh Discovery to review the current rules.");
  if (data.error) return errorJson(res, 400, "Check the platforms and search criteria before saving.");
  json(res, 200, { discovery: { criteria: data.criteria, revision: data.revision, nextRules: data.nextRules ?? null } });
}

async function saveLiveCollection(req: IncomingMessage, res: ServerResponse, customerId: number, channel: Channel) {
  const body = await readJsonBody<Record<string, unknown>>(req, 16_384);
  if (body.action === "save-discovery" || body.action === "save-next-discovery") {
    return saveDiscovery(res, customerId, channel, body);
  }
  let patch;
  if (body.action === "set-sync" && typeof body.sync === "boolean") {
    patch = { sync_enabled: body.sync };
  } else if (channel === "dtc" && body.action === "set-mode" && (body.mode === "default" || body.mode === "custom")) {
    patch = body.mode === "default" ? { mode: body.mode, sources: [], tags: [] } : { mode: body.mode };
  } else if (channel === "dtc" && body.action === "set-custom") {
    const sources = sourcesOf(body.sources);
    const tags = tagsOf(body.tags);
    if (!Array.isArray(body.sources) || !Array.isArray(body.tags) || !sources.length || !tags.length ||
        sources.length !== body.sources.length || tags.length !== body.tags.length || sources.includes("amazon_review")) {
      return errorJson(res, 400, "Choose valid DTC sources and product tags.");
    }
    const catalog = await catalogTags(customerId, channel);
    if (catalog.error) return errorJson(res, 503, "Could not validate product tags.");
    const allowed = new Set(distinctTags(catalog.data));
    if (tags.some(tag => !allowed.has(tag))) return errorJson(res, 400, "Choose tags from your product catalog.");
    patch = { sources: [...new Set(sources)], tags: [...new Set(tags)] };
  } else {
    return errorJson(res, 400, "Collection action unavailable for this channel.");
  }

  // Update only changed columns and recheck authorization at the point of writing.
  const update = getSupabase().from("hommio_community_setting").update(patch)
    .eq("customer_id", customerId).eq("channel", channel).eq("enabled", true);
  const { data, error } = await (body.action === "set-custom" ? update.eq("mode", "custom") : update)
    .select("sync_enabled, mode, sources, tags").maybeSingle();
  if (error) return errorJson(res, 503, "Could not save Community settings.");
  if (!data) return errorJson(res, 409, "Community authorization or collection mode changed. Refresh to review the current settings.");
  json(res, 200, { sync: data.sync_enabled, mode: data.mode, sources: data.sources, tags: data.tags });
}

export async function handleAdminCommunityApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (pathname !== "/api/admin/community") return false;
  const live = url.searchParams.get("view") === "live";
  const statusView = url.searchParams.get("view") === "discovery-status";
  if (live || statusView) res.setHeader("Cache-Control", "private, no-store");

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  if (req.method === "POST" && !statusView) {
    try {
      await assertRequestCanWriteConfig(req, res);
    } catch (error) {
      errorJson(res, 403, toErrorMessage(error, "Cannot change Community settings."));
      return true;
    }
  }

  try {
    if (statusView) {
      if (req.method !== "GET") errorJson(res, 405, "Method not allowed");
      else if (channelOf(url.searchParams.get("channel")) !== "dtc") errorJson(res, 400, "Daily Discovery is available for DTC.");
      else {
        const { data, error } = await getSupabase().rpc("hommio_community_daily_status", { p_customer: customerId });
        if (error) errorJson(res, 503, "Could not read the Discovery sync status.");
        else json(res, 200, { syncStatus: data });
      }
      return true;
    }
    if (live) {
      const channel = channelOf(url.searchParams.get("channel"));
      if (req.method === "GET") {
        const scope = url.searchParams.get("scope");
        if (channel === "dtc" && scope === "library") await readDiscoveryLibrary(customerId,res,url.searchParams);
        else await readLiveCommunity(customerId,channel,res,scope);
      }
      else if (req.method === "POST") await saveLiveCollection(req, res, customerId, channel);
      else errorJson(res, 405, "Method not allowed");
      return true;
    }
    const session = await loadCommunity(customerId);
    if (req.method === "GET") {
      json(res, 200, openCommunity(session.workspace, session.state, channelOf(url.searchParams.get("channel"))));
      return true;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const command = commandFrom(body);
      if (!command) {
        errorJson(res, 400, "Unknown action");
        return true;
      }
      const state = applyCommunityCommand(session.workspace, session.state, command);
      await saveCommunityState(customerId, state);
      json(res, 200, openCommunity(session.workspace, state, channelOf(body.channel)));
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
