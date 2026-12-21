# P0-A 消费者动作覆盖续表与离线演示

**后续实测。** 下文为补采前基线。商品型 Banner 与商品列表的曝光、点击和购物车增减，已在本机逐 ID 通过验收。[补采后的结果](p0a-commerce.md)


**结论。** 首页能展示一款商品、消费者看见它、点击它、放进购物车、最后付款，各自需要独立的依据。本机跑通了从问卷选香草、获得 4 积分、领取券，到品牌看见 1 份答卷和 1 次发券的全程。清单、社区与商品点击也可以从现有业务表复算到卡。购物车增减只存在当前标签页；本次消费者页实际展示了商品，品牌的商品曝光计数仍为 0。当前还不能用这批数据计算曝光转化、弃购人数、个人偏好或真实销售额。

[第一批开卡、清单与 Quikr](p0a-action-coverage.md) · [按动作筛选 CSV](p0a-surface-coverage.csv) · [点击和业务主键](p0a-demo-segments.json) · [Brand Hub 真实页面](p0a-demo-readback.json)

## 三张卡与两个品牌

|环境|消费者实际看见什么|对应库证据|
|---|---|---|
|品牌 1，SHARED-LOCAL，原试卡|首页显示默认图、Explore 不可用，精选商品为空。社区仍能看到 Vanilla notes 及关联商品 Fixture vanilla。券包有 17 积分、0 券、0 个可领取优惠；食谱列表空。|商品表有两行，DTC 精选配置和手工精选项均为 0。另一件 First store item 可以按 ID 读到，缺少可用店铺目的地。品牌商品列表显示 First store item；Fixture vanilla 有 Shopify GID，缺少匹配店铺的 quikr_source。食谱有一条已启用的渠道关系和一项食材，品牌自有食谱的 customer_id 却为空，品牌和消费者的正式 RPC 各返回 0。券目录也是 0。|
|品牌 9017，DEMO-P0A-QA，工程卡|Vanilla launch Banner、香草和可可两款商品、一篇帖子、一份食谱。Earn points 有一张 4 分解锁的券。点 Get coupon 后才显示问卷任务。已领券之后，券转到 My coupons，首页出现 Use Coupons。|两款展示商品来自已选合集 Pantry picks；两行商品各有自己的商品 ID。食谱主表和渠道表同属 9017，发布及消费读取均为 1。品牌页面能读到两件商品、一份已发布食谱、一个活动及一张券。|
|品牌 9017，DEMO-P0A-TRY，自测卡|共享同一套品牌供给。试卡前有领取机会，尚无已发到这张卡的钱包券；问卷、积分、清单由自己的操作产生。|两张卡的登记磁贴分别为 99017、99018。对账时六种正向筛选在 TRY 上全部是 0。未预填行为。|

[复读浏览器页面和正式 API 的脚本](p0a-surface-readback.cjs) 默认读取原卡；参数 `--demo` 读取演示工程卡，除本机品牌登录外拦截写请求。

原卡的商品、优惠券和食谱缺失各有独立原因。修复演示数据时保留了原品牌和原食谱的所有权检查。[原库](p0a-surface-db.json) · [原卡与后台](p0a-surface-readback.json) · [原卡商品明细](p0a-surface-detail.json)

## 你可以怎样亲自试

