# Survey 受众、品牌外观、TOKI 会员与 Klaviyo 分群

2026-12-05 · 产品已确认，四条功能线并行实施。以下记录分别列出本机验证、供应商实查和上线后需要走完的步骤。

品牌运营要能保存品牌外观，用相同条件配置 Banner 和 Survey，并在 Settings → Preview 看到符合该画像的内容。消费者使用登记卡时，公共内容取决于品牌、渠道和卡，个人内容还取决于本次 Shopify 登录。TOKI 商家在 Points 发布赚分规则，TOKI 决定余额、等级和权益；消费者到品牌配置的页面兑换。本计划沿用已确认的 TOKI Loyalty 对接。

### 本轮交付与验收进度

| 功能 | 已取得的证据 | 实店验收 |
| --- | --- | --- |
| Survey、Banner 与 Preview | 4180 实点选箱、选等级、保存两组与重新打开。隔离 PostgreSQL 验证同卡两账号共用作答窗口、个人资格、重复提交、跨品牌及退出后的处理。另覆盖活动组券、关联问卷和 Quikr 入口。 | 826 能打开编辑器与 Preview，当前 DTC 问卷为 0 份。待使用同店两位 QA 顾客比对定向内容、领取与按卡提交。 |
| Settings → Brand | 六项已落在品牌表。Chrome 验证首次保存、重开、DTC 和 Amazon 切换、独立字标上传／移除、主题色和官网跳转。钱包专用图和购买入口另存。 | 新迁移生效后，以同一品牌两种渠道的真实卡复核持久值及冷开时间。 |
| TOKI 会员、积分与兑换 | 本机验证 OAuth 回调、同店目录、会员权益、品牌兑换链接、规则同步和事件重试。消费者 Coupons 只展示本人权益及前往品牌页面的入口。 | My Store 已安装 Toki Loyalty。826 绑定另一 Shopify 开发店，积分来源尚未锁定。待公开回调可用并完成指定测试店授权，再核实续期、真实等级、个人余额、完成回执与唯一入账。 |
| Klaviyo 分群 | My Store 对应的 Klaviyo 账号实读两页共 11 个分群。隔离 PostgreSQL 验证整批更新、空集合、过期、退群以及其他品牌隔离。 | 待 826 的同店授权及登录顾客实际加入、退出，核对 Banner、Survey 与 Preview 的一致性。 |

本机 PostgreSQL 16.16 先完成十份迁移联合演练；最终隔离库按正式文件名执行十一份迁移，13 项跨模块断言通过并回滚。共享库已独立发布四份安全迁移，覆盖五个密钥管理函数、六张凭据及品牌配置表、十三张受众业务表。七份业务迁移和两端应用已按用户授权发布到共享环境，详见下方发布记录。30 个定向测试文件共 136 项通过，两仓均已构建通过。用户确认现有凭据记录属于测试数据。正式页面的非空字段耗时在取得实店数据后复测。


### TOKI 店铺授权与首次配置

商家当前使用 Toki Loyalty 中逐店创建的 External API integration。Brand Hub 先展示本工作区当前 Shopify 店铺，并可直接打开该店 TOKI 的管理入口。商家复制回调到 TOKI、第一次配置凭据后，再由 TOKI 页面确认授予访问。连接成功后单独保存消费者兑换页。若 TOKI 为 Hommio 提供可跨商家授权的 OAuth 应用，平台可以统一配置凭据，商家直接点 Connect 后确认授权。该能力未从 TOKI 公共接口或实店页面证实。

826 的 15:59 测试已进入回调并消耗票据，数据库没有 TOKI 连接或等级，已绑定 Shopify 店铺是原开发店。该 Client ID 对应 My Store。上线后从设置可读到最近一次同店尝试的经过，并在换令牌、店铺核对、会员读取和保存连接失败时显示不同提示。

### 2026-12-05 TOKI 授权热修复

TOKI 的授权端点要求 S256 PKCE。用户反馈的旧参数以新 state 实测返回 HTTP 400；同一公开 Client ID 和回调加入 S256 后，TOKI 返回 HTTP 302 至 My Store 的官方 Toki Loyalty 授权入口。实际编译后的生成器复测得到相同结果。共享库新增仅服务端可执行的 PKCE 票据函数，迁移 `20261205075420`，应用已切至修复版。原已生成的授权链接须重新从集成设置发起。同店 Shopify 校验继续生效，826 当前仍为原开发店，实店令牌交换和入账待同店授权。

### 2026-12-05 公网发布

- 用户授权使用现有 SSH 服务器发布。在正式 Caddy 切换前，启动 Brand Hub 和消费者两套候选容器，确认数据库为同一共享库、应用健康且真实 826 卡接口可读。沿用 Shopify 审核、隐私页与 Quikr 语音路径。旧容器和切换前配置均保留。
- 共享库按序应用业务迁移 20261205074107、20261205074112、20261205074117、20261205074227、20261205074233、20261205074237、20261205074243。本地迁移文件、引用和共享库版本已对齐；回滚事务重新执行 11 份文件的 13 项跨模块断言并通过，Survey 隔离测试 5 项通过。
- 公网验证品牌健康、匿名访问仍受保护、TOKI 无会话回调、消费者首页、问卷、券包和预览均按约定响应。Chrome 实际打开 Tuft & Paw 卡并点入 My coupons。公开券包接口一次实测 1.37 秒，正式页面的一秒指标需用真实非空数据继续测。
- Shopify Partners 仍显示 Submitted，正在分配审核员。My Store 当前为 Shopify Basic，安装清单有 Toki Loyalty 和 Klaviyo，未看到 Hommio Brand Hub。826 保持原开发店。在 My Store 能安装、完成 Hommio 店铺授权前，不能实测同店 TOKI 入账或 Klaviyo 定向。

## 1. 谁能看问卷、这张卡还能否交卷、积分给谁

