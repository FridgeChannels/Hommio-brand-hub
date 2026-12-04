# 05 · Iconography

使用现有 `Hub.icon` 24×24 viewBox 的线性 SVG，1.65 stroke，round 端点。常用尺寸 16px（按钮）、20px（菜单与状态）、24px（空态）。图标随 `currentColor`，配文字时隐藏 SVG 语义，纯图标按钮由按钮的 accessible name 表达动作。图标中心对齐，按钮目标标准 40px、常用手机操作 44px。品牌 Logo 和 Community 官方平台 SVG 用现有资产。消费者画面由其来源产品提供图形和素材。

服务商和导入来源的选择项使用 `Hub.providerLogo`。菜单和次级入口使用 20px 高的紧凑图标，Integrations 卡片使用同一图稿的卡片尺寸。字标按原比例适当加宽。图标位于来源文字前，使用空替代文字或 `aria-hidden`，由已有文字提供控件名称。表格文件入口使用通用表格图标。

Shopify、Toki、Klaviyo 和 Recharge 的可见服务商名称可用 `Hub.providerText` 同时显示图标和文字。用于标题、控件、来源字段和状态。图标和名称同排，卡片仍使用同一套图稿。Klaviyo 使用旗标，Recharge 使用官方标志。
