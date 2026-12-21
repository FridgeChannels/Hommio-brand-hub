# 从消费者入口到可解释证据

[84 项事件及结果](events.csv) · [40 项维度](dimensions.csv) · [35 项商品属性](attributes.csv)。保留原键及原阶段列，另列本次判断。扩展候选不是本轮开发授权。字典里 ratio 为分子分母各自保存后计算的逻辑类型，money 为定点值加币种，interval 的物理值采用秒或天并在定义注明。一个服务事实只有一个生产者。派生项不开放前端直接上报。

**2026-12-17 范围更新。** 下列事件和字段约束适用于普通事件载荷。用户已确认单独留存原始表达，[原件合同](../2026-12-17/source-utterances.md)取代旧字典中可能被理解为放弃留存原件的说明。

## 1. 正式入口复核

相对 UX `src`。从 main.tsx → app/router.tsx → card-routes.tsx → card-route-tree.tsx → CardLayout.tsx。正式根 `/p/:sn`，无效路径 unavailable；API 基址 `/api/consumer/cards/:sn`，Brand Hub `src/api/consumer-cards.ts:152–190` 先分离预览、校验方法和同源。下表按静态实际调用，不含历史 FC、未挂载页面或测试模拟。DTC 和 Amazon 的共同入口只有首页、清单、Quikr、社区；store 是商品目的地，不能给 Amazon 新增钱包或 DTC 身份。

