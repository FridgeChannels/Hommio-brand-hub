import type { Actor, Channel } from "../hommio/brand-console.js";
import { createWorkspace, type Workspace } from "./workflows.js";

export type CommunitySource = "instagram" | "x" | "product_review" | "amazon_review";
export type CommunityMode = "default" | "custom";

export type CommunityPost = {
  channel: Channel;
  source: CommunitySource;
  kind: "post" | "review";
  author: string;
  body: string;
  imageUrl: string | null;
  productTitle: string;
  productUrl: string;
  postedAt: string;
  sourceUrl: string;
  rating: 4 | 5 | null;
};

export type CommunityItem = Omit<CommunityPost, "channel">;

type ChannelSetting = {
  sync: boolean;
  mode: CommunityMode;
  sources: CommunitySource[];
  tags: string[];
};

export type CommunityState = {
  enabled: boolean;
  settings: Record<Channel, ChannelSetting>;
  posts: CommunityPost[];
};

export type CommunityView = {
  channel: Channel;
  enabled: boolean;
  sync: boolean;
  mode: CommunityMode;
  sources: CommunitySource[];
  availableSources: CommunitySource[];
  tags: string[];
  availableTags: string[];
  posts: CommunityItem[];
};

export type CommunityCommand =
  | { action: "enable"; actor: Actor }
  | { action: "set-sync"; channel: Channel; sync: boolean }
  | { action: "set-mode"; channel: Channel; mode: CommunityMode }
  | { action: "set-sources"; channel: Channel; sources: CommunitySource[] }
  | { action: "set-tags"; channel: Channel; tags: string[] };

export type CommunityOptions = {
  posts?: CommunityPost[];
  enabled?: boolean;
  sync?: boolean;
};

const DTC_SOURCES: CommunitySource[] = ["instagram", "x", "product_review"];
const AMAZON_SOURCES = new Set<CommunitySource>(["amazon_review"]);

/** Rows already stored for this brand. The page does not read email or fetch. */
const STORED_POSTS: CommunityPost[] = [
  {
    channel: "dtc",
    source: "instagram",
    kind: "post",
    author: "counter.notes",
    body: "The strawberry bar is back on the counter.",
    imageUrl: "https://cdn.example/community/instagram-strawberry.jpg",
    productTitle: "Strawberry bar",
    productUrl: "https://brand.example/products/strawberry-bar?utm_source=hommio",
    postedAt: "2026-11-28T15:04:00.000Z",
    sourceUrl: "https://www.instagram.com/p/hommio-strawberry",
    rating: null,
  },
  {
    channel: "dtc",
    source: "product_review",
    kind: "review",
    author: "Avery",
    body: "Five stars for the strawberry bar. It held up in a lunch bag.",
    imageUrl: null,
    productTitle: "Strawberry bar",
    productUrl: "https://brand.example/products/strawberry-bar?utm_source=hommio",
    postedAt: "2026-11-12T09:00:00.000Z",
    sourceUrl: "https://brand.example/products/strawberry-bar/reviews/avery",
    rating: 5,
  },
  {
    channel: "amazon",
    source: "amazon_review",
    kind: "review",
    author: "Jordan",
    body: "The bar arrived sealed and the strawberry flavor was clear.",
    imageUrl: null,
    productTitle: "Strawberry bar",
    productUrl: "https://www.amazon.com/dp/B0STRAWBERRY?tag=hommio-20",
    postedAt: "2026-11-20T11:00:00.000Z",
    sourceUrl: "https://www.amazon.com/gp/customer-reviews/RSTRAWBERRY",
    rating: 5,
  },
];

export function createAdminCommunity(options: CommunityOptions = {}): { workspace: Workspace; state: CommunityState } {
  const posts = options.posts ?? STORED_POSTS;
  const sync = options.sync ?? false;
  return {
    workspace: createWorkspace(),
    state: {
      enabled: options.enabled ?? false,
      settings: {
        dtc: { sync, mode: "default", sources: [], tags: [] },
        amazon: { sync, mode: "default", sources: [], tags: [] },
      },
      posts: posts.map((post) => ({ ...post })),
    },
  };
}

