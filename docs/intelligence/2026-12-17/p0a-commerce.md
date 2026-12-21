# P0-A · 同一件香草商品的曝光、点击和购物车

2026-12-17，独立本机 h02t-handson，品牌 9017，DTC。5173 的登记卡页面、4180 的业务 API 和已登录 Brand Hub 共用这个隔离库。商品为 Vanilla Oat Bites，商品 ID 为 90170000-0000-4000-8000-000000000001，演示 Shopify 规格为 901711。浏览器仅模拟站外图片与商品规格。没有新表或迁移。

## 从看到到移除

工程卡 DEMO-P0A-QA 分两次打开首页。两次访问均有机会同时看到 Banner 和列表中同一件香草商品。第一次完全遮挡 1.45 秒，遮挡期间零曝光。撤去遮挡并将 Banner 设为全透明 1.35 秒，Banner 仍为零曝光；恢复可见后点击 Banner。第二次点击商品列表。每次访问都核对点击和曝光的 view_id 相同，继续停留不会重复计该位置。随后实际加购、加一、减一和移除。浏览器发出的以下 10 个不同 ID 在 public.hommio_event 按品牌、DTC、SN 和商品逐条核对成功。移除请求使用原 ID 重投，最终仍只有一行。

|实际入库动作|位置或数量|事件 ID|
|---|---|---|
|product_impression|product_list · 第 1 位|a1f4ca4d-9c27-4765-aa9e-b177aea8e9cb|
|product_impression|banner · 第 1 位|8dc06804-75aa-45d5-91c4-6ae2e0efc8b2|
|recommendation_click|banner · 第 1 位|b19a8d8d-b71c-495c-b6ad-9e4a68013079|
|product_impression|product_list · 第 1 位|0209cc85-0d01-4a89-b082-9b2fc98793e3|
|product_impression|banner · 第 1 位|a85b8e82-e3c9-48ac-82f1-7404682ce742|
|recommendation_click|product_list · 第 1 位|2f46e39b-bc84-48de-99e1-ae551d8dc0d4|
|cart_add|0 → 1 · 序号 1|113fea78-4dcc-4ad3-b45b-a25f758cadf4|
|cart_quantity_change|1 → 2 · 序号 2|304bc9a7-f43e-4b59-9ae0-459f3309f660|
|cart_quantity_change|2 → 1 · 序号 3|a721f919-4371-465a-8447-fd5a843f0faf|
|cart_remove|1 → 0 · 序号 4|c42511a0-d562-40b7-b153-7e4c633bd50f|

浏览器中的购物车继续按标签页保存，数量改变后异步记录动作。存储的数量是操作前后值；cart_id 和 sequence 让同一个购物车内的变化可以按顺序重建。详情请求、准备结账和成交沿用各自原有口径，本次没有消费订单。

## 品牌现在可以看到什么

在独立品牌会话打开 Analytics，本月 Product impressions 为 **18**、Recommendation clicks 为 **14**、DTC jump 为 **2**。香草商品行分别为 **12 次曝光、12 次推荐点击、2 次外跳**，可可商品行分别为 6、2、0。品牌累计包含之前缺曝光埋点时已有的点击、工程复试和其他本机卡动作，不能用累计点击数除以累计曝光数 判断消费者转化率。本次指定香草验收窗口单独贡献 4 次曝光、2 次点击、4 次购物车变化。现有品牌页面提供商品汇总，本轮没有新增按位置或按购物车事件展开的后台界面。[实际品牌读回](p0a-commerce-brand.json)

## P0-B 可以筛哪些卡

从隔离库直接执行近 30 天只读查询。在品牌 9017 的两张卡中，**DEMO-P0A-QA、DEMO-P0A-TRY** 均有 Banner 和商品列表的合格曝光。只有 **DEMO-P0A-QA** 具备两个位置分别在同次访问、同一内容版本曝光后又点击的完整证据。该卡也命中加购、调整数量、移除，以及某个购物车该规格的末次观测是移除。TRY 没有命中这些购物车动作；未命中只能说明指定窗口内没有对应记录。历史无 placement 的点击不会被倒填来源。

