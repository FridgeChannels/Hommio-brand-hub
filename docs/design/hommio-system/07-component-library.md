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

所有可点击按钮在常态下都有与所在区域可区分的底色。主操作沿用品牌色，危险操作使用危险色，次操作、辅助文字和图标使用共享灰底。深色侧栏和灰色表头按所在区域调整底色。填色按钮不加独立描边，键盘聚焦沿用共享焦点环。禁用按钮使用更浅的底色和弱化文字。

业务表格使用 `Hub.columnHeader` 或 `Hub.columnHeaders`。每列提供标题和该表格语境下的英文说明，选择及操作列也提供说明。带排序按钮或选择框的列通过 `content` 复用原控件。信息按钮支持悬停、键盘聚焦和 Escape，提示层可跨越表格的滚动边界。

列表、明细、报表及弹窗的 `thead` 各单元格共用浅灰色 `--table-header-background`，覆盖选择、排序、操作及空白列。该色独立于品牌辅助色。正文行标题与汇总单元格沿用各自的表格样式。

共享内容面板 `.panel` 和同类页面容器无装饰性外框。独立数据表的 `.table-scroll` 继承面板圆角并裁切 `.data-table`。表头底色、行高与页脚留白组织数据，横向滚动和键盘焦点由内层容器承载。导航、区块、页签栏、对话框和向导也使用留白、对齐和底色分组。字段与选择控件保留自身边框，焦点使用共享描边，页签保留选中提示。

页面大标题与一级区块标题直接放在页面上，与下面的内容对齐。标题与整个区块之间省去装饰卡片、底色和阴影，区块间距承担视觉分隔。可折叠标题使用原生 `summary`，整行可操作，带箭头和键盘焦点。独立信息卡、问题卡、数据表和表单控件按各自用途保留边界。

状态列随当前内容分配宽度，每枚徽标和纯文字状态完整显示为一行。同格的多枚徽标可以换行排列。其余列按内容和容器宽度伸缩，空间不足时在 `.table-scroll` 内横向滚动。

清单有配套搜索与筛选时，通过 `Hub.head({title, search, filters, actions})` 在标题右侧并排放置。窄窗口允许查询控件作为一组在标题区换行。清除、创建和同步操作使用同一标题区的操作槽。

对象的并列命令使用 `Hub.actionMenu(subject, ...commands)`，复用模块原有按钮或链接。覆盖范围见 [对象操作菜单](09-interaction-patterns.md#ds02--对象操作菜单)。

### 页头返回按钮

品牌后台页头的返回按钮放在标题左侧，使用图标按钮显示左箭头。以 `aria-label` 命名返回目的地，支持键盘聚焦与激活。共享渲染器使用 `iconOnly` 表达此模式。
