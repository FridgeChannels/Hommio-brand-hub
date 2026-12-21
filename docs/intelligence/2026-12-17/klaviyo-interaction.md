# HOMMIO 与 Klaviyo 怎样交换数据

**从品牌到小陈。** 品牌先连接的是自己的 Klaviyo 账号。HOMMIO 可以在小陈到访前同步活动的意图、受众和素材。小陈登录同店 Shopify 后，另一路确认“这个人是谁、现在属于哪些群”。两路在 HOMMIO 本地相遇，品牌批准过的内容才可能出现在 For You。消费者后来的真实反应，由 HOMMIO 独立记录；P1 才按另行授权的字段和事件回传。

![从品牌授权、小陈绑定到品牌批准、本站展示和回传的八步时序](klaviyo-interaction.svg)

图中左侧标注“现有代码”的步骤已在两个主仓找到调用路径。P0-A/P1 为候选业务接入阶段。目标库最近一次只读核对（2026-12-17 北京时间 15:04）显示品牌 826 的 revision 为 2026-04-15，只登记 accounts:read、profiles:read、segments:read，hi 尚未安装。此次核图沿用该回执；没有重新测试商户令牌或读取真实消费者。以下 REST 路径省略主机 https://a.klaviyo.com；OAuth 授权页面使用 www.klaviyo.com。[目标库回执](banner-publication-catalog.json) · [官方站内个性化指南](https://developers.klaviyo.com/en/docs/guide_to_integrating_an_onsite_personalization_platform)

## 已实现的三步，今天读到什么

