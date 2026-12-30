# 消费者端对接清单

2026-12-17 · Quikr 推荐商品通过 `GET /records?view=quikr` 读取本卡的券及积分。DTC 非 Toki 的可用券和可获取优惠可附 `restrictions`，`discountTarget` 为 `order` 或带本卡商品 ID 列表 `productIds` 的 `product`。订购数量及金额门槛在 `minPurchaseQuantity`、`minPurchaseAmount`、`currencyCode`。缺失范围时跳过该券。后台部署后用 Sync coupons 更新既有 Shopify 券，普通 `/records` 保持原合同。
- 2026-12-18 H04。本机工程卡双浏览器实测手填新增、重复、改名和旧修订冲突。4 笔分别关联 1、0、1、0 个业务子操作。另一次丢回执从原号恢复，实际增量 1 条。品牌页面 Vanilla 匹配卡 1 张。 [双设备操作与逐笔证据](intelligence/2026-12-17/p0a-list-submit.md)

- 2026-12-18 H06b。工程卡 Quikr 手输原话与已提交原音通过浏览器、原件库和私有 Storage 逐笔对账；取消未发送，原件重投不重复。录音已收与转写结果分开，来源始终归卡。 [本机原件与实证](intelligence/2026-12-17/p0a-quikr-original.md)

- 2026-12-18 H03b。本机登记卡登录只取店内 Customer ID。Klaviyo 成员由同店、同人、有效双 ID 依据和用途核验，品牌受众估算切换到同一依据。服务角色读得 VIP；同卡两人、撤销及过期按未知处理。合成数据已回滚。真店依据来源、品牌页面非空数及上线兼容待验。 [身份与成员实证](intelligence/2026-12-17/p0a-identity-evidence.md)

系统用户可见时间采用 `America/New_York`。消费者 API 继续返回可解析的绝对时间戳。仅含日期的值保留该日历日期，积分下一次可获得时间以美东日或月边界为准。

2026-12-02 最新产品确认。品牌及渠道从卡的正式登记解析，无须 SN 对应 ASIN。选箱和选行为都是 Campaign 的圈人条件；显式“全部卡”涵盖所选渠道的仓内/已发登记卡。Amazon 消费者仅四项：For You、Shopping List、Quikr、Community。去除钱包底栏、找券、账号导向券包的入口，Amazon 社区仅展示本品牌 Amazon 商品的真实好评。菜谱内容可复用，商品搭配读取必须按品牌和卡渠道共同隔离。当前路由、接口差距与待做验收记录在 [菜单合同](brand-hub-menu-contract.md)。

- For You 每次打开或切回都读取登记卡的当前结果。`banners` 在已发布、当前时间处于排期且受众匹配的 Campaign Banner 中按既有排序取前五张。只计可展示的图片。Audience = All 适用于当前品牌和渠道内所有登记卡，仍遵守正常活动的排期和排序。商品 Banner 带 `destinationType: "product"` 和 `productId`，跳转取当前渠道商品的 `url`。活动页带 `destinationType: "activity"`，跳转取品牌保存的 HTTPS 地址。DTC 的标准商品 Banner 和独立 `products` 先在 Hommio 打开 Shopify 商品组件。活动页和其他目标直接按出站合同打开。
- 有有效的 Campaign Banner 时仅返回 1–5 张活动图。无有效活动图时，`banners` 只返回同品牌的单张 Default Banner。DTC 与 Amazon 共用品牌已保存的图片，无人群及排期限制。未替换的账户沿用有效的旧渠道默认图（DTC 优先），没有旧图时使用 `/api/consumer/banner-media/default-banner.webp`。该图片走既有的消费者 API 代理。替换成功后，下次首页请求即用新图。
- Default Banner 的 Creative 保存后，共用图片和按钮文案随下一次首页响应返回。目的地按当前卡渠道读取。商品链接取该渠道当前有效商品，HTTPS 活动地址沿用现有出站归因，选择 No destination 时不带链接。
- 应用 Shopify Featured on For You 规则迁移后，Brand Hub 按绑定店铺及当前 DTC 规则自动生成最多五条 `products`。无评分继续用目录产生结果，消费者沿用 `products` 的返回顺序。目录成功同步或规则保存后，下次读取取得新顺序。
- DTC 和 Amazon 的 For You 及消费者画像预览使用当前 Banner 的 `background`（`#RRGGBB`）绘制图片周围的背景。Brand Hub 在确认上传的裁切图边缘识别代表色，多色边缘采用提取排序首项，并随 Banner 保存和发布。缺少背景值的历史图片及无可识别边缘色的上传使用消费者原有默认背景。

### Banner Review 交互预览

Brand Hub 使用 `/for-you-preview.html?component=banner` 预览当前 Banner 及其商品信息。品牌会话保护的预览接口按当前渠道解析目标，组件内的 Shop now 显示目标详情。预览读取配置，点击不记录预览日志。

### 12 月 2 日实卡验收更新

- `GET /api/consumer/cards/:sn/records` 的品牌外观来自 Settings → Brand identity。积分卡优先用 `appearance.wordmarkUrl`，其次 `appearance.logoUrl`，然后显示品牌名。`shopUrl` 是从品牌当前绑定的 Shopify URL 解析的通用已领券购物入口，支持现有归因规则。没有有效 Shopify 绑定时通用券隐藏购物按钮。Shopify 专属券使用下文的券级地址规则。
- 搜索对已经通过本卡目的地检查的条目先匹配完整标题。唯一命中直接返回品牌保存的结果，同名需要补充说明，其余请求沿用已配置的匹配服务。
- 实卡 Quikr 首屏调用 `GET /api/consumer/cards/:sn/quikr?view=menu`。返回正式卡的 sn、brand、channel、outboundPolicy 和 shortcuts（id、label）。Amazon 省略 coupons。选择商品时读取本卡首页目录，选择服务时再读取完整 Quikr 配置并依照当前归因设置解析链接。发布顺序为品牌后台、消费者端。
- `GET /api/consumer/cards/:sn/quikr` 返回五个快捷入口的 id、label、url。商品和券读取当前卡可访问的内容，订阅、物流、订单帮助读取品牌在对应渠道保存的服务地址。快捷按钮无需模型调用。语音使用浏览器识别，先显示可编辑文字，再由持卡人提交到原 POST 接口。
- 卡首页提供该品牌 DTC 的 `storefront.domain` 和 `storefront.origin`。后台 Products 的 Shopify product embed 验证公开店铺和主域。消费者购买以本文末尾的出站归因合同为准。结账由 Shopify 接管。
- DTC 产品入口可以使用 `/p/:sn/store?product=<目录 ID>`。缺少商品地址时，`GET /api/consumer/cards/:sn/product?productId=<目录 ID>` 按登记卡的品牌和渠道查有效商品，返回 `{product: {id, title, imageUrl, price, url}}`。`url` 可为空，商品名称、图片和价格先展示。响应有 `lookupStore: true` 时，客户端另用 `view=destination` 按 Shopify 商品 ID 查询当前绑定店铺的公开地址，沿用店面与归因校验。
- 头像请求 `GET /me`。访客响应中的 `canConnect` 取决于该卡品牌的有效店铺、顾客客户端和公开 HTTPS 消费者回调。Shopify 成功、取消或暂不可用均回到本卡券包。后台 Shopify 设置分别给出旧 FC 回调和已登记磁贴的回调；本地 HTTP 入口支持访客和页面测试，真实授权必须从已登记的 HTTPS 消费者站点开始。

## 2026-12-02 · 正式磁贴入口与手机会话

消费者从 `/p/:sn` 及既有卡内业务深链访问，品牌服务提供同源 `/api/consumer/cards/:sn` 校验及读取。2026-12-09 起，消费者站点根路径、`/t/:sn`、`/tap/:sn`、首页查询参数、其他非开放路径及未登记或无权限的卡显示 “This page is unavailable”，并提示重新碰触磁贴。临时读取失败允许重试。独立后台预览沿用原有嵌入来源检查。下方 12 月 1 日关于身份直接绑卡、未来接口形状和 FC 登录的说明是此前的设计。新版以本节为准。

| 方法与相对路径（以卡 API 为根） | 功能与归属 |
| --- | --- |
| GET 根路径 | 返回 sn、brand、channel、banners 和独立 products。只返回正式装箱、已指定订单渠道且实体品牌一致的卡。 |
| GET /shopping · POST /shopping | 全部使用同卡的浏览器共享清单。写入传 operationId、id、action。add 传 label，edit 传 label、purchased、revision，remove 传 revision。成功返回 items，新行 revision 为 1；过期修改返回 409。 |
| GET /records | My coupons 按正式卡返回品牌、渠道、适用的积分、已发券、可解锁的优惠及店铺地址。读取和领取均无需绑定 Shopify。 |
| GET /me | 券包右上角头像内的可选 Shopify 账号。只认当前浏览器与这张卡的有效会话。未绑定返回 connected=false，页面继续显示 /records。 |
| GET /connect | DTC 的 Shopify Customer Account OAuth。完成后回当前卡的券包；Amazon 无此入口。 |
| POST /disconnect | JSON 请求。只撤销当前浏览器与当前卡的 Hommio 会话。店铺自身的登录由 Shopify 管理。 |
| POST /coupons/:couponId/claim | 同源 JSON 请求。按品牌、渠道、积分门槛、库存和卡号检查，成功后读取 /records 获取已发券。积分作为门槛，领取后保留余额。 |
| GET /community · POST /community | 按卡渠道返回帖子、主题、当前卡收藏标记和关联商品图/价/链接。POST 传 postId 和 saved 表示目标状态，同卡跨设备共享。 |
| POST /quikr | 按正式渠道读品牌说明，返回零或一个可访问结果。 |
| POST /events | 真实打开、商品与跳转事件。id 使用操作 UUID。渠道由服务端决定。 |

DTC 的清单读取及修改响应、社区读取响应都包含 `sn`、`brand`、`channel`、`outboundPolicy`。核实卡后在本页返回数据，品牌展示和链接归因与首页共用已保存配置。旧环境响应没有卡身份时，消费者用原首页身份读取；现有业务字段可继续单独读取。社区收藏写入响应仍返回 `postId` 和 `saved`。

数据库安装 `hommio_card_community_read` 后，DTC 社区读取一次取得卡归属和可见帖子。服务端仍按原公开合同转换商品链接及标题，老库仍使用现有读取。

DTC 的 `GET /shopping?view=list` 先返回公开卡身份、`items` 及 `detailsDeferred: true`。消费端随后可通过当前卡的 `GET /shopping` 补读菜谱和推荐；所有写入仍走原 POST 路径。旧环境忽略 `view` 时沿用完整响应。

安装 `20261205055600_hommio_card_kitchen.sql` 后，购物清单返回 `kitchenVersion: 1`，条目附带 `kitchen`（手写量、菜谱份量来源和待购顺序）。同一购物 POST 接收 `action: "batch"`、操作 UUID、当前条目 ID 对修订号的 `expected` 映射和 `changes`。各变化继续使用 add、edit、remove；新增和编辑提供当前条目的 `kitchen`。事务核对同卡清单版本后一次提交，冲突返回 409。旧调用方继续使用逐项合同。旧库逐项保存时不持久化菜谱份量来源。

DTC 根路径及 Hommio 的 `GET /records` 使用各自带卡归属的一次数据库读请求，沿用现有公开响应。For You 冷开和底栏切入消费本次真实结果。收到同卡 DTC 首页后提前加载该次首张 Banner 图。存于已配置 Supabase 公开 `product-images` 桶的首图可以走同源 `/api/consumer/banner-media/`，服务端短时复用公开图片字节。Hommio DTC 首页的 `hasReadyCoupon` 用本卡实际可用券决定快捷入口，浏览器点开券包时按现有接口读完整记录。没有该字段的 DTC 响应在图片结束后再查询快捷入口。顾客头像和 Toki 会话使用原有入口。数据库先安装只读读取函数，再发布品牌后台和消费者端。

部署 `hommio_card_shopping_list` 后，服务端以一次数据库查询完成轻量响应。HTTP 字段、排序和 404 保持同一合同。数据库尚未安装函数时走原轻量读取。

生产部署须让消费者站点的 `/api/consumer/*` 请求到达品牌服务，设置 `HOMMIO_CONSUMER_ORIGIN` 为消费者站点 HTTPS origin，并在该店铺 Customer Account 应用允许 `<origin>/api/consumer/shopify/callback`。开发可使用同源 Vite 代理。普通购买链接没有 Shopify 顾客号、访问令牌或购物者身份。旧 FC 的 OAuth 和钱包由原入口继续负责，旧卡绑定不会转换成新手机会话。

消费者应用默认启用已登记卡入口。品牌端切换时设置 `HOMMIO_CONSUMER_ORIGIN`。旧 FC 的登录、解绑和已开始的旧授权回调会把已登记卡带回本机账号页；旧 tap 查询不再返回其历史顾客号。旧卡继续使用既有入口。

验证购买跳转时，在手机 A 和 B 分别打开同一 SN。A 登录后 B 可以改清单并打开同一商品。B 在店铺的登录状态取决于 B 浏览器与该店铺已有的会话。刷新、无痕窗口、退出和换卡应分别验收。真实回调需要 Shopify 测试店与已加入允许列表的 HTTPS 回调地址。

2026-12-01。品牌后台的功能在 `docs/brand-console-build-plan.md` 和 `docs/development-list.md`。表在 `docs/hommio-schema.md`。会员登录的约定在 `docs/membership-consumer.md`。埋点名字在 `docs/dashboard-metrics.md`。下文保留此前的设计记录。

