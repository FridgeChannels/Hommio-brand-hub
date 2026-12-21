# P0-A 本机生产结构复验与品牌结账读回

2026-12-18。正式试卡仍连接 h02t-handson。旧结构恢复在另建的、仅通过私有套接字访问的 PostgreSQL 17.6 合成库执行。现网本轮仅补读订单批次表及函数、枚举的结构。Hommio 根目录原有导出保留原版。

## 旧库兼容性

在合成基线上先检查 payment 外键及 shop_order 缺失，再按已取得的 17 项生产目录还原。为订单表补上 production_batches、时间戳函数及账户读取依赖。安装候选前、安装后和从备份恢复后，三套库的 17 项目录比对均相同。可比较字段包括所列策略、触发器、父表、外键以及快照记录的授权和 RLS 标记；函数权限按授予对象和授予者比较。四项原订单行为在三态各自通过：更新时间、支付引用保护、账号 A 和 B 各只读回自己的合成订单。[恢复程序](rebuild-local-production-parity.py) · [逐态数据库结果](local-production-order-results.json)

三态各 27 个应用及界面检查通过，19 项可比业务输出一致。收入字段 USD 22.00 在三态的冷开／切换分别为 260／79、202／81、187／79 ms。首轮测试在 UTC 日期已跨日、工作区日期仍为前一日时失败；测试报表用工作区 America/New_York 的日期重建后，原收入断言通过。[升级及恢复](exit-local-upgrade-parity-result.json)

## 品牌实际读回

品牌 9017 登录 DTC Analytics 月报，Checkout starts 实读 1，与登记卡购物车发起事件在持久库中的 1 行相符；归因销售仍为 no_report。按品牌、渠道及时间窗读取，仅计 source=registered_card、entry=cart 并有 SN 的 checkout_started。查询剔除样例。没有合格记录时返回 unknown_coverage，不能据此宣称销售或弃购为零。简版按天概览保留原查询范围。四种电脑宽度及 125% 布局缩放均测到该字段。冷开 166–453 ms，切换 80–82 ms。[浏览器测量](checkout-brand-paint.json) · [本机复跑](checkout-brand-paint.cjs)

## 外部订单最小字段

本机两条旧路径有变更。手工订单 GraphQL 不再请求邮箱；订单及签名通知核销按订单、券码、金额和 Customer ID 处理，核销写入不携带 customer_email 和原始订单 JSON。共享券仅在同品牌、同券码、同 Customer ID 有唯一分配记录时关联分配，无 ID 或歧义保留订单级核销。改变之前按邮箱或最近一笔分配兜底的行为；既有历史记录未批改。不能凭该关联推断换店前后的身份连续性。正式多店来源仍待验。[手工订单字段测试](../../../tests/shopify/order-field-boundary.test.ts) · [共享券核验](../../../tests/coupons/shared-assignment-read.test.ts)

红测分别证实旧版缺少 checkout_starts、空覆盖会被表示成零、订单查询主动取 email、核销传联系人或无 ID 时仍找分配。修改后月报、原统计、订单、签名及券共 7 组 40 测通过；共享分配的两种 ID 格式和歧义另 1 测通过。后端 typecheck 通过。付款 HTTP 到隔离库的演练为上一轮独立证据；本轮新增核销字段边界的证据来自受控请求测试。

## 阶段出口

上线条件仍未满足。演示品牌目前有 0 个可信外部身份、0 个 Klaviyo 配置和 0 个个人成员缓存。旧卡登录及旧 Klaviyo 查询仍有邮箱路径，需要补基于同店已证实 Customer ID ↔ Profile ID 的来源、撤销及未知行为，再做兼容验收。P0-A 原话原音归档、商品及消费者画像、用途收据与历史、可信订单事实、检索及全链路回归继续按任务表推进。P0-B 等候 P0-A 退出。正式订单系统的联系方式字段仍由旧业务管理，本次分析及核销改动没有迁移那些数据。
