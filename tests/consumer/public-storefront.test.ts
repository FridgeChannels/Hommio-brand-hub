import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyPublicStorefront } from "../../src/api/admin-storefront.js";

afterEach(() => vi.unstubAllGlobals());

describe("public Shopify storefront registration", () => {
  it("derives the primary merchant origin from Shopify without credentials", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        Response.json({
          data: { shop: { primaryDomain: { url: "https://brand.example" } } },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    await expect(
      verifyPublicStorefront("brand.myshopify.com"),
    ).resolves.toEqual({
      domain: "brand.myshopify.com",
      origin: "https://brand.example",
    });
    expect(fetch).toHaveBeenCalledWith(
      "https://brand.myshopify.com/api/2026-10/graphql.json",
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
      }),
    );
  });

  it.each([
    "https://admin.shopify.com",
    "brand.myshopify.com.other.test",
    "brand.myshopify.com:1234",
    "brand.myshopify.com/path",
  ])("rejects an untrusted shop domain %s before fetching", async (domain) => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(verifyPublicStorefront(domain)).resolves.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("declines a storefront which does not return public shop data", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { errors: [{ message: "Unavailable shop" }] },
            { status: 402 },
          ),
        ),
    );
    await expect(
      verifyPublicStorefront("brand.myshopify.com"),
    ).resolves.toBeNull();
  });
});
