# Klaviyo 同步数据存在哪里，怎样使用？

**2026-12-16 · H01 只读核查，供 H02-S 使用。** [回到 Roadmap](../ROADMAP.md)。本文解释现有链路和拟议阶段，未发布新功能。

## 结论和例子

一个品牌在 Klaviyo 建立“高频购买者”。HOMMIO 先知道有这个组，品牌才能在受众编辑器选它。某位使用者在同店登录且匹配唯一档案后，后台才能按本人的有效会话确认是否在组里。品牌若还想知道这个人究竟因哪几笔购买入组，就需要另外取得分群定义、对应事实和完整观察窗口。成员关系单独不能解释原因。

假设同一张卡的家人把冷萃加入清单，可以同时表达“这张卡仍有冷萃待购”和“本次登录者属于高频购买者”。这两条事实属于不同主体，不可直接写成“此人想买冷萃”。另一位使用者只继承共享清单，不继承前一位的个人会员信息。

## 现有 Brand Hub 读入与存放

品牌后台服务访问 Klaviyo。数据中心是 Supabase PostgreSQL 的 public schema。现有 DTC 读取链按品牌账号、有效 Shopify 店铺、Klaviyo 账号和授权引用核对。`customer_id` 指品牌账号，不能拿它作个人编号。

|读什么|存放与使用|
|---|---|
|授权账户与店铺|`customer_klaviyo_config` 保存授权引用、作用域、接口版本、账户资料、店铺、状态、最近及下次同步时间。网站信息用于核对商店。换授权时重置目录及成员缓存|
|Segment 目录|`hommio_klaviyo_directory_snapshot.entries` 保存当前一版的 ID、名称、启用状态和处理中标记。`klaviyo_segment` 同步维护兼容目录；本路径不写分群规则正文|
|顾客档案匹配|复用同店有效 `hommio_device_session` 及已核实邮箱，已有关联可使用 Profile ID。缺少对应档案或结果不唯一则保持未知。此路径没有把完整 Profile 属性复制到 Intelligence|
|个人所属分群|`hommio_klaviyo_member_cache` 保存品牌、授权、账号、店铺、顾客标识、邮箱摘要、Profile ID、Segment ID 列表和读取时间。它是可更新的缓存，不提供完整历史|
|卡与顾客关联|`hommio_klaviyo_card_binding` 保存卡号、店铺、顾客与邮箱摘要及会话期限等，用于后台估算关联。它按品牌和卡唯一，不能表达所有家庭成员的历史|

[同步任务](../../../src/klaviyo/segment-sync.ts)会核对店铺并分页更新目录，[目录与成员接口](../../../src/klaviyo/segments-api.ts)分别获取分群列表和单个 Profile 的分群 ID。[现有目录 SQL](../../../supabase/migrations/20261205074227_hommio_klaviyo_audience.sql)成功后排期约 15 分钟再同步。个人在线核验要求当前有效会话和 16 分钟内的目录，成员结果最多复用 5 分钟。超时不等于从表中物理删除。有效空列表与无法核实分开。

[登录回调](../../../src/api/card-account.ts)异步刷新。[当前请求的受众计算](../../../src/api/card-audience.ts)在需要时仍可能等待[服务端成员查询](../../../src/api/card-klaviyo.ts)，命中条件以 `klaviyo_segment` 传给[卡端业务](../../../src/api/consumer-cards.ts)，用于相应的首页活动、问卷或优惠筛选。部分[后台估算](../../../supabase/migrations/20261209053529_hommio_card_binding_klaviyo_sync.sql)在同店及目录合格时可参考 1 天内的成员缓存。不得把估算当作当前个人资格。非阻塞和真实性能仍须验收。

## 只读核查结果

2026-12-16 07:42:12 UTC，目标库 fridgechannel。限定已有卡且配置了授权引用的品牌。品牌 826 匹配有效店铺，目录状态 ready，最近同步为 07:31:58 UTC。目录 17 项，可选 17 项。当前授权、账号和店铺范围的个人缓存 1 条，其中 5 分钟内 0 条。兼容目录中该品牌非占位分群的非空定义 0 条。无法推断品牌的顾客数或 VIP 数。未发现 hi schema。

配置记录 `profiles:read segments:read accounts:read`，接口版本 `2026-04-15`。这只是存储的授权范围，未实时检验令牌、客户命中或外部写入。[只读计数查询](klaviyo-read-check.sql)不返回顾客明细或凭据。历史库还含 klaviyo_profile、klaviyo_profile_segment、klaviyo_event、klaviyo_profile_predictive 等对象；它们的存在不能证明新卡链路持续全量同步。

## 与官方指南的关系

原 [Project Kit](../../../../HOMMIO-Intelligence-Project-Kit.zip) 主规格附录 E 第 584 行明确引用[Klaviyo 个性化平台集成指南](https://developers.klaviyo.com/en/docs/guide_to_integrating_an_onsite_personalization_platform)。附录 B.4–B.6 涉及读取、活动参考及回传。文档是集成设计依据。当前使用官方[按档案查分群](https://developers.klaviyo.com/en/reference/get_segment_ids_for_profile)的服务端方式。未在两仓现有卡端路径找到指南介绍的浏览器匿名追踪、全组成员镜像或推荐事件写回。

|阶段|用途和存放边界|
|---|---|
|Phase 0|定义多店来源、外部个人身份历史、用途及撤销。现有目录快照按品牌一行，不能直接承担同品牌多店和历史追溯。不同账号及来源必须隔离|
|P0-A|优先按需核验个人。按许可读取品牌选定的[分群定义](https://developers.klaviyo.com/en/v2026-04-15/reference/get_segment)和必要属性。确需离线分析才[按分群分页查成员](https://developers.klaviyo.com/en/v2026-04-15/reference/get_profiles_for_segment)。候选 hi.segment 存版本，hi.membership 存个人核验。外部身份映射、批次完整性和实际读取范围仍须补设计。不能由部分结果推断退组|
|P0-B|分析可比人群，展示样本、观察覆盖、未知与差异。hi.rule、hi.evaluation 管理 HOMMIO 自建条件和判断。与外部确认结果分开|
|P1|品牌可选获准的事件与个人属性用于同步，候选 hi.delivery 追踪投递。示例包括真实推荐展示、点击、成功加购、可信订单，以及带 HOMMIO 前缀的明确偏好。成员变化采取何种出口需核验目标支持和权限。先验证自动化副作用、去重、撤权、清理和防回流。不可将共享清单或未核身份追认成个人事件|
|P2|仅对具备对应训练许可和历史覆盖的样本评估相似性及复购。预测不得修改真实分群资格|

指南中的 Lists、客户端追踪、服务端事件及 Profile 写入各有实施条件。现有连接未记录 lists:read、events:write 或 profiles:write。未验证 Campaign 内容、完整个人属性、营销事件明细或外部预测指标的读取能力。官方指南描述的浏览器身份追溯不宜直接用于多人共用的卡。