**开发前基线。** Banner 有命名组，每组可选全部登记卡或若干箱，并按标签组合筛选。Survey 的正式编辑页仍是独立的维度勾选表，所选条件全部满足才命中。两者底层已有 13 项共用目录和卡事实。12 月 4 日曾实测同一 DTC 卡将香蕉加入或移出待购清单，Banner 与 Earn 问卷随之出现或退出。这不能证明会员等级或 Klaviyo 分群已经打通。Settings → Preview 当前只读模拟 For You，输入上限为 13 项卡画像，尚无调查问卷或本次顾客分群的预览。[历史实卡验收](../development-list.md#f14--survey--正式按登记-sn-共用-13-项受众规则可开发2026-12-04) · [Survey 编辑器](../design/brand-hub-v1.1/resource-operations.js) · [画像预览接口](../../src/api/profile-preview.ts)

**登记卡能否区分两个人。** 正式 DTC 入口支持同一 SN 在不同浏览器各自连接该店 Shopify 顾客。回调为每次登录签发独立会话，服务端同时核对品牌、SN、店铺和有效期。退出只撤销该浏览器的会话。若两个人共用同一部手机、同一个浏览器且不换号，系统只知道当前登录账号；只碰卡也只能识别 SN。家庭只有一个顾客使用时，直接认这个顾客即可，无需指定整卡主账号。[登记卡登录与退出](../../src/api/card-account.ts) · [会话表](../../supabase/migrations/20261202140000_hommio_device_sessions.sql)

| 问题 | 已确认的规则 | 两人碰同一卡的结果 |
| --- | --- | --- |
| 谁能看到 | 家庭条件看 SN。若品牌选了 TOKI 主等级或 Klaviyo 分群，加验当前浏览器登录的本店顾客 | 甲符合、乙不符合时，只有甲看到定向问卷；两人都符合时仍要检查卡上作答记录 |
| 还能不能填 | 所有问卷按品牌、问卷 ID、SN 查最近一次成功提交。品牌设置 0 表示一张卡只交一次，N 天表示从卡上次交卷起满 N 天可再交，均须在有效期内 | 甲先交，乙换手机或换号也要等到同一张卡的下次可答时间；两人同时交只接受第一次成功的提交 |
| 这次积分归谁 | TOKI 积分只归有效提交时已匹配的本店会员。无个人条件的普通无奖卷游客也可答。有奖卷先登录再提交，游客不消耗家庭作答机会 | 甲提交只向 TOKI 上报甲的一次动作，乙不获得积分。未登录时的操作不补发 |

**开发前已核验的差异。** 旧版无奖 Earn 问卷按卡检查；TOKI 有分问卷在列表按会员查历史，提交锁也按会员。已只读核对共享库中的两处函数。实施时列表、直链、提交及并发锁统一使用同一张卡的作答记录，消费方按当前登录者发送唯一事件。历史上同卡已有多位会员答过，按卡取最近一次成功提交计算下一个窗口，既有答卷与奖励保留。活动附带问卷另有一次性发券约束，资格和防重复领取仍需同时满足。顾客之间只共享可答时间，不展示对方的账号和答案。[已发布列表规则](../../supabase/migrations/20261204063654_hommio_sn_audience.sql) · [有奖提交规则](../../supabase/migrations/20261203125656_hommio_toki_activation_release.sql)

**受众编辑交付。** Survey 复用 Banner 的受众选择器、目录、稳定选值和服务端匹配。每组先限定同品牌、同渠道和箱子，组内各条件按 Banner 现有运算符判断，任一合资格组即可看到同一份问卷。多组命中仅显示一次；旧版已保存条件作为一组原样读回，已答问卷沿用历史保护、复制和排期，重填统一执行上表的卡级规则。Banner 继续按组解析体验并执行五个展位的排序。后台覆盖卡数按 SN 去重；涉及个人条件时，标明需登录判定，无法核实的覆盖量显示未知。

| 来源 | 判断依据 | 缺少证据时 |
| --- | --- | --- |
| 品牌、渠道、箱、原有卡维度 | 同一登记 SN，例如清单食材、明确映射的问卷答案。订购和订阅等仍需已核验的商家证据 | 继续服从已有缺值与运算符规则 |
| TOKI 会员等级 | 已核验的品牌店铺、本浏览器的 Shopify 顾客，以及 TOKI 返回的当前主等级；建议用供应商 ID 存规则 | 游客、无匹配、查询故障分开处理；这类条件的肯定与否定均不放行 |
| Klaviyo Segment | 已核验的品牌账号、本次顾客的唯一 Profile，以及该 Profile 的有效 Segment ID 集合；支持同时属于多组 | 成功读到空集合才可判断“未加入”；未登录、匹配有歧义、数据过期或读取失败均为未知 |

**验收例。** 某箱内有一张共享卡，清单中有咖啡。规则同时要求“清单有咖啡、Gold、属于 VIP 分群”。甲登录后符合，乙在同一张卡上登录但不在该分群，游客没有身份。甲看到对应 Banner 和一份问卷，乙和游客看到各自有资格的内容；三种画像在 Preview 得出相同的受众判断。另测同一受众但问卷已结束、已答或受奖励限制时隐藏问卷，并给运营看出原因。列表、直链和提交都复核本次资格；甲打开问卷后退群、换账号或退出，提交时再校验。预览使用模拟身份，绝不产生答卷、开卡、发券、积分或外部事件。

## 2. Settings → Brand 的字段和消费者效果

开发前只读核对共享库 fridgechannel。下表前六项的旧字段都存在，旧正式表单提交其中五项，依赖可写的磁贴行。MOSH QA 824 与 Tuft & Paw QA 826 当时均有 **0 条可写外观记录**。旧 For You 与其预览只读取名称及两种颜色，钱包另有专用配置。[旧服务端保存](../../src/api/brand-collect.ts) · [旧 For You 读取](../../supabase/migrations/20261204114745_hommio_for_you_presentation.sql)

| 品牌元素 | 旧版落库位置和使用情况 | 本版 Brand 保存后的消费者效果 |
| --- | --- | --- |
| Brand name | `magnet_brand_param.brand_name`。For You 优先读取，缺值用原卡品牌名；其他入口有独立读取路径 | 统一公开名称，用于页面标题、For You 品牌文案、券包及无图回退；账号昵称继续由 Account 管理 |
| Brand logo（图标） | `magnet_brand_param.brand_logo`。现表单可上传，正式 For You 外观响应未包含它 | 用于品牌标识位置；图片失败或清空时显示本品牌名或首字母 |
| Brand wordmark（艺术字标） | `magnet_brand_param.brand_wordmark_url`。旧 DTC Rewards 已定义独立图片；正式 Brand 表单及保存请求缺少此字段 | 增加单独上传、替换、移除；用于券包横向字标等已有品牌署名位。无字标时用本品牌 Logo，再回退为品牌名 |
| Primary color | `magnet_brand_param.primary_color`。正式首页外观映射到 `--accent` | 用真实卡检查当前导航选中态、商品规格标记及使用同变量的控件，深浅颜色均可读 |
| Secondary color | `magnet_brand_param.secondary_color`。正式首页外观映射到 `--coupon-tint` | 用已满足条件的 DTC 卡检查 Use Coupons 区域及主题色块。Banner 自己的背景、商品图片仍由 Creative 管理 |
| Website URL | `magnet_brand_param.website` 已进入保存；正式 For You 的店铺地址另取渠道配置。旧字段 `store_website` 也独立存在 | 建议用于面向消费者的“品牌官网”链接。携带商品、券、归因或会员兑换目的的链接保留各自地址 |
| DTC 钱包专用图、Shop now | `hommio_brand_setting.wallet_logo_url`、`wallet_shop_url` 已存在，钱包当前把返回的 `logoUrl` 也用于页头字标 | 建议把“品牌页头字标”和“积分卡专用图”分开。Brand 展示品牌默认值及钱包专用覆盖入口；专用图优先用于积分卡。券级有效购买链接优先，店铺跳转沿用归因 |
| 渠道和内容素材 | DTC 店铺入口在 `hommio_channel_content.storefront_origin/storefront_shop_domain`，Amazon 的渠道设置已有 `reorder_brand_settings.brand_display_name/brand_logo_url`。商品图片、Banner、食谱和社区封面各有所有者 | 逐个检查正式卡的品牌展示位置；渠道专用标识仅用于原有场景。导航图标、Quikr 助手图形、消费者头像以及 Recipes 栏目的字体本轮沿用产品设计 |

**本版持久化。** `hommio_brand_setting` 每个 `customer_id` 保存一行，六个字段依次为 `brand_name`、`brand_logo_url`、`brand_wordmark_url`、`primary_color`、`secondary_color`、`website_url`。首次保存即可建行，新旧卡都读品牌默认值。首次保存前沿用有品牌归属的旧资料，同一品牌存在差异时按原主键取第一条完整记录。显式移除字标或 Logo 后，消费者显示对应的品牌回退样式。改动在本机隔离数据库以及 DTC、Amazon 消费者界面通过；共享库已加载迁移。首次真实保存仍待使用品牌工作区验证。[品牌迁移及字段](../../supabase/migrations/20261205074107_hommio_brand_identity.sql) · [库表字典](../hommio-schema.md) · [消费者合同](../consumer-integration.md)

## 3. TOKI 的会员、赚分和兑换

| 链路 | 开发前基线 | 本版行为及验证标准 |
| --- | --- | --- |
| Membership 的等级、权益目录 | 正式页能读连接状态；`hommio_toki_tier(customer_id,name)` 只收集访问过的会员等级 | 官方 Manage GraphQL 有分页 `memberships`，可读稳定 ID、名称、状态、排序和 `rewards`。按品牌及绑定店铺同步，Membership 展示等级及权益，Audience 选择有效等级。草稿、改名、下线要能解释已有引用 |
| 消费者的会员信息 | `hommio_device_session` 识别本店本浏览器的 Shopify 顾客，现客户端按 Shopify 顾客 ID 查个人余额与当前等级 | 服务端匹配 TOKI 用户，显示其余额、等级和供应商确认的权益。等级权益说明与个人当前可用权益分栏。官方 `activeMembership` 对多重身份只返回一个主等级；`userMembershipPerks` 只含符合条件的部分折扣和免邮。按品牌在 TOKI 配置的当前等级展示权益说明，只有供应商能确认的项目才标为个人可用。赠品、倍率可作为权益文字展示；Hommio 不提供兑换、解锁或发放操作。付费或叠加身份仅采用供应商返回的主等级参与筛选 |
| 兑换 | 已有店铺钱包链接；消费者代码在可用时还调用 Wallet SDK 在页内兑换 | 改为单一“去品牌兑换”按钮。Integrations → TOKI 保存并校验品牌确认的本店 HTTPS 会员页，写入 `hommio_integration.toki_redemption_url`。旧版 `hommio_toki_catalog.storefront_url` 是店铺来源，旧代码拼接 `/#toki-open`。缺少有效兑换页时显示未配置；店铺是否要求再次登录由店铺决定。验收正式消费者路径不会调用页内兑换或扣分 |
| Points 发布赚分规则 | 当前品牌动作配置已能保存；既有服务会算出本次分值，再通过 `ADDED/manual` 交易发送给 TOKI | 改用 Manage GraphQL 的 `activityCreate`、`activityUpdate`，为每个品牌动作映射本店 TOKI Custom activity ID。发布／停用后在 TOKI 读回分值、频次和状态；失败显示待同步。按本地规则版本防止旧请求覆盖；首期只管理 Hommio 发布的规则。问卷单独设分时按问卷区分，旧人工加分与新活动在切换点去重 |
| 消费者完成动作 | 已有服务端动作核验与 `hommio_toki_action_once` 操作去重，字段含动作、操作 ID、顾客、对象、时间 | 每个有效动作保留本店顾客、动作与对象、服务端发生时间、唯一事件 ID、规则版本及供应商回执。完成同一个已发布的 Custom activity，由 TOKI 按规则判定并入账；Hommio 只展示供应商结果。游客、未匹配用户、预览和重复提交分别验收 |

**需要实店验证的接口差异。** GraphQL 的 `activityCompletionCreate` 接受 `userId`、`activityId`，公开输入未列事件发生时间或幂等键。REST 的 Custom activity 完成接口要求邮箱，允许 `additionalFields`，成功返回 `activityCompletionId`。用同店 Shopify 身份核对过的 TOKI 顾客验证能否把原始事件时间和事件 ID 传入、读回，以及超时后能否确认已受理；同时验证跨日延迟对限次的影响。供应商的接收时间与消费者操作时间分开记录。不能验证时将时间回传保留为未交付，超时未知先对账，避免二次发分。TOKI 文档对 Manage 的商家 Key 与 OAuth 说明有差异，读、写以及实际店铺角色要分开验证。[Manage 类型定义](https://www.buildwithtoki.com/docs/manage-api/schema.graphql) · [REST 与权限](https://api.buildwithtoki.com/public/schema) · [会员等级](https://www.buildwithtoki.com/docs/merchants/memberships/membership-tiers) · [赚分活动](https://www.buildwithtoki.com/docs/merchants/rewards-program/creating-rewards)

**已有商家。** `hommio_points_provider` 记录首次启用的积分来源，现行规格锁定来源。建议首期面向新启用 TOKI 和既有 TOKI 商家。连接失败时保留原来源，提示暂不可用。已确认无历史积分迁移需求。TOKI 品牌仅为当前已登录并匹配会员的顾客上报可赚分动作，游客阶段不累计、登录后不补发。历史公式、人工交易和已发券保留可对账的来源。

### My Store 的授权、消费者 Coupons 与实店验收

**会员目录实测与 QA 配置。** 826 的 TOKI 同店 OAuth 已生效，Manage API 返回 My Store 的 0 个会员等级。用户确认在 My Store 建立三档免费 QA 会员，按下列顺序排序，各档仅接纳带对应测试标签的顾客，各项为本档可见的说明型自定义权益。实际顾客的入档阈值、可兑换权益和价格另由品牌设置。

- `QA · Curious Cat`（`hommio-qa826-curious-cat`）。养护指南和产品养护答疑。对应首次购买猫用品、需要上手指导的顾客。
- `QA · Cozy Home`（`hommio-qa826-cozy-home`）。猫砂补货指南和到货预览。对应有稳定补货需求的复购顾客。
- `QA · Cat Insider`（`hommio-qa826-cat-insider`）。新品试用邀请和颜色或款式投票。对应愿意长期参与产品反馈的顾客。

当前 TOKI 对正式的 `membershipSave` 返回 `FORBIDDEN`。需在现有 Hommio 外部集成启用对应的等级写权限，或由店主在 Shopify 的 TOKI Loyalty 中建立上述等级。完成后从 Brand Hub Membership 同步，再用一名测试顾客验证主等级、权益和一次独立的赚分动作。Klaviyo 用同一 Shopify 顾客验证同时具备卡片及分群条件时命中 Banner 和 Survey，并在 Preview 核对同一配置。

**18:42 正式验收复查（北京时间，2026-12-05）。** 以上建档已通过 Shopify 内的 TOKI 管理页面完成。826 现已从 My Store TOKI 同步三档、六项说明权益，供应商查询 HTTP 200，正式 Chrome Membership 已实读。Shopify Admin 实读同店商品，HTTP 200 且有商品。Klaviyo 正式目录为 11 项，18:41:41 自动刷新。正式卡访客路径返回 TOKI guest 和登录入口。当前卡有效顾客会话、826 的 Klaviyo 顾客分群缓存、TOKI 同店赚分规则和回执均为 0，品牌兑换 URL 未保存。个人权益、真实积分、同一顾客在 Banner／Survey／Preview 的分群一致性，以及正式页面一秒性能，仍待端到端验证。

**18:51 已登录顾客复查（北京时间）。** `TUFT-826-0001` 当前有一条有效的 My Store 顾客会话。该顾客在 TOKI 能匹配到会员，余额为 0，主等级为空，也没有供应商确认可用的个人权益。Klaviyo 匹配到该顾客唯一的 Profile，属于四个分群。826 的 DTC Banner、问卷、TOKI 同店赚分规则及完成回执当前均为 0，未配置品牌兑换页。未修改顾客、活动或会员余额。

**已确认的正式页面验收目标。** 使用这位已登录顾客作为正例，把其加入一个专用 Klaviyo 测试分群并赋予已有的 TOKI QA · Cozy Home 档。只向隔离的测试范围发布一张 QA Banner 和一份 QA 问卷。该顾客登录成功后应在消费者 My coupons 显示 Cozy Home、两项对应权益和与 TOKI 一致的真实余额。For You、Earn 和 Preview 应在同条件下命中。更换为第二个无目标分群的测试账户及访客时应排除。给该问卷设置独立的测试奖励 10 分，完成一次后重开可见余额由 0 到 10，TOKI 可读一条回执，重试同一操作不会增加第二笔。用同一张卡检查作答窗口及游客无积分。品牌兑换页须能从 My coupons 打开并显示品牌发布的 QA 可兑内容。最终记录正式页面截图、同店供应商回执和真实字段可见时间。

**实店配置进度。** 指定顾客的 Shopify 记录已保存 Cozy Home 专用标签；TOKI 最后读回余额为 0，无主等级和可用权益。正式后台已保存测试 Banner 和问卷草稿。问卷已持久化每份 10 分与每卡上限 10 分，同卡只答一次。现有两条 Tuft & Paw 测试分群都排除了指定顾客。品牌店铺首页可打开，但 TOKI 钱包深链未出现钱包。专用分群、投放和兑权益的回执继续待实测。

**正式页面验收追加记录（北京时间）。** 19:26 的自动同步已读入 Klaviyo 的 `QA 826 · Cozy Home · One shopper`（`RzdYXw`）。Klaviyo 编辑器显示 1 个 Profile，供应商成员 API 也确认登录顾客属于该群；该顾客在 826 只有一张有效会话关联卡。测试问卷按同一批次与该分群限时发布，真正登录后的 Earn 在 0 分余额下显示 10 分问卷。使用无痕浏览同一张卡，页面仅显示 Shopify 登录入口，未显示测试问卷。正式 Preview 保持 `TUFT-DTC-20261204-B01` 不变，选择分群时显示第 1 张 Banner 草稿和可答问卷，取消时两者均被排除。已截取这两种 Preview 与消费者两种登录状态的页面。

Banner 已保存真实产品图、受众和排期。该工作区无已配置的 DTC 追踪，My Store 匿名访问测试商品跳转到店铺密码页，另一个品牌公开域名未通过此工作区的出站校验。Banner 保持草稿。TOKI 规则为待确认，按本次规则别名查供应商活动目录未发现该活动。TOKI 仍返回余额 0、无主等级和个人权益。兑换钱包深链尚未实际显示钱包，兑换配置与可用跳转仍待验证。

My Store 已建立独立的 `Tuft & Paw QA Rewards` Shopify 页面草稿。当前仍需在该页专用模板装入 TOKI Expanded Wallet，并验证测试顾客可访问后才保存 Brand Hub 兑换链接。TOKI 管理界面确认 Hommio 集成已经勾选 Rewards program 和 Approvals 读写权限。按实际商户授权执行仅校验参数且跳过创建的 GraphQL 请求，供应商返回 HTTP 200 且无校验错误。活动目录完整查询未找到该规则，最终核对答卷 0 条、投递 0 条、回执为空。

后续 TOKI 同店复读已返回该顾客的主等级 `QA · Cozy Home`，供应商会员分群的 Shopify 标签条件完成度为 100%。钱包使用的同档目录读回 `Litter refill planning guide` 和 `Early access to restock previews` 两条等级权益。供应商的个人可用兑换权益仍为空，余额仍为 0。正式消费者页面的等级及权益截图待复查。

**正式会员和兑换页。** Chrome 在 `TUFT-826-0001` 的 My coupons 实际显示 Cozy Home、两条权益和 0 分。My Store 的当前 Horizon 新增仅分配给 `Tuft & Paw QA Rewards` 的模板，安装 TOKI Expanded Wallet 并使用该店已发布的钱包设计。826 正式设置已保存并读回兑换 URL。消费者点击 `View rewards at the store` 后到达该页，TOKI 实际显示同一会员等级及余额。测试店仍有 Shopify 店铺密码保护，在已授权的会话中完成跳转。0 分时 Spend Credits 提示没有可用优惠券。已截取消费者入口与品牌钱包。

**正式问卷与积分对账。** 20:01:26 同一顾客真实提交了一份答卷，Hommio 保存一次并排队一条奖励事件，刷新同一卡后已无重复答题入口。首次页面显示 TOKI 未确认积分，余额 0。TOKI 原生商家界面保存的 QA 活动限定 Cozy Home、每位顾客一次、10 Points。供应商返回已去掉连字符的别名及默认积分币种的显式 ID。修复候选对这条真实活动的只读对账已通过，正式容器已加载修复，待读回供应商最终回执和余额。

**联测最终读回（北京时间）。** 20:12:41 查到原答卷一条、本地事件一条且已确认。TOKI 针对该会员及活动仅有一条记录，回执 `7a873d02-df98-4a89-88fe-2e660310ffff`，`approved`，10 分，附带原事件、操作与顾客实际作答时间。以同操作 ID 再次触发正常投递时无待领取任务，TOKI 回执数量与余额分别仍为一条和 10 分。正式消费者 My coupons 已截图记录 10 分、Cozy Home、两项权益和店铺入口。供应商活动由原生表单建档，Hommio 修复负责读回、投递与去重。Brand Hub 从空目录自动创建另一条真实 TOKI 活动未在此次验收证明。18:42 报告中的顾客会话及回执为 0 是早期快照。

**Banner 正式发布及资格。** 用户批准补配 826 的 DTC `utm_source=hommio&utm_medium=nfc`。正式编辑器保留同批次和单人分群，于 20:16 发布，状态 Active，目标是已配置的 My Store 兑换页。该顾客的真实 For You 显示 Banner 及带归因的同店链接，同一卡无痕访客排除 Banner，提交前的访客 Earn 亦排除问卷。正式 Published Preview 用同批次切换目标分群，选中时两项均出现，不带该分群时两项均隐藏。排期到 23:00。尚未用第二个已登录 Shopify 顾客做独立反例。正式消费者和后台页面已完成实际操作，正式冷开和页内切换达到一秒的性能判定留待计时验收。

**供应商交易截图。** 品牌兑换页的 TOKI 钱包已显示 10 Points。其 Your History 显示仅一笔交易，名称为 QA 826 · Cozy Home · Litter routine check，类型 Activity reward，状态 ADDED，金额 10 Points。截图与消费者 10 分页面及供应商 `approved` 回执一致。

**20:38 正式页面计时抽测（北京时间）。** Chrome 现有真实工作区及第一位顾客会话。每个冷开从新标签地址栏确认导航开始，每个切换从实际入口点击开始。以首次发现目标真实业务字段的浏览器辅助功能快照计时，采样含浏览器控制开销，未使用 HTTP 响应或加载文案作为终点。动态数据使用新文档重新加载，无预先缓存的页面业务结果。单位毫秒，每项本轮单次，不代表尾部性能。

| 页面和可见字段 | 冷开 | 切换 |
| --- | ---: | ---: |
| Brand Hub Survey 列表，正式 3 分 QA 问卷名称 | 2,374 | 808 |
| Brand Hub Banner 详情，正式 QA 活动 Active | 2,846 | 990 |
| Brand Hub Membership，Cozy Home 的 Litter refill planning guide | 2,877 | 1,119 |
| Brand Hub Published Preview，当前资料的实际问卷资格 | 1,545 | 674 |
| TOKI 设置，826 实际保存的品牌兑换 URL | 2,252 | 756 |
| 消费者 For You，个人定向的 Cove Litter Box Banner | 3,312 | 995 |
| 消费者 My coupons，同一顾客的 10 分余额 | 1,469 | 1,376 |

冷开均未验收到一秒内。切换中 Membership 和消费者 My coupons 超过一秒；Banner 与 For You 分别只留出 10 毫秒和 5 毫秒的本次余量。其余切换单次低于一秒。活动详情与权限页均保留正式截图。

**自动建档复验。** 通过正式 Brand Hub 的保存和发布事务建立问卷 `760535f9-cc5c-4802-9133-eba6e24bb3c4`。活动上线前的供应商目录没有该规则。初次自动请求被 TOKI 明确拒绝，修复后仅重排原待同步规则。20:43:09 由正式同步程序创建唯一 TOKI 活动 `6fca678f-ff35-4ca2-b121-382094c311b2`，正式库状态 ready，分值 3、固定一次、默认 Points、零答卷。TOKI 商家页及 Brand Hub 问卷已实际打开并截图。

**第二账号对照进度。** 20:46，826 的现有 Klaviyo 授权经过正常目录同步恢复 ready、12 个分群。实际供应商确认第一位顾客命中原专用分群，第二个指定邮箱在 Klaviyo 查无 Profile。Shopify Admin 对同店的第二邮箱查询也没有记录。目录恢复后，已在正式测试卡截图确认第一位顾客看到 `QA · Cozy Home`、10 分余额和可开始的 3 分新问卷。第二位顾客尚需通过 My Store 完成首次真实登录，再复核同一卡的 Banner 和未作答的新 Survey；访客及 Preview 检查不替代该项。

**第二位真实顾客对照通过。** 用户报告的旧回调来自北京时间 20:28:01 发起、20:38:01 到期的授权。重新从 `TUFT-826-0001` 在原无痕窗口发起并完成 Shopify 验证后，正式库查到同店同卡两个不同的有效顾客会话，第二位在 My account 中显示 `Connected on this browser.`。其 For You 没有定向 Banner，Earn points 显示 `Check back for more challenges.`，两页均已截图。随后用原独立窗口复核，分群内顾客仍看到 `Cozy Home · Cove Litter Box`、未作答的 3 分 QA 问卷、`QA · Cozy Home` 和 10 分。正式双账号的命中与排除均已验证。

**2026-12-05 实店基线。** Shopify 返回 My Store 的正式域名为 `bmyvk3-td.myshopify.com`，Shop ID 为 `88890442005`，安装清单包含 **Toki Loyalty**。指定测试账号 `tuft-paw-test-20261204@example.com` 对应 Tuft & Paw（品牌 826）。共享库中 826 当前有效的 Shopify 连接指向 `hommio-brand-hub-dev.myshopify.com`（Shop ID `78477623386`），没有 TOKI 集成记录，也没有锁定积分来源。每个品牌只能保存一个 Shopify 连接。实店验收须让同一工作区的 Shopify 顾客登录和 TOKI 授权都落在 My Store，切店前核对旧绑定和产品、券、会员资料的店铺归属。

**运营如何连接。** 此前「完善 Toki 集成引导」记录了 My Store 的操作路径。进入 Shopify Admin → Apps → Toki Loyalty → Integrations → External API integrations → Manage integrations → Create integration，可以登记 Callback URL、设置权限并取得 Client ID 和 Client Secret。公开接口将商家 API Key 列为旧 REST 接口凭据，另列 OAuth authorization code 授权。新引导使用 My Store 可见的 OAuth 入口；旧凭据只服务原有商家。[TOKI 官方授权规范](https://api.buildwithtoki.com/public/schema)

1. 品牌先在 Brand Hub 的 Settings → Integrations 确认已连接 My Store。TOKI 设置提供 Hommio 的 HTTPS 回调地址供复制。已实现路径为 `/api/toki/oauth/callback`。4180 无 state 的实际请求返回 HTTP 302，并跳回集成设置解释授权会话无效。2026-12-05 发布前该公网路径为 404；发布后实际确认无授权会话返回 302，并跳回集成设置提示会话无效。My Store 授权成功和令牌续期仍待验。
2. 品牌在 My Store 的 TOKI 自定义集成登记同一个回调地址，按用途授权。在 Brand Hub 的受保护设置中填写该集成的 Client ID 和新签发的 Secret，再点击连接。服务端发起 TOKI 授权，校验短期、一次性且绑定本品牌、店铺和会话的 state，换取并保管令牌；浏览器只显示授权状态。读取等级、权益、余额需验读权限，发布自有活动和上报完成需验写权限。具体资源权限、Manage API 对此 OAuth 客户端的支持须用该店实际核验。公开规范中的授权端点为 `https://api.buildwithtoki.com/external/oauth/authorize`，换取及刷新令牌的端点为 `https://api.buildwithtoki.com/external/oauth/token`。[官方权限与端点](https://api.buildwithtoki.com/public/schema) · [Manage 可读写的资源](https://www.buildwithtoki.com/docs/manage-api/schema.graphql)
3. 服务端以授权后的 TOKI 店铺资料核对 826 当前的 Shopify 店铺，读回本店数据后才显示已连接。验证续期、撤销、重连、错店和权限不足；记录权限与结果，凭据仅存服务端密钥库。消费者另外在磁贴内登录 My Store 的 Shopify 顾客账号，按本店顾客 ID 匹配 TOKI 会员。
4. 商家在 TOKI 设置中保存并读回**消费者兑换页**的完整 HTTPS 地址。此地址是顾客点击后打开的品牌页面，与授权回调分开保存。保留品牌配置的路径、查询参数和片段。地址缺失时提示商家补齐，消费者仍可看已核实的权益。

用户已同意在公网回调可用后将 826 切换到 My Store。执行前先核实 My Store 当前是否可安装或授权 Hommio 的 Shopify 应用，验证授权入口和恢复原测试连接的方式，再执行切换。12 月 4 日的审核记录使用开发店；是否已能安装到 My Store 以联测当天的 Shopify 结果为准。

| My Store 的验收场景 | 必须取得的证据 |
| --- | --- |
| 同店授权和会员读回 | 826 的设置页显示 My Store；回调、换令牌、刷新令牌成功，验证店铺归属；Membership 中一项实际配置的等级及其权益与 TOKI 后台一致。以同店测试顾客核对其个人余额、主等级和对应权益。 |
| My Coupons / Coupons | 在正式卡的 Coupons 菜单与旧 Me 入口进入。该品牌已接 TOKI 时，已匹配顾客能看当前等级权益和已确认可用的权益，以及「去品牌页面查看可兑换奖励」链接。点击进入商家保存的确切地址。检查页内没有解锁券列表、所需积分、礼品兑换、领取按钮或 Wallet SDK 兑换调用。游客提示登录，未匹配和暂不可用分别显示相应状态。 |
| 旁路与回归 | 有效的 Earn 赚分任务继续显示；从 Earn、带 offer 参数的旧链接和返回导航进入，都不能在 Hommio 打开 TOKI 券或礼品的解锁和兑换。回到磁贴重新读取个人权益；同卡换账号、两部手机以及未连接 TOKI 品牌的原有券包分别实测。 |
| Points 写入与对账 | 只用 My Store 的专用测试顾客和测试活动。品牌从 Points 发布、修改一项规则，在 TOKI 读回。消费者完成一次动作，在 TOKI 核对顾客、活动、实际发生时间和回执，比较操作前后余额。重复提交及超时重试只记一次；供应商无法确认的时间、回执或幂等行为单独报告。 |

接口依据已细化到操作。TOKI OpenAPI 的 `POST /external/graphql` 声明 OAuth，查询要求 `api:read`，变更要求 `api:write`，具体字段还受集成权限与当前商家角色限制。`GET /external/users` 和 `GET /external/activity-completions` 支持 OAuth 读，Custom activity 完成支持 OAuth 写。用同一测试集成分别取成功的读取、写入和回查结果，才能确认 826 实际获得这些能力。[TOKI OpenAPI](https://api.buildwithtoki.com/public/schema)

实店报告分别记录「已安装」「本品牌已授权」「已读回会员」「已上报一次动作」「消费者已跳到品牌兑换页」。12 月 4 日曾在 My Store 的 TOKI 后台读回演示奖励及已发布钱包，可以用来核对品牌页面；该记录只证明店内有可测试配置。本次尚未完成品牌授权、会员读写或正式消费者跳转。

## 4. Klaviyo 目录和登录顾客的分群

1. 品牌授权后核对 Klaviyo Account 与所绑定 Shopify 店铺。按游标读完该账号的所有 Segment 页，原子保存到 `hommio_klaviyo_directory_snapshot`，并同步更新旧 FC 的 `klaviyo_segment` 镜像。完整同步成功后再标记消失项；半途失败、限流和授权过期均保留最近成功目录。后台标记同步状态，已删除、处理中和停用的分群保留引用解释，禁止作为新投放依据。系统合成的 `fc:all` 单独处理。
2. 当前消费者登录后，按本店 Shopify 顾客和同一 Klaviyo 账号找到唯一 Profile，优先已验证 ID 映射，必要时以 Shopify 已核实邮箱匹配。重名、改邮箱、多结果、不同店铺或没有 Profile 各自可区分。再按 Profile ID 读完所有分群关系。现有 `klaviyo_profile_segment(customer_id,fc_user_id,segment_id,synced_at)` 依赖旧 FC 身份；只有能证明是同一个顾客才复用，否则建立店铺和顾客到 Profile 的映射。正式登记卡不按 SN 或该卡最近一次登录者推断个人归属。
3. 编辑器和 Preview 读品牌自己的目录，线上读取当前会话已核验的关系。目录在连接后立即同步，之后每 15 分钟刷新。只有当顾客用到含 Klaviyo 条件的线上内容时，才需要其成员关系。当前品牌和 Klaviyo 账号下，按已核验 Profile 合并并发读取，Banner、Survey 与同一顾客的其他设备可复用 5 分钟内的成功结果。个人页面的显示始终取决于当前设备会话。登录、换号和返回前台按当前顾客重判；页面持续可见且使用分群时，到期复核。离线者回来时再查。在 Klaviyo 已提供更新且未限流的前提下，活跃顾客变更目标为 5 分钟。退群要从本地有效集合移除。过期、限流、匹配不明时先展示合资格的公共内容，定向提交等待核验；不能把故障当成有效空集合。

OAuth 已申请读取权限，项目存在目录和成员关系的读取逻辑，但通用 `getKlaviyoProfile` 仍返回空。此次共享库只读查询显示 QA 824 仅有合成 All，QA 826 没有目录记录，两店都没有真实分群关系。必须另以有分群、能登录的同店 QA 顾客验收进群、退群、重命名及分页。[Klaviyo 分群目录](https://developers.klaviyo.com/en/reference/get_segments) · [Profile 的分群关系](https://developers.klaviyo.com/en/reference/get_segment_ids_for_profile) · [本地客户端](../../src/clients/klaviyo.client.ts)

### 数万顾客的同步量

全量同步分群目录，按需查合资格访问者的成员关系。以单品牌有 5 万个顾客档案、80 个 Segment 为例，以下为按接口推算的请求量，尚未实店压测。

| 什么时候 | 请求量示例 |
| --- | --- |
| 连接时及每 15 分钟 | 目录每页至多 10 个，按每页 10 个估算，每轮 8 个目录请求，只取 ID、名称、状态等目录字段。与 5 万个顾客无关；按返回的分页链接读完 |
| 任意 5 分钟内有 120 个不同顾客首次用到定向内容或其缓存已到期 | 若 Profile 已匹配且每人关系均为一页，约 120 个关系请求，平均每分钟 24 个；同一顾客打开多个页面只查一次。首次寻找 Profile、额外分页、重试另计 |
| 当期没有登录顾客需要分群判定 | 顾客关系请求为 0，仍按时更新目录。商家可选全部有效分群；后台不能把最近访客的命中数标成全店精确覆盖人数 |

按项目默认 API revision 2026-04-15，按 Profile 查询分群的官方限额是每秒 3 次、持续每分钟 60 次。五分钟约 300 次是按单页推算的理论量级，需为突发、分页及失败留余量。按品牌的 OAuth 配额合并相同请求、限速排队，429 遵守 Retry-After。持续超出预算时，用实店的活跃人数、排队时间及供应商延迟评估，仅为已投放且使用频繁的分群分页同步成员 ID，完整快照比对加入和退出；这是扩量备选。一旦读不完整，保留同步状态并对过期个人资格暂缓投放。若未来要做面向全店的实时精准人数报表，需独立估算成员同步工作量。[目录分页](https://developers.klaviyo.com/en/v2026-04-15/reference/get_segments) · [个人关系与限额](https://developers.klaviyo.com/en/v2026-04-15/reference/get_segment_ids_for_profile) · [按分群列成员](https://developers.klaviyo.com/en/v2026-04-15/reference/get_profiles_for_segment) · [限流处理](https://developers.klaviyo.com/en/docs/rate_limits_and_error_handling)

## 5. 开发顺序与验收

| 进度 | 交付 | 完成的证据 |
| --- | --- | --- |
| 🟨 1 | 产品口径已确认，在指定店铺验证外部接口 | My Store 安装及 826 的原店绑定已查实；以同店 QA 顾客实测授权、续期、读目录、读个人权益、写规则和完成事件，并验证 Klaviyo 读全目录与某个顾客的分群。暂不可行的字段先改规格 |
| 🟨 2 | Brand identity 独立保存与渲染，可与供应商联调并行 | 新品牌无旧卡也能保存，重开设置读回六项，数据库记录与实卡/预览符号、色值和网址对应。清空、钱包覆盖、不同品牌/渠道和新增卡均实测 |
| 🟨 3 | 共用受众规则与 Survey 选择器 | 现有已答问卷、旧规则迁移测试先红后绿；两组重叠、一组多箱、缺证据、暂停、过期、按卡重填、同卡两账号并发交卷及奖励只归提交人均实测 |
| 🟨 4 | TOKI 与 Klaviyo 提供目录及个人事实，TOKI 接管赚分 | 品牌操作后两边读回规则；同卡两人有不同余额、等级、权益和分群。完成一次动作及重试，供应商只计一次，品牌兑换链接可打开，回到消费者端刷新个人结果 |
| 🟨 5 | 画像 Preview、真实卡、影响面及性能回归 | 对照同一画像的 Preview、已发布 Banner、Earn 问卷列表和提交，记录命中和未命中。预览不生成业务事件。实卡资格与后台覆盖统计的计数单位可解释 |

一并回归的入口包括 Banner 各组的商品、CTA 与组券；Campaign 关联问卷的发券和两边受众的交集；DTC 券包、Earn、按问卷给分、Points 中按等级设的规则、Klaviyo 既有 Segment coupons；Setup 的品牌、供应商与发布状态，以及 Analytics 中展示、作答、奖励各自的计数。仅影响可见性的内容沿用原有购买、券库存和核销条件。Amazon 保留已有卡画像和渠道投放。首期个人等级、Klaviyo 分群、钱包和通用 Earn 使用 DTC。

对新增行为先写失败测试，再实现，最后按真实账号、真实非空值走完后台及消费者浏览器操作。4180 单进程提供后台和 API。后台分别计时到已保存品牌名、已选受众、真实等级名、已发布分值、Segment 名或消费者预览内容可见，直接冷开与入口切换各 ≤1 秒；外部刷新在首屏后执行，过期个人资格显示待核验。按小屏笔记本、常规桌面、大屏、窄窗与缩放验收。真实账户断线、数据为空或当次无法验证的供应商分支单列。

## 产品决定与验证状态

- 品牌外观已确认 DTC 与 Amazon 共用品牌默认值。TOKI Audience 使用供应商主等级，消费者查看品牌配置的等级权益或经供应商确认的可用权益，兑换跳品牌页面。游客没有积分，登录前不补发，无历史积分迁移。
- Klaviyo 已确认连接后立即同步目录、每 15 分钟更新。容量方案采用活跃顾客按需匹配，按五分钟有效期估算请求。真实品牌的目录大小、同一五分钟内的活跃顾客数、API 配额及供应商更新延迟在联测时记录。
- 同卡问卷已确认。独立登录决定个人受众和奖励归属；卡上的同一份问卷共用品牌设定的作答间隔。有奖问卷先登录再提交，以免游客用掉家庭当次机会。
- **开发前的基线证据。** 12 项后端定向测试通过，其中登记卡会话用例跑真实处理函数，替代 Shopify 和存储传输，验证甲、乙独立登录及各自退出。消费者 Chrome 的 2 项既有用例通过，覆盖同卡共享清单、已登录与游客的账号隔离、不可连接提示。5173 通过本地 QA 卡的真实 `/me` 读取返回 `connected=false, canConnect=false`。两部真手机在同店 HTTPS 回调完成真实 Shopify 授权，以及相同 SN 在新规则下的答卷、积分与真实分群投放，仍待联测。该组证据取自开发前的规划阶段。

## 同一个 Shopify 应用从送审到正式使用

- 同一公开应用在审核期间可用于 Shopify 认可的开发店。My Store 是现有商家店铺；实点同一个应用的正式安装入口，Shopify 显示审核中，禁用安装。Hommio 的试点店铺环境变量只控制自己的工作区路由。保持本次送审应用，不创建另一个应用来代替这次验收。
- Shopify 显示 Published 后，以同一个 Shopify App Client ID 配置线上正式 OAuth、回调和允许范围，确认正式安装链接可用。停止生产环境的 pilot、review 和 merchant-QA 店铺映射及仅审核授权模式。开发机的配置按开发需要独立保留，商家按正式 OAuth 登录本店，各自的授权和店铺绑定留在数据库与 Vault。
- 切换前后验证已授权店铺的令牌刷新、从 Shopify 进入安装并选择正确工作区、从 Brand Hub 的 Connect 进入同一公开应用、店铺归属、拒绝授权及重复绑定。先使用 My Store 实测同店安装、顾客登录、TOKI 和 Klaviyo，再向更多品牌开放。公开审核通过后，实际功能仍取决于批准的 Shopify 权限与品牌已启用的独立集成。
- 本次只核对并记录环境依赖。线上配置和审核应用未变更。公开安装、pilot 和目录 OAuth 的三组测试共 40 项通过。
