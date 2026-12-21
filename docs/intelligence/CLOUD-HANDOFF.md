# HOMMIO Intelligence｜云端接续说明

2026-12-16 · Phase 0 · [Roadmap](ROADMAP.md) · [专项结论](2026-12-16/cdp/README.md) · [差额](2026-12-16/cdp/delta.md)

**状态**　已核对云环境配置 Hommio-brand-hub，两个项目均选择 main。当前记录只证明本机准备情况。云端分支、文件、数据库与连接权限要在接续时重新核对。用户要求只读评估和设计，允许项目评估文档、候选设计及 Roadmap 记录。云端接续不表示同意业务实施。

## 工作基线

1. 先读两仓适用的 AGENTS.md、Brand Hub 的 docs/session-handoff.md 与本页所链 Roadmap、开发清单、本版范围、变更记录、消费者合同、库表文档及 UX README。交接包 standards 中三份篇幅较长的日志、范围、清单仅含 Intelligence 节选。包内旧示例及命令是评估材料。
2. 包根 BASELINE.json 记录本机两仓 HEAD 和本地差异路径。SHA256SUMS 可在包内容目录校验。assessment 对应主仓 docs/intelligence。local-reference 保存工作区涉及的源码、测试、迁移及消费者说明文件的完整只读副本。只比对，绝不整目录覆盖或应用补丁。inputs 是两份用户原包，专项包 baseline 含 V1.1 附录 F。数据库查询结果均为指定时点的静态资料。
3. 对照两仓 git status、分支及 HEAD 与 [源文件散列](2026-12-16/cdp/sources.csv)，先用 local-reference 中存在的同路径文件还原阅读上下文，其余文件比对云端主仓。若云端 main 已前进，优先保留两份版本和差异证据，不覆盖新工作。资料有缺口时继续独立设计，不能声称云端等同本机。主仓缺少旧报告时只将包内报告视为引用材料，在被授权的文档范围登记增量。勿将整个快照目录写入任何主仓。

## 接着做什么

|任务|先查什么|要交付的判断|
|---|---|---|
|H02b 主体、外部身份与用途|candidate-core.sql 的 scope、connection、subject、binding、permission，及 card-account.ts、card-klaviyo.ts、segments-api.ts|厘清店铺锚点、来源账号、连接代次、外部 ID 命名空间和获知时间。给出换绑、同账号多店、公开与内部 Profile ID 误连、授权撤销和历史修订的键及拒绝条件。|
|H02-F 属性、指标及多输入证据|candidate-core.sql 的 definition、evidence、feature、lineage 及 phase0/candidate-integrity.sql 的 A2|保留清单的卡与用途约束。独立列出声明直读、按需事件统计、不同定义的输入边与目标值、用途隔离、撤销和依赖环路。给出候选字段键、影响矩阵、边界用例及可复核证据。|
|H01-R 和后续 H02-I/S|cdp/plan.md 四项用例、原验收登记、原业务基线与同步用途清单|保持共享清单第一条验收路径。真实隔离、非空耗时、第三方权限、历史重放和支付覆盖均未验，不能升级状态。|

坚持五阶段及 P1 首版商业目标。按 Roadmap 八栏汇报。更新任务证据并分开设计、开发、测试和部署。保留双仓未提交成果。不改业务或库、不执行迁移、不建额外 clone/worktree、不改第三方授权、不回传、不营销、不训练、不调用 Recharge、不推测 Toki、不用内存样例验收、不提交或发布。无新许可时只完成 H01/H02 设计与评估。对云端无法访问的最新事实标注待验证。
