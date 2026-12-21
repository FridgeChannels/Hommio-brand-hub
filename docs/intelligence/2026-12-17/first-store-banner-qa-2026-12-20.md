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

<a id="verification-20261221"></a>

## 2026-12-21 02:35–02:39 UTC · 首店双账号目标复核

核对本机工作区、远端 main、试卡实际 API、生产库和 Klaviyo 成员。品牌本机与远端 9921981，消费者本机 ee61c94，远端 765cbab。消费者新增提交主要调整 Quikr 和空券包，两个分支都保留 Banner 采集调用。品牌仓的未提交文档增量按现状保留。此次只读核对生产环境。

|检查项|实际证据|判定|
|---|---|---|
|店铺与卡|hommio_device_session 关联有效同店配置后，989F6 有 1 条未过期的 Shopify Customer GID 会话。首店 hi.subject 有效 person 数 0。|可证明存在同店登录，无法确认是两位测试人中的哪一位，也不能用卡的历史动作替代个人证据。|
|Klaviyo 账户和实际名单|已授予账户、档案、分群、活动、模板五项读取。目录 ready，17 项。重新读完整成员名单，Cozy Home 2 人，Routine Buyers 77 人。Billy 在两组，Paula 仅在 Routine。|第三方分群条件已具备。|
|已发布条件|两条均为 published，sn_groups 的 pilotSn 与各自来源试卡相同。以两组、仅 Routine、无资格信息分别输入已有的受众条件函数 hommio_sn_group_match_before_klaviyo_pilot，按 A/B 得到 真/假、假/真、假/假。hommio_sn_banner 返回的两条标题均为 Cozy Home picks，版本与上表一致。|条件复算通过。复算只检查规则，未使用真实登录会话，也没有触发展示或点击。|
|生产依赖|网关试卡流量指向 hommio-card-loading-api-20261221。运行文件 card-klaviyo.js 调用的 public.hommio_verified_klaviyo_identity 与 public.hommio_save_verified_klaviyo_membership 在生产 pg_proc 缺失，成员缓存缺 identity_basis。首店 hi.connection 与 hi.external_identity 的 Klaviyo 有效记录、klaviyo_membership 允许记录、两位测试人的成员缓存均为 0。|登录后无法按当前路径取得个人分群。读取失败由 card-klaviyo.ts 与 card-audience.ts 保守处理为未知，试卡可继续展示默认内容。|
|行为和品牌读回|自 B 首次发布起，hi.p0a_readable_action 按本卡、DTC、live 统计 8 次 banner_visible，带 campaign 字段 0 次，banner_click 0 次。hommio_klaviyo_banner_results(826,'live') 两个版本均为 0/0。|采集已有卡级事实。没有 A/B 正例。12 月 21 日按批注移除 Banner 列表上的结果按钮和弹窗，保留结果 API。旧版窗口仅证明当时的零值基线。|

本次本机回归运行 `./node_modules/.bin/vitest run tests/dashboard/klaviyo-segment-sync.test.ts tests/dashboard/klaviyo-banner-source.test.ts tests/consumer/card-earn-read.test.ts tests/consumer/card-account.test.ts`，4 文件 26 项通过。身份测试模拟数据库返回，未覆盖生产对象缺失。候选 [身份 SQL](p0a-verified-klaviyo.sql) 仅用于隔离环境，原有 [演练](p0a-verified-klaviyo-check.sql) 由测试预置连接、身份与用途记录。

后续验收先核实同店 ID 关联的可信来源与授权依据，补齐生产适用的迁移、身份写入流程和部署前依赖检查。再验证两位真实登录切换、退出、曝光与点击的事件 ID、品牌可达的版本读回及撤下后停显。身份匹配沿用已核验的 ID，禁止用测试邮箱推断同人。

<a id="general-1221"></a>
### 2026-12-21 · 通用导入和两位新测试客户

