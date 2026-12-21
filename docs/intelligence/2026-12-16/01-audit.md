# H01　当前工程和目标差异

核查日 2026-12-16。品牌后台为主仓，下文 UX 表示同级 HommioUserExperience。判断层级为目标库只读实测、当前工作区静态调用、历史记录、候选设计、待验。代码存在不证明该进程或正式部署运行相同版本。交接包内开发指令仅用于确定后续验收标准。

## 版本和可追溯性

- Brand Hub `main 24c98b6ba1df8123e07c7395ac6daa7487559597`，UX `main 52c07afaed777e48766e9bb1bdb2ac05e4a15679`。均显示跟踪 origin/main，与包中 SHA 一致，未 fetch。工作区非冻结，详见 [本地状态](workspace.csv)。4180、5173 有监听，未重启，代理目标和部署包哈希未证实。UX README 的历史 FC、MOSH 路由不能作为正式卡入口。
- 后台开始时 13 个跟踪文件变化，包括清单、版本、schema、变更记录、审核文档、3 个测试及四个实现文件。还要保留未跟踪的 `src/api/shopify-workspace.ts`、`tests/dashboard/shopify-sync-notice.test.ts`、`20261209155601` 及素材。工作期间又出现隐私页面等变化。`shopify-public-install.ts`、`shopify-oauth-app.ts`、`shopify-workspace.ts` 做新安装开关、按应用和店 ID 的工作区身份及回访核验。`customer-shopify-config.repo.ts` 有撤销后空 client ID 的条件更新。`brand-store.ts:266` 按当前 active 店的来源前缀剔除不符的 Shopify 行。以上不能消除同品牌多店写冲突。后续又登记了同一应用双店重装，与本次多来源并存是两条验收线。旧记录 Products 侧栏 924 ms，直达超过 2501 ms，不能据此把新页冷开标为合格。
- UX 首次 status 干净，复查有购物车在开发。`CardLayout.tsx`、`CardHome.tsx`、`StorePage.tsx`、`ShopifyProduct.tsx`、iframe JS/HTML/CSS、`card-store.spec.ts` 修改，`StoreCart.tsx`、`cart.ts`、`cart.css`、`purchase-intent.ts` 和 `store-cart.spec.ts` 新增，另有 README 和 store.css 更新。按读取时版本纳入，合入前复查与并行作者的差异。任何静态坐标以文件名和符号为准。
- 先读交接记录、AGENTS、消费者 README 和全包。工程资料重点为 [正式合同](../../consumer-integration.md) 的登记、DTC 身份、真实购买、Quikr、For You 及末尾更新，[库表](../../hommio-schema.md) 每个功能读写及后续覆盖，[清单](../../development-list.md) F03–F15、[本版](../../this-version.md) 与 [记录](../../feature-change-log.md) 12/9 分群刷新、样例、12/14 Banner、12/16 新店隔离。F14 保存与 Shopify 新店隔离已有可开发条目，历史记录的原型验收、部分隔离测试和实店核查只证明其各自范围。未发现 Intelligence H01/H02 或四状态的独立可开发登记。先登记、核准再实施。此次不改这批有本地成果的文件。
- Supabase `fridgechannel`，项目引用与主仓 .env 静态配置相符，非运行时连接证明。主快照约 05:54–05:58 UTC，06:12 UTC 再核授权与结构，随后补核清单函数， 按多次查询取样，非同一 MVCC 快照。PostgreSQL 17.6，public.vector 0.8.0，hommio_ 向量字段 0。查看 [原始汇总](observed.json)、[补充汇总](observed-extra.json)、[只读复核](read-only.sql)。本次没有读取或复制凭据值、消费者原文或行级个人记录。

## 结构核对

[166 个对象逐表结论](tables.md)｜[字段、默认、约束、依赖、索引和代码行](tables.csv)｜[函数调用线索](rpc.csv)｜[访问复核](rls-review.csv)｜[全库其余 111 项边界](boundary.csv)

交接图 166 项在 public 均存在，列名集合一致。含 82 个 hommio_ 对象，其中 79 表、3 个视图，另含当前依赖和历史系统 84 项。另 111 项只作范围核对，包含 shop_order、shop_cart_item 等，不能凭同名将其接入正式卡。`catalog.jsonl` 中 n/k/r/est 为对象名、类型、RLS、估算行数，-1 为未知，bytes 含索引，默认表达式限 150 字符。`functions.jsonl` 及 CSV 的 218 项是非扩展 public 函数中以 hommio_ 开头或正文命中对应对象的集合。refs 是词法交集，可能命中注释或 order 关键字，非动态 SQL 完整调用图。源码坐标含常量和条件分支，空白不代表可删。优先以外键、触发器、视图依赖和明确调用链作决策。

