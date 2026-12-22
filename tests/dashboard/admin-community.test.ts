import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applyCommunityCommand,
  createAdminCommunity,
  enableCommunity,
  openCommunity,
  type CommunityPost,
} from "../../src/brand-console/admin-community.js";

const page = readFileSync(new URL("../../src/dashboard/components/brand-community.jsx", import.meta.url), "utf8");

const PRODUCT_URL = "https://brand.example/products/strawberry-bar?utm_source=hommio";

function post(overrides: Partial<CommunityPost> = {}): CommunityPost {
  return {
    channel: "dtc",
    source: "instagram",
    kind: "post",
    author: "counter.notes",
    body: "The strawberry bar is back on the counter.",
    imageUrl: "https://cdn.example/community/instagram-strawberry.jpg",
    productTitle: "Strawberry bar",
    productUrl: PRODUCT_URL,
    postedAt: "2026-11-28T15:04:00.000Z",
    sourceUrl: "https://www.instagram.com/p/hommio-strawberry",
    rating: null,
    ...overrides,
  };
}

describe("Community stays off until Hommio enables it", () => {
  it("hides posts and refuses brand settings before Hommio turns Community on", () => {
    const { workspace, state } = createAdminCommunity({ enabled: false, posts: [post()] });
    const screen = openCommunity(workspace, state, "dtc");

    expect(screen.enabled).toBe(false);
    expect(screen.sync).toBe(false);
    expect(screen.posts).toEqual([]);
    expect(() => applyCommunityCommand(workspace, state, { action: "set-sync", channel: "dtc", sync: true })).toThrow(/not on/i);
    expect(() => applyCommunityCommand(workspace, state, { action: "enable", actor: "brand" })).toThrow(/品牌不能开启/);
  });

  it("lets Hommio turn Community on, then the brand turns sync on", () => {
    const { workspace, state } = createAdminCommunity({ enabled: false, posts: [post()] });
    const enabled = enableCommunity(state, "hommio");
    const opened = openCommunity(workspace, enabled, "dtc");

    expect(opened.enabled).toBe(true);
    expect(opened.sync).toBe(false);
    expect(opened.mode).toBe("default");
    expect(opened.posts.map((item) => item.sourceUrl)).toEqual(["https://www.instagram.com/p/hommio-strawberry"]);

    const syncing = applyCommunityCommand(workspace, enabled, { action: "set-sync", channel: "dtc", sync: true });
    expect(openCommunity(workspace, syncing, "dtc").sync).toBe(true);
    expect(openCommunity(workspace, syncing, "amazon").sync).toBe(false);
  });
});

describe("Community collection settings", () => {
  it("keeps the default as Hommio finding good reviews, and saves channels plus product tags when the brand chooses them", () => {
    const { workspace, state } = createAdminCommunity({
      enabled: true,
      posts: [
        post(),
        post({
          source: "product_review",
          kind: "review",
          author: "Avery",
          body: "Five stars for the strawberry bar. It held up in a lunch bag.",
          imageUrl: null,
          rating: 5,
          postedAt: "2026-11-12T09:00:00.000Z",
          sourceUrl: "https://brand.example/products/strawberry-bar/reviews/avery",
        }),
        post({
          source: "product_review",
          kind: "review",
          author: "Low",
          body: "Three stars and I would not buy it again.",
          imageUrl: null,
          rating: 3 as unknown as 5,
          postedAt: "2026-11-01T09:00:00.000Z",
          sourceUrl: "https://brand.example/products/strawberry-bar/reviews/low",
        }),
      ],
    });
    const initial = openCommunity(workspace, state, "dtc");
    expect(initial.mode).toBe("default");
    expect(initial.availableSources).toEqual(["instagram", "x", "product_review"]);
    expect(initial.availableTags).toEqual(["strawberry"]);
    expect(initial.posts.map((item) => item.author)).toEqual(["counter.notes", "Avery"]);
    expect(initial.posts[1].productUrl).toBe(PRODUCT_URL);
    expect(initial.posts[1].imageUrl).toBeNull();

    const custom = applyCommunityCommand(workspace, state, { action: "set-mode", channel: "dtc", mode: "custom" });
    const picked = applyCommunityCommand(workspace, custom, {
      action: "set-sources",
      channel: "dtc",
      sources: ["instagram"],
    });
    const tagged = applyCommunityCommand(workspace, picked, {
      action: "set-tags",
      channel: "dtc",
      tags: ["strawberry"],
    });
    const screen = openCommunity(workspace, tagged, "dtc");
    expect(screen.mode).toBe("custom");
    expect(screen.sources).toEqual(["instagram"]);
    expect(screen.tags).toEqual(["strawberry"]);

    expect(() => applyCommunityCommand(workspace, tagged, {
      action: "set-sources",
      channel: "dtc",
      sources: ["amazon_review"],
    })).toThrow(/channel/i);
    expect(() => applyCommunityCommand(workspace, tagged, {
      action: "set-tags",
      channel: "dtc",
      tags: ["vanilla"],
    })).toThrow(/tag/i);
  });

  it("on Amazon keeps sync and good reviews, and does not offer Instagram, X, or product tags", () => {
    const { workspace, state } = createAdminCommunity({
      enabled: true,
      sync: true,
      posts: [
        post(),
        post({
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
        }),
      ],
    });
    const amazon = openCommunity(workspace, state, "amazon");
    expect(amazon.sync).toBe(true);
    expect(amazon.mode).toBe("default");
    expect(amazon.availableSources).toEqual([]);
    expect(amazon.availableTags).toEqual([]);
    expect(amazon.posts.map((item) => item.source)).toEqual(["amazon_review"]);
    expect(() => applyCommunityCommand(workspace, state, { action: "set-mode", channel: "amazon", mode: "custom" })).toThrow(/good reviews/i);
  });
});

describe("Community page", () => {
  it("explains self-service activation, the sync switch, and the default or custom choice", () => {
    expect(page).toContain("Community Agreement");
    expect(page).not.toContain("written authorization email");
    expect(page).toContain("data-community-enabled");
    expect(page).toContain("data-community-sync");
    expect(page).toContain("Hommio finds good reviews");
    expect(page).toContain("Choose channels and tags");
    expect(page).toContain("data-community-source");
    expect(page).toContain("data-community-tag");
    expect(page).toContain("Save settings");
    expect(page).toContain("No posts yet.");
    expect(page).toContain("data-community-author");
    expect(page).toContain("data-community-product");
    expect(page).not.toContain("Connect Instagram");
    expect(page).not.toContain("Connect X");
    expect(page).not.toContain('type="password"');
  });
});
