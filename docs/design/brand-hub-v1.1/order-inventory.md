# 订单详情字段对照

D05 要让品牌运营从 Orders 打开一笔订单，即可在首屏核对购买的磁卡、数量、单价和小计，在同一商品行查看签样，再核对配送、历史费用和付款。D06 与这张详情共用履约阶段、签样和按订单查看箱子的入口。下表是验收口径。原型里的订单、签样、账单及物流记录是本地样例，由页头的 `mockdata` 标明整单样例来源。正式品牌数据仍需用对应品牌和渠道的订单单独验收。[开发清单](../../development-list.md) · [本版范围](../../this-version.md)

## V1.1 原附件与批注中的订单

《Page Inventory & Navigation Map V1.1》O02（原附件《已粘贴的文本.txt》第 197–216 行）要求单页六区、两个操作，已确认的订单信息以查看为主。批注中的 ORD-1048 落实了这六区。O01 还在订单列表提供每单已购模块这一列。[原型入口与原始任务](README.md) · [订单样例和路由](magnets.js)

| O02 原区块或操作 | 批注时 ORD-1048 的内容 | 新布局及验收条件 |
| --- | --- | --- |
| Order Overview | 单号 ORD-1048、Delivered、Nov 24, 2026 | 页头显示当前单号、下单日及状态。处理中订单有更具体的履约阶段时显示该阶段。待办另列在页头下方。 |
| Product Information | Daily ritual magnet、Fieldwork Coffee 卡面示意、印稿说明 | Items 的磁卡行列模板与实际留存的正反签样缩略图，点图可放大。按同一笔订单的锁定状态与各面记录决定是否有图。 |
| Purchased Modules 与 View Purchased Modules | 六枚模块标签、页头跳转按钮 | 删除该区、按钮和 O01 对应的模块数列。品牌可使用 Product Recommendation、First Screen、Utility、Belonging、Points、Coupons，不依赖某一单的档次。 |
| Order Configuration | 2,400 magnets、每张 $2.40、小计 $5,760.00 | Items 同行列数量、单价和行金额。直接访问或从列表点击进入时，桌面及手机均以该单数量绘制可见为终点，各须小于等于 1 秒。 |
| Delivery Information | Fieldwork Coffee · Roastery、18 Alder Street、Dec 1, 2026 | Delivery and batches 列收件方和地址。未送达时，页头显示预计到货日或预计区间；已送达时，页头显示实际记录的签收时间，原预计日期归入 Order timeline。 |
| Related Batch 与 View Related Batch | BAT-024、模板名、页头批次按钮 | Delivery and batches 按当前订单显示箱数和各箱号，点击箱号查看该箱的卡和当前默认体验。未分配时显示 No batches assigned。 |

## 正式品牌 Admin 的九个履约阶段、签样和箱子

当前 `BrandOrdersPage` 从 `/api/admin/orders?channel=…` 读取登录品牌在当前 DTC 或 Amazon 渠道的订单。原页先显示清单，选单后在页内打开详情。它提供采购事实、履约阶段、签样和按单查箱。历史 Orders & Delivery 使用另一套读取接口，负责后文的金额拆分、付款和配送进度。[品牌订单组件](../../../src/dashboard/components/brand-orders.jsx) · [品牌订单读取](../../../src/api/brand-orders-read.ts) · [Admin 导航](../../../src/dashboard/components/admin.jsx)

