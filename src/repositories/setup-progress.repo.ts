import { createHash, randomUUID } from "node:crypto";
import { getSupabase } from "../clients/supabase.client.js";
import type { Channel } from "../hommio/brand-console.js";
import { setupPath, setupSource, type ConditionalTask, type SetupAttempt, type SetupTask } from "../hommio/setup-checklist.js";

const preferencesType = "brand_setup_applicability";
const contextType = "brand_setup_return";
const attemptType = "brand_setup_attempt";
const oauthType = "brand_setup_oauth";
const distributionType = "brand_setup_distribution";
const attemptLifetime = 5 * 60_000;

function scopeId(...keys: (string | number)[]) {
  const hex = createHash("sha256").update(keys.join(":")).digest("hex");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-5" + hex.slice(13, 16) + "-a" + hex.slice(17, 20) + "-" + hex.slice(20, 32);
}

function blocks(customerId: number, type: string) {
  return getSupabase().from("hommio_content_block").select("id,payload")
    .eq("customer_id", customerId).eq("owner_type", "default").eq("block_type", type);
}

async function saveBlock(customerId: number, block_type: string, owner_id: string, id: string, payload: object) {
  const { error } = await getSupabase().from("hommio_content_block")
    .upsert({ id, customer_id: customerId, owner_type: "default", owner_id, block_type, payload }, { onConflict: "id" });
  if (error) throw error;
}

const checkType = "brand_setup_verification";

export async function readSetupChecks(customerId: number, channel: Channel) {
  const scope = scopeId("setup", customerId, channel);
  const { data, error } = await blocks(customerId, checkType).eq("owner_id", scope);
  if (error) throw error;
  const checks: Partial<Record<"preview" | "sample", string>> = {};
  for (const row of data ?? []) {
    const { task, revision } = row.payload;
    if ((task === "preview" || task === "sample") && typeof revision === "string") checks[task as "preview" | "sample"] = revision;
  }
  return checks;
}

export async function confirmSetupCheck(customerId: number, channel: Channel, task: "preview" | "sample", revision: string, actor: string) {
  const scope = scopeId("setup", customerId, channel);
  await saveBlock(customerId, checkType, scope, scopeId(scope, "verification", task),
    { task, revision, actor, confirmedAt: new Date().toISOString() });
}

export async function saveSetupChoice(customerId: number, task: ConditionalTask, applicable: boolean) {
  const scope = scopeId("setup", customerId, "dtc");
  await saveBlock(customerId, preferencesType, scope, scopeId(scope, "choice", task), { task, applicable });
}

type Attempt = { task: SetupTask; status: SetupAttempt; updatedAt: number; token: string };
export async function readSetupProgress(customerId: number, channel: Channel, scope: "checklist" | "preferences" = "checklist") {
  const ownerId = scopeId("setup", customerId, channel);
  const { data, error } = await getSupabase().from("hommio_content_block").select("block_type,payload")
    .eq("customer_id", customerId).eq("owner_type", "default").eq("owner_id", ownerId)
    .in("block_type", scope === "preferences" ? [preferencesType] : [preferencesType, attemptType, distributionType]);
  if (error) throw error;
  const choices: Record<ConditionalTask, boolean | null> = { subscription: null, loyalty: null };
  const attempts: Partial<Record<SetupTask, Attempt>> = {};
  let batchId: string | undefined;
  for (const row of data ?? []) {
    if (row.block_type === preferencesType && (row.payload.task === "subscription" || row.payload.task === "loyalty"))
      choices[row.payload.task as ConditionalTask] = row.payload.applicable === true;
    if (row.block_type === distributionType && typeof row.payload.batchId === "string") batchId = row.payload.batchId;
    if (row.block_type === attemptType) {
      const attempt = row.payload as Attempt;
      attempts[attempt.task] = attempt.status === "running" && Date.now() - attempt.updatedAt >= attemptLifetime
        ? { ...attempt, status: "failed" } : attempt;
    }
  }
  return { choices, attempts, batchId };
}

export interface SetupReturnContext {
  token: string;
  source: typeof setupSource;
  task_id: SetupTask;
  return_path: typeof setupPath;
  actor: string;
  channel: Channel;
  expires: number;
  returned: boolean;
  seen: SetupTask[];
  subject?: string;
}

