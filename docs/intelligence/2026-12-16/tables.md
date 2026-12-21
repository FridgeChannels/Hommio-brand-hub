# 逐表核对与处置索引

同名对象按交接地图的功能顺序排列。职责沿用交接包经当前结构与调用交叉核对。独立与待核对象只保留边界，不证明现行使用。字段、权限、依赖和源码坐标见 [表明细](tables.csv) 与 [RPC 索引](rpc.csv)。


## 品牌、登记与身份

|对象|职责与影响|本次决定|边界|
|---|---|---|---|
|hommio_card|登记卡主记录，SN 关联品牌、箱与实物磁贴。正式入口、清单、受众、积分|直接复用|SN 表示共享入口。个人证据另作关联，不改卡的基数|
|hommio_card_import|批量录入序列号和来源。导入、批量受众范围|直接复用|与实物关联、渠道及登记视图对账，未登记的不能投放|
|hommio_box|品牌订单下的装箱记录。订单履约和按箱圈选|直接复用|箱只决定投放范围，不能解释家庭关系|
|hommio_order_channel|品牌订单与 DTC / Amazon 渠道。卡上下文和渠道过滤|直接复用|渠道由服务端解析，不接收浏览器声明|
|hommio_order_design|订单双面设计稿和锁定时间。品牌订单设计|独立保留；逐表收权|不采入个人画像，核对读权限|
|hommio_sn_registered|已登记 SN、渠道、箱和创建时刻的视图。单卡画像计算分母|直接复用|视图要求 magnet_id 与导入名单同时成立。本次 3031，不能用 card 3067 行作分母。|
|hommio_brand_readonly_member|品牌只读成员到工作区的映射。登录、只读视角和写入限制|调整服务／RPC，表不扩列|保留只读限制，新增画像详情、导出、投放等按动作授权|
|hommio_brand_setting|品牌级外观和默认设置。设置、消费者首屏外观|调整服务／RPC，表不扩列|外观配置不能代替用户授权|
|hommio_channel_content|渠道独立的店铺域及来源。Storefront 访问和出站解析|调整服务／RPC，表不扩列|个人身份只接受同店有效凭据|
|hommio_device_oauth|按卡及浏览器发起登录的短期状态。Shopify 顾客登录回跳|独立保留|一次性授权状态不作持久身份|
|hommio_device_session|卡、浏览器会话和 Shopify 顾客映射。当前登录、个人分群与权益|新增可空列＋调整读写|可空随机绑定指针，匿名上下文独立，过期/退出即查失效，绝不复制 token_hash。|
|hommio_integration|提供方连接、店铺、凭据引用和 Toki 状态。设置、会员与积分|调整服务／RPC，表不扩列|PK 品牌+provider，需能力记录分离授权状态和数据新鲜度，Toki 不扩字段猜 API。|
|hommio_shopify_privacy_request|接收 Shopify 隐私请求的处理记录。数据导出与删除流程|调整服务／RPC，表不扩列|将新证据、推断、模型样本及回传副本纳入删除，不作同意凭证|
|hommio_tracking|各渠道跳转参数。全站商务出站|调整服务／RPC，表不扩列；逐表收权|保持 Shopify UTM 和 Amazon attribution，另建决策关联|

## 商品与渠道

|对象|职责与影响|本次决定|边界|
|---|---|---|---|
|hommio_product|品牌渠道商品、来源字段、标签、分类、SKU、包装。Products、商品栏、Quikr、清单|新增可空列＋调整读写|保留 UUID 和三列 FK。分阶段切来源唯一键，DTC GID 无店前缀，Amazon SP-API 含市场+卖家。歧义禁用。|
|hommio_product_list|渠道精选列表及选取规则。For You 商品栏|调整服务／RPC，表不扩列|保留原配置，推荐时记录策略版本|
|hommio_product_list_item|精选列表中商品与位置。曝光校验、商品栏排序|调整服务／RPC，表不扩列|配置位置不等于当次看到的位置。实际位置写曝光上下文|
|hommio_dtc_collection_exclusion|店铺被排除集合。DTC 商品筛选|调整服务／RPC，表不扩列|新候选遵守既有排除|
|hommio_dtc_collection_settings|店铺集合规则和修订号。商品集合配置|调整服务／RPC，表不扩列|在决策引用规则版本|
|hommio_dtc_featured_candidates|精选候选视图。DTC 商品备选和商品栏|调整服务／RPC，表不扩列|仅提供候选，不证明已展示|
|hommio_shopify_catalog_sync|单店同步任务租期、时间及增删改量。商品刷新与同步状态|调整服务／RPC，表不扩列|增加字段完整性、同步范围和过期监控|
|hommio_amazon_catalog_sync|卖家与市场维度的同步起点。Amazon 商品目录同步|独立保留|无记录不推断无商品，需单独核验接入来源|
|hommio_store_promotion|渠道内促销及跳转目标。活动内容、促销入口|直接复用；逐表收权|品牌已批准促销才能引用|

