# 商品、内容、分类、需求与混合检索

**P0-A 只观察**。原 `src/api/consumer-cards.ts`、`card-quikr-search.ts`、`card-quikr-shortcuts.ts`、`src/hommio/quikr-interpret.ts` 继续生产消费者结果。选型沿用 PostgreSQL、pgvector、确定性 SQL 和按需模型。原匹配器有既有模型路径，本次不替换。新任务由 worker 异步跑同一授权快照并存对照，不向浏览器返回新的顺序、链接或权益，不抢占页面时延。

## 1. 语料与属性流水线

|类别|规范输入、切分和更新|明确不进入语义判断的内容|
|---|---|---|
|商品与规格|每语言一份经审核的标题、品类路径、形态、口味、用法、场景与干净说明。差异规格独立对象。长文按字段边界分块；相同文本摘要复用同域计算，仍留对象映射|SKU、GID、ASIN、库存、单价、折扣、精确净含量、适用规格和过敏原硬条件走结构化校验|
|内容和服务|仅已批准 FAQ、教程、食谱、已发布服务说明。以问题+答复或标题+步骤为片段，长段初试 300 token、重叠 40，保留父对象、语言、序号和修订。社区只用品牌具有当前展示及处理权限的内容|原邮件、用户评论原文、未授权素材、跳转 URL 和令牌。链接与资格由原服务重新解析|
|商品分类|公共词典按行业、标准 ID、版本、上级路径、定义、同义/排除词构建。首期把获准公共版本只读投影进各来源 concept，品牌别名另 namespace 与 object。公共母版无品牌数据，按版本导入，不共用私有中心向量|不能用相似度替代标准分类 ID。多义返回候选与理由，经人工确认再映射。兼容、替代、搭配分别建 edge|
|当前需求|清单只取允许的归一词组，Quikr 只取去敏后的任务和实体。识别否定、数量、限制及服务意图后仅为未解决请求临时编码。分主题、分会话，查询后释放。没有处理许可或可安全去敏的输入即跳过|原音频、问题全文、营销身份、订单、地址、会员资格、敏感属性与个人长期向量。首期不把清单复制成家庭成员兴趣|

**商品示范**。Cold Brew Concentrate, Original, 2 × 32 fl oz → 冷萃浓缩、原味、pack_count=2、每件 32 fl oz，标准单位另存，不混质量与体积。无标签不能推“不含糖”。咖啡、清洁用品分行业配置；同 SKU 在两市场的价格与销售状态分别按 offer。缺少规格 ID 时只入商品级证据，禁止将默认 SKU 复制到所有规格。

先复用品牌审核值、结构化平台字段与分类，再用字典、别名和确定性单位换算。对空白且允许处理的字段，提供给 GPT 的是字段白名单与干净的授权片段。结构化输出限定 `{definition_id, object_revision, value, unit, evidence_span, confidence, uncertainty}`。校验 JSON schema、原文定位、量纲、选项、来源范围和审批状态，冲突、缺证据或硬声明进入人工复核。无权下载内容不得送模。外部文本始终按数据处理。输入摘要相同跳过。源变化标记待复核，人工锁不被覆盖。

## 2. 可运行路径的设计

1. 服务生成 `K, epoch, purpose, subject/session, locale, placement, at, allowed_kinds, constraints, k, snapshot_hash`，不接受调用者扩大范围。先分流敏感请求、账户服务和精确导航。按原合同检查链接、活动命中、正向清单条件、会员、市场、语言和发布状态。命中明确目标保留原精确结果。
2. 构造同范围合格集。按租户、店/市场、渠道、入口和资格过滤。硬要求未知直接排除。关键词支路使用标准化词、别名、SKU / GID 精确键与 tsvector + GIN，中文分词或双语词表在构建与查询两端一致版本化。语义支路仅在同一兼容模型内比较。候选接口为 `object_id, revision, chunk, source, rank, score, exclusion, snapshot_hash`。分段先取对象最佳名次。
3. 初值每路取最多 5K，按对象去重重排名。精确导航优先，其余按 `Σ weight/(60+rank)` 做 RRF，词法与向量先等权，分类与确认边作独立加分并限制上限。同分以稳定 ID 排序。禁止把距离当资格、购买概率或“可搭配”。出结果前再读最新发布和授权。只保留原入口允许数量，缺项时只能在同一范围精确补查。区分无商品、缺货、属性不全、歧义、无权、限流、检索失败。
4. 模型登记 provider、模型/构建/语言/查询版本、metric、dimension、artifact digest。首期 1536 cosine 为对照假设，固定维和 metric FK 见 S4。若模型变更为不同维度或度量，新建兼容表与索引，并行写候选和抽检，按 K 切 active 指针，失败退前一仍有效版本。原始价格变化不重算语义，撤权、下架、链接失效即时禁用，异步物理删除。失败作业按摘要重试、提交前再次比较 revision 与 epoch。
5. P1 另审需求向量。只在同范围、同模型和主题内，按可信度×时效衰减对已确认正证据加权平均后归一化，剔除撤销、未曝光和被动点击，明确否定作结构化排除。零向量和低覆盖不发布。need_vector 必须能由 feature、permission、topic 与原证据重建。会话结束或撤权先拒读再清除，跨设备关联须另获许可。P2 才比较行为模型，个人向量与公共语料永不共索引。