|正式操作和 UX 文件|当前请求及可确认事实|应补采与防错|
|---|---|---|
|直接开卡、切页、刷新、前后台切换、失效返回。CardLayout、card-audience、preload-card-records|GET 根，开卡 POST /events，广播 identity、过期和版本控制|page_id、入口方式、首个业务字段可见、失败阶段、有效可见区间。预取和自动更新不得新记开卡或新用户。未知卡仅留技术总量|
|For You 的 Banner、默认图、滑动、商品栏、More、品牌站、券入口。for-you/CardHome、RecommendationSurface|根取排期、资格、前五张可见图及商品，DTC 另 GET /records；商品 onOffer 发 recommendation_click|服务端签发候选集和顺序。分别记图、商品可见、显式切换、详情、目的地。未见 UX 发送 product_impression。DTC 同一次页面停留同卡同商品达 50% 且前台可见仅一次。保留默认图和固定位置|
|Shopping /shopping。shopping/CardShopping、ShoppingList、card-kitchen|GET /shopping?view=list 后补全，POST /shopping 单项或 kitchenVersion=1 批次，购物清单与推荐分离|保存后取有效变更。手填、配方、改量、改名、勾选、反选、删除、撤销和重加各有语义。冲突重读不产生新需求，单项兼容路径可能前几项已提交，按每笔事务计|
|搭配、被动看到、主动接受、忽略、移除、去店。ProductPairingCard、pairing-events|IntersectionObserver 判前台 50%，ShoppingList WeakSet 去重。hommio:shopping-event 只见 dispatch，未见正式 src listener。VITE_PAIRING_EXPERIMENT 的本地分桶键不含品牌|手动添加、pairing_viewed、shop_clicked、product_added、pairing_dismissed、product_undone、product_purchased、product_removed 只作 UI 信号。关联成功子项再算接受。被动无动作不是拒绝。另按 K 和实验单位稳定分配|
|/shopping/recipes、/:recipeId。RecipeLibrary、VideoRecipe、RecipeSheet、CardShopping|DTC POST /recipe-read 获取 attempt，前台约 5 秒再确认。加入清单走同一批量写|记录阅读机会、份数、选料、缺料、成功来源与撤销。使用服务完成回执，不推断烹饪、视频看完或实际家庭人数|
|/quikr 菜单、快捷、文字、语音、重试、返回、服务导航。quikr/CardQuikr、useVoiceInput|GET /quikr?view=menu、GET /quikr、POST /quikr?view=voice、POST /quikr。部分输入本地匹配 shortcutAnswer，普通搜索服务写 quikr_search。成功时 DTC 返回 searchId，打开仅发 candidate_id|turn_id 跨重试，区分主动文本、本地快捷短语、点按钮、录音取消和转写错误。点击结果带 search_id、父候选、子项和动作。保留原路由及结果数，不自动执行。旧 requests.ts 不能替代正式 CardQuikr|
|/community 信息流、平台/主题/收藏筛选、搜索、详情、来源、商品。community/CardCommunity、CommunitySurface|GET /community，POST /community 传 postId/saved，set_community_save 维护当前态，community_product_click 已发|可见→打开→收藏/取消→出站各计一次。筛选只记类别和结果数。平台链接按来源合同处理。不把旧 Comments 等未证实入口纳入正式数据|
|/store 与详情回退。store/StoreLink、OutboundLink、StorePage、ShopifyProduct、shopify-product-frame.js|GET /product 与 view=destination 或回读首页/社区；POST /purchase-intent；直接购买从 frame 通知父页发 outbound_jump、purchase_cta_click|详情可见、不可用原因、规格选择、结账意向。frame 来源窗口、规格归属双验，价格仅估算。一次购买共用 action_id。站内详情非出站，保留 Shopify UTM、Amazon tag 和缺配置禁用|
|未提交购物车。StoreCart、cart、purchase-intent，商品页或首页 More 打开|sessionStorage 以 SN、domain、origin 分区。同规格累加，增减、移除、继续购物、结账不清车。按最近仍保留的加购链接取 UTM，多商品带折扣，最多一个有效积分标识|未见抽屉结账复用通用上报。cart_ref 限标签会话，确认动作后发加购行、增减、移除、checkout_requested 与行快照。换绑清理个人上下文，禁止把本地存量追认新用户。结账失败、延迟和不可观测分开。每行保留自身来源，不能把最后 UTM 归给全部商品|
|/me、/coupons、历史、任务、积分和账户。member/CardAccount、EarnChallenges、TokiRedemptions|GET /me、/records、/earn-actions、/connect，GET /api/consumer/shopify/callback，POST /disconnect、/coupons/:id/claim。Hommio 与 Toki 判定分开|券可见、可得、领取、失败、兑换和核销分开。只用回执确认。绑定拒绝、退出和过期为状态变更，不能重发奖励。核销凭据不代表完整订单|
|钱包内 Survey。member/EarnSurveyPage|GET /earn-surveys，POST /earn-surveys/:id，operationId+answers，单选、多选、评分、文字。分普通、个人及 Toki 提交路径|仅成功映射答案生成证据。题版本、选项 ID、目的、有效期、原提交、修订和撤销分开。多选一题一集合，评分保留量表。不追踪未提交答案，试答不发奖|
|预览与旧原型|component-preview、previewTransport，后台 experience-preview/recipe preview|完全排除真实积分、曝光、支付和模型样本。内存 /api/hommio 不作验收。受众演示标签也不能混入正式估算|

## 2. 最小采集合同

保留通用 `POST /events` 外形 `{id,name,properties}`。七键为 open_card、product_impression、recommendation_click、purchase_cta_click、community_product_click、outbound_jump、quikr_open。`card-api.ts:76` 当前逐次建 UUID 并 keepalive，失败未形成可靠队列。消费端不得补发服务端搜索、成功交卷、奖励、付款。需要扩展的轻量浏览观察建议另开 `POST /observations`，批量限条数与字节，隔离于旧事件奖励触发器。版本规则如下。