消费者项目不连接数据库，也不使用服务端密钥。它只调用下面的 HTTP 接口。服务端根据 SN 找到品牌、渠道和箱子，再读写表。

`/api/hommio/*` 是内存样例，不是这套接口。不要把消费者项目接到那里。

## 此前版本的 FC 接口

| 用途 | 方法 | 路径 | 说明 |
| --- | --- | --- | --- |
| 开始 Shopify 顾客登录 | GET | `/auth/shopify/customer/start?sn=` | 只用于 DTC。也接受 `tag_id` 或 `magnet_id`。Amazon 不走这里 |
| 登录回调 | GET | `/shopify/customer/callback` | 由 Shopify 跳回。消费者页面不自己拼 |
| 解除登录 | GET | `/auth/shopify/customer/unlink?sn=` | 解除这张卡上的 Shopify 顾客 |
| 当前登录 | GET | `/api/consumer/me` | 未登录是 401。已登录返回 `loggedIn`、`shopifyCustomerId`、`email`、`shopDomain`、`magnetId`。没有会员等级 |

## 消费者接口历史设计与上游 Campaign 预览

正式注册磁贴按文首合同读取首页。上游 Banner 预览和问卷发券为独立联调项，下方保留它们的接口设计。

所有路径里的 `:sn` 是卡号。服务端拒绝不存在的 SN。消费者不传 `customer_id`。

### 1. 打开卡片

