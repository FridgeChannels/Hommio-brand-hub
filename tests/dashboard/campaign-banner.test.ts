import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { generateBannerArtwork } from "../../src/services/campaign-banner.service.js";

it("generates a portrait Banner using the server's preset prompt", async () => {
  const preset = "Studio photograph using the approved campaign art direction.";
  const input = await sharp({ create: { width: 1024, height: 1536, channels: 3, background: "#5d4374" } }).png().toBuffer();
  const provider = vi.fn(async (_url: string, _request: RequestInit) => Response.json({ data: [{ b64_json: input.toString("base64") }] }));
  vi.stubEnv("OPENAI_API_KEY", "provider-stub");
  vi.stubEnv("CAMPAIGN_BANNER_AI_PROMPT", preset);
  vi.stubGlobal("fetch", provider);
  try {
    const banner = await generateBannerArtwork();
    expect(await sharp(banner).metadata()).toMatchObject({ width: 960, height: 1280 });
    expect(provider).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(provider.mock.calls[0][1].body))).toMatchObject({ prompt: preset, size: "1024x1536" });
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