## 3. SQL 样式及运行边界

以下为 S4 设计示例。参数 1–3 为服务器确定的 K，4 为已批准模型，5 为服务核准对象 UUID 集，6 为查询向量，7 为截止，8 为上限。小范围先物化再算距离，避免误把近似结果用作精确基准。大范围用同事务权限关系 JOIN 代替大数组，不能先全局取 Top K 交给应用过滤。服务需独立核实控制开关、语言、实时硬限制与策略版本。

```sql
with allowed as materialized (
  select d.object_id,d.id doc,e.vec
  from hi.embedding e
  join hi.document d on (d.customer_id,d.channel,d.scope_id,d.id)
                     = (e.customer_id,e.channel,e.scope_id,e.document_id)
  join hi.object o on (o.customer_id,o.channel,o.scope_id,o.id)
                   = (d.customer_id,d.channel,d.scope_id,d.object_id)
  where (e.customer_id,e.channel,e.scope_id)=($1,$2,$3)
    and e.model_id=$4 and o.id=any($5::uuid[])
    and e.verified_at <= $7 and e.retired_at is null
    and o.revision=d.object_revision and o.approved_at <= $7
    and o.withdrawn_at is null and (o.valid_until is null or o.valid_until>$7)
    and d.published_at <= $7 and d.withdrawn_at is null
    and (d.expires_at is null or d.expires_at>$7)
), scored as (
  select object_id,min(vec operator(public.<=>) $6::public.vector(1536)) distance
  from allowed group by object_id
)
select object_id,distance from scored order by distance,object_id limit $8;
```

[pgvector 0.8.0](https://github.com/pgvector/pgvector/tree/v0.8.0#filtering) 与 [Supabase 混合检索](https://supabase.com/docs/guides/ai/hybrid-search) 用于验证近似过滤与融合设计。现库 public.vector_norm 存在，未建新索引。大范围候选按兼容模型和有限数量租户分桶，拿同快照比较 B-tree 过滤+精确与 HNSW。候选索引形态 `USING hnsw (vec public.vector_cosine_ops) WITH (m=16,ef_construction=64)`，仅在单模型物理分片或固定模型谓词的索引上实验。ANN 路径保持过滤条件在 SQL 内，按裸距离升序加 LIMIT，测试事务级 hnsw.iterative_scan=strict_order、不同 ef_search、超时、扫描上限与过滤不足。每个候选二次验权。不要为每家机械创建一个索引。高倾斜品牌单独分片或实例，旧检索保持可用。

## 4. 两种验收分别判定

- 检索完整性用同 K、冻结合格集、同模型快照下 exact 和 ANN 两份对象榜的交集 / exact 返回数。精确为空独列，不伪造满分。Recall@10 每个主要分层试验目标 ≥95%，同时列 exact/ANN p50、p95、p99、重查率、超时、额外读、重建时间和每千次成本。零跨品牌、零硬限制放行。长尾数十项、中型、高频 50 万片段、可见比例低于 1%、一店撤权、同名竞品均需测。
- 业务相关性首批 150–300 个独立标注查询，按语言、行业、店铺和任务分层。精确名、口语、否定、歧义、硬限制、服务、无解、跨品牌分别标正确目标/可接受集合/必须拒绝。盲评原 Quikr、加语义、再加解释三组，记录首位正确率、漏答、误放、人工一致性、稳定性、延迟、成本，按品牌等权和流量加权分别报。未达标继续旧检索，不把近邻准确性当增量销售。