|领域|已经实现和可复用|冲突、影响和处置|
|---|---|---|
|品牌权限|tenant-context.ts 的 getRequestCustomerId 与只读方法限制，registered-card.ts、card_context / target_context 验卡|配置读取可能映射展示账号。画像明细、任务、导出不得沿用该隐式映射。新增动作授权，服务层拒绝参数改品牌|
|登记和身份|card 主键 (customer_id,sn)，另有 SN 唯一。sn_registered 要求 magnet、箱、订单渠道和导入名单。3067 张卡仅 3031 符合该视图，824 有 DTC 30、Amazon 1，826 DTC 3000|36 张差额不自动认定失效。登录 device_session 只有 token_hash 主键，无匿名会话实体。补分域主体、会话代次和用途。历史行为不追认个人|
|店铺|Shopify、Klaviyo 配置均以 customer_id 为 PK，前者 shop_domain 另唯一，integration 为品牌+provider。shopify_catalog_sync 已分品牌和域名|同店换令牌不换业务对象，换店要切来源。一个后台新店工作区不能证明单品牌多店。先做来源映射和显式卡路由，再改读写，禁止对旧 maybeSingle 开多行|
|目录|shopify-catalog-sync.repo.ts:31 传 product.id，库 apply_shopify_catalog_rows 用品牌、渠道、GID 查改、插入冲突处理，保留手工覆盖。save_amazon_catalog 用 sp-api:市场:卖家:ASIN|DTC 71 行中 GID 60、sku 22、price 非空 70，price 是文本。Amazon 6 行没有 marketplace_id，不能当作 SP-API 验收。规格、价格、属性溯源、审核、概念和向量另建。品牌内多店同时启用前切断所有无 scope 的更新、归档和缓存|
|清单|卡锁、操作幂等、revision、批量快照、配方用量、积分/Toki 分支。116 项，233 操作，list_item_card_fk 未验证，本次孤儿 0|父批次与子操作并存。成功变化同事务留痕。保留旧列表接口与奖励。新状态仅解释，重复同名按剩余项判断|
|事件|UUID 主键，唯一外键仅指品牌。3 个触发器涉及开卡、积分和 Toki。API 有 7 个通用键|279 行无法按当前登记视图关联，含历史或其他来源，不能推断都是脏数据。旁表收件，不能直接向旧事件表补写历史。禁止用样例、预览、未知来源训练|
|问卷|response 通过 survey、question 关联，submission_id 区分提交。题卷错配 0。2 题映射 household_size 无答案，28 道无映射题共 9 行答案|保留原卷历史和奖励幂等。按题目版本、选项和适用主体建映射。当前没有 overstocked 证据，需品牌指定问卷，严禁倒推|
|活动与受众|campaign.sn_groups、sn-v1、批量估算、单卡事实及条件编辑器可复用|估算与在线个人资格分离。演示标签 300 行，banner_personal_facts 合并 verified 与 demo。必须先分流。保存链缺库对象，投放继续原规则|
|交易|shopify-purchase-points.ts 有 paid、updated、cancelled、退款行检查；purchase_intent 关联购买积分，purchase_delivery 是到达标志|intent 0 行。不得挪作自然语言意图或代表订单全集。新增交易行修订、退款和可观测窗口。order.quantity 是品牌采购磁贴数量|
|处理和检索|同步租约、Klaviyo 缓存、现有 Quikr 服务导航与匹配器可复用|缺通用可重放变化、时点证据、向量版本、抽样对照。新增独立队列和发布校验。旧 FC 分群和推荐是不同主体及用途，不直接导入|

## 迁移对账与缺件

[配对明细](migration-diff.csv) 按本地文件 stem 中含 hommio 或版本不早于 20261201 与库内同范围配对。[目标历史](migrations-observed.csv) 从 332 条记录筛选。94 条编号及名称一致，33 条同名异号，6 条本地未匹配，2 条库侧单列。83 份本地原文摘要与库记录 statements 换行拼接 MD5 相同，另 3 份本地去首尾后相同。41 份配对文本不同需查对象，不能由摘要推出最终行为。62 项 [预检](preflight.json) 与附件逐行相同。

