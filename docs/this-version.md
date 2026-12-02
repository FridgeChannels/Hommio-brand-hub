# 这一版

全部功能的目标和测试在 `docs/brand-console-build-plan.md`。状态在 `docs/development-list.md`。表和字段在 `docs/hommio-schema.md`。本文件只保留这一版相对旧代码的边界。

2026-12-01 的范围取代下面原来的「今晚」范围。卡面预览仍然不做。消费者埋点由消费者项目调用接口写入 `hommio_event`，清单在 `docs/consumer-integration.md`。消费者项目不直接写数据库。

## Brand Hub 导航和配置状态（S06）

左栏按 Orders、Resources、Magnets、Analytics、Settings 排列。S08 要求桌面和手机默认展开所有分组，每组独立收起；一级菜单标题、侧栏品牌标识和设置子导航都移除附加的小标题。Resources 包含 Products、Quikr、Survey Content、Community、Points、Rewards、Membership；Magnets 包含 Batches、Campaign、Preview & Publish；Analytics 使用现有指标库的七组；Settings 包含 Brand Identity、Integrations，授权、账号和 Tracking 从设置内进入。渠道约束沿用现有业务。旧页面的直接地址继续有效。

Setup Status 是侧栏常驻入口。先检查当前销售渠道的连接，再列商品、券、箱子和已发布 Campaign。DTC 另列可选的 Loyalty 和 Recharge，后者指向 Quikr 手工链接。分别说明任务的影响与入口，样例、读取失败、已有箱子和已发布活动各自按可证明的事实显示。首次从首页进入 Integrations，回访保留原分析首页。Preview & Publish 可查看已保存的受众、时间、内容并进入已有发布编辑器；消费者模拟和历史版本仍待单独交付。

## 后台加载性能