## 活动、受众和统计

|对象|职责与影响|本次决定|边界|
|---|---|---|---|
|hommio_campaign|品牌本地活动、排期、优先级、草稿与分组。Banner、页面及受众选择|调整服务／RPC，表不扩列|沿用 sn_groups 及版本。仅关联决策版本，勿改线上排序或在 magnet_brand_param 写内容。|
|hommio_campaign_banner_asset|活动图片、替代文本、商品引用。Banner 素材与预览|直接复用|曝光标注实际素材与版本|
|hommio_content_block|归属活动或对象的多种内容和顺序。内容排列与发布|直接复用|记录展示版本，不能当作曝光事实|
|hommio_audience_rule|内容对象的受众条件与卡过滤。旧规则、问卷、活动|直接复用|核对新版 sn_groups 与旧规则优先级，避免双算|
|hommio_dimension_def|维度定义、适用渠道、粒度、依赖。维度库、配置可用性|调整服务／RPC，表不扩列|补来源、主体、时效、可用用途，避免再造重复字段目录|
|hommio_dimension_value|按品牌与 SN 维护的当前值。兼容清单食材条件|独立保留|现有值只是当前食材集合，不承接有时效的多主体历史|
|hommio_sn_dimension|卡受众筛选字段及选项说明。受众编辑器、验证函数|调整服务／RPC，表不扩列|保留全局 15 键与位置，不向其插入品牌私有键。|
|hommio_banner_audience_request|按品牌和渠道排队刷新快照。受众估算任务|直接复用|补刷新失败和积压监控|
|hommio_banner_audience_set|按快照、值和分块存放成员集合。后台快速估算|调整服务／RPC，表不扩列|仅供估算，不能用于发券或训练真值|
|hommio_banner_audience_snapshot|估算时刻、卡数、已观测值与个人就绪状态。后台触达范围|调整服务／RPC，表不扩列|标记数据截止、模拟来源和规则版本，修复时区后重算|
|hommio_demo_banner_card_tag|指定演示卡的受众标签。特定演示场景的 Banner 估算|演示或历史隔离|本次 300 行。只许演示预览，不能进入正式证据、估算或训练。|
|hommio_event|卡事件、时间、名称和 JSON 参数。报表、积分、画像特征|调整服务／RPC，表不扩列|原 UUID、3 个触发器不动。新增观察独立收件，避免触发积分。旧通道按提交生成去重投影。|
|hommio_metric_def|可展示指标及统计依据。Dashboard 指标目录|调整服务／RPC，表不扩列；逐表收权|将估算与核验事实分组，展示覆盖和分母|
|hommio_dashboard_layout|看板指标显示顺序。Dashboard 布局|独立保留；逐表收权|只决定排版，不存指标事实|
|hommio_attribution_report|按渠道、时间和来源导入订单及收入汇总。归因报表|调整服务／RPC，表不扩列；逐表收权|现有记录全是样例。即使真实汇总也不能认定某人已购|
|hommio_preview_log|后台预览动作、结果及管理端会话。预览排查|演示或历史隔离|此 session_id 不能充当消费者身份|

## 购物清单、菜谱和内容

