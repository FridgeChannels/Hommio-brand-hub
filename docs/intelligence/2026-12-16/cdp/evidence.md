# 工程依据｜H02-CDP

[一页结论](README.md) · [关系图](model.md) · [差额](delta.md) · [验证与排期](plan.md)

## 1　实际边界

- 本次读取 [新包](../../../../../../../Downloads/HOMMIO-Phase0-CDP-Review.zip) 六项。先读根说明，再将 baseline 内主规格 1.1 与 [原包](../../../../../HOMMIO-Intelligence-Project-Kit.zip) 1.0 按行比较。复核第 4、5、9 节，附录 A、B、C、D 与新增 F。F.1–F.7 纳入设计评审，F.8 和启动示例不扩大权限。补充说明和图集与本机同名文件一致。图中 82 个目录对象的字段名集合及 RLS 标记与 H01 快照一致。图的第 2、3 页是职责建议。独立文件 brand-sync-review.csv 未随两包提供，已用原 34 项逐项重建建议，不能称为原附表。见[六项散列、差异和图集复核](kit-check.json)。
- 本地主仓 **Brand Hub main 24c98b6**、**HommioUserExperience main 52c07af**。包含未提交工作区。按 [交接](../../../session-handoff.md)、[范围](../../../this-version.md)、[清单](../../../development-list.md)、[变更](../../../feature-change-log.md)、[合同](../../../consumer-integration.md)、[库表说明](../../../hommio-schema.md)、[消费者 README](../../../../../HommioUserExperience/README.md) 复核。消费者主仓未找到独立 AGENTS.md。见[两仓状态](workspace.csv)与[源文件指纹](sources.csv)。状态按未跟踪文件展开，排除 docs/intelligence 下的报告。包含既有 Shopify 配置、安装、品牌路由、演示迁移和消费者购物车、意图、入口、测试等工作，不能视为本次实现。
- 目标 fridgechannel，2026-12-16 UTC。用现有 Supabase 连接执行 [对象与聚合](target.sql)、[扩展目录](catalog-check.sql)、[函数、旧指标和筛选](rpc-check.sql)、[迁移与连接](deployment.sql)、[受众缺件](r1.sql)。不含身份值、凭据或事件明细。[目标结果](target.json) · [额外列、键与权限](catalog-check.json) · [函数散列](rpc-hashes.json) · [SQL 动词定位](rpc-refs.json) · [版本与连接](deployment.json) · [受众](r1.json)。查询时点不同，不视为事务一致快照。
- 最新登记版本 20261209155600。完整登记 332 条，旧审计选取的 129 条均能按版本和名称、可用摘要对应，不将额外覆盖的 203 条当成新增迁移。此前 [133 项本地范围](../migration-diff.csv)的文件摘要复核一致。历史 23 对缺可比正文、14 对正文差异仍须逐对象处理。同名异号的演示迁移存在本地未提交文件，不补跑。候选代码没有安装依据。实库有对象不证明本地应用已发布。
- 此次 public 非扩展普通函数目录 296 条，旧 [218 项](../functions.jsonl)签名与正文 MD5 都可对应。旧范围外不要推断新增。函数内容取 FROM/JOIN/INSERT/UPDATE/DELETE 标识符做定位，不能证明分支执行。未对任何旧功能启动浏览器、发起个人查询或测试生产访问。既有 [合成回放](../phase0/replay-results.json)反映清单约束反例，不能充当真实 PostgreSQL 隔离验收。

## 2　Klaviyo 查询结构、产品能力与本地合同

Klaviyo 连接只取 get_ksql_tables 和 44 次 get_ksql_table 元数据，无顾客查询。包内 HTML 与 JSON 的表和顶层字段名对齐。独立读取对比以表 ID 和列路径为键，数组成员以 [] 展开，含结构节点，不把展开次数当实体数。两侧 44 表 353 顶层，包内 1673 路径、现场 1676。额外一项 string 属性 custom_properties.aha 在档案及两类成员嵌套中共现 3 次。不能据此推定来源时间或生产含义。字段按序比较的 [JSON 差异](metadata-diff.json)含索引移位，以[按路径差异](kit-check.json)为准。未验证这条 K-SQL 连接与 826 的 OAuth 账号相同。

[44 表逐项用途](ksql-map.csv) · [1676 条现场字段与类型](ksql-fields.csv)。对象 17、关系 10、标准事件 6、推断事件 7、归因 3、查找 1。Context 只表示查询模型。下表用省略 klaviyo 前缀的名字。

