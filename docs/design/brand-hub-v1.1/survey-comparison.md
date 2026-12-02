# Survey 合集对照

2026-12-02。比较对象是 4178 的交互原型、HommioBrandHub 现行 Admin 的问卷规格，以及 Downloads/DTC-dashboard-2 的两个品牌侧入口。旧项目的 DTC 品牌使用 Brand surveys（`/survey-campaigns`），Amazon 的 ASIN Plus 使用 Reorder Surveys（`/reorder/surveys`）。两套旧问卷的题型、圈人方法和结果权限各有区别。

合集可从[问卷列表](http://127.0.0.1:4178/brand/resources/surveys)、[新建问卷](http://127.0.0.1:4178/brand/resources/surveys/new)或[样例结果](http://127.0.0.1:4178/brand/resources/surveys/SUR-001/results)进入。

## 两边相同

| 品牌想做的事 | 4178 中的操作 |
| --- | --- |
| 找到并打开一份问卷 | 在 Survey 搜索名称、筛状态，点击名称进入。清单保留题数、状态和更新时间。 |
| 维护单选题 | 在题卡编辑题干和选项，增加或移除题目。每题至少两个非空且不重复的选项。 |
| 安排时间并预览 | 在同一份问卷设置起止时间，保存前检查题目、配置与预览。在 4178 的预览还可以实际试答。 |
| 看答案分布 | 打开该行的 View results，查看这期有多少张卡填写，以及每道题各选项的人数和占比。 |

## 当前项目独有或必须保留

| 当前规则 | 合集中的位置 |
| --- | --- |
| 同一张卡、同一份问卷的重填间隔由品牌设定。填 0 表示整期只能交一次 | Configure survey → Days between submissions。当前正式规则还会检查渠道、受众和时间窗。 |
| DTC 每份问卷独立设置每次积分和单卡最多所得。Amazon 没有问卷积分 | DTC 编辑页的 Survey points。保存另一份问卷不改这一份或全局 Actions。 |
| 按本渠道选定的属性维度发布问卷。会员等级只在 DTC 且 Shopify、Toki 都已接上时出现 | Availability & audience 中勾选维度并选择各自的值，多个条件须同时满足。原型沿用属性来源及 mockdata 标记。断开连接后保留先前选过的非批次条件。 |
| 同一问卷资源可被磁卡体验引用；已有 ID、深链接和从 Utility 分析下钻的路径应保留 | 直接打开已存问卷即可编辑；打开汇总再返回，仍保留当次未保存的编辑。 |
| 4178 原型可以试答，并在「全部回答」和「至少回答一题」之间切换完成条件 | Completion conditions 与 Preview。试答只在弹窗内生效。现行正式 Admin 的编辑器把各题保存为必答，因此「至少一题」仅在本次原型中验收。 |

## 冲突项按当前项目处理

| 旧实现 | 4178 合集决定 |
| --- | --- |
| 旧 DTC 有单选、多选、文本和评分，可设逐题必答、特殊 Other。旧 Reorder 有单选和多选 | 使用单选和当前原型的整卷完成条件。Other 可以作为普通单选项；自由文本、评分、多选和逐题可跳过等均属于新的答案契约。 |
| 旧 DTC 的选择题编辑器最多 4 个选项；旧 Reorder 最多 3 题、每题最多 5 个选项 | 沿用当前问卷已有的题数和选项范围。逐项编辑和批量粘贴都可以使用。 |
| 旧 DTC 以 All users 或 Klaviyo segment 为投放对象，旧菜单还以 Klaviyo 就绪为门槛。旧 Reorder 必选 Amazon Catalog Items | 使用已选属性维度。DTC 和 Amazon 分渠道保存，Klaviyo 只提供符合条件的维度。激活时需要选受众。 |
| 旧 DTC 的 One response per user 是用户级开关 | 以 SN、问卷 ID 和品牌配置的天数判断。 |
| 旧 DTC 可以不设结束日期，并提供撤回排期、关闭、重开等操作；旧 Reorder 有开启、关闭、锁定及版本流程 | 从清单状态菜单启用、排期、撤回排期、暂停或恢复。到开始时间自动生效，到结束时间自动结束。 |
| 旧版按状态或已有答卷限制改题，并有删除草稿等管理操作 | Active 全项只读。零答卷暂停后可在原 ID 修改，有历史答卷时复制为新 ID 再改。各状态都可试答预览及查看汇总，副本统计从零开始。 |
| 旧 DTC 可看逐条答卷、开放答案。旧 Reorder 可导出包含匿名答卷 ID、批次和逐题答案的 CSV | 品牌只看到聚合结果。完成卡数与提交次数是两种口径，样例预览和复制问卷都不增加完成卡数。 |
| 旧 JSX 同时调用旧问卷 API、Klaviyo 分群或 Reorder 的商品接口 | 复用步骤、题卡、样式和结果展示，沿用 4178 的本地资源存储。现行 Admin 的读写规则以项目规格为准。[Surveys 规格](../../brand-console-build-plan.md#surveys) |

## 不同但兼容

| 旧版能力 | 在合集中的处理 |
| --- | --- |
| Build → Configure → Preview 的步骤条与逐步校验 | 新建完整复用三步操作。可编辑的草稿、零答卷暂停问卷支持直接改题、时间、受众及积分。 |
| 点击题卡展开编辑，逐项维护选项、复制、删除、上移和下移 | 已接入。保留原型可多行粘贴选项的操作。 |
| 问卷用途、内部备注、未完成的新建草稿恢复 | 已接入。用途和备注仅供品牌使用；草稿按渠道恢复，也可以确认丢弃。 |
| 用途、受众、排期、响应概况和列表分页 | 已接入。每页 8 份，填写概况用当前的独立卡数。可以从列表直接看结果或复制成独立草稿。旧 DTC 代码已有复制问卷的处理，本次将其做成可见入口。 |
| 每题选项的数量与占比条 | 已接入。已填题目的样例分布保留，新增选项、没有答过的新题和副本从零开始。 |
| 按日期、磁卡来源看趋势，以及 Starts、Completion rate | 当前渠道已有的日期、批次及趋势可从结果页的 Channel utility analytics 打开。该入口是渠道级分析。旧版按单卷、磁卡或 ASIN 的细分需要对应的事件来源，本次单卷结果只展示可核对的周期汇总。 |

## 核对依据与验收

旧项目取自 Downloads/DTC-dashboard-2 的 `src/dashboard/components/survey-campaigns.jsx`、`survey-dashboard.jsx`、`src/reorder-dashboard/components/app.jsx` 以及 `src/services/reorder/survey-service.ts`。例如，旧 DTC 实际状态选项是 Draft/Scheduled/Open/Closed；比较以可执行控件为准。未用旧品牌账号发布或写入数据。

当前项目参照[问卷规格](../../brand-console-build-plan.md#surveys)与[数据库字段](../../hommio-schema.md#hommio_survey)。本次编辑的对象是独立原型。4178 使用浏览器本地存储和带 mockdata 标记的示例；真实 SN 交卷、计分、外部系统同步和生产非空数据留待对应环境验收。

在 4178 用 Playwright 实走查找、筛选、复制、编辑、手机三步新建、刷新恢复、返回编辑、试答、查看汇总和切换渠道。7 项专项浏览器用例通过。[浏览器验收脚本](survey-union.check.cjs)

| 已绘制可见的 DTC 样例字段 | 桌面直达 / 点击 | 手机直达 / 点击 |
| --- | ---: | ---: |
| 清单首条问卷名 Find your morning brew | 51 / 45 ms | 34 / 29 ms |
| 编辑器首题 How do you usually brew coffee? | 39 / 39 ms | 42 / 42 ms |
| 单卷结果 Cards filled = 64 | 36 / 38 ms | 38 / 45 ms |

Chromium 视口为 1440 × 940 与 390 × 844。直达使用新的浏览器上下文，点击从侧栏或目标问卷行开始。以对应字段进入视口后连续两帧可见为终点。以上是本地样例的单次测量。
