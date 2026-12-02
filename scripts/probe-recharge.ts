import { probeRecharge, rechargeConfigFromEnv } from "../src/integrations/recharge-client.js";

const config = rechargeConfigFromEnv();
if (!config) {
  console.log("还不能测。在环境变量里放入 RECHARGE_API_TOKEN 后再运行。");
  console.log("令牌需要 read_subscriptions。创建位置：Recharge 后台 → Apps → API tokens。");
  process.exit(0);
}

const result = await probeRecharge(config);
console.log(`Recharge 可测。样本订阅 ${result.sampleCount} 条。`);