|字段|合同及来源|
|---|---|
|id、name、schema_version、occurred_at|UUID 每逻辑事件生成一次，重试不变。事件名枚举，版本正整数，客户端绝对时间只作线索。服务写 received_at 与校正标志。旧请求无版本按 v1，历史不可知填 unknown|
|page_id、action_id、turn_id、search_id|UUID 可选按事件校验。页面停留、一次动作、一次提问、一次已记录搜索独立。现有 searchId 为旧事件 UUID，服务经 business_event 映射到 receipt_id，禁止直接混用|
|decision_id、impression_id、placement、position、object、revision|服务签发绑定 K、会话、页面、可见对象及过期的短期不透明上下文。展示发生时新建 impression_id；点击复用。仅同一候选和窗口的首个有效点击计 CTR。未知关联保留覆盖缺口|
|source、environment、scope、session、purpose、epoch|全部由 BFF 确认，客户端不能指定品牌、档位、分群、积分、订单、授权或 live 标志。主体不用 SN 替代个人。所有来源校验到已登记卡与当前渠道|
|properties|按字典定义严格类型、枚举、长度、上下界、未知键拒绝。禁止完整 URL、折扣码、授权凭据、邮箱、订单号、录音和对话副本。交易引用在服务端独立去标识，数量与币种不得用于权益计算|

示例是拟扩展的 DTC 搜索结果打开，旧端仍可省略关联。当前白名单会丢弃新字段，必须先升级后台。

```json
{"id":"2bd89aeb-9bee-47f4-943d-2973bc664d52","name":"quikr_open","properties":{"schema_version":2,"candidate_id":"shortcut:products","search_id":"897bb2ea-c0e8-482c-9a86-b06419a65809","action_id":"7b7b0acb-d080-4843-9bfb-2eb43af7a928","turn_id":"a8923a21-f635-4215-b6af-fc598d9ce24a"}}
```

- `consumer-cards.ts:427–529` 对 Toki 的开卡、推荐点击和购买 CTA 在普通 properties 投影之前返回。原通用 upsert 以 id 忽略重复，不能默认为同租户相同载荷。普通、Toki、身份未绑定三路要在首次成功时建立同一上下文关系，触发器只跑原路径一次。DTC impression 原先查 product_list_item，需额外校验实际签发的集合与版本，核对 collection 动态推荐，不能只凭目录在售。
- `CardQuikr.tsx` 会把 shortcut:products 展开成商品，服务端 result_ids 仅含父项。直接填子项 ID 会在 `consumer-cards.ts:492` 失败。用父 candidate_id + 另验子目录快照，或无可核父项则标本地快捷。Amazon 现无 searchId，先独立 turn，后续按渠道扩展。搜索记录失败仍显示原服务结果，禁止伪造关联。原搜索可能存脱敏后的 query 值，新的分析只保留分类与受控引用。
- 观察入口建议 ≤20 条、32 KiB，每项 accepted / duplicate / rejected，非法结构 400、越权按现有不暴露对象规则、冲突 409、限流 429。网络失败或 5xx 以相同 UUID 短暂退避，不跨账号恢复，失效即弃。旧业务响应兼容；新上下文仅可选字段，预览完全短路。真实埋点失败按已确认批次与技术计数估算丢失率，不能阻断购买、导航或清单。客户端回传永远不能证明购买。

## 3. 状态、处理与时点