|公开事实与限制|HOMMIO 对照及设计判断|
|---|---|
|profiles 有 id、object_id、core_attrs、profile_identifier、profile_existence。主标识和被替代标识分列，来源可含回填。|以 hi.subject 标识归属。首次可靠识别即可读到空属性个人档案。保存映射起止与获知时间，回填来源未知不虚构。相同邮箱、同卡均不自动合并。|
|profiles.custom_properties 动态变化。predictive_analytics 包括历史和预测 CLV、预计下单、渠道倾向等。|分别映射已审核字段、预测观察值与真实订单。历史 CLV 不能和 total_clv 再相加。未评分、无数据和 0 分开，字段可见不说明已购买能力或已有值。|
|email_consent、sms_consent、push_token 分开，能够接收、订阅状态、抑制及 token 存在各有含义。|用途许可、渠道许可、投递可达性分别判断。自定义营销标记、List、登录、VIP 不能授权。|
|lists 与 segments 是不同对象，relations.list_memberships 与 relations.segment_memberships 是当前关系。segments.core_attrs 有停用、最近重算等信息，未见完整条件树。|名单显式维护。动态群按规则。应用另按许可读 REST definition。成员页缺失不能判断退出。停用后关系仍可能存在，不能在线放行。不能用 members_last_updated 推出个人进群时间。|
|事件包含时间、类型、statistic_id、data 等。标准 received_emails 与推断 Email delivered 存在源对应，另有 Shopify Viewed Collection。|原子动作按来源去重。目录中六对标准与推断事件不能直接 UNION ALL。送达不等于打开，浏览集合不能填成 SKU 或支付。统计由版本化事件与指标定义支持。|
|campaigns、消息、变体、发送受众、表单和服务对话各有自己的粒度。|保留活动、展示、点击、选择和反馈各自证据。目标组不证明个体已曝光。对话不整包进入画像。|
|catalog_items、catalog_variants、catalog_categories 及两类关系。|商品主记录沿用，规格和分类单独映射，按店映射 ID，语义近似不能确认为同货。|
|attribution.message / session / cross_entity 分别含价值、权重和模型维度。|保存归因来源、模型、版本、窗口及币种。三个视角不能简单相加。归因收入不能证明实验增量。|

### 最容易接错的主键

|来源字段|对应键与适配|
|---|---|
|K-SQL relations.segment_memberships.profile_id 和 list_memberships.profile_id|profiles.id，内部标识，按 string 原样保存，不能当 REST 档案 ID。segment_id、list_id 分别映射分群、名单 object_id。|
|K-SQL events.received_emails.profile_id|profiles.object_id。profile_internal_id 才对应 profiles.id。其他事件逐类核约。|
|[本地 REST](../../../../src/klaviyo/segments-api.ts) 61–88|同店已核实邮箱唯一匹配 /api/profiles 的 data.id 或复用映射，再查 /api/profiles/{id}/relationships/segments。cache.profile_id 为该路径的公开引用。关联 K-SQL 须经同一账号、同店的公开 ID 交叉核验；未实测跨 API 对应，失败隔离。|
|HOMMIO|customer_id 是品牌。shopper、SN、FC 用户键、会话散列、个人主体 ID 均不同。禁止跨账号按裸值拼接。范围内显式映射 K-SQL 内部、公开、REST 三个命名空间。|

