# HOMMIO Intelligence 库表设计总册

**当前验收状态（12 月 17 日后续）**　同号多店、换人重绑、原业务三态、角色与恢复均已在本机实测。完整等效签核等待旧系统结构导出。以下早期记录保留其当时的验证范围。[本轮结果与剩余差额](exit-local-acceptance.md)

**适用范围**　H01 审定范围内的旧业务对象，加上五阶段路线中的设计对象。全量索引共 **253 项**，其中 166 项为目标公共库的审计对象（163 表、3 视图），87 项为新增、派生、缺件或后期候选。字段定义会随阶段演进。本册、图谱与版本化 SQL 一起维护。[可搜索的逐表设计](table-atlas.html) · [功能与恢复矩阵](exit-object-matrix.csv) · [Roadmap](../ROADMAP.md)

打开图谱，选一个模块或输入表名。例如搜 hi.interpretation，可以看到本轮问答记录的字段、外键、读写者、谁依赖它及修改影响。查看公共商品表时，旧表字段和拟增加的来源约束分开展示。历史 SQL 保留当时的约束与权限，只用于工程对照。所有“受控读取”项是查询合同。

图谱已在本机浏览器验证。首页列出 253 项，模块筛选、按表名查品牌模型版本、从外键跳转关联表均可用。

**本机实测范围**　[本机数据库与 Supabase 一致性](local-parity.md) 区分已经运行的基表、尚未安装的未来对象与完整服务的待验项。[购物清单实测](local-list-readback.md)记录了冲突修复、消费者修改与品牌读回。

## 数据从哪里进，结果从哪里读

![按功能组织的数据库设计图](module-flow.svg)

下图标明跨模块的业务流向；逐表物理外键方向、字段与组合键以图谱所列 DDL 为准。背景、品牌、渠道、店、用途与当时可用的来源是每次读取的条件。[模块外键总图与处置图](exit-diagrams.md)

```mermaid
flowchart LR
  S[原业务 · 卡 / 商品 / 清单 / 事件] --> R[receipt 收件]
  P[subject / binding / permission] --> U[receipt_use 逐用途]
  R --> U
  R --> F[fact / list_delta / utterance_source]
  F --> I[interpretation 当轮理解]
  F --> E[evidence / feature 长期依据]
  I --> A[answer_basis 与回答事实]
  E --> V[profile_selection 属性采用]
  E --> M[membership / member_change]
  X[外部账号 / 同步批次 / 活动与群版本] --> E
  X --> M
  X --> B[content_publication 本站已批准版本]
  O[object / variant / attribute / offer] --> A
  I --> D[decision / candidate 服务选择]
  V --> D
  M --> D
  B --> D
  O --> D
  D --> Y[opportunity / fact / outcome]
  F --> T[delivery / delivery_attempt 回传]
  Y --> L[dataset / example / brand_model_version]
  L --> Q[prediction / prediction_input]
  Q --> D
```

## 按消费者或品牌操作查表

表中 public 名称保留原前缀，其余简称指 hi 下的候选对象。一项新处理只应进入获得相应用途依据的分支；“影响”包含读取依赖，并不意味着每次操作都要写这一组表。