|对象|职责与影响|本次决定|边界|
|---|---|---|---|
|hommio_list_item|单卡共享的当前条目、勾选、修订与食材信息。清单、受众、推荐、菜谱|校验存量约束＋调整写入|116 项零孤儿但 FK NOT VALID。改名触发器清 kitchen，按最终态重算两端概念。|
|hommio_list_operation|操作 UUID 与原请求，兼有批次及子操作。幂等、冲突重试|调整服务／RPC，表不扩列|233 条含父批次，保留原请求。新增变化引用只取生效子项，避免重复发奖。|
|hommio_pairing|食材名称与菜谱对应。清单菜谱匹配|直接复用；逐表收权|不充当某消费者已接受搭配的证据|
|hommio_recipe|品牌食谱内容。Recipes 详情|直接复用；逐表收权|阅读事件关联食谱与版本|
|hommio_recipe_channel|食谱渠道开关与餐次分类。菜谱展示、兴趣推断|直接复用|核对有分类的有效完成阅读覆盖|
|hommio_recipe_ingredient|食材名称、用量、别名和顺序。菜谱加清单、匹配别名|直接复用|有歧义不强行映射 SKU|
|hommio_recipe_product_pairing|品牌渠道的食材与商品推荐关系。搭配卡、商品跳转|直接复用|补展示、接受、撤销的事件链|
|hommio_recipe_read_attempt|DTC 菜谱阅读计时凭据。完成阅读及相关奖励|独立保留|短期验证记录不作阅读历史。分开记录展示和实际完成|
|hommio_quikr_document|现行渠道说明及可检索条目。Quikr 候选与路由|调整服务／RPC，表不扩列；逐表收权|保存查询所用目录版本，不能用文档替代问答历史|
|hommio_quikr_link|快捷项、服务目的地及关键词。快捷导航、支持、订阅入口|直接复用；逐表收权|新增快捷点击、路由结果和任务反馈，不记录私密 URL 参数|
|hommio_community_setting|内容来源、发现规则、开关。Community 设置|独立保留|内容配置与消费者偏好分开|
|hommio_community_discovery_run|内容发现任务及执行状态。内容采集后台任务|独立保留|不要记作消费者浏览|
|hommio_community_post|帖子、评价、主题及可关联商品。Community 内容|直接复用|用于还原曝光上下文，关联发布时间和内容版本|
|hommio_community_save|按卡保存某帖的当前状态。收藏与内容偏好|调整服务／RPC，表不扩列|提交回执驱动增删。取消后旧收藏立即退出，未见取消不补历史。|
|hommio_visible_community_post|按品牌和渠道可见的内容视图。消费端、兴趣统计|直接复用|历史分析记录当时的分类，避免现有下架影响历史解释|

## 问卷、券、积分和支付

|对象|职责与影响|本次决定|边界|
|---|---|---|---|
|hommio_survey|问卷、规则、排期和修订。问卷配置、正式投放|直接复用|保留版本，明确目的与谁在回答|
|hommio_survey_question|题目、类型、选项和受众映射。问卷编辑及属性生成|调整服务／RPC，表不扩列|加稳定选项标识与版本化映射、主体、撤销及有效期|
|hommio_survey_response|按题保存答案，按 submission_id 关联一份答卷。答卷、分群和发奖|调整服务／RPC，表不扩列|经 survey_id 与 question_id 联合反查，本次题卷错配 0。9 行在未映射题，不回推。|
|hommio_campaign_survey_completion|活动交卷与券奖励分配的对应。交卷发券|独立保留|不能用作全部问卷或全部完成事件|
|hommio_coupon|渠道券与活动、时间和启用状态。钱包和领券入口|调整服务／RPC，表不扩列|补有效机会曝光，资格仍实时判断|
|hommio_coupon_asin|优惠与适用 ASIN。商品适用范围|独立保留；逐表收权|不据此扩展 Amazon 的消费者入口|
|hommio_coupon_unlock|领取所需条件及积分。解锁与资格|直接复用；逐表收权|不能用预测替代资格|
|hommio_shopify_coupon_display|品牌对 Shopify 券的显示配置。钱包及营销展示|直接复用|展示配置不等于发放|
|hommio_action_def|允许的积分动作字典。积分规则及任务|独立保留；逐表收权|不能当可采全集。未奖励不等于未发生|
|hommio_action_report|上报的活动完成记录。任务及积分报表|调整服务／RPC，表不扩列；逐表收权|同主事件对账，防止重复统计|
|hommio_action_tier_reward|按会员级别指定奖励。奖励规则|独立保留；逐表收权|等级必须来自核验|
|hommio_brand_action|品牌启用的奖励动作、上限和发布时间。清单、积分、奖励|独立保留|采集基础行为不能依赖该动作是否奖励|
|hommio_point_ledger|按操作记录积分进出。钱包、奖励及冲销|直接复用|仅作为奖励事实，不作完整行为历史|
|hommio_points_provider|品牌指定的积分提供方。钱包与分支路由|直接复用|比较自有与 Toki 两种路径采集一致性|
|hommio_purchase_delivery|按店铺记录付款和更新通知就绪。支付积分开关|独立保留|不能凭该表重建逐单交易|
|hommio_purchase_intent|结账关联、订单、积分及逆向处理。支付奖励链路|独立保留|不能当 Quikr 意图或品牌订单全量。交易结果另作核验证据|