| 正式 Admin 原字段或操作 | 新布局及验收条件 |
| --- | --- |
| ID、Quantity、Amount、Product template、Shipping | 单号进入页头，数量及模板进入采购明细，地址进入配送区。原 Admin 的 Amount 来自 `order.amount`，按整美元显示；历史费用快照另有 `order.total_amount`。核对金额时区分商品小计、含税运订单总额和实付金额。 |
| Stage / Fulfillment stage | 历史 Admin 的九个可用阶段依次为 Design In Progress → Awaiting Design Approval → Design Approved → Production → Quality Check → Ready To Ship → Shipped → Delivered → Completed。新页头使用当前状态；Order timeline 按保存的日期和阶段记录展示，与顾客进度对应。待发生且没有记录的生产节点不逐一铺开。 |
| Design / Front / Back | 原 Admin 自 Design Approved 起允许返回该订单实际留存的 front、back。验收锁定前、锁定且两面有图、仅一面有图，以及锁定后无图。逐面只显示有记录且可用的签样。未锁定提示 Design Lock，有图时可查看对应面；原型签样要能识别为样例。 |
| View boxes | 从订单详情点箱号进入对应批次。从 Batches 点 Show SN 展开该订单内所选箱的序列号，点 Configure 配置同一箱。 |
| Modules / Purchased modules | 旧 Admin 有已购模块文本。按 D05，从新订单列表和详情移除，当前品牌的六模块适用于批次和活动。 |
| 采购及履约的只读属性 | 原 Admin 允许从订单进入箱单。品牌查看数量、金额、模板、地址、阶段及签样，无需重填，也没有在详情修改采购数量、金额或履约阶段的操作。 |

## 历史 Orders & Delivery 的条件字段

历史 `/orders-delivery?order=…` 使用 `/api/fc-orders/:orderNumber`。列表按 Active、Completed、All 筛选，显示订单号、套餐名、状态、总额、数量和最近更新时间。详情另列下单日、状态说明和下一步提示。以下各项取同一笔订单已保存的明细或历史快照。原型使用独立样例验证这些显示条件。[历史页面及其条件渲染](../../../src/dashboard/components/orders-delivery.jsx) · [业务读取和字段来源](../../../src/services/fc-order.service.ts) · [历史产品需求](../../Orders%20%26%20Delivery%20产品需求文档.md) · [运营数据说明](../../Orders%20%26%20Delivery%20运营数据说明.md)

| 历史字段 | 新布局及验收条件 |
| --- | --- |
| 订单号、套餐名、下单日、总数量、履约状态、最近更新时间 | 页头和采购明细核对订单标识及主商品。套餐名来自历史定价计划或已存商品行，产品模板是独立字段。套餐名有记录时在 Items 显示，最近更新时间有记录时在 Order timeline 显示。 |
| Items | Items 默认展开，按行展示已保存的商品或附加项目，列出名称、数量、单价和行金额。Charges and payment 显示有名称的费用调整及其带符号金额。订单总购买量与某个附件的行数量分别读取。 |
| Subtotal、Discount、Shipping、Tax、Total、Currency | 在 Charges and payment 内核对已存费用和币种。若商品行已呈现唯一非零金额、已存小计与总额也相等，则省去重复小计；其他情况保留小计。有非零折扣显示扣减，已记录的零金额保留零。未知费用显示缺值或记录未提供的提示。历史服务曾将部分空金额转成 0，原型不据此补零或重算历史总额。 |
| Payment status / Method | 原页面在有费用快照且有付款状态、方式或时间时展开 Payment。状态可为 Paid、Pending、Unknown。方式优先用已存钱包、卡品牌及掩码后四位，其次使用可读的支付方式。有付款记录但缺方式时提示方式不可用，整段记录缺失时提示 Payment details unavailable。 |
| Paid on / Amount paid / Invoice | 付款时间及发票号各自有值才显示。原页仅在 Paid 时使用该笔订单总额显示 Amount paid。全额结清且已付金额等于总额时，用 Total · Paid in full 合并相同金额。部分付款或实付与总额不同时单列 Amount paid，有欠款时显示 Balance due。未知或待付订单不显示实付金额，也不生成发票号。原界面提供发票编号。 |
| Progress / status guidance | 历史五个顾客进度点依次为 Order placed、Payment confirmed、Design & production、Shipped、Delivered。新页头承接下单和签收，Order timeline 承接已记录的付款、生产、发货等节点与当前阶段。只有里程碑日期、没有签收时刻时，保留该日期对应的送达事件。 |
| 暂停、取消及内部完成状态 | On hold 显示原因（有值时），保留暂停前进度；Cancelled 显示取消原因（有值时）；保留此前已发生的事实，后续阶段停止推进。历史页将已送达、内部发放规划、发放中和内部完成归入 Delivered。缺历史样例的分支待验。 |
| Action needed | 有有效待办时，进入详情即可看见标题；说明和 Due 日期分别有值才出现。无有效待办时收起整个待办区。历史服务忽略已交付订单遗留的待办。待办与九阶段中的 Awaiting Design Approval 可同时出现，不能只凭阶段编造待办或截止日。 |
| 地址与收件方 | 配送区优先显示记录的格式化地址，否则按街道、第二行、市、州、邮编、国家组合已有字段。姓名有值时显示，无地址时显示待确认。 |
| Shipping status / Carrier / Tracking number | 在 Delivery and batches 的 Tracking 行显示该单的承运商及追踪号。物流状态与订单状态分别取自对应记录。运单号可单独查看，是否有外链另行判断。缺乏物流资料时显示未提供追踪信息。 |
| Track shipment / 发货、预计和签收日期 | 有可信 HTTPS 承运商链接才提供新标签跳转。历史服务核验 UPS、FedEx、USPS、DHL、Canada Post 的明确域名及 URL 凭据。旧接口可返回发货时间、预计起止、实际签收时间；旧组件仅在进度里绘制已有完成日期。新布局将有效的追踪外链直接放在承运商与追踪号上，只有号码时可查看文本。已发货日期进入时间线，预计和实收分别展示，缺签收时刻时保留空缺。 |
| 历史数据边界 | 单笔详情返回品牌可见的进度与物流。内部发放计划、实际发放数量、内部备注及完整事件流水不属于品牌订单详情。 |

