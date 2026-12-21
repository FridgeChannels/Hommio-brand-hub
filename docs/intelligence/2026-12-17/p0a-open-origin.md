# 登记卡开卡来源与受众口径

2026-12-18，仅本机。两次从 5173 打开同一张卡，品牌在 4180 Analytics → Card evidence → Card opens 看到 **2 次已核验演示开卡、1 张已打开卡、1 张合格工程卡**，两笔均在美东夜间。开卡表示登记卡页面成功加载；手机浏览器直接打开卡链接也能产生这个事件。该数据可支持“近期夜间打开过的共享卡”这一分群输入，消费者人数、物理 NFC 次数和长期作息仍未知。[逐 ID 对账](p0a-open-origin-audit.json) · [两端操作](p0a-open-origin-browser.json)

| 路径 | 实际处理 |
|---|---|
| 消费者操作 | 原页面 CardLayout 调用普通 POST /api/consumer/cards/{sn}/events。服务端生成开卡时间，保留 public.hommio_event 的字段及原有奖励触发器。工程卡 DEMO-P0A-OPEN 通过独立导入记录在原演示箱中登记。[工程配置](p0a-open-origin-fixture.sql) |
| 确认来源 | 交易中只有首次成功插入业务事件的写入者可保存来源。按当时唯一店路由、卡、代次与服务依据保存一条 hi.receipt，每项获准用途各存一条 hi.receipt_use。本机 HTTP 只调用固定演示入口，浏览器不能指定写入模式。普通业务事件已落库而来源缺失时，之后重试保留缺口。[数据库合同](p0a-open-origin.sql) |
| 去重和故障 | 同事件 ID 原样重投、再带自报 production 重投均 200，实际 1 笔业务事件、1 张收据、2 项用途。对另一张卡复用这个 ID 返回 409。阻止收据写入的回滚测试中，正常开卡仍成功，分析收据没有半条残留。[去重](p0a-open-origin-check.sql) · [故障、撤权与范围](p0a-open-source-mixed.sql) |
| 品牌读回 | 登录 DTC 店主管理员使用 GET /api/admin/intelligence/evidence?channel=dtc&view=opens，可选 cardSn。单卡与批量走同一查询，窗口是截至现在的最近 30 个美东日历日，只计入登记和两项授权均已生效的范围。各时段分别统计次数、去重卡数；同卡跨时段可出现在多个桶。分母为当前合格卡，零分母返回未知。过期、撤权、摘要改变的依据不能产生已核验正例。[读取实现](p0a-open-report.sql) |
| 正式数据 | 受限内部写入函数在独立授权及正式模式下保存原业务事件外键。仅在自动回滚事务中验证该分支；当前持久正式开卡收据为 0，品牌页正式数据为未知。外部及 service_role 均不能直接选择这项内部模式。[回滚演练](p0a-open-live-rehearsal.sql) |

**与原 Banner 的差异。** 演示品牌原 Banner 接口第一次预览返回 400；本机此前的结构恢复遗漏了 active_time 的配置行。按项目原迁移补齐这一项，保留其他配置。通过原登录接口读取四个时段的精确预览、刷新后的快照估算，并与原批量函数独立比对。快照 56 显示早 2、午 0、晚 2、夜 2 张卡；新报表的获准演示卡为 0、0、0、1。差异来自总体和来源口径；原结果仍包含旧口径的历史。没有修改受众规则、发布 Banner 或发送营销消息。[逐时段对账](p0a-open-banner-compare.json) · [本机目录修复](p0a-open-period-catalog-fixture.sql)

**验收范围。** 新报表在五种桌面配置下首次绘制真实业务字段 173–228 ms，点击后 47–63 ms。品牌匿名读取 401。npm run typecheck 通过。原 Vitest 奖励与受众 7 项通过，使用 node --import tsx --test 运行原商品记录 3 项通过。首次把后者传给 Vitest 时运行器未识别其 node:test 套件，已用正确运行器重验。[页面实测](p0a-open-origin-paint.json)

**阶段余项。** 本轮完成普通登记卡开卡这个指标。Toki 路径继续走原有服务，未做第三方调用或扩大授权。正式开卡漏报率、生产环境真实消费者、跨店规模和原 Banner 切换均未签核。H03a 后续还须对齐 Quikr 搜索与跳转分母；其他 P0-A 项和 P0-B 成员发布仍按 Roadmap 推进。
