import type { Channel } from "./brand-console.js";

export const setupPath = "/brand/setup-status";
export const setupSource = "setup_checklist";
const taskIds = ["shopify", "products", "coupons", "subscription", "loyalty", "batch", "publish"] as const;
export type SetupTask = typeof taskIds[number];
export type ConditionalTask = "subscription" | "loyalty";
export type SetupAttempt = "running" | "failed" | "succeeded";

export interface ChecklistFacts {
  store: "disconnected" | "connected" | "attention";
  products: boolean | null;
  coupons: boolean | null;
  tokiBound?: boolean;
  subscription: boolean | null;
  loyalty: boolean | null;
  batch: "empty" | "draft" | "configured" | null;
  batchId?: string;
  published: boolean | null;
  publication?: { id: string; name: string };
  campaign: { id: string; name: string; ready: boolean; batchBlocked: boolean; batchId?: string } | null;
  choices: Record<ConditionalTask, boolean | null>;
  attempts: Partial<Record<SetupTask, SetupAttempt>>;
  unavailable?: SetupTask[];
}

export function parseSetupTask(value: unknown, channel: Channel = "dtc"): SetupTask | null {
  const id = taskIds.find(task => task === value);
  return id && (channel === "dtc" || (id !== "subscription" && id !== "loyalty" && id !== "coupons")) ? id : null;
}

export function setupTaskDestination(task: SetupTask, channel: Channel, campaignId?: string, review = false, batchId?: string): string {
  const paths: Record<SetupTask, string> = {
    shopify: "/brand/settings/integrations/" + (channel === "amazon" ? "amazon" : "shopify"),
    products: "/brand/resources/products",
    coupons: channel === "amazon" ? setupPath : "/brand/resources/rewards/import",
    subscription: "/brand/resources/quikr?edit=subscription",
    loyalty: "/brand/settings/integrations/toki",
    batch: "/brand/magnets/batches" + (batchId ? "/" + encodeURIComponent(batchId) : ""),
    publish: "/brand/magnets/campaigns/" + (campaignId ? encodeURIComponent(campaignId) : "new") + (review ? "?step=review" : ""),
  };
  return paths[task];
}

export function deriveConditionalTasks(facts: Pick<ChecklistFacts, "store" | "subscription" | "loyalty" | "choices" | "unavailable">) {
  const { store, subscription, loyalty, choices, unavailable } = facts;
  const task = (id: ConditionalTask, configured: boolean, inferred: boolean, done: string, incomplete: string) => {
    const applicable = choices[id] ?? (inferred ? true : null);
    const complete = applicable !== false && configured;
    return { applicable, configured, complete, status: applicable === false ? "Not Applicable" : complete ? done : incomplete,
      pending: applicable === true && !complete, unavailable: unavailable?.includes(id) ?? false };
  };
  return {
    subscription: task("subscription", subscription === true, subscription === true, "Configured", "Not Configured"),
    loyalty: task("loyalty", store === "connected" && loyalty === true, loyalty === true, "Connected", "Not Connected"),
  };
}

export function deriveSetupChecklist(channel: Channel, facts: ChecklistFacts) {
  const { store, products, coupons, batch, published, campaign, attempts } = facts;
  const couponImportApplies = channel === "dtc" && facts.tokiBound !== true;
  const conditional = deriveConditionalTasks(facts);
  const status = {
    shopify: store === "connected" ? "Connected" : store === "attention" ? "Needs Attention" : "Not Connected",
    products: attempts.products === "running" ? "Syncing" : attempts.products === "failed" ? "Failed" : products ? "Synced" : "Not Started",
    coupons: !couponImportApplies ? "Not Applicable" : attempts.coupons === "running" ? "Importing" :
      attempts.coupons === "failed" ? "Failed" : coupons ? "Imported" : "Not Started",
    subscription: conditional.subscription.status,
    loyalty: conditional.loyalty.status,
    batch: batch === "configured" ? "Configured" : batch === "draft" ? "Draft" : "Not Started",
    publish: attempts.publish === "failed" ? "Failed" : published ? "Published" : campaign?.ready ? "Ready to Publish" : "Not Ready",
  };
  const completed = ["Connected", "Synced", "Imported", "Configured", "Published"];
  const tasks = taskIds.filter(id => parseSetupTask(id, channel)).map(id => {
    const state = status[id];
    const optional = id === "subscription" || id === "loyalty" ? conditional[id] : null;
    const applicable = optional ? optional.applicable : id !== "coupons" || couponImportApplies;
    const complete = completed.includes(state);
    const waiting = state === "Syncing" || state === "Importing";
    const unavailable = facts.unavailable?.includes(id) ?? false;
    const action = state === "Not Applicable" ? "—" : complete ? "View" : state === "Needs Attention" ? "Fix" :
      state === "Failed" ? "Retry" : id === "publish" ? "Review" : waiting ? "View" : "Configure";
    return { id, status: state, applicable, complete, waiting, unavailable, action,
      pending: optional?.pending ?? false,
      destination: setupTaskDestination(id, channel, id === "publish" && complete ? facts.publication?.id : campaign?.id,
        Boolean(campaign?.ready || (id === "publish" && complete)), campaign?.batchId ?? facts.batchId) };
  });
  const [shop] = tasks;
  const required = tasks.filter(task => task.applicable && ["shopify", "products", "coupons"].includes(task.id));
  const additionalTasks = tasks.filter(task => task.id === "subscription" || task.id === "loyalty");
  const additional = {
    completed: additionalTasks.filter(task => task.complete).length,
    total: additionalTasks.filter(task => task.applicable !== false).length,
    reviewed: additionalTasks.every(task => task.complete || task.applicable === false),
  };
  const core = { completed: required.filter(task => task.complete).length, total: required.length,
    complete: required.every(task => task.complete) && additional.reviewed };
  const complete = core.complete && status.publish === "Published";
  const nextTask = required.find(task => !task.complete && !task.waiting && (task.id !== "products" || shop?.complete));
  const undecided = additionalTasks.some(task => task.applicable === null);
  const pending = additionalTasks.find(task => task.pending);
  const batchTask = tasks.find(task => task.id === "batch")!;
  const publishTask = tasks.find(task => task.id === "publish")!;
  const labels = { shopify: channel === "amazon" ? "Amazon Connection" : "Shopify Connection", products: "Product Sync",
    coupons: "Coupons Import", subscription: "Subscription Portal Link", loyalty: "Loyalty Integration", batch: "Batch Configuration",
    publish: status.publish === "Ready to Publish" ? "Preview & Publish" : campaign ? "Continue Banner" : "Create Banner" };
  const next = complete ? { id: "complete" as const, label: "Setup Complete", action: "Go to Dashboard", destination: "/brand/analytics" }
    : nextTask ? { ...nextTask, label: labels[nextTask.id] }
    : undecided ? { id: "additional" as const, label: "Confirm Additional Integrations", action: "Review" }
    : pending ? { ...pending, label: labels[pending.id] }
    : status.publish !== "Published" ? campaign?.batchBlocked ? { ...batchTask, label: labels.batch } : { ...publishTask, label: labels.publish }
    : { id: "complete" as const, label: "Review your setup", action: "Review", destination: setupPath };
  return { channel, tasks, core, additional, launch: status.publish, next, complete,
    needsAttention: store === "attention" || (Boolean(published) && !complete) || tasks.some(task => task.unavailable || task.status === "Failed"),
    campaign: campaign ? { id: campaign.id, name: campaign.name } : facts.publication ?? null };
}