## 外部受众与忠诚度

|对象|职责与影响|本次决定|边界|
|---|---|---|---|
|hommio_klaviyo_card_binding|同卡顾客与商店绑定的哈希引用。后台估算、退出与换绑|独立保留|不能取代当前有效会话|
|hommio_klaviyo_directory_snapshot|同账号同店目录快照。编辑器显示可选人群|调整服务／RPC，表不扩列|每品牌一行不够多店。826 可选 17，选定分群另存版本和就绪边界。|
|hommio_klaviyo_member_cache|按顾客、授权和店铺缓存成员关系。DTC 个人内容匹配|调整服务／RPC，表不扩列|五分钟缓存只代表短期确认。过期、已知空、缺权限须区分|
|hommio_toki_action_once|动作去重记录。Toki 奖励防重|独立保留|不作完整活动历史|
|hommio_toki_activity_event|发放任务、规则快照和回执。忠诚度奖励统计|直接复用|区分计划、失败和已确认到账|
|hommio_toki_activity_rule|品牌和店铺活动规则及同步状态。Toki 任务映射|直接复用|同步失败不可作为有效权益|
|hommio_toki_catalog|店铺兑换目录与钱包状态。兑换选项|直接复用|不等于个人可兑换余额|
|hommio_toki_membership|按店铺同步的等级和权益目录。等级目录与编辑器|调整服务／RPC，表不扩列|与个人等级观测分开|
|hommio_toki_oauth|授权发起、刷新与结果。Toki 连接生命周期|独立保留|不充当消费者画像用途许可|
|hommio_toki_recipe_attempt|会员阅读计时校验。菜谱奖励|独立保留|不作为个人兴趣历史|
|hommio_toki_tier|历史等级名称。兼容会员配置|待核，不接入|空表，先核对当前调用方，不另起等级来源|
|hommio_toki_tier_observation|核验过的顾客等级及观测时间。Banner 个人估算|直接复用|不授予实时权益，记录过期状态|

## 品牌与授权依赖

|对象|职责与影响|本次决定|边界|
|---|---|---|---|
|customer|品牌账号、登录归属及状态。后台鉴权、工作区|直接复用|该表 ID 指品牌。禁止把共享配置账号映射应用到消费者明细|
|customer_shopify_config|按品牌保存店铺、授权范围、状态、顾客登录配置引用。Shopify 授权、商品、身份|调整服务／RPC，表不扩列|PK customer_id 且域名唯一。单店兼容投影，新增按来源授权和店铺路由，多店前改所有 maybeSingle。|
|customer_klaviyo_config|账号、授权范围、同步状态、店铺及刷新引用。Klaviyo OAuth 与目录同步|调整服务／RPC，表不扩列|PK customer_id。分离店铺、账号和凭据代次，不沿用历史品牌账号跨店取值。|
|magnet|实体磁贴基础对象。SN、领券、正式登记|直接复用|只用于物理入口映射|
|magnet_brand_param|品牌展示资源及兼容配置。品牌外观|独立保留|不在这里新增人群或活动|
|order|品牌下单的实体卡订单。订单、箱、卡|独立保留|数量不是消费者购买商品的数量|
|order_item|品牌订单行与磁贴项。实体卡订单|独立保留|不作品牌的 Shopify 订单行|
|shopify_products|另一路商品与 variant 对照。共享库的潜在商品来源|待核，不接入|先审品牌主键及同步来源，不自动拼入正式卡|
|order_terms_acceptance|品牌订单签署证据。订单条款|独立保留|不能替代消费者个性化和训练用途记录|
|legal_document|文档路径及正文。法律文本目录|待核，不接入|本次仅核结构与数量，未审条款|
|policy_bundle|策略配置及启用版本。独立策略对象|待核，不接入|未见可直接用于本功能的授权|
|event_log|FC 事件含磁贴和 FC 用户引用。历史活动数据|待核，不接入|不能把历史行为自动套给新卡访问者|
|user_action_log|另一套用户动作、设备和磁贴日志。历史或其他服务|隔离|未证实当前正式卡在写。不得从 IP 拼个人身份|
|user_chat_log|问答历史对象。历史或其他服务|隔离|没有证据表明新版 Quikr 写此表|

