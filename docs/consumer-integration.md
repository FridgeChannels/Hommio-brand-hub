# 消费者端对接清单

2026-12-01。品牌后台的功能在 `docs/brand-console-build-plan.md` 和 `docs/development-list.md`。表在 `docs/hommio-schema.md`。会员登录的约定在 `docs/membership-consumer.md`。埋点名字在 `docs/dashboard-metrics.md`。本文只写消费者项目明天要接的功能、接口和表。

消费者项目不连接数据库，也不使用服务端密钥。它只调用下面的 HTTP 接口。服务端根据 SN 找到品牌、渠道和箱子，再读写表。

`/api/hommio/*` 是内存样例，不是这套接口。不要把消费者项目接到那里。

## 已经有的

| 用途 | 方法 | 路径 | 说明 |
| --- | --- | --- | --- |
| 开始 Shopify 顾客登录 | GET | `/auth/shopify/customer/start?sn=` | 只用于 DTC。也接受 `tag_id` 或 `magnet_id`。Amazon 不走这里 |
| 登录回调 | GET | `/shopify/customer/callback` | 由 Shopify 跳回。消费者页面不自己拼 |
| 解除登录 | GET | `/auth/shopify/customer/unlink?sn=` | 解除这张卡上的 Shopify 顾客 |
| 当前登录 | GET | `/api/consumer/me` | 未登录是 401。已登录返回 `loggedIn`、`shopifyCustomerId`、`email`、`shopDomain`、`magnetId`。没有会员等级 |

## 消费者接口

卡片 Banner 和 Campaign 问卷已在代码中接入。其余小节为待接接口约定。

所有路径里的 `:sn` 是卡号。服务端拒绝不存在的 SN。消费者不传 `customer_id`。

### 1. 打开卡片

持卡人打开这张卡时，首页按优先级显示该卡当前命中的已发布 Banner，每个 Campaign 一张图和一个链接，最多五条。`banners` 为空时继续使用原首页内容。

`GET /api/consumer/cards/:sn`

响应：

```json
{
  "sn": "CARD-1",
  "channel": "dtc",
  "boxCode": "BOX-A",
  "banners": [
    { "campaignId": "…", "priority": 1, "imageUrl": "https://…", "alt": "…", "targetUrl": "https://…" }
  ]
}
```

`targetUrl` 由服务端附上该渠道的 `hommio_tracking.tag`。

读取 `hommio_card`、`hommio_box`、`hommio_order_channel`、`hommio_campaign`、`hommio_audience_rule`、`hommio_content_block`、`hommio_dimension_value` 和 `hommio_tracking`。此处只读取配置，`open_card` 随埋点接口接入。

### 2. 埋点

页面上的动作都走这一条。名字和 `properties` 用 `docs/dashboard-metrics.md` 里的表，缺字段的指标会空着。

`POST /api/consumer/cards/:sn/events`

```json
{ "name": "outbound_jump", "properties": { "tag": "utm_source=hommio", "product_id": "..." } }
```

服务端写入 `hommio_event`：`customer_id`、`sn`、`channel`、`name`、`occurred_at`、`properties`。`channel` 由卡决定，请求里不传。

| 持卡人做的事 | name | properties |
| --- | --- | --- |
| 打开卡片 | `open_card` | 无 |
| 看到推荐商品 | `product_impression` | `product_id` |
| 点击推荐商品 | `recommendation_click` | `product_id` |
| 离开去店铺、商品、券或链接 | `outbound_jump` | `tag`，以及实际有的 `product_id`、`coupon_id`、`link_id` |
| 兑换券 | `claim_coupon` | `coupon_id` |
| Quikr 搜索 | `quikr_search` | `query`，`outcome` 为 `hit` 或 `none` |
| 点开一条搜索结果 | `quikr_open` | `query`，`candidate_id` |
| 使用工具 | `tool_use` | `tool` |
| 点社区商品 | `community_product_click` | `post_id`，`product_id` |
| 交卷 | `complete_survey` | `survey_id` |

`tag` 用打开接口或跳转接口返回的那个，不由页面另造。

### 3. Quikr

持卡人说一句话。服务端只在这份渠道说明里选一条。选不中就说找不到。页面展示解释和这一条，等人点了才离开。

`POST /api/consumer/cards/:sn/quikr`

```json
{ "text": "strawberry" }
```

响应就是现在品牌预览已经使用的形状：

```json
{
  "found": true,
  "explanation": "Strawberry is a product in this guide.",
  "result": { "id": "...", "source": "product", "title": "Strawberry", "url": "https://..." },
  "autoNavigate": false,
  "cancelApiCalled": false
}
```

`found` 为 false 时 `result` 是 null。`autoNavigate` 永远是 false。`cancelApiCalled` 永远是 false。商品 `url` 由服务端附上追踪串。退订、跳过、换品、改频率都是品牌填好的链接，不调用 Recharge。