|功能与粒度|写入或复用的业务事实|后台处理及谁读取|原功能的修改影响|
|---|---|---|---|
|卡、会话、个人与同店多市场|hommio_card、hommio_device_session；scope、market_route、route、subject、binding、external_identity|permission、actor_grant、control、audit、tombstone 约束按主体和用途的读写；receipt_attribution 为历史动作另留个人归属证据|同卡两设备可共享清单；换人不得继承前人的档案；同店换市场保留已核个人，供给和价格按市场核验|
|消费者行为、清单、原件|hommio_list_item、hommio_list_operation、hommio_event；receipt 收一次、receipt_use 分用途、fact 留事实、list_delta 留已提交变化；utterance_source 留逐字文本或音频引用和摘要|utterance_transcript 是派生转写；list_proof、job、run 支持异步核对；品牌按卡/店读回|重试或 409 不多记；先恢复原购物功能；后台与第三方故障不阻塞消费者|
|Quikr 及服务|receipt → interpretation、interpretation_input；真实答复另记 fact、answer_basis|当前问答读取仍在时效内的解释及有据的商品、FAQ 或服务说明；已有长期属性只在适合的任务中提供上下文|需要区分是否有货、订阅操作、订单求助和购买建议。回答一次不等于曝光、解决或成交|
|商品、分类、内容及检索|hommio_product、concept、object、object_revision、variant、attribute、offer、edge|拟用 document、model、embedding 编商品/内容/分类向量；retrieval、hit 记录召回；当轮需求向量按需计算，need_vector 仅在获准跨次使用时持久化|同号跨店、不同规格、已下架需先过滤；语义相似不表示可售。商品规格保留独立表|
|画像、特征、维度、问卷|definition、definition_input、evidence、feature、lineage；question_map、survey_proof、external_proof、interpretation_proof 固定各类依据|profile_selection、profile_selection_input 记录采用/冲突/更正；profile_current 按权限及双时点生成属性视图；首次真实多输入推断才启用 inference_input|可先有主体而无个人属性；声明可直接作证；维度按业务定义复用数据，不强制每个事件先算维度|
|动态人群、来源受众|segment、rule、evaluation 用于本地动态规则；group_ref、membership_batch、membership、member_change 记录外部群与成员历史|member_current 返回当前资格与最近确认；campaign_group_ref 绑定名单、分群和纳入/排除|来源一次没查到、分页断点与明确退组分开；缺少排除项证明，回退普通内容|
|Klaviyo 及品牌运营|connection、capability、sync_batch；external_campaign_version、external_campaign_audience_version、external_message_version 保存源版本；content_publication 关联 hommio_campaign 和本站素材版本|Brand Hub 审核后才在 For You 用本地素材；策略读取同店受众资格、时效与批准版本；个人权益另查可信业务系统|来源 Campaign 可以对应零条本站发布。归档停显，素材更换或放宽受众需按已定规则复核|
|品牌数据交付|destination_mapping、delivery、delivery_attempt；按用途关联原收件、个人权限、外部身份和发布|独立 worker 发送/查证；后台从冻结请求、202 和远端读回分别计数|品牌同步不应阻塞点击。初版候选 DDL 只覆盖 Klaviyo Banner 点击；画像和分群写回还需新映射及验收|
|推荐、实验和商业效果|strategy、assignment、decision、candidate；opportunity 和真实 fact 区分机会/可见/点击；order_revision、outcome 承接实际订单与退款|消费者服务读已批准策略、短期意图、供给、获准属性/人群；品牌效果服务按对照与净结果汇总|旧位置/活动顺序和普通回退可复验；点击不能直接记作支付；退款与服务解决有不同结果合同|
|品牌学习、个人预测和换版|dataset、example、example_input 冻结真实获准样本及输入；brand_model_version、brand_model_scope、model 绑定品牌模型和允许用在哪些店|prediction、prediction_input 保存按任务及预测时点的分数、未知原因和输入；run 标明实际处理器。推荐服务只读有效且已采用的版本|不会为每个候选制造标签；评分不改真实会员身份，也不自动创建券；模型退役后仍能追到当时选择|