## Klaviyo 与早期 FC 数据

|对象|职责与影响|本次决定|边界|
|---|---|---|---|
|klaviyo_event|FC 用户的外部指标事件。旧同步与历史分析|待核，不接入|按外部账户、商家、可用时间复核|
|klaviyo_metric|外部指标目录。识别事件类型|待核，不接入|确认来源平台和统计窗口|
|klaviyo_profile|FC 用户到 Klaviyo 档案映射。历史身份与扩展属性|待核，不接入|不可直接与 SN 合并|
|klaviyo_profile_predictive|历史 CLV、流失与预计下单结果。外部预测字段候选|待核，不接入|检查与现有品牌交集、时效、用途|
|klaviyo_profile_segment|FC 用户的历史分群关系。旧分群读写|待核，不接入|不替代新卡会话实时验证|
|klaviyo_segment|全库外部分群目录及定义。历史分群和兼容路径|待核，不接入|有卡品牌关联记录中定义非空为零，不能沿用全库覆盖率|
|klaviyo_sync_cursor|按品牌、实体的历史同步游标。增量任务|待核，不接入|确认任务所有者，不作即时可用的证据|
|klaviyo_sync_run|按实体记录的同步批次及统计。历史同步排障|待核，不接入|与当前目录租期任务区分|
|fc_user_identity|早期 FC 顾客、磁贴及平台身份关联。旧券和问卷兼容|待核，不接入|按同店、同品牌与有效身份核实，token 不进入分析|
|fc_user_klaviyo_status|历史生命周期、下单状态及预计下单。FC 用户摘要|待核，不接入|先验证来源与新鲜度|
|fc_user_prediction|FC 自有下单预测。历史模型结果|待核，不接入|无数据，不是当前模型|
|fc_segment|早期受众主记录及外部 ID。独立圈人系统|待核，不接入|先查实际调用及主体语义再决定迁移|
|fc_segment_version|受众规则、排除、审批版本。受众历史|待核，不接入|可参考规则哈希，不能假定新版编辑器直接读|
|fc_segment_member|特定版本的成员、证据及可达性。早期成员快照|待核，不接入|先证明确切 user_key 粒度|
|fc_segment_member_event|人群变动与原因。进出历史|待核，不接入|可借鉴，未证明工作流生效|
|fc_segment_lineage|分群来源和派生关系。分群溯源|待核，不接入|不跨租户继承|
|fc_segment_activation|人群执行和归因窗口。历史投放|待核，不接入|不能当曝光或增量证据|
|fc_intelligence_recommendation|智能建议与当前版本。早期建议工作流|待核，不接入|不是逐次消费者推荐返回|
|fc_intelligence_recommendation_version|建议证据、模型和候选规则。分析版本|待核，不接入|需区分品牌群体建议与个人推断|
|fc_intelligence_recommendation_decision|建议审批及关联分群。早期审批|待核，不接入|不充当线上曝光和点击链|
|fc_segment_coupon_config|品牌分群优惠规则。券配置|独立保留|保留既有授权校验|
|fc_audience_campaign|早期 FC 受众活动。历史投放|待核，不接入|不与新活动自动合并|
|fc_audience_campaign_coupon|活动对券映射。FC 发券|独立保留|不等于领取|
|fc_coupon_assignment|实际券分配。钱包、领取|直接复用|区分可见、分配、领取及核销|
|fc_coupon_campaign|券活动。资格与库存|直接复用|不绕开资格|
|fc_coupon_campaign_segments|活动受众绑定。分群发券|直接复用|禁止推测 VIP 直接发券|
|fc_coupon_code|可分配券码。发券库存|独立保留|禁止将码传入行为分析|
|fc_coupon_redemption|券核销记录。核销与结果|直接复用|按真实凭据核验归属，不能推断其他订单|
|fc_order_fulfillment|实体卡订单履约。物流|独立保留|不计入 CPG 消费|
|fc_order_fulfillment_event|实体履约时间线。物流|独立保留|不作消费者事件|
|fc_order_shipment|配送批次。物流|独立保留|不作消费者补货|

