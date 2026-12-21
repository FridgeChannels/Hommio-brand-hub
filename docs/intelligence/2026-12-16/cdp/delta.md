# 物理差额建议｜按最小改动评审

[一页结论](README.md) · [工程核对](evidence.md) · [关系图](model.md) · [验收](plan.md)

**状态**　以下均为设计建议，不是迁移或数据库已实现能力。优先列出相对于 [候选核心 SQL](../candidate-core.sql)、[A1/A2 约束](../phase0/candidate-integrity.sql)、[后期候选](../candidate-later.sql)的差额。表名暂用 hi。首批仍按 [原 27 步](../phase0/manifest.csv)拆分，以下替换其中涉及的设计假设，不能直接执行原草案。

## 1　所有改动采用的键和权限

- K = customer_id bigint、channel text、scope_id uuid。scope 表示登记卡或店铺的业务归属域，平台连接用 connection 单独表达，不为 Klaviyo 再造一份同店个人。一个账号服务多店必须经显式来源路由；多店同人默认分开统计。跨范围去重、家庭和联盟不启用。scope 里原有 provider/account_ref 限定锚点，不随营销连接轮换重建主体。
- 下表所有时间字段均为 timestamptz，失效前 revoked_at/cleared_at、批次未完成时 completed_at、未回执时 verified_at、初次写入的 supersedes 和 replaces_id 可空。未单列的新增实体均为 PK(K,id uuid)，包含 created_at timestamptz，均有 FK(K)→scope。id 型外键均带 K；需要证明同人、同来源、同用途的引用，再包含相应列，并在父表增加对应 UNIQUE。除明确可空均非空。历史时间均 timestamptz，区间左闭右开，开区间 end 可空；CHECK end > start。时间不能用写入顺序代替业务顺序。修订 revision bigint > 0。
- 全部新关系启用并强制 RLS。无 anon、authenticated、通用 service_role 直接读写。角色按 identity、ingest、publish、reader、delivery 分工，写入有 WITH CHECK，读取有 USING。事务内由可信服务解析操作者及 actor_grant、已登记范围、用途与有效期。原候选仅比对会话中的品牌/渠道/scope 设置，不能把这些设置当成授权本身。缺值拒绝，连接池不继承前次设置，跨域 FK 失败。授权拒绝优先，逐行直读与批处理同口径。视图采用调用者权限与底表 RLS，底表不可授予客户端。远端凭据、明文个人标识不进日志。
- 线上新增读取先核准用途与主体代次。不可把“可分析”扩成“可同步、营销或训练”。主体撤权先写失效屏障，再按反向索引清除可见投影、向量、样本和队列。可见历史也受当下删除约束。保留期由品牌的目的策略给定，未配置不无限保留。永久摘要也要按可识别性管理。

## 2　CDP 基础与属性

