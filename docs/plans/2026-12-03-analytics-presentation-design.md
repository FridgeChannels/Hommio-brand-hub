# Analytics 指标呈现实施计划

品牌运营从首屏读本月开卡、领券后到店与渠道归因，再在原分组查看解释这些数字的趋势和明细。使用现有 Brand Hub 原生组件、共享视觉规则和 Analytics 数据入口。

1. 在 `analytics-entry.check.cjs` 锁定估算名称、图表读数、归因与社区去重展示及表格排序。补 `live-analytics.test.ts` 的正式事件、归因结构和渠道边界，运行两套红测。
2. 在 `dashboard-facts.service.ts`、`hommio-dashboard-facts.repo.ts` 和 `dashboard-facts.ts` 补展示所需结构，复用已接事件、报告和查询范围。同步库表文档。
3. 在 `insights.js` 与 `insights.css` 统一正式与独立样例的图表、KPI 和状态。用 `community.js` 和 `community.css` 更新社区摘要及排序。正式报告只呈现有来源的数据。
4. 在 4180 实际完成读数、筛选、图表键盘操作、排序、授权与重试分支。运行相关 Vitest、浏览器、类型和差异检查，记录受控数据及已登录实测耗时。