分群粒度为卡。cart_id 表示卡和店铺下的一次标签页购物车上下文；复制浏览器标签页可能复制已有 sessionStorage。最后观测移除不等于未购买或弃购。全品牌 hi.fact 为 0（以随附 SQL 快照为准）；当前交付是可复算的源表筛选，动态成员刷新仍属 P0-B。[SQL](p0a-commerce-check.sql) · [分群与逐 ID 快照](p0a-commerce-db.json)

## 采集合同与局限

- 本机开发服务、指定隔离 Supabase 地址及 5173 来源三项共同启用登记 DTC 卡的合同，Toki 卡维持既有路径。服务端对实际下发的位置绑定品牌、渠道、SN、商品、位置、顺位及内容指纹。Banner 有可靠归属时附活动 ID；未证实归属时省略。指纹反映已下发的内容字段，不校验外部 URL 上图像字节是否被替换。
- 消费者页面至少一半进入视口，4×4 网格中至少 8 个点命中该元素或其子元素、页面在前台并持续约 1 秒才记录。Banner 有图时还须等图片可用。这是可见机会的浏览器测量，不能判定人眼注视。visibilitychange、低于阈值、当前购物车抽屉遮住或页面卸载会重置待计时。相同访问内同一位置及版本计一次。该口径仅覆盖商品型 Banner 与 For You 商品列表。
- 点击可早于一秒，此时保留点击、没有合格曝光。曝光和点击复用服务器验证的位置凭据和 view_id。卡会话内其余浏览者不会因此获得个人归属。购物车只收同品牌同渠道商品，检查动作与数量变化相符，规格来自本地浏览器呈现的商家组件。
- 日志不阻塞购物。断网或不可用的浏览器存储可能造成缺口；没有持久离线重送队列。服务器重启后应刷新页面重新取得本机投递凭据。缺少个人身份、可信订单和消费回执时，不从这些日志推断购买或支付。这些限制继续保留到后续验收。

## 复验

首个红测报告 Missing product_impression（banner）。接入后发现 Chrome 原生可见性标志将带子元素的可点图片标为遮挡，实测几何比例 1、图像已载入，改用视口阈值与前景采样并加完全遮挡反例。最终执行的浏览器脚本返回 PASS 10 actual browser events and same-ID replay，逐行核对所有 HTTP ID、名称和属性。两仓 TypeScript 检查通过；后端两个数据合同测试通过。没有改动品牌页面布局。

1. 从品牌主仓运行 `node docs/intelligence/2026-12-17/p0a-commerce-browser.cjs`，工程卡会新增真实操作。[浏览器证据](p0a-commerce-browser.json)
2. 将该文件 events 的 id 以逗号连接作为 psql 的 ids 变量，在本机隔离库执行 p0a-commerce-check.sql。将每份回执与同 ID 的数据库行相比。用 `node docs/intelligence/2026-12-17/p0a-surface-readback.cjs --demo --commerce` 在已登录品牌页复读。
3. 人工自测请用 [DEMO-P0A-TRY](http://127.0.0.1:5173/p/DEMO-P0A-TRY)，商品详情的离线演示规格可用[打开离线试卡.command](打开离线试卡.command)。现场操作会继续改变品牌累计数。

原业务补充回归覆盖多规格购物车增减与结账、按商品 ID 打开购买目标、拒绝覆盖目的地、保留归因参数。原多规格用例在普通 Chrome 配置下有不稳定记录，曾在切换规格时丢失测试控件；隔离浏览器阻断外部解析、允许 127.0.0.1 和 localhost、关闭 Service Worker 后，四项同次运行 4 passed（5.0 秒）。这些替身回归与上面的正式本机库对账分别计数。