1. **清单提交**。复用 `hommio_edit_kitchen_batch` 锁卡、查父 operation_id、比全量 expected，再逐变更生成随机子 ID，调用 edit_list 或 Toki 分支，最后写 kitchen 和父操作。父重试同载荷提前返回，异载荷或旧 revision 拒绝。新增记录在原事务内最终变化明确后写入，按 (K,sn,父操作,ordinal,item) 或单项 operation_id 幂等；保存实际子 ID，不能靠重算随机值。单项与批量共用一个记录点并禁止嵌套双计。卡锁下分配严格递增 card_sequence，最后一笔任务合并到同卡最高水位。子字段删除前取旧摘要，改名重算新旧两组。无变化不发，回滚无事实。
2. **即时状态**。清单和资格读当前业务表。归一仅做已知别名、单位、明确概念，未识别保留受限归一摘要和原因，不强绑 SKU。对当前 concept 计算 count(distinct item_id) FILTER (WHERE purchased=false)，大于零为 planning_purchase；未得完整快照则 unknown。两个 Cold Brew 流程为 1 → 2 → 1 → 0 → 1，删除第二项才退出，反选第一项恢复。baseline 只证明核对时已存在。未绑定可见卡证据，不能查看其他浏览器的问答、购物车或等级。
3. **意图和声明**。ready_to_reorder、needs_guidance 仅主动且含义明确的会话，显式请求优先于软推断。以任务完成、取消、换绑、会话结束和 24h 最早者退出。overstocked 仅品牌已确认的选项映射，在题设主体内按更正、撤销、补货恢复或 14 天到期，不从自由文本猜测。四态与原 15 维分栏。问卷更新必须有合法修订业务，原合同不允许时只能新卷/明确新提交，不能直接改历史。原 purchase_intent 14 天点击权重在影子侧按 action 去重取最高贡献，不能把 CTA 和跳转相加。
4. **异步消费**。在线只提交最小收件与 job，独立分池限连接。按品牌轮转、优先撤权/更正→增量→导入→重算；每 K、小批 FOR UPDATE SKIP LOCKED，先提交租约再调用外部服务。lease_id 与 epoch CAS 交付。过期租约可接管，429 尊重 Retry-After，带抖动退避，超过上限 dead，暂停对应连接。按 accepted revision、source watermark 和 as_of 比较，只让最新有效值进入 current。小时核漏/到期，日级重建趋势。重扫用可重放稳定键，外部副作用另建幂等回执。
5. **非阻塞边界**。原 card-shopping.ts 在原有部分分支会等待 Toki 发送，card-klaviyo.ts 会前台查个人资格。不得把这些既有调用当新增分析预算。分析停机时暂停消费但保留本地变更，写入系统性故障时关闭新增路径并登记受影响时间窗，按权威现状修复，历史缺口显式未知。观察通道不重试原业务。高负载先停批量重算和非必要模型。
6. **统一计算合同**。输入为 K、subject/object、permission、source_revision、as_of、available_at、definition version、processor/version、input digest、run_id。输出为类型化 value、unit、coverage、reason、confidence、valid_until、lineage、cost 和候选状态。SQL 统计、GPT 结构化候选或其他计算器均须同一发布器核归属、授权、输入修订与校验结果。外部已确认系统优先用于其权威字段，品牌人工锁优先于模型，行为推断不得覆盖声明。

## 4. 第一阶段必须开始留的历史

|未来用途|获准后从第一天留什么|错过后不能补什么|
|---|---|---|
|增量复购和分群效果|资格机会、原排序、可见和未可见、位置、策略版本、动作、追踪是否可用、对照分配开始时刻|未曝光机会与当时资格，不能用现有订单反推对照|
|补货周期|清单轮次、标准对象版本、改名、重加、净支付行、退款修订、身份和随访覆盖区间|无订单权限期间仅留覆盖缺口，不能构造个人负样本|
|家庭需求与商品规划|无匹配、歧义、明确不符、缺货、权限、检索失败分别编码。规格、目录版本、时间和反事实可见范围|不能用今天的目录推当时是否有货。分来源汇总未满足需求与搭配接受，优先补目录或内容|
|服务价值|本地快捷、主动问题、请求目标、解决确认、无反馈、失败和延迟|仅跳转不能证明问题解决。高频无解主题可转为教程选题|
|多商品转化|行项来源、数量变化、估算币种、行级与结账级关联、是否成功观测|保留各入口贡献，不把全车金额归给最后一次点击，不把未返回当弃购|
|预测与删除|主体、可用时间、撤权、授权目的、外部分群版本、修订、训练可用起点、模型输入版本|不能用后来的个人身份或当前分群补历史。未获训练授权不留训练副本|

试验指标采用同范围同窗口分母。CTR 按去重已点击曝光 / 有效曝光，需求解释率按合格且有有效证据的主体 / 同类可分析主体，指导解决率另报未知反馈，补货转化只对完整可观测窗，零分母显示无数据。P1 按卡或核实个人固定随机分配，报告分配组净收入差、样本、置信区间和缺失率，统一扣退款与折扣。P2 区分重加、品牌复购、SKU 复购、耗尽四个目标，按品牌与主体分组再做时间外测试，防泄漏，未知和右删失不当负例。简单基线、Logistic Regression 与候选树模型对比 PR-AUC、校准和覆盖。预测不发权益。