1. 在已留在桌面的 **HOMMIO 本机试卡** Chrome 窗口点「打开我的演示卡」。关掉窗口后可运行同目录的 [打开离线试卡.command](打开离线试卡.command)。也可以从仓库根目录执行 `node docs/intelligence/2026-12-17/p0a-demo-browser.cjs --try`。这个窗口把演示图片、Shopify 规格留在本机，所有 HOMMIO API 请求仍发给 5173 → 4180。普通浏览器可直接打开 [试卡链接](http://127.0.0.1:5173/p/DEMO-P0A-TRY) 验证目录、清单、社区、问卷和领券；演示图片及可交互的商店规格需要离线窗口。
2. 首页点 Explore vanilla，看商品详情；加购、把数量改为 2、打开购物车。另一标签页不会因此获得一个真实购物车事件。去购物清单 → Recipes → Vanilla overnight oats → Add ingredients to list，加两项后返回食谱可见 2 of 2。
3. 进 Coupons → Earn points → Pantry 10% voucher 的 Get coupon → Pick a pantry flavor。选口味并提交；获得 4 分后领取，再回 My coupons 查看。品牌可用演示账号登录 [后台 Analytics](http://127.0.0.1:4180/brand/analytics)、[问卷](http://127.0.0.1:4180/brand/resources/surveys)、[券](http://127.0.0.1:4180/brand/resources/rewards) 看变化。演示品牌凭据只存在本机 manual-card 运行目录的 demo-p0a-login.json。原品牌账号只可查看自己的品牌。
4. 比较 TRY 与 QA 时按 SN 去重，按时间窗定位本次动作。人手复试会改变之后的实时读数，保存的验收文件带有时间戳。

## 如何取得证据

本机正式 API、DTC、时区 Asia/Shanghai；品牌 Analytics 页使用自己的报表时区。本轮用两份展示配置新建独立品牌、库存、合集、已发布 Banner、已启用食谱及帖子、问卷、券门槛和库存码。登记用 order 只是卡片批次的业务前置；没有创建消费者购买订单。正式页面收到的供给来自 Postgres。浏览器只为外部图片及外部商品规格提供静态演示素材，未模拟 HOMMIO API。测试切断商家、营销平台网络，优惠码仅供本机演示。[基础数据](p0a-demo-catalog.sql) · [展示及跟踪配置](p0a-demo-presentation.sql) · [浏览器操作](p0a-demo-browser.cjs)

先保存工程卡零事件、零答案、零已领券、零清单食材写入的起点，再用正常按钮操作。曝光与活动收件、库存码与发放、答卷与积分采用不同的计数单位。原始起点的 FC 查询曾用 dtc 过滤发放来源，修正后末态按品牌、磁贴、发放来源 magnet 及 DTC 券目录核实。配置脚本没有写发放记录。第一次浏览器脚本误把 CTA 的可访问名称当成仅有文案，离线规格的初始化也需要等待商品 iframe。修正后独立补验，早先发生的真实开卡和点击保留在总数中。5 次香草推荐点击包含这些验收重试，均来自同一张 QA 卡。[前态](p0a-demo-before.json) · [首次试验](p0a-demo-actions.json) · [商品与购物车复验](p0a-demo-store.json) · [最终快照](p0a-demo-after.json)

## 动作覆盖、归属与可用分群

以下“品牌”指已登录的正式 Brand Hub 读数。SQL 能查到但页面没有证明的字段单列。各行的品牌和渠道均须先确定；本次未绑定 Shopify，所有持久化动作的主体上限均为卡。浏览器购物车的上限是该卡的当前标签页会话。相关活动的可达卡数包括 QA 与 TRY；只有 QA 完成验收操作。

|入口与动作|状态和本机入库|归属上限|品牌后台实际读回|可支持的 P0-B 卡群或限制|
|---|---|---|---|---|
|For You · 活动匹配、商品入选|已配置。hommio_campaign、hommio_content_block、hommio_dtc_collection_settings、hommio_product。1 个已发布活动和 2 件入选商品|品牌＋渠道；资格可匹配卡|Banner 页 Matched Magnet 2，商品页 2，精选页 Pantry picks；隔离模式下实时 Shopify 合集刷新不可用|可统计有机会看到的卡，两张卡均符合|
|For You · Banner 真正可见、轮播切换|部分。QA 浏览器解码首图；未找到记录这次可见的 Banner／创意版本事件|单次渲染；库中无可见主体|后台只有匹配数，无法逐卡还原曝光|无法建立“看过该 Banner、未点”|
|For You · 商品进入可视区|未采本入口真实曝光。浏览器显示两件商品，hommio_event.product_impression 实测 0|单次渲染|Product impressions 0|缺少曝光分母；零曝光记录保留未知|
|For You · 点 Banner 内商品|部分。hommio_event.recommendation_click 记录 SN、product_id、时间；工程卡共 5 次香草点击，浏览器可证 Banner 源，事件缺 campaign、placement 和创意版本|卡＋商品|Analytics 香草 5 次推荐点击|近 30 天点过香草商品的卡；历史 Banner 专属点击群无法可靠复算|
|For You · 点商品列表|部分。可可列表点击 1 次，写同名事件及可可商品 ID|卡＋商品|可可 1 次推荐点击；推荐点击合计 6|点可可的卡；同一商品若同时有两处入口，其点击来源混合|
|商品 · 打开详情、切换规格|部分。已按商品 ID 打开详情；详情及购物车可能 POST purchase-intent。未绑定卡 HTTP 200，hommio_purchase_intent 无行。没有可核对的详情可见或规格切换事件|本次只能据入口点击归卡|没有验到逐次浏览或规格历史|可用入口点击；详情停留、规格喜好缺事实|
|购物车 · 加入、改量、移除|未入库。实际点加购、加一、减一、移除，规格 901711 的 sessionStorage 数量依次 1、2、1、空；未找到服务端购物车动作表或相应事件|卡＋当前标签页|后台无上述数量与动作|无法建加购、重复加购、移出、弃购群|
|购物车 · 去结账|部分。真实按钮打开数量为 2 的结账目标，外部访问已隔离；准备链接可能申请 purchase-intent，没有持久化 checkout_started|标签页|无购物车发起结账的独立读数|无法计算弃购率或结账成功率|
|商品 · Buy now、外跳、成交|部分。真实 Buy now 写 hommio_event.purchase_cta_click 和 outbound_jump。站外目的地未交付，订单及核销无正样本|卡＋商品；订单主体待可信回执|DTC jump 2，含社区商品外跳和 Buy now；购买 CTA 库内 1|可建点过购买按钮的卡；付款、退款、复购需订单／退款证据|
|社区 · 看帖子、平台筛选、搜索、打开原帖|部分。hommio_community_post 及可见视图提供帖子；实际点 Instagram 过滤。此路径没有持久化已看／筛选事件；搜索和外部原帖到达无本轮正样本|供给到品牌；浏览缺逐卡证据|Published & visible content 1；内容曝光和内容点击显示 Awaiting data source|不能把发布、返回或无点击当阅读或无兴趣|
|社区 · 收藏与取消|部分。hommio_community_save 主体为品牌、SN、post_id。实测当前行数 1→0→1；三次读取专属收藏事件都是 0|卡＋帖子当前状态|已登录 Analytics 显示帖子；本轮未见逐卡收藏历史|可建“当前收藏”，无法从末态还原曾收藏又取消|
|社区 · 点帖子关联商品|已采。hommio_event.community_product_click 带 post_id/product_id；此样本另有 outbound_jump，共一次实际社区商品动作|卡＋帖子＋商品|Product Clicks 1，帖子行显示 1|近 30 天从这篇帖子点进商品的卡；两个事件不可相加作两次消费者点击|
|食谱 · 列表、打开、阅读五秒、调份数|部分。目录 hommio_recipe、hommio_recipe_channel、hommio_recipe_ingredient。工程卡真实停留超过 6 秒，/recipe-read 返回 200，hommio_recipe_read_attempt 和 complete_recipe 均 0；缺 complete_recipe 全局动作定义和品牌发布规则。计时票据在合格成功后本来也会删除|目录到品牌；库内无此卡阅读完成证据|品牌食谱页 Published 1|不能按该样本筛“读完食谱”；部分浏览或份数调整没有独立事实|
|食谱 · 把选中食材加入清单|已采。hommio_list_operation 有 1 个批次、2 个子操作；hommio_list_item 两行 kitchen.sources 含 recipe 与 slot|卡＋食谱＋条目|消费者返回食谱列见 2 of 2；后台食谱页显示发布状态，本次无逐食材操作者页面|当前还待购这份食谱食材的卡；2 项食材只对应同一次提交|
|问卷 · 有资格、看到邀请、开始、跳过、退出|部分。hommio_survey、hommio_survey_question 定义；问卷在解锁弹层出现。未取得邀请曝光、作答草稿、退出事件|活动资格与卡；未提交不形成答案|品牌列表 Active、1 题、已提交磁贴 1|合资格卡可另算；仅看未填、中途放弃目前缺依据|
|问卷 · 正式提交口味|已采。hommio_survey_response 1 行（Vanilla），hommio_event.complete_survey 1，submission_id 可连接，hommio_point_ledger +4。当前为普通积分问卷，hommio_campaign_survey_completion 为 0|卡＋问卷＋提交；无已验证个人|Analytics 提交 1，问卷页提交磁贴 1；答案值经数据库核对|近 30 天在该题选择香草的卡；只能作当次声明，不能直接推断长期习惯|
|券包 · 有券可解锁、看到/点开机会|部分。hommio_coupon、hommio_coupon_unlock、fc_coupon_campaign、fc_coupon_code 提供资格及库存。0 分时券在 Earn points 的锁定列表，My coupons 为 0。没有验到逐卡已见机会事件|条件到品牌与卡；曝光未知|后台券目录 1，门槛 4 分|可核当前资格；无法建曾见券未领群|
|券包 · 领券、持有|已采。hommio_event.claim_coupon 1，fc_coupon_assignment 1 行关联 magnet_id=99017；对应 fc_coupon_code 由可用变为分配。问卷后 4 分，领券后页面仍显示 4 分|卡＋权益；本次无外部消费者身份|品牌 Issued / Used 为 1 / 0，消费者 My coupons 为 1|已发该券、截至快照本库尚无核销记录的卡；统计发放以 assignment 去重|
|券包 · 复制、使用、核销、撤销|待验。查看演示码已有 UI 正例；没有把复制、离站、钱包的 Ready to use 当核销。fc_coupon_redemption 本次 0；无可信外部核销、冲正流|无本次核销主体|Used 0|可描述本地核销状态；真实使用、未购买、核销后复购均不能判定|

同一事件名下有一条含商品 ID 的点击，只能证明点击了该商品。确定最后购买还需要独立证据。品牌报表以香草商品显示的 40% 是本次 2 个外跳对 5 次推荐点击的比值，外跳路径含社区。它不能当作 Banner 转化率。[品牌页面与接口](p0a-demo-readback.json) · [购物车本地复验](p0a-demo-store.json) · [收藏三次读数](p0a-demo-bookmark.json) · [食谱规则只读核对](p0a-demo-recipe-rule.sql)

## 从真实日志走到下游

```mermaid
flowchart LR
  C[品牌目录与展示配置] --> UI[登记卡页面]
  UI --> E[点击 / 提交 / 领券]
  E --> RAW[hommio_event]
  E --> BIZ[答卷 / 购物清单 / 收藏 / FC发放]
  RAW --> A[Brand Hub Analytics]
  BIZ --> H[品牌问卷与券页面]
  RAW --> SQL[按品牌、渠道、卡和时间窗查询]
  BIZ --> SQL
  SQL --> POP[可复算的卡群]
  UI --> CART[购物车 sessionStorage]
```

19:56 的只读快照按品牌、DTC、登记卡复算。点击和问卷用近 30 天窗口，收藏和清单用当前状态，券查截至当时的累计发放。QA 满足六项：点过香草商品（5 次），从香草帖子点商品（1 次），仍收藏该帖（1），该食谱仍有待购食材（2 项），问卷选择香草（1 次），领过该券（1）。TRY 六项皆为 0。这个结果是 **1 张可命中的卡**，不能当作六个消费者。点击次数包含验收重试。两个 SN 都没有有效的个人绑定证据。hi.fact 在这个品牌为 0，尚未验证自动写入标准事实、创建 P0-B 成员、退组或持续刷新。[逐条事件 ID 与分群读数](p0a-demo-segments.json) · [只读 SQL](p0a-demo-segments.sql)

例如答卷提交 79baf1ad-9bbf-4a40-88ec-475b0b153bf8 可关联完成事件 dc81cde6-803c-4363-9ea9-0f3d24b46fda；领取事件 b7442d73-a9b4-4948-9b3e-c4432ae7a902 与发放记录 7a91764f-7818-4f0d-90dd-0cfd42208369 可按同一张卡与券活动核对，本轮没有通用的领券 event_id → assignment_id 外键。消费者维度和个人长期画像继续延后。

## 第一阶段补采顺序与验收

|优先级|要补的动作与字段|验收与下游意义|
|---|---|---|
|1 · 每项动作的共同依据|统一 event_id／客户端操作 ID、发生与接收时间、品牌／店铺／渠道、SN、会话、来源环境、可用绑定和用途依据。把演示与正式数据隔离；绑定按动作时点判断。|同一次请求重放不多算；同卡换人不把旧行为转给新人。可按品牌对账源业务键与事件收据，按授权产生个人或卡两种粒度。|
|1 · 机会、真实曝光、点击来源|记录 decision / request、placement、Banner／创意／商品／帖子／券／问卷版本、可见阈值与时长、位置、点击。保留一项有资格却未投递的原因。|同页指定同一商品的两个入口，各点一次能分别归因；后台加载与预取不增加曝光；没有展示分母的历史窗口标未知。|
|1 · 购物车与结账|add/remove/set_quantity 的尝试及成功、失败／未知，变更前后数量、SKU／variant、cart_id、行和操作 ID；购物车 checkout_started 和 Buy now 分开。接可信订单、退款、核销回执时保留原键及状态时间。|加一、改二、减一、删除四次均可逐笔查；请求重放只加一次；跳出未付款仍只记结账发起。支持可解释的加购群与漏斗。|
|1 · 权益和问卷的结果关联|保留邀请、打开、正式提交／撤回或更正的版本，领券尝试、拒绝原因、发放 ID、渠道来源、核销及冲正。回答值与积分、分配和核销分别存证。|中途离开不增加提交数；同一次发券重试只产生一次业务效果，品牌目录的 1/0 与查询一致；无回调时保持核销未知。|
|2 · 社区和食谱历史|帖子可见、搜索／筛选、收藏／撤销、阅读开始和合格时长；把普通阅读与奖励资格拆开计量，保留配方／份数、所选食材及 batch_id。|关闭积分仍能记录获准的合格阅读；收藏撤销可回放到任一时点。两项食材为一次提交，删掉清单条目后仍能解释来源。|
|2 · 接续开卡、清单和 Quikr|和首批表共用身份、时间窗与去重规则，补入口、原始表达／原音留档、实际回答、候选曝光和解决反馈；保存失败、跳过、采集未覆盖状态。|按一次开卡会话串起已采动作，原音对象与查询权限独立核验。P0-B 可以解释入群、退群和未知；P1 的效果判断另行验证。|

下轮开发可从**展示与点击来源、购物车、统一事件收据**进场。保留本次样本作为回归对照，在同一张 QA 卡上对账应用提交、业务库、品牌报表及下游事实。迁往托管 Supabase 时重新验证配置、真实店铺素材／规格、有效身份、RLS、去重、可信订单与券核销；演示卡、认证账号、优惠码和行为样本均留在隔离环境。

2026-12-19 食谱阅读更新。H06b 食谱在关闭奖励时已由两端验收。工程卡累计 4 次可见开始、2 次达到五秒、0 笔食谱积分。开启奖励的隔离事务读到 1 次奖励、3 分，重复请求未多发。 [新版读回与旧食材批次](p0a-recipe-read.md)

2026-12-19 食谱清单更新。H04/H06b 同卡两设备，一批加入两人份食谱两项食材，另一台删除香草。品牌保留两条加入依据，当前燕麦待购、香草已移除；旧重投没有重新加入。 [来源、权限及恢复](p0a-recipe-list.md)