读：`hommio_quikr_document` 里该品牌、该渠道已保存的条目。

写：服务端再写 `quikr_search`。持卡人点开结果时，页面再调埋点接口写 `quikr_open`。

### 4. 购物清单

一项只属于这张卡。同箱另一张卡看不到。

`GET /api/consumer/cards/:sn/shopping`

`POST /api/consumer/cards/:sn/shopping`

```json
{ "label": "oat milk" }
```

读、写：`hommio_list_item`。写入后再写 `hommio_dimension_value`，`dimension_key = shopping_ingredient`，`value` 是这项文字。

### 5. 问卷

仅列出该卡当前命中的 Campaign 奖励问卷。一次正式提交后，同一个 SN 和 Survey ID 的入口会收起。正式提交使用该卡上已验证的 Shopify 顾客会话。

`GET /api/consumer/cards/:sn/surveys`

返回 `surveys`（问卷的 `id`、`title`、`questions` 和 `couponTitle`）、`pending`（当前登录用户待发券的问卷 ID）和 `rewards`（该用户已发的券及 `surveyId`）。每道题包含 `id`、`prompt`、`required` 和 `options`。

`POST /api/consumer/cards/:sn/surveys/:surveyId`

```json
{ "answers": [{ "questionId": "...", "option": "Strawberry" }] }
```

返回 `state`（`issued`、`failed` 或 `completed`）。已记录 Campaign 提交的重试可发送空对象，沿用该次答卷和应发的券。成功发放后从 `rewards` 回读券钱包。

写入 `hommio_survey_response` 和 `hommio_campaign_survey_completion`，通过既有 FC 券码池发放并关联 `fc_coupon_assignment`。这条路径的动作是自动发券。第 6 节的兑换接口独立处理兑换。

### 6. 优惠

已有兑换使用独立入口。

`POST /api/consumer/cards/:sn/coupons/:couponId/claim`

DTC 发码仍用现有 `fc_coupon_campaign` / `fc_coupon_code`，不新建一套码。响应里如果有跳转地址，服务端附上追踪串。页面再写 `claim_coupon`。人离开时写 `outbound_jump`，`properties.coupon_id` 带上这张券。

不向 Shopify 或 Toki 查询这张券有没有核销。

### 7. 社区

只读已经入库的帖子和评价。消费者项目不抓取。

`GET /api/consumer/cards/:sn/community`

一条内容用这七项：来源、作者、正文、图片、关联商品、时间、原文。图片可以空。DTC 只出 `instagram`、`x`、`product_review`。Amazon 只出 `amazon_review`。评价带 4 星或 5 星。商品链接用 `hommio_product.url` 再附上追踪串。

读：`hommio_community_post`、`hommio_product`、`hommio_tracking`。

点商品时写 `community_product_click`。

### 8. 积分

`GET /api/consumer/cards/:sn/points`

Toki 未接：返回 `hommio_point_ledger` 里这张卡的合计。Toki 已接：不返回 Hommio 余额。完成动作只写 `hommio_action_report`。向 Toki 取等级和积分合计的字段还没有，接口里不要猜。

### 9. 会员

只在 DTC，并且品牌的 Shopify 已绑定。流程以 `docs/membership-consumer.md` 为准。

消费者登录后已经能从 `/api/consumer/me` 拿到 `shopifyCustomerId` 和 `email`。还要补一次绑定，让这张卡记住这个人：

`POST /api/consumer/cards/:sn/identity`

```json
{ "shopifyCustomerId": "...", "email": "..." }
```

不传会员等级。等级由 Hommio 以后拿这个账号去 Toki 查，写成 `hommio_dimension_value`，`dimension_key = membership_tier`。字段到来之前，这一步只保存 SN 和账号，不写等级。

Amazon 不调用这个接口。

## 消费者项目不要做的

- 不调用 Recharge，不使用 Recharge 的邮件链接。
- 不提交归因金额，不写 `hommio_attribution_report`。金额由品牌后台每天从 Shopify 归因或 Amazon Attribution 导入。
- 不把 Klaviyo 事件写进 Dashboard。
- 不抓社区内容，不保存授权邮件。
- 不在卡上展示 Hommio 自造的会员徽章。
- 不把活动内容写进 `magnet_brand_param`。

## 对接顺序

1. 打开卡片，确认活动中的卡和默认卡看到的块不同，并出现 `open_card`。
2. 埋点接口。推荐点击和离开各写一行，Dashboard 能按天画出 Household。
3. Quikr。说一句说明里有的话，得到一条；说一句没有的，`found` 为 false，页面不跳。
4. 购物清单。一张卡能看见自己的项，同箱另一张卡看不见。
5. Shopify 登录和身份绑定。响应里仍然没有等级。
6. 问卷、优惠、社区、积分。问卷要等 `repeat_days`、`options`、`submission_id` 进表后再接提交。