**物理文件的使用顺序。** 先核当前数据库公共键，再审阅 [公共前置](candidate-public-keys.sql)、[基础](candidate-foundation.sql)、[画像与成员](candidate-profile-membership.sql)、[商品归属后置](candidate-product-scope-post.sql)及[分区模板](render-fact-partitions.py)。P1 的[投递三表](candidate-delivery.sql)单列。后期还有[历史阶段稿](../2026-12-16/candidate-later.sql)、[修订评分表](candidate-prediction.sql)和[品牌模型字段合同](foundation-physical.md#brand-learning)。安装范围以该阶段实际需要的对象和依赖为准。

## 如何区分眼前意图、持续任务与长期偏好

小陈 tap 后问“有没有香草口味”。当前可确定的是他在查口味或供给，还不能确定他想买、替谁买、是否一直喜欢香草。这三件事要分别回答。

|问题|HOMMIO 如何判断及存储|什么时候能用、什么时候退出|
|---|---|---|
|**他现在需要什么服务？**|原话/原音保存在 utterance_source，本轮 interpretation.payload 拆出询问动作、目标任务、对象、flavor=vanilla、硬条件与歧义；interpretation_input 留实际上下文。receipt_id、subject_epoch、definition_id、run_id、revision、state、effective_at、available_at、valid_until 固定本轮解释|服务读取时核主体、会话/轮次、目的和更正状态，并要求 effective_at ≤ 读取时点 < valid_until，available_at ≤ 已知时点。回答可明确当地目录里哪些规格是香草或继续澄清。真实答复、可见和点击分别记录|
|**这件事是否跨会话仍待办？**|“下周聚会前要买香草”可标记目标对象、截止、用途和未完成；有绑定到具体事项的真实清单或确认才作为持续任务依据。清单事项使用 list_delta；其他任务首期只能保留原表达及有时效的解释。跨会话非清单任务的通用状态机尚未定稿|后续仅在身份及用途允许、目标未完成且仍有效时提示；取消、完成、过期或换人即退出。单独一次查口味不建立长期购买计划|
|**这是否是小陈的稳定偏好或习惯？**|“我通常买香草”是明确自述，保留声明来源。真实跨会话选择/复购是观察；按版本化 definition 的窗口与覆盖计算 feature，lineage 可追到原始动作，扣除重试，考虑退款、更正和相反证据。profile_selection 采用后才通过 profile_current 读取；冲突或不足可保持未知|同一轮反复提问不能算多次独立支持，共享卡只能先产生卡级认识。不同品牌独立定义规则与验证阈值；新证据触发复算，旧值到期或失效即停止使用。今天明确说“给朋友选巧克力”时，本轮巧克力需求优先|
|**未来一段时间可能做什么？**|P2 prediction 记目标、预测时点、窗口、分数或 unknown、使用的方法与证据。监督模型、适用的 GPT 或工作流遵守相同输出合同|概率不等于消费者已经表达该意图；只在对应策略内作补充。如果没有可靠数据，不生成已知分数|

[Quikr 结构化拆分及服务选择](quikr-vanilla.md#intent-context) · [证据、选择和失效](profile-membership.md) · [模型与结果](learning-results.md)

## P1 与 P2 设计到哪一步

|阶段任务|牵涉的物理对象或合同|成熟度与下一项验收|
|---|---|---|
|P1-REC 智能推荐|interpretation、feature、profile_selection、membership、variant、offer；document、embedding、retrieval、hit、strategy、decision、candidate|基础输入有候选 SQL；召回、策略和排行有历史 SQL 草稿，须按当前店域、服务动作和权限重整，实测超时回退、硬条件、四类向量及多路召回。旧候选与现行 opportunity/fact 的 decision_key 须验证可对账|
|P1-OPS 个性化运营|源活动/受众/素材版本、content_publication、strategy、assignment、opportunity、fact|来源关联 Banner 有物理稿。商品列表和已有权益的批准、撤销、频控和停止展示需按入口补齐验证；优惠文案不能当成已发券|
|P1-SYNC / P1-API 品牌同步与标准交付|connection、capability、sync_batch、external_identity、channel_consent、destination_mapping、delivery、delivery_attempt|单一点击写回有物理稿。完整同步的画像更新、成员变化、REST/Webhook/文件导出与渠道授权尚待逐接口定版。验收要有字段许可、幂等、清理及目的端查证|
|P1-EFFECT / RELEASE 商业验证和首发|assignment、decision、opportunity、fact、order_revision、outcome|实验分流与结果有历史草稿，订单修订是字段合同。须确定分配单位、观察窗、净额/币种、退款、多次触点、成本与对照。不以单个点击或收入总额宣称产生增量|
|P2-DATA 训练样本|definition、feature、lineage、dataset、example、example_input|样本和数据集有旧 DDL；实际输入关系有字段合同。待有真实历史，按人/时间切分，只用当时已知的数据；退款迟到、未满观察窗和缺覆盖不作负例|
|P2-LOOK 相似人群|group_ref、membership、feature、dataset/example、brand_model_version、brand_model_scope、model、prediction、prediction_input|可复用同一套评分表，task 区分 Lookalike，取获准种子人群和双方可观测特征。尚缺标签规范、偏差/覆盖验收、阈值版本和签收；得分与真实入群记录独立|
|P2-REPEAT 复购预测|order_revision、outcome、feature、model、prediction、prediction_input|评分/输入已有修订字段 SQL，未与完整模型资产一起安装。品牌级、商品/规格级及 7 天/30 天目标分别定版，用支付/退款形成权威标签，比较时间外基准与校准|
|P2-LEARN 持续学习|run、dataset/example、brand_model_version、brand_model_scope、model、prediction、decision/outcome|品牌模型制品地址、摘要、版本及可服务的店有合同。仍需评估/漂移指标的持久化和阈值审批、灰度采用及回退验收。feature_set 定义域在后续建议中出现，当前 definition 的 CHECK 尚未允许该值|

**结论。** P1 的基础数据和部分可安装结构已有，整套智能推荐、运营、交付与商业验证还未达到可上线状态。P2 的任务、输入、模型制品、评分和消费关系已有设计；只有部分对象达到字段或候选 SQL 级，尚无训练结果、真实评分、效果评测或上线模型。第一阶段必须先留下获准的原件、作用域/身份、用途和版本、发生/获知时间、机会/可见/点击差别、真实订单修订及来源覆盖。策略或实验启用之日起再保存实际分配、候选和决策版本，不补造历史曝光或对照组。

- H05 商品与规格现在单独保存活动商品引用与历史来源。当前可查规则、空库恢复结果及旧唯一键的兼容边界见[商品生命周期](p0a-product-lifecycle.md)。
