# P0-A · 去结账与已付款

**首次嵌入测试记录（持久库复验见文末）**　本机源代码已实现购物车点击收件，签名付款沿用既有订单积分链路。本轮在进程内运行两端请求处理函数，使用独立的 PGlite PostgreSQL 实例核对实际写入。浏览器、PostgREST、隔离栈 h02t-handson 的持久表及 Brand Hub 页面仍待复核。嵌入实例只在测试内有效，未执行持久库迁移。

## 数据来源与归属

- 外部订单优先使用品牌、店铺、平台和 Customer ID，再按订单 ID、商品行、数量、支付和退款状态建事实。Klaviyo Profile ID 单独保存，跨平台须有经过核验的关联。品牌授权的历史订单即使没有 HOMMIO 点击，也可用于该店消费者购买画像；归因到某次 HOMMIO 推荐需要额外依据。无 Customer ID 的订单只保留可核验订单粒度。没有可访问的订单来源时，付款状态未知。
- 外部 Shopify、Klaviyo 同步不主动取消费者邮箱、电话、地址，身份关联不用这些值。缩减字段与品牌授权、受保护订单数据访问是两个条件。现有 Shopify 手工同步、券核销和 Klaviyo 档案匹配有遗留邮箱路径，尚未完成改造；本次模拟回执只含订单核验字段。邮箱、电话、地址缺失不会妨碍这个合成支付样例通过。
- 消费者自己在 Quikr 提交的原话和原音作为当前品牌第一方数据按原方案完整留档。自述的联系方式不会转成联系人目录或跨店身份键。[原件方案](source-utterances.md)

## 写入与测试读数

|步骤|证据与判定|
|---|---|
|购物车两个单位一行，点击 Checkout|在启用本机 commerce 合同的卡上，链接点击发起 checkout_started。打开购物车和预备目的地均不发此事件。嵌入测试调用正式收件函数，读取一行 hommio_event，SN PAY-TEST、事件 67657374-0000-4000-8000-000000000001、cart、line_count=1、unit_count=2；同 ID 两次收件仍为一行。没有向事件传入消费者身份、金额或付款状态。|
|客户端声称付款、错误签名、待付、预授权、部分付款、错 Customer ID|消费者接口拒绝 order_paid，错误签名返回 401。其他回执依原通知协议处理，此时 hommio_purchase_intent.order_id 仍为空。|
|同店已绑定，完整付款|测试预置合成购买资格及已核验身份。验证签名和处理通知使用真实代码。支付 payload 只含必要测试字段，店内 shopper 99021，订单 74001，商品 90171，同一个 token。原库迁移中的 hommio_settle_purchase_points 函数实际运行；第一次确认及同一通知重放后只有一个 order_id 和一笔 +3 积分。|
|全额退款|原订单反转标记为 true，积分净额回到 0。购物车点击仍是历史事实。|

测试替身包括租户配置、卡上下文、商店资格以及 PostgREST 调用适配；结算采用原 SQL，事件和积分写入嵌入式 PostgreSQL。可在主仓运行 `./node_modules/.bin/vitest run tests/shopify/checkout-payment-isolated.test.ts tests/consumer/checkout-started.test.ts tests/shopify/orders-payment.test.ts tests/shopify/purchase-points.test.ts --maxWorkers=1`。[跨路径测试](../../../tests/shopify/checkout-payment-isolated.test.ts)

## 后续真实栈验收

使用主仓命令 `node docs/intelligence/2026-12-17/p0a-commerce-browser.cjs --checkout` 在 DEMO-P0A-QA 实际点击购物车 Checkout，按浏览器收件 ID 查持久库。分别核对无绑定、无订单共享、已绑定及品牌允许订单回执的状态。仅本机测试凭据签名的回执可以模拟商家付款，测试数据与商业收入分离。品牌汇总必须分别列结账发起和已核验付款；尚未验证当前后台有这两个独立读数。本次自动审批因额度限制未执行隔离库的只读结构检查。

