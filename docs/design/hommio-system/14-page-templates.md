# 14 · Page templates

| 模板 | 结构 | 现有应用 |
|---|---|---|
| Dashboard / Analytics | 页头、日期批次、指标网格、趋势及明细 | Analytics。旧 Dashboard 路由回 Analytics |
| List | 页头主动作、筛选、表格或列表、页码和空态 | Orders、Products、Batches、Coupons、Survey、Membership |
| Detail | 面包屑、名称与状态、按任务分区、现有行动 | 单订单、箱号、活动、商品、券、问卷及弹层详情 |
| Settings | 页头、已保存状态、分组、对应操作和就地反馈 | Brand identity、Integrations 各服务、Account、Setup Status |
| Form | 页头、字段/步骤、校验、页尾动作 | Campaign、Survey、Quikr、Points、导入、登录 |
| Content management | 工作区导航、筛选、卡/行结果、内容详情、预览 | Community、菜谱、Preview & publish |
| Empty / Error | 保留上下文和标题，结构位呈现说明、相关行动 | 首次数据不足、权限、网络、无搜索结果与不可用路由 |

常规区块间距 24px，表格首行优先可见，缩放和移动端保持标题及操作可用。跨产品预览遵循后台容器宽度和滚动规则。

Campaign 的 Review & Publish 在 Basic information 里显示 Banner page。活动页使用保存的地址作为链接，商品页使用同渠道商品名作为链接。已选商品无法投放时显示 Product page unavailable，尚无目标时显示 Not set。

Recipes 的 Consumer Preview 弹窗复用 Brand identity 的手机框与真实消费者页面。列表预览已保存内容，编辑器的 Preview 预览点击时的当前输入。编辑页内嵌的 Consumer Preview 复用同一手机框，在编辑短暂停顿后更新；和弹窗分别维护加载及连接状态。