export function enableCommunity(state: CommunityState, actor: Actor): CommunityState {
  if (actor !== "hommio") throw new Error("品牌不能开启 Community");
  return { ...state, enabled: true };
}

export function applyCommunityCommand(
  workspace: Workspace,
  state: CommunityState,
  command: CommunityCommand,
): CommunityState {
  if (command.action === "enable") return enableCommunity(state, command.actor);
  if (!state.enabled) throw new Error("Community is not on for this brand");
  if (command.action === "set-sync") return updateSetting(state, command.channel, { sync: command.sync });
  if (command.action === "set-mode") {
    if (command.channel === "amazon" && command.mode === "custom") {
      throw new Error("Amazon uses Hommio good reviews");
    }
    const cleared = command.mode === "default" ? { sources: [], tags: [] } : {};
    return updateSetting(state, command.channel, { mode: command.mode, ...cleared });
  }
  if (command.action === "set-sources") {
    assertCustom(state, command.channel);
    if (command.sources.some((source) => !DTC_SOURCES.includes(source))) {
      throw new Error("That channel is not available here");
    }
    return updateSetting(state, command.channel, { sources: unique(command.sources) });
  }
  const available = productTags(workspace, command.channel);
  if (command.tags.some((tag) => !available.includes(tag))) {
    throw new Error("That tag is not on a product in this channel");
  }
  assertCustom(state, command.channel);
  return updateSetting(state, command.channel, { tags: unique(command.tags) });
}

export function openCommunity(workspace: Workspace, state: CommunityState, channel: Channel): CommunityView {
  const setting = state.settings[channel];
  const availableSources = channel === "dtc" ? [...DTC_SOURCES] : [];
  return {
    channel,
    enabled: state.enabled,
    sync: setting.sync,
    mode: setting.mode,
    sources: [...setting.sources],
    availableSources,
    tags: [...setting.tags],
    availableTags: productTags(workspace, channel),
    posts: state.enabled ? visiblePosts(state, channel) : [],
  };
}

function assertCustom(state: CommunityState, channel: Channel) {
  if (channel !== "dtc" || state.settings[channel].mode !== "custom") {
    throw new Error("Hommio finds good reviews in the default setting");
  }
}

function updateSetting(state: CommunityState, channel: Channel, patch: Partial<ChannelSetting>): CommunityState {
  return {
    ...state,
    settings: {
      ...state.settings,
      [channel]: { ...state.settings[channel], ...patch },
    },
  };
}

function productTags(workspace: Workspace, channel: Channel): string[] {
  const tags = new Set<string>();
  for (const product of workspace.products) {
    if (product.channel !== channel) continue;
    for (const tag of product.tags) {
      const clean = tag.trim();
      if (clean) tags.add(clean);
    }
  }
  return [...tags].sort();
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function visiblePosts(state: CommunityState, channel: Channel): CommunityItem[] {
  const allowed = channel === "amazon" ? AMAZON_SOURCES : new Set<CommunitySource>(DTC_SOURCES);
  return state.posts
    .filter((post) => post.channel === channel && allowed.has(post.source) && listed(post))
    .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt))
    .map(toItem);
}

function listed(post: CommunityPost): boolean {
  if (!post.body.trim() || !post.author.trim() || !post.productTitle.trim() || !post.productUrl.trim() || !post.sourceUrl.trim()) {
    return false;
  }
  if (post.kind === "review") return post.rating === 4 || post.rating === 5;
  return post.kind === "post" && post.rating == null;
}

function toItem(post: CommunityPost): CommunityItem {
  return {
    source: post.source,
    kind: post.kind,
    author: post.author,
    body: post.body,
    imageUrl: post.imageUrl,
    productTitle: post.productTitle,
    productUrl: post.productUrl,
    postedAt: post.postedAt,
    sourceUrl: post.sourceUrl,
    rating: post.rating,
  };
}