- 品牌主仓 9921981 加本次未提交变更。消费者 main 从 ee61c94 快进至 765cbab，23 文件 +332/-113，无冲突、无删除文件。移除部分按页面主动展示的 Quikr 快捷建议，保留页面操作、新版商品匹配、录音和追问。消费者 tsc 和 96 项 Quikr 测试通过，整包未发布。
- 后台 8 个 Vitest 文件 41 项、类型检查和 Chrome 909/1024/1440/1920 模拟导入通过。Chrome 对详情 17 曝光、3 点击的断言是模拟数据。首屏冷开及页内切换 1 秒未单独签核。隔离库依次加载 20261220144521、20261221030124、tests/hommio/klaviyo-banner-{pilot,general}.sql、klaviyo-verified-link.sql 和旧 p0a-verified-klaviyo-check.sql（夹具 Shopify 连接代次临时改 92217 避开订单样本，去掉内部 begin），同一事务回滚通过。拒绝跨账号、篡改受众、失效及缺授权。测试旧脚本的第一遍失败原因是 9017 的代次 1 已有记录。
- 线上应用 20261221030124，三个身份 RPC 只允许 service_role。新容器 hommio-klaviyo-general-hub-20261221、hommio-klaviyo-general-api-20261221 在 18489 和 18490。原 18483 与 18230 保留。网关备份 Caddyfile.before-banner-1797822205888149460。要恢复应核对最新配置后仅恢复对应两条路由，避免覆盖并行发布。试卡 API 和 Web 路由未更换。未开放额外数据采集或营销回传。
- Klaviyo 共享应用 Hommio Brand Hub 经用户明确授权新增 Campaigns Read、Templates Read，两个状态均 Published。旧三权限客户应重新授权。真实品牌无活动环境名单读回 A/B，重复导入 B 仍为 515d691d-4482-493c-bedd-ea897f815815。线上 B 详情可见活动 ID、版本 d48e889b-7a5c-4f21-b93c-4b917e7d74b6、0 曝光 0 点击，库内仍仅两条来源，旧 A/B 只限 989F6。
- 测试档案甲 01M8TKPEFZS7499MVW6GV8KQWE 和乙 01M93473WTV09RFKG0NGSKNNTX。原本都没有 hommio_demo_archetype，测试设置为 routine_buyers。后续清理仅移除本次新增属性（先确认仍为测试值）。未改分群定义、名单、订阅、营销发送或原测试档案。Klaviyo 名单更新有延迟，最终确认 RzdYXw 2 名仅含甲、TMQH9p 79 名含甲乙，均无下一页。旧两位不再用于此次验收。
- 真实登录前两份档案 external_id 均空。未以邮箱自动匹配。用户仅允许这两个测试客户在真实登录后用临时 QA 标签核对平台同步并清理。第一次 Mark 登录码已请求，营销勾选已取消。未把验证码或会话值写入文档。登录、ID 证明、同卡切换、游客恢复、两人点击和撤下待验。

### 同卡双人现场验收结果（接上，覆盖前一段待验状态）

同一浏览器、同一登记试卡 989F6。两次登录均返回真实店铺回调。两次都取消了营销勾选，仅对当次登录取得的客户 ID 分别临时加随机标签，在对应 Klaviyo 档案看到且另一份没有后立即移除。Shopify 复查标签数分别恢复至 6 和 2，Klaviyo 最终也无这两个临时标签。登录客户同店不同 ID，成员缓存 email_hash 均空。测试用 klaviyo_membership 依据各限两小时，没有永久开通。甲证明及用途引用 ef8e02b7-e529-436f-905d-44f9c51c0ceb / 3bcf1f9e-091e-491d-a84d-0c786fe60ed4。乙证明及用途引用 89bd93f7-0115-4350-b7ca-b7337b444d84 / ea610b47-9a52-4f18-971f-d5e3bafb71aa。这次授权只适用于两个测试账号，其他品牌须有独立的可信 ID 来源和用途依据。

|客户|Shopify ID 尾号|已核分群|实见|版本|曝光 action_id|点击 action_id|
|---|---|---|---|---|---|---|
|甲|7733|Cozy + Routine|A|f4835176-8e67-4e75-a05a-0413da80e8f2|c9267059-687f-4dd2-be03-c7fec81acba0|70823e89-6989-4d7b-8542-5e0e361afe70|
|乙|5093|仅 Routine|B|d48e889b-7a5c-4f21-b93c-4b917e7d74b6|520ef163-1f54-42e3-b50e-89f51099aceb|7998ef52-9754-4272-b5a3-542c8d2d234f|

1. 甲命中两个纳入条件，B 的 Cozy 排除优先，实卡只有 A。点击 A 主图到 shop.hommio.ai。Brand Hub 详情从 0/0 到 1/1，断开后 For You 返回 Default Banner。
2. 重连出现 Shopify 自身会话复用。断开卡后仅退出当前浏览器的 Shopify，再连接乙。乙未看卡前 B 仍 0/0，实卡只有 B，点击 B 主图到同一店。品牌详情变成 1/1。两份来源当前均使用 Cozy Home picks 标题，以主图标识、Campaign、Banner、版本和事件 ID 区别。
3. Brand Hub 暂停 B，乙保持登录刷新试卡显示 Default Banner，B 保留 1/1。已断开本次试卡及店铺登录，未退出其他设备。最终 A 仍发布、B 暂停，两者只限 989F6。未更改邮件发送状态。两份 routine_buyers 测试属性和测试事件保留给品牌复查。后续清理参考上文，不删除客户。
4. 权限自动审批首次拒绝共享应用保存后，用户明确授权影响所有接入品牌的 Campaigns Read 和 Templates Read，随后保存并核实两项 Published。用户和品牌仍需各自授予所需权限。未新增 Profile 或 Event 写入授权。
5. 附加普通卡发布回归在一条测试事务内先遇到上一组夹具将约束切至 immediate，按正常发布事务恢复 deferred，写完立即强制检查后通过。隔离测试另覆盖失效排除、跨店、改绑和过早计数。老夹具已按真实连接取下一代次，直接重跑通过。消费者券包 12 项亦通过。
6. 本次仅验证授权完备、单封邮件、单一明确 HTTPS 操作和有效 Segment 的来源。没有验证新商户首次 OAuth 及全部卡采集。未实现无可信来源时自动创建身份对照，未启用后台定期刷新已导入素材或自动撤销。普通品牌的观测仍遵循其现有采集配置和授权。标签验证仅用于这两个 QA 客户。
- 最后检查消费者 HEAD 仍为 765cbab。快进后有并行未提交的 src/app/router.tsx 模拟环境 basename=/sim/app 变动，未覆盖、未随本次发布。
