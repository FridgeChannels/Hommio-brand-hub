# 原后台任务与 V1.1 用户旅程对照

这份清单供品牌运营在 4178 原型逐项走查。先在顶栏 **Sales channel** 选 DTC 或 Amazon，再按表里的英文入口操作。表中“如何核验”列写的是可以观察到的业务结果。原型保存浏览器内的操作与样例记录。原 Admin 与 Reorder 的入口和运行环境列在文末。验收范围见 [D06 开发清单](../../development-list.md) 与 [本版范围](../../this-version.md)。

## 优惠券和促销

| 原运营目标 | 新界面入口 | 如何核验 |
| --- | --- | --- |
| 从首页导入第一张券 | Dashboard → Import coupons → Coupons。日常从 Resources → Coupons 直接进入 | 导入确认后在对应渠道看到券名。首次设置可返回 Dashboard 检查导入任务进度。 |
| 导入运营整理的 Excel 券表 | DTC → Coupons → Import coupons → Excel → 选择 .xlsx → Confirm import | 核对名称、券码、库存、有效期。重复行有报错。用同码的新文件重导后，库存与有效期更新，已编辑的解锁条件保留。 |
| 导入 Seller Central 原始 Coupon 工作簿 | Amazon → Coupons → Import Amazon Coupon → Selling Account / Marketplace → 上传 .xlsx。若在通用 Excel 入口选了原表，可点 Review in Amazon channel，沿用已选文件 | 中英文表头都能解析。看逐行折扣、预算、日期和 ASIN 匹配结果。切换到另一销售账户会重新匹配。未知列须确认，每条可导入行的所有 ASIN 都须匹配该账户目录。查看错误行后，可确认 Show on FC 并点 Import valid coupons。 |
| 管理单券库存、兑换与积分 | DTC → Coupons → 点击券名 → Available for redeem、Stock、Points for everyone → Save changes | 关闭兑换并修改库存和全员积分，重开同券核对。商品跳转链接与解锁条件可随券维护。 |
| 从 Shopify 同步折扣，再管理特定折扣的券码 | DTC → Coupons → Import coupons → Shopify。同步折扣后打开单券 → Sync codes | 查看该券的上游码、同步和发放状态，筛选或翻页，勾选导入、取消勾选撤回，再点 Apply code changes。已分配但未兑的码可撤回，已兑换和状态不明的码受保护。支持唯一码的折扣另有 Generate unique codes。 |
| 把优惠券分配给全店或指定人群 | DTC → Resources → Coupons → Segment coupons | 检查全店模式与 Klaviyo 人群、多选或清空优惠券、默认人群和只读状态。保存再重开可见该人群的绑定，刷新保留选择。[人群配置浏览器检查](segments.check.cjs) |
| 使用 Toki 已有权益 | DTC → Settings → Integrations → Toki。连接后到 Coupons → 点击 Toki 券名 → Use in Toki | 当前权益来自 Toki，详情提供来源入口。切回 Shopify 来源时，之前保存的库存、兑换和积分仍在。 |
| 记录 Amazon 店铺促销及消费者卡面展示 | Amazon → Coupons → Manage promotions → Record Amazon promotion | 选择该账户的 Amazon Catalog Item，填写购买条件、优惠内容、起止时间。可选无需码、共享码或单次码。共享码需校验，选择展示单次码促销前须有可用码。 |
| 单次码补库及异常复核 | Amazon → Coupons → Manage promotions → 打开促销 → Import more single-use codes → Confirm code import | 导入 .xlsx、.txt 或 .csv。分别查看接受、重复、被拒行，确认后检查码池，再下载 Download duplicate / rejected rows 并核对具体行。 |

本轮在桌面 Chromium 走通了两类 Excel、来源切换、单券同步与撤回、促销建档及补库，实际检查了下载的异常 CSV 和 390px 导入窗口。Seller Central 文件采用与原工具一致的解析程序，测试文件含中英文原表结构、额外说明行、异常行和百分比格式。样例同步及生成的券码只存在本地浏览器。[优惠券浏览器检查](coupon-parity.check.cjs) · [原文件解析逻辑](../../../src/reorder/discount-files.ts)

原后台在 2026 年 6 月 22 日关闭了 Hommio 内新建和编辑 Shopify 折扣的按钮。用户本次确认沿用该决定，DTC 继续提供导入、同步与管理。同步或手工调整单券的库存、积分与发放状态仍在 Coupons 内完成。

## 订单、箱子、卡与活动

