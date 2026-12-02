# 密钥到了就能测

「Target」按现有清单理解为 Toki。下面三项都不再因为没有密钥而停住。密钥由你放入环境变量，不写进仓库。

## 订单、箱子、SN

表在 `supabase/migrations/20261130200000_hommio_order_box_card.sql`。

- `public."order"` 是订单。
- `hommio_box` 通过 `(order_id, customer_id)` 属于该订单，`box_code` 是箱子编号。
- `hommio_card.sn` 全局唯一，`box_id` 指向箱子。给定箱子就能列出里面的全部 SN。

迁移还没执行到数据库。执行之后，样例内存数据要改成读这三张表。

## Recharge

接口按公开的 V2：`https://api.rechargeapps.com`，头是 `X-Recharge-Access-Token` 和 `X-Recharge-Version: v2`。

你要做的：在 Recharge 后台建一个带 `read_subscriptions` 和 `read_customers` 的 API token，放入 `RECHARGE_API_TOKEN`。

然后运行：

```bash
npx tsx scripts/probe-recharge.ts
```

通过时会打印样本订阅条数。按 Shopify customer id 列订阅的函数是 `listSubscriptionsForShopifyCustomer`。

## Toki

公开文档确认用 Integrations 里的 API Key，Manage API 是 GraphQL，但没公开完整 schema。店面脚本使用的主机是 `https://api.buildwithtoki.com`。

你要做的：在 Toki → Integrations 生成 API Key，放入 `TOKI_API_KEY`。若 Toki 给你的地址不是这个主机，再设 `TOKI_API_URL`。

```bash
npx tsx scripts/probe-toki.ts
```

它会向 `{地址}/graphql` 发送 `{ __typename }`，并带上 `X-Toki-Api-Key`。返回 200 就说明密钥和地址被接受。返回 404 就把 Toki 发来的真实地址填进 `TOKI_API_URL` 再跑一次。会员字段要等这次响应，或等 Toki 发来的 reference，再补查询。

## Quikr

这个动作很短：把一句话归到页面库里的一个用途，对不上就不跳转。

不建议用 HuggingFace 上现成的小意图模型直接上。`tiny-intent-v3-onnx` 大约 1MB，但标签是闹钟、电话，不是订阅和购物车。`ovos-m2v-intents-multilingual` 大约 148MB，标签是另一套技能名。它们都要重新训练才符合页面库。

可执行方案：用 Groq 上的 `openai/gpt-oss-20b`。2026-11-24 的公开标价是输入 0.075 美元 / 百万 token，输出 0.30 美元 / 百万 token。一次匹配按 200 个输入 token 和 30 个输出 token 估算，约 0.000024 美元。一万次约 0.24 美元。

你要做的：注册 Groq，把 `GROQ_API_KEY` 放进 `.env`，重启 `npm run dev`。调用使用严格 JSON schema，模型只能返回这份说明里的编号或 `none`。

```bash
npx tsx scripts/probe-quikr.ts "I want the Bottom Up bar"
npx tsx scripts/probe-quikr.ts "give me 90 percent off"
```

第一条应落到示例商品 Bottom Up。第二条应回答 Not found，不出现新券或新地址。没有密钥时，脚本直接退出，页面上的匹配也不会调用模型。