旧详情还有返回订单列表的入口。桌面用页头 Order list 面包屑，手机在单号上方保留 All orders，使用真实点击验收返回当前渠道的列表。[订单浏览器用例](order-detail.check.cjs)

## Reorder 的独立分配操作

Reorder 的 FC Orders 包含 Total Ordered、已分配数、Remaining、每批 Amazon Catalog Item / 数量、Ship-to / Fulfillment destination、Requested ship date，以及保存、提交分配和进入生产的操作。每单最多 6 批、单批至少 1,000 张及余量校验由 Reorder 的既有规则处理。D05 / D06 的订单入口只读查看关联批次和箱子；从订单进入对应对象时，不会新建、分配或提交 Reorder 批次。[Reorder 工作区](../../../src/reorder-dashboard/components/app.jsx) · [分配数量规则](../../../src/reorder/batch-allocation-rules.ts) · [原有行为测试](../../../tests/reorder/orders-batches-prd.test.ts)

## 样例与验证记录

- DTC 的 ORD-1048 用于核对 2,400 张、BAT-024 以及有记录的费用、发票、追踪和签样。ORD-1046 用于核对 800 张、待分批、锁定前、待办和付款或追踪记录缺失。切换渠道时须重新核对订单身份，不能套用 DTC 的财务或物流记录。[订单详情测试](order-detail.check.cjs) · [历史字段测试](order-record.check.cjs) · [箱单旅程测试](magnets-parity.check.cjs)
- 旧 D01 的首次打开和点击耗时见原型说明。D05 曾以原 compact 的 BAT-023 和原 essential 的 BAT-022 实操六模块与跨批次活动覆盖。订单重排、补齐历史字段后的测试命令、桌面与手机数据可见耗时，以本轮变更记录为准。用例文件列出的分支须实际执行后才能计为通过。[原型说明](README.md) · [功能变更记录](../../feature-change-log.md)
- 本地样例只能验证对应状态和交互。真实订单、付款、签样图片及承运商实际跟踪结果保留为待验。零折扣、暂停和取消按相关费用与配送测试的实际记录验收。

2026-12-02，上一轮订单详情的补充浏览器用例先复现了只存背面仍显示正面的情形。按订单的签样记录取图后，Chromium 从订单列表进入临时注入的 ORD-1047 样例，已核对仅背面可放大、空正面无法触发查看；锁定后两面均缺时显示缺图说明。用同一入口验证了按记录拼接的收件人、地址第二行和邮编，以及地址和预计日期均缺时的待确认状态。临时数据限于独立浏览器上下文。该轮五项订单浏览器用例通过，ORD-1048 数量在 1698 × 945 和 390 × 844 视口直接打开各为 40 毫秒，从列表点击分别为 50 和 48 毫秒。[订单浏览器用例](order-detail.check.cjs)