| 原运营目标 | 新界面入口 | 如何核验 |
| --- | --- | --- |
| 查订单及履约阶段，签样后查看设计 | Orders → Order list → 点击订单号 | 按订单核对购买数、单价、小计、收件地址、当前阶段、已记录的付款和运输信息。比较待签样与已锁定设计的订单，查看该订单已记录的正反面设计、签样状态和九阶段进度。[订单字段对照](order-inventory.md) |
| 从订单追到一箱、一张卡，亦可从 SN 反查订单 | 订单详情 → 箱号 → Cards。也可从运营配置 → Batches 按 SN 搜索，再点 Show SN | 看同一订单的全部箱号、每箱卡数与整箱 SN。输入实际样例 SN 应定位所属箱和原订单，未知或另一渠道的 SN 显示查无记录。 |
| 配置并核对批次当前体验 | 运营配置 → Batches → 目标箱的 Configure → Preview → 发布 → Experience | 六个模块分别配置默认内容。打开该批次的卡，检查当前配置及消费者预览。品牌拥有全部六个模块，遵循本项目已确认的 D05 权益规则。 |
| 按家庭标签设置 Campaign，投放到具体时分 | 运营配置 → Campaigns → Create campaign → Audience → Experience → Review & Publish | 验证起止分钟、优先级、AND/OR 条件和命中数；一次选择多个商品、当前渠道可用的券或店铺促销。保留其他批次默认内容。先预览样例家庭，再确认发布、查看状态或管理已发布活动。 |
| 比较批次默认值与 Campaign 覆盖，定位投放冲突 | 运营配置 → Preview & publish → 选 Campaign 或 Batch experience → Preview experience | 对照命中和未命中家庭、胜出活动、卡所属批次及各字段来源。同优先级冲突时回到活动更正后再发布。 |

可按 [订单明细检查](order-detail.check.cjs)、[结算与物流记录检查](order-record.check.cjs)、[批次与活动检查](magnets.check.cjs)、[SN 与投放旅程检查](magnets-parity.check.cjs) 及 [消费者预览检查](consumer-preview.check.cjs) 复核。

## 商品、内容和会员资源

| 原运营目标 | 新界面入口 | 如何核验 |
| --- | --- | --- |
| 导入 Shopify 商品，查 Amazon 账户目录 | Resources → Products。DTC 在清单中同步和搜索；Amazon 按商品名或 ASIN 查找 | 核对 DTC 商品名称、SKU、标签和同步状态，既有链接仍可打开详情。在 Amazon 对照卖家账户、站点与 ASIN。需变更真实 Amazon 目录时从 Manage Amazon catalog 进入。 |
| 管理 Quikr 关键词和默认目的地 | Resources → Quikr → 对应功能的 Edit | D14 五项配置支持按商品和优惠子项保存、取消或恢复自动链接。 |
| 配置问卷，验证按卡填答与渠道积分 | Resources → Survey → 打开问卷 → 保存并重新打开 | 核对题目与选项、排期、适用批次或维度、每卡重填间隔。DTC 核对完成积分和每卡上限。D07 的新增向导、题卡与汇总另按其规格验收。[问卷验收脚本](survey-union.check.cjs) |
| 管理社区采集来源与商品关联 | Resources → Community → Collection mode；打开相应内容 | 在有授权的样例查看同步开关、来源与标签；DTC 核对官方素材及关联商品，Amazon 核对符合条件的有文字评价和商品对应关系。真实采集与运营审批需在原后台检查。 |
| 编辑购物清单食谱与搭配商品 | Resources → Shopping list → Add recipe | 输入标题和 Mate product，可从目录选择或输入名称。保存后刷新并核对两项。 |
| 配置积分动作、每卡上限与会员等级 | DTC → Resources → Points → Per-card earning limits；具备相应连接时可进入 Tier rules | 核对积分动作是否启用、积分值、每日与每卡上限。保存等级规则后重开核对。 |
| 管理会员来源、卡身份与已发布钱包 | DTC → Resources → Membership；连接入口在 Settings → Integrations | 检查来源连接、同步、字段映射与 Published Toki wallet。真实会员、卡身份及钱包授权由原账户处理。 |

复核入口见 [积分、钱包及采集专项](resource-parity.check.cjs)、[资源交互检查](resources.check.cjs) 和 [渠道、资源与首次配置检查](operations.check.cjs)。

## 首页、分析和设置

| 原运营目标 | 新界面入口 | 如何核验 |
| --- | --- | --- |
| 首次进入并补齐配置，之后查看日常概览 | 首次从 HTTP 工作区根路径进入 Integrations；从 Dashboard 查看推荐操作或打开 Setup Status | 根据当前渠道逐项查看配置状态、业务影响和下一步。Amazon 可确认商品目录，再返回 Dashboard 查看进度。切换 Sales channel 后对照各自的资源和配置。 |
| 选择并排列经营指标 | Analytics → Metric library → Save metrics | 单一看板显示本月家庭活动和渠道归因。指标可增减和排序，刷新后保留各渠道布局。Load sample data 与 Run scheduled update 可验证本地样例刷新。七个旧报表地址均可进入同一看板。 |
| 更新品牌资料，预览消费者看到的配色 | Settings → Brand identity → 修改资料与颜色 → 保存 | 核对标识、品牌名称、网站、主色与辅助色，回看消费者预览与持久化的品牌资料。[品牌颜色检查](identity-colors.check.cjs) |
| 管理店铺商户权限、消费者登录与其他服务 | Settings → Integrations → 选择服务。Shopify 详情另列 Customer Account API → Configure consumer sign-in | DTC 检查 Shopify、Toki、Klaviyo 对应连接状态和授权入口；Amazon 检查本站点授权。可打开真实授权入口，实际 OAuth、密钥与权限需由有权账号验证。 |
| 查看追踪参数，管理登录账号 | DTC 从 Integrations → Shopify settings 查看；Amazon 从 Settings → Tracking 查看；账号在 Settings → Account | Shopify 设置内核对只读 UTM，Amazon Tracking 显示 attribution tag。账号页可点 Log out in Admin 在原会话操作。 |