以官方 [K-SQL 使用边界](https://help.klaviyo.com/hc/en-us/articles/57803734295963) 为准，分析只能反映当前关系且可能有延迟，不能重建过去的成员名单或用于实时授予权益。[仓库导出](https://help.klaviyo.com/hc/en-us/articles/17759932376475)有合并的 profile/event/metric 交付形态。两者均无法证明内部物理结构。[分群条件](https://help.klaviyo.com/hc/en-us/articles/115005062847)与[固定版本 API](https://developers.klaviyo.com/en/v2026-04-15/reference/segments)支持按事件统计和属性设条件。该版 profile-group-membership 的 group_ids 限一个 List ID。任意外部分群作为输入由 HOMMIO 本地求值，不宣称可将本地表达式原样发送。

### 连接实证

附录 F.2 的旧快照为 authorization、可选 0。上一次 [只读记录](../klaviyo-read-path.md)见 17 个可选。此次 10:44 UTC 登记品牌 826、active 店匹配、目录 17 项且在时限内、状态 ready、revision 2026-04-15，记录 scopes 仍为 accounts:read、profiles:read、segments:read。目标库共 1 行个人缓存，不能当作人数或最新资格。未验令牌即时有效性、真实个人及整个成员集合、定义读取、Campaign、Lists、外部预测、回写及 Flow 副作用。

## 3　逐表影响与调用链

[50 个原候选表及示例分区的处置](candidates.csv)按原 DDL 提取引用关系和行号。

[174 项读写定位](object-trace.csv)覆盖 H01 的 166 个对象并补 8 个同名易混对象。按行列出职责、影响、处置、字段/键、两仓直接调用、数据库读写函数、应用调用 RPC 与本地迁移定位。结合[原始约束、索引和 RLS](../tables.csv)及[旧函数反向表](../rpc.csv)查下游。源码列为引号内精确名称与邻近方法，RPC 动词列为静态定位，空白不排除动态 SQL、触发器、旧服务或其他部署。三项额外同词命中见 [补查字段](r1.json)，customer_billing 是品牌开票信息，customer_package_discounts 是套餐折扣，package_features 关联套餐功能，均不用于个人推断。

|指定名|真实读写和依赖|结论与最小动作|
|---|---|---|
|hommio_subject|public 未见。两仓 src、主仓迁移未命中。图 2 主体角色|沿用候选 hi.subject。卡、会话、访客、个人独立。本人档案按 person 读。|
|hommio_subject_link|同上。图 2 关系历史|hi.binding 已有限定会话到个人的关系，扩展时点即可。访客关系单独保留证据，家庭未证不建。|
|hommio_subject_purpose|同上。图 2 用途历史|hi.permission 保留，补按获知时间追溯与目的互斥。渠道同意独立。|
|hommio_external_identity|同上。图 2 来源个人映射|现有 session 和绑定摘要不能保存外部 ID 历史。新增经核实的外部键映射。|
|hommio_event|已存在。id UUID、品牌、sn、channel、name、occurred_at、properties。卡端 POST /events、Quikr 写入，报表、开卡和积分读取|原主键、积分、跳转与报表保持。hi.receipt 引用合格来源，hi.fact 做分析投影。不能把同一动作在两表求和。|
|hommio_profile_evidence|未见。图 3|hi.evidence 已有来源、修订、可见时间和类型。扩展来源校验，免建同义表。|
|hommio_profile_current|未见。图 3|先建受控读取合同，主体即使没有值也可读。按需可重建投影，无第二档案主键。|
|hommio_feature_snapshot|未见。图 3|hi.feature 承接有必要保存的结果，补时点更正与用途键。|
|hommio_dimension_def|已存在。key、label、channels、grain、filterable、value_type、requires。迁移配置，hommio-dimension.repo.ts:14、活动目录、问卷读|保留 27 个定义。按键显式映射业务语义，不替换旧菜单。|
|hommio_dimension_value|已存在。id、品牌、sn、dimension_key、value、observed_at。hommio_edit_list 删除失效值并插入缺失值。consumer-campaigns.ts:26、campaign_v11_matches、for_you_scene 及问卷选项读取|保留旧食材集合。无店铺、个人、用途或版本，不可直接承担通用属性或精确件数。|
|hommio_sn_dimension|已存在。key 关联定义，position、choices、multiple、source。迁移初始化/调整，card_dimension_catalog、sn_validate_groups、household_facts 和 bulk_audience_cards 等引用|保留 15 个筛选项。配置、可选值和实际观察值分离。单卡与批量时段口径仍须对照。|
|hommio_segment_membership|未见。图 3|外部 hi.membership 与内部 hi.evaluation 各自保留。增加受控当前读取和可追溯变更，避免第三套可写成员真相。|
|hommio_klaviyo_member_cache|已存在。按品牌、授权、账号、店及 shopper 缓存 profile_id、邮箱摘要、segments 和读取时刻。save_klaviyo_membership 写，reset_klaviyo_directory 清，klaviyo_card_identity 与 verified_banner_personal_facts 读|保持短期加速。在线核验最多复用 5 分钟，估算另有条件。缓存过期或重置不产生退组。|

以上 8 个“未见”均限本轮 public、hi 和指定仓库范围。5 个已存在项按目标库目录确认，应用部署版本仍未知。具体旧键见 [维度与 SN 对照](rpc-dims.json)、[看板键](rpc-boards.json)。

### 其他候选复用判断

- hommio_card、hommio_sn_registered 和 hommio_device_session 分别证明卡、登记范围和设备身份。hommio_device_oauth 为连接过程，hommio_klaviyo_card_binding 为估算关系。session 过期或断开不可反建个人终身档案。hommio_shopify_privacy_request 是处理请求，不能默认代表营销同意。
- fc_user_identity 的主键 fc_user_id。旧 tap-context.service.ts、shopify-customer-oauth.ts 和 consumer-campaigns.ts 有调用。klaviyo_profile 与 klaviyo_profile_predictive 也按 FC 键，klaviyo_profile_segment 有 listSegmentsForUser 读取仓储但本轮未找到直接调用它的业务入口。fc_user_klaviyo_status、fc_user_prediction、shop_profile、magnet_player_profile 都只有局部职责。沿用其原作用域，迁入新主体前另核账号、用途、键、时效。旧 Profile 和预测表当前目录显示未开 RLS 且 anon/authenticated 有 SELECT 授权。外部可达性未测，不把它们作为开放新 API 的依据。
- fc_segment、fc_segment_version、fc_segment_member、fc_segment_member_event、fc_segment_lineage 和 activation 值得复用版本、原因和变更思想。成员键含版本与 user_key，现有字段不足以强制店铺、主体类别、来源、用途和获知时间。旧券、身份、问卷依赖另保留。不移表、不将其和 SN 模板按同名合并。
- hommio_metric_def 24 项是看板指标，key、label、board、channels、basis 不能完整表达事件属性、时窗和去重。klaviyo_metric 是外部指标目录，klaviyo_event 是源事实。hommio_action_def 和 point_ledger 对应奖励及结算。分别映射，不合并写入。hommio_banner_audience_request/set/snapshot 用于受众计算，不代表实际曝光。hommio_audience_rule 和 campaign.sn_groups 保留原过滤语义。
- hommio_purchase_delivery 仅按店记录 paid_seen、updated_seen 等可见性。hommio_purchase_intent 含 shopper、product、order_id、points、reversed 等，受意图关联限制。hommio_attribution_report 是期间汇总。不能据此获得完整个人已付款订单历史。hommio_toki_membership 等沿用既有等级、观察和奖励边界，不推断 Toki 能力。
- customer_klaviyo_config、directory_snapshot、klaviyo_segment 仍作安装、当前目录和兼容记录。klaviyo_sync_cursor/run 的旧游标、运行状态不能证明某店某群全部分页成功。hommio_integration、customer_shopify_config 保持现有安装方式。多店只新增显式适配，不能放宽现有主键后任取首行。

### 从页面到库

相对两仓 src。正式卡路径前缀 /api/consumer/cards/:sn。表格表示可追踪实现，不表示真实页面验收成功。

|消费者或品牌入口|实际路径与影响|
|---|---|
|CardLayout.tsx:70,129、app/card-api.ts:82|记录 open_card → /events → api/consumer-cards.ts:432–514；repositories/hommio-dashboard-facts.repo.ts:59,121 读事件且另有样例处理。新入口必须排除 sample、demo、preview 和业务失败。|
|features/shopping/ShoppingList.tsx、CardLayout.tsx|GET/POST /shopping → consumer-cards.ts:263,557 → hommio_card_shopping_list / edit_list → list_item、list_operation、dimension_value。旧写法见 20261202140000 第 55、82–84 行。按 item id 处理同名、按原子动作去重，保留批次父子。|
|features/member/CardAccount.tsx:63,72,112|/me、/disconnect、/connect → card-account.ts:77,140,234–258 → device_session。card-klaviyo.ts:26,38,74 处理身份、卡绑定与个人缓存。card-audience.ts 按需等待个人查询，过期重查可能增加时延。必须让新分析独立于现有请求。|
|features/quikr/CardQuikr.tsx:210、lib/campaignDelivery.ts:63–73|/quikr → consumer-cards.ts:649 的搜索事件含过滤后的查询，仍不能直接外发。/surveys → 正式提交、survey_response 和 submission_id。只映射已生效选项，交卷事件不重复计算答案。|
|features/store/StoreCart.tsx、purchase-intent.ts:6|/purchase-intent → consumer-cards.ts:202 → hommio_create_purchase_intent。services/shopify-purchase-points.ts:41 起处理订单主题和奖励。保留既有跳转、退款与积分。购物车选择、CTA 和跳转不是付款。|
|Brand Hub 活动受众、预览、问卷|admin-campaigns-live.ts:236,265,296 按 source=sn 选择 /audience/saved 分支；brand-store.ts:331,406 读原规则；profile-preview.ts 接受预览输入，不能作真实个人。SN SQL 20261204063654 第 172 行起有分组匹配，不能据此推定支持统一事件表达式。|
|Brand Hub 连接与任务|api/klaviyo-oauth.ts、klaviyo/segment-sync.ts、klaviyo/segments-api.ts、index.ts。授权后及排期刷新目录。现有目录、名单读取或页面预览均不能作为品牌数据投递回执。|

**R1 独立差额**　[复核](r1.json)发现表 hommio_saved_audience 和 hommio_banner_saved_audiences、hommio_banner_save_audience、hommio_audience_templates、hommio_audience_save_template 均未见。旧 [候选](../candidate-saved.sql)覆盖前三个函数。非 SN 写在 20261203130000:505 还调用 hommio_audience_validate_group，本次散列清单未见该名。先核实际 UI 分支和依赖，启用时单独设计兼容修复，否则显式禁用并留证。不能简单恢复历史整份函数。hi.rule.template_id 可空仍有 DDL 外键依赖，先拆该外键和前置索引为可选步骤。
