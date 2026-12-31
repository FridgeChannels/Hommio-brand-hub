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
import workspaceTime from "../lib/workspace-time.cjs";
import { getSupabase } from "../clients/supabase.client.js";
import { communityAgreement } from "./community-agreement.js";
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
const localCaptureDate = new Intl.DateTimeFormat("sv-SE", {timeZone:workspaceTime.zone,year:"numeric",month:"2-digit",day:"2-digit"});
const discoverySchemaRetryMs = 60_000;
const discoverySchema = new WeakMap<ReturnType<typeof getSupabase>, {
  statusFunctionMissingUntil: number;
  startedAtMissingUntil: number;
}>();

type LibraryRead<T> = { data: T[] | null; error: {code?: string} | null };
type LibraryRun = {id:string; scheduled_on?:string|null; status:string; finished_at:string|null; lease_until:string|null};

async function libraryRows<T>(read: (from: number, to: number) => PromiseLike<LibraryRead<T>>): Promise<LibraryRead<T>> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += libraryBatchSize) {
    const {data, error} = await read(offset, offset + libraryBatchSize - 1);
    if (error || !data) return {data:null,error};
    rows.push(...data);
    if (data.length < libraryBatchSize) return {data:rows,error:null};
  }
}

function libraryDate(value: string | null) {
  if (value === "unknown") return value;
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value ? value : null;
}

function libraryRunCriteria(value: unknown) {
  if (value == null) return null;
  try {
    const criteria = discoveryCriteria(value);
    return criteria.platforms.length && (criteria.keywords.length || criteria.hashtags.length || criteria.accounts.length)
      ? criteria : null;
  } catch { return null; }
}

// Hommio Community Data Sync runs at 09:00 Asia/Shanghai (01:00 UTC).
// The worker skips a completed brand day in America/New_York, even for a zero-result run.
function discoveryWindow(now: Date, completedDay?: string) {
  const next = new Date(now);
  next.setUTCHours(1, 0, 0, 0);
  if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
  const skippedCompletedDay = completedDay === workspaceTime.day(next);
  if (skippedCompletedDay) next.setUTCDate(next.getUTCDate() + 1);
  return { nextWindowAt: next.toISOString(), skippedCompletedDay };
}

function recordedRunStatus(run: LibraryRun, now: Date) {
  const expired = run.status === "running" && run.lease_until && Date.parse(run.lease_until) <= now.getTime();
  return {
    status:run.status === "superseded" || expired ? "interrupted" : run.status,
    finishedAt:expired ? run.lease_until : run.finished_at,
  };
}


// Older databases still support reading Community before the switch migration.
async function communitySetting(customerId: number, channel: Channel, fields: string) {
  const read = (columns: string) => getSupabase().from("hommio_community_setting").select(columns)
    .eq("customer_id",customerId).eq("channel",channel).maybeSingle()
    .overrideTypes<{enabled:boolean; brand_disabled?:boolean; discovery_criteria?:unknown} & Record<string,unknown>,{merge:false}>();
  const result = await read(fields + ", brand_disabled");
  return result.error?.code === "42703" ? read(fields) : result;
}

