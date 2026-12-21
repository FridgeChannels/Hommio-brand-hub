# Phase 0 + P0-A 开发计划

此次到 H01/H02 评估和设计为止。以下均为拟议工作，无工期或发布承诺。先把获准的范围、业务字段、测试和状态追加到现有开发清单、本版及变更记录。涉及 schema 或接口时同轮维护 hommio-schema 与 consumer-integration。现有并行改动合并后重新固定双仓 SHA、状态和迁移差额。所有实现先写对应失败用例，保留首个失败与通过记录。

## 1. 依赖与发布门槛

`H01 → H02/S0 → S1 + 最小 S2/S3 → H03 来源与主体验证 → H04 → H07 基础读回 → H09`。H05、H06 可在其所需键和来源校验确定后并行。R1、外部验权与 H08 单独跟踪，不能阻塞 H04；H07 四状态完整读回还需 H05/H06。P0-A 所有策略只观察，性能、隐私或隔离任一失败则相应能力不开放。后续编号不是本次开工许可。

|任务与责任|前置|实施及影响面|先失败的操作与测试|验收、风险与退回|
|---|---|---|---|---|
|H01 仓库负责人|现有本地环境|冻结证据，区分提交、工作区、部署、实库；文件见 workspace|重查双仓差异、目标标识、受影响条目和缺件|本次只读完成；源码仍在变化，开工再比对，不覆盖用户成果|
|H02a DBA 与后端|H01、批准隔离环境|S0，按对象建立空库及存量两份可重放 manifest，含扩展、基础表、视图、关键函数与 ACL|E02 缺件、已有部分、异号、签名差异、回退后重升；先证明旧路径失败|SQL 语法检查不能代替演练。保存前后 hash、行数、锁与执行计划，禁止把修复直接推正式库|
|H02b DBA 与权限负责人|H02a|S1 来源、控制、身份、用途；S2/S3 先取最小清单子集；分表处理旧 ACL|A01、A05、E01、E08；同号两店、读者越权、池复用、换绑和删除恢复|跨域读写 0，未授权拒绝、原卡与配置可用。连接配置未切换前多店关闭。失败关新增开关|
|R1 后台受众负责人|H02a，独立|补 saved 表和三函数，审查旧 12 处引用，不回放整套旧 audience_builder|现有 banner-saved-audiences-db.check.cjs 加真实结构 fixture；读写重开、冲突、只读、历史组、缺字段|同渠道规则完整，匿名不可执行，旧规则不变。失败保留历史并关闭保存，B01 不放行|
|H03a 数据服务|S0、S1|正式来源与样例隔离、时区、去重、旧指标说明；单卡、批量、Analytics、Banner 估算|E03 混合 sample/demo/预览、过期卡、午夜/DST、同 action、零分母与 16 卡基线|影子时段差异 0，演示进入正式数 0，旧投放差异明细可审；退回旧展示但不恢复不可信指标|
|H03b 集成负责人|S1|按店列连接、能力、完整性与时间。真实账号验证与离线错误隔离|A08、A09，命中、明确空、未知、429、分页中断、重复授权、Profile 合并、断开|撤权立即失效，空组与未知分开，未验证能力保持禁用，绝不向实店自动发起写回|
|H04 端到端清单|H02b、H03a 最小门槛|S3 关键收件、子变化、水位、当前值和一个后台只读字段。普通/Toki/旧单项均覆盖|A02–A04、E04。先按下方脚本复现没有解释记录；重放、409、失败回滚、跨月|1/2/1/0/1 正确，无重复奖励或支付。关影子后原流程不变。写依赖影响原事务即关新记录，保留漏采区间|
|H05 商品负责人|S1、S2|真实商品和规格、词典、人工复核、offer、搭配边与来源隔离|A10、E01。两店同号、换店、锁定、单位、无声明、SKU 多义、停售|确认值不被覆盖，硬限制误放 0，原展示和链接无变动。撤编辑权限并停发布即可退回|
|H06a UX 与 BFF|S3、H03a|卡会话、机会、可见、搜索与打开链、动作出站、购物车。旧七键与独立观察通道|A05、A06、C02、B02。快捷展开、搜索记录失败、前后台、旧响应、Toki 分支、同次双事件、两规格结账|有效展示一条，快捷不造搜索，归因与权益不变，消费者网络失败可继续，停通道不重放业务|
|H06b 问卷和社区|S2/S3、品牌映射|正式提交、题版与修订、收藏取消、配方动作、拒绝或撤销|A07、A11。试答、并发、历史原卷、多选、重复提交、未映射、取消收藏|题目和原答可追溯，奖励一次，无映射未知，关闭投影仍可答题与收藏|
|H07 品牌产品与分析|H04；完整验收另依 H05、H06、H03b|Integrations、Products、Audience Builder/Preview、Analytics。四状态、15 维、来源及未知原因|B02、E07。按卡、会话、人分列，个人未绑定、权限切换、过期和缓存测试|首开和切入分别 ≤1 秒，显示证据及时间，消费者响应、顺序、链接和权益不变。关面板不改策略|
|H08 检索负责人|S4、H05、H06 查询合同|精确、关键词、ANN 及 RRF 影子评估，成本与回退|E06、A10、A11。参考检索文档的分层、撤权、超时和错误放行测试|硬错误及越权 0，分层 Recall@10 目标 ≥95%，人工质量与成本单报。未通过停实验，继续原 Quikr|
|H09 质量与运维|对应能力齐备|每来源开关、隔离、负载、超时、恢复、撤权、证据包|A01–A11、B02、C02 旧行为、E01–E08。冷/热、热点、积压、换模型、退出品牌|任一严重越权阻止发布，未测档位不承诺，按品牌独立关闭。复验后才申请 P0-B|

