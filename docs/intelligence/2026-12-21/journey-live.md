# P0-A · H06b · 12 月 21 日线上 B02 回归

范围为 TapNext 普通及模拟消费者端、服务和相关数据库增量。按本次新增授权更新服务器，只使用 B02 尾号 E9DA，保留 QA 记录。未使用 B03，未操作付款、发货、真实发券、营销或旧数据回填。

## 线上 Chrome 与 Supabase 读回

下表为事件 ID 或轮次的前八位。通过 sim_access.consumer_event 按 sn、simulation、访次和 turn 核对。普通记录取实际执行时间，模拟使用美东业务时间，另存实际接收时间。

|核验对象|实际证据|结果|
|---|---|---|
|普通 Quikr|意图接口 200，11 类功能可见。输入 2afbfab6，回复 b0294c86|通过，文字输入|
|模拟 Quikr|意图接口 200，功能介绍 68cdd696。咖啡因问题 fb8b94ed 的输入 8bbcde83、回答 7c367b56、商品点击 e11df668、详情 9a2df250、展开 3f59e87d、可见 124d8b10（2619 ms）、折叠 5f4adaf6|同轮通过。not_listed 表示资料缺失，不能断言不含咖啡因|
|模拟复验|347187d0，点击 310abdb5、详情 44ff8966、说明可见 47f1df3d（2595 ms）|两轮都有点击和实际加载。第二次按 Back 15 秒后仍为 /store，返回 Quikr 未通过|
|普通商品|首次脚本异常 5186aaa4。重试后详情 61c574d2、展开 7ec69fc8、可见 f1cbea4c、折叠 db5c947c，返回首页成功|异常有记录，不能断言外部脚本稳定|
|新增明细|两入口均读到 product_loaded、product_visible_time、product_offer、product_details_open / close / visible、surface_exit。另在模拟读到 surface_scroll、quikr_result_click，普通读到 product_issue|10 类均有线上样本，不代表两入口分别覆盖全部组合。加载、曝光、注意和点击分别统计|
|模拟积分|唯一启用的 monthly_nfc_goal，1/4 至 4/4，每月一次 15 分。模拟 2–8 月共 7 笔，sim_access.reward 合计 105。兑换响应 200，券记录 6a207721，刷新 1 张模拟券，sim_access.household 余 5 分|100 分档通过，正式积分未入账。未验 300 分档或未启用任务|
|模拟 Shopify|首次授权回调 400。相同无凭据样本在公共入口与旧服务返回 Invalid Shopify connection，新服务要求浏览器凭证。替换 Caddy 2.6.2 的 query state=sim_* 匹配后，公共入口与新服务一致。由原浏览器发起并模拟取消，302 返回同卡模拟券包，connected=false。真实重试曾在 Shopify 超时|取消通过，成功登录与退出见下一行|
|真实 Shopify 登录与退出|可见浏览器中使用 Mark 已有 Shop 身份，回到 B02 原模拟券包，connect=success，刷新仍为 Shopify account connected。断开后曾出现 Quikr 语音页，返回券包刷新可重新连接。sim_access.action 同设备 b02-qa-visible-1221 美东 11:45:53 连接 b7233467，11:46:23 断开 8247dd43。退出后该卡有效模拟、普通登录均 0|绑定与断开通过。未确认断开后页面跳转原因，邮箱验证码路径没有独立成功实证|

## 未闭环的页面行为

模拟提问第二轮有离开 Quikr（356aee6b）和打开 store（41ccf2e6），折叠说明后未见对应的返回记录。需按相同商品与滚动位置对比普通和模拟，分开验证返回按钮、浏览器历史与商品内嵌页。普通入口此次成功返回是从首页进入的商品，不能当作 Quikr 返回通过。断开账号后也需核对触控目标及是否保持在账户面板。测试未要求或启用麦克风。

## 部署及恢复

- 发布前两仓 main 基线 9efdca9、00eda93 加当前选定工作区改动。两端构建和账号、模拟相关 18 项专项通过。[本机明细](simulation-time-device-review.md) 与 [日志合同](journey-events.md) 保留原始记录。扩大回归此前消费者 30 项、品牌 6 项未通过，未重跑整体套件。没有重新验证麦克风、普通账号 OAuth 或销售闭环。
- Supabase 生产合并迁移 20261221084250_hommio_simulation_features_and_journey_events 包含 20261221082000、20261221083000 两份 SQL 及 observations.sql 的 public.hommio_p0a_observe 函数更新。已检查模拟登录尝试、登录、奖励三表 RLS、受限服务调用及事件校验。仓库与线上迁移号不同，发布前核对历史和对象定义，禁止重复应用或盲目推全部迁移。
- journey-1221-r1 包 SHA256 为 0fece54b6316249dc438d21aed1b7555f86b1949b5e9b07d8463577b14ac98f8。模拟入口 18507，模拟 API 与模拟登录回调 18508，Quikr 18509，普通静态 18510。普通卡 18472 与普通回调 18490 保留。未更新 Brand Hub 管理页面。回调配置见 [部署说明](../../../deploy/simulation/README.md)。
- 回退先确认旧服务就绪，核对 /etc/caddy/Caddyfile 此后有无其他更改。按发布前 Caddyfile.before-journey-1221-r1 仅还原本次路由，验证配置后重载并复核普通卡与登录。before-journey-1221-callback 是中间故障版本，不能当作整版回退点。保留数据库增量及账本，不删除测试以外的数据，不回退历史日志。
