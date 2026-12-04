# 07 · Component library

| 类别 | 主入口 | 业务采用 |
|---|---|---|
| Button / Icon / Link | `Hub.button/link/icon`、`.btn`（primary/secondary/tertiary/ghost/danger/link、sm/md/lg）、`.icon-btn` | 导入、编辑、保存、回跳、关闭。原生 button 执行动作 |
| Field / Choice | `.field`、原生 input/select/textarea/checkbox/radio、`.check-row` | 账号、标签、商品、受众、积分限额。复合搜索保留字段级容器 |
| Navigation | `renderSidebar/renderTop`、`.tabs/.tab`、真实链接和 details | 渠道、侧栏、工作区链接、发布标签、页码和折叠组 |
| Data | `.panel`、`.panel-head`、`.table-scroll/.data-table`、`Hub.badge`、`.stack/.grid-2` | 订单、SN、报价、问卷、券、会员、Tracking、目录 |
| Status badge | [`Hub.badge(label, tone)`](08-component-states.md#状态标签) | Shopify 导入、列表与详情状态、集成和 Setup。语义色与文字共同呈现 |
| Cards | `.panel`、局部媒体布局、数字 token | Analytics 指标、服务连接、Community 帖子与评价、菜谱 |
| Overlay | `Hub.dialog/drawer/close`、原生 select 和 details | 订单详情、发布确认、颜色编辑、码池、现有选择器 |
| Feedback | `Hub.empty/toast`、`.callout`、`.ui-notice`、`.ui-spinner`及原有 live region | 加载、保存、错误/重试、空结果、撤销 |
| Layout | `Hub.head`、`.page-head/.heading-row`、main、`.grid-2/.stack` | 统一页头、登录和独立资料页基础版式 |

Tooltip 的可操作内容使用可聚焦元素。现有 title 只承担补充说明。表头像、头像、媒体、条形 meter、Skeleton 和 Popover 都遵守状态表的用途，现有平台媒体组件保留结构。

共享内容面板 `.panel` 和同类页面容器无装饰性外框。独立数据表的 `.table-scroll` 继承面板圆角并裁切 `.data-table`，内部行线和页脚分隔线沿用共享样式。横向滚动和键盘焦点由内层容器承载。字段与选择控件保留自身边框，焦点使用共享描边。

对象的并列命令使用 `Hub.actionMenu(subject, ...commands)`，复用模块原有按钮或链接。覆盖范围见 [对象操作菜单](09-interaction-patterns.md#ds02--对象操作菜单)。

### 页头返回按钮

品牌后台页头的返回按钮放在标题左侧，使用图标按钮显示左箭头。以 `aria-label` 命名返回目的地，支持键盘聚焦与激活。共享渲染器使用 `iconOnly` 表达此模式。