## 2. 文件、服务和页面

以下均相对各仓。名称为后续建议，现有入口使用“改”，新模块使用“增”。不另开 Brand Hub HTTP 端口。

|任务|Brand Hub|UX|
|---|---|---|
|H02/H03|改 src/api/{tenant-context,registered-card,admin-integration-status,card-klaviyo,card-audience}.ts、src/klaviyo/{segment-sync,segments-api}.ts、src/repositories/hommio-dashboard-facts.repo.ts、src/services/dashboard-facts.service.ts。增 src/intelligence/{scope,permissions,eligibility,clock,capability}.ts。新迁移 S0/S1 及 household/bulk 共享合格集与时段函数|保留 src/app/card-audience.ts 的失效广播和并发代次。改 card-api.ts、CardLayout.tsx，增 src/app/observation-context.ts，明确新会话/退出|
|H04|改 src/api/{consumer-cards,card-shopping,card-loyalty}.ts。新增 src/intelligence/{receipt,list-projection,state-reader}.ts。增量替换 edit_list、edit_kitchen_batch 和所需 Toki 接口内记录点，不改原返回。增 tests/intelligence/list-projection.test.ts|改 src/features/shopping/{CardShopping,ShoppingList,ProductPairingCard}.tsx、pairing-events.ts。保留 card-kitchen.ts 的投影和源用量。增 tests/card-list-evidence.spec.ts|
|H05|改 src/api/{admin-products,brand-store,catalog-product-destination}.ts、src/repositories/{shopify-catalog,shopify-catalog-sync.repo}.ts、src/services/amazon-catalog.service.ts。增 src/intelligence/{attributes,catalog-map,review}.ts。迁移 S2、S5 分批覆盖 apply_shopify_catalog_rows/sync、collection、featured、archive、save_amazon_catalog 和按 external_id 的查询|原商品和 store-model.ts 不改变排序，SKU 未能验证不猜。回归详情、下架和错误回退|
|H06|改 src/api/{consumer-cards,card-quikr-search,card-outbound,card-community,card-coupon-claim,admin-surveys}.ts。增 src/api/card-observations.ts、src/intelligence/{opportunity,survey-map,attribution}.ts。只读复用 src/services/shopify-purchase-points.ts 可信结果。S3 增曝光和声明投影|增 src/app/observations.ts、src/features/for-you/useProductVisibility.ts。改 CardHome、RecommendationSurface、CardQuikr、useVoiceInput、CardCommunity、CommunitySurface、EarnSurveyPage、CardAccount、StoreLink、StorePage、StoreCart 和 frame 适配；购物车以并行作者最终版本为准|
|H07/R1|改 src/index.ts、src/api/{admin-campaigns-live,admin-dashboard-metrics,admin-integration-status}.ts，增 src/api/admin-intelligence.ts。改 docs/design/brand-hub-v1.1/{settings-native,resources,audience-builder,profile-preview,insights}.js，增 intelligence-evidence.js。复用现有菜单，不在样例页验收|不加画像页或资格参数，回归同会话展示|
|H08/H09|增 src/intelligence/{documents,hybrid-search,publish,retention}.ts、src/workers/intelligence.ts、tests/intelligence/{isolation,replay,hybrid}.test.ts；S4 文档模型与检索对照。独立消费预算，保留原 src/hommio/quikr-interpret.ts 和 Quikr 入口|增 tests/card-observations.spec.ts 验断网、退出、预览与主路径无差异，不等待模型|

