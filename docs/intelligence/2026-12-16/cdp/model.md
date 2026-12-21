# 消费者数据模型｜谁、发生了什么、怎样判断

[一页结论](README.md) · [实证](evidence.md) · [字段差额](delta.md) · [验证](plan.md)

## 先回答六个业务问题

|问题|建议与例子|
|---|---|
|首次识别就有档案吗|有。首次确认是本品牌当前范围内的这个人，且允许保留个人主体时就有档案。可以只有编号、来源和有效期，偏好全未知。首次扫卡只产生卡上下文，未核验的浏览器至多有获准访客或会话信息。没有 Shopify 也能看共享清单。|
|维度是必过的一层吗|无需。它解释“从哪个角度理解”，如活跃程度。可以是字典分组，也可以指向一条版本化判断如高活跃。没有运算的维度不落值。|
|每个特征要预存吗|无需。一次临时筛选只保存经校验的条件与计算口径。被多个活动复用、窗口昂贵、需要快速读取或承担历史决策时才发布有版本的特征，可按需算、增量算或按时点存。|
|分群可直接查什么|已允许的原始事件及属性、窗口计数、个人属性、经核验的订单或外部关系、已发布特征、有效预测。品牌无需先创建“购买频率”。只编译白名单条件，不让用户输入任意 SQL。|
|已有分群可参与推断吗|可以。某人是品牌已确认的 VIP，且本人近期明确需要补货，可得“VIP 近期补货需求”。直接引用成员观察 ID 及其版本，必要时才物化布尔特征。VIP 不能解释购买笔数，不得由预测反向授予真实 VIP。|
|档案、属性、群、成员各管什么|档案标识谁以及可呈现的信息范围。属性是一条带依据的值。分群定义一类人的条件。成员记录一次判定或确认。人可跨多个群，退群不会删除档案，档案也不产生营销许可。|

## 现状关系图

箭头表示实际依赖或读取方向，非全部是外键。卡端与旧 FC 业务并存。红色表示调用存在、目标库缺件。详见 [174 项定位](object-trace.csv)。

```mermaid
flowchart LR
  Card[登记卡 hommio_card] --> Sess[device_session]
  Card --> Ops[list_operation 与 list_item]
  Ops --> Ing[dimension_value 食材集合]
  Def[dimension_def] --> Sn[sn_dimension]
  Def --> Ing
  Card --> E[hommio_event]
  E --> Facts[household_facts 与 sn_facts]
  Sn --> Facts
  Ing --> Old[旧活动和问卷条件]
  Facts --> Gate[sn_groups 与卡级匹配]
  Survey[survey_response] --> Facts
  Cfg[Shopify 与 Klaviyo 配置] --> Dir[目录快照与兼容目录]
  Sess --> Match[已核实本人]
  Dir --> Match
  Match --> Cache[member_cache]
  Cache --> Gate
  Cache --> Estimate[Banner 卡数估算]
  Bind[card_binding] --> Estimate
  Gate --> Display[活动 问卷 券]
  Old --> Display
  Preview[后台保存接口] -.-> Miss[受众模板表与四个 RPC 缺失]
  E --> Dash[业务看板]
  Intent[purchase_intent] --> Reward[订单核验与积分]
  FC[旧 FC identity 与外部资料] --> Legacy[旧服务与发券]
  classDef missing fill:#ffebdf,stroke:#bb4933
  class Miss missing
```

## 目标关系图

均为逻辑设计。实线表示数据输入或受控读取，虚线表示可选派生或授权后的路径。为可读性省略每条边上重复的同品牌、来源、用途、时间和撤销检查。一个来源可有多项授权，任何输出都不能扩大输入的允许范围。

```mermaid
flowchart TB
  subgraph S["CDP · 身份与事实"]
    Scope[品牌 渠道 店铺范围] --> Sub[subject 卡 会话 访客 个人]
    Scope --> Conn[connection 来源账号与代次]
    Sub --> Links[binding 已验证关系]
    Conn --> Ext[external_identity 多种标识与历史]
    Ext --> Sub
    Sub --> Permit[permission 与独立渠道同意]
    Sub --> Base[Profile 基础档案读取]
    Permit --> Base
    Entry[原业务动作] --> R[receipt 去重与来源修订]
    R --> Fact[fact 事件与属性]
    R --> List[list_delta 共享清单变化]
    R --> Order[核验的订单状态和退款]
    R --> Ev[evidence 声明 确认 推断 更正]
    List --> Ev
    Conn --> Seg[segment 外部 List 或 Segment 版本]
    Seg --> Batch[按人核验或完整快照批次]
    Batch --> Member[membership 外部成员观察]
    Ext --> Member
    Ev --> Props[Profile Properties 受控当前属性]
    Props --> Base
    Def[definition 事件 属性 指标等字典] --> Fact
    Def --> Props
    Fact --> Metric[按需或增量 SQL 统计]
    Order --> Metric
  end
  subgraph I["Intelligence · 可选加工"]
    Ev --> F[feature 复用计算与必要快照]
    Metric -.-> F
    Member -.-> F
    F --> Judge[规则或模型推断]
    Dim[Dimension 业务含义与可选规则] -.-> Judge
    Judge --> V[带证据的画像值]
    V --> Base
    MI[有训练许可的时点样本] --> Pred[预测 模型版本 时效]
    Pred -.-> Base
  end
  subgraph A["CDP · 分群与状态"]
    Fact --> Rule[rule 本地分群版本]
    Metric --> Rule
    Props --> Rule
    F --> Rule
    V --> Rule
    Member --> Rule
    Pred -.-> Rule
    Rule --> Eval[evaluation 本地三态判定]
    Eval --> State[成员当前视图与历史变化]
    Member --> State
    State --> Base
    State --> Analysis[固定入组时点的行为分析]
  end
  subgraph P["推荐与回传 · 按阶段启用"]
    Product[商品 规格 分类 内容与库存] --> Recall[过滤与混合召回]
    Base --> Need[本次需求与场景]
    Need --> Recall
    Recall --> Rank[排序与决策]
    Rank --> Feedback[真实曝光 点击 订单 退款]
    Feedback -.-> Attribution[效果与对照]
    Feedback -.-> MI
    Props -.-> Delivery[经许可的事件 属性 成员与回执]
    State -.-> Delivery
    Fact -.-> Delivery
    Permit --> Delivery
  end
```

