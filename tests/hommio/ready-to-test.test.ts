import { describe, expect, it, vi } from "vitest";
import { probeRecharge, rechargeConfigFromEnv, rechargeHeaders } from "../../src/integrations/recharge-client.js";
import { probeToki, tokiConfigFromEnv, TOKI_API_ORIGIN } from "../../src/integrations/toki-client.js";
import { costPerCall, QUIRK_MODEL_OPTIONS } from "../../src/hommio/quikr-model.js";

describe("密钥没到时的准备", () => {
  it("Recharge 和 Toki 在没有密钥时不发请求", () => {
    expect(rechargeConfigFromEnv({})).toBeNull();
    expect(tokiConfigFromEnv({})).toBeNull();
  });

  it("Recharge 探测使用 v2 和令牌头，并读回订阅条数", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ subscriptions: [{ id: 1 }] }), { status: 200 }));
    const result = await probeRecharge({ apiToken: "token" }, fetchImpl);
    expect(result).toEqual({ ok: true, sampleCount: 1 });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe("https://api.rechargeapps.com/subscriptions?limit=1");
    expect(init?.headers).toMatchObject(rechargeHeaders("token"));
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