export async function createSetupReturn(customerId: number, channel: Channel, actor: string, task: SetupTask) {
  const token = randomUUID();
  const context: SetupReturnContext = {
    token, source: setupSource, task_id: task, return_path: setupPath, actor, channel,
    expires: Date.now() + 24 * 60 * 60_000, returned: false, seen: [],
  };
  const scope = scopeId("setup-context", customerId, channel, actor);
  const { error } = await getSupabase().from("hommio_content_block").delete()
    .eq("customer_id", customerId).eq("owner_id", scope).eq("block_type", contextType)
    .lt("payload->>expires", String(Date.now()));
  if (error) throw error;
  await saveBlock(customerId, contextType, scope, token, context);
  return context;
}

export async function readSetupReturn(customerId: number, channel: Channel, actor: string, token: unknown) {
  if (typeof token !== "string" || !/^[0-9a-f-]{36}$/.test(token)) return null;
  const { data, error } = await blocks(customerId, contextType).eq("id", token)
    .eq("owner_id", scopeId("setup-context", customerId, channel, actor)).maybeSingle();
  if (error) throw error;
  const context = data?.payload as SetupReturnContext | undefined;
  return context?.expires && context.expires > Date.now() && context.source === setupSource && context.return_path === setupPath &&
    context.channel === channel && context.actor === actor && context.token === token ? context : null;
}

export async function latestSetupReturn(customerId: number, channel: Channel, actor: string) {
  const { data, error } = await blocks(customerId, contextType)
    .eq("owner_id", scopeId("setup-context", customerId, channel, actor))
    .eq("payload->>returned", "true").gt("payload->>expires", String(Date.now()))
    .order("payload->expires", { ascending: false }).limit(10);
  if (error) throw error;
  return (data ?? []).map(item => item.payload as SetupReturnContext).find(item =>
    item.source === setupSource && item.channel === channel && item.actor === actor &&
    (!item.seen.includes(item.task_id) || (item.task_id === "shopify" && !item.seen.includes("products")))) ?? null;
}

export async function saveSetupBatch(customerId: number, channel: Channel, batchId: string) {
  const scope = scopeId("setup", customerId, channel);
  await saveBlock(customerId, distributionType, scope, scopeId(scope, "registered-batch"), { batchId });
}

export async function markSetupReturn(customerId: number, context: SetupReturnContext, update: { subject?: string; seen?: SetupTask }) {
  const payload: SetupReturnContext = { ...context, returned: true };
  if (update.seen && !payload.seen.includes(update.seen)) payload.seen = [...payload.seen, update.seen];
  if (update.subject) payload.subject = update.subject;
  const { error } = await getSupabase().from("hommio_content_block").update({ payload })
    .eq("id", context.token).eq("customer_id", customerId).eq("block_type", contextType);
  if (error) throw error;
}

export async function startSetupAttempt(customerId: number, channel: Channel, task: SetupTask, token: string) {
  const scope = scopeId("setup", customerId, channel);
  const id = scopeId(scope, "attempt", task);
  const run = randomUUID();
  const attempt = { task, token, status: "running", updatedAt: Date.now(), run };
  await saveBlock(customerId, attemptType, scope, id, attempt);
  return async (status: SetupAttempt) => {
    const { error } = await getSupabase().from("hommio_content_block").update({ payload: { ...attempt, status, updatedAt: Date.now() } })
      .eq("id", id).eq("customer_id", customerId).eq("payload->>run", run);
    if (error) throw error;
  };
}


export async function saveGuidedShopifyState(state: string, customerId: number, shop: string, context: SetupReturnContext) {
  const id = scopeId("setup-oauth", state);
  const owner = scopeId("setup-context", customerId, context.channel, context.actor);
  const { error } = await getSupabase().from("hommio_content_block").delete().eq("customer_id", customerId)
    .eq("owner_id", owner).eq("block_type", oauthType).lt("payload->>createdAt", String(Date.now() - 10 * 60_000));
  if (error) throw error;
  await saveBlock(customerId, oauthType, owner, id, { customerId, shop, createdAt: Date.now(), setup: false, checklist: context });
}

export async function consumeGuidedShopifyState(state: string) {
  if (!/^g_[0-9a-f]{48}$/.test(state)) return null;
  // Returning the deleted row makes concurrent callbacks single-use across server processes.
  const { data, error } = await getSupabase().from("hommio_content_block").delete()
    .eq("id", scopeId("setup-oauth", state)).eq("block_type", oauthType).select("payload").maybeSingle();
  if (error) throw error;
  return data?.payload as { customerId: number; shop: string; createdAt: number; setup: boolean; checklist: SetupReturnContext } | null | undefined;
}