|图中步骤及触发|Klaviyo 接口 / 数据 / 权限|HOMMIO 读写的表及业务结果|
|---|---|---|
|01 品牌安装或重新连接|浏览器进入 GET /oauth/authorize；服务端 POST /oauth/token 换取或刷新凭据，GET /api/accounts 读取账号 ID、组织、网站及发送方账户信息。账号读取用 accounts:read|写 public.customer_klaviyo_config 的账号、店铺、授权引用、scopes、revision、同步状态；密钥由既有凭据服务保存。后台核对来源网站与授权 Shopify 店，换授权使旧目录/成员证据失去当前适用性。[OAuth 实现](../../../src/api/klaviyo-oauth.ts) · [账户 API](https://developers.klaviyo.com/en/v2026-04-15/reference/get_accounts)|
|02 后台周期读取目录|GET /api/segments，仅请求 name、is_active、is_processing，加资源 ID；segments:read。完整遍历 links.next|成功后更新 public.hommio_klaviyo_directory_snapshot.entries 及兼容 public.klaviyo_segment；public.customer_klaviyo_config 保存最后成功与下次调度。品牌可选择 VIP 群。当前成功后约 15 分钟再同步，读取个人关系需目录在 16 分钟内。当前目录没有把所有人或规则正文拉回来。[实际同步器](../../../src/klaviyo/segment-sync.ts) · [分群目录 API](https://developers.klaviyo.com/en/v2026-04-15/reference/get_segments)|
|03 小陈绑定同店 Shopify；登录后异步刷新，必要时卡端再核|GET /api/profiles 按已核实邮箱过滤，仅取 email 和资源 ID（profiles:read）；已有可信 Profile ID 时可跳过匹配。GET /api/profiles/{id}/relationships/segments 取得该人的 Segment ID 列表（profiles:read + segments:read）|读 public.hommio_device_session、卡与店资料；写 public.hommio_klaviyo_card_binding 及 public.hommio_klaviyo_member_cache（账号、授权、店、顾客、邮箱摘要、Profile ID、群 IDs、时间）。当前个人缓存最多复用 5 分钟。结果可用于品牌**在本站自己配置**的分群活动。家庭成员换人要重验；无匹配、歧义、失败不能当作非成员。[档案匹配与分页](../../../src/klaviyo/segments-api.ts) · [卡端读写](../../../src/api/card-klaviyo.ts) · [查档案](https://developers.klaviyo.com/en/v2026-04-15/reference/get_profiles) · [个人所属分群](https://developers.klaviyo.com/en/v2026-04-15/reference/get_segment_ids_for_profile)|

当前卡端在缓存未命中时仍可能等外部读取。下面的候选 For You 路径要求前台只读本地有效结果。老库中的 klaviyo_profile、klaviyo_profile_segment、klaviyo_event 等历史对象，以及交接包中可查询的 K-SQL 结构，均单列为来源参考；它们不能证明当前店已经向这些表持续同步。[旧库与调用边界](../2026-12-16/klaviyo-read-path.md) · [K-SQL 对照](../2026-12-16/cdp/ksql-map.csv)

## 候选同步：活动、受众、画像、证据各存在哪里

每条入站流共用 hi.connection（哪次连接）、hi.capability（这个端点能读到什么、有效至何时）及 hi.sync_batch（请求范围、覆盖和断点）。同一品牌下仍要区分店铺、来源账号、授权代次、渠道与用途。以下 hi 表名均指设计，不表示目标库已经有数据。

|图中步骤、方向和适用条件|接口与数据|写入及用途|
|---|---|---|
|04a Klaviyo → HOMMIO，店铺接入及后续对账|GET /api/campaigns，按消息渠道分别分页；GET /api/campaigns/{id}，取选定活动的 id、name、status、archived、updated_at、排期、audiences.included / excluded 和关联消息 ID。需要 campaigns:read，826 未登记|hi.external_campaign_version 保存活动与独立归档位；hi.external_campaign_audience_version 保存此版的纳入/排除；hi.campaign_group_ref 逐项保存远端键、群类型和角色。活动可长期没有本站 Banner。目录不见该 ID 不等于归档。[活动列表](https://developers.klaviyo.com/en/v2026-04-15/reference/get_campaigns) · [活动详情](https://developers.klaviyo.com/en/v2026-04-15/reference/get_campaign)|
|04b Klaviyo → HOMMIO，选定消息及素材更新|按活动返回的消息 ID 调 GET /api/campaign-messages/{id}（campaigns:read）；邮件再调 GET /api/campaign-messages/{id}/template（campaigns:read + templates:read）。读取可用的渠道、消息标识、模板 ID、HTML/text、更新时间；从选定区块解析可复用文案、图、真实目的地和条款|hi.external_message_version 保存来源修订、变体/语言标识、覆盖和 safe_content。多变体、动态个性码、图权或必须展示的条款无法验证时，保留待审。所选模板单独检查，活动头的更新时间可能不足以发现子资源变化。[消息详情](https://developers.klaviyo.com/en/v2026-04-15/reference/get_campaign_message) · [消息的模板](https://developers.klaviyo.com/en/v2026-04-15/reference/get_template_for_campaign_message)|
|04c / 05 解析活动引用的群，后台核实小陈是否符合|Segment 细节可按需 GET /api/segments/{id}（segments:read），按人查 Segment 用步骤 03，按群核人可 GET /api/segments/{id}/relationships/profiles（segments:read + profiles:read）。若引用 List，GET /api/lists（lists:read）；按人 GET /api/profiles/{id}/relationships/lists，或按名单 GET /api/lists/{id}/relationships/profiles（lists:read + profiles:read）。826 未登记 lists:read|hi.group_ref、hi.segment 表达来源群与定义版本；hi.external_identity 对应同店的唯一外部档案。hi.membership_batch 记查询方向、范围和证明；hi.membership 记 yes/no/unknown；hi.member_change 记可比较的变化。群稳定 ID、类型与纳入/排除方向共同判定资格，不能依靠同名群。纳入至少一项证实，排除每一项均须证明不在其中。[分群详情](https://developers.klaviyo.com/en/v2026-04-15/reference/get_segment) · [按群核人](https://developers.klaviyo.com/en/v2026-04-15/reference/get_profile_ids_for_segment) · [名单目录](https://developers.klaviyo.com/en/v2026-04-15/reference/get_lists) · [按人查名单](https://developers.klaviyo.com/en/v2026-04-15/reference/get_list_ids_for_profile) · [按名单核人](https://developers.klaviyo.com/en/v2026-04-15/reference/get_profile_ids_for_list)|
|05 Klaviyo → HOMMIO，按字段继承画像|GET /api/profiles/{id}（profiles:read）；按许可选择 properties 等字段。可请求 additional-fields[profile]=predictive_analytics，例如预计下次订单日、流失概率；是否有值、来源更新覆盖及可用目的，需拿该店获准样本验证。subscriptions 为另一附加字段，须单独核适用权限/渠道，也不代表本站个人画像许可|hi.external_identity 先锁定本人；hi.receipt、hi.receipt_use、hi.permission 保留收件及用途依据，hi.evidence、hi.external_proof 保留字段、来源、版本和值或明确清空；hi.profile_selection、hi.profile_selection_input 记录本站采用了哪项依据。同步缺字段保留未知；来源预测保留 Klaviyo 标签。未绑定者仍可用本站服务、积累允许的卡/访客事实。[档案 API](https://developers.klaviyo.com/en/v2026-04-15/reference/get_profile) · [候选属性结构](candidate-profile-membership.sql)|
|05 可选：还原“这个人实际收到/点击过哪封邮件”|GET /api/events（events:read），按获准人、指标和窗口核验来源 event ID、时间、属性与明确的消息引用；需要解释 metric ID 时 GET /api/metrics（metrics:read）。826 未登记两项权限|经受控读入写 hi.receipt、hi.receipt_use、hi.fact，保留外部事件、档案及可核消息/变体引用。收到、打开、点击分别记录。缺事件不造曝光；仅按当前受众展示时不要求具有某封邮件的投递历史。[事件](https://developers.klaviyo.com/en/v2026-04-15/reference/get_events) · [指标](https://developers.klaviyo.com/en/v2026-04-15/reference/get_metrics)|

## 本站怎么用，哪些才会回到 Klaviyo

|图中步骤|谁读、谁写|业务结果|
|---|---|---|
|06 Brand Hub 审批（本站内部）|读活动、受众、消息；已有 public.hommio_campaign、hommio_content_block、hommio_campaign_banner_asset 承载原生稿和活动。发布时事务固定 hi.object_revision、hi.content_publication 及 hi.audit，记住店、市场、文案、来源版本、归档依据、审批人和排期|品牌可改图片裁切、文案和目的地。同步本身没有发布权。源归档停用关联展示，换素材进入待审，扩大受众须批准。这个动作既不修改 Klaviyo Campaign，也不向消费者寄信。[发布映射与并发](publication-race.md)|
|07 For You 读取并记录（本站内部）|品牌后台读取 hi.content_publication、来源版本、批准后的收紧历史、hi.membership、用途期限及本地内容；消费者端接收服务器筛过的 Banner。真实机会、展示、点击分别沿 hi.opportunity、hi.receipt / hi.fact 等合同取证，P1 的 hi.decision、hi.candidate、hi.outcome 再关联选择与权威结果|小陈是 VIP 且可以证明不在“最近购买者”排除名单，再查排期、素材和归档；合格才参与排序。归档或排除未知就返回别的合格内容/默认内容。新开页面不需要直接请求外部平台。决定显示不等于已实际可见。[本站读取及验收](campaign-banner-revisions.md)|
|08 HOMMIO → Klaviyo，未来 P1 按店独立启用|真实且可归属的事件使用 POST /api/events（events:write），携带已授权身份、指标、发生时间、获准属性与稳定 unique_id。品牌采用的本站个人属性才 PATCH /api/profiles/{id}（profiles:write），只改获准、带 HOMMIO 命名的字段。由候选 hi.destination_mapping、hi.permission、hi.external_identity 和 hi.delivery 管理映射、幂等、重试与核验|回传例子是“小陈实际点了哪张 Banner”或“品牌批准同步的本站偏好”。事件接口接受请求与已在目标账号核验出现分别记状态。断开、换人、用途无效、开关关闭时零发送。回流事件保留来源与相关键，避免再发。导入 Segment 不会反向改其规则；本轮无写权限验证或实际回传。[写事件](https://developers.klaviyo.com/en/v2026-04-15/reference/create_event) · [写档案](https://developers.klaviyo.com/en/v2026-04-15/reference/update_profile) · [P1 决策与投递候选](../2026-12-16/candidate-later.sql)|

**本轮后续工程工作。** 流程中的“同步到了哪里”和“个人证据还能用多久”已落实到 H02-S 候选查询与断点验收。该设计分别裁决一条确定事实和整批覆盖，避免分页中断导致伪退群、换授权继续旧进度或用旧活动放行。见[同步进度、迟到及过期合同](klaviyo-sync-progress.md)和[项目 Roadmap](../ROADMAP.md)。

2026-12-17 · 步骤 08 的具体报文、一次点击的三层证据及重试/查证验收已定，见[小陈点击「香草新品」](klaviyo-banner-click.md)。

## Phase 0 验收时，如何比较接入和未接入的品牌

**先固定同一个动作，再比较额外的来源证据。** 小陈打开卡，问一个问题，然后修改清单。两家品牌都应能按各自作用域查回动作、时间、卡或已核实的身份、实际处理及已观测的结果。若两人实际看到不同 Banner 或点进不同商品，分别记录各自看到和选择的对象。共享卡的旧动作保留发生时的归属。后续绑定只在有依据时把可归属的历史接上个人档案。

|条件|消费者侧|Brand Hub 和数据侧|
|---|---|---|
|品牌没有连接 Klaviyo|可使用卡原有服务，For You 读取本站合格内容或默认内容。|可查已有的本站业务指标。Quikr 当前本机的逐轮细节用隔离库读回。外部资格显示为未知或无此来源。|
|品牌已接，当前人未绑定同店 Shopify，或未唯一匹配|沿用合格的通用或卡级内容。|品牌可以有分群目录。目录中的群名只能证明品牌有这个群，个人资格仍未知。|
|品牌已接，同店个人已匹配，有新鲜分群证据|品牌在 HOMMIO 配好了使用该群的站内活动时，For You 才可能不同。仍须通过排除、有效期与站内发布检查。|原有代码可读个人群 ID。现有读权限和目录无法证明某封邮件已发给该人，也不能证明站内有同一份素材。|
|未来接入来源 Campaign 和消息|经品牌批准并映射到站内入口，满足资格时展示。归档停显，未知排除回退。|持续同步来源活动及版本，纳入和排除引用来源。品牌审核站内 Banner、商品集合或已有权益的映射。营销、发券、回传各自有独立的批准和执行依据。|

**本轮验收分工。** 2026-12-17 19:27，h02t-handson 品牌 1 的连接配置、目录快照、成员缓存和 SHARED-LOCAL 卡绑定分别为 0、0、0、0。本卡已提供无连接真实路径的实证。成员查询的 7 项隔离单测重新通过，覆盖游客、已确认的成员列表、唯一档案的空列表、未匹配、歧义、分页异常等。候选 SQL 的 146 项内存检查也重新通过。它们分别证明现有程序如何处理这些输入，以及目标展示规则如何判定资格。真店 OAuth、活动读取、个人最终可见和真实回传保留为待验。

1. 现在用无连接登记卡确认动作覆盖，记录一个动作一次、操作成功或失败、谁能读回，以及同一动作重试的结果。原始语音、逐字原件与用途收据按 H06a/b 接入。已有输入和回答能关联，归类为 unknown 同样是有效的运行事实。不能把点击当购买或把沉默当满意。
2. P0-A / H03b 有同店测试授权后，在测试店选一个可核实的群、一个已知群内和一个已知群外的测试档案，加未绑定访客作对照。先比来源群 ID 与本站缓存和品牌范围。凭据失效、过期、同步中断时检查是否回退。另用现有本站发布活动验证成员资格可影响页面。
3. P1 / C01 和 C04 再用一条已获来源读取授权的活动验原生展示及撤回。出站回执单独验收。Phase 0 期间保留来源、身份、展示、行为和业务结果的关联，使以后可以选计算方法、重算画像并用真实结果验证预测。