1. `20261209025249 → 20261209025528` 批量证据原文一致，现函数仍须看后续替换。`20261209155601 → 20261209092338` 演示个人事实与 `155602 → 111827` Toki 金额均原文一致，前者本地未跟踪。禁止重放重命名函数。`20261209040000` 对函数白名单做时区替换，包含 sn_facts 包装函数和 bulk，漏了实际执行的 household_facts。差异可由实库定义复现。
2. `20261202202900`、`20261202203000` 对照库 `20261202122324` 合并名，核验旧活动拆分和 hero 唯一性，不重跑 QA 数据。`20261203021003` 未配对但 security_invoker 的 visible_community_post 已在库，需对来源、评分和开关逐项回归。库 `20261209082806` 有 preview_log，前端已撤掉预览写入，不能恢复为正式采集。
3. `20261203130000` 与 `20261214000200` 未配对。`GET/POST /api/admin/campaigns/audience/saved?source=sn` 在 admin-campaigns-live.ts:265,296 直接用 banner_saved_audiences / banner_save_audience。缺 saved_audience、两函数和 audience_templates。GET 无自动替代，PGRST202 走错误。sn_validate_groups、sn_validate_scope、sn_preview、banner_audience_estimate 存在且 service 可执行。估算、草稿、历史内嵌组都不能证明可以保存。已有隔离 check.cjs 第 17 行自建表。单独修补见 R1，旧分支 save_template、review_summary 等另评，不能一次复活旧 household 系统。
4. `20261214000100` 的 hommio_banner_ai 也缺。src/services/banner-ai.ts 引用，独立于影子推荐，不作为工作队列。共 [12 个源码字面量缺件](unresolved.csv)，含 experience-preview 与 setup-checklist-live 的条件路径，需按真实流量确定是否仍启用。此清单只统计本地迁移能定位定义的名称。

## 权限结论

15 张 hommio_ 表的 anon 和 authenticated 均有 schema USAGE 及表级 SELECT、INSERT、UPDATE、DELETE、TRUNCATE 等，RLS 关闭。两角色无 BYPASSRLS。三个视图 security_invoker=true。会话 pgrst.db_schemas 为空，不能据此断言公网可访问或已泄露。anon 有 5 个函数 EXECUTE，包括 audience_review、两个触发函数和两个 community worker 入口。触发器权限并不等于可直接作为 API 调用。后两项 authenticated 无对应执行权。先查网关和 Worker 专用鉴权及真实依赖，未探测外部接口。

收权按 [逐表清单](rls-review.csv) 分批。优先 campaign 出站的 tracking、Quikr document/link、recipe、pairing、store_promotion，再是 coupon_asin/unlock、action_tier_reward、action_def、order_design，最后 attribution_report、action_report、metric_def、dashboard_layout。每表先导出原 grants / policies / 依赖，确认服务角色和只读管理者读写边界，迁移浏览器直读并保留所需列投影。隔离库逐角色测可读、伪造租户、写入、RPC 和旧 Worker。按表撤多余授权，再启 RLS，必须单独撤不受行策略约束的 TRUNCATE。共享定义无租户列时只提供服务端只读白名单。按依赖恢复最小服务权限，不以匿名全权作回退。

## 统计与授权实测

以下为多品牌一次性诊断，禁止品牌界面跨租户复用。基本筛选为登记三元组匹配、发生时刻在登记与 now() 间、sample/demo 缺省 false 且均不为 true。尚无可靠环境标记，因此只用于排查，不能当商业真值。

- 目标库 DTC 2476、Amazon 90 个事件，sample 分别 360、11。DTC 另有 demo 555，含 148 曝光、48 推荐点击、250 开卡、40 领券、28 出站、26 搜索和 15 打开。`hommio-dashboard-facts.repo.ts:58` 防 sample 和 sample- 前缀，未统一排 demo。555 是全期可能通过该层的记录，非某月实际看板偏差。预览标志计数为零不能证明历史没有预览。
- 基本筛选后 DTC 有 14 商品曝光、36 推荐点击、3 CTA、32 跳转，均无 impression_id。单算 registered_card 来源点击 17。无可用关联 CTR。3 个领券、3 个带券出站也不能配成 100% 核销或领后转化。`dashboard-facts.service.ts:83` 分开累计。保留旧值标“含券出站次数 / 领取次数”，另建同一有效领取后、观察窗完整、有合格出站的去重领取数 / 可观测领取数。
- DTC 136 次搜索，55 次 hit，仅 34 有 result_ids 数组，8 个打开没有一个含 search_id。Amazon 基本筛选后 1 搜索、0 打开。现有搜索打开率分母为同窗可追踪搜索，分子是同卡且结果包含 candidate 的 distinct 搜索，未关联另报。无法分辨快捷操作和漏报的历史记录保持未知。
- 30 天有效时段按 bulk 有值再查单卡，DTC 15/15 和 Amazon 1/1 全不同。单卡 UTC，批量 America/New_York。统一绝对时间存储，美东 Calendar day 边界、时段 05–11、12–16、17–21 和其余 Night。保留现有滚动窗口定义，分开测试夏令时 23/25 小时日。先双算受众变化和估算差异，由品牌批准后单独切换，P0-A 不偷偷改投放。
- 源头要求 environment、origin、registered_at、scope、可观测状态及版本。unknown 不进正式指标。报表、批量、单卡共用同一合格事实集，不能强制所有业务事件都有 registered_card 字符串，Toki 和服务端回执另有可信来源。

