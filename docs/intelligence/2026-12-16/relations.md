# 目标关系和最小权限

同一组限一条可信服务路径。表内均启用强制 RLS，直接读取仅限下列内部角色。使用受控服务做授权、目的、有效期及列级投影。运营和浏览器不加入这些组。

|批次|关系|一行含义|主角色和权限|另可读|另可插入|
|---|---|---|---|---|---|
|S1|hi.scope|稳定业务来源，渠道主范围也用显式记录|hi_admin select,insert,update|hi_identity,hi_ingest,hi_catalog,hi_publish,hi_queue,hi_reader|—|
|S1|hi.connection|凭据引用代次，明文仅在原密钥服务|hi_admin select,insert,update|—|—|
|S1|hi.capability|来源分能力连续探测，最近有效代次由服务核验|hi_admin select,insert,update|hi_publish,hi_catalog,hi_identity,hi_reader|—|
|S1|hi.route|登记卡与当前市场目录路由，变更留历史|hi_admin select,insert,update|hi_identity,hi_ingest,hi_catalog,hi_publish|—|
|S1|hi.control|按来源和入口控制能力、预算与版本|hi_admin select,insert,update|hi_identity,hi_ingest,hi_catalog,hi_publish,hi_queue,hi_reader|—|
|S1|hi.actor_grant|运营成员或作业主体授权，按动作拆分|hi_admin select,insert,update|—|—|
|S1|hi.subject|卡、会话、访客、个人各自独立，外部标识仅保留分域 HMAC|hi_identity select,insert,update|hi_ingest,hi_publish|—|
|S1|hi.binding|会话与已验证个人关联，解绑保留区间|hi_identity select,insert,update|hi_ingest,hi_publish|—|
|S1|hi.permission|主体用途与授权依据，回溯时保留实际获知时间|hi_identity select,insert,update|hi_publish,hi_ingest|—|
|S1|hi.tombstone|删除和撤权屏障，仅存去标识引用，无主体级联|hi_identity select,insert,update|hi_ingest,hi_publish,hi_queue|—|
|S1|hi.audit|授权、导出、人工复核和回退审计|hi_audit insert|—|hi_admin,hi_identity,hi_ingest,hi_queue,hi_catalog,hi_publish|
|S2|hi.concept|行业标准的范围投影与品牌私有概念|hi_catalog select,insert,update|hi_ingest,hi_publish,hi_reader|—|
|S2|hi.object|类型化对象登记，内容以发布版本快照为准|hi_catalog select,insert,update|hi_ingest,hi_publish,hi_reader|—|
|S2|hi.variant|规格在来源内唯一，不以可变 SKU 作主键|hi_catalog select,insert,update|hi_publish|—|
|S2|hi.offer|市场规格价格和可售历史|hi_catalog select,insert,update|hi_publish|—|
|S2|hi.definition|商品属性、消费者维度、事件及标签合同|hi_catalog select,insert|hi_ingest,hi_publish,hi_reader|—|
|S2|hi.attribute|每个商品或规格的候选与已选证据分离|hi_catalog select,insert,update|hi_publish,hi_reader|—|
|S2|hi.edge|商品搭配、替代、内容适配与分类映射，方向有别|hi_catalog select,insert,update|hi_publish|—|
|S2|hi.question_map|题卷、选项、用途和版本快照，删除原题不级联|hi_catalog select,insert,update|hi_publish|—|
|S2|hi.segment|继承品牌选定外部分群，不复制全部营销行为|hi_catalog select,insert,update|hi_publish,hi_reader|—|
|S2|hi.membership|只记录有许可的已验证结果，缓存继续独立核验|hi_publish select,insert,update|—|—|
|S3|hi.receipt|跨月幂等登记，事件、回执或成功子变化的唯一入口|hi_ingest select,insert|hi_publish|—|
|S3|hi.list_delta|清单同事务有效变化，保留删除和改名两端|hi_ingest select,insert|hi_publish|—|
|S3|hi.job|同事务 outbox 加独立处理租约，一目标一任务|hi_queue select,insert,update|hi_publish|hi_ingest,hi_catalog,hi_identity|
|S3|hi.run|每次执行截止、水位、输入输出与费用|hi_queue select,insert,update|hi_publish|—|
|S3|hi.evidence|不可变事实、声明、推断和更正，以可知时间重放|hi_publish select,insert,update|—|—|
|S3|hi.feature|时点特征，布尔三态用 coverage 区分|hi_publish select,insert,update|hi_reader|—|
|S3|hi.lineage|特征与支持证据多对多，反向用于撤销定位|hi_publish select,insert|—|—|
|S3|hi.relation|主体与对象的待购、兴趣、核实购买各自留证|hi_publish select,insert,update|—|—|
|S3|hi.opportunity|原策略候选集、展示机会与对照版本，P0 仅记录|hi_ingest select,insert|hi_publish|—|
|S3|hi.fact|按接收月分区，一收件仅一事实，其他字段按字典校验|hi_ingest select,insert|hi_publish|—|
|S4|hi.model|不可变模型空间、提示词/构建版本与评测|hi_publish select,insert,update|—|—|
|S4|hi.document|私有商品、规格、内容、分类分段|hi_publish select,insert,update|—|—|
|S4|hi.embedding|1536 维余弦候选，每次查询绑定同一模型|hi_publish select,insert,update|—|—|
|S4|hi.retrieval|影子对照，不含原问答、录音或个体向量|hi_publish select,insert|—|—|
|S4|hi.hit|按版本与路线保留对照候选、拒绝理由和排名|hi_publish select,insert|—|—|
|B|hi.rule|复用已保存受众的不可变规则版本|hi_publish select,insert|—|—|
|B|hi.evaluation|每个主体按定义版本三态判断，空为未知|hi_publish select,insert|hi_reader|—|
|P1|hi.strategy|审批后的入口、排序与外部内容映射版本|hi_publish select,insert,update|hi_reader|—|
|P1|hi.assignment|按稳定实验主体分组，保留未曝光对照|hi_publish select,insert|—|—|
|P1|hi.decision|关联原观察机会与策略，不复写展示|hi_publish select,insert|—|—|
|P1|hi.candidate|选择与排除分开存，未选无展示位|hi_publish select,insert|—|—|
|P1|hi.outcome|核验支付、取消、部分退款、服务结果与回执版本|hi_publish select,insert|—|—|
|P1|hi.delivery|外部写回需独立授权、外发幂等与回流标记|hi_publish select,insert,update|—|—|
|P1|hi.need_vector|P1 单独批准才持久化的主题需求表示|hi_publish select,insert,update|—|—|
|P2|hi.dataset|每品牌、任务、用途单独登记训练快照|hi_publish select,insert,update|—|—|
|P2|hi.example|时点样本与观察完整性，未知不能作负例|hi_publish select,insert|—|—|
|P2|hi.prediction|复购、相似群与意图各自评分，不能当会员资格|hi_publish select,insert|—|—|