## 其他直接依赖与旧模块

|对象|职责与影响|本次决定|边界|
|---|---|---|---|
|customer_coupon_settings|品牌发券配置。品牌账户及履约|独立保留|非本次画像数据源，保持独立|
|customer_packages|客户套餐和功能组合。品牌账户及履约|独立保留|非本次画像数据源，保持独立|
|finance_handoff|财务交接。品牌账户及履约|独立保留|非本次画像数据源，保持独立|
|magnet_pricing_plan|实体卡定价方案。品牌账户及履约|独立保留|非本次画像数据源，保持独立|
|payment|品牌付款。品牌账户及履约|独立保留|非本次画像数据源，保持独立|
|shipping_address|订单收货地址。品牌账户及履约|独立保留|非本次画像数据源，保持独立|
|asin_survey_campaign|ASIN 问卷配置。独立问卷路径|独立保留|先验证能否与新版答卷同口径，避免重复导入|
|asin_survey_question|ASIN 问卷题目。独立问卷路径|独立保留|先验证能否与新版答卷同口径，避免重复导入|
|asin_survey_question_option|ASIN 问卷选项。独立问卷路径|独立保留|先验证能否与新版答卷同口径，避免重复导入|
|asin_survey_response|ASIN 问卷答复。独立问卷路径|独立保留|先验证能否与新版答卷同口径，避免重复导入|
|q_survey_answer_events|旧问卷答案事件。独立问卷路径|独立保留|先验证能否与新版答卷同口径，避免重复导入|
|q_survey_campaign_segments|旧问卷和分群绑定。独立问卷路径|独立保留|先验证能否与新版答卷同口径，避免重复导入|
|q_survey_campaigns|旧问卷活动。独立问卷路径|独立保留|先验证能否与新版答卷同口径，避免重复导入|
|q_survey_events|旧问卷事件。独立问卷路径|独立保留|先验证能否与新版答卷同口径，避免重复导入|
|q_survey_impressions|旧问卷展示。独立问卷路径|独立保留|先验证能否与新版答卷同口径，避免重复导入|
|q_survey_question_options|旧问卷选项。独立问卷路径|独立保留|先验证能否与新版答卷同口径，避免重复导入|
|q_survey_questions|旧问卷题目。独立问卷路径|独立保留|先验证能否与新版答卷同口径，避免重复导入|
|q_survey_responses|旧问卷答卷。独立问卷路径|独立保留|先验证能否与新版答卷同口径，避免重复导入|
|reorder_activation_job|再购活动执行任务。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_audit_log|再购后台审计。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_brand_settings|再购品牌及 Amazon 设置。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_claim_code|再购兑换码。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_consumer_publication|再购消费者发布版本。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_data_import|外部导入批次。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_data_import_error|导入错误。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_data_source|再购数据源。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_discount|再购优惠。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_discount_import|优惠导入记录。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_discount_product|优惠与商品绑定。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_fc_batch|实体卡批次。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_fc_batch_event|实体卡批次事件。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_fc_order_state|实体卡订单状态。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_fc_unit|批次单元。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_product_allocation|批次商品分配。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_product_version|再购商品与 SKU 版本。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_selling_account|Amazon 卖家账户与站点。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_source_fact|再购外部来源事实。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_survey_product|再购问卷商品关系。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
|reorder_survey_response_context|再购问卷作答上下文。订单与再购业务|独立保留|不改动现有批次及渠道业务。按正式归属验证后才复用|