**拟增 API**。在 src/index.ts 接入受保护路由。GET /api/admin/integration-status 可选 view=capabilities，返回逐能力 status、checkedAt、validUntil、reason。GET /api/admin/intelligence/evidence?channel=&subjectRef=&asOf= 限定授权预览，返回 mode=shadow、unit、source、observedAt、availableAt、expiresAt、ruleVersion、coverage、result、reason、effectiveAction=keep_existing。GET /api/admin/intelligence/coverage 按主体列分母与未知；GET /api/admin/products/:id/attributes 读商品冲突，POST 同路径 /review 要写权限、expectedRevision 和 operationId；POST /api/admin/campaigns/audience/preview 可选 mode=shadow，不持久化发布。旧端不传新字段沿用原合同。POST /api/consumer/cards/:sn/observations 仅收已批准键，详见采集合同。POST /events 旧路径、/shopping、/quikr、/earn-surveys 原输入兼容，仅增加可选关联回执。后台不信任 body.customer_id，全部私有 no-store。400 非法参数、401 无会话、403 无操作权、404 不可见、409 修订冲突、503 暂不可用。合法未知给业务 reason，不用错误伪装成空列表。

## 3. 第一条可操作验收

1. 指定隔离正式卡 A1、A2，另一品牌 B1，另建同品牌同号商品第二店，DTC 与 Amazon。两个浏览器开同一 A1，不登录 Shopify。品牌后台开授权的只读证据面板。记录基线、来源、版本、钱包和积分。使用正式卡真实业务接口，禁用内存样例。
2. 在 A1 加两项 Cold Brew，第一项完成，删第二项，反选第一项。每次刷新另一浏览器和品牌面板。预期待购数 1、2、1、0、1。另一卡、另一品牌、另一店和上一位使用者的 Quikr 内容不出现。确认新增状态只解释、支付仍未知。
3. 重发同 operationId 同载荷，换载荷，旧 revision，批次中注入无效子项，停 Worker 后重启并跨月重放。预期同键只生效一次，冲突无新增，失败批次全回滚，过期意图不复活。核对原积分、券、推荐和出站。
4. 分别检查首次直达、侧栏/页内切换，冷上下文无目标业务缓存。以目标品牌、渠道及筛选对应的非空字段首次绘制为终点。Integrations 看实际能力与最近成功；Products 看首个规格审核值；Audience/Preview 看待购计数和证据时间；Analytics 看有分母的覆盖量。各自 ≤1s，空分支保留待验。桌面覆盖小屏笔记本、常规、大屏、窄窗和缩放，滚动限表内。消费端测真实切卡、退回、换绑、离线和两浏览器。
5. 量化门槛为交接建议值。记录同一部署、地区及索引冷热、错误率、吞吐、p50/95/99、队列水位与成本。40% 流量单品牌再突增十倍，同步导入、重建、撤权与 429 并发，非热点 p95 增幅 ≤10%，清单写 p95 增幅 ≤10%，95% 异步证据 60 秒内可见，撤权下一次读取即时生效。绝对体验仍须达标。按 100、1000、10000 品牌各做基线与故障演练。

### 后续命令与证据

以下是**待运行**的实施期入口，先确认测试连接仅指向批准的隔离环境，不能在生产运行写入脚本。每项附首次失败、修复后结果、版本、环境、角色、耗时和回退截图/日志，填 [26 项验收表](acceptance.csv)。入口存在不表示用例全部覆盖。

```sh
# Brand Hub
npm run typecheck
npm test -- tests/consumer/card-shopping.test.ts tests/consumer/quikr-guide.test.ts tests/dashboard/klaviyo-segment-sync.test.ts tests/hommio/dashboard-facts.test.ts
node tests/consumer/card-shopping-db.check.cjs
node tests/dashboard/banner-saved-audiences-db.check.cjs
# 另在隔离库核验 tests/hommio/sn-audience.sql 和 tests/hommio/shopify-catalog-sync.sql
# UX
npm run build
npm run test:e2e -- tests/card-audience-refresh.spec.ts tests/card-quikr.spec.ts tests/card-shopping-recipes.spec.ts tests/card-current-facts.spec.ts tests/card-store.spec.ts tests/card-community.spec.ts tests/card-earn-challenges.spec.ts
```

后续开发时本机 Brand Hub 仅在主仓 npm run dev 使用 4180，UX 5173 使用 HOMMIO_API_PROXY_TARGET=http://127.0.0.1:4180。实际环境先核进程和路由，已有服务不重复启动。数据库、真实账户、浏览器及压力证据分栏记录，未满足的保持待验。

## 4. 未来阶段，只列依赖

- P0-B 依赖 R1、H07、H09。扩展 Audience Builder 与 sn-v1 预览，冻结规则版本，三态 AND/OR/NOT，按卡、会话、个人分列。B01 保存再打开，强排未知不命中。仅预览，失败退回旧编辑器。
- P1 依赖 B01、可靠曝光链、授权和结果覆盖。单店单位置灰度，服务优先、固定位置不抢占，含对照、退款、停用。C01–C03 检验，回退原策略。C04 需独立许可、Flow 副作用验证、撤销清空、写回幂等和禁止回流叠加。未批绝不外发。
- P2 依赖合法用途和完整随访。分品牌、分标签建立数据集、训练、校准、影子比较。D01 缺标签、作弊特征、跨主体污染一律拒发，降回规则。联盟需双方新合同及商品级授权，当前不流通。