复核入口见 [Analyse 恢复验收](analyse-restore.check.cjs) 和 [指标库、来源、渠道与账号检查](settings-parity.check.cjs)。

## 原工作区入口与数据环境

展开 **Open original workspace** 可进入原 Admin 或 Reorder。已核对 20 个 DTC 导航项、17 个 Amazon 导航项及 36 个原工作区地址。本机 Admin 会在未登录时跳到登录页并记住目标地址，进入后沿用 Admin 自己选定的渠道。本机 Reorder（8080）自动使用演示数据。真实发券、生产发布、履约、OAuth 和第三方写入须在部署环境用获授权的账号验收。

| 从新界面出发 | 原工作区入口及任务 |
| --- | --- |
| Dashboard 或 Setup Status | Channel dashboard、Workspace onboarding、Setup Status，继续原有首次配置及渠道任务。 |
| Orders 或 Batches | Order fulfilment、Reorder orders & batches、Batch and SN inventory，处理真实订单履约、分箱及卡库存。 |
| Campaigns 或 Preview & publish | Campaigns、Campaign editor、Preview & Publish，进入原编辑、预览及发布操作。 |
| Products 或 Coupons | Channel catalog、Amazon catalog、Channel coupons、Amazon discounts & promotions。DTC 的 Segment coupon assignment 保留旧有分群发券入口。 |
| Survey、Community 或 Shopping list | Survey audience and results、Reorder surveys、Community access and collection、Shopping list recipes。 |
| Points 或 Membership | Loyalty action rules、Membership and card identity，进入真实积分、会员与卡身份工作区。 |
| Analytics | Admin Dashboard、Reorder analytics，使用各自的入口查看已授权数据与报表。 |
| Settings 各页 | Brand profiles and identity、Provider authorizations、Workspace onboarding、Account and sign out、Channel tracking，对接真实品牌、授权、账号及追踪配置。 |

页面与原路由的逐项映射见 [工作区入口实现](operations.js)。

## 本机验收记录

2026-12-02，桌面 Chromium，单位为毫秒。每项首次打开使用新的浏览器上下文或独立页面，切换从实际点击入口计时，终点是对应字段可绘制。运营样例均有记录。Membership 的连接状态和保存的等级名分开验证。优惠券首屏耗时来自同一原型的离线文件，导入流程另在 4178 HTTP 服务走通。

| 页面与字段 | 首次打开 | 点击进入 |
| --- | ---: | ---: |
| Dashboard · 3,015 个家庭 | 97 | 31–32 |
| Setup Status · Shopify 连接状态 | 141 | 59 |
| Products / Amazon · 首条 ASIN | 70 | 43 |
| Shopping list · 默认食谱名 | 77 | 46 |
| Quikr · 当前意图名称 | 73 | 44 |
| Survey · 首条问卷名 | 81 | 47 |
| Coupons / DTC · 券名 | 136 | 32 |
| Coupons / Amazon · 券名 | 63 | 32 |
| Segment coupons · 当前分配的券名 | 88 | 81 |
| Points · 已保存的每次得分 26 | 98 | 85 |
| Membership · 已保存等级名 Brew regular | 90 | 89 |
| Community · 已有帖子的标题 | 92 | 89 |
| Preview & publish · 活动名 Morning ritual | 99 | 44 |
| 订单容器 / 批次 / 活动 · 箱号、批次号及人群字段 | 36–47 | 35–41 |
| Tracking、Account 及四个渠道设置页 · 参数、账号或连接状态 | 60–68 | 38–48 |

390 像素手机实走了 Excel 导入窗口、来源切换、人群分配和八个资源页面。磁卡容器、批次和活动的相应字段在手机上直达为 33–36 毫秒、点击为 38–44 毫秒。分析看板、订单明细与问卷另有分页面记录。[基础页面验收](README.md) · [订单明细](order-inventory.md) · [问卷与汇总](survey-comparison.md)

在根目录执行下列命令可复核主要操作。优惠券检查会在独立浏览器上传测试文件并验证异常报告。

```sh
COUPON_CHECK_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/coupon-parity.check.cjs
HUB_SEGMENT_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/segments.check.cjs
node --test docs/design/brand-hub-v1.1/operations.check.cjs docs/design/brand-hub-v1.1/magnets-parity.check.cjs
node docs/design/brand-hub-v1.1/resources.check.cjs --browser
node docs/design/brand-hub-v1.1/insights.check.cjs --browser
npm run typecheck
```
