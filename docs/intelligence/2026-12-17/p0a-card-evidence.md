# P0-A · 共享卡清单待购条数的发布与品牌读回

品牌管理员在本机 Brand Hub 的 Analytics 选择 **Card evidence**，输入登记卡号 **DEMO-P0A-QA**，可查看共享卡待购条数、数据来源、观察时间和结果可用时间。也可[直接查看工程卡](http://127.0.0.1:4180/brand/analytics/card-evidence?sn=DEMO-P0A-QA)。身份、品牌、DTC 渠道及可见卡在服务端核定。该指标汇总整张清单，当前商品意图和长期偏好仍需各自的业务依据。

## 从提交到品牌读回

|时点|隔离库实证|品牌管理员读到什么|
|---|---|---|
|提交前|默认查询取当前有效的 open_item_count|15 条|
|在 5173 正常新增一项|业务行、真实子操作、分析用途、清单增量和后台任务均有记录。卡序号 89|尚未追平时 coverage=unknown，reason=updates_pending；旧时点仍可读 15|
|后台处理|每五秒轮询工程品牌队列，从最近完整清单起点重放实收变化，并用实际业务行核对条目、修订、待购状态和名称摘要；一批可合并多个同卡任务|最新值变为 16。本次从开始等待到品牌查到新值约 5.08 秒，包含轮询等待|
|品牌打开详情|以登录品牌正式 GET 接口读取，检查当前授权、来源完整性、数据时点和卡的最新进度|浏览器实际绘制非空值、来源和时间；详情冷开与页内查卡分别计时|

第一次手动触发实际队列时合并 41 项已积累任务。另一次消费者新增由 13 变成 14，验证手工触发的独立控制组。定时验收使用数据库内已启用的 pg_cron，没有从浏览器代为调用计算函数。工程卡保留；家庭内的两个浏览器均不会自动成为两个个人画像。[正常提交与自动更新](p0a-list-scheduled-result.json) · [手动控制组](p0a-list-live-result.json) · [实际任务状态](p0a-list-worker-status.json)

## 存储、读取与故障行为

- **事实与业务行**　复用 public.hommio_list_item、public.hommio_list_operation、hi.receipt、hi.receipt_use、hi.list_delta。旧接口单独改了业务行且未采到变化时，两个摘要不一致，当前值返回未知。需要重新建立完整基线才能恢复此类断档的当前值。
- **计算与依据**　hi.job 和 hi.run 留下合并进度和实际计算；hi.feature 保存版本、卡主体、用途、可用时间、数值和当前状态。hi.lineage、hi.evidence 和 hi.list_proof 关联一次完整起始观察、每条已有条目及后续生效变化。通过与实际业务行比对后，在同一事务发布新值并结束前一版本的当前状态。已投递的旧任务不会令当前进度倒退。依据缺一条、失效、撤权或有删除标记时停止给出数值，包括按旧时点读回。
- **服务**　GET /api/admin/intelligence/evidence 接受 channel=dtc 和 subjectRef 或 cardSn，二选一；可选 asOf 表示查询该时间前已发布、现在仍获准使用的最近值。输出按卡计数，包含来源及两个时间。未登录 401，越权角色 403，不可见卡 404。无有效值返回带原因的业务未知。授权取品牌登录身份，结果为 private, no-store。消费页面无需请求该接口。已打开的品牌详情每五秒复查显示值。
- **证据边界**　实测为隔离品牌、工程卡和授权店铺；基线以前的历史仍未知。商品口味、分类及特定商品待购条数还要接入审核后的映射。生产级任务分配、频繁大清单的压力与归档恢复仍待验。长观察窗口会增加逐条来源校验成本。

[计算与受限读取函数](p0a-list-live.sql) · [队列处理](p0a-list-worker.sql) · [本机定时配置](p0a-list-worker-schedule.sql) · [数据库反例与权限测试](p0a-list-live-check.sql) · [真实页面可见时间](p0a-card-evidence-paint.json)

## 本机运维与复验

隔离库已运行现有清单收件、检查点及历史特征脚本。在此基础上依次装入 p0a-list-live.sql、p0a-list-worker.sql、本机专用 p0a-list-worker-schedule.sql。通过 SELECT cron.unschedule('hommio-p0a-demo-list-count') 可停用本机后台任务，保留业务清单及已发布结果。要重新启用，应用同一定时配置。运行 p0a-list-live-check.sql 会回滚故障注入。正常定时试卡采用 node p0a-list-live-browser.cjs --scheduled，显示验收采用 node p0a-card-evidence-browser.cjs。手工触发控制组应在定时任务停用时独立运行。