async function readDiscoveryLibrary(customerId: number, res: ServerResponse, query: URLSearchParams) {
  const db = getSupabase();
  const setting = communitySetting(customerId,"dtc","enabled, discovery_criteria");
  const visible = () => db.from("hommio_visible_community_post");
  const runTable = () => db.from("hommio_community_discovery_run");
  const now = new Date();
  const today = localCaptureDate.format(now);
  const detail = query.get("detail");
  const requestedDate = libraryDate(query.get("date"));
  const target = requestedDate === "unknown" ? requestedDate :
    requestedDate ? (requestedDate <= today ? requestedDate : today) : (detail ? null : today);
  const snapshotRead = () => runTable().select("id,criteria").eq("customer_id",customerId).eq("channel","dtc");
  const readSnapshotsOn = (date: string) => {
    const start = workspaceTime.startOfDay(date);
    const end = workspaceTime.startOfDay(workspaceTime.addDays(date, 1));
    return snapshotRead().or(`scheduled_on.eq.${date},and(scheduled_on.is.null,status.eq.completed,finished_at.gte.${start},finished_at.lt.${end})`);
  };
  const [access, visibleRows, associations, runs, daySnapshots] = await Promise.all([
    setting,
    libraryRows<{id:string;source:string;posted_at:string|null}>((from,to) => visible().select("id,source,posted_at")
      .eq("customer_id",customerId).eq("channel","dtc").order("id").range(from,to)),
    libraryRows<{id:string;discovery_run_id:string;published_at:string|null}>((from,to) => db.from("hommio_community_post").select("id,discovery_run_id,published_at")
      .eq("customer_id",customerId).eq("channel","dtc").not("discovery_run_id","is",null).order("id").range(from,to)),
    libraryRows<LibraryRun>(async (from,to) => {
      const read = <Fields extends string>(fields:Fields) => runTable().select(fields)
        .eq("customer_id",customerId).eq("channel","dtc").order("id").range(from,to);
      const result = await read("id,scheduled_on,status,finished_at,lease_until");
      return result.error?.code === "42703" ? read("id,status,finished_at,lease_until").eq("status","completed") : result;
    }),
    target && target !== "unknown" ? readSnapshotsOn(target) : null,
  ]);
  if (access.error) return errorJson(res,503,"Couldn’t load Community content. Try again.");
  if (!access.data?.enabled) return json(res,200,{channel:"dtc",enabled:false,brandDisabled:access.data?.brand_disabled === true,posts:[]});
  if (!visibleRows.data || !associations.data || !runs.data) {
    return errorJson(res,503,"Couldn’t load the content sync history. Try again.");
  }

  const visiblePosts = visibleRows.data;
  const grouped = new Map<string, typeof visiblePosts>();
  const runDates = new Map<string,string>();
  const runsByDate = new Map<string,LibraryRun[]>();
  for (const run of runs.data) {
    const date = run.scheduled_on || (run.status === "completed" && run.finished_at ? localCaptureDate.format(new Date(run.finished_at)) : "");
    if (!date) continue;
    runDates.set(run.id,date);
    if (!runsByDate.has(date)) {
      runsByDate.set(date,[]);
      grouped.set(date,[]);
    }
    runsByDate.get(date)!.push(run);
  }
  const postRuns = new Map(associations.data.map(post => [post.id,post]));
  for (const post of visiblePosts) {
    const date = runDates.get(postRuns.get(post.id)?.discovery_run_id ?? "") ?? "unknown";
    if (!grouped.has(date)) grouped.set(date,[]);
    grouped.get(date)!.push(post);
  }
  const linkedDay = !target && detail ? [...grouped].find(([,posts]) => posts.some(post=>post.id === detail))?.[0] : undefined;
  const day = target ?? linkedDay ?? today;
  const selectedRuns = (runsByDate.get(day) ?? []).sort((a,b) =>
    Number(b.status === "running") - Number(a.status === "running") ||
    (b.finished_at || "").localeCompare(a.finished_at || "") || a.id.localeCompare(b.id));
  const snapshotResult = daySnapshots?.data ? daySnapshots :
    selectedRuns.length ? await snapshotRead().in("id",selectedRuns.map(run => run.id)) : null;
  const snapshots = new Map((snapshotResult?.data ?? []).map(run => [run.id,libraryRunCriteria(run.criteria)]));
  const dayPosts = grouped.get(day) ?? [];
  const availablePlatforms = day === "unknown" ? Object.keys(librarySources).filter(name =>
    dayPosts.some(post => post.source === librarySources[name])) :
    [...new Set(selectedRuns.flatMap(run => snapshots.get(run.id)?.platforms ?? []))];
  const requestedPlatform = query.get("platform") || "";
  const platform = availablePlatforms.includes(requestedPlatform) ? requestedPlatform : "";
  const matching = (post: typeof visiblePosts[number]) => !platform || post.source === librarySources[platform];
  const days = [...grouped].map(([date,posts]) => ({date,count:posts.filter(matching).length}))
    .filter(item => item.date !== "unknown" || item.count)
    .sort((a,b) => (a.date === "unknown" ? 1 : b.date === "unknown" ? -1 : b.date.localeCompare(a.date)));
  const posts = dayPosts.filter(matching);
  const orderingTime = (post: typeof visiblePosts[number]) => postRuns.get(post.id)?.published_at || post.posted_at || "";
  posts.sort((a,b) => orderingTime(b).localeCompare(orderingTime(a)) || a.id.localeCompare(b.id));
  const count = posts.length;
  const pageCount = Math.max(1,Math.ceil(count/libraryPageSize));
  const linkedPage = detail ? Math.floor(posts.findIndex(post=>post.id===detail)/libraryPageSize)+1 : 1;
  const requestedPage = Number(query.get("page") || linkedPage);
  const page = Math.min(pageCount,Number.isSafeInteger(requestedPage) ? Math.max(1,requestedPage) : 1);
  const ids = posts.slice((page-1)*libraryPageSize,page*libraryPageSize).map(post=>post.id);
  async function readPostDetails() {
    if (!ids.length) return {data:[],error:null};
    const read = (fields: string) => visible().select(fields)
      .eq("customer_id",customerId).eq("channel","dtc").in("id",ids)
      .overrideTypes<Array<{id:string} & Record<string,unknown>>, {merge:false}>();
    const result = await read(communityPostFields+communityAuthorFields);
    return result.error?.code === "42703" ? read(communityPostFields) : result;
  }
  const detailResult = await readPostDetails();
  if (detailResult.error) return errorJson(res,503,"Couldn’t load posts for this sync date. Try again.");
  const details = new Map((detailResult.data ?? []).map(post => [post.id, post]));
  const runSummaries = selectedRuns.map(run => ({
    ...recordedRunStatus(run,now), criteria:snapshots.get(run.id) ?? null,
  }));
  const completedDay = runs.data.find(run => run.scheduled_on === today && run.status === "completed")?.scheduled_on;
  const configured = !!libraryRunCriteria(access.data.discovery_criteria);
  const library = {
    configured, ...(configured ? discoveryWindow(now, completedDay ?? undefined) : {}),
    days,today,day,platform,platforms:availablePlatforms,count,total:days.reduce((sum,item)=>sum+item.count,0),
    page,pageCount,runs:runSummaries};
  json(res,200,{channel:"dtc",enabled:true,library,posts:ids.flatMap(id => details.get(id) ?? [])});
}

