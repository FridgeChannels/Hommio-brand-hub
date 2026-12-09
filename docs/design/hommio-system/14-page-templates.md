# 14 · Page templates

| 模板 | 结构 | 现有应用 |
|---|---|---|
| Dashboard / Analytics | 页头、日期批次、指标网格、趋势及明细 | Analytics。旧 Dashboard 路由回 Analytics |
| List | 主标题右侧为已有的页面搜索及主操作，筛选在列表上方，后接表格、页码和空态 | Orders、Products、Batches、Campaigns、Coupons、Survey、Recipes、Membership |
| Detail | 面包屑、名称与状态、按任务分区、现有行动 | 单订单、箱号、活动、商品、券、问卷及弹层详情 |
| Settings | 页头、已保存状态、分组、对应操作和就地反馈 | Brand identity、Integrations 各服务、Account、Setup Status |
| Form | 页头、字段/步骤、校验、页尾动作 | Campaign、Survey、Quikr、Points、导入、登录 |
| Content management | 工作区导航、筛选、卡/行结果、内容详情、预览 | Community、菜谱、Preview & publish |

整页或当前编辑对象的预览使用共享页头右侧的 Preview 次按钮，与保存、发布及更多操作对齐。页头换行时该组仍靠右。列表中具体记录的预览随记录排布，Preview 导航入口保留在侧栏或视图导航，依赖 SN 等输入的预览操作与输入同行。
| Empty / Error | 保留上下文和标题，结构位呈现说明、相关行动 | 首次数据不足、权限、网络、无搜索结果与不可用路由 |

常规区块间距 24px，表格首行优先可见，缩放和移动端保持标题及操作可用。跨产品预览遵循后台容器宽度和滚动规则。

页面级搜索使用 `Hub.pageSearch`，由 `Hub.head` 放入标题右侧。窄窗口让页头操作换行，表格滚动留在容器中。弹窗选择、详情标签和专用查找保持在所属内容区域。

已有的页面级返回入口使用 `Hub.head` 的 `back` 参数，与主标题在同一组并放在标题左侧。窄窗口保持这组在一起，标题按可用宽度换行。右侧 `actions` 和 `search` 沿用页头的操作区，说明另起全宽行。

Campaign 的 Review & Publish 在 Basic information 里显示 Banner page。活动页使用保存的地址作为链接，商品页使用同渠道商品名作为链接。已选商品无法投放时显示 Product page unavailable，尚无目标时显示 Not set。

Recipes 的 Consumer Preview 弹窗复用 Brand identity 的手机框与真实消费者页面。列表预览已保存内容，编辑器的 Preview 预览点击时的当前输入。编辑页内嵌的 Consumer Preview 复用同一手机框，在编辑短暂停顿后更新；和弹窗分别维护加载及连接状态。