持卡人打开这张卡时，首页按优先级显示该卡当前命中的已发布 Banner，每个 Campaign 一张图和一个链接，最多五条。未命中可展示的活动时，`banners` 使用文首约定的品牌默认图。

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
{ "id": "d92e048e-b9db-4562-8bac-c84fbe77d34e", "name": "product_impression", "properties": { "product_id": "d92e048e-b9db-4562-8bac-c84fbe77d340" } }
```

服务端写入 `hommio_event`：`customer_id`、`sn`、`channel`、`name`、`occurred_at`、`properties`。`channel` 由卡决定，请求里不传。

登记 DTC 卡的 For You 推荐商品至少一半进入视口后发送 `product_impression`。同一页面停留内，同一卡及商品只发送一次。服务端按事件 `id` 去重，并核实商品在本品牌已发布的 DTC 推荐名单且状态可以展示。

| 持卡人做的事 | name | properties |
| --- | --- | --- |
| 打开卡片 | `open_card` | 无 |
| 看到推荐商品 | `product_impression` | `product_id` |
| 点击推荐商品 | `recommendation_click` | `product_id` |
| 离开去店铺、商品、券或链接 | `outbound_jump` | `tag`，以及实际有的 `product_id`、`coupon_id`、`link_id` |
| 兑换券 | `claim_coupon` | `coupon_id` |
| Quikr 搜索 | `quikr_search` | `query`，`outcome` 为 `hit` 或 `none`。DTC 增加 `result_ids` |
| 点开一条搜索结果 | `quikr_open` | `candidate_id`。DTC 可带 `search_id`，服务端按核验后的来源补写 `query` |
| 使用工具 | `tool_use` | `tool` |
| 点社区商品 | `community_product_click` | `post_id`，`product_id` |
| 交卷 | `complete_survey` | `survey_id` |

`tag` 用打开接口或跳转接口返回的那个，不由页面另造。

### 3. Quikr

DTC 的 `POST /api/consumer/cards/:sn/quikr` 成功保存搜索事件后回传 `searchId`，并沿用原搜索响应。点开服务端返回的结果时，旧事件接口增加 `properties.search_id`。服务端核验结果属于该次搜索及已登记卡。展开商品目录时，此次搜索的候选标识沿用商品目录入口，商品跳转继续使用原商品 ID。浏览器无需随打开事件传搜索词。旧响应和直接快捷入口可沿用不带此字段的打开事件。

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

`found` 为 false 时 `result` 是 null。`autoNavigate` 永远是 false。`cancelApiCalled` 永远是 false。商品 `url` 由服务端附上追踪串。退订、跳过、换品、改频率都是品牌填好的链接。

读：`hommio_quikr_document` 里该品牌、该渠道已保存的条目。

写：服务端再写 `quikr_search`。持卡人点开结果时，页面再调埋点接口写 `quikr_open`。

### 4. 购物清单

搭配商品统一使用 Add to shopping list，加入后显示 Added to shopping list.，可沿用原 Undo 操作。按钮的可访问描述提供当前商品名称。

一项只属于这张卡。同箱另一张卡看不到。

`GET /api/consumer/cards/:sn/shopping`

`POST /api/consumer/cards/:sn/shopping`

```json
{ "label": "oat milk" }
```

读、写：`hommio_list_item`。写入后再写 `hommio_dimension_value`，`dimension_key = shopping_ingredient`，`value` 是这项文字。

已发布购物清单积分规则时，DTC 卡的成功新增与积分在同一事务提交。重试使用原 `operationId` 不重复计分。钱包仍通过 `GET /records` 读取当前卡余额，修改或删除清单项不产生或撤回积分。Amazon 不产生这项积分。

对于已发布启用的 DTC 活动规则，`POST /events` 的 `open_card` 每卡每个 UTC 日最多计一次，`recommendation_click` 的 `properties.product_id` 必须是当前卡可打开的正式首页商品，同日同商品只计一次。首次正式领券分配和积分在同一事务提交，已有券重试不发分。客户端沿用钱包余额 `GET /records`，积分值由服务端计算。

### 5. 问卷

仅列出该卡当前命中的 Campaign 奖励问卷。一次正式提交后，同一个 SN 和 Survey ID 的入口会收起。正式提交使用该卡上已验证的 Shopify 顾客会话。

`GET /api/consumer/cards/:sn/surveys`

返回 `surveys`（问卷的 `id`、`title`、`questions` 和 `couponTitle`）、`pending`（当前登录用户待发券的问卷 ID）和 `rewards`（该用户已发的券及 `surveyId`）。每道题包含 `id`、`prompt`、`required` 和 `options`。`questionType` 取 `single_choice`、`multiple_choice`、`text_input` 或 `rating`。旧单选可省略类型。`ratingScale` 只用于评分题，范围从 1 到所配置的最高分。文本和评分题的 `options` 为空数组。

`POST /api/consumer/cards/:sn/surveys/:surveyId`

```json
{
  "answers": [
    { "questionId": "single-id", "option": "Strawberry" },
    { "questionId": "multiple-id", "options": ["Recipes", "Offers"] },
    { "questionId": "text-id", "text": "More seasonal recipes" },
    { "questionId": "rating-id", "rating": 4 }
  ]
}
```

每道已回答的题提交一个对象，按题型携带一个答案字段。单选和多选必须来自题目选项，多选至少选一项，评分为范围内的整数，文本去掉前后空白。未答的选答题省略。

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

- 订阅管理由品牌门户处理，只展示品牌提供的链接。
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

## 2026-12-02 · 消费者购买归因

正式卡先由 `hommio_card_context` 解析 SN 的真实品牌和订单渠道。首页、购物清单、社区、券包及 Quikr 的外部目的地由同一个服务端 resolver 处理。首页及券包返回 `outboundPolicy: 1`。客户端只在存在该标记的正式卡上启用商业外链。缺少有效追踪配置、目的地未验证或未知品牌时返回空链接或卡片 404。无正式品牌身份的预览及旧 FC 券包会保留券码，购买链接停用。Shopify Customer Account OAuth 使用既有认证协议与回调。

- Shopify/DTC：目标必须是该品牌已验证的公开店铺 origin 或有效连接的 Shopify 店铺。使用 `hommio_tracking(customer_id, 'dtc').tag`，需要非空 `utm_source`。旧自动样例 `utm_source=hommio` 视为未配置。清除目标上全部旧 UTM（含大小写变体），再附加品牌配置中的 UTM。保留原始折扣、商品路径、变体、同源返回路径和 fragment。
- Amazon：在 `hommio_tracking(customer_id, 'amazon').tag` 保存 Amazon Ads 导出的完整静态直达归因 URL。必须含 Amazon Attribution 的 `maas`，市场必须一致。仅复制归因参数 `maas`、`ref_`、`aa_*` 和 Amazon Ads 生成的 `tag=maas`。旧 `tag=hommio-20` 以及纯联盟 `tag` 无效。保留目标的 ASIN、卖家、选项和 fragment，不接受短链。带未替换宏的 Amazon Ads URL 需改用静态链接。Amazon 卡上经 SP-API 同步且在最近成功同步中对该卖家可购买的商品，是可验证的直达链接；缺少同站点归因时仍可跳转。保留 `smid`，停用卖家账号或下架后停用链接。Amazon 根据买家的地区、配送地址和当时供应决定实际的 Featured Offer。
- 社区 Instagram/X 原帖使用对应平台的直接帖子链接，并去掉跟踪参数。店内评价和 Amazon 评价用同一个购买归因规则。第三方活动页、第三方 Quikr 服务域以及未知跳转域默认停用，直到有经过验证的发布合同。For You 仅为本品牌已验证店铺的标准 DTC 商品恢复 Shopify 商品组件。Buy now 用当前 Shopify 规格 ID 打开该店铺的 checkout cart permalink，并沿用经过服务端解析的 UTM 和折扣码。带指定 variant、fragment 或其他业务参数的链接照原地址打开，活动页、Amazon 和未配置组件的店铺也按原出站规则处理。
- `GET /shopping` 及清单写入成功的响应包含 `recommendations`。只推荐本卡当前已命中且有正向待购兴趣条件的已发布商品 Banner。旧规则沿用 Campaign 的 exact `shopping_ingredient`。新版 DTC 商品体验来自实际命中的分组，其中一条满足的筛选分支须有正向 Shopping List Interest。重复商品取最高活动优先级。预览菜谱沿用现有搭配规则。发布前应用 `20261205055800_hommio_dtc_shopping_campaign_recommendations.sql`。

### 正式卡 For You 的事实新鲜度（2026-12-02）

清单写入返回成功时，未购食材维度已在同一事务内更新。清单中有多个同名未购食材时，只要仍有一项就满足当前食材条件。For You 在直接打开和从别的模块回到首页时读同一 SN 的最新首页。卡端不持有全品牌活动清单或发布日的固定受众。活动期内可动态进入和退出，每一条有效匹配各贡献一张 Banner。持续停留在同一页面的跨设备推送不在本次验收内。菜单与实测记录见[菜单对照](brand-hub-menu-contract.md)。

2026-12-05 · 手机直达登记卡 For You 或点击底栏切回时，可在同源 `GET /api/consumer/cards/:sn` 加 `X-Hommio-Hero: inline`。当前 DTC 首张已匹配活动图有移动版本时，响应多一个可选的 `initialHeroImage`，值为完整的 WebP data URL。消费者用它绘制首张海报，解码失败或字段省略时使用同一活动的 `banners[0].imageUrl`。原图也用于普通读取、其他轮播图、旧素材和旧数据库。先部署 `20261205055200_hommio_dtc_home_hero.sql`。按当前卡归属、活动和渠道读取，品牌预览沿用既有入口。

### 正式卡购物清单菜谱（2026-12-02）

`GET/POST /api/consumer/cards/:sn/shopping` 附带所选品牌和渠道已发布的 `recipes`。菜谱给出 `id/title/body/imageUrl` 和 `ingredients[]`，每项给出 `name/amount/aliases/hint/product`，商品链接沿用正式购买合约。旧部署缺少菜谱读取函数时此字段可省略。消费者使用 `/p/:sn/shopping/recipes` 和 `/p/:sn/shopping/recipes/:recipeId` 浏览同卡菜谱。品牌从 **Resources → Recipes** 管理发布，购物项目仍由持卡人主动写入。

2026-12-03 V1.1 Quikr 品牌面板读 `/api/admin/quikr?view=shortcuts&delivery=1`，同时查看保存值和现有正式卡外链规则验证后的 `cardUrl`。空的 `cardUrl` 表示当前卡端不能打开。

### 2026-12-03 · 正式磁贴 Earn points

DTC 的 `GET /api/consumer/cards/:sn/earn-surveys` 返回当前卡可答的普通问卷 `{surveys:[{id,title,questions,points}]}`。点问卷用同卡 `POST /earn-surveys/:surveyId` 传 `{operationId,answers}`。题目字段和四种答案对象与第 5 节一致。服务端重新校验品牌、渠道、排期、人群、重填间隔及答案，成功返回 `{state:"completed",points}`。同一提交重试返回既有结果。问卷提交后重新读取问卷和积分。Campaign 的「问卷＋自动发券」保留独立交付合同。

2026-12-22 · D07 普通问卷自动发券（2026-12-22 已上线，实际交卷发券仅在隔离数据库验证）。自管 DTC 可只发券或同时发积分和券。符合条件的实体卡待答时不能从普通钱包提前领取对应券，其他卡沿用原资格。提交仍用 `POST /api/consumer/cards/:sn/earn-surveys/:surveyId`，成功响应不变，重新读取 `GET /api/consumer/cards/:sn/records` 查看券和积分，不需要第二次 claim。活动专属券可作为问卷奖励，积分门槛计入本次答题所得。同卡同券活动只发一次。首次应发但库存不足、券不可用或积分未达标时，服务端将 HC001 转为 HTTP 409，未保存答卷或积分。保留答案，满足条件后用原 operationId 重试。Toki、Amazon 及原 Campaign 专用提交流程保持不变。

账号任务按同卡 `GET /me` 的当前设备连接状态决定。已连接则收起；未连接点击打开账号面板，能力可用时由原 `GET /connect` 启动 Shopify，未配置回跳时面板显示状态。访客答卷独立可用。Earn points 不显示记忆游戏，不给账号连接承诺分值。

Earn points 的问卷继续由 `hommio_card_earn_page` 核对登记渠道并读取。2026-12-07 起券包两个页签的直达请求优先读取 `/records`。2026-12-21 起 Available 展示已发券及 `available=true`、`threshold=0` 的未领取优惠；Earn points 展示正门槛的可获取优惠。正门槛详情打开后才读取积分任务。领取继续通过原接口校验并显示真实已发券码。旧弹层链接在原券已无法获取时显示状态。Toki 店铺兑奖从同一层进入品牌的钱包链接。

2026-12-22 · F09 / F10。后台三种领取模式复用同一 `/records` 合同。直接领取及命中 Campaign-only 的优惠券返回 `threshold=0`，Available 支持余额未知时领取此类券，且无需积分任务；正门槛券继续在 Earn points 核对实际余额。未命中、暂停、失效或库存不足按实际资格排除／标记不可用。原领券接口在事务内重新核对资格并幂等发码，旧券资格保持原规则。

### 2026-12-07 · My coupons 积分动作进度

`GET /api/consumer/cards/:sn/earn-actions` 仅向登记 DTC 卡返回 `{provider,state,tasks}`。任务含 `key`、`state`，并按适用状态提供 `points`、`progress`、`target`、`unit`、`nextEligibleAt` 或购买 `productId`。页面并行读取动作和原问卷，积分余额／领券沿用 `/records`。品牌发布启用的正分动作才入任务，关闭发布后重新读取即移除。Toki 只通过验证会话读取同店会员，规则未同步可标 `syncing`，已受理等待回执标 `pending`。断线时保持原积分来源。月目标 2026 年 12 月按打开次数；从 2027-01-01 UTC 起改为 4 个不同 UTC 日期。达限后不展示可获得的分值。

Hommio 的已付款任务使用已发布、同店的 Shopify 商品。店铺先收到字段齐全且已验签的付款与更新通知，才允许发布该规则。`POST /purchase-intent` 从同卡已验证的顾客会话和 `{productId}` 返回 `{token,shop}`，条件不足返回空对象。消费者只把同店 token 追加到原 Checkout 的 `attributes[_hommio_purchase]`。Buy now 继续记录分析事件。验签的订单通知校验门店、实际付款、同店顾客、商品与一次性结账归属。全退、取消或退款后无合资格商品时冲销，部分退款后仍有合资格商品时保留。Toki 的独立店铺购买奖励由 Toki 管理，Brand Hub 的 Hommio 已付款动作在 Toki 来源不可启用。正式店需验证结账属性回传和取消／退款通知是否订阅及实际送达。[Shopify cart permalink 属性](https://shopify.dev/docs/apps/build/checkout/create-cart-permalinks#step-6-optional-add-conversion-tracking-information)

新版 Brand Hub Campaigns 按当前登录品牌及渠道写活动。首页通过 `hommio_home` 在独立商品区旁展示每个命中活动的一张 Banner。保存草稿暂存变更，暂停或结束后消费者下次打开或返回 For You 即退出该活动，恢复后的有效活动重新进入。品牌后台从 Settings → Preview 模拟画像，Campaign Review 中可用登记卡 SN 核对正式投放。

Amazon 登记 SN 的底栏为 For You、Shopping List、Quikr、Community。首页和 Quikr 都省略券包入口，旧 `/coupons` 或 `/me` 链接返回该 SN 的 For You，旧 Earn points 参数随旧地址清除。等待登记渠道时可使用四个共用入口，确认 DTC 后才出现底栏 Coupons。

同一 SN 的渠道确认后，切换底栏时沿用已确认渠道，目标页仍按原接口读取。换卡时按新 SN 重新确认渠道。

Recipes V1.0 的正式 `/shopping` 响应保留旧的 `body`、`ingredients[].amount` 与购物清单匹配合同。新版菜谱可附带 `description`、`totalTime`（分钟）、`servings`（原始份数）、`instructions[]`（`description/icon`）、`thumbnailUrl`，食材可附带 `quantity/unit/note/imageUrl`。这些字段对旧菜谱是可选的。菜谱默认的 `amount` 按原始份数输出。客户端支持份数时按原始 `quantity × 选择份数 ÷ servings` 计算展示量，保留原食材名称及别名用于清单匹配。品牌后台入口为 **Resources → Recipes**，渠道发布及正式卡路径沿用原合同。

### Brand Hub · Settings → Preview

品牌运营在 Settings → Preview 继承当前渠道，按已保存的 Audience 查看发布内容或直接应用所选 Banner 草稿。品牌后台通过 `/api/admin/profile-preview` 读取对应品牌的模拟首页，消费者应用在 `/for-you-preview.html` 内接收并绘制只读的 For You 数据，不访问登记卡会话。独立的实卡预览链接继续使用当前登记卡的只读结果。

### Brand Hub 的食谱预览

登录品牌在 `POST /api/admin/recipes?view=published&scope=preview&channel=dtc|amazon` 提交当前渠道已保存的食谱 ID。响应 `sn` 和 `recipeId`，沿同一消费者项目的 `/p/:sn/shopping/recipes/:recipeId` 路由显示。临时预览号只在当前服务进程存活 5 分钟，读取时仍校验该浏览器已登录同一品牌。只提供首页和购物清单的预览读取。购物清单响应包含预览号、品牌、渠道和模拟空清单。已保存草稿在当前预览会话以可渲染食谱返回。顾客事件丢弃，清单写入拒绝。购买跳转仅在正式登记卡流程使用。Brand Hub 的手机预览使用品牌后台与消费者同主机的 4180／5173 联调方式。

Recipes 列表和已保存编辑器都进入 Settings → Preview 的 `/brand/settings/preview`，从当前浏览记录取得所选食谱 ID 和入口。已有 `mode=recipe&id=…` 地址仍可打开。刷新按当前授权重新创建预览会话，返回编辑时重新读取已保存版本。编辑器有未保存修改时提示先保存。

### 2026-12-03 · Quikr 已登记卡品牌知识文档
登记卡 POST /api/consumer/cards/:sn/quikr 返回 found、explanation、result、results、autoNavigate=false 和 cancelApiCalled=false。results 每项有 id、source、title、url，可带依据 evidence。空 URL 的商品仍可展示规格。只有后台认可的外部地址才有可点击链接。活动使用该卡首页，DTC 券使用本卡券包，订阅及物流交由品牌页面校验身份。菜单 GET ?view=menu 单次读取登记身份和快捷名称。正式消费者构建沿用 VITE_HOMMIO_CARD_ENTRY=true。Shopify 导入保留公开商品描述、全部选项与变体，支持可选公开 hommio.public_specifications 文本规格。

2026-12-22 F10。登记卡提交的英文文字和最终语音先调用 `POST /api/consumer/cards/:sn/quikr?view=actions`，请求为 `{text, turn_id?}`，响应沿用搜索合同。服务端只在同卡品牌、渠道的合法自定义动作中按已存关键词及精确标题匹配，无模型。命中时返回 `link:<id>` 和已核准地址，DTC 沿用搜索 ID；多命中等待顾客选择。未命中返回 `found:false`、空结果，不创建搜索事件，由消费者继续原有意图流程。明确功能按钮沿用原入口；先部署 Brand Hub 再发布消费者版本。

### 登记卡 Community 与 DTC Discovery

2026-12-22 · F04。登记卡首页、购物清单、Quikr 菜单、券包及 Community feed 的公开身份附 `communityAvailable`（布尔，`null` 为未知）。后台预览沿用同一字段与可见帖子规则。仅 `true` 显示消费者社区底栏及 Quikr 社区功能，关闭、零条、未知均收起；暂停采集后保留已有可见帖子，旧社区深链接在确认无内容后返回同卡 For You。身份及状态按 SN／品牌／渠道隔离，刷新或切换时读取最新值。底栏复用首读，无单独客户端请求。

已登记的 DTC 卡通过 `/api/consumer/cards/:sn/community` 按 SN 品牌和渠道读取每日采集后发布的内容。每条帖子返回 `author`，并附可空的 `authorDisplayName` 和 `authorAvatarUrl`。统一 Community 预览返回相同的作者资料。信息流和帖子详情优先显示公开显示名，缺值沿用 `author`，头像缺失或载入失败使用默认头像。无关联商品时显示原文和收藏入口。Amazon 读取其渠道同品牌的真实高星评价。品牌设置和回传规则见 [采集方交接](community-discovery-worker.md)。

服务端配置 `GROQ_API_KEY` 后，所有已登记卡默认可用录音转写。支持录音的 Android 浏览器从 Speak 优先录音，其他浏览器在原生识别不可用或中断时也可从语音按钮录音。`GET /api/consumer/cards/:sn/quikr?view=voice` 返回 `enabled`，新品牌无需额外配置。消费者先结束录音，再明确选择发送至 Groq。POST 同一地址仅接收带 `X-Quikr-Recording: 1` 的同源请求，支持 WebM、MP4、Ogg。返回的文字仍须用户确认发送。每段最长 20 秒，服务端限大小 1 MiB，设每卡及全局频率与并发上限。录音不入库。基础菜单无需等待语音服务。

**2026-12-17 · Intelligence 设计变更（尚未实施）。** 上段为既有对接合同。P0-A 目标要求保留正式提交的原文及原始音频；纯原生识别只回文字及服务端仅做临时转写的路径均有采集缺口。实际开通时需要同步新留存说明、两端 API 和真机验收。[原件与转写合同](intelligence/2026-12-17/source-utterances.md)

### Points · 七条用户动作与数据来源

- Survey 以已发布问卷的实际提交为准，每卷独立设置奖励。
- Buy now 使用 Shopify 商品面板选中可售规格后的真实结账按钮。普通浏览、推荐点击和外链打开有各自事件。菜谱详情需要前台连续停留 5 秒，返回时重新计时。Shopify 绑定按已验证并写入当前手机和磁贴会话的实际 OAuth 成功判定。积分按本品牌 DTC 卡回写。
- 按 2026-12-03 补充确认，登记 DTC 磁贴实际打开页面计为一次 Tap，按 `open_card` 的事件 ID 去重。First NFC Tap 每卡首次有记录的打开结算一次。每月 Tap 4 次按 UTC 自然月累计同卡打开，第四次达到目标，每月最多发一次。规则生效后处理新的打开，本月已有的真实进度仍计入。
- Subscription 需要由店铺授权的数据源提供顾客 ID、唯一订阅合同 ID、首单 ID 和成立状态。推荐用可核验的初次付费订阅合同与原始订单匹配，通过同一 Shopify 店铺的顾客 ID 对应已授权用户。续费、普通订单、只打开链接和无法核验的事件不发分。已有订阅需要来源的历史数据用于确认是否是首次。多张卡绑定同一顾客时，需要订单携带磁贴归因或产品明确唯一收分卡。现有会话仍按手机和卡隔离，对顾客的订阅事实关联仍待授权来源与归因规则。

### Toki DTC 会员流程（2026-12-03）

积分来源由服务端按品牌确定。消费者从 `GET /api/consumer/cards/:sn/records` 读取个人钱包时，新增 `loyalty.provider=toki`。`state=member` 附供应商原始精度的十进制余额字符串与可空等级；`guest` 可跳转既有 Shopify 登录；`unmatched` 指本店顾客未匹配到 Toki 会员；`unavailable` 指供应商或凭证暂不可用。原 Hommio 返回格式继续使用 `points`、`offers` 和卡片持券记录。个人钱包打开、重新进入、从后台恢复、动作成功后重新读取；不在设备上预加分。退出登录清除本页个人显示。

在 Toki 品牌上，同卡每个已登录顾客独立使用购物清单、开卡、首次/月度访问、推荐点击、购买按钮、阅读菜谱、连接 Shopify 和单独的积分问卷。动作通过数据库核验和去重后，服务端携带品牌分值和操作标识提交一次。问卷接口为 `GET /earn-surveys` 与 `POST /earn-surveys/:id`，均位于该卡 API 下；有奖任务对游客标注 `requiresLogin`，游客提交会被拒绝。`reward=unconfirmed` 表示问卷已保存且供应商尚未确认积分，页面只提示状态。未返回会员身份时不发送积分类请求。

Campaign 和 Survey 的等级条件只使用本次顾客的 Toki 等级。品牌可选等级来自本店已观察过的会员；首次开通且尚未读到等级时选择器为空。店铺运营在 Toki 配置兑换成本、分群、可用渠道、次数和有效期。商家 REST 目前没有可核验的全量兑换规则读取；最新版实现按同店身份提供官方钱包入口，前端有已验证的 SDK 会话时在页内兑换。

商家 REST 使用 Bearer Key。`GET /external/users?shopifyCustomerId=…` 核对本店顾客和余额。`POST /external/users/{userId}/transactions` 接收品牌配置的正向分值，使用 `ADDED/manual` 交易，描述中携带动作及操作 ID。`POST /external/coupons` 接收已知券码以及可选的顾客标识。`POST /external/users/{userId}/redeem` 按金额兑换。[Toki 商家 OpenAPI](https://api.buildwithtoki.com/public/schema)

#### Toki 券目录与兑换调研（2026-12-03）

品牌在 Toki 的 Loyalty → Redemption rules settings 创建积分兑换规则，设置奖品、积分价、分群、适用门店及市场、限次和生效日期。会员兑换时由 Toki 扣分和生成对应券码，Shopify Checkout 按折扣条件核销。对于已经在 Shopify 创建的营销券，Toki 的 Save Customer Discount 工作流可将已有券码保存到会员账户。[兑换规则](https://www.buildwithtoki.com/docs/merchants/rewards-program/redemption-options) · [保存现有 Shopify 券码](https://www.buildwithtoki.com/docs/merchants/workflows/workflow-actions#save-customer-discount)

| 场景 | 已核对的接口与验收 |
| --- | --- |
| Brand Hub 读取品牌兑换目录 | Manage GraphQL 的 `loyaltySettings.loyaltySettings.redemptionOptionsSettings.options` 返回兑换规则和 `amountToSpend`。Brand Hub 同一请求核对店铺 ID、Shopify 域名及钱包设计发布状态，目录按店铺保存，保留 Toki 的积分精度、分群、渠道、市场与排期。 |
| 消费者查看可兑换项 | Toki Wallet SDK 的 `getRedemptionOptions()` 按当前店铺和顾客会话返回适用的规则及 `amountToSpend`，已考虑分群、市场、档期和次数。结合 `getBalance()` 显示是否够分，只有与当前 Hommio Shopify 会话对应的 Toki 会员可以领取。 |
| 消费者兑换与查看已领券 | 在 Toki Wallet 会话中用 `redeemByRule({ruleId})` 兑换指定规则，免费礼品可能需传 Shopify 变体。由 Toki 复核资格、扣分并返回券码或对应结果，成功后重读余额。用 `getUnusedDiscounts()` 读取该顾客已持有的未用券码。 |

[Manage API 兑换规则](https://www.buildwithtoki.com/docs/manage-api/activities#rewards) · [GraphQL SDL](https://www.buildwithtoki.com/docs/manage-api/schema.graphql) · [Wallet SDK](https://www.buildwithtoki.com/docs/wallet-sdk/points)

认证待实店验收。Manage API 指南将商家 Key 作为 Bearer 凭据，公开 OpenAPI 给同一 `POST /external/graphql` 标注 OAuth 授权码流程，并说明查询需 `api:read`、写入需 `api:write`，另按应用和商家角色判断权限。实测不带凭据时 GraphQL 返回 401，OAuth 授权入口缺参数时返回 400。绑定时用真实店铺 Key 测试同店只读 `loyaltySettings`。若该店须走 OAuth，Hommio 需要 Toki 提供或开通 OAuth 客户端并登记回调，随后品牌管理员授权该店铺的 `api:read`。公开文档未给出第三方客户端的自助登记步骤。[Manage API 认证](https://www.buildwithtoki.com/docs/manage-api#authentication) · [公开 OpenAPI](https://api.buildwithtoki.com/public/schema)

消费者兑换的可验证入口是品牌店铺发布的 Toki Wallet。建议在 Wallet 的 Spend Screen 发布 Spending By Redemption Rules 模块。若要在独立 Hommio 消费者域名内呈现同样的列表和购买体验，须用 Toki 支持的 Headless Wallet 嵌入验证同一 Shopify 顾客会话和店铺市场。现有 Hommio 登录流程尚未验证能建立 Toki Wallet 会话。[Wallet SDK 会话](https://www.buildwithtoki.com/docs/wallet-sdk#customers-and-guests) · [Headless 安装](https://www.buildwithtoki.com/docs/merchants/design/installing-modules#headless-or-non-shopify-sites-html-snippet)

#### Toki 商家接口与 OAuth 的字段对照（2026-12-04）

当日下载的 TOKI Public API 1.0.0 在 `paths` 中列出 45 个 REST 操作，逐项以 HTTP 方法和路径计数。每项同时接受商家 Key 与 OAuth，沿用同一个请求及响应定义。15 项要求 OAuth `api:read`，30 项要求 `api:write`。另有一个 GraphQL 入口。以下是官方定义和现有客户端的静态核对，实际店铺的成功返回及权限仍待验证。[REST 与认证规范](https://api.buildwithtoki.com/public/schema) · [GraphQL 开发指南](https://www.buildwithtoki.com/docs/manage-api)

| Hommio 的商家请求 | 当前读取或写入的数据 | OAuth 对照 |
| --- | --- | --- |
| `GET /external/activities` | `activities[]` 含字符串 `id`、`name` 和状态 `active` 或 `draft`，其余规则和奖励依活动类型而定。Hommio 检查活动数组并提取 ID。 | `api:read`，同一请求及成功响应。 |
| `GET /external/users?shopifyCustomerId=…` | `users[]` 包含会员 `id`、可空或缺省的 `shopifyCustomerId`、字符串余额 `balance` 和可空的 `currentTier`。有等级时含 `name` 和 `enteredAt`。还有姓名、邮件、余额到期时间和自定义属性。Hommio 按同一 Shopify 顾客匹配，显示余额及等级。 | `api:read`，同一筛选和字段类型。 |
| `POST /external/users/{userId}/transactions` | Hommio 提交 `type=ADDED`、`source=manual`、字符串 `amount` 和 `description`。成功响应为 `{"ok":true}`。最新余额须另查会员。 | `api:write`，同一请求体和确认格式。 |
| `POST /external/graphql` | 同店查询 `shop`、`publishedModuleSettings` 和 `loyaltySettings.loyaltySettings.redemptionOptionsSettings.options`。每条规则取 ID、积分价、名称／文案、类型、分群、渠道、市场和排期。 | OpenAPI 列 OAuth 并要求查询有 `api:read`。开发者指南示范商家 Key。二者指向同一 URL；相同查询选取的字段和层级相同，字段访问还受 integration 权限和商家角色限制。 |

按 Hommio 实际查询逐级核对官方 GraphQL 类型：两种凭据均沿用 `query` 和成功时的 `data` 层级。兑换价 `amountToSpend` 为必填浮点数，规则 `id` 为可空字符串，名称、分群和排期也可空。Hommio 要求每条规则有非空 ID；若店铺确实返回空 ID，现有完整性校验会拒收该批目录。与凭据无关。读不到某个字段时，须检查返回的 `errors`。官方未提供本店用两种凭据访问同一数据的对照。[官方字段定义](https://www.buildwithtoki.com/docs/manage-api/schema.graphql)

**商家 Key 可读的其他 REST 数据。** 下表列出上述 15 个 `api:read` 操作，路径共用 `/external` 前缀。下列字段按成功响应归纳，完整类型和可空性见[官方 OpenAPI](https://api.buildwithtoki.com/public/schema)。

| GET 路径 | 能读到的数据 |
| --- | --- |
| `/users`、`/users/{userId}` | 前者返回 `users[]`，后者直接返回一个会员对象，字段见上表。 |
| `/transactions` | `transactions[]` 中有会员、积分币种、金额、类型、来源、说明、活动名称及时间，附 `pagination`。 |
| `/activities`、`/activity-completions` | 活动清单；完成记录含活动 ID、会员 ID、时间、审核状态及元数据。 |
| `/users/{userId}/referral-link`、`/users/{userId}/wishlists` | 可空推荐链接；愿望单名称及其中的商品和变体 ID。 |
| `/users/{userId}/paid-memberships` | 付费会员计划、价格、状态、下次扣款、到期日和暂停信息。 |
| 同一会员订阅下的 `/change`、`/pause-configuration` | 升降级预览结果及下次付款或店面操作；能否暂停、原因、时长和次数限制。 |
| `/exports/orders` | 订单 ID、金额、顾客、订单行、数量和折扣。 |
| `/exports/users-paid-memberships`、`/exports/users-paid-memberships-actions`、`/exports/paid-memberships-cancellations-history` | 会员订阅明细、订阅动作历史及取消记录，各有会员和计划标识。 |
| `/webhooks` | 订阅 ID、主题、接收地址及创建／更新时间。 |

另一个 GET 操作 `/users/{userId}/auth-token` 会签发会员令牌，规范列为 `api:write`，已计入 30 个写权限操作。商家 Key 的 REST 规范没有单独列出读取完整兑换规则及其积分标价的 GET 操作，Hommio 用上表的 GraphQL 查询取得该数据。

### Toki 券目录和样例联测

商家在 Brand Hub 的 Toki 设置保存 Key 时，服务端并行核验 REST 权限、Manage GraphQL 的 Shopify 当前店铺和完整目录。后续在 Coupons 点 **Sync from Toki** 刷新目录。官方 `loyaltySettings.loyaltySettings.redemptionOptionsSettings.options` 返回规则及 `amountToSpend`，Brand Hub 显示该积分价。同店 Key、连接和目录一起保存。鉴权失败或目录不完整时将返回具体提示。若该账号要求 OAuth，需 Toki 提供注册方式及 `api:read`。

已登录且匹配到同店 Toki 会员的消费者可打开店铺已发布的 Toki Wallet，在该钱包看到可兑券、扣分发码。运营需在同一家 Shopify 店铺安装或启用官方钱包，并在 Toki 发布兑换规则和钱包设计。同步时读取设计的发布状态，实际店铺的应用嵌入和核销需真实操作确认。Hommio 页面上如已加载官方 Headless Wallet SDK，调用 `getCustomer()` 验证该会话与本次 Shopify 登录和 Toki ID 对应，再显示个人兑换项并按 `redeemByRule` 交给官方服务结算。独立 Hommio 域名的官方 SDK 安装及会话仍需真实店铺联调。

本机操作入口为 [Brand Hub Toki coupon test](http://127.0.0.1:4180/brand/resources/rewards?channel=dtc&mode=toki-test)。点击 **Sync sample directory** 和 **Open sample wallet**。Sam 有 60 分，只能看到 100 分的 **Free shipping**，余额不足。Alex 有 150 分，还能看到 120 分的 **VIP $15 off**，选择 **Redeem → Confirm redemption** 后余额为 30，券码为 `SAMPLE-VIP15-ALEX`。换成 Sam 或 Guest 验证个人数据。回后台点 **Reset sample test** 可重新开始。两页使用同一浏览器且保持相同主机名。

DTC 的 `/records` 可为已发 Shopify 券返回独立的 `coupons[].shopUrl`。存在该字段时消费者使用它，`null` 表示当前不能生成带归因的同店链接。没有该字段的券使用钱包的 `shopUrl`，其来源为 Settings → Integrations → Shopify 中当前有效绑定的 Shopify URL。

## 品牌条件如何决定一张登记卡的可见内容（2026-12-04）

品牌条件和证据用同一份 13 项目录。正式 Campaign 的编辑、受众覆盖预览、指定 SN 预览、消费者首页和组券，以及 Survey 的可见和提交资格都在服务端核对。卡先从登记清单、箱子和订单确认品牌及渠道，再按 SN 读取共享家庭事实；同卡不同设备观察到相同的清单。不把一个登录顾客的商家购买或订阅历史扩展到整张家庭卡。

| 维度 | 当前可匹配的消费者输入 | 补数和口径 |
| --- | --- | --- |
| 购物清单兴趣 | 当前待购条目。标准食材与无歧义别名、同渠道唯一同名商品及其分类分别编码为 item、product、category | 末个匹配条目已购／删除即退出。重名商品不能用标题确定 SKU |
| 购买意向 | 近 14 天商品交互或近期加入、仍待购的可识别商品。商品推荐／社区商品点击计 1，购买入口／商品外跳计 2；总分 ≥2 为 High，1 分或仅有符合条件的待购商品为 Medium | 当前没有 Low 的可靠输入 |
| 补货周期 | 显式映射的问卷答案 Weekly、Biweekly、Monthly | 未从零散的重复加购推算周期 |
| 购买历史 | 待商家输入 | 首购、复购、经核验无购买均须有授权顾客、可靠订单覆盖和身份归属；目前没有订单适配器 |
| 订阅兴趣 | 映射题目的 Interested 答案 | Active Subscriber 和 Not Subscribed 待商家补已授权账号的订阅状态 |
| 价格偏好 | 映射问卷的 Budget、Mid-range、Premium | 单一商品标价不足以判定 |
| 价格敏感度 | 映射问卷的 High、Medium、Low | 当前未从领券行为推断 |
| 优惠券参与度 | 近 30 天带券 ID 的 DTC 领取事件；1–2 次为 Medium，≥3 次为 High | Low 需可归属的曝光机会；零领取保持未知 |
| 家庭人数 | 映射问卷的 1、2、3–4、5+ | 写入作答的 SN，共享家庭粒度 |
| 开卡时段 | 近 30 天 UTC 的开卡时段，可命中多个 | 含通过链接打开；当地时间、实体 NFC 和最常用时段仍未采集或计算 |
| 活跃度 | 近 30 天开卡 ≥8／3–7／1–2 次对应 Highly Active／Active／Occasional；之前开过但近 30 天未开为 Dormant | 从未打开保留未知 |
| 内容兴趣 | 近 30 天仍收藏且可见的内容按标准主题／评价来源匹配；有效菜谱阅读可归入 Recipes | 分类缺失时只使用能确认的类型 |
| 菜谱兴趣 | 已标餐别的菜谱有效阅读，或显式映射的餐别问卷 | 五个餐别都可通过问卷采集；历史无餐别菜谱须补渠道分类，当前后台问卷编辑器可直接配置问答映射 |

每次判断检查当前证据。无证据时，“是”和“不是”都不匹配。一次开卡可命中多个组；总覆盖按唯一 SN 计数，展示仍服从活动排期、优先级和首页五个 Banner 位置。独立问卷另有可重填、登录和奖励限制；普通 Earn 是 DTC 入口。批次分发、现有会员等级限制和 Klaviyo 外部名单有各自的资格约束。新的自定义维度入口复用 `hommio_sn_catalog`、`hommio_sn_matches` 和登记校验。

浏览器用品牌 824 实测选择“待购香蕉”，覆盖从 0 到 1。DTC 卡 `MOSH-QA-2125139D866E6555` 看到本次 Campaign 和 Survey；Amazon 卡 `MOSH-AMZ-QA-20261203-01` 没看到 DTC 活动。原 DTC 卡将香蕉标已购后再次打开，两项均消失。测试活动结束、问卷暂停、临时清单项移除。

2026-12-07。Creative 确认后继续通过 `banners[].imageUrl` 交付，新上传为 960×1280 的 3:4 竖图。已发布的历史 16:9 图片沿用原素材地址。品牌端 Creative 的 3:4 画框展示新图的实际裁切范围。

Campaign Audience 自 2026-12-04 起可对各组独立限制 Batch。消费者继续通过当前登记 SN 读取首页与组券，由服务端用品牌、渠道、SN 所属箱和画像条件计算各组 Experience。相同 SN 可命中多组，按既有优先级、组顺序和展位上限展示。接口路径和消费者请求参数沿用现有合同。

2026-12-04 · Quikr 的同步商品及优惠入口固定，商品内容来自正式目录。DTC 搜索可返回本卡当前有资格且可用的已配置优惠，打开同一张卡的券包并定位该优惠。自定义品牌直达链接由 Brand Hub 发布，标题和用途进入本渠道的 Markdown，只有通过统一出站规则的地址会出现在消费者结果中。

2026-12-04 · 自定义动作链接可由品牌配置关键词，写入同一品牌及渠道的 Markdown。输入或语音确认后的具体服务请求共用原搜索接口，品牌动作优先于通用服务入口。商品、券包和通用订阅管理的既有快捷问法，以及直接点击固定快捷入口，沿用原导航。匹配结果采用原出站规则，由消费者点击，身份校验和订阅操作在品牌门户完成。消费者请求和结果结构沿用。

### Settings → Preview 与 For You（2026-12-04）

品牌后台入口为 `/brand/settings/preview`。经品牌会话鉴权，按当前渠道读取选项和首页。2026-12-08 起页面使用已存 Audience，显示其批次和筛选，并从该范围内构造一个模拟箱和已知标签值。选择 Banner 草稿会直接打开该草稿匹配的消费者 Banner；排期外自动按草稿开始时刻查看，界面不提供时间选择。API 仍接收单个 Batch、标签、可选时刻和一个草稿引用或编辑快照。模拟卡无真实会员身份和个人券包。

消费者构建包含独立入口 `/for-you-preview.html`，它与实卡页面共用 CardHomeSurface、RecommendationSurface 和底部导航。品牌后台通过 `HOMMIO_CONSUMER_ORIGIN` 选择该构建。每个发布构建都应设置 `VITE_HOMMIO_BRAND_HUB_ORIGIN` 为品牌后台的精确 HTTPS Origin，包括两端共用域名的隔离候选。跨域部署还需在站点的嵌入策略中允许该后台。两端校验消息来源及对应窗口。首次绘制使用当前版本的公开首页字段，五分钟后清空。滑动、切换位置在本地完成，购买、购物、会员与事件接口都不从此入口调用。正式卡继续按 SN 及其已核实的个人状态取数。

手机框走正式消费者的页面和路由。父页用当前 Audience 和草稿生成五分钟的 `PREVIEW-HUB-` 卡会话，消费者的卡请求由 iframe 内的预览处理器接收。当前身份、品牌和渠道通过父页鉴权，使用 `GET /api/admin/profile-preview/section?channel=dtc|amazon&preview=<会话>&page=shopping|community|quikr|surveys` 延迟读取已发布内容。父页经 `hommio-for-you-section` 和 `hommio-for-you-section-result` 校验来源、窗口、当前场景与请求标识。Quikr 文本使用同一端点的 `POST`，取 `page=quikr-search` 和 `{question}`，沿正式品牌指南匹配当前可见商品、活动和快捷入口。

清单、收藏、试答、示例积分与券仅保存在本次 iframe 内存。切换 Audience、草稿或渠道重新创建会话，旧会话的操作状态清空。Earn points 只读取模拟受众命中的问卷。DTC 钱包内的示例状态用于本次验收，Amazon 省略 Coupons。外部购买、登录、语音、实际发券和消费者事件走各自的独立集成验收。

本机 Brand Hub 仍由 4180 提供前后端。消费者端沿用自己的 5173；开发服务器可直接提供最新构建的 iframe，消费者源文件编辑后自动回到 Vite 模块，下一次构建后再使用产物。

### TOKI 品牌 Coupons 合同（2026-12-05，本机已实现，My Store 待授权）

DTC 登记卡的 `/p/:sn/coupons` 与 `/p/:sn/me` 共用该合同。品牌已接 TOKI 时，个人信息来自当前浏览器已验证的本店 Shopify 顾客。展示供应商返回的积分、主等级、该等级配置的权益和能确认其本人可用的权益。查看可解锁哪些券或礼品、兑换及领取统一跳品牌保存的完整 HTTPS 会员页。未配置地址时展示既有权益；游客可进入登录，未匹配与供应商暂不可用有各自的提示。Earn 保留赚分动作，带 offer 参数的旧链接也须遵守同一规则。未接 TOKI 品牌仍走原券包。

My Store 实店须用 Tuft & Paw（826）测试顾客核对个人信息、实点兑换地址，并检查消费者网络请求未调用券解锁、扣分、发码或内嵌钱包兑换。品牌商家授权回调、消费者 Shopify 登录回调和用户访问的兑换页各有独立用途。[授权与联测计划](specs/2026-12-05-audience-brand-loyalty-plan.md)

### 2026-12-05 · 消费者品牌外观合同

正式首页、DTC 钱包和 Quikr 菜单的 `appearance` 可含 `name`、`logoUrl`、`wordmarkUrl`、`primaryColor`、`secondaryColor`、`websiteUrl`。DTC、Amazon 读同一品牌默认值，已有卡按已核实归属回读外观。`websiteUrl` 取当前有效 Shopify URL 的 HTTPS 根地址，未绑定时省略。商品、Banner、专属券和会员兑换各走自己的来源。Settings → Preview 复用正式消费端外观字段、禁用出站点击。My coupons 页头显示标题和账号入口。积分卡用 `appearance.wordmarkUrl` 显示字标，缺失或图片损坏则尝试品牌 Logo、再显示品牌名。积分领券详情同样优先选择字标或 Logo。`records.logoUrl` 为旧客户端保留，值取品牌字标或 Logo。Brand identity 表单保留存储的字标并隐藏其编辑控件。

本机正式卡已接入 `loyalty.tierBenefits`（主等级说明）、`availableBenefits`（个人已确认可用）、`benefitsUnavailable`（供应商未能核实权益）及 `walletUrl`（品牌保存的兑换地址）。个人信息读完后再验本机同卡会话，退出时隐藏原账号结果；面向消费者的响应省略用于调用旧兑换 SDK 的供应商顾客号。实测 Coupons、Me 及 Earn 旧链接的浏览器用例通过。

2026-12-08。清单首读及 Community 响应随当前公开卡字段传递品牌 `appearance`。食谱复用清单外观。Community 用自身响应开始显示，旧响应缺少卡归属或外观时再补读兼容数据。已确认配色在同一 SN 切页期间沿用，换卡重新确认，未知配色显示中性占位。已发券、券包外观及 Toki 游客店铺可用状态可随数据库单次券包读取取得，公开 `/records` 仍沿用原字段及个人会话核验。

### 2026-12-05 · 打开页面时的个人受众有效期

正式登记卡的个人受众读取使用同源会话和 `Cache-Control: private, no-store`。当登录状态下读取个人受众时，`X-Hommio-Audience-Max-Age-Ms` 返回剩余毫秒数，最长五分钟。已有 Klaviyo 关系缓存按其原始采集时间到期。消费者端在截止时清除定向内容并重新读取，切到后台暂停，回前台和浏览器恢复时复核。同一浏览器的登记卡 Shopify 登录成功、退出或换账号会按 SN 通知其他标签，立即失效该卡的旧响应、预加载和已打开问卷。Quikr 清除旧答案，按同一身份重新查找已过期的结果；换身份时也清除原问题。HTTP 响应不携带供应商账号、邮箱或分群 ID。

2026-12-08 · Settings → For You 的 Preview on For You 打开 `/brand/settings/preview?section=more`。现有 `hommio-for-you-show` 可带一次 `section: "more"`。独立预览在场景绘制后将其滚动容器定位到 Banner 下方的 More 区，再发送当次 `hommio-for-you-painted`。沿用既有 origin、窗口及会话校验。普通预览入口和登记卡首页无定位参数。

### 绑定 Toki 后的既有 Shopify 优惠券（2026-12-08）

同店 Toki 绑定成功后，DTC 登记卡的 `GET /api/consumer/cards/:sn/records` 同时返回 Toki `loyalty` 和本品牌、本卡已分配的旧 Shopify `coupons`。本地新领列表为空，积分由 Toki 提供。券包用 Previously issued coupons 展示仍可使用的券码、原有效期及已经审核的 Shopify 入口，并把已核销或已过期的券留在 Coupon history。券码只随可使用状态返回。同品牌核销、同卡归属和已验证的店铺链接按既有规则检查。Toki 会员权益及店铺兑换入口沿用原流程。

2026-12-08 · 正式 For You 的 Banner 图与 CTA 共用同一个 StoreLink 目标选择及归因回调。横滑切换素材时不触发动作。Brand Hub 模拟卡的两个点击入口均调用现有只读目的地预览；没有可用正式目标时，图片不提供购买入口。

2026-12-08 · Creative 的 Button text 保存到现有 `banner.ctaLabel`，正式及画像 For You 均由 `banners[].ctaLabel` 交付。新建和空白值使用 Explore，已有自定义文案按原值读回。图片和按钮继续共用目的地。

2026-12-08 · F07 商品型 DTC Banner 的 `detailCaption` 优先使用本品牌当前绑定 Shopify 目录中的明确箱规，例如 Box of 12。未知时读取 Banner 已存说明，没有说明时省略。活动型、Amazon 沿用原值。消费者支持只返回 detailCaption 并单独显示箱规。

2026-12-08 · F14 For You CTA 仅在左侧呈现已交付的 detail 或 detailCaption。只有箱规时只显示箱规，无详情时按钮文案居中，Banner 名称继续用于标题及图片链接。

2026-12-08 · F07 For You `products[]` 可附带同品牌、渠道和当前 Shopify 店铺的 `packSize` 正整数。More 商品卡沿用已同步 price 字符串，名称单独一行，下一行按已有字段呈现价格和每箱件数。正式和 Settings → Preview 使用同一公开商品数据。


2026-12-08 · Banner Creative 的 Click to action 通过正式及画像 For You 的既有 `banners[].ctaLabel` 传递。设置的文案最多 80 字符，默认 Shop now。草稿编辑及已发布 Banner 分别使用各自保存的文案；历史内容沿用现有 CTA 字段及缺值回退行为。

2026-12-09 · F07／F14 For You 的商品价格把历史裸金额显示为美元并保留已带币种的值。product 类型 Banner 的 detail 来自所选商品，detailCaption 优先使用当前 Shopify 目录中的明确箱规。Default Banner 沿用原有商品读取，活动需要补齐的目标合并按 ID 读取。只有当前 Shopify 来源的单一明确旧选项可恢复箱规。

## 2026-12-09 · Shopify Collections for For You

DTC 的登记卡首页和 Brand Hub For You 预览沿用同一版 `home` 响应。已保存的 Shopify Collections 来源有可用成员时返回 `productGroups: [{id, title, products}]`。组 ID 是 Shopify Collection GID，组顺序取品牌设置，标题优先用覆盖名。组内商品按 Shopify 默认集合顺序，字段和站外归因沿用 `products`。商品可跨组出现，每组独立显示。未启用或无可显示成员时省略组字段，使用原有 `products` 或空态。消费者切组使用本次首页数据。商品详情沿用现有产品 ID 入口。

Settings 的 `GET /api/admin/for-you?view=products&channel=dtc` 返回已保存的 `source`、`revision`、`collections` 和原规则字段。加 `options=collections` 单独读取当前品牌绑定店铺的可选项。保存集合传 `{source:"collections",revision,collections:[{id,enabled,label}]}`。数组顺序即分组顺序，空覆盖名沿用 Shopify 标题。旧规则保存继续接受 `rule`，已有集合配置时带当前 `revision`。新 SQL 迁移须随包含集合功能的 Brand Hub 一起部署。

### 2026-12-09 · 单选商品集更新

取代上一节的分组消费方式。For You 设置的单个下拉提交 `{collectionId,revision}` 或原规则 `{rule,revision}`，选择即保存。已同步集合直接读取店铺快照，其他集合须从当前绑定店铺回读。DTC 的实卡和预览将该集合的可展示商品按 Shopify 顺序直接放入既有 `products`，页面沿用原商品栏。选中集合不可用时显示原列表或空态。

2026-12-09 · 取代上一节的可选规则。DTC For You 设置仅选择已匹配到有效目录成员的 Shopify 集合，剔除测试及品牌在当前店铺排除的集合。表单选中后提交 `collectionId` 和 `revision`。已启用集合在绑定失效、集合被排除或目录没有有效成员时，正式卡及预览的 `products` 为空。

### 2026-12-18 · DTC 主动断开 Toki

主动断开后沿用普通券包协议。GET /records 及 /records?view=quikr 不带 loyalty，points 为原 Hommio 余额，coupons 保留已发券，offers 按 Shopify 发放资格返回。GET /earn-actions 使用 Hommio。手机端显示 Coupons 和 Earn points。Quikr 功能目录、旧会员优惠回复和新查询按最新数据展示，不复用旧会员链接。未授权的访客、服务异常、过期需续期均不作为品牌主动解绑。已验证的重新绑定恢复 Toki，Amazon 不变。
**2026-12-17 · Phase 0 设计附录。** 手填购物清单的拟议合同固定提交号、原始输入及重试请求，分别返回清单结果与原件状态。现有正式 API 的批次及逐项合同继续适用。新增字段、无变化核对和状态恢复入口均待实施。[拟议输入与回执](intelligence/2026-12-17/list-submission.md)。

**2026-12-17 · 真卡试点。** 已明确正式购物入口、现存数据证据与 P0-A 新采集的启用条件。新版收到未知结果时走原提交号恢复，归档补传与业务写入使用各自入口。 [定案与分阶段验收](intelligence/2026-12-17/list-server-transaction.md)。

- 2026-12-17 · H02-S 候选合同，For You 只让通过同店有效成员判断和原生发布条件的来源活动进入排序。排除项未知时展示其他已合格内容，现有卡端接口本轮未改。 [小陈的受众判定与证据](intelligence/2026-12-17/campaign-audience-eligibility.md)。

- 2026-12-17 · H02-S 候选读合同。来源关联 Banner 在排序前按已批准版本及其后的有效限制核人；归档提交后新请求、按钮复核均跳过。已开前台画面的首期建议上限 60 秒，证据或排期更早到期即先移除；现有消费者 API 尚未接入。[来源改版、审批与停显验收](intelligence/2026-12-17/campaign-banner-revisions.md)

- 2026-12-17 · H02-S 候选消费合同。来源归档提交后的新首页/活动点击按已批准的来源基线与撤回历史复核，旧发布不得随上游恢复自动重新出现；当前卡端未接入。 [候选物理 SQL 与两种提交顺序](intelligence/2026-12-17/publication-race.md)

- 2026-12-17 · H02-S 已图区分现有卡端同步/缓存与候选本地资格读取。来源归档或排除未知时仍有其他内容；卡端不持有品牌 Klaviyo 凭据。[交互图与接口/表对照](intelligence/2026-12-17/klaviyo-interaction.md)

- 2026-12-17 · H02-S 点击合同。现有 recommendation_click 不能分辨 Banner 与商品栏；候选 banner_destination_click 固定同一次手势和经服务端核验的发布，外部写入/查证只走后台。 [小陈点击的入库、回传与证据](intelligence/2026-12-17/klaviyo-banner-click.md)

- 2026-12-17　本地隔离验证通过。清单过期修订及同号异内容用 409 提示刷新，同号同内容返回原成功；受众阶段读回以已落成的品牌快照为准。 [购物冲突与品牌读回](intelligence/2026-12-17/local-list-readback.md)。

## 本机隔离卡的 Quikr 逐轮合同

消费者端使用开发模式、回环地址与 VITE_LOCAL_QUIKR_TRACE=1，服务端使用 development、HOMMIO_LOCAL_QUIKR_TRACE=1 和本机 Supabase 地址 127.0.0.1:58531。生产构建及品牌预览沿用原采集行为。客户端实际提交时分配 turn_id，通过卡的 /events 先发送输入、再独立发送处理结果，服务端搜索通过同一卡的 /quikr 带上 turn_id。服务端保留自己的实际判定，点击沿用 quikr_open。各个 /events 请求的重试复用事件 ID。若服务端搜索写入失败，原回答仍可返回，客户端没有服务端入库回执。品牌后台现有指标沿用既有口径，完整逐轮详情通过隔离库读取。[逐轮合同与验证](intelligence/2026-12-17/quikr-trial-intent.md)

- 2026-12-17　P0-A H06a 同一香草商品双位置采集已在本机实现和验收。10 个真实动作 ID 与库逐一相符，同 ID 重投无重复。源表可复算卡群；品牌页面已读回汇总，动态成员、可靠离线重送和生产部署仍待实施。 public.hommio_event 复用 id、customer_id、sn、channel、name、occurred_at、properties。位置写入 placement、view_id、position、content_version；购物车写入 cart_id、variant_id、sequence、quantity_before/after。[合同与验收](intelligence/2026-12-17/p0a-commerce.md)

- H06a 本机。购物车链接实际触发后提交 checkout_started，public.hommio_event 使用事件 ID、卡 SN 及 properties.entry、line_count、unit_count。付款归因复用签名通知和 hommio_purchase_intent（仅满足积分条件的订单）。嵌入式测试已验，持久隔离库待对账。Quikr 原件按品牌保留，外部同步与身份匹配按无联系方式边界实施。[验收与证据](intelligence/2026-12-17/checkout-payment.md)

- P0-A 月报 Checkout starts 可读卡购物车已接收的结账动作。无覆盖证据和已核实付款独立表示；外部订单核销使用最小字段。[本机证据](intelligence/2026-12-17/p0a-production-parity.md)

- 2026-12-18 P0-A H04。两浏览器同卡勾选、反选、删除已对账，序号 22–24，Vanilla 匹配 1 张卡，付款及已关联订单数均为 0。首批 12 个已有条目（11 项待购）与后续真实操作分开；预留 25–36 后双端可继续改，完成基线无重复。特征发布及生产仍待验。 [业务与验收证据](intelligence/2026-12-17/p0a-list-batch.md)

- H04 本机冷萃五步的业务条数为 1、2、1、0、1，品牌目录有冷萃后受众实读为 1、1、1、0、1 张卡。序号 81–86 由用途与增量独立复算；勾选、反选和删除的规范子事件另已逐号验收。 [双设备、品牌目录与回放](intelligence/2026-12-17/p0a-list-batch.md#冷萃五步与品牌目录)

- H07 已在本机落下首条卡级历史特征 open_item_count=11，关联 1 份完整清单及 12 份条目依据；重复计算、空清单、过期条目、撤权与跨品牌均经验收。当前值及品牌画像入口待验。 [计算与独立读回](intelligence/2026-12-17/p0a-list-batch.md#首条卡级历史特征)

- P0-A H07 本机工程卡待购总数已自动发布。真实提交从 15 到 16，序号 89，未追平及来源缺失返回未知，独立授权管理员能在 Analytics 按卡读到来源与时间。仍待商品级映射、其他画像与规模恢复验收。 [当前值、故障与品牌实读](intelligence/2026-12-17/p0a-card-evidence.md)

- H05 两件工程商品已绑定已知测试店并生成首个画像修订，消费者与品牌目录实读名称和标价一致。旧唯一键仍限制同品牌跨店同号；投影前可硬删的独立商品，投影后实得 23503。生产放行前待解决，库存、币种、人工复核与规格仍待验。 [两端读回与删除影响](intelligence/2026-12-17/p0a-product-observation.md)

- H05 本机修复商品硬删除。原品牌目录 1→0→1，卡详情 200→404→200，同 UUID 与外部号重建生成新对象；旧规格历史保留。八张关联表空库恢复并通过回归。还原库内四列键可隔离两店同号，旧三列写法实得 42P10。活动试卡库未切换多店唯一键。 [本机现行设计与证据](intelligence/2026-12-17/p0a-product-lifecycle.md)

- 本机后台目录编辑上下文只在品牌写接口使用。消费者商品详情继续使用原内部 UUID。Amazon 保存的商品仍分别带卖家及市场；消费者商品读回的跨店验收单列。[本地工程证据](intelligence/2026-12-17/p0a-catalog-edit-and-amazon.md)

- 本机商品型 Banner 与商品列表的 commerce 位置凭据同时包含交付店铺；卡端沿用同一事件 ID、view_id、位置、购物车及数量字段。商品详情按卡和 UUID 解析，旧路由不可投到新店。[端到端读回](intelligence/2026-12-17/p0a-card-commerce-store.md)

- P0-A 商品读回复用登记卡现有 events 入口及原事件 ID。品牌管理员可选 view=commerce、channel=dtc、cardSn；商品动作返回共享卡过去 30 天已观察次数，缺依据为未知。H06a/H06-H/H07 本机共享卡商品动作已从正常页面验到品牌后台。香草 10 笔、可可曝光 2 笔，共 12 个收据、24 条用途及 12 条分析事实。旧卡缺适用依据显示未知。 [本机验收](intelligence/2026-12-17/p0a-commerce-purpose.md)

- 2026-12-18 H06a 两笔独立演示订单经 4180 验签与隔离库入账。品牌实读已付款 1、全额退款 1，重投新增 0；撤权返回未知，未关联购买积分或试卡。 hi.connection、hi.capability 和 hi.definition 控制订单级收件；hi.receipt、hi.fact 分别保留获知时间和最小化的来源快照。个人用途、金额、跨期和恢复待验。[两单端到端与回归](intelligence/2026-12-17/p0a-order-report.md)

- 2026-12-18 H03b/H06-H/H07 同店两笔订单中，已核验的工程画像只读到已付款 1 笔，访客退款留在店铺报表。连续续期、断档、撤权、重复归属、访客更正和旧状态回退已在本机复验。 品牌订单接口支持可选 subjectRef，使用店铺与个人分开的用途依据和原始订单版本，按需读取。 [逐项验收](intelligence/2026-12-17/p0a-person-orders.md)

- 2026-12-18 H06a/H09 本机演示订单 74001709 总额 USD 35.50，成功退款 USD 7.25，退款行 5092 对应商品 90172 数量 1。订单域 11 表恢复及四组回归通过。 hi.shop_order_amount 按收据增加金额依据和获知时间，按币种及成功交易计数。品牌订单 GET 支持 orderRef，指定 subjectRef 时另核个人用途。全系统恢复与生产仍待验。 [逐项证据](intelligence/2026-12-17/p0a-order-amounts.md)

- P0-A 本机共用原购物清单提交入口。品牌登录态 GET /api/admin/intelligence/list-demand 接收 shop、product；同路径 POST 接收 label、relation、state、expected 和 catalogRevision。消费者购物提交不等待品牌审核，品牌侧将明确品名待购与原料需要分别计卡。 [两端证据](intelligence/2026-12-17/p0a-list-product.md)

- 2026-12-18 H05/H06-H/H07 卡级商品历史已在本机按 9 次品牌页面读回验证。清单 96 的 18 条旧待购缺名称摘要；新基线 116、真实动作 117–118 可区分大小写／空格、同名歧义与撤下。撤权、旧预留和预留后改名通过回滚测试；五种桌面配置历史查询 46–47 ms。 字段 hi.list_delta.after_label_key_v1；品牌 GET list-demand 的 cardSn 与 asOf 成对传入。 [本机证据](intelligence/2026-12-17/p0a-list-name-history.md)

- 2026-12-18 H03a 普通登记卡开卡，本机两次真实打开、2 张来源收据、4 项用途、1 张夜间卡。重投及客户端自报正式均未加数；旧来源、零分母、收据写入失败、撤权及正式模式回滚通过。原 Banner 夜间 2 张与获准演示夜间 1 张已对账。 复用 public.hommio_event、hi.receipt、hi.receipt_use 与既有授权／路由；本机品牌 GET evidence 的 view=opens 支持按卡或汇总。 [逐项验收](intelligence/2026-12-17/p0a-open-origin.md)

- 2026-12-18 H03a/H06b 本机同张工程卡从搜索和菜单分别打开券包，再从目录打开香草商品。五条事件逐 ID 对账；只有直接打开已返回结果计入搜索跳转。品牌本月演示读数 3/6，五种桌面设置冷开 151–413 ms、切换 79–96 ms。 DTC /events 对直接结果核对同卡搜索候选，对展开目录核对父搜索返回 shortcut:products。重复 event ID 按现行去重合同处理。 [本机逐笔证据](intelligence/2026-12-17/p0a-quikr-jump.md)

- 2026-12-18 H06b 普通 DTC 积分问卷。新工程卡实答 Vanilla 获 4 分，品牌提交卡数 2→3，答卷与当时两个选项逐事件核对。改题、重投、题版表被锁及两表空库恢复已验。 隔离普通积分问卷 GET/POST 的可选 formVersion 在真实提交时核对，旧客户端沿旧合同。过期返回 409，建议刷新。 [实证](intelligence/2026-12-17/p0a-survey-form.md)

- 2026-12-18 H06b 普通 DTC 问卷已在本机从卡级答卷验到审核声明。逐 ID 验证 1 份来源、2 项用途；品牌页面五个时点读回未知→vanilla→未知→vanilla_flavor→vanilla_flavor。另一品牌 404，登出 401，撤权后历史隐藏。六表空库恢复通过。 正常积分问卷继续走 versioned submit，提交后私有来源分流；品牌 evidence?channel=dtc&view=survey&cardSn=… 支持 asOf，按卡鉴权。 [本机验收](intelligence/2026-12-17/p0a-survey-declarations.md)

- 2026-12-19 H06b 工程卡实际提交两种口味和 4/5，一次获 2 积分，1 个事件、1 份收据、2 道答复。品牌页面先读到部分审核的可可，再读到同题的香草和可可；评分保留整数及量程。13 项授权续期与历史边界回归通过。 view=survey 按答复返回 answerKind、complete、ratingScale；多选的 value 为已审核选项数组，评分为数值。 [逐笔验收](intelligence/2026-12-17/p0a-survey-typed-renewal.md)

- 2026-12-19 H06b 社区收藏在两设备同卡实测。收藏和取消各 1 笔事件，两份收据各含服务及分析用途。品牌实读曾收藏 1 张、当前收藏 0 张、收藏后取消 1 张；迟到重投保持取消，原关系 0 行。 本机 GET 社区页含 bookmarkOperationIds，POST 可传 operationId，成功翻转回 eventId；兼容旧 POST。品牌 evidence 的 view=bookmarks 支持 cardSn 和 asOf。 [实证](intelligence/2026-12-17/p0a-community-save.md)

- 2026-12-19 H06b。隔离非会员 DTC 目录声明 recipeObservation，消费者可独立 POST recipe-observation，传 recipeId、viewId；满五秒追加服务端 startEventId。同一区间重投返回同一个 eventId。普通奖励 POST recipe-read 保持原合同，预览不发阅读观察。 [食谱逐事件及授权证据](intelligence/2026-12-17/p0a-recipe-read.md)

- 2026-12-19 隔离清单 GET view=list 返回 recipeListPortions 后，食谱提交在新增或更新的厨房来源中携带 selectedServings 和 amountKnown。缺数值用量时保留旧业务处理，品牌报告显示未指定。旧批次没有份数时返回未知。品牌 GET /api/admin/intelligence/evidence?channel=dtc&view=ingredients&cardSn=... 返回来源与当前待购状态。 [食材来源实证](intelligence/2026-12-17/p0a-recipe-list.md)


### 2026-12-19　同卡清单与食谱的用途依据

消费者操作仍走原入口。一张卡同时使用食谱和清单时，同一动作按用途对账；停止分析后消费者仍可改清单。品牌按来源显示已观察或未知。已发布待购数的续期兼容待修。 [工程记录与证据](intelligence/2026-12-17/p0a-purpose-set.md)


2026-12-19 H07 消费者原提交协议不变。品牌对持续授权的同卡显示 2→2→1→2，停止并重新签发后仍显示未知。食谱读回只选实际变更，快照保留给计数任务。 [验收记录](intelligence/2026-12-17/p0a-list-renewal.md)

2026-12-19 H07 同箱子两次正式问卷可在品牌问卷读回的 stock 数组形成同店商品的卡级当前值；撤权、更正及过期后依合同隐藏。Quikr 试卡原件只具备留档用途。 [验收与证据](intelligence/2026-12-17/p0a-demand-states.md)

2026-12-19 H07 本机 Quikr 文字提交取得页面内暂时凭证，通过原收件附带会话。两端按同一 turn、receipt 和 reply 核对。GET 原留档能力仍可用；POST conversation 开启或结束。品牌证据接口增加 view=quikr，不返回原话／凭证。 [工程实证](intelligence/2026-12-17/p0a-quikr-session.md)

2026-12-19 H06b 在同一工程卡会话先键入再购再提交原音，经私有文件确认后，品牌读到两轮、当前需求未知；待确认文件不计正式提交。重试、他设备、未转写及旧收据已逐笔核对。 [录音及会话证据](intelligence/2026-12-17/p0a-quikr-audio-session.md)

### P0-A 注册卡动作与品牌读回

登记 DTC 卡使用 GET /api/consumer/cards/{sn}/observation 查能力，POST 同路径提交 id、name、time、properties。原话、录音、问卷自由文本和联系方式不进入通用 properties。共享卡记录与核验个人单列，结账点击与订单付款分属不同来源。品牌使用登录态访问 GET /api/admin/intelligence/profile；view=stores 枚举允许的店，store、kind、ref 读取 card、person 或 product。before 与 beforeId 成对翻页。试用及逐事件记录见[P0-A 首版试用与逐项实证](intelligence/2026-12-19/p0a-first-release.md)。

2026-12-20 Quikr。前台商品意图负责选本次展示。每次文字提交及最终语音按用途独立收件，使用相同 turn 对账，展示不等待解释发布。language_gate / language_notice 分别表示交互语言判断与实际提示。[Quikr 逐轮独立分析与实证](intelligence/2026-12-20/quikr-integration.md)

2026-12-20 · 启用首店采集的登记卡按店查许可。录音传同一轮次与会话，存储确认后原生识别的最终文字通过 POST /quikr?view=conversation 的 final 操作归入同轮。失败允许同键重投，前台英文展示与后台解释独立。消费者静态站点另需网关接通同事的独立意图服务。 [首店范围与验收](intelligence/2026-12-20/first-store-release.md)

2026-12-20 · 通用 /api/consumer/quikr/voice 能力正常返回 enabled=false；登记试卡的 /quikr?view=original 必须识别 enabled，旧 shortcuts 菜单不构成存储能力。对于带原音轮次标记的试卡 POST 专门转到 Brand Hub 并由后端核验；普通录音沿旧路径。 [首店发布记录](intelligence/2026-12-20/first-store-release.md)

## P0-A · For You 商品加载、可见曝光、注意线索与点击

2026-12-20 确认四项分别表述、记录和统计。适用范围为商品 Banner 和商品列表。同一商品在两个位置出现时分别记位置；消费者未核验身份时，分析粒度保留为卡、浏览器及访问。

|概念|可核实的事实与统计单位|工程状态|
|---|---|---|
|商品加载|建议以本次页面展示中某位置的商品卡片首次完成渲染为一次。同位置重复渲染去重。接口返回、图片下载可单做技术诊断，均不足以证明消费者有机会看到商品。|首卡普通动作合同未提供独立的商品加载事件。|
|可见曝光（Viewability）|当前首卡 For You 商品组件在前台、相交面积至少一半、16 个采样点至少 8 个命中组件或后代，并连续满足计时至少 1 秒；同次展示同一位置只记一次。商品 Banner 与商品列表分位置；仅内容 Banner 的可见不能算作商品曝光。|已有 product_impression。历史记录须保留采集版本与来源，无法核验可见门槛的旧记录列为未知。|
|注意（Attention）|消费者是否实际关注某一商品通常不可直接观测。后续可采商品处于前台且合格可见的停留时长、滑走后主动回看等证据。分别保存可观测行为与按规则版本派生的注意信号。自动轮播、切后台、一次横滑均不足以证明对某个商品有兴趣。|首卡普通动作未形成商品级注意证据或单独的注意指标。缺证据按未知，不能记为零注意或默认有兴趣。|
|商品点击|主动点按或键盘激活某个商品入口，保留商品、位置与动作 ID。详情成功打开另记；允许先点击后达到曝光时间，不能因此补一条曝光或注意信号。|For You 已有 recommendation_click。核对具体入口和来源，按动作 ID 去重；横滑 product_rail_scroll 独立统计。|

验收分开做。屏外已渲染商品只计加载；快速掠过不足一秒不计合格曝光；静置前台达到门槛只证明合格可见；横滑整个栏无逐商品注意或点击；快速点击可有点击且无合格曝光；点击后详情加载失败仍保留点击。新增加载与注意信号实施时再分别验证。P0-B 使用标签应明确为“有可见曝光记录的卡”“主动点击商品的卡”，注意代理另报覆盖率与口径版本。

首店 Klaviyo 来源 Banner（候选版本）。For You 的活动型 Banner 可额外返回 sourceVersion（UUID）。可见满既有曝光门槛和主动点击时分别提交 banner_visible / banner_click；campaign 为本地活动 ID，ref 为实际显示的版本 UUID。其他商品事件沿用商品 ref。未展示、撤下、仅加载或仅符合受众均不产生来源曝光。运营端按试卡、品牌、版本及已授权的原始事件读回。双人实卡待验。

2026-12-21 · 登记卡有会话、Klaviyo 成员未核验且无已核验 Toki 会员时，个人受众读取不提供分群事实，返回 `X-Hommio-Audience-Max-Age-Ms: 0` 与 `X-Hommio-Audience-Recheck-Ms: 30000`。后者仅调度一次后台读取；任一有效的已验证资格到期仍独立清除并复核。相同卡的多个读取共用复核定时器，离开、身份变化或进入后台会取消它。旧接口单独返回有效期的语义保持原样。

- 2026-12-21 · 模拟域名从 /sim/p/{SN} 进入，服务端建访次后访问同源正常卡页。该域名在消费者 bundle 前装载测时脚本，仅为同源卡 API 的 POST 附加当前标签页访次与动作信息。正常卡页代码及正式 HTTP 合同沿用原版本。

- 2026-12-21 · Klaviyo 通用来源不传 sn，原试卡范围保持。当前 Shopify 登录和独立可信 Klaviyo ID 证明均有效才读分群，未知回默认。品牌详情 GET /api/admin/campaigns/klaviyo-results?view=live&channel=dtc 读版本，曝光点击以可读事实计。

- 2026-12-21 · 模拟卡入口改在 tapnext /sim/p/{SN}，普通 /p/{SN} 继续采用原合同。当前模拟访问和事件接口、清单读写及不可用操作见[联调规格](intelligence/household-year-simulation.md)。

### 2026-12-21 · DTC 身份与来源复核
同店登录后，可信 ID 映射和有效的分群用途许可均具备，方可按已确认的成员身份定向。当前会话与卡分别判断。消费者不能提交 Profile ID 或许可依据。已发布 Klaviyo Banner 在来源尚待确认、超过 15 分钟未确认、归档或导入字段变更后回落到其他合格内容或默认，不以资格或后台复核计曝光。客户端无需同步查询 Klaviyo。商品基础画像不改变前端价格、库存与排序合同。

### 2026-12-21 · 同域模拟卡

普通 /p/{SN} 保持原链路。模拟构建只从 /sim/p/{SN} 接收 simulated_at（美东起点）和 device_id，核准后到 /sim/app/p/{SN}。模拟页面在加载公共消费者包之前安装传输层，按 SN 和设备划分浏览器存储；请求只可到同卡 /sim/api/consumer/cards/{SN}，不向上游转发浏览器身份。每个写入验证访次、开关代次和经过时间，关停后拒绝旧请求。失败不可回退普通入口。

公共信息以登记卡匿名 GET 为准，模拟钱包、清单、收藏和问卷状态按模拟家庭读取。模拟和普通入口共同读取 Shopify 商品、图片、可售规格与价格，共用加购、改量、移除和结账地址生成规则。Hommio 店按已核验的测试模式允许进入 Shopify 结账；仅使用测试卡。其他外站、真实扣款、营销、付费模型和原件归档仍不开放。Quikr 返回原件不可用时仍记录输入和处理分支。普通采集授权不受模拟开关影响。详见[双入口规格与实证](intelligence/household-year-simulation.md)。

- Quikr 结果点击继续使用原有 candidate_id 和 search_id。由商品入口展开目录时使用 entry=expanded_catalog 和 parent_search_id，两个搜索 ID 互斥。模拟结果来源必须可追溯到同卡同设备在当前开关代次的搜索；普通事件按既有合同处理。

- 2026-12-21 · 本地修正，未发布。补充登记卡个人受众时效约定。登记卡对话里仅由同卡已发布目录生成的纯商品选项可保留。活动型商品 Banner、混合结果或需要资格的回答不享受此例外。附券用现有 records 重新核验，换账号清空旧问题。语音取消或临时英文字幕未确认时清空临时状态，不产生新提问，自动续听无输入时保留上一答。原件授权、接口与日志合同不变。

- 2026-12-21 · H06b 发布复验 80642da。上述本地修正已发布至 B01 普通卡和模拟入口。首卡匿名读取行为采集开启，原件和语音留档能力关闭。保留两条访问路径原有权限差异，见 [Quikr 实际流程](intelligence/quikr-live-flow.md)。
- 2026-12-21 · H06b 普通卡统一。所有 /p/{SN} 与子页面共用同一正式消费者构建。版本更新时同时核对旧收藏链接、非首卡直达与站内跳转。品牌、渠道和授权由业务服务决定，不再用 SN 选择 HTML 或媒体。保留模拟入口及访问限制。
- 2026-12-21 · H06b 更新。普通 /p/{SN}/quikr 的同源 POST 统一校验登记，保留 Origin、Referer 和 X-Quikr-Intent。卡 API 所有路径共用登记卡后端。Hommio DTC 新增及现有卡 GET observation 获准后 POST 相同 ID 重试。原业务 /events 继续服务既有统计，不能与 observation 直接相加。模拟入口独立。详见[全店实卡验收](intelligence/2026-12-21/registered-card-rollout.md)。

### H06b · B02 双入口本机版（2026-12-21，未部署）

- 模拟入口验证美东时间后，返回 simulatedStart 给券包时钟。真实系统时间继续负责 OAuth、请求超时和接收时间。前端没有自行选择正式 / 模拟数据表的权限。
- 模拟页面沿用普通的请求路径。shared-browser.js 将同卡请求移到 /sim/api/consumer/cards/{sn}/ 下，加入访次令牌。Quikr 的 POST /api/consumer/quikr/intent 在此处映射为 quikr/intent。服务端经登记和访次双重核验，使用同一个意图处理器及同一额度。未授权访次、非本卡、非支持方法仍被拒绝。
- 网关仅为 me、connect、disconnect、earn-actions 中转模拟凭证。内部调用 /api/consumer/cards/{sn}/simulation/{area}，另有只读 access 供 Quikr 验证。connect 返回 authorize，浏览器走 Shopify 并回到 /api/consumer/shopify/callback，模拟 state 仅能回到 /sim/app/p/{sn}/coupons。退出保留账户面板，私有内容失效。设备 ID 单独不能登录。
- earn-actions 从服务端取当前卡、当前模拟时间的状态。可执行任务展示进度，达标后按原 UI 隐藏当期任务。领券由服务端校验已发布的配置、余额、过期时间，兑换只产生模拟票据。真实支付、第三方积分、发送营销事件不在本机验收内。

### 2026-12-21 · H06b 家庭操作补采（本机）
[新增事件和核对口径](intelligence/2026-12-21/journey-events.md) 更新上文“首卡未提供加载事件”的本机实现状态。普通与模拟使用同一 observation 结构，时钟和设备沿用现有入口。加载、合格曝光、可见时长和点击分开统计。新增 Quikr 商品结果点击以 turn、ref、访次关联到达。未修改原件或对外授权。未上线。

2026-12-22 · For You 的公开官网。DTC 首页及消费者预览返回的 `appearance.websiteUrl` 若指向同店 `storefront.domain`，使用已核实的 `storefront.origin`，保留原路径、查询参数和锚点。独立品牌官网、无可用主域及 Amazon 保持原值。More 标题继续使用此字段。

### 2026-12-22 · 登记卡 DTC 底栏

GET /api/consumer/cards/:sn 的 DTC 首页返回 rewardsProvider（toki 或 hommio）。直接进入购物清单、社区或 Quikr 且没有同一 SN 的状态时，GET /api/consumer/cards/:sn?view=rewards-provider 只返回 sn 与 rewardsProvider，对不存在或非 DTC 卡返回 404。券包以原有 /records 的 loyalty.provider 为准，包括 guest。Toki 时显示 Rewards，普通 DTC 显示 Coupons，Amazon 不显示。沿用 /p/:sn/coupons 和历史券，切换 SN 不复用上张卡的服务商。消费者实现见 HommioUserExperience main d4c9b96。服务端上线前旧版首页可能仍显示 Coupons。

2026-12-22 · 连接 Toki 的 DTC 游客在 /records 的 loyalty.state=guest 时可收到 levels 数组，仅含当前店有效等级 name 和 benefits 文本数组，缺省不展示。免登录展示不代表会员归属。保留 /coupons 和非会员商家的原导航。Shopify 已核验商品 URL 采用默认语言。通用默认图跟随商品，自定义素材保留。Quikr 遇跨站结果且位于 iframe 时等用户点击新标签链接，独立页仍按原规则跳转。

2026-12-22 · 双端首屏提速。登记卡首页优先读取 hasReadyCoupon 布尔值，缺值回退同卡 /records。无会话的 Toki open_card 成功后响应头 X-Hommio-Wallet-Changed: 0 表示无需因该事件刷新，其他情况保留原刷新。首页回退查询尚在途时，打开同卡钱包可共享一次 GET，完成后不复用结果；身份变更、页面隐藏和钱包更新时丢弃预读。HTML 首读匹配当前路径和卡号，个人响应 no-store。

### 2026-12-22 · Brand Hub 测试 Shopify 持卡人登录

DTC 管理员在 Shopify 设置第二步通过 `PUT /api/brand-config/customer-sign-in` 保存店域名、版本、客户端类型、Client ID 和可选的新密钥，`POST` 同路径凭店域名及版本领取两分钟单次测试入口。消费者站点沿用 `GET /api/consumer/cards/{sn}/connect?setup=…` 与 HTTPS `/api/consumer/shopify/callback`，需保留查询参数和浏览器 Cookie。测试令牌不得用于日志或分析。回调须与 Shopify 允许地址完全一致，Public 客户端同时配置该地址的 JavaScript origin。

仅测试入口发起的同品牌同店同版本 OAuth 在查到客户身份后标记 Verified，返回独立结果页。测试不创建或替换持卡人会话，不触发 Toki、积分或 Klaviyo。普通卡和模拟入口继续使用原协议。上线需要先迁移数据库，再更新登记卡 API 与 Brand Hub，消费者静态页面无需新版本。

### 2026-12-22 · F04 社区信息流互动

实卡 DTC 和 Amazon 继续使用 POST /api/consumer/cards/:sn/events。community_impression 和 community_content_click 均传事件 UUID 与 properties.post_id。前台信息流中至少 50% 的帖子连续可见一秒，每次访问每帖只计一次曝光。点击原帖计内容点击，商品跳转仍为 community_product_click。隐藏标签页重置计时，滚回或切换筛选不重复。预览传输、QTEST 和样例不写两类新事件。服务端对同品牌、同渠道、仍可见帖子校验，非法 ID 返回 400，无可见记录返回 404。月报只计接入后实际记录。

2026-12-23 · DTC Toki POST recipe-read 起读按有效店铺会话返回 attempt 与已同步 points。连续可见五秒提交同一 attempt，过早按 retryAfterMs 补足；只有完成阶段通过会员与去重核验才发奖。批量 shopping 和 recipe-read 响应可含 reward {state:pending,operations}。同会话 POST reward-status {operations} 只读本店本人本批，返回 pending、none 或 credited + points；缺金额不报已发，切换卡停止回查。普通 Hommio、预览及隔离路径保持原合同。

### 2026-12-23 · D07 / H06b 实卡阅读、清单反馈与 Analytics
R2 修订上述起读响应。店铺会话有效时并发起读、核对会员及同步规则，只有匹配会员、规则有效且获得阅读票才下发 attempt 和 points。未匹配不显示阅读积分，既有清单和食谱仍可用。服务端以同卡、同会员、同篇、同票核验五秒；奖励轮询只按本批确认的实发金额提示。浏览采集沿用独立授权，不以成功发分作为一次浏览。

2026-12-23 · F14。登记的 QTEST 无箱卡在 For You 走原始 SN 与已验证会话，允许匹配同品牌同渠道全部磁贴活动以及已验证的等级活动，不能命中指定批次。活动排序不变。没有匹配且尚未设置品牌默认内容时，平台预置图可带现有 activity 目标、Visit store 文案及归因后的当前 DTC 店铺首页地址。换店未验证、缺少归因、显式 No link 均不自动生成地址。未增加前端协议字段。需部署 20261223081000_hommio_preview_card_home.sql 及卡 API。

### 2026-12-23 · DTC 推荐和阅读

More 预览通过原只读预览通道传递候选商品，不保存或计入业务统计。登记卡在可监测时向 /events 发送 product_tracking_ready。商品在前台至少半幅连续可见一秒发送 product_impression，每视图每位置一次。就绪和曝光失败用原事件 ID 重试一次。每次 recommendation_click 独立记录，quick_click 表示点击时该位置尚未达到曝光条件。placement 使用 banner 或 product_list。旧事件缺失标记时不推算点击时长。额外观察仍受原权限控制。

DTC Settings → Tracking 对应 /brand/settings/activity-tracking。普通事件状态表示接口支持，实际覆盖看 Analytics。食谱起读与连续五秒阅读依赖消费者构建开关、服务及按店授权，独立于积分。上线先核对并应用 20261223093000_hommio_click_timing.sql，再更新后台和消费者。用获准登记卡验证快速点击、合格曝光、阅读与后台同期间结果。

### 2026-12-23 · 双端品牌名称

登记卡的 `brand` 和 `appearance.name`（如有）读取卡所属客户的 `hommio_brand_setting.brand_name`，DTC 与 Amazon 共用。未设置时 `brand` 为通用 Brand，`appearance.name` 缺省；消费者端有已配置的 `appearance.name` 时优先显示它，包括过渡期旧响应。设置保存后下一次请求及切页读新值。旧 FC、Amazon 发布磁贴和后台预览同样按已验证归属读取当前名称；账号昵称及店铺、商品来源名称不进入品牌展示字段。历史签署凭证保留当时快照。先应用四条品牌名称迁移，再部署 Brand Hub 与消费者应用。

2026-12-23 · F09/F10 会员积分账户。匿名未认领卡保留独立卡积分；经本店 Shopify 验证的首次认领使卡历史积分归同一会员，之后已认领的多卡共享余额和领取额度。服务端按卡会话校验身份，公共响应无需传消费者 ID 或声明归属。已认领卡的其他账号或访客须登录对应账号才能查看和领取该钱包积分。Toki 普通会员仍按供应商同店账号识别，两张卡的实际余额来自同一 Toki 会员。

`GET /records` 新增 `pointAccount`（`anonymous`、`member`、`account_required`），历史积分迁移可显示 `legacyAvailable`、`legacyPending`、`legacyReview`、`legacyTransferred`，后者仅在真实确认金额等于批次金额后计入。`GET /earn-actions` 保留 `state` 并对 Toki 状态增加 `deliveryStatus`、`errorCode`、`confirmedPoints`；明确失败或零额提供 `failed`，待发、核验、审批及长期核查区分显示。客户端刷新有界；实际到账继续触发钱包读回，不将预留或未知积分计入余额。

### 2026-12-23｜登录回跳与管理员测试结果（本机）

- 消费者端 /p/{sn}/coupons?connect=success 首次加载复用已带新会话的 records。继续清理本地私有选择，并通知其他标签作废旧身份。仅登录返回时首次读取 records、me、earn-surveys、earn-actions 遇网络错误或 5xx 自动重试一次，4xx 不重试。空问卷先返回时保留任务等待提示。发分和开卡计数规则无变化。
- 管理员测试回调成功写入同一版本后，浏览器获得限定回调路径、HttpOnly、有效两分钟的结果凭证。相同 state 和 code 的成功回调仅复显 Sign-in verified，不再换令牌、不建卡会话、不更新状态。凭证使用进程临时密钥，换实例、重启或过期需回 Brand Hub 查看实际验证状态。缺少证明、不同授权码或其他浏览器不能凭回调地址确认成功。

登记卡 DTC 钱包在已登录同店 Shopify 且 Toki 明确查无会员时，/records 可返回 loyalty.state=unmatched 和 joinUrl。joinUrl 来自该店当前保存的有效 HTTPS 奖励页。消费者点击 Join rewards 在当前标签页前往该地址，自行入会。地址缺失时仅显示无会员提示，供应商不可用时显示查询异常。

2026-12-23 · 登记卡 Toki 问卷。提交成功的 state 保持 completed。reward 为 credited 时 points 是已确认金额；pending 表示正在核对，denied 表示明确拒绝，none 表示本会话无可展示奖励。消费者用原问卷 surveyId 和只含该提交 operationId 的 operations 调用同卡 POST reward-status，只读核对；确认后重新读取钱包。零奖励问卷可省略 reward。后台采集授权和报表期间继续决定食谱阅读数的可见性。

2026-12-23 · 消费者失败提示。卡片请求的错误正文、HTTP 状态和第三方诊断只供内部排查。消费者端根据已识别的业务结果选用固定文案，未知错误使用当前操作的恢复提示。提交失败保留当前问卷的输入；提交成功与积分到账分别呈现。待确认时即使响应带有面额也仅显示已交卷，收到该次操作的实发回执后再显示积分。购物清单只自动重试读取，领券与问卷写入由消费者选择是否重试。旧磁贴登录和解绑回跳仅携带已知的消费者提示。

2026-12-23 · 正式 DTC 食谱默认统计。正式 DTC 的 shopping（含 view=list）可返回 recipeObservation=true。食谱详情可见时 POST recipe-observation，传 recipeId、viewId。持续可见五秒用相同 viewId、返回的 startEventId 确认，临时失败仅以原标识重试一次。品牌按卡的正式渠道归属统计。

### AM03 · Amazon 实卡问卷与商品曝光（2026-12-29）

Amazon 已装箱卡的 For You 用 GET /api/consumer/cards/:sn/amazon-surveys 读取 surveys。每项有 id、title、revision、questions。用 POST 同一路径提交 JSON {id,revision,answers}，answers 使用上文 questionId 加 option、options、rating 或 text 格式。成功返回 submitted=true，已答或题版过期为 409。只关联卡，无需登录，不发奖励。预览、样例、DTC 不使用此接口。受众、题版、投放窗口和重复间隔在提交时重新检查。消费者主仓为 HommioCustomerExperience，入口在 CardHome 的 Quick survey。
Amazon 与 DTC 共用 For You 可见性观察。Amazon real card 的 product_tracking_ready、product_impression 走 /events，后者校验当前卡 home 的商品及 placement（banner / product_list），沿用事件 UUID 重试去重。答题弹窗暂停曝光计时。不可由点击推算曝光。

### AM04 · Amazon Analytics P0（2026-12-29）
Amazon 装箱实卡通过 /events 记录 tool_use，tool 只接受 shopping、added、completed、quikr、community、survey。每次进入工具或打开一份问卷计一次，清单新增与勾选按实际保存项数计。Quikr 由服务端返回 searchId 和候选集，客户端本地完成且未获服务端 ID 的文本或语音搜索用 UUID 发送 quikr_search，含 query 与 result_ids，不计取消、失败、预探未命中和快捷按钮。quikr_open 传 search_id 和 candidate_id，服务端校验同卡同渠道同品牌及候选集。避免提交联系信息。预览和样例排除。社区复用原有可见、原内容打开和关联商品点击事件。问卷仅写匿名答卷，无需重复写完成事件。

### 2026-12-30 AM14 Amazon 自动归因链接

对已授权且匹配活跃卖家和站点的 Amazon 入口，服务端优先使用 Ads 返回的非宏模板。仅对已同步可购买且 smid 一致的商品和已登记的完整 Amazon Store 地址应用。按 banner、for_you、quikr、community、shopping_list 区分广告组，按活动、入口和目标地址生成创意标识。保留卖家参数，消费者端直接使用返回链接，无需再拼接参数或上传成交。订单服务、评价及 DTC 不加自动 Tag。断开后新请求回到原静态配置和商品可用性规则，已经发出的链接无法撤回。
