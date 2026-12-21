# Hommio 首店 Banner 线上测试记录

2026-12-20，生产工作区 826，DTC，店铺 shop.hommio.ai，Klaviyo 账号 Xm2nXD。试卡 VOL-O156-B01-0203F41D979E9830916432EC457989F6。此次发布仅在登记试卡、登录人资格已核验且满足受众规则时展示。来源邮件保持草稿。

| 实际产生或复用的对象 | A · Include Cozy Home | B · Exclude Cozy Home |
|---|---|---|
| 来源 Campaign（既有草稿） | 01MA9V46X66HG58YPP4JABCAMD | 01MA9V4HPT0JD1D9QK31H87Z20 |
| 邮件版本引用的模板 | UCs7sp | WCJKQx |
| 纳入 | Cozy Home（RzdYXw） | Routine Buyers（TMQH9p） |
| 排除 | 无 | Cozy Home（RzdYXw） |
| Brand Hub Banner | 5a523c4f-7395-4165-863c-4b13a1d5e137 | 515d691d-4482-493c-bedd-ea897f815815 |
| 已发布版本 | f4835176-8e67-4e75-a05a-0413da80e8f2 | d48e889b-7a5c-4f21-b93c-4b917e7d74b6 |
| 发布时间 UTC（版本写入） | 2026-12-20 15:05:41 | 2026-12-20 15:04:51 |
| 配置到期 UTC | 2026-12-27 14:54:53 | 2026-12-27 14:55:15 |
| 试卡选图 | blueberry-horizon.webp | citrus-orbit.webp |
| 发布图在 product-images 的对象名 | a55cc915-edf4-44bf-b726-e6457ada9d75.png | 257f0730-ce9b-4889-b987-2dbec562e892.png |
| 首次品牌读回 可见曝光 / 点击 | 0 / 0 | 0 / 0 |

两份源模板主图均为空。源文案为 Cozy Home picks、Explore the Hommio shop for your next gathering.，按钮 Explore the shop 指向 https://shop.hommio.ai/ 。已核实两个发布受众的 experience 均保存了源标题和说明；独立 hero 块的 title 是后台活动名。编辑预览也用了活动名，登录消费者实际看到的标题仍须对照。素材来自本项目已有的试店商品。重复进入上传并裁切会产生预览图片，清理时需按该店、时段、素材引用逐个核对，不能仅按日期删除。

## 核对过程

1. 现有首店 Klaviyo 应用重新授权，真实同意页显示 Accounts、Campaigns、Profiles、Segments、Templates 五项读取，随后从品牌入口读到两份源活动。先前误加至多品牌客户端的写权限已恢复。未以本轮五项读取授权证明外部事件回传或画像写入。
2. 两个真实来源各导入一次，再次导入 A 返回同一 Banner ID，列表从原 6 条到 8 条。B 的编辑器读到纳入 Routine Buyers、排除 Cozy Home。两份均补商品图并走到审阅。
3. 首次发布操作被自动审批拒绝，原因是预览显示所有已登记卡。数据库草稿与来源快照其实均保存唯一试卡。已在品牌的编辑、预览和确认界面显示完整试卡号，取消把宽范围分群人数显示为试卡数。本机浏览器复现失败后通过。用户另行明确允许在此测试店发布。
4. 正式界面的发布确认框逐条显示本卡与登录受众限制。B、A 依次发布。Brand Hub 列表两条均 Active，数据库两条 published，落库受众都保留唯一试卡号。品牌结果窗口逐版本读到上表 0 / 0。该数字仅为发布基线。
5. 首店生产 API 在无登录凭据下读取同卡返回 200，唯一 Banner 为默认 Volerra。未虚构登录凭据、曝光、点击、购买或归因。

## 测试档案、分群与待验事项

| 测试人 | Klaviyo Profile ID | Cozy Home | Routine Buyers | 同卡预期 |
|---|---|---|---|---|
| Billy | 01MA9ZAJ0B9GGJ3B5CAS9C7G95 | 是 | 是 | A，排除 B |
| Paula | 01MA9ZATE4S30G2ETXVH6AFYJ4 | 否 | 是 | B，看不到 A |

两个测试档案通过已授权的测试邮箱在 Klaviyo 创建，无发送、订阅或删除操作。两者设置 hommio_demo_archetype=routine_buyers，另分别设置 hommio_qa_banner_cohort 为 cozy_and_routine / routine_only。Cozy 原有单个测试地址条件保留，同一组增加试点属性等于 cozy_and_routine 的 OR 条件。Routine 定义原样重新计算。通过成员接口逐 ID 核实，Cozy 2 人，Routine 77 人。两名消费者尚未完成 Shopify 店铺验证码登录；Klaviyo Profile ID 不能替代 Shopify Customer ID。实人展示、点击、退出、活动撤下后重新开卡、品牌曝光点击增量仍待验。

300 个历史模拟档案与本轮新建两人分开。核对时账单 305 / 250 个活跃档案、2 / 500 封，发生在创建两人之前。201–300 的 100 个档案均为 profile-only、可接收邮件，已另存候选清单。用户优先双账号测试，未执行抑制或删除。

## 后续清理范围

先按 Banner ID 撤下 A/B，并验证从试卡重新打开后停止展示。保留版本与日志到对账结束。按上述两个 Profile ID 和 QA 属性复核测试账号。恢复 Cozy 时只移除新增的 QA 属性条件，保留原有条件和其间品牌自己的变更。Routine 定义无需还原。两个源 Campaign 是既有未发送草稿。生产迁移、五项读取授权、其他店铺、其他 Banner、原有分群和历史 300 个模拟档案均不属于两条展示记录的清理范围。本轮没有执行清理。

## 2026-12-21 · 实卡首页连续加载故障

原链接可在匿名浏览器显示默认商品。对已有会话、同人分群凭据未知的路径做了独立复现：服务端返回零毫秒有效期及不含分群的结果，旧网页约 1 毫秒后清除内容并再次请求。把下一次响应挂起时，旧版浏览器测试看不到默认 Banner。这个条件与实卡反馈相符，未取得反馈者当时的浏览器请求记录。

首店试卡网页、API 已修复。服务端明确区分未知资格的后台复核与真实定向内容的失效期限，浏览器在 30 秒后重新读取未知资格；等待该请求期间仍显示本次允许展示的内容。资格未知不能进入定向 Banner。已有有效期、退出、跨标签换人、前后台切换沿原规则处理。未改数据库或测试活动。已保留前版服务与网关回退文件 Caddyfile.before-banner-1797815578261308060。

验收记录：
- 服务端 `tests/consumer/card-earn-read.test.ts` 9/9，新增断言初次失败后通过；消费者端 `tests/card-audience-refresh.spec.ts` 4/4（Chrome）。模拟迟到的第二次响应时，首屏仍可见，30 秒前仅 1 次读取，到点才有第 2 次。两仓类型检查与生产构建通过。
- 公网原链接，全新 390 × 844 浏览器、游客身份。实际绘制 Volerra 默认 Banner 与 4 款商品，导航至首款商品可见 5.49 秒。随后 5.5 秒内商品持续显示、首页只请求 1 次（200），另有独立券包读取 1 次（200），页面脚本错误 0。冷启动未达到 1 秒；真实登录账号与反馈者原设备尚未复验。
- 发布过程通过原域名核对试卡、采集入口及默认站点。上述真实打开可能产生正常开卡与曝光日志，未点击商品、领取券或下单。
