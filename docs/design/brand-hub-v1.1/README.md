# Hommio Brand Hub V1.1 · UI 评审

品牌运营从[本机 Brand Hub](http://127.0.0.1:8081/brand/dashboard) 打开当前账号和渠道的工作区。

[打开独立设计预览](http://127.0.0.1:4178/brand/dashboard) 或用浏览器打开同目录的 [index.html](index.html)。本地预览服务可从仓库根目录用 `node docs/design/brand-hub-v1.1/serve.mjs` 启动。服务支持附件的完整路径和刷新。离线文件用 URL 片段保留相同路径。

[蛋白棒系列](http://127.0.0.1:4178/brand/protein-bars) 使用项目登录及线上业务表，已为现有预览账号创建 DTC 和 Amazon 两套渠道记录。侧栏也可进入。全新工作区先运行 `npm run build` 生成共用登录页。

独立设计稿使用 Fieldwork Coffee 的示例目录、订单、卡片和归因记录。导入、授权、暂停和发布都作用于该浏览器下的样例。初始日期为 2026-12-02，新浏览器配置或无痕窗口可以从头评审首次进入的状态。

完整的原功能、对应入口与实测见 [原后台与 V1.1 旅程对照](journey-parity.md)。品牌菜单、资源抽屉和设置页均在 V1.1 内操作。Brand Hub 服务将旧收藏导向对应新版菜单。

## 建议实际走的四条旅程

| 运营任务 | 从哪里开始，点什么 | 应看到的结果 |
| --- | --- | --- |
| 第一次配置品牌 | 首页点 Import products → Sync products → Review import → Confirm import → Back to Dashboard。接着导入优惠券，最后在 Brand identity 保存品牌资料。 | 返回首页时任务进度和推荐操作更新。三项都完成后直接看到家庭、已验证收入、订单、批次和活动。 |
| 为已交付的磁卡配置默认体验 | Orders → ORD-1048 → Delivery and batches → BATCH-1048-02 → Experience。修改首屏或选择已有商品，Preview 后返回批次，发布并核对当前配置。 | 该单分三箱，第二箱有 800 张卡，预览和发布使用所选箱的配置。各批次都可独立配置品牌的六个体验模块。 |
| 给晨间冲煮家庭发活动 | 运营配置 → Campaigns → Create campaign。填写活动名称，演示可设 Priority 为 1。在 Audience 保留 Coffee ritual 为 Morning brewer，在 Experience 只覆盖 First Screen。在 Review 查看校验、打开 Preview、模拟不同家庭，再返回并确认发布。 | 用户从家庭标签开始选人，Household 与 Card 一一对应。预览显示胜出活动、解析出的批次和六个字段来源。发布后留在该活动工作区管理。 |
| 查看本月分析 | Analytics → Metric library，选择 Search volume，与默认家庭和收入指标一起保存。 | 看板显示本月指标并按业务分组。切换渠道后可使用该渠道的指标目录及已保存布局。 |

## 核对一笔订单

打开 ORD-1048，在 Items 的首行核对 2,400 张磁卡的单价、行金额及正反面签样。Delivery and batches 汇集收件地址、承运商与跟踪号。订单显示三箱及对应编号。点箱号进入详情；Batches 清单的每个箱号都有 Configure 和 Show SN。

要核对税运、抵扣、付款或发票，展开 Charges and payment。Order timeline 用于按日期核对履约记录。ORD-1046 可用于查看等待审核的待办及缺付款记录时的提示。[旧版订单字段对照](order-inventory.md)

## 页面清单

| 模块 | 主要页面 | 数量 |
| --- | --- | ---: |
| Dashboard | Brand overview，包含首次与日常状态 | 1 |
| Orders | Order list、Order details | 2 |
| 运营配置 | Batches、Batch details、Campaigns、Campaign workspace、Consumer preview | 5 |
| Resources | Products、Quikr、Survey、Survey editor、Community、Points、Coupons、Membership | 8 |
| Analytics | 本月看板，七个指标分组在 Metric library 中选择 | 1 |
| Settings | Brand identity、Integrations | 2 |
| 合计 | 创建与编辑共用工作区，抽屉、弹窗和 Wizard 步骤在当前任务内完成 | 19 |

## 附件中的五项规则

| 事项 | 原型如何表达 |
| --- | --- |
| 同优先级冲突 | 示例用较小数字表示较高优先级。同级命中会在 Review 提示冲突并阻止确认；模拟器显示胜者待定。正式平局规则待定。 |
| 模块可用范围 | D05 已确认品牌直接获得全部六个体验模块。批次可分别配置默认内容，活动对每张命中的卡应用所选覆盖项。 |
| 何时刷新人群 | Audience 依据样例快照计算，调整条件立即更新两项计数。生产的刷新时点待定。 |
| 已发布活动再次编辑 | 草稿通过确认发布后更新当前配置。界面可重新预览，正式的强制预览条件待定。 |
| 批次更新与活动同时生效 | 预览先读取批次默认值，再应用胜出活动选择的覆盖项。调整批次后可用同一家庭再次预览。生产端更新传播机制待定。 |

## 验证

以下命令从仓库根目录运行。浏览器检查使用 Playwright 自带 Chromium 和独立本地样例。

```sh
node --test docs/design/brand-hub-v1.1/journeys.check.cjs
node --test docs/design/brand-hub-v1.1/magnets.check.cjs
node docs/design/brand-hub-v1.1/resources.check.cjs --browser
node docs/design/brand-hub-v1.1/insights.check.cjs --browser
HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/analyse-restore.check.cjs
```

D01 原型验收时，四组检查通过。25 个 HTTP 入口直达与刷新路径可用，桌面和 390px 手机宽度均实际打开验证。样例数据的单次可见耗时如下，切换以点击入口为起点。线上业务数据、接口延迟和实际授权须在生产接入时单独验证。

| 页面 | 实测可见字段 | 直接打开 ms | 点击切换 ms |
| --- | --- | ---: | ---: |
| Dashboard | 3,015 个家庭 | 84 | 31–32 |
| Order list / details | 2,400 张卡 | 37 / 35 | 82 / 46 |
| Batch list / details | 批次数量 | 35 / 24 | 44 / 45 |
| Campaign list / workspace | 活动名称、优先级 | 39 / 26 | 46 / 46 |
| Consumer preview | 生效的首屏文案 | 43 | 55 |
| Products / Coupons | 商品名、优惠券名 | 44 / 36 | 44 / 41 |
| Quikr / Survey / Survey editor | 匹配词、问卷名、首题 | 35 / 26 / 40 | 44 / 46 / 44 |
| Community / Points / Membership | 帖子名、答题分值、会员数据源未连接状态 | 37 / 27 / 24 | 45 / 45 / 43 |
| Analytics，12 月 2 日恢复后复测 | 本月 Active Household，DTC 262、Amazon 243 | 145 / 87 | 78 / 45 |
| Settings：Brand identity / Integrations | 品牌名、Shopify 连接状态 | 56 / 88 | 77 / 77 |

## 素材

Hommio 标识来自仓库。示例磁卡照片由内置 ImageGen 生成，保存在 [fieldwork-cards.webp](fieldwork-cards.webp)。画面设定为暖杏色桌面上的 Fieldwork Coffee 磁卡、咖啡豆及局部咖啡袋，使用奶油色印刷卡、森林绿线描及自然侧光。收到实际品牌素材后可替换示例视觉。
