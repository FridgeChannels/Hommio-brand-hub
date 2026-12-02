import type { Channel } from "../hommio/brand-console.js";
import {
  enableBrandAction,
  membership,
  membershipTierReady,
  pointsPage,
  reportAction,
  syncMembershipTier,
  type Workspace,
} from "./workflows.js";

const ACTION_LABELS: Record<string, string> = {
  open_card: "Open card",
  complete_survey: "Complete survey",
  add_shopping_item: "Add to shopping list",
  click_recommended_product: "Click a recommended product",
  claim_coupon: "Claim coupon",
};

const ACTION_OUTCOMES: Record<string, string> = {
  open_card: "Someone opens this card again.",
  complete_survey: "Someone answers a survey.",
  add_shopping_item: "Someone adds an item they intend to buy.",
  click_recommended_product: "Someone opens a product you recommended.",
  claim_coupon: "Someone claims a coupon.",
};

export interface PointsActionView {
  key: string;
  label: string;
  outcome: string;
  points: number | null;
  cap: number | null;
  maxPoints: number | null;
  enabled: boolean;
  tiers: { tier: string; points: number; maxPoints: number }[];
  configured: boolean;
}

export interface PointsAdminView {
  channel: "dtc";
  tokiConnected: boolean;
  balanceSource: "hommio" | "toki";
  pointsEditable: boolean;
  membershipTier: boolean;
  actions: PointsActionView[];
  configuredCount: number;
  actionCount: number;
}

export interface MembershipAdminView {
  channel: "dtc";
  shopifyLogin: boolean;
  source: "toki" | null;
  tier: null;
  badges: [];
  consumer: {
    shopDomain: string | null;
    designId: string | null;
    rootId: string;
    settingsId: string;
    configUrl: string;
    configHeader: string;
  } | null;
}

const completions = new WeakMap<Workspace, Map<string, number>>();

export function pointsAdminView(workspace: Workspace, channel: Channel): PointsAdminView | null {
  syncMembershipTier(workspace);
  const actions = pointsPage(workspace, channel);
  if (!actions) return null;
  const rows = workspace.globalActions
    .filter((item) => item.active)
    .map((item) => {
      const brand = workspace.console.brandActions.find((action) => action.actionKey === item.key);
      return {
        key: item.key,
        label: ACTION_LABELS[item.key] ?? item.key,
        outcome: ACTION_OUTCOMES[item.key] ?? "",
        points: brand?.points ?? null,
        cap: brand?.cap ?? null,
        maxPoints: brand?.maxPoints ?? null,
        enabled: brand?.enabled === true,
        tiers: brand?.tiers ?? [],
        configured: brand?.enabled === true && brand.points != null && brand.maxPoints != null,
      };
    });
  return {
    channel: "dtc",
    tokiConnected: workspace.console.tokiConnected,
    balanceSource: workspace.console.tokiConnected ? "toki" : "hommio",
    pointsEditable: true,
    membershipTier: membershipTierReady(workspace, channel),
    actions: rows,
    configuredCount: rows.filter((action) => action.configured).length,
    actionCount: rows.length,
  };
}

export function configureBrandAction(
  workspace: Workspace,
  key: string,
  config: {
    points: number;
    cap?: number;
    maxPoints?: number;
    tiers?: { tier: string; points: number; maxPoints: number }[];
  },
): Workspace {
  if (!Number.isInteger(config.points) || config.points < 0) throw new Error("分值必须是非负整数");
  if (config.cap != null && (!Number.isInteger(config.cap) || config.cap < 1)) throw new Error("上限必须是正整数");
  if (config.maxPoints != null && (!Number.isInteger(config.maxPoints) || config.maxPoints < config.points)) {
    throw new Error("最多得到的分不能少于一次的分");
  }
  if (config.tiers?.length && !membershipTierReady(workspace, "dtc")) {
    throw new Error("Connect Shopify and Toki before using a membership tier");
  }
  enableBrandAction(workspace, key);
  const action = workspace.console.brandActions.find((item) => item.actionKey === key);
  if (!action) throw new Error("动作库里没有这个动作");
  action.points = config.points;
  if (config.cap != null) action.cap = config.cap;
  if (config.maxPoints != null) {
    action.maxPoints = config.maxPoints;
    action.enabled = true;
  }
  if (config.tiers) {
    action.tiers = config.tiers.map((tier) => ({
      tier: tier.tier.trim(),
      points: tier.points,
      maxPoints: tier.maxPoints,
    })).filter((tier) => tier.tier);
  }
  return workspace;
}

export function setActionEnabled(workspace: Workspace, key: string, enabled: boolean): Workspace {
  enableBrandAction(workspace, key);
  const action = workspace.console.brandActions.find((item) => item.actionKey === key);
  if (!action) throw new Error("动作库里没有这个动作");
  action.enabled = enabled;
  return workspace;
}

// Cap is how many times one serial number can earn the action. It is not a point ceiling.
export function recordCardAction(workspace: Workspace, sn: string, actionKey: string): Workspace {
  if (!workspace.globalActions.some((item) => item.key === actionKey && item.active)) {
    throw new Error("品牌不能使用动作库之外的动作");
  }
  const action = workspace.console.brandActions.find((item) => item.actionKey === actionKey);
  if (!action?.enabled) return workspace;
  if (workspace.console.tokiConnected) return reportAction(workspace, sn, actionKey);
  if (!action || action.points == null) throw new Error("这个动作还没有配置分值");
  const tierName = workspace.facts[sn]?.membership_tier;
  const tierReward = tierName ? action.tiers.find((tier) => tier.tier === tierName) : undefined;
  const points = tierReward?.points ?? action.points;
  const maxPoints = tierReward?.maxPoints ?? action.maxPoints;
  const ledger = completions.get(workspace) ?? new Map<string, number>();
  completions.set(workspace, ledger);
  const id = `${sn}\u0000${actionKey}`;
  if (maxPoints != null) {
    const earned = ledger.get(id) ?? 0;
    const grant = Math.min(points, maxPoints - earned);
    if (grant <= 0) return workspace;
    ledger.set(id, earned + grant);
    workspace.console.balances[sn] = (workspace.console.balances[sn] ?? 0) + grant;
    return workspace;
  }
  if (action.cap == null) throw new Error("这个动作还没有配置分值和上限");
  const used = ledger.get(id) ?? 0;
  if (used >= action.cap) return workspace;
  reportAction(workspace, sn, actionKey);
  ledger.set(id, used + 1);
  return workspace;
}

export function membershipAdminView(workspace: Workspace, channel: Channel): MembershipAdminView | null {
  const raw = membership(workspace, channel);
  if (!raw) return null;
  if ("source" in raw) {
    return { channel: "dtc", shopifyLogin: false, source: "toki", tier: null, badges: [], consumer: raw.consumer };
  }
  return { channel: "dtc", shopifyLogin: true, source: null, tier: null, badges: [], consumer: null };
}
