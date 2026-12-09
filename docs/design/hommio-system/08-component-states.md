# 08 · Component states

## 状态含义

Default 为操作可用或内容稳定。Hover 仅在有指针时提示可点击。Focus 表示 DOM 焦点，Focus visible 显示 2px 高对比实线、偏移 3px。Active 只在按下期间。Selected/Checked 由值、边线及文字、勾选或语义共同呈现。Disabled 由原生属性或 aria-disabled 阻止当前动作。Loading 保留尺寸并阻止同一请求再次发起。Success/Error 由可读消息及相应声提示呈现。Read only 可读取及复制。Expanded/Collapsed 同步可见性与语义。以下只列各组件适用状态。

## Button 矩阵

表内 P = primary，PH = primary-hover，PA = primary-active，S = surface，SH = interactive-hover，SA = interactive-active，T = text-primary，A = primary-hover，B = border，F = focus ring，D = primary-disabled/text-disabled，E = error，EH/EA = error-hover/error-active，W = on-primary，— = transparent。三元组为背景 / 文字 / 边线。Focus 和 Loading 行继承 Default 各变体的三元组，另应用表中行为。

| 变体 | Default | Hover | Focus / Focus visible | Pressed | Disabled | Loading | Selected 适用时 |
|---|---|---|---|---|---|---|---|
| Primary | cta/on-cta/— | cta-hover/on-cta/— | Default + F | cta-active/on-cta/— | D/D/— | Default + spinner | selected-background/A/— |
| Secondary | S/T/B | SH/T/B | Default + F | SA/T/B | D/D/— | Default + spinner | selected-background/A/— |
| Tertiary | SH/T/— | SA/T/— | Default + F | SA/T/— | D/D/— | Default + spinner | selected-background/A/— |
| Ghost | —/A/— | selected-background/A/— | Default + F | SA/A/— | —/D/— | Default + spinner | selected-background/A/— |
| Destructive | E/W/— | EH/W/— | Default + F | EA/W/— | D/D/— | Default + spinner | 单次动作 |
| Link | —/A/—，下划线 | —/PA/— | Default + F | SA/A/— | —/D/— | Default + spinner | 用当前页语义 |
| Icon | —/A/— | SH/A/— | Default + F | SA/A/— | D/D/— | Default + spinner | selected-background/A/— |

所有变体 opacity 1，通常 elevation 0。启用操作 cursor pointer、180ms 表面过渡，按下 120ms。禁用 cursor not-allowed，忙碌时 cursor progress，aria-busy 配合禁用守卫，图标和标签继承文字色。加载保留原占位，动画不可用时仍呈现静态状态。sm/md/lg 高 32/40/48px，主要手机操作和图标至少 44px。确认、取消、成功及失败沿现有业务策略。

## 输入与选择

| 组件 | Default / Empty / Filled | Hover / Focus | Selected / Valid | Invalid / Disabled / Read only | Loading / Expanded |
|---|---|---|---|---|---|
| Text、search、number、password、URL、textarea | surface、border、可见 label。空值提示例，已填使用 text-primary | hover 加深边线，键盘焦点用 F，组合搜索外框给同等反馈 | 有明确校验结果时显示文字，默认填完保持普通边线 | error 边线与关联错误文字。禁用字段保留白底。只读数据可复制 | 加载中保留白底，请求由相关组 live status 提示 |
| Checkbox / Radio | 复选框／圆点和关联 label，未选 retain border | 整行可点时 hover，输入 F | 原生勾或圆点、checked。checkbox 可复选和取消，radio 同组互斥 | 关联错误／原生禁用 | Space，radio 组方向键 |
| Switch | 原生 checkbox 核心或既有 switch 语义。可见标签 | Hover 提示／F | 圆点位置和可访问选中值 | 原生禁用，错误行说明 | 保存中状态按现有动作 |
| Segmented / filters | 次级或透明底，已知选项分组 | Hover 用 SH／F | 选中配色和 aria-pressed，路由链接用 aria-current | 保留不可用原因 | 分组默认不取代当前路由 |
| Select | 原生下拉控件，未选择时保留白底 | F，Enter/Space 与原生选项行为 | 已选值可读 | 等待前置选择时保留白底和原生禁用，错误使用原有标记 | 等待选项时保留白底，显隐和高亮由系统管理 |
| Multiselect / autocomplete / combobox | 已有受众复选、标签、商品搜索保留 label 与当前值 | 包组选中与外框焦点 | 复选或标签，可见移除按钮，键盘可取消 | 待选行保留白底。达到上限时保留禁用及计数反馈，没有候选或接口失败呈现消息 | 按实际组件使用搜索框+列表、或原生选择。采用 combobox 语义时须同步 expanded/controls、活动选项、方向键、Enter、Escape |

## 导航与数据展示

