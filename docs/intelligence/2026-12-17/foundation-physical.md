# 第一阶段基础库表 · 物理设计修订与功能影响

[业务说明与小陈的例子](foundation.md) · [逐动作路由](foundation-events.csv) · [当前阶段](../ROADMAP.md)

**2026-12-17 · 分期决定。** 当前只交付库表设计。上线后先积累各品牌的真实事实、身份/授权历史和结果；训练样本、数据切分、训练和模型评测留到 P2 数据具备后。普通候选、个人评分和当前画像均无样本集前置依赖。以下[按品牌训练与按人读取](#brand-learning)为本次修订。

**评审状态**　负责人已确认 Phase 0 总体架构。[首批候选 SQL 与工程证据](physical-release.md)已整合；剩余字段、权限与隔离运行验收逐项登记。本稿优先于既有草案中对同一字段或关系的冲突描述。现有业务表逐表的字段、依赖、读写位置及处置继续使用[166 项影响清单](../2026-12-16/tables.csv)。原目标表未修改的列、主外键、索引见[核心候选](../2026-12-16/candidate-core.sql)和[后续候选](../2026-12-16/candidate-later.sql)。此前身份、来源与授权的[物理差额](../2026-12-16/cdp/delta.md)继续适用。旧 SQL 包含待替换约束，不能直接作为安装脚本。

**定稿状态。** 一次收件逐用途留据、未绑定也可服务与画像、服务意图优先、原件留档策略已经取得业务方向确认。以下为相应的候选物理差额。同店跨市场沿用一个已核验个人已纳入架构基线；整版 DDL 与运行验收分开登记。[定稿单](freeze-review.md)

<a id="identity-and-use"></a>

## 本轮定稿差额 · 小陈先用卡，再绑定，再换市场

本节优先于下文原字段稿中只允许商品答复依据、整行收件只能用一种用途、跨市场复用同一范围键等描述。以下均为设计。旧事件、既有绑定和已发布的消费者接口继续作为现状依据。

|数据或关系|字段、键与使用方式|
|---|---|
|稳定店铺和本次市场|候选在 `hi.scope` 区分店铺身份域与市场/目录域，`scope_kind text` 取 store 或 market_catalog。店铺行按品牌、渠道、经核验的稳定店铺标识唯一，连接代次、市场和目录不参与该身份键。店铺行放宽旧 market/catalog 必填并以分支 CHECK 约束。市场行保留来源市场和目录，按带有效期、版本的同品牌同渠道店铺映射验明归属。每个市场域在一个时点只映射到一个店；映射纠错保留获知时间。主体、绑定和新收件用稳定店铺 K，收件另存可空 `context_scope_id uuid` 及实际路由版本。身份服务依据 OAuth 已核验同店顾客号解析 person；按用途读市场适用属性，报价、币种、库存、活动资格用当次市场。答复引用目录证据时显式携带目标目录 K 和当时的路由，校验同店映射，避免以放松全域 FK 来支持跨市场。市场未知时仍可服务，只省略依赖市场的具体承诺。|
|一次动作 `hi.receipt / fact`|保留首次 `received_at`、发生时间、原主体、会话、代次及可信来源键。首次获准收件与其初始用途依据在同一事务建立，以后追加的新用途只引用这次收件。同一正式动作的重试和后续获准用途共用收件 ID；业务计数按定义的稳定动作键，来源订正另留 revision，不把订正算新提问。正式与预览分开命名空间。旧 receipt.purpose / permission_id 在兼容期只解释为最初合法收件的依据，不再授予所有下游使用权；已有许可只按可证明的用途转换，缺证标未知。|
|每项用途 `hi.permission → hi.receipt_use` **新增关系**|一行表示某条收件在哪个用途上引用了哪一版依据。列为店铺 K、`id uuid`、`receipt_id uuid`、`source_subject_id uuid`、`purpose text`、`permission_id uuid`、`permission_revision bigint`、`recorded_at timestamptz`。PK(K,id)，UNIQUE(K,receipt_id,source_subject_id,purpose,permission_id,permission_revision)。分别用复合 FK 锁定收件及其动作主体、同主体同用途同版 permission；父表补相应唯一键。permission 保留 allow/deny/withdrawn、生效、获知、失效、取代及可覆盖历史的起止时间。保留动作发生时的会话角色。按会话形成派生结果时须校验其与该动作的关系及目标主体用途；整卡共同状态仍只按卡使用。仅有原件存档、当轮答疑、后台分析、训练、对外同步、人工调阅等**实际使用**的用途才需解析对应依据，按收件及按 permission_id 建反查索引。未取得某用途许可不生成该用途的可用关系。|
|实际采用及撤回|解释、清单变化、特征的各输入、外发来源分别携带所用的 receipt_use ID 或通过不可变输入关系追到它；输入证明仍校验主体、用途、修订和截止。多条输入分别检查，每个产出另核目标主体与用途。归档服务、在线服务与分析 worker 分别以自己的用途查询。撤回追加许可修订，读、入队、执行、发布或发送前核当下许可与删除屏障；旧凭据保留作受限审计，失效结果和待发任务沿依赖清理。每次调阅另入 audit。A2 的清单限制应改为引用该收件的分析用途，仍强校验卡、清单动作种类及基线；不要简单移除原约束。|
|先匿名后认领 `hi.binding / hi.external_identity` 与候选 `hi.receipt_attribution` **新增关系**|原 binding 证明当前会话何时核验为某人。另按实际可认领的收件建关系，列为 K、`id,receipt_id,source_subject_id,person_id,binding_id,proof_receipt_id`（uuid）、`proof_kind text,revision bigint,state text,available_at timestamptz,revoked_at timestamptz?`。proof 指向同店、具体收件和经核验操作者的受控确认，或独立的已核验连续身份证据。Quikr 中的自述只保留作表达；本人确认类型不构成开发认领入口的需求。关联以复合 FK 锁定原主体及收件、person 种类、binding 对应的同一 person；受控发布核对具体来源、原主体代次、覆盖区间和资格。PK(K,id)，UNIQUE(K,receipt_id,revision)，受控串行事务按收件锁定并保持至多一条现行认领；一条个人动作在相同时点最多归一个有效 person；冲突隔离，按收件和 person 都能反查。共享清单等卡级定义继续按卡；后来本人另行声明可产生新的个人证据。新归属的获知日为核实时刻，原收件保持当时归属；不倒填绑定时间。|
|画像与双向同步|未绑定可持续读 `subject(kind=card) → evidence/feature → profile_current`，会话读当轮，存在允许持久使用的第一方访客凭据时才跨次读 visitor。预测定义必须标主体种类，例如卡级补货需求；P2 按匹配粒度读取 prediction。仅有共享卡活动时，个人复购分数保持未知。绑定后，从有逐项归属证明且原始/当前用途都覆盖的输入按个人口径重算。禁止复制整张卡汇总为个人属性。P1 通过 destination_mapping 管理字段所有者、来源修订及撤回清空方式，delivery 按目的账号、已核验 Profile、字段映射、发布修订幂等；失败可重试，保留回执、拒绝理由与回流标记。只写选定的 HOMMIO 属性，有效的 Klaviyo 原生属性/分群/预测作为独立外部证据读入。重连查相同目的账号与发布修订，避免重复回传。原音、原话及营销订阅均不在该画像同步映射内。|

**小陈的可验收例子。** 他先使用同一张卡三周，HOMMIO 已可统计该卡的共同需求。例如他匿名时提交过一条偏好，后来在本店完成 Shopify 核验。只有服务能按原收件独立核验连续身份或已有受控确认时，才可按获准的个人用途形成属性。仅凭他在聊天中认领这次提交，保留原主体归属。若只知道小陈登录过，之前三周的整卡画像仍可服务这张卡；无法把它发到他的 Klaviyo。若同一品牌对应两家独立 Shopify 店，两店分别映射；若当前店的 Klaviyo 候选档案冲突，仅暂停这个人的外部映射，卡内服务继续。OAuth 只证明当前身份，历史归属、此品牌对此字段的同步许可和目标账户写权限分别校验。解绑、换人或撤回时立即停止沿用旧会话的个人内容，个人归属与外部传递各自按其凭据核验、失效或清理；共享卡面继续只显示卡级可见结果。P0-A 只预览待同步字段，P1 才验真实读写闭环。[已登记授权范围](klaviyo-campaign-content.md) · [现有正式卡登录与断开](../../consumer-integration.md) · [Shopify 店内顾客](https://shopify.dev/docs/api/admin-graphql/latest/objects/Customer) · [同店市场切换](https://help.shopify.com/en/manual/markets/getting-started/localization) · [Klaviyo 属性与订阅](https://developers.klaviyo.com/en/reference/profiles)

<a id="service-first"></a>

## 本轮定稿差额 · Quikr 的服务答复

|当下意图|第一条有用回复及其依据|
|---|---|
|“我能改订阅时间吗？”|能由品牌已发布政策回答时直接说明适用规则并给已核准的管理入口；个人是否可改、能改哪天依赖已核验本人及权威合同。只有入口时只提供入口，不能声称已经改期。|
|“我的订单到哪了？”|当次有已授权本人订单状态才答具体进度，否则直接给本店核准的订单查询/登录路径。共享卡不显示其他持卡人的订单。|
|“怎么退货？”或“最近有什么活动？”|读本市场当前版本的 FAQ / 退货政策，或读本卡本市场在有效期内且满足资格的活动。活动正好是所问内容时可以直接回答；订单求助中不插入无关活动。|
|“有香草口味吗？”或问题有歧义|读当前店和市场有出处的商品属性；问的是订阅里的口味且缺目标时只追问必要的一项。可用的确定性路由与短时会话优先，个人画像只在有依据时辅助消歧。|

沿用 turn_id 把输入、当轮解释、选定行动、响应和反馈串起。P0-A 的响应 fact 增 `action_kind text,decision_key uuid,used_at timestamptz`，允许无 opportunity；有发送对象才涉及机会，可见/点击另留回执。P1 接上 decision/candidate，原 decision.opportunity_key 的非空约束随之调整。扩 answer_basis 的依据分支：商品沿用属性/报价版本；已发布 FAQ、服务说明和入口关联相应 object_revision，活动关联有效的本站发布修订；个人订单状态只关联经本人授权的事实修订。各类型用同范围、同版本的有类型 FK，只有对应分支必填，服务答复无需占商品位。单纯澄清可无业务依据；提出具体政策、权益、订单状态时必须有对应依据。保留现有服务链接、autoNavigate=false 和外链校验行为。

**“最快给到想要的”按用户能看到的结果验收。** 从提交到首个有用答案、可办入口或必要澄清实际渲染计时，关联同一 turn 的客户端起止及服务端 used_at，按意图、绑定状态、直接答复/澄清分组报告 P50/P95、覆盖率和无解比例。单列跳转、确认解决、权威系统变更成功、未知；等待模型或 Klaviyo 超预算走已核准帮助路径。数值目标待真实基线计时后列入验收，另沿用已有页面一秒真实字段要求。现有五个快捷入口和品牌规则可复用；新归属、答复依据、耗时与解决率均未经端到端验证。[消费者端入口](../../../../HommioUserExperience/src/features/quikr/categories.ts) · [正式卡接口](../../../src/api/consumer-cards.ts) · [既有结果事件](foundation-events.csv)

## 工程依据及影响范围

|核对对象|当前证据|设计影响|
|---|---|---|
|目标 Supabase|2026-12-17 03:07 UTC 只读目录核对。列出的 10 个公共对象中 9 个存在；缺 `hommio_saved_audience`，未见 `hi` schema。两仓 main 工作区含本地修改，Brand Hub 基点 24c98b6、UX 基点 52c07af|本轮修订的是候选结构。身份、现有事件、清单、正式答卷、商品及外部成员缓存可继续复用。保存受众的旧缺件另按 R1 处理。[查询与结果](foundation-catalog.json)|
|正式 Quikr 写入|后端把搜索结果和经现有隐私检查的 query 写入 `hommio_event`；DTC 成功写入才返回 searchId。目标库该表挂有三项业务触发器。消费者端点击只传 candidate_id|扩展现有请求/响应合同以透传同一 turn、search、response 和后续点击关联。旧客户端继续可用，旧数据缺编号时归因未知；后台重算写私有分析层。见[后端](../../../src/api/consumer-cards.ts)、[消费者端](../../../../HommioUserExperience/src/features/quikr/CardQuikr.tsx)、[已有行为对照](quikr-check.md)|
|清单、问卷、共享身份|清单当前状态和操作键是两种记录。整批与子操作并存；调查回答是按题的正式记录，同一提交有 submission_id。设备绑定与卡级受众筛选均已有消费者|复用业务提交和当前页面；对新增量按已提交变化建历史，不从今天的条目或绑定倒推过去的某个人。[采集调用链](../2026-12-16/03-collection.md) · [逐对象证据](../2026-12-16/cdp/object-trace.csv)|
|原候选表|A2 的 evidence_list_only 只接受清单来源，lineage 的两端需同一定义；fact 每张收件只有一行。model 将检索文档版本与查询版本一律设为必填，example 只保存特征摘要|保留清单约束强度，按来源分支校验；每次解析可重跑并明确选用版本；模型按任务登记，训练样本能追回具体输入。[A2 约束](../2026-12-16/phase0/candidate-integrity.sql)|

## 全部候选对象的取舍

同一行中的对象承担不同职责。基础层先确定结构和事件合同，生产启用仍按各功能阶段分别验收。名称省略私有 schema 前缀 `hi.`。

|模块|保留或调整哪些表|分期及对功能的影响|
|---|---|---|
|品牌与来源|scope、route 定位店、渠道、卡和目录；connection、capability 记录实际授权及读取覆盖；control、actor_grant、audit、tombstone 负责开关、操作者授权、删除屏障|保留。消费者身份和所有后台任务先受范围约束；读取按具体能力降级|
|档案与授权|subject 是卡、会话、访客或人的档案锚点；binding、permission 补生效/获知历史；external_identity 记录同店已核验映射；channel_consent 按实际需要留渠道授权历史|保留 CDP 修订。person 首次可靠识别即可建立，档案属性可为空。交易绑定、分析、训练和营销用途分别审批|
|事实与处理|receipt、fact、list_delta、job、run；fact_202701 是原稿示意分区。新增 utterance_source 保存原件，utterance_transcript 保存转写；interpretation、interpretation_input、answer_basis 保存语义、输入关系和回答依据；增加 object_revision 以固定当时被引用的目录版本|P0-A 先落获准动作与可靠关联。复用 job 作为有租约、可重放任务。语义输出不再塞进 fact.properties|
|定义、证明及读取|definition、definition_input、question_map；evidence、按来源的 list_proof / survey_proof / external_proof，新增 interpretation_proof；feature、lineage、relation；profile_current 为受控读取|沿用属性、事件及指标版本，允许声明直接读取。按需启用来源证明与快照。保留主体和商品的有效关系；八个自有画像维度推迟，不建对应八张表。现有 public.hommio_sn_dimension 继续服务卡受众筛选|
|商品、内容与检索|concept、object、variant、offer、attribute、edge 管理概念、实体、规格、供给、属性与关联；model、document、embedding、retrieval、hit 保存处理版本、索引文档及检索对照|P0-A 可先用本店有出处的属性做确定性回答。原商品/内容/分类向量保留同模型空间及受控检索；P0-A 对照结果与正式推荐分别验收|
|第三方读入|segment、membership、membership_batch；external_message_version、content_publication 固定外部消息与站内审核映射；订单源缺版本历史时引入 order_revision|外部成员观察和营销消息各有归属、时效及来源。消息/素材有能力才同步。选定来源读入与内部预览按原计划推进，P1 另验真实展示|
|规则和成员|rule、evaluation、member_change、member_current（读取）；public.hommio_saved_audience 仍走独立修补评估|P0-B。事件、属性或观察可直接作为规则输入。每次成员变化有版本与原因，未知与退出分开|
|推荐、实验和传递|opportunity 从 P0-A 有真实机会时起记录；strategy、assignment、decision、candidate、outcome、destination_mapping、delivery 为 P1。need_vector 依用途和阶段进入消费者需求检索|先留观测，再启用策略。分配、候选、发出、曝光、响应与净业务结果有独立关联。初期无决策表时保留原策略来源键，不能回填捏造旧决策|
|学习与推断|品牌模型版本与适用范围、model、run、prediction、prediction_input。dataset、example、example_input 只在后续真实训练/评估时使用|P2。后续策略输出沿用策略版本和决策日志；无需按“GPT、监督、强化”各建一套消费者档案|

## 核心写入合同

**共同约束。** K 代表 `(customer_id bigint, channel text, scope_id uuid)`，其中 customer_id 是品牌。新主体和收件使用店铺 K，涉及市场/目录对象的跨范围引用须经过上文同店且当时有效的范围映射。除特别说明，新表 PK 为 `(K,id uuid)`，FK(K) 到 scope；相互引用均含 K。时间为 timestamptz，修订为正 bigint（原来源从零起保留原值）。下文“可空”为按分支允许，其他列必填。已确认的来源、发生时间、获知时间、用途、主体代次、有效截止分开记录。跨店同 ID 无法引用。不可变表示日常不能覆盖旧修订，仍服从到期清除和删除请求。

**1 · 动作来源。** `receipt` 是跨月幂等入口，在独立正式收件空间中唯一 (K,source_kind,source_key,source_revision)。source_key 由稳定平台账号或第一方来源、记录种类、原始 ID、必要的子动作编号构成；授权连接轮换不得改变此键。业务动作、服务响应、客户端观察、第三方观察分别登记 producer_kind 与 origin_action_ref，按事件定义标出统计单位。相同键不同摘要进核对队列。重发保留首次 received_at。存在正式 hommio_event 才填写可空 business_event。事实先落原业务库；可靠流水可重放，缺少已提交前后值的路径在原事务写最小变化和待办。页面观察由客户端生成稳定 UUID；只收到服务返回不能补记客户端可见。

`fact` 每收件最多一条类型化事实，FK(K,receipt_id,received_at) → receipt，唯一键相同。properties 只接受对应 event 版本的白名单、类型、单位与大小。扩 producer_kind text、response_to uuid? → receipt、used_interpretation_id uuid? → interpretation，保留 turn_id、search_id、action_id。发布时要求同域、同轮、同会话，所用解释指向该问题，获知时间不晚于答复；按 (K,turn_id,received_at)、(K,search_id)、(K,response_to) 建有值索引。先装 fact&receipt、再装 interpretation 和延后添加的 FK，避免安装依赖环。每次收到、发出、可见、点击各有自己的稳定事件键。一次父提交有多个生效条目时，为每项变化用稳定子收件和 child_ordinal，父、子分开计数。旧搜索记录只有 hit/none，就按旧 definition 入库，不补造精确答复。语义结果需要保存时见下项。

**2 · 结构化解析。** 新增 `interpretation`，一行代表“针对一个输入、一个解析定义、一个用途的一版解释”。列为 receipt_id uuid、subject_id uuid、permission_id uuid、purpose text、subject_epoch bigint、definition_id uuid、run_id uuid、revision bigint、state text、payload jsonb、input_digest bytea、processor_spec_digest bytea、available_at、valid_until、supersedes_id uuid?、confidence numeric(6,5)?。FK 到 receipt、subject、permission、definition、run 及自身；用复合 FK/受限写函数检查同主体/用途/允许归属，解析定义固定版本。唯一 (K,receipt_id,definition_id,purpose,revision)；再以同一前缀去掉 revision，加 input_digest、processor_spec_digest 作幂等键。输入摘要包含经允许的上下文版本；显式纠错有独立来源动作。重发不能增加询问次数。修订链须同输入同用途、单前驱、不能成环，按流加锁分配修订号。同一输入上不同处理器可各自产生候选；影子候选的加入不构成对其他处理器结果的修正。索引 (K,receipt_id,purpose,available_at DESC) 和 (K,subject_id,purpose,valid_until)。处理出错记 run；解析状态为 resolved / ambiguous / unknown / retracted。置信度未知可空，不以任意阈值判“喜欢”。

解析 payload 由定义版本校验。香草问题的示例为 `{"task":"check_availability","target":"product_variant","attributes":[{"name":"flavor","value":"vanilla","polarity":"positive"}],"reference_product":null,"inventory_requested":"unknown","time_scope":"turn","unresolved":["which_product"]}`。可对多意图、指代、否定和澄清逐项编码。明确点了香草规格直接写 fact；模型推断、用户明示和服务回复分别留来源。商品文本属性提取写 attribute 的候选修订；使用商品标签不能反推出个人属性。

当解释采用具体原件、转写或额外上下文时，使用 `interpretation_input`，PK(K,interpretation_id uuid,slot text,ordinal int)。列 input_receipt_id uuid?、input_evidence_id uuid?、input_feature_id uuid?、source_id uuid?、transcript_id uuid? 各自 FK 到对应表，CHECK 五者恰有一项，父解释 FK 到 interpretation。冻结引用的具体版本，各非空输入 ID 建反向索引。主问题由 interpretation.receipt_id 定位；凡使用原件或转写须另外指明实际用到的版本。运行侧核对每项输入当时已可知、仍属同会话或经核验的本人且允许该用途。针对新的澄清 Q2，可将 Q2 作为主收件、Q1 作为前文；若在后来为原 Q1 重释，则 Q1 为主、Q2 为修正证据并注明后来获知时间。两种情况均不能更改已引用旧版本的答复。

即时答疑可用会话内的临时解析。获准持久化时，为在线实际使用的解释分配稳定键，与该轮的白名单输入、答复和版本一并可靠暂存，异步按“输入 → 解释 → 答复”发布；依赖缺失时标未关联。当轮解析缓存到期释放；原话与原音有独立的留档依据及生命周期。通用队列用原件引用。后台重算先核验实际用途许可；输入不可用或依据不足时返回 unknown。历史回补以实际获知时间记录，禁止把迟到的解释写成当时答复所用。

**3 · 系统给出的答案及证据。** 服务响应在 fact 存 answer_kind、template_version、claim_codes、unknown_codes、result_object_refs 与实际策略版本；由实际内容/模板修订标识答复。自由生成且未留获准原文时，只可重放结构化声明和依据，不能声称逐字还原。新增 `object_revision` 保存目录对象不可变的版本包，PK(K,object_id uuid,revision bigint) → object，包含 source_digest bytea、published_fields jsonb（展示允许字段）、available_at、withdrawn_at?。原 object 以 kind + origin_ref 唯一，适合充当稳定对象，历史内容不能仅靠覆盖其中的 revision 恢复。

`answer_basis` 按每个已采用的声明和依据一行，PK(K,response_receipt_id uuid,claim_key text,ordinal int)，列 object_id uuid、object_revision bigint、basis_kind text、attribute_id uuid?、offer_id uuid?、observed_at、source_digest bytea。FK 到发出答复的 receipt 和 object_revision，属性或报价 FK 附相同 object_id（父表补唯一 K,id,object_id）。商品分支的 kind 为 catalog / attribute / offer；后两种恰有相应 FK，catalog 只引用已发布目录版本。非商品分支及证据类型见[服务答复](#service-first)。规格作为 variant 对象引用，有效库存另需有效 offer。服务写入时核验当时确实可见且未过期；按 (K,object_id,object_revision) 反查。无依据的澄清或未知回复允许零行；有具体商品声明才要求相应依据。用普通文案做语义检索命中，只能给相关入口。使用此结构的首个功能是 Quikr；没有依据时仍可正常提供澄清。

答复生成成功后先分配 response_id。采集中保留服务决定返回的代码、客户端实际收到/渲染的回执及发送失败状态，网络中断时不能从服务端推定成功到达。现行 `quikr_search` 在同一处理器同时生成搜索与回复的场景，以同一完成记录承载返回摘要；将来有独立澄清/服务回复才用独立响应事件定义，并关联前一次输入。不为同一返回派生第二次答复计数。品牌想统计答复解决率，分母只取已定义的有效答复，分子只取匹配的明确反馈或可信结果回执。

**4 · 可复用结果。** `evidence` 表达“哪个获准主体、哪项定义、什么值、谁的观察”，每条含 observed_at、available_at、有效期、用途、来源、修订及撤销。list_proof / survey_proof / external_proof 延用 CDP 物理差额；`interpretation_proof` 用 PK(K,evidence_id)，复合 FK 到同一输入、主体、用途的 evidence/interpretation，并冻结所采纳的 interpretation_id。限定证据来源、定义允许推导、许可仍有效，才可发布；恰有一条对应来源分支。本轮改口立即用于当前答复；长期属性由证据发布服务按对应字段、主体和来源发布修订。用途变更由独立的受控来源生效。[消费者表达和状态边界](action-authority.md)本轮询问默认停在 interpretation。profile_current 从 subject 左联符合当前授权的有效证据或已发布特征，返回来源类型、值类型、时间、覆盖、过期、采用理由；不建第二份个人总表。自报偏好、外部预测、本站推断分别命名，避免相互覆盖。取当前值须先处理更正、清空、撤权，再选赢家，不允许旧值回活。

`feature` 存稳定消费价值的数值、布尔、时间、代码等时点快照，计数用 SQL。唯一键、当前行部分索引和多输入映射按 [CDP 差额 §3](../2026-12-16/cdp/delta.md)。例如“本轮问过香草”来自解析；“近 30 天不同轮询问数”才需要指标定义，重复渲染与解析不增加分子。观察不完整时给下界或 unknown。definition_input 声明可用来源，lineage 记录具体版本和授权。计算型指标如需引用解析，先生成**同会话、同用途的事件解释证据**再经 lineage 使用；此类证据不能作为个人长期属性发布。绑定后按本人聚合只纳入当时已核实归属或后来取得逐项证明且允许回看的输入，后者只在获知证明后进入新版本。详见[历史归属](#identity-and-use)。

**5 · 稳定计算与模型历史。** job/run 负责重试、处理器、版本、截止水位、成本和错误。为 run 增 model_id uuid? → model、config_digest bytea、input_manifest_digest bytea，模型调用需固定实际模型/部署标识、提示和输出合同版本，纯 SQL/规则使用版本化定义。模型 registration 按任务约束：embedding 仍必填空间、度量、文档与查询版本；语义解析、预测、策略任务取消不适用的检索字段必填，改为固定合同、制品或外部版本引用与评估。SQL 聚合不注册“虚拟模型”。当供应商无法提供可重复制品时，保存其可用版本标识与原输出，标注不可保证逐字重算。影子运行与正式发布分开；只有当前获批有效的模型版本对指定用途可读。

|业务任务|写入粒度、必留信息|哪个服务能使用|
|---|---|---|
|意图解释、属性提取或推断（可选小模型、GPT、组合流程）|一轮问题的解释 → interpretation；商品/内容属性 → attribute；单独批准的主体推断 → evidence(kind=inferred)。均保留来源版本和运行记录；失败或歧义只记录相应状态|Quikr 读当轮上下文；目录服务读审核后属性；档案仅暴露该用途准入的结果|
|预测未来事件（以自行训练的复购模型为例）|dataset 固定任务/标签、观察窗口、切分、截止和快照清单。example 按主体和预测时点区分特征截止与未来标签观察期、标签来源、完整性和删失。新增 example_input，PK(K,example_id uuid,slot text,ordinal int)；按下节的类型化 FK 记录样本实际读取的输入版本；各输入 available_at ≤ 决策时点。数据库登记受限制品引用、摘要和将来真实产生的评估。prediction 按主体、目标、模型版本、评分时点及期限留值，并保存 purpose、permission_id、available_at；prediction_input 直接关联实际输入|P2 预测服务只读已发布的未过期分数。0–1 的复购概率沿用 score；预测金额等连续值须另有类型/单位合同。独立留出验证，标签未成熟或订单覆盖不足不能填零|
|强化学习或其他策略优化|模型训练产出版本化的策略（model 与 strategy），每次服务选择写 decision/candidate。第一阶段规划记录上下文版本、可行动作、选中项、顺序、机会、真实后续事件。已知选取机制时留条件概率；观察不到时留未知。P1 记录真实的业务结果/outcome。P2 用 dataset/example 固定状态→行动→奖赏→下一状态的轨迹|策略服务按许可和品牌规则执行。模型估计、实际选择与奖励独立可查。训练某个策略无需给消费者档案增加“强化学习结果”字段|

策略扩展的物理落点为：opportunity 增 action_key text、可空 policy_model_id、context_snapshot_ref、candidate_set_ref、selection_probability、probability_source、slot_condition；概率限定 (0,1]，按真实记录策略存，全排列用联合概率或逐位条件概率。上下文及候选清单指向同 K、不可变、可解析的授权快照（按事件定义存 receipt/fact；无完整集合标 partial）。P1 的 decision 加 decision_key、context_receipt_id、candidate_set_receipt_id，采用业务唯一 (K,decision_key) 关联 P0-A 原始机会；candidate 记录具体动作、资格、排除理由、是否选中和版本，支持“展示内容”“澄清”“不展示”等动作，后两项允许无 object_id；保留同决策位置唯一与按动作键去重。opportunity 保留给有对象、可能展示的机会；无对象的服务行动写响应事实。assignment.probability 只说明实验分组。确定性旧策略只支持观测到的选择，缺失整组候选或概率的数据不能用于要求这些信息的离线策略比较。

P2 在 example 上按 dataset.task 增 decision_id、next_decision_id、episode_ref、step、action_key、reward_def_id、reward_value numeric、reward_observed_at、terminal_reason（允许按任务为空），同域同主体关联，序列唯一 (K,dataset_id,episode_ref,step)，监督任务保留原主体/时点唯一约束，轨迹任务独立唯一。多项延迟收益按经批准的获知窗口汇总，保留支持的 outcome IDs 与修订；断访、窗口未结束、已核实无结果分别编码。逐人评分直接通过 prediction_input 追到原始输入，不建立推理用的样本或样本集。这些学习用的轨迹结构只在 P2 启用。

<a id="processor-contract"></a>

### 同一业务任务的计算合同

**任务和运行分开。** 复用 `definition` 的稳定 code + version 定义业务任务。增加 interpretation、prediction 域，与现有/已提议的 property、feature、attribute 等域配合。schema_spec 固定主体粒度、输入种类及时间边界、输出类型和枚举、单位/分数含义、未知状态、允许用途与有效期。实时或批量属于时效合同，可以为同一任务设置响应时限、迟到处理和过期策略。若合同表示概率，还要固定目标事件、预测窗口、验证口径。单轮意图、当前主体特征和未来事件预测各有独立定义。相同定义版本可被多个处理器执行。

**运行来源。** `run` 增 definition_id uuid（执行该类任务时必填）、executor text、method_spec jsonb、processor_spec_digest bytea、mode text（serving/shadow）、trigger_kind text（request/event/batch）、可空 model_id。definition_id、model_id 均为同 K 外键。executor 标识运行环境，如品牌服务或 KNIME；method_spec 登记有序步骤、规则/模型版本、工作流制品版本与提示模板修订，按实际方法填写。复合工作流可同时有规则和模型。模型实际调用要有受控的版本记录；纯规则无需创建模型。原始材料只存引用，是否允许送至某个处理器单独按用途及来源核验。作业幂等键包含任务版本、输入版本、处理规格摘要与用途；运行尝试仍复用 job + attempt。

**写入接口。** 各处理器交回任务版本、业务对象和时点、实际输入版本引用、run_id、候选值或 unknown 及原因。由品牌后台统一校验、决定落表，拒绝跨范围、错类型和不符时点的输入。对同一业务对象采用同一合同，算法替换不改变 API 响应形状。结果表依业务定义分流：

|问题和资料粒度|物理关系与必要差额|
|---|---|
|这一轮表达了什么？|interpretation + interpretation_input。同一收件可有不同处理规格的候选。答复使用 used_interpretation_id 钉住所用版本。|
|对主体当前的某项特征有何推断？|evidence(kind=inferred)，通过 profile_current 按用途取已采用值。对该 kind 增 processor_spec_digest、input_digest 和 revision，按 (K,subject_id,object_id,definition_id,purpose,observed_at,input_digest,processor_spec_digest,revision) NULLS NOT DISTINCT 唯一；重试复用相同修订。把原按 source_rev 的唯一约束限定于相应直接来源，两个处理器可同时解释同一批事实。沿用原有单次解释的 interpretation_proof；多事实推断补专属 inference_input 分支，PK(K,evidence_id,slot,ordinal)，每行以一个有类型的 FK 指向实际采用的原件、转写、事实收件、可用证据或特征快照；允许一组输入支撑一个推断。按入边校验同主体或有效绑定、同用途及可知时间，禁止循环。父收件标推断作业来源或关联已有输入收件；不得增记一次消费者动作。SQL 的确定性观察/聚合仍按定义进入 fact/feature。|
|预测未来会发生什么？|prediction 保存 definition_id、purpose、permission_id、run_id、processor_spec_digest、input_digest、revision、state，以及使用模型时的 model_id。删除 12-16 草案中评分行上的 dataset_id，不设 input_example_id。重试唯一键为 (K,subject_id,object_id,definition_id,purpose,as_of,horizon,input_digest,processor_spec_digest,revision) NULLS NOT DISTINCT。prediction_input 直接保存实际输入版本，字段和 FK 见下节。任务规定数值、类别或概率及其单位；概率在 [0,1] 内，覆盖不足时 unknown、值空并记录原因。每一分数只按自己的任务定义解释。|
|商品或行动的结果|商品抽取进入 attribute，沿用来源、版本与审核；实际行动写 decision/candidate，真实结果写 fact/outcome。任何候选推断均不能直接覆盖这些事实。|

**候选与业务采用。** 对 interpretation、inferred evidence 和 prediction 增同语义的采用字段 adopted_from、adopted_until（timestamptz 可空）、adoption_policy_rev（采用时必填）。候选默认无采用区间；按 K、任务版本、用途、业务对象限定同一有效时点最多一条被采用。意图按收件，当前属性按主体/可选对象，预测另含目标与预测窗口，统一可空键判等。发布事务串行关闭前一区间并开启新值，补充不重叠区间约束，保留历史与显式撤回。上层读取同时校验适用时点、获知时间、有效期、采用区间、来源许可与身份；无合格结果返回未知。定义允许多值时，一组值作为一个候选。影子结果只能进入对照读路径。同一输入、合同和用途可多方法对照，输入范围不同须显示差别；采用规则可以指定主方法、合格的备用方法及冲突处理，不跨方法直接比较未经对齐的置信度。

**模型与策略引用补充。** 模型提取的商品属性需能追到具体 run；训练来源与运行属于模型版本；学习型策略需能追到实际使用的模型。逐人评分的证据通过 prediction_input 直接引用。具体建议、字段和按阶段读法见[学习结果的结构与使用](learning-results.md)。

**6 · 品牌素材和发布。** `external_message_version` 用 PK(K,id)，稳定唯一 (K,platform,account_ref,message_ref,variant_key,language,source_revision)，这些原生键为 text，缺变体使用明确的单版本命名空间；campaign_ref text、content_digest bytea、safe_content jsonb、audience_refs jsonb、exclusions jsonb、available_at、expires_at、connection_id uuid → connection。记录源状态和覆盖，旧内容不被新修订覆盖。`content_publication` 用 PK(K,id)，FK(K,message_version_id) → external_message_version，FK(K,object_id,revision) → 本地已审批活动/内容的 object_revision，放置 placement text、purpose text、approved_by uuid、starts_at、ends_at、revoked_at?。用本地已发布活动/内容块的稳定键定位映射并校验同品牌、渠道和范围，按 (K,placement,starts_at,ends_at) 查有效发布；同一消息版本、位置、对象版本和时间起点唯一。源撤回、未发布、排除未知均不对个人接续展示。真实外发仍由 P1 独立验收。

**持续同步的基础合同。** 每个获准品牌、店铺及来源账号可独立保存 Campaign 标识、来源状态、修订、来源更新时间和本站获知时间。活动可先于消息、模板、经营方案和站内位置登记；受众版本及消息版本分别引用同一来源活动。导入批次保存初始/增量/对账、游标、覆盖及最后成功水位。重放同源修订幂等，读取不完整时保留未知。仅作参考的活动可长期没有 content_publication。反向同步按独立目的端授权与 delivery 回执核验。这里确定关系及约束；具体表名与字段仍由 H02 整合，三类入口的映射另行评审。[本轮定案](klaviyo-campaign-content.md#ongoing-campaign-sync)

**品牌经营方案的物理边界（候选）。** [人群经营方案](klaviyo-campaign-content.md#brand-initialization)先于展位选择。一条经品牌复核的方案版本，关联同品牌、店铺、源账号的受众版本及一个或多个 Campaign / 消息证据，保存经营目标、证据来源（上游明示、系统建议、品牌确认）、接受/仅参考/待补/忽略及确认时间。未确认的导入草稿不能占用已批准策略。每版允许零至多个动作，各动作指明类型、必要对象/权益、入口、可用状态与原因；“仅了解策略”可没有 placement 或素材。待整合时再定草稿表和动作关系的物理名，按源版本及行动键去重，重试不得覆盖品牌判断。

首轮最小改动是保留现有 content_publication 作为 Banner/内容的发布分支。P1 已批准的商品排序、提示已存在的权益等动作复用 hi.strategy 的按位置版本并引用同一方案与行动；旧 strategy.placement 和 approved_by 必填，不能借它存取未审草稿。商品分支须引用本店已核实的对象或集合及可调整的位置；优惠分支引用已授权业务系统的权益规则和已核验的领取/核销状态。hi.offer 原来表达商品报价、币种与供给，不承担个人券账本。只出现优惠文案时保留证据，不产生领券或发券事实。单次服务用 decision/candidate 及真实业务结果记录所选动作和归因；消费端未到访可无 decision。该调整是设计评审，不含新增发券服务、生产配置或权益发行。

**本轮候选修订 · 来源活动、素材与受众分别定版。** 实际操作见[原生 Banner 与活动受众](klaviyo-campaign-content.md#native-banner)。建议复用现有活动、Banner 内容块及图片资产。草稿记录所选消息版本、原区块/主图/链接引用、映射版本、本地编辑修订和经校验的原生目的地。已批准的本地 Creative 对应不可变 object_revision。来源的必需适用条件无法在现有组件表达时保持草稿。按品牌、店、源账号、来源版本、目标入口与本地草稿身份去重同步；同一来源可被品牌明确用于不同市场或不同草稿。已有人修改的草稿收到源改版时保留两版差异。

对受众增加一个由多个消息共用的候选版本对象 `hi.external_campaign_audience_version`。PK(K,id uuid)，来源 platform、account_ref、campaign_ref、原受众分支键（固定版本仅有活动级时用明确的活动级键）、source_revision 构成业务唯一键；另存经核来源的 include/exclude 引用、digest、coverage、observed_at、available_at、valid_until、withdrawn_at。每个引用固定角色、群体类型、该账号稳定群体 ID；保存源快照并校验引用可解析为同域 hi.segment 的 group_ref（类型为 Segment 或 List）。无法解析的分支保留 unknown，不能投递。原 external_message_version.audience_refs / exclusions 如保留只作为同步原证据，正式判定以受众版本为准。资格引用规则版本，成员取该人截止判定时可知且仍有效的 hi.membership / membership_batch。

在 `hi.content_publication` 加 audience_mode、source_audience_version_id、local_restriction_revision（可空），与已批准本地 Creative 版本、source message/variant 版本并列。来源受众模式下以范围、源账号和 campaign_ref 的复合关联校验两个来源版本同属选定活动；发布时核对适用变体、语言、店铺与市场。本地限制与来源资格取交集。现有本地活动保留原有受众模式；带外部受众标记的发布一旦映射不齐必须跳过。不能将“本地规则为空”交给旧链按 All 处理。正式入口及预览均在排序和限五张前完成资格判断，缓存按实际本人会话代次、渠道、市场及规则/发布版本隔离。P1 决策可追到本次采用的成员观察、受众版本、本站内容修订和理由；发布记录不预存全体个人名单。上述关系是候选字段，待 DDL 合并、隔离验证与 C01 验收。


<a id="brand-learning"></a>

### 一次品牌训练与多次个人评分

[逐人评分的候选字段 SQL](candidate-prediction.sql)给出 prediction 和 prediction_input 两张目标表，替换已归档的 12-16 评分段。仅供审阅，尚未整合或执行。

**何时用哪些表。** Phase 0 只定义结构。产品上线采集时，优先启用授权、事实、原件、目录版本、定义与证据链，保留每个来源的覆盖起点。现阶段没有可供此次训练的真实样本，不建训练/测试集、不训练、不生成模型评测或个人预测值。未来对同一品牌的消费者群体学习时，须具备目标所需的历史输入和可核验答案。例如复购要有同店的先前购买、完整随访及支付/退款状态，预测某项明确偏好要有可靠的声明或其他获准标签。没有答案的日志仍可做行为统计。不同目标分别检查覆盖情况，不用项目当前人数作固定门槛。

|数据对象|建议字段与键|一行的含义、写入时机|
|---|---|---|
|现有候选 `hi.definition`、`hi.definition_input`|definition 使用 PK(K,id)，稳定键 domain、namespace、code、version；保留 schema_spec jsonb、valid_from、retired_at、previous_id。增加 feature_set 定义域，复用已提议的 dimension 域；definition_input 以 output_def_id、slot、input_def_id 指定有序输入（顺序、类型、缺失约定写入版本合同）。发布时固定字段、顺序、窗口及规范化合同的摘要|一个可复用的特征、特征集合、输出目标或维度的版本。修改窗口、单位、证据规则或目标含义时追加新版；仅归类/展示的维度可直接用定义元数据|
|现有候选 `hi.feature`、`hi.lineage`|K、subject_id、definition_id、object_id?、purpose、as_of、available_at、watermark、coverage、类型化值、revision、expires_at；lineage 指回实际证据及修订|某个主体在某时点可知道的一项行为特征。SQL 按获准需求从正式事实增量计算或按需计算。不同版本并行，不把今天知道的退款或新绑定身份倒填进昨天的输入|
|P2 拟增 `hi.brand_model_version`|PK(customer_id bigint,id uuid)，FK customer_id → public.customer；UNIQUE(customer_id,model_key text,version int)。task_code、task_version、input_contract_digest bytea、output_contract_digest bytea、artifact_ref text、artifact_digest bytea、format text、runtime_version text、state text、created_at、activated_at?、retired_at?、evaluation_ref?；训练溯源用 build_channel、build_scope_id、build_run_id 组成同品牌 FK → hi.run(K,id)。制品与训练运行是成功产出后登记的必填信息；评估引用在实际评估产生后填写|一行是一家品牌针对某项任务训练得到的一个模型版本。制品存私有对象存储，包含可执行的模型参数或树结构及配套预处理；不可变制品清单标明输入名称、顺序、类型、缺失处理、输出类别或单位。数据库存定位、校验及发布状态|
|P2 拟增 `hi.brand_model_scope`，复用本地 `hi.model`|PK(customer_id,brand_model_version_id uuid,channel text,scope_id uuid,role text)，role 为 train/evaluate/serve；两组 FK 分别指向同一 customer_id 的品牌模型版本及 hi.scope(K)。local_dataset_id uuid? 经 (K,id) 指向未来已冻结的 hi.dataset；train/evaluate 记录实际数据来源，serve 允许为空。每行含 contract_digest、approved_at、revoked_at?。hi.model 增可空 brand_model_version_id，品牌模型的本地使用必须命中同 K 有效的 serve 关系；登记本地任务合同及相同制品摘要。本地部署状态与品牌级模型状态共同生效|一个品牌可用自己获准的多个店/渠道的同口径资料训练一次，再将同一制品发布给获准店铺。本地 model 是该范围使用这一版本的记录，制品无需重复上传。模型输入有同名不同义、单位不兼容时必须先完成版本映射|
|P2 评分 `hi.prediction`|PK(K,id uuid)，subject_id uuid、definition_id uuid、model_id uuid?、run_id uuid、purpose text、permission_id uuid、as_of timestamptz、horizon interval、available_at、expires_at、state text、score numeric?、reason_codes text[]、revision、input_digest、processor_spec_digest；业务采用时记录 adopted_from/adopted_until 与规则版本。K 加 id 的复合 FK 指向主体、定义、模型、运行；许可 FK 还核主体及用途。索引 (K,subject_id,definition_id,purpose,as_of DESC)；全局任务与跨店读取禁止依靠单个 scope_id。无 dataset_id、无 input_example_id|一行是某品牌某范围内，对一个主体、一个任务、一个时点的一版预测。品牌批量评分可共用一次运行。每个主体的输入证据和结果各自可追溯；缺数据允许 unknown|
|P2 评分依据 `hi.prediction_input`|PK(K,prediction_id uuid,slot text,ordinal int)，FK 到预测。feature_id、evidence_id、receipt_id、source_id、transcript_id 五种 uuid 外键恰有一个非空，均带 K 并指向具体不可变版本。相应父表补同 K 版本唯一键；按输入 ID 建反查索引。登记获知时间并检查输入在评分时点已可用、归属与用途有效|某条预测实际用了哪项输入。评分与输入关联原子发布；无合格输入可留带原因的未知状态。普通评分不写 hi.dataset / hi.example，也不必先创建训练表才能保持关联|
|主体属性与业务读取 `hi.evidence`、`hi.profile_current`|当前属性推断以 (K,subject_id,definition_id,purpose) 定位，保留 kind=inferred、类型化值、run_id、来源证明、observed_at、available_at、valid_until 和采用状态。预测保留在 prediction；档案服务按需联查已采用的预测，并返回任务、时点、有效期、性质与出处|一个“现在的属性推断”和一个“未来的概率”可在同一档案页分项显示。消费者个人服务按核验身份读取。品牌总体视图按同一版本统计分布，并返回覆盖数、未知数、统计单位与截至时间|

**范围和权限。** 前述 K=(customer_id,channel,scope_id) 仍是行为、证据、特征和个体输出的范围键。上表两个 brand_model 关系是品牌级制品及其适用范围的例外，不开放跨品牌事实读取。品牌训练作业凭获准范围清单逐店读取具备训练用途的时点输入；协调运行所在店不因此获得其他店原始数据。正式建模时冻结来源范围、数据版本与清单摘要。拟发布的制品对照训练来源、时间外评估及获准投入使用的范围。两种角色的 RLS 及受控写入分别核品牌和店。品牌级学习可以覆盖同品牌的多个局部主体，不自动证明两家店的两次访问属于同一个人；无可靠映射时按卡、会话或店内主体报告，不能对外报成品牌去重人数。

**模型投入使用与更新。** 训练任务先产生可加载的制品，评估通过后由品牌发布版本。后台评分任务加载核验过的制品，为每个有资格主体读取当时的特征，写入当前属性证据或未来预测。档案/分群/推荐只读取本用途已采用且有效的结果，不需要在请求中现场训练。改进特征集合时发布新定义及新集合版本；输入合同不兼容须重新训练兼容版本，保留旧模型依赖的旧输入。仅修改档案展示分类或阈值时，可发布新的维度/规则版本并从原证据重算。分别保留旧输出、实际采用区间和过去对消费者作过的决定；真实数据日后支持比较后再决定是否切换，效果改善尚待验证。

### 原话留存与重算的边界

**已确认的第一阶段要求。** 所有正式提交的原话、原始录音都保留为事实。原件表 `hi.utterance_source` 保存文字密文或私有音频文件版本的索引；转写表 `hi.utterance_transcript` 关联同一音轨。解析用复合外键引用实际读取的输入。旧 public.hommio_event 已保存的 query 只作其来源能证明的记录。逐字段约束、原件写入与校验顺序、留档和分析的权限边界、历史缺口及 P0-A 验收见[原始表达合同](source-utterances.md)。

## 部署前的验收与回退

- **安全与规模。** 继承同域复合键及分职责角色。所有个人数据关系采用强制 RLS，读 USING、写 WITH CHECK，并在服务入口核用途、许可、身份代次和撤回；品牌、会话或权限变更后缓存立即失效。权限不从客户端自报的品牌或数据库会话设置推导。事实按 received_at 划连续 UTC 月分区，收件幂等索引独立于月。首批解析与证据采用非分区关系加按范围/来源时间索引；容量演练后若需拆分，先保留全局唯一登记，再把分区键带入引用。按许可、主体和输入版本建删除反查；删除链包含分析快照、向量、评分输入关联与排队任务，并保留最小审计。
- **历史。** 有可靠来源键和许可才增量回放。旧点击缺 search_id、旧答复缺规格修订、旧卡缺时点身份时均标 unknown。旧文案或推断不能被回填为消费者操作。获准期限内用来源重发键防跨月重复；到期后用来源水位与最小删除屏障阻止重新导入。无法证明可重放时标出覆盖起点。
- **先后次序。** 先复核缺迁移、源授权及原功能基线；再验证收件与清单子变化、意图与回复、按时点的授权及读取。候选 DDL 必须合并多输入 FK、来源证明、分区与保留期后才申请隔离库安装。P0-A 旁路采集、对账通过再让内部预览读取；P0-B 验成员变化；P1 验真实曝光、订单/退款及对照；P2 验时间切分、训练用途和策略可评估性。回退先关新读取和任务开关，恢复现有业务路径，保留原授权的待处理水位与历史；不把分析结果反写旧操作。
- **必须实际通过的用例。** 同一动作跨月重发仍计一；清单同批两条按条计二、按批计一；两版解析仍只有一个问题且 R 始终引用原版本；先换绑再重算不会把共享问题给新本人；撤回后旧版本不能复活；产品仅在搭配建议提到香草时不能答称有香草款；返回后未渲染不计曝光；无上下文/概率不能宣称可比较新策略；晚到退款不能进入过去时点的训练特征；模拟外部不可用时，原业务仍可完成。验收需正式 API、隔离环境及非空代表性数据，未在本次执行。
- **涉及模块。** 消费者端 CardLayout、CardQuikr、For You、Shopping、Survey、Store 等入口透传关联键和发生状态；Brand Hub 的 consumer-cards、消费者活动及清单/问卷 RPC 延续业务合同。新增或扩展的职责为采集任务、语义处理、商品版本发布、内部档案与指标读取；接入新的 `hi` 表前需构建相应 DB 迁移及验收。H01-R、H02-T 的原功能、延时、权限和回滚证据仍待补，本次不标开发、测试或部署完成。

**本轮验证范围。** 文档静态核验通过。按事件键逐行比对 84 项及每项 7 个原字典字段，未丢失阶段、归属或去重口径；原候选清单 50 个对象均能在处置表中找到。前次版本的两份主文档及工程入口链接已核对。目标库结果为单次只读系统目录快照。 尚无新业务链、数据库安装或模型效果验收。

2026-12-17 · H02-S 已定来源活动的独立归档位、批准时固定的版本组合和受众历次收紧的物理差额，见[小陈的逐步示例和验收单](campaign-banner-revisions.md)。

2026-12-17 · H02-S 来源归档位、批准版本组合、品牌/渠道/市场复合约束和撤回索引已合入候选 DDL；两种提交顺序按来源首版行串行裁决。 [发布竞争、物理差额与验收](publication-race.md)

H02-S 已细化同一授权的完整水位读取、迟到修订与来源证据期限。见[同步进度合同](klaviyo-sync-progress.md)及[双向接口图](klaviyo-interaction.md)。

2026-12-17 · H02-S 新增点击外发字段与幂等合同。P1 需把稳定目的账号、首次收据、一次请求摘要、逐次尝试、accepted_at、verified_at 和远端 event ID 关联在同一投递；这是后续物理整合差额，见[小陈点击「香草新品」](klaviyo-banner-click.md)。