### 平台核查分层

|能力|本次证据|可复用与启用门槛|
|---|---|---|
|Shopify 商户|两个连接器入口显示同一 Hommio 店。Primary 的实际 myshopifyDomain 与库 826 active 匹配。826/829 记录 2026-10，read_products、read_discounts，今日均有目录同步；826 同店 10 active、2 未过期设备会话，829 为 16 active、1 archived，未见 Customer Account client ID。历史记录 829 曾为 17 条|按本次库中状态作差异，未复点 829 实店。连接器身份与 HOMMIO 安装令牌分离。只认目录同步证据，不能据此启用订单、写券或任意顾客查询|
|Shopify 其他配置|824 存 read_orders、read_customers、read_products、write_discounts，最近目录完成 12/7，同域 active 17，无有效会话。827 revoked 却有同域 active 15。5 号无卡，记录旧 API 版本。21 有卡表记录但无商户配置|827 是最小失效回归集。必须按 active 来源和实时可见资格过滤。重新核实 824 实际应用 scope、回调、订单事件及退款覆盖。无一可用作全量标签证明|
|Klaviyo|826 同店 ready、目录 17、05:46 UTC 同步，复核更新至 06:01 UTC，API revision 2026-04-15，存 profiles:read、segments:read、accounts:read。连接器账户 ID 与 826 匹配，只读翻页至无 next，17 项均 active 且不在处理中。5 号无卡仍 authorization，过期且有刷新引用|交接包“有卡品牌目录为零”已过时。缓存全库 1 行，近 5 分钟 0，绑定 2。未读真实消费者明细。目录成功不证明个人正反例、定义可读、活动读取或写回。5 号不按未命中处理|
|Toki|826 ready、同店、有配置引用、无 reauthorization 标志，会员配置 12/9 同步、3 个有效等级、2 行观测，目录 12/8，活动表全库 4 行。171 rejected|仅复用 card-loyalty、admin-toki-catalog 与 src/integrations/toki-* 现存路径。未实测即时等级、活动到账、撤权和实店余额。不得由两行观测推人数，未构造新接口|
|Amazon、FC、订阅|有 seller+market 目录服务、FC 分配与 redemption 关系，旧 Quikr 服务链接|SP-API 活授权、Amazon Attribution 报表、核销/退款闭环待验。保留 Amazon 四入口和 tag。订阅只允许既有服务导航，不调用 Recharge|

`admin-integration-status.ts` 的 Shopify 检查基于状态与秘密是否存在，Klaviyo 检查引用和过期，Toki 检查状态与重授权。建议改为每能力展示“已配置、授权可验证、最近数据时间、同店一致、完整性、有效到、错误码、再试时间”，独立探测目录、成员、定义、商品、顾客、订单、退款、回写，每一项可单独停用。

Klaviyo 复用 `segment-sync.ts`、`segments-api.ts`、`card-klaviyo.ts`。现有身份函数重新检查会话、店、账号、token 引用，目录时限 16 分钟，成员最长 5 分钟，`[]` 是核验空，`null` 是未知。现有进程内限流与 inflight 不跨实例，新增作业按账号共享预算，全部分页成功才原子发布。选定定义保留 AND 组、组内 OR、时间、API 版本和标准化摘要。无法读取定义只说“平台确认”，不编造具体成因。估算的一天内快照不得发权益。过期、账号切换、部分失败、429、撤权分别编码，不向实时访问追加分析请求。

验收前按品牌实店逐项执行令牌归属和能力只读探测、签名回调隔离演练、已知成员/已知非成员/未匹配三例、失效和恢复。此次没有主动换令牌、触发同步、回放支付、尝试发券、外发消息或查询个人资料。

复核见 [追加记录](follow-up.json)。06:12 UTC 重查 shop、productStatus、toki、pre 返回与首轮一致。Klaviyo 更新时间前移，未新增消费者资格证明。目录 API 的观测只是取样，部署时重新验权。清单函数链另见 batch。
