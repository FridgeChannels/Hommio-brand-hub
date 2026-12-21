import { describe, expect, it, vi } from "vitest";
import { probeToki, tokiConfigFromEnv, TOKI_API_ORIGIN } from "../../src/integrations/toki-client.js";
import { costPerCall, QUIRK_MODEL_OPTIONS } from "../../src/hommio/quikr-model.js";

describe("密钥没到时的准备", () => {
  it("Toki 在没有密钥时不发请求", () => {
    expect(tokiConfigFromEnv({})).toBeNull();
  });

  it("Toki 使用商家 Bearer 和只读活动端点验证 Key", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ activities: [] }));
    const result = await probeToki({ apiKey: "key", apiUrl: TOKI_API_ORIGIN }, fetchImpl);
    expect(result.ok).toBe(true);
    expect(fetchImpl.mock.calls[0][1]?.headers).toMatchObject({ Authorization: "Bearer key" });
    expect(fetchImpl.mock.calls[0][0]).toBe("https://api.buildwithtoki.com/external/activities");
  });

  it("Quikr 一次便宜模型调用不到一美分，一万次大约两毛五", () => {
    const price = QUIRK_MODEL_OPTIONS[0];
    expect(costPerCall(price)).toBeCloseTo(0.000024, 6);
    expect(costPerCall(price, 10_000)).toBeCloseTo(0.24, 2);
  });
});