|候选对象与处置|字段、约束、索引及失败策略|
|---|---|
|subject 保留，binding 补历史|subject.kind 已有 card/session/visitor/person，保留 one_active_card。沿用 (K,kind,key_version,opaque_ref) 唯一约束，opaque_ref bytea 由服务生成，不能按邮箱汇总。binding 复用 verified_at 至 expires_at 与提前 revoked_at，补 available_at、proof_ref uuid、revision、replaces_id uuid 可空，同会话同一时点生效的个人不能重叠。索引复用 (K,session_id,verified_at) 及 (K,person_id,available_at)。当前仅允许 session→person。访客到个人只有独立核验依据后另开受限关系，不创建泛化家庭关系表。|
|新增 external_identity|person_id uuid、person_kind text 固定 person、connection_id uuid、provider text、account_ref text、id_namespace text、key_digest bytea、key_version int、remote_ref_locator text 可空、verified_at、valid_from、valid_to、available_at、revoked_at 可空、revision、proof_ref uuid。复合 FK→subject 含 kind、→connection 含账号，校验连接代次。用来源内稳定加密键摘要检索；原值如需回传用受限引用。唯一 (K,provider,account_ref,id_namespace,key_version,key_digest,revision)，当前未关闭映射部分唯一去掉 revision；同一外部键有效时间段排重，轮密钥双查，不能靠换版本绕开。按 person_id、connection_id 反查撤权。冲突隔离而非自动合并。|
|permission 沿用，新增 channel_consent 仅在启用对应渠道时|permission 已有用途、政策、依据、revision、effective_at、available_at。新增 state text（allow/deny/withdrawn）、supersedes uuid 可空和 (K,subject_id,purpose,effective_at DESC,available_at DESC) 索引。渠道历史按 external_identity_id uuid、transport text、status text、reachable boolean 可空、suppressed boolean 可空、source_revision text、effective_at、available_at、proof_ref uuid；唯一 (K,external_identity_id,transport,source_revision)，倒序时间索引。同步不改变订阅。|
|definition 扩充，无单独强制维度表|保留 domain + namespace + code + version 唯一键和 allowed_uses、operators、schema_spec、规则摘要。新增 property、dimension、predicate 域。事件定义含允许属性、类型、单位、敏感级别、幂等粒度；指标定义含事件版本、过滤、分母、去重单位、窗口、时区、完整度。维度仅为分类时放 schema_spec 的受控元数据。需要独立业务判断才登记版本。已发布定义不可原地改，作用期不可重叠。|
|receipt / fact 保留，扩来源|事件沿用 fact.definition_id，约束必须指向 event 域版本。receipt 增 origin_action_ref text、origin_system text、origin_chain_hash bytea，追溯同一动作。沿用 (K,source_kind,source_key,source_revision) 幂等并在 source_key 纳入账号命名空间。动作含多种事实时仅在同指标粒度去重。事实按 received_at 月份分区，跨月重试由非分区 receipt 把关。事件查找用 (K,主体,事件定义,发生时间 DESC) 的受控读投影；投影若缺列先回查 receipt，不直接在旧表加列。对高频白名单属性用有类型的表达式索引。|
|evidence 扩为可验证来源入口|现有 value_json、kind、observed_at、available_at、valid_until、corrects、source_rev 可用。增 purpose text、origin_kind text、origin_ref uuid、processor_version text、binding_revision bigint 可空。来源与修订按 (K,receipt_id,subject_id,definition_id,object_id,purpose,source_rev,processor_version) NULLS NOT DISTINCT 唯一，校验 value_json 与定义类型一致。索引 (K,subject_id,purpose,definition_id,available_at DESC) 及 permission_id、corrects。撤销是单独修订，不能删掉最新行导致旧值重新生效。|
|受控 profile_current 读取，先不物化|返回 K、subject_id uuid、kind text、definition_id uuid 可空、object_id uuid 可空、purpose text、值和类型、origin_kind、origin_ref、as_of、available_at、valid_until、revision、reason。先选有权主体，再 LEFT JOIN 合格声明、外部确认、推断和成员指针。空档案有主体，不造空属性。按语义键和用途选当前版本，返回来源及冲突状态。只有实测超时时才加可重建缓存，缓存键含 K、主体、用途、策略/主体代次、字段版本和时间。|

**证据约束如何最小修改**　A1 的路径和卡约束继续保留。A2 的 evidence_list_only 若作为公共表 FK 会令所有证据都必须出自 list_delta。保留第一批清单限定，把限定放进专用证明分支。建议 evidence 保留 receipt FK 和同主体同许可同用途 FK，新增 list_proof、survey_proof、external_proof 等按需一对一附表。每张 PK(K,evidence_id)，FK 引用父证据带 origin_kind 及主体，分别以真实 list_delta 的 card_subject、问卷 submission_id + 问题版本及有效选项、已核验 identity + 观察修订作复合依据。发布事务检查恰有一个匹配分支，父子与源不一致即拒绝。Quikr 仅用已确认代码，未映射来源不发布。没有独立事实时直接引用证据，禁止额外造一条动作。

## 3　按需计算、历史和分群

