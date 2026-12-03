# Hommio Design System Implementation Plan

**Goal** · 让运营在当前 V1.1、登录和独立预览复用一个可检验的设计系统。

**Architecture** · 把已有根样式提取成共享 token，扩展原生样式和 Hub helper，逐模块替换视觉常量及重复规则。现有查询、路由和行为由原模块负责。

**Tech stack** · Native CSS/HTML/JavaScript、React 18 登录、Node、Playwright、Vitest。

1. 审计路由与样式，保存 UI UX Pro Max 生成稿及 15 项行为规范。路径 `docs/design/hommio-system/`。
2. 添加 `design-system.check.cjs`，在 4180 对控件契约、焦点和宽度先跑失败。记录基线原因。
3. 增加 `tokens.css`，更新两份 HTML 入口和独立预览资产。升级 `hub.css/js`，并迁移社区、履约、资源、优惠券、积分、设置、登录及资料页样式。
4. 跑同一红测及既有业务操作、构建与测试。按页报告已验证字段、时间、可访问性和剩余真实场景。
