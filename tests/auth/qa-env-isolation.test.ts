import { basename } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("node:fs", () => ({
  existsSync: () => true,
  readFileSync: (path: string) => basename(path) === "qa.env"
    ? "SUPABASE_URL=https://qa.example\nAPI_KEY=qa-key"
    : "SUPABASE_URL=https://shared.example\nSHOPIFY_CLIENT_SECRET=shared-secret",
}));

afterEach(() => vi.unstubAllEnvs());

it("loads the explicit QA environment without inheriting shared database or integration settings", async () => {
  vi.stubEnv("HOMMIO_ENV_FILE", "qa.env");
  vi.stubEnv("SUPABASE_URL", undefined);
  vi.stubEnv("API_KEY", undefined);
  vi.stubEnv("SHOPIFY_CLIENT_SECRET", undefined);

  const { env } = await import("../../src/config/env.js");

  expect(env.supabaseUrl()).toBe("https://qa.example");
  expect(env.apiKey).toBe("qa-key");
  expect(env.shopifyClientSecret).toBe("");
});