|候选对象与处置|必要差额|
|---|---|
|feature 按需存储|沿用 bool/num/text/at/codes 类型互斥、coverage 和 watermark。增 purpose text、revision、supersedes uuid 可空、input_digest bytea。旧唯一键 core 901、1054 未区分用途。改为 (K,subject_id,definition_id,object_id,purpose,as_of,revision) NULLS NOT DISTINCT 唯一，同一输入重放请求按同前缀及 input_digest 去重。当前唯一键去掉 as_of、revision，加 WHERE is_current。未知无值，partial 不可直接判零。旧修订只关闭当前标志，保留历史。|
|新增 definition_input，扩 lineage|依赖 PK(K,output_def_id uuid,slot text,input_def_id uuid)，两端均 FK→definition，声明 input_kind text、required boolean、允许的主体和用途。lineage 保留同一主体及用途，分开 input_def_id 与 output_def_id，用 slot 和批准依赖 FK 配对，取代原 A2 强制输入输出同一个 definition_id。保留直接原证据路径；特征→特征、成员→特征采用有类型的关联行，记录输入 ID、修订、目标 feature_id、permission_id，唯一 (K,feature_id,slot,input_id)。各输入有独立许可，输出用途须在交集内。按输入 ID 建反查索引。冻结版本依赖，发布前验环，禁止任意 JSON 指针代替 FK。|
|外部 segment 与本地 rule 分开|segment 保留 source_type（list 或 segment）、external_id、definition_version、hash、summary、read_at、definition_state。增稳定 group_ref uuid，绑定同一平台账号和外部编号，连接轮换不改变群键，未知定义不能推断分支。rule 继续以 rule_key + version 标识，追加生效与获知时间、状态、表达式类型校验及批准人引用。template_id 关联只在 R1 可用时安装。已发布定义和实际求值版本不覆盖。|
|新增 membership_batch|connection_id uuid 必填，group_ref、segment_id、external_identity_id 均 uuid（按人查可跨群，按群查可跨人，相应另一端可空），mode text、snapshot_version text、source_as_of 可空、started_at、completed_at 可空、pages int、cursor_ref text 可空、coverage text、digest bytea、generation bigint。对连接和批次身份唯一，显式区别单人完整、部分、全群完整。处理所有分页、版本及过滤一致、来源支持稳定快照或二次确认后才切换。无一致性保证时不以缺席生成否。|
|membership 仅存外部观察|原 subject_kind=person 保留。新增 batch_id uuid、external_identity_id uuid、purpose text、revision、source_as_of 可空、origin_change_id uuid 可空。校验 subject 与外部映射、批次、账号、群版本及来源一致。唯一 (K,batch_id,segment_id,subject_id,purpose)，按 (K,subject_id,segment_id,purpose,checked_at DESC,revision DESC) 和 (K,segment_id,subject_id,available_at DESC) 索引。缓存五分钟与历史保留周期分离。首个观察标 baseline，无法追认真正加入日期。|
|evaluation 仅存本地判断|已有 rule_id、subject_id、as_of、conditions、reasons、result、run_id。增加 subject_kind、purpose、permission_id、available_at、revision、input_digest。FK 强制规则单位、主体种类及用途一致；每 (K,rule_id,subject_id,purpose,as_of,revision) 唯一。输入证据表按判定、条件节点、输入修订去重。保留空值表示未知。索引按规则与主体两个方向，另按 expires_at 排期。临时预览不产生正式成员。|
|成员当前读取与变化|member_current 从两种历史按 origin、稳定群键、版本、主体、用途选最新有效观察，返回 result、理由、last_confirmed_at、expires_at。旧确认与当前未知分列。P0-B 新增 member_change，group_ref、subject_id、上/下证据 ID 均 uuid，prev 可空，origin、purpose、change_kind、cause 为 text，revision、effective_at、available_at。外部或本地证据 FK 二选一。唯一 (K,origin,group_ref,subject_id,purpose,revision)，按群时间、个人时间两向索引。只有明确翻转产生 enter/exit。相邻未知不抹掉最后确认。首次基线、改规则重分、撤权和到期分别标识，不能虚增流失。|
|核验订单按覆盖引入|若没有可重放的订单源，在允许范围内以 receipt 为依据增加 order_revision。source text、account_ref text、order_key text、revision、subject_id uuid 可空、receipt_id uuid、paid_at 可空、effective_at、available_at、state text、net_amount numeric(24,8)、currency text、coverage text。唯一 (K,source,account_ref,order_key,revision)，事件重发按来源动作去重，按主体、paid_at 及订单倒序修订建索引。先择当时可见的有效订单版本再计不同订单。缺完整覆盖只能确认观察下界。|

窗口例子采用 UTC 的 [T−30 天,T)，以后台确认的不同订单为单位。建议把“发生过付款”与“当前净有效购买”分开定义。前者不因事后退款抹掉付款事实，后者排除取消和全额退款，部分退款仅在净额为正且来源完整时计入。订单行、通知、跳转和清单勾选均不作订单计数。规则发布时明确选用哪一个口径。若品牌需自然日，另存时区和日期边界版本。

## 4　附录 F 对照与回传边界

现有连接读取基础保留。H02-S 再签核逐字段映射和依赖。所有真实出口关闭。此处给出设计约束，未赋予新能力。