async function readLiveCommunity(customerId: number, channel: Channel, res: ServerResponse, scope: string | null) {
  const db = getSupabase();
  const discoveryOnly = channel === "dtc" && scope === "discovery";
  const settingFields = discoveryOnly ? "enabled" : "enabled, sync_enabled, mode, sources, tags";
  const readDiscovery = channel === "dtc";
  const discoveryFields = settingFields + ", discovery_criteria, discovery_revision";
  const readSetting = (fields: string) => communitySetting(customerId,channel,fields);
  const readPosts = (fields: string) => db.from("hommio_visible_community_post").select(fields)
    .eq("customer_id", customerId).eq("channel", channel)
    .order("posted_at", { ascending: false, nullsFirst: false }).order("id").limit(100);
  const amazonLibrary = () => libraryRows(async (from,to) => {
    const result = await db.from("hommio_amazon_review_library")
      .select(communityPostFields + ", amazon_hidden").eq("customer_id", customerId).eq("channel", "amazon")
      .order("posted_at", { ascending: false, nullsFirst: false }).order("id").range(from,to);
    return result.status === 404 ? {data:null,error:{code:"42P01"}} : result;
  });
  const [current, posts, catalog] = await Promise.all([
    readSetting(readDiscovery ? discoveryFields + ", discovery_next" : settingFields),
    discoveryOnly ? null : channel === "amazon" ? amazonLibrary() : readPosts(communityPostFields + communityAuthorFields),
    channel === "dtc" && !discoveryOnly ? catalogTags(customerId, channel) : null,
  ]);
  const beforeMigration = readDiscovery && current.error?.code === "42703";
  const [setting, feed] = await Promise.all([
    beforeMigration ? readSetting(discoveryFields).then(previous =>
      previous.error?.code === "42703" ? readSetting(settingFields) : previous) : current,
    posts?.error && (posts.error.code === "42703" || (channel === "amazon" &&
      ["42P01", "PGRST205", "PGRST204"].includes(posts.error.code ?? ""))) ? readPosts(communityPostFields) : posts,
  ]);
  if (setting.error || feed?.error || catalog?.error) {
    errorJson(res, 503, "Couldn’t load Community content. Try again.");
    return;
  }
  const saved = setting.data as {
    enabled: boolean; brand_disabled?: boolean; sync_enabled: boolean; mode: string; sources: string[]; tags: string[];
    discovery_criteria?: ReturnType<typeof discoveryCriteria>; discovery_revision?: number;
    discovery_next?: {criteria: ReturnType<typeof discoveryCriteria>; effectiveOn: string; revision: number} | null;
  } | null;
  json(res, 200, {
    channel,
    enabled: saved?.enabled === true,
    ...(channel === "amazon" && {reviewVisibility: !posts?.error}),
    brandDisabled: saved?.brand_disabled === true && !saved.enabled,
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
  if (data.error === "authorization") return errorJson(res, 403, "Activate Community before saving discovery rules.");
  if (data.error === "revision") return errorJson(res, 409, "Another session changed Discovery settings. Refresh before saving again.");
  if (data.error === "running") return errorJson(res, 409, "A discovery has started. Review the current rules before saving.");
  if (data.error === "scheduled") return errorJson(res, 409, "Future rules are already scheduled. Select Change Rules to update them.");
  if (data.error === "no_daily_run") return errorJson(res, 409, "Next rules can be saved once a daily discovery has started. Try again after the next discovery begins.");
  if (data.error) return errorJson(res, 400, "Check the platforms and search criteria before saving.");
  json(res, 200, { discovery: { criteria: data.criteria, revision: data.revision, nextRules: data.nextRules ?? null } });
}

async function saveLiveCollection(req: IncomingMessage, res: ServerResponse, customerId: number, channel: Channel) {
  const body = await readJsonBody<Record<string, unknown>>(req, 16_384);
  if (body.action === "set-review-hidden" && channel === "amazon") {
    if (typeof body.hidden !== "boolean" || typeof body.id !== "string" ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.id)) {
      return errorJson(res,400,"Choose an Amazon review and its visibility.");
    }
    const {data,error} = await getSupabase().rpc("hommio_set_amazon_review_hidden",{
      p_customer:customerId,p_post:body.id,p_hidden:body.hidden
    });
    if (error) return errorJson(res,503,"Could not change review visibility. Try again.");
    if (data !== true) return errorJson(res,409,"This review is unavailable. Refresh the library.");
    return json(res,200,{id:body.id,hidden:body.hidden});
  }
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

function discoveryStatusUnavailable(res: ServerResponse, code?: string) {
  let reason = "status_read_failed";
  if (code === "PGRST202" || code === "42883") reason = "status_setup_required";
  else if (code === "42501") reason = "status_access_denied";
  json(res, 503, { error: "Could not read the Discovery sync status.", reason });
}

async function readDiscoveryStatus(customerId: number, res: ServerResponse) {
  const db = getSupabase();
  const schema = discoverySchema.get(db) ?? {statusFunctionMissingUntil:0, startedAtMissingUntil:0};
  if (schema.statusFunctionMissingUntil <= Date.now()) {
    const {data,error} = await db.rpc("hommio_community_daily_status", {p_customer:customerId});
    if (!error) {
      const completedDay = data?.status === "completed"
        ? data.scheduledOn || workspaceTime.day(data.startedAt || data.finishedAt) : undefined;
      return json(res,200,{syncStatus:data,...discoveryWindow(new Date(),completedDay)});
    }
    if (error.code !== "PGRST202" && error.code !== "42883") return discoveryStatusUnavailable(res,error.code);
    schema.statusFunctionMissingUntil = Date.now() + discoverySchemaRetryMs;
    discoverySchema.set(db,schema);
  }
  try {
    const readLatest = <Fields extends string>(fields: Fields) => db.from("hommio_community_discovery_run").select(fields)
      .eq("customer_id",customerId).eq("channel","dtc").not("scheduled_on","is",null)
      .order("scheduled_on",{ascending:false}).limit(1).maybeSingle();
    async function latestRun() {
      const fields = "id,scheduled_on,status,finished_at,lease_until,criteria_revision,inserted_count";
      if (schema.startedAtMissingUntil > Date.now()) return readLatest(fields);
      const result = await readLatest(`${fields},started_at`);
      if (result.error?.code !== "42703") return result;
      schema.startedAtMissingUntil = Date.now() + discoverySchemaRetryMs;
      return readLatest(fields);
    }
    const [setting, latest] = await Promise.all([
      db.from("hommio_community_setting").select("enabled").eq("customer_id",customerId).eq("channel","dtc").maybeSingle(),
      latestRun(),
    ]);
    if (setting.data?.enabled && !setting.error && !latest.error) {
      if (!latest.data) return json(res,200,{syncStatus:null,...discoveryWindow(new Date())});
      const completedDay = latest.data.status === "completed" ? latest.data.scheduled_on ?? undefined : undefined;
      return json(res,200,{...discoveryWindow(new Date(),completedDay),syncStatus:{
        ...recordedRunStatus(latest.data,new Date()), scheduledOn:latest.data.scheduled_on,
        rulesRevision:latest.data.criteria_revision,
        startedAt:"started_at" in latest.data ? latest.data.started_at ?? null : null,
        insertedCount:latest.data.inserted_count ?? null,
      }});
    }
  } catch {
    // Preserve the status service's reason if the run record cannot be read.
  }
  return discoveryStatusUnavailable(res,"PGRST202");
}

export async function handleAdminCommunityApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (pathname !== "/api/admin/community") return false;
  if (url.searchParams.get("view") === "agreement") {
    await communityAgreement(req,res,url);
    return true;
  }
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
      else await readDiscoveryStatus(customerId,res);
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
    if (statusView) discoveryStatusUnavailable(res);
    else errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