本版及后续版本的业务页面沿用全项目的 1 秒标准。规格与验收记录写明首次打开、侧栏或页内切换时用户实际看到的数据，以及各自用时。测量条件、缓存隔离和保存后的读取要求见 [项目标准](../AGENTS.md#业务数据在-1-秒内可见)。

S07 覆盖当前 Brand Hub 的资源、Magnets、七个分析入口、设置、Setup Status 和原有业务深链接。直接打开与点击切换分别计时，结束点是业务数据或服务端确认的状态。无真实记录的页面单独说明。后台已有的编辑、数据源和授权边界继续适用。

后台按页面读取数据，独立查询并行。登录页和后台页直接加载预编译的本地脚本。在同一品牌、相同渠道下验证整页刷新和侧栏切换，保留原有响应、权限与保存行为。

本轮继续优化有数据的 Orders。第一次读取时合并客户和订单关系查询，直接进入页面时订单先显示，侧栏切回可复用 30 秒内已读取的订单。服务启动时预取公开验签密钥并复用到数据库的 TLS 连接。每次返回数据仍需确认当前登录身份。以首条订单的实际数量可见计时，目标为 1 秒，同时记录无缓存与有缓存结果。

## 目的

品牌后台的普通标签、表头和标题使用自然大小写，缩写和编号保留原文拼写。验收时打开 Orders，查看导航分组、订单卡片，再点开订单查看详情。组件样式和内联样式都纳入回归检查。

品牌选中一个或多个箱子后，这些箱子里的 SN 在活动期间打开卡片，移动端看到的是这次 Campaign 的首屏、推荐商品和优惠。活动结束后回到默认内容。同一张卡上填写的购物清单记在这个 SN 上。社区内容用同一套字段展示。Quikr 把下单意图定位到品牌页面库里的候选页，用户选择后才进入。

不在这一版：卡面预览、非官方评价抓取、沿用旧后台信息架构、对接 Recharge。按维度圈人、Toki 动作上报、Klaviyo 事件写入维度，按 `docs/brand-console-build-plan.md` 做。订阅、退订、跳过用品牌填写的固定地址。Amazon 渠道的 Connections 只列出 Amazon，不列出 Shopify、Klaviyo、Toki。

## 可执行性

调研只填这张表。不通过时按「处理」改本文件，然后才能写对应的代码。

| 事项 | 通过标准 | 不通过时的处理 | 状态 |
| --- | --- | --- | --- |
| 默认展开是否需要读取业务数据 | 分组及渠道入口由现有本地导航配置生成 | 在侧栏内维护展开状态，不增加页面预读 | 已确认，分组显示只需更改本地界面状态和文案 |
| 新导航是否有可用目的页 | 可复用资源页、渠道指标库和发布编辑器 | 没有消费者模拟或历史版本时，只展示可检查的发布内容和现有操作 | 已核对七组指标、现有 Campaign 内容块和发布动作 |
| 配置状态是否可从现有数据核实 | 按登录品牌和渠道只读，区分样例、真实资源、未知 | 无同步记录时只报告目录事实；有箱子仅说明批次可用 | 已核对商品及券的种子、供应商连接、箱子与已发布 Campaign |
| 箱子编号和箱内 SN 从哪里来 | 有一份真实订单：每个箱子的编号，以及箱内全部 SN | 目的不可执行。先补这份关系，不开始 Campaign | 未通过。仓库里没有箱子表，也没有订单装箱清单。只有卡的 SN |
| 移动端默认内容 | `/p/{sn}` 当前读整张卡的品牌参数，没有按活动切换的首屏、推荐商品、优惠 | 仍可执行。新建 Campaign 覆盖层，不把活动写进 `magnet_brand_param` | 已确认。消费者页 `src/fc/components/tap.jsx` 目前是 Shopify 登录，不是这三块内容 |
| Quikr 实现 | 每个渠道一份说明，由商品、可用券、已发布活动、品牌链接生成。匹配只能选说明里的一条。选不中就回答找不到。商品跳转由服务端拼 UTM 或 Attribution tag | 没有 `GROQ_API_KEY` 时不调用模型 | **适配器已接上。** 2026-12-01。匹配只读已保存的条目，并用严格枚举调用 `openai/gpt-oss-20b`。密钥放进 `.env` 后即可测。见下方 Quikr |
| 官方社区字段 | 能映射到来源、作者、正文、图片、关联商品、时间、原文链接 | 格式仍按这七项保留。用手工样例证明能展示 | 今晚不接官方授权。仓库里没有官方账号凭证。格式用手工样例证明 |
| 商品同步字段（供列表与 Quikr） | Products 只接 Shopify（DTC）或 Amazon SP-API；字段与 Quikr 匹配词按渠道定稿；刷新后目录自动更新 | 不扩未定稿字段 | **可开发。见下方两层规则** |
| 优惠券同步字段 | Coupons 进来是清单。DTC 没接 Toki 时同步 Shopify，点开才写可用、库存和解锁；接了 Toki 后清单只显示 Toki，积分不在这里改。Amazon 同步 Coupon 促销，无积分 | 清单、解锁、来源分开。不把积分做成券上的一列 | **已应用到 fridgechannel。** Coupons 页读写三张表。还没有真实来源拉取。见下方 Coupons |
| Community 书面授权后落库 | 邮件不入库。Hommio 打开该品牌 Community 后，品牌才能开关同步；默认为 Hommio 找好评，自选时才限定渠道和商品标签。评价只留 4–5 星且有正文；只挂上唯一对上的 `hommio_product`；页面读 `hommio_community_post` | 没打开、同步关闭、对不上唯一产品、或低于 4 星的内容不入库。抓取实现不在这一条里 | **开关和规则已定。邮件不落库。见下方 Community。不写抓取** |
| Membership 的等级用于匹配 | 品牌接上 Toki 后能拿到等级和品牌在 Toki 的配置。持卡人登录并连接 Shopify 账号后，用这个账号向 Toki 确定他的当前等级和会员信息。Campaign 和问卷按这一档决定给谁。Actions 里这一档可以有自己的每次得分和最多得分 | 登录响应本身不带等级。用已连接的账号去 Toki 查。具体查询字段等 Toki 的 reference，在那之前不写猜测的查询 | **流程已确定。** 2026-12-01。见下方 Membership。不写向 Toki 取等级的查询，直到字段到来 |
| Recharge 与 Toki 是否对接 | 磁卡只跳到品牌填写的固定地址时，不调用 Recharge。积分、会员等级和券来源仍要 Toki | 不对接 Recharge。不使用邮件魔法链接，也不读取订阅事实。Toki 继续按 Membership、Actions、Coupons 已定流程对接。向 Toki 取等级的查询仍等 reference | **不对接 Recharge，对接 Toki。** 2026-12-01。订阅、退订、跳过、换品、改频率用品牌在 Quikr 写的固定地址。认人靠浏览器里的店铺登录。Toki 没接时积分在 Hommio；接上后动作上报给 Toki，券改看来源。Shopify 与 Toki 都接上后，Campaign 和问卷才出现会员等级 |
| Dashboard 指标的底数 | 归因金额只来自 Shopify 或 Amazon Attribution 的周期报告，粒度是品牌和渠道，不落到 SN。复购家庭由同一张卡先兑换券、再跳走来估算，不写进归因表。其余指标来自 `hommio_event` 或已有业务表。行为事件随动作写入，打开页面时现算。归因报告每天覆盖当月。样例同步写入同一批表 | 没有报告或事件时不显示 0。不用跳转次数填金额。不向 Toki 猜测积分合计 | **读取和样例同步已接上。** 2026-12-01。见 `docs/dashboard-metrics.md`。品牌后台已开发的页面改为读写库表，见 `docs/hommio-schema.md` 的「每个功能的读写」。真实的消费者埋点、Shopify 归因和 Amazon Attribution 导入还没接 |

### Membership（2026-12-01）

匹配要两步都完成。品牌先接上 Toki，Hommio 拿到会员等级，以及品牌在 Toki 里已经配好的那一套。持卡人再在这张卡上登录 Shopify，这张卡才绑上这个人。用这个人去 Toki 里对当前等级，对上之后才能按这一档做 Campaign 和积分里「给谁」的设置。

只接了 Toki、人还没在卡上登录：只有等级名单，没有这张卡是谁。只登录了 Shopify、品牌没接 Toki：只知道是这个顾客，没有会员等级。两步缺一，不能匹配。

等级、会员卡和权益仍在 Toki 里配置。Hommio 不让品牌再填店铺域名或 Design ID。对上的结果写成维度 `membership_tier`，一张卡一个当前等级，只给 DTC。Campaign 和问卷沿用现有圈人。一个人同时有好几档时，第一版只记 Toki 认定的当前这一档。

Actions 里，没有会员档的人用所有人那一行。某一档可以有自己的每次得分和最多得分。接了 Toki 之后，页面上的分值仍可改，账本以 Toki 为准。

勋章先不加。公开资料里没有一份可同步的勋章名单。Amazon 没有这个维度。

这个流程是确定的。前提是 Shopify 已绑定：品牌店铺已接入，持卡人也在这张卡上连接了自己的 Shopify 账号。再加上品牌已接 Toki。持卡人连接账号之后，这个账号就是去 Toki 上认人的钥匙。消费者端只交 SN 和这个账号，不传等级。对接说明见 `docs/membership-consumer.md`。

Shopify 已绑定且 Toki 已接上时，Campaign 和问卷从同一份维度库里一起出现 Membership tier。只接一个时，两边都不出现。Actions 可以给某一档单独设分。具体查询字段等 Toki 的 reference。在字段到来之前不写猜测的查询。

### Quikr（2026-12-01）

每个渠道一份静态说明，不是两个引擎。商品同步、券变化、活动发布、品牌改链接时，重新生成这一渠道的说明。问卷不写进去。DTC 说明里可以有订阅、加购、取消订阅、浏览商品，只要这个渠道真有对应链接或商品。Amazon 没有这些来源时，说明里就没有这些段，不是单独禁掉。

便宜模型只做封闭选择。输出被限制成这份说明里已有条目的编号，或「没有」。它不写地址，不写券码，不写折扣。选不中时用固定的「找不到」，不补建议。服务端再按编号取出库里的地址；编号不在这份说明里就丢掉，仍回答找不到。商品地址由服务端附上已经配置的 UTM 或 Attribution tag。用户要求一份说明里没有的优惠时，得不到新券或新折扣。

品牌在这一页只新增链接。说明、商品和券是只读的。链接保存、打开页面时，这一渠道的说明和条目写入 `hommio_quikr_document`。匹配只读这份已保存的条目。`GROQ_API_KEY` 存在时调用 Groq 的 `openai/gpt-oss-20b`，输出被严格限制成这些编号或 `none`。服务端再把编号收成一份 JSON：`found`、`explanation`、`result`。`result` 含 `id`、`source`、`title`、`url`。解释句由服务端按标题生成。没有密钥时不调用模型。

消费者端以后调用同一个 `matchQuikrDocument`。持卡人在卡片里说一句话，服务端按这张卡所属品牌和渠道读取已保存的说明，返回同一份 JSON。消费者页面展示这句解释和这一条结果，等人点了才打开。这一版只把品牌预览接上，不改消费者页面。

### Survey 与维度库（2026-12-01）

问卷进来是清单。状态由开始和结束时间算出：未开始、进行中、已结束。可以筛进行中和已结束。打开一份才编辑圈人、单选题目，并看当前周期的人数和选项人数。

同一张卡不是永远只能填一次。品牌自己设定天数。在这个天数内，这张卡这份问卷只能交一次。过了天数，问卷还在进行中就可以再交。每次得分和最多得分写在这一份问卷上，创建或编辑时填写。清单上不先填一份共用奖励。Amazon 的问卷不设分。

圈人只有一份维度库。Campaign 和问卷都按「库里开着、渠道相符、品牌满足出现条件」来显示。条件包括始终可用、Shopify 与 Toki 都已接上、Klaviyo 已同步。维护库里的一行，两处一起变。

### Community（2026-12-01）

品牌按要求发一封书面授权邮件。邮件不入库，也不建授权表。Hommio 读到邮件后，在后台打开这个品牌的 Community。品牌不能自己打开。打开之后，品牌可以按渠道开关同步，并选择「Hommio 找好评」或自选渠道和商品标签。抓取不在这里实现。页面展示已经写入的 `hommio_community_post`。

内容行在原有展示字段上增加：`source`、`kind`（`post` 或 `review`）、`rating`、`product_id`、`posted_at`。同一品牌、同一渠道、同一 `source_url` 只留一条。

展示字段仍是：来源、作者、正文、图片、关联商品、时间、原文。图片可以空。`product_url` 用对上的 `hommio_product.url`，再附上该渠道已有的 `hommio_tracking.tag`。

#### 页面

Hommio 还没打开时，页面只说明要发书面授权邮件，不列出内容，也没有同步开关。打开之后，当前渠道有一个同步开关。DTC 可以选择「Hommio 找好评」，或改成自选渠道和商品标签。Amazon 只有同步开关，好评由 Hommio 找。下面仍是只读列表。没有连接 Instagram、X 或 Amazon 的按钮。没有行时列表为空。DTC 只列出 `instagram`、`x`、`product_review`。Amazon 只列出 `amazon_review`。每张卡片显示来源、作者、正文、图片、关联商品、时间、原文。没有图片就不画图片。评价在来源旁标出 4 星或 5 星。商品名用 `product_id` 对应的 `hommio_product.title`，链接用该行的 `product_url`。按 `posted_at` 新的在前。品牌不能在这页改正文、换商品或删除。

设置记在 `hommio_community_setting`。`enabled` 是品牌级开关，DTC 和 Amazon 两行写成同一个值。`sync_enabled`、`mode`（`default` 或 `custom`）、`sources`、`tags` 按渠道记。邮件不在这张表里。

#### 抓取规则

1. Hommio 还没打开该品牌的 Community 时，不查找、不写入。邮件本身不入库。
2. 品牌把该渠道的同步关掉时，不查找。已经写入的行留在列表里。
3. 模式是 `default` 时，Hommio 找好评。DTC 只收 `product_review`。Amazon 只收 `amazon_review`。不使用品牌存下的渠道和标签。
4. 模式是 `custom` 时只发生在 DTC。只查找品牌选中的来源，并且商品 `tags` 里至少有一个品牌选中的标签。来源或标签为空，则不查找。Amazon 不能改成 `custom`。
5. DTC 自选来源可以是 `instagram`、`x`、`product_review`。Amazon 只能是 `amazon_review`。
6. `instagram` 和 `x` 记为 `kind=post`，`rating` 为空。`product_review` 和 `amazon_review` 记为 `kind=review`。
7. 评价只收 4 星和 5 星，并且有正文。没有正文、或 1–3 星，不入库。
8. 认出产品只使用这个品牌、这个渠道的 `hommio_product`。对上恰好一款才写入，并把 `product_id` 设为那一行。零款或多款都不猜，不入库。
9. DTC 评价：来源地址里的 Shopify 商品 ID 或 handle 等于 `external_id` 时采用。否则只用商品 `title`、`tags` 做整词匹配，仍然必须恰好一款。自选模式下，这款商品的 `tags` 还要包含品牌选中的标签。
10. DTC 帖子：正文里出现恰好一款商品的 `title` 或一个 `tag`。出现多款或没有，不入库。自选模式下，这款商品的 `tags` 还要包含品牌选中的标签。
11. Amazon 评价：从 `/dp/{asin}` 或 `/gp/product/{asin}` 取出 ASIN，必须等于该品牌 Amazon 商品的 `external_id`。Instagram 和 X 不进入 Amazon 渠道。
12. 商品链接不用原文地址。用对上的商品自己的 `url`。

### 商品与券两层同步（2026-12-01）

**Products** 与 **Coupons** 分开接入。Toki **不**参与商品目录。券 **不**进 Quikr 商品候选。

#### Products

| 渠道 | 来源 | 同步字段 | Quikr 匹配词 |
| --- | --- | --- | --- |
| DTC | Shopify Admin Product | `id, title, handle, url, tags, productType, vendor, status, imageUrl, price` | `title + tags + productType` |
| Amazon | SP-API Catalog/Listings | `asin, title, imageUrl, brand, productTypes, classifications, url(dp)` | `title + productTypes + classifications`（**无** Shopify tags） |

本版无 live 密钥时用同形状种子；真授权后替换 client。标签仅 Shopify 商品 `tags`，不是 Klaviyo。

#### Coupons

进来先是当前来源的清单。清单上方是来源和同步。点开一张才进入这一张。同步只改来源事实，不改解锁行。

| 渠道 | 清单来源 | 点开之后 | 解锁 |
| --- | --- | --- | --- |
| DTC，没接 Toki | Shopify `discountNodes` | 设置是否可用、库存，以及解锁 | 只写一行：所有人，条件是积分。还没有会员档，不能按档写分 |
| DTC，接了 Toki | 只显示 Toki。Shopify 的券留在表里，不出现在清单 | 只读。使用跳回 Toki | 不写。价格在 Toki。能认出会员档的时候，已经不能在这里改价 |
| Amazon | SP-API [searchPromotions](https://developer-docs.amazon.com/sp-api/docs/search-promotions)（`promotionTypes=COUPON`） | 只读。状态、时间、ASIN，跳 `dp/{asin}` | **无。** 不建解锁行 |

解锁不放在券行上。一行一个条件，见 `docs/hommio-schema.md`。这一版只产生 `points` + `everyone`。别的条件或多一个会员档，是以后再插入的行，不另做一页。三张表已在 2026-12-01 应用到 fridgechannel。打开页面时按形状补样例，不假装已连 live。

## 今晚能跑起来的范围

以下三段是 11 月 30 日的记录。2026-12-01 之后不按这里写代码。

在拿到真实装箱清单之前，只用一份写明的样例数据：一个订单、两个箱子、每个箱子两张卡。样例不是工厂数据。

今晚做：箱子和 SN 的查询、Campaign 覆盖这三块内容、购物清单、社区七字段展示。

今晚不做：Quikr、官方账号授权、非官方抓取、Toki、按人群投放。

Quikr 一行在有密钥或部署条件后再打开。官方授权在有品牌账号凭证后再接入，字段仍是这七项。

## 交付

1. 订单、箱子、SN。给定箱子能列出全部 SN，给定 SN 能知道箱子。
2. Campaign。选择箱子、起止时间、首屏、推荐商品、优惠。不能改已购功能模块和产品模板。到期后这些 SN 回到默认内容。
3. 购物清单写入该 SN，另一张卡读不到。
4. 社区用同一套字段展示。官方来源接入这套字段。这一版不做非官方抓取。
5. Quikr 页面库、候选页、用户点选后进入。仅在上表 Quikr 一行通过后实现。

顺序：1 → 2 → 3，社区格式可与 2 并行，Quikr 放在它那一行通过之后。

## 测试

通过标准是下面的结果，不是页面能打开或接口返回成功。

| 测试 | 操作 | 通过 |
| --- | --- | --- |
| 只影响被选中的箱子 | 同一订单两个箱子，Campaign 只绑定箱子 A，活动进行中。分别打开 A、B 里的一张卡 | A 看到活动首屏、推荐商品、优惠。B 看到默认内容 |
| 时间结束即恢复 | 同一张 A 的卡，在活动前、活动中、活动后各打开一次 | 只有活动中是 Campaign 内容 |
| 不能改已购模块和模板 | 创建 Campaign 时尝试修改功能模块或产品模板 | 没有这些配置项，或保存被拒绝。已购配置不变 |
| 箱子和 SN 互相可查 | 用箱子编号查询，再用其中一张 SN 反查 | 箱子列出全部 SN。SN 只指向该箱子 |
| 购物清单记在这张卡 | 在 SN-1 填写清单，再读 SN-1 和同箱 SN-2 | SN-1 有这条内容。SN-2 没有 |
| 社区两种来源同一格式 | 写入一条官方内容，和一条没有图片的非官方好评 | 都显示出约定字段。缺图片时正文仍在 |
| Quikr 只进入页面库 | 库中有订阅页。输入订阅意图，再输入库外意图，并点选候选 | 候选含该订阅页且没有库外链接。点选后进入。库外意图不自动跳转 |

Quikr 若已从本版撤出，最后一行不测。
