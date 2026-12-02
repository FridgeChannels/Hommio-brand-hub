import { probeToki, tokiConfigFromEnv } from "../src/integrations/toki-client.js";

const config = tokiConfigFromEnv();
if (!config) {
  console.log("还不能测。放入 TOKI_API_KEY。地址默认 https://api.buildwithtoki.com，Manage API 路径若不同，再设 TOKI_API_URL。");
  process.exit(0);
}

const result = await probeToki(config);
console.log(`Toki 响应 ${result.status}`);
console.log(result.body);
if (!result.ok) process.exit(1);
