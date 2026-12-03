import { probeToki, tokiConfigFromEnv } from "../src/integrations/toki-client.js";

const config = tokiConfigFromEnv();
if (!config) {
  console.log("还不能测。放入 TOKI_API_KEY。检查会读取 Toki 官方商家接口的活动列表。");
  process.exit(0);
}

const result = await probeToki(config);
console.log(`Toki 响应 ${result.status}`);
console.log(result.body);
if (!result.ok) process.exit(1);