| 组件 | 默认 | 其他适用状态 |
|---|---|---|
| Sidebar、Top bar、Breadcrumb、Navigation item | 可读 label，路由使用链接 | Hover 浅底。F。当前页强调色加字重与 aria-current。侧栏分组 expanded/controls，手机背景 inert，Escape 返回触发器。面包屑当前片段留可读文本 |
| Tabs / pagination / Dropdown menu | 同页发布内容用 tablist，工作区路由用链接，分页显示当前页 | Hover/F/pressed/selected。真 tabs 方向键、Home/End，选中以线与 aria-selected 展示。分页边界禁用。原生菜单打开、选择、关闭由浏览器管理 |
| Card / list / table | 平面卡片、相邻分隔，语义表头。44px 基础行高 | 可操作行 hover，键盘操作点有 F，选行有 checkbox/明确选中属性。排序字段才展示 aria-sort。过宽由容器滚动，截断内容有既有详情或完整可读文案 |
| Badge / Tag / Avatar / Divider | 文本徽标、可选缩略图或品牌标记、语义分隔 | 成功/提示/警告/错误使用各色与文本。可移除标签按钮 F。头像无图保留名称或既有缩写。静态元素无伪交互 |
| Tooltip / Progress / Skeleton / Empty | Tooltip 辅助说明，progress 表示已知进度，Skeleton 保持结构，Empty 有标题和解释 | 可访问 tooltip 触发保留焦点，Escape 收起。未定进度用 status。Skeleton 隐藏装饰并尊重减弱动效。Empty 的动作按页面已有权限与入口，错误单独显示 |

## 状态标签

品牌后台的短业务状态用 `Hub.badge(label)`，放在表格状态列、对象详情字段、卡片或操作结果旁。状态说明、空态、正在加载整页的提示使用原有反馈组件；分类、关键词、来源及可操作筛选保留各自的用途和交互。

| 语义 | 文字／背景 Token | 典型文案 |
|---|---|---|
| 已完成、可用 | `success` / `success-background` | `Active`、`Already imported`、`Available`、`Authorized`、`Connected`、`Delivered`、`Imported`、`Paid`、`Published`、`Synced` |
| 正常等待、计划、进行中 | `info` / `info-background` | `Checking…`、`In progress`、`In review`、`In transit`、`Pending`、`Processing`、`Ready to import`、`Scheduled` |
| 需要跟进、可恢复的限制 | `warning` / `warning-background` | `Awaiting design approval`、`Could not verify`、`Needs attention`、`Not synced`、`On hold`、`Out of stock`、`Token expired` |
| 明确失败、拒绝或无效 | `error` / `error-background` | `Denied`、`Error`、`Failed`、`Invalid`、`Rejected` |
| 默认、未启用或正常结束 | `text-tertiary` / `surface-secondary` | `Cancelled`、`Draft`、`Expired`、`Hidden`、`Inactive`、`Not applicable`、`Not connected`、`Paused`、`Unknown` |

沿用各对象的原业务文案。组件忽略大小写、首尾空格及常见分隔符来匹配已知状态。产品特有状态可传入已有语义 `success`、`info`、`warning`、`error` 或 `neutral`。已登记的常用状态使用统一映射，未登记且无明确语义时使用中性。`Already imported` 只表达导入已完成，是否还能选择由原生复选框的禁用状态表达。

使用 12px caption、550 字重、24px 最小高度、3px 垂直和 8px 水平内距、胶囊圆角。状态点为 5px，随文字色并对辅助技术隐藏。文本与底色对比度至少 4.5:1，保留完整状态文字，必要时换行。静态标签不进入键盘焦点序列。已有动态反馈由外层 live region 宣告一次。菜单、选择和表格操作使用其原有原生语义。

## Overlay

| 模式 | 打开与焦点 | 关闭 | 滚动与手机 |
|---|---|---|---|
| Modal / Dialog | top layer，有标题及遮罩。长内容从顶部，短确认先安全按钮/关闭键，业务明确 autofocus 时尊重 | Close、取消、Escape、背景点击按同一入口处理。恢复开启元素，元素卸载则回现有工作区 | 只滚正文，头尾可见，小屏留边 |
| Drawer | 共享 dialog 语义与遮罩，保留原业务 autofocus | 同 Modal，替换内容时焦点留在浮层内 | 手机全宽、正文滚动、底部动作可换行 |
| Popover / Dropdown | 原生控件优先。同页弹出需标明触发器与展开状态 | Escape、重复触发或现有外部点击 | 可视区内放置，保持表单关联 |
| Tooltip | hover 或 focus 展示非交互说明 | 移出、焦点离开或 Escape | 文字换行，手机通过可见 label 获得必需信息 |

## 反馈、表单和业务组件

| 组件 | 状态与行为 |
|---|---|
| Toast / Banner / Alert | 成功与一般通知走 polite。失败 alert 保留直到恢复或下一次尝试。Toast 单槽 4.2s，Undo 仅在已有可逆动作显示，保留原作用域。Banner 有正文和现有行动入口 |
| Loading / Progress / Retry | 文案可读，进行中触发按钮宽度保留。表格同条件刷新可保留当前结果。首次读取用状态区域。失败保留输入和可用旧记录、展示实际重试 |
| Form / Field group | 默认 label、hint、值。可编辑、只读、提交、失效及成功通过控件属性、关联消息和原有权限呈现。无效保留输入，必要时聚焦首个问题 |
| Metric / Status / Integration card | 稳定数字、单位和分组。加载先保留字段位。未配置、空结果、失败各自说明。连接状态同时有文字和可用操作 |
| Product / Social / Recipe cards | 图片和名称可读。hover/focus 作用于现有操作。选项使用勾选和选中词。媒体失败保留来源与标题。空结果沿用筛选回路 |
| Order / Batch / Campaign / Survey | 保留阶段文字、选择、草稿、提交、只读、发布校验及出错恢复。冲突和停用状态对应现有业务权限 |

**Actions dropdown** 默认关闭，触发器显示对象相关的可访问名称。打开时 aria-expanded=true，焦点进入首个可用项。悬停和焦点使用共享交互色。禁用项保持文字可读且无法执行。外点、再次激活或 Esc 关闭。选择命令后触发其既有忙碌、确认和结果反馈。
