# 01 · 项目审计

2026-12-03 · Hommio Brand Hub V1.1，DTC 与 Amazon。

## 技术与入口

- Node/TypeScript 服务通过 `src/api/serve-static.ts` 提供 `brand-hub-v1.1/index.html` 和模块资源。原生 HTML 字符串模板、CSS、事件委托和 History API。正式和独立预览复用资源，数据来源由入口判断。React 18 / esbuild 只构建正式登录。无 Tailwind、第三方控件库或动画运行时。
- `hub.css` 管外壳和基础样式，九份业务与入口 CSS 管变体。根变量已有颜色及个别布局值。Geist 和 Instrument Serif 通过字体栈声明，仓库无字体加载，浏览器使用系统回退。图标来自 `Hub.icon` 线性 SVG、既有服务品牌图和社区平台 SVG。
- `brand-workspace-routes.ts` 将旧 Admin/Reorder、Dashboard、旧设置与历史地址映射至 V1.1。 `src/dashboard/components/` 中大量历史 React 页面未被当前构建或静态入口引用。登录仍正式可用。蛋白棒独立资料页只由独立预览服务器处理，正式深链接目前显示 Page unavailable。消费者 iframe 是另一个产品的交互面，后台只控制容器与状态。
- 4180 Chromium，360 px 未登录基线。Analytics、Orders、Products、Integrations 使用衬线标题和 36px 按钮，Community Discovery 使用 Arial 与 44px 按钮。六个已抽查的正式入口未出现页面级横向滚动。

## 页面与业务组件

| 页面或页面族 | 分支和层级 | 组件与现有业务字段 |
|---|---|---|
| Analytics | 默认入口、渠道、日期、批次、Belonging 等锚点 | 指标卡、趋势图、期间选择、Active Household |
| Orders | 列表、详情深链、签样、物流、装箱及支付展开 | 数量、订单号、阶段、签样图、里程碑 |
| Batches | 列表、箱详情、单箱或多箱配置、SN 搜索 | 箱号、串号、批选、状态与发布摘要 |
| Campaigns | 列表、新建、已保存详情、受众、Experience、Review、预览 | 活动名、标签、Banner、奖励、检查及发布 |
| Preview & publish | Setup Status 深链、Campaigns 与 Batches 两个标签 | 已发布活动、已登记批次、关联预览 |
| Products | DTC Shopify 清单与同步、Amazon 目录及详情、兼容旧详情 | 商品名、同步结果、来源和 ASIN |
| Quikr | 渠道页、目标链接编辑、历史报告入口 | 已保存目的地址、搜索洞察 |
| Survey | 列表、详情、新建、题目与受众、结果、预览 | 问卷名、题目、回答摘要与选项 |
| Community | Discovery、Content Library、Consumer Preview，兼容详情和 Analytics 锚点 | 平台选择、标签、帖子／评价卡、店铺和内嵌预览 |
| Points | 动作组、限额及优惠券门槛。等级配置走既有按渠道入口 | 动作积分、券名和门槛 |
| Coupons | 列表、券详情、码池、来源导入、Segment coupons。Amazon 优惠资源 | 券名、库存、折扣来源，导入与异常结果 |
| Membership | 模块按现有可用性展示 | 等级、会员与状态 |
| Shopping List | 搜索、筛选、菜谱编辑和商品配对 | 菜谱名、食材、配对商品 |
| Brand identity | 品牌外观、色板、取色及消费者预览 | 主色、品牌名、预览连接状态 |
| Integrations | 总览、Shopify、Klaviyo、Toki、Amazon 与现有深链 | 保存的连接状态、店铺、追踪字段 |
| Account | 账号、权限提示、退出 | 邮箱 |
| Setup Status | 任务与对应现有入口 | 任务状态 |
| Login | 正式授权及原目标回跳 | 邮箱、密码、授权结果 |
| 蛋白棒资料 | 独立预览深链接、两渠道、Orders/Products/Batches/Quikr | 商品名、数量、箱号、查询词 |

## Component inventory

| 类别 | 现有实现 | 重构优先级 |
|---|---|---|
| Foundation | `hub.css` 根变量、类型和全局重置。Community 与资料页另设主题 | P0。统一语义色、字号、间距、动效、层级 |
| Primitive | `Hub.button`、`Hub.link`、`.btn`、`.icon-btn`、`Hub.icon`、文本链接 | P0。固化变体、尺寸与加载反馈 |
| Form | 原生 input/select/textarea，`.field`、搜索组合、标签、复选与开关、色板 | P0。合并基础样式，保留表单域和自定义校验 |
| Navigation | sidebar、渠道、面包屑、tabs、分段筛选、流程步骤、分页 | P0。移动导航的焦点与当前项状态，核对原路由 |
| Data Display | panel、table-scroll、data-table、badge、tag、cards、metrics、chart、media、details | P1。复用表头、边线、数字、溢出容器 |
| Feedback | toast、callout、alert/status、spinner/异步文案、empty、进度 | P1。复用视觉与现有重试，不把错误合并为空 |
| Overlay | `Hub.dialog` / `Hub.drawer`、原生 select/details/title，若干组合选择器 | P0。统一弹层基础与焦点生命周期 |
| Business | 上表各业务组件、第三方品牌标记、消费者预览器 | P1。统一框架与状态。保留业务维度与预览内容 |
| Page Layout | `Hub.head`、main、grid-2、stack、业务页头、auth-card、资料页模板 | P0。共享排版、页面宽度、内距与断点 |

## 已观察的差异与缺口

- Community 的色、排版、按钮和 focus 规则覆盖外壳，按钮及表单在多个模块局部定义。多份 CSS 复刻白色、边线、灰字、功能色、尺寸与圆角。
- 基础 disabled 统一降透明度。主按钮、危险操作、选中筛选、错误输入和只读字段缺集中状态合同。加载多由各页文字和禁用状态实现，部分分支使用语义状态区域。
- 手机菜单以 CSS 显隐，原触发器没有展开属性，展开后背景仍能被 Tab。对话框有原生焦点约束，异步替换内容和入口重渲染可能丢失焦点。滚表可横向滚动，但缺共享键盘入口约定。
- 空、未登录、错误和加载都存在。各模块现有重试能力、可变更权限和展示文案不同。按已有能力定义共同呈现。未发现可全局调用的撤销、取消请求、超时重试或通用 combobox。
- 样式同步优先级为基础层 → 状态和可访问性 → 路由迁移与回归。现有 Community 紫色由已确认规格引入，纳入集中区域主题，同时共用中性色、尺寸、排版和组件。