|条款|最小落点与验收|
|---|---|
|F.1–2 业务与阶段|事件表示已发生，属性表示当前，成员表示归属变化，汇总表示固定口径的统计。P0-A 只预览，P0-B 验变化，P1 另批。未确认个人时保留共享服务。|
|F.3–4 目的端与许可|同账号、同店、本人可靠、字段允许、用途有效、时效合格、来源无回流，才进入可同步人数。分析、可同步、可触达、已接收、已核验分别计数。写事件需 events:write，写属性需 profiles:write。优先用稳定成员属性键和明确过期条件，由品牌建动态群。可选专用 List 需 lists:write 与 profiles:write，另行代建动态规则才评估 segments:write。名单变动不修改订阅。参见 [事件](https://developers.klaviyo.com/en/reference/create_event)、[档案](https://developers.klaviyo.com/en/reference/update_profile)、[名单](https://developers.klaviyo.com/en/reference/add_profiles_to_list)；正式试点再核固定版本。|
|F.5 品牌控制|Brand Hub 集成设置提供来源店、账号、字段、用途、频率、只同步未来、脱敏预览和排除原因。展示积压、拒绝、重试、撤权及未清理。按角色审批。REST 游标、签名 Webhook、带校验与期限的 CSV/JSONL 共享 contract_version、scope、change_id、revision、状态、时间及删除标记。按需求启用，汇总限制小样本反推。|
|F.6 映射与投递|新增 destination_mapping，connection_id、destination_id uuid，mapping_version bigint、purpose text、source_def_id uuid、target_key text、allowlist jsonb、enabled boolean 默认 false。唯一 (K,destination_id,mapping_version,source_def_id,purpose)，同一目标账号和公开档案跨店字段冲突须命名空间隔离，否则禁止发布。重用 job、run、audit、delivery。delivery 加 change_id uuid、destination_id uuid、mapping_version、revision、kind text、attempts int、next_attempt_at、error_code text 可空、verified_at 可空。稳定唯一 (K,destination_id,kind,change_id)，不因授权重连或映射改版重复发送。队列索引 (K,status,next_attempt_at)，run 另存 cursor、snapshot_version、accepted/verified/blocked_count bigint。|
|F.7 失败与对账|发前再查主体、权限、连接代次和最新修订。重试保持原事件 unique_id。属性按键串行处理，过期显式清空，旧任务不得复活。未知暂停，目标端需 TTL 保护，已确认退出才写 false。未支持到期保护的短期标签禁止投递。限流退避，权限降级暂停，失去清理能力列未清理。回流携带或匹配原始动作和来源，隔离自触发规则。先验 Flow 和对账，HTTP 接收不代表完成。|

[原 34 项与扩展 50 项用途建议](event-use.csv)逐项列最大允许方向，并不批准任何字段。订单由 Shopify 等权威来源维护，本地不重复外发；共享清单不交付给个人。只可使用已确认的非敏感 Quikr 代码及明确授权的问卷选项，禁止原文、音频、指纹、卡号、向量、密钥、调试日志和敏感推断。

## 5　兼容、规模和恢复

1. 先冻结当前迁移差额和原业务输入输出。补候选主键与引用顺序，验证零基础、存量和半安装。不要按编号猜测缺脚本。R1 单独处理。大表先评估锁、重复和孤儿，分批验证外键，唯一索引独立安排，失败不得继续切流。
2. 按租户与范围分批从获准时间建基线，直接保存未知覆盖。旧清单仅建立当前条目检查点，未核身份、缓存过期、历史规则和许可缺失均不推断。旧 demo、样例和跨域记录隔离。批次带游标、摘要和检查点，反复重放不增加计数。
3. 先验证旧业务提交与可靠变更记录的原子性，能复用既有流水就沿用；缺口才设计同事务最小 outbox。分析、模型、向量、第三方请求全部后台执行。工作进程按 K 和时间分片，失败重试不拖慢购物。对高频事件用月分区，维表和当前索引不盲目分区。超大成员历史可后续按观察月份分区，先将全局幂等键保留在非分区登记表，并保证引用含分区键。按 [原负载方案](../02-physical.md) 做多店长尾和大租户测试，不能以当前行数定容量。
4. 逐阶段仅旁路读比对，按品牌开关小范围放行。失败先关闭新读、投递和消费者相关入口，再停迁入任务，保留旧表、已收事实与未完成记录。退回原路径，不删除旧数据、不反向覆盖历史。迁移回滚仅在获批演练环境验证可恢复备份、重放水位和再升级。远端已执行动作另行对账，不能靠本地回滚代替远端清理。