**已知限制**　checkout_started 目前覆盖购物车链接；Buy now 保留独立的购买按钮事件。样例中的身份、资格 token 在测试内预置；同一次购物车点击与订单之间没有新增通用外键。积分核验要求有效购买资格、启用积分规则等条件。不发积分的真实订单、访问 HOMMIO 之前的品牌订单仍需独立的订单事实链路，才能完整支持 Customer ID 冷启动画像。点击量、积分发放量均不能代替品牌全部订单量。

## 12 月 18 日本机持久库复验

|操作|实际读数|可以据此判断|
|---|---|---|
|5173 的 DEMO-P0A-QA 打开 Vanilla Oat Bites，加购并改到 2 件，点击 Checkout|4180 返回 200。隔离库 public.hommio_event 的 ID 为 `5b8bf758-4ac1-4381-9325-9473750cf579`，品牌 9017、SN DEMO-P0A-QA、checkout_started、cart、1 行 2 件。该卡该事件由 0 增至 1，order_paid 事件为 0，已关联订单的购买资格为 0|P0-B 可筛出发起结账的卡。未获得可信订单时，这张卡的付款结果为未知，不能归入已付款或确认弃购人群。|
|独立合成付款，在本机 h02t-handson 的事务内调用正式结算函数|合成店内 Customer ID 99021701、订单 74001701。错人未关联；付款和重放后 hommio_purchase_intent 关联一单，hommio_point_ledger 一笔 +3。退款后两笔，合计 0。事务回滚后该测试订单 0 条|验证现有购买积分分支。身份、购买资格和规则是测试前置，与上一行点击之间没有订单级归因。|
|演示品牌登录 4180 查看 Analytics，读取 DTC 最近 7 天 live-overview|页面可见 Product impressions 20。正式 API 返回 200，verified_attributed_sales 为 no_report、display=null、sample=false；没有独立的 checkout_started 或已付款计数|当前品牌分析页的曝光有值。去结账可在库中核对，品牌还不能在这个看板对账结账与付款。|

运行命令为 `node docs/intelligence/2026-12-17/p0a-commerce-browser.cjs --checkout`。付款复算使用[可回滚演练](checkout-payment-rollback.sql)。签名、待付、部分支付、错人、重投等处理函数测试随原四组再跑，13/13 通过。演示店的 webhook_tenant_key 为空，隔离库未提供现有后端调用的 fc_vault 系列函数，4180 的已签名付款 HTTP 全链路仍待验。本次未更改授权或签名配置，也未产生真实交易。后续先在隔离栈补齐仅供演示店使用的接收配置，再做 HTTP 重投；通用订单事实与品牌报告分别验收。

## 12 月 18 日 4180 正式 HTTP 入口复验

临时使用演示品牌 9017 专属的本机签名配置，URL 仅指向 127.0.0.1。现有默认演示配置下带合成签名得到 500；在同一端口加载代码已支持的本机店铺限定配置后，经过 HTTP 路由、签名校验、PostgREST 和 h02t-handson 实际结算。演示准备了积分规则、购买资格和店内 shopper 99021701。未使用邮箱、电话、地址、真实店密钥或外部订单。

|发送的合成回执|HTTP|隔离库实际结果|
|---|---|---|
|签名错误|401|无关联订单、0 笔积分|
|待付、部分支付、错 Customer ID 的足额付款|各 200|每步均无关联订单、0 笔积分|
|正确身份、足额付款|200|订单 74001702，1 笔 +3|
|重放同一份付款请求正文|200|同一订单，仍为 1 笔 +3|
|全额退款|200|原购买资格标为 reversed，两笔积分净额 0|

清理本轮专属资格、积分、投递状态和临时配置后，经独立查询原结账事件仍为 1，本轮合成订单和投递状态均为 0，演示店租户键已恢复为空。5173 试卡和 4180 登记卡 API 均返回 200。这项验收覆盖本机店铺限定签名路径；Vault 配置、真实店授权、通用订单事实和品牌分项报表分别待验。