### 哪些关系需要独立存在

|逻辑对象|粒度与生命周期|谁能消费|
|---|---|---|
|Profile 与身份|一条有效主体一份档案入口。外部键可多对一，每个外部键在同一范围同时至多指向一个人。跨店默认分开，不以档案数报告全品牌去重人数。|先读主体，再按用途左连当前值。未观察到属性仍有档案。未获准保留主体则只维持原业务必要上下文。|
|Profile Properties|一个主体、一项语义、对象、用途、来源修订。声明、确认、观察和预测留各自出处。|展示、筛选、合规同步只取有效字段。授权、联系方式、会员权益单列，不作普通自由属性。|
|Event 与 Metric|一次动作可有多个关联对象。事件定义约束属性，指标定义约束统计单位、过滤、时间窗和去重。|按指标可直接产生一个条件；频繁复用才登记特征实例。避免同一统计重复维护。|
|Feature|某主体某时点的可复用输入。可以直接读一条成员关系，也可用窗口聚合。|规则、多个画像角度和允许的模型共享同一版本。临时统计无需实体快照。|
|Dimension 与画像值|维度只定义业务含义。值可来自自报、外部确认、单输入、多输入或模型。|标签只保存实际结果或引用。例“近 30 天有效开卡 12 次”是卡级特征，按示例阈值 8 得出高活跃，不能直接说某个人高度活跃。|
|List、Segment、Membership|List 显式维护，Segment 动态计算，成员关系独立多对多。每份规则有稳定群键和不可变版本。|当前预览、历史重放、成员变化和行为分析各按明确时点取数。规则版本替换产生的差异与自然行为进出区分。|

[原 40 项经营问题逐项归属](dimension-map.csv)保留品牌和 HOMMIO 的业务意义。举例，第 12 项口味来自声明，第 27 项活跃度是判断，第 32 项为外部关系，第 34 项是观察覆盖，第 39、40 项属于供给分析。不能把这五类放进同一张个人标签表。

### 更新、引用与循环

1. 事实有发生时间和获知时间，归属按事件发生时有效且当时可知的证据。登录后不回填全卡。来源迟到时追加修订，历史“当时可知”和“今天校正”两种读法分开。当下是否可用始终再查当前许可、删除与主体代次。
2. 同一语义先看定义的权威来源。真实支付看经核订单，VIP 看该账号有效成员，显式偏好优先本人最近有效声明。隐含兴趣单列，不覆盖声明。来源冲突先隔离，撤回删除旧值的可见资格，不能意外恢复被更正的旧值。
3. 允许事件存在、计数、最近时间、属性比较、成员检查、有效预测阈值及 AND/OR/NOT。绑定条件须在同一事件内成立。零事件须证明覆盖完整；缺页、权限失效、超时和过期均为未知。AND 遇明确否可定否，OR 遇明确是可定是，其余保留未知，NOT 未知仍未知。证据不足不能靠否定放行。人群判定与发放资格另查。
4. 首期只开放核实外部分群输入。本地分群互相依赖或参与画像默认禁止。将来启用前，按定义、群、特征与模型版本建立依赖图，发布与版本替换在同一事务检查传递闭包，发现 A → 忠诚度 → A 或更长环则返回完整路径并保留旧版。并发发布同范围串行。版本更新也按稳定业务键再查一次。来自本平台回传的标记或依赖不可识别的外部群，只作展示或隔离，不能成为独立训练或触发证据。
5. 新事件或窗口到期、撤权、换人、换店、退组、被更正、标签失效均触发反向查找。先令旧结果不可读，再异步重算。画像不实时回扫全库。对单次事实、重复统计和低延迟历史分别选择直接读、增量汇总、必要快照。后台按品牌分配队列限额，落后时显示时间和未知，消费者仍走原业务。

### 与第二、第三层的边界

P0-A 允许从获准的 Quikr 确认代码和问卷选项取值，原文及录音默认不进档案。模型提取保留来源、模型和提示版本、置信度与人工修订。商品标准属性、人工锁、规格和供应范围不动。按 [原检索设计](../04-search.md)保留商品、分类、内容、需求四路语义文档。先过滤品牌、店铺、渠道、库存、权益与用途，再做 SQL 及 pgvector 候选、合并和重排。未认证使用者仍有卡或会话的可用候选。P1 记录决策、机会、曝光和对照，不将候选当曝光。P2 只读决策之前可见且获准的特征及独立结果期标签。联盟不做跨品牌身份或向量池。
