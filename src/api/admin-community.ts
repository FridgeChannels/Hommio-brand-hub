import type { IncomingMessage, ServerResponse } from "node:http";
import {
  applyCommunityCommand,
  openCommunity,
  type CommunityCommand,
  type CommunityMode,
  type CommunitySource,
} from "../brand-console/admin-community.js";
import type { Channel } from "../hommio/brand-console.js";
import { discoveryCriteria, discoveryPromptVersion } from "../hommio/community-discovery.js";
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

async function readLiveCommunity(customerId: number, channel: Channel, res: ServerResponse) {
  const db = getSupabase();
  const settingFields = "enabled, sync_enabled, mode, sources, tags";
  const readSetting = (fields: string) => db.from("hommio_community_setting").select(fields)
    .eq("customer_id", customerId).eq("channel", channel).maybeSingle();
  const [current, feed, catalog, latestRun] = await Promise.all([
    readSetting(channel === "dtc" ? settingFields + ", discovery_criteria, discovery_revision" : settingFields),
    db.from("hommio_visible_community_post")
      .select("id, title, author, body, source, source_url, rating, image_url, posted_at, product_id, product_title, product_url, product_image")
      .eq("customer_id", customerId).eq("channel", channel)
      .order("posted_at", { ascending: false, nullsFirst: false }).order("id").limit(100),
    channel === "dtc" ? catalogTags(customerId, channel) : null,
    channel === "dtc" ? db.from("hommio_community_discovery_run").select("criteria_revision, status, inserted_count")
      .eq("customer_id", customerId).eq("channel", channel)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle() : null,
  ]);
  const beforeMigration = channel === "dtc" && current.error?.code === "42703";
  const setting = beforeMigration ? await readSetting(settingFields) : current;
  if (setting.error || feed.error || catalog?.error || (!beforeMigration && latestRun?.error)) {
    errorJson(res, 503, "Could not read Community from the database.");
    return;
  }
  const saved = setting.data as {
    enabled: boolean; sync_enabled: boolean; mode: string; sources: string[]; tags: string[];
    discovery_criteria?: ReturnType<typeof discoveryCriteria>; discovery_revision?: number;
  } | null;
  const run = latestRun?.data;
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
      run: run && run.criteria_revision === saved.discovery_revision ? { status: run.status, inserted_count: run.inserted_count } : null,
    } : null,
    posts: saved?.enabled ? feed.data ?? [] : [],
  });
}

async function saveDiscovery(res: ServerResponse, customerId: number, channel: Channel, body: Record<string, unknown>) {
  if (channel !== "dtc") return errorJson(res, 400, "Social Discovery is available for DTC.");
  const criteria = discoveryCriteria(body.criteria);
  const revision = body.revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0 || revision > 2147483647) {
    return errorJson(res, 400, "Refresh Discovery to load the current settings.");
  }
  const start = body.action === "start-discovery";
  if (start && (!criteria.platforms.length || !(criteria.keywords.length || criteria.hashtags.length || criteria.accounts.length))) {
    return errorJson(res, 400, "Select at least one platform and enter a search criterion.");
  }
  const { data, error } = await getSupabase().rpc("hommio_save_community_discovery", {
    p_customer: customerId, p_criteria: criteria, p_revision: revision, p_start: start, p_prompt_version: discoveryPromptVersion,
  });
  if (error || !data) return errorJson(res, 503, "Discovery settings are unavailable.");
  if (data.error === "authorization") return errorJson(res, 403, "Community requires written authorization.");
  if (data.error === "revision") return errorJson(res, 409, "Another session changed Discovery settings. Refresh before saving again.");
  json(res, 200, { discovery: data });
}

async function saveLiveCollection(req: IncomingMessage, res: ServerResponse, customerId: number, channel: Channel) {
  const body = await readJsonBody<Record<string, unknown>>(req, 16_384);
  if (body.action === "save-discovery" || body.action === "start-discovery") {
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
  if (live) res.setHeader("Cache-Control", "private, no-store");

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  if (req.method === "POST") {
    try {
      await assertRequestCanWriteConfig(req, res);
    } catch (error) {
      errorJson(res, 403, toErrorMessage(error, "Cannot change Community settings."));
      return true;
    }
  }

  try {
    if (live) {
      const channel = channelOf(url.searchParams.get("channel"));
      if (req.method === "GET") await readLiveCommunity(customerId, channel, res);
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
