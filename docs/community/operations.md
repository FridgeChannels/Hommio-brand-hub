# Community 自助开通、商业使用与证据检查

2026-12-23 · F04 · 品牌管理员一次功能授权。当前代码中的 [英文授权原文](Community-Agreement-v1.0.txt) 与开通弹窗一致，另有 [内部可打印快照](Community-Agreement-v1.0.html)。授权版本仍为 1.0。以下是产品、运营及工程说明。

## 一次签署覆盖什么

品牌管理员在 Brand Hub → Resources → Community 点击 **Get started**。Enable Community 弹窗展示当前品牌、自动更新、DTC 与 Amazon 范围、已有内容可能立即展示、停用权，以及确认可代表品牌并同意所述自动发现及展示的勾选声明。开通弹窗内没有独立协议正文、版本标签或下载按钮。勾选框默认空白；主动勾选并按 **Agree & enable** 才记录授权。关闭、浏览和保存搜索规则不构成授权。

签完立即进入 Discovery。没有发邮件、等审批或人工改库步骤。两个渠道共用品牌开通结果，各自的可用权限、来源和规则保持独立。开通不连接新平台、不自动订购数据、不创建新搜索规则。已有有效设置和已发布内容可能马上生效。已有品牌维持原状态，找不到电子凭证时如实说明。

举例，品牌设置 YouTube、关键词 vanilla 和一个创作者账号。系统可按已保存规则寻找符合条件的内容。找到视频、获得嵌入许可、获准把视频截图做广告是三件独立的事。若仅允许嵌入，就只能在满足条件的展示方式中使用。现有卡片无法按许可展示时跳过该条。品牌不能凭勾选替视频作者授权。

## 按实际产品拆分责任

| 步骤 | 现有流程与本次改动 | 商业运行时应检查 |
|---|---|---|
| 开通 | 新版由已登录可写账户主动签署，证据和两个开关一起保存 | 品牌账号能对应主合同相对方。权限是账户级，不能证明共用账户背后的实际个人 |
| 配置 | DTC 保存平台和关键词、标签或账号。下一周期可有独立规则。Amazon 走原评价路径 | 避免个人名单、私人账号、敏感属性。记录规则修订和发起依据 |
| 发现 | 每日任务按品牌和规则读取、领取运行、验证来源、回传，保留运行记录 | 检查实际接入方式、商业使用、AI 处理范围和地域。授权缺失不能绕过平台抓取 |
| 整理 | 核对原始链接、去重、作者及正文，可能匹配商品 | 原帖可访问只说明来源可查。链接、嵌入、正文、头像、图片、营销背书分别判断许可 |
| 展示 | 内容库和消费者卡读取符合可见性条件的内容，无需逐条人工发布 | 不得把精选评价标成全部评价，不伪造作者，不歪曲原意，保留必要披露 |
| 纠错和停止 | 原规则变更不能保证旧内容撤下。关闭 enabled 会影响原可见视图 | 收到申诉先定位品牌、原帖、页面与运行批次。必要时限制展示、停止再入库，核实后清理缓存与衍生副本，留处理编号和完成时间 |

实现依据见 [采集流程](../community-discovery-worker.md)、[来源解析](../../src/hommio/community-discovery.ts)、[可见性视图](../../supabase/migrations/20261207121339_hommio_community_youtube_thumbnails.sql)、[数据库设计](../hommio-schema.md)。本轮落实了签署与开通。未增加平台接入、创作者授权系统、自动版权判定、全链路删除或对外投诉工单。

## 为什么必须把品牌指令和第三方权利分开

美国 [E-SIGN §7001](https://uscode.house.gov/us/usc/119-118/t15/s7001/) 对电子形式及记录保存有规定。第九巡回法院 [Berman 判决第 14 页](https://cdn.ca9.uscourts.gov/datastore/opinions/2022/04/05/20-16900.pdf#page=14) 说明提示醒目、点击含义明确的重要性。采用专门勾选和带同意含义的按钮。电子记录仍需结合账户归属、实际权限和适用法判断证明力。

美国版权局的[照片使用说明](https://www.copyright.gov/engage/docs/photography.pdf#page=2)提醒，网上照片也可能受版权保护。品牌只能授予自身拥有或有权转授的权利。美国 [FTC 对评价使用的解答](https://www.ftc.gov/business-guidance/resources/consumer-reviews-testimonials-rule-questions-answers)区分评价展示和营销精选。当前视图筛选有正文的 4–5 星评价。应标为精选，不能称为所有顾客的真实分布。营销若让人误以为结果具有代表性，单写“精选”也未必足够。

| 来源 | 应执行的边界与依据 |
|---|---|
| Instagram 与 Facebook | 自动获取受平台许可限制。使用获准渠道，不用登录绕行、代理抓取或 AI 浏览替代许可。[Instagram 使用条款](https://srt.facebook.com/help/instagram/581066165581870)及 [Meta 说明](https://about.fb.com/news/2021/04/how-we-combat-scraping/) |
| TikTok | Display API 可在授权范围内展示指定创作者资料及视频。它不能证明具有全站关键词采集或二次营销权。[官方范围](https://developers.tiktok.com/docs/en/display-api-overview)及[授权步骤](https://developers.tiktok.com/docs/en/display-api-get-started) |
| YouTube | API 客户端受禁止抓取、展示及数据刷新要求约束。按实际数据类型处理，例如部分未授权数据须在 30 天内刷新或删除。[开发者政策 III.E](https://developers.google.com/youtube/terms/developer-policies) |
| X | 需跟随源内容删除或修改。收到 X 或相关账户方要求时注意政策约定的 24 小时时限及例外。[开发者政策](https://docs.x.com/developer-terms/policy) |
| Reddit | Data API 商业使用需与 Reddit 另订协议。[Data API Terms §3](https://redditinc.com/policies/data-api-terms) |
| Amazon | 仅对适用 Associates 项目的情形，评价或星级使用需满足指定 API 链接和许可条件。其他合作关系核对对应合同，不推断已取得评价正文展示权。[项目政策](https://affiliate-program.amazon.com/help/operating/policies) |

这些是接入判断依据。尚未核验 HOMMIO 每个来源的实际商业许可。品牌设置、平台的 API 访问许可、创作者对营销使用的许可应有各自记录。若处理涉及欧盟个人数据，另行核对 [GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng) 第 14、28 条等适用条件、服务提供商和跨境传输。不能用品牌同意替代对该个人的义务。

## 停用和恢复（2026-12-23，本机版本）

管理员在 Community 页面选择 **Turn off Community**，弹窗再次确认才会停用本品牌 DTC 与 Amazon。消费者下一次读取卡片状态时，社区入口与内容隐藏，旧链接回到 For You。暂停 Discovery 和停用整个 Community 的区别是前者仍可显示已有帖子。品牌自行停用前已签署且两个渠道均开启时，可用 **Turn on Community** 确认恢复，已发布且仍合规的内容可能重新显示。首次签署和平台限制沿用原有流程。

部署本次代码前先应用 [开关迁移](../../supabase/migrations/20261223022000_hommio_community_switch.sql)。平台限制品牌时，将两渠道 enabled 和 brand_disabled 均设为 false，避免保留自助恢复资格。

## 如何复核争议

1. 已开通品牌在 Community 页面打开 **Turn off Community** 弹窗，点击 **Download receipt** 下载后选择 **Cancel**。品牌自行关闭后也可以在 **Turn on Community** 弹窗下载。下载不切换开关。保留原始 JSON。在自有受限存储中归档，避免将签署人标识公开。
2. 核对品牌 ID、签署时品牌名、登录账号 UUID、数据库签署时刻、入口渠道、凭证 ID、明确同意标志、版本和完整文本。按原样对 agreement_text 的 UTF-8 字节计算 SHA-256，包括末尾换行。和记录及发布归档对比。入口渠道只表明从哪里签署。
3. 对具体内容，再核对当次规则、运行 ID、原帖、实际采集方式、展示时间与权利凭据。品牌签署记录单独无法证明某一条内容可转载，也无法证明某用户确实看过。缺失证据标为未知。
4. 应用服务只有读取凭证和调用签署事务的权限。数据库管理员仍可修改库。内容摘要能检测文本差异，不能替代独立时间戳、身份核实或防篡改归档。争议风险较高时另存受限、带保留策略的只读副本。

## 对外启用前

- 合同以已有 Brand Hub 服务合同或订单为前提。核对平台签约主体、品牌与合同的对应关系、适用法、责任限制和通知路径。Community 的功能授权范围为所述自动内容发现及展示；主合同覆盖其余商业、责任和隐私安排。实际主合同覆盖情况仍待核验。现有 Shopify 隐私联络邮箱未自动作为版权投诉入口。应在消费者可访问位置公布权利人联络方式。
- 核实 AI 与搜索供应商的数据使用条款、必要的数据处理协议、删除能力、分平台商业权限和日志保存安排。权利不明的来源应跳过。**现有版本没有自动完成这些检查**。先用来源受控的品牌验证展示、下架、避免重新采入和停用。
- 服务部署前先应用本次单独的 F04 迁移。确认数据库权限与角色。自 2026-12-23 本机改版起，当前原文及摘要由服务端代码直接提供，不再依赖 HOMMIO_COMMUNITY_AGREEMENT_SHA256。仍校验浏览器回传的当前摘要和版本。已有凭证保留签署时的原文和摘要，自助恢复使用该凭证。
- 授权文字来自 [服务端版本](../../src/hommio/community-agreement.ts)，测试逐字节比对内部快照与渲染文案。按用户确认，本次测试阶段在 v1.0 原位调整，代码部署时自动生效，无需新增版本或手工配置。当前只支持首次开通，未来扩权或重新签署须先扩展历史记录，不能覆盖既有凭证。

## 本机验收 · 2026-12-21

- `npm test -- tests/dashboard/*community*.test.ts --maxWorkers=1`，6 个测试文件 48 项通过。`npm run typecheck` 通过。服务端测试以受控登录信息和本地 PGlite 执行设置表及新迁移，实际调用路由和数据库函数，覆盖跨品牌、未登录、只读、旧条款、跨站提交、存量品牌、原文一致、写入故障、重试、角色权限及停用后重放。未连接生产数据库。
- 本机 4180，Chrome 操作真实页面，受控账号和接口响应。5 项通过，覆盖 DTC、Amazon、Analytics、只读、历史品牌、关闭、默认不勾选、主动接受、失败重试、开通后读取并下载凭证。未用线上身份签署。
- `HUB_CHROME_CHANNEL=chrome node --test --test-concurrency=1 --test-name-pattern='Hosted Analytics distinguishes|Community Agreement|DTC keeps both tabs|Hosted Amazon Community shows empty' docs/design/brand-hub-v1.1/{analytics-entry,community-steps,community-live-workspace}.check.cjs`

| 窗口 | 首次打开至未开通品牌的 Review agreement 可见 | 从 Content Library 切入 Discovery |
|---|---:|---:|
| 809 px | 210 ms | 42 ms |
| 1280 px | 217 ms | 62 ms |
| 1920 px | 206 ms | 63 ms |
| 1152 px、页面 CSS 放大 150% | 224 ms | 61 ms |

早期一次大屏首次打开为 1122 ms，后两次独立复测均达标。首次放大发现签署按钮越界，修正弹窗后复测通过。以上只证明受控本机页面表现。真实账号、生产网络耗时、已有非空内容、反向代理同源校验、生产迁移、第三方授权与下架闭环均待独立验证。

## 2026-12-21 正式环境发布记录

20261221150208 已执行。hub-community-1221-2301 已启用上述 v1.0 摘要。仅本机可用的预览没有发布。Chrome 以 833 管理员身份打开 Discovery → Review agreement，协议 GET 200、available=true、receipt=null，未勾选时 Agree and activate 禁用。没有代品牌签署。生产真实签署后的凭证、双渠道启用及再登录读回待品牌确认。
线上 1440×960 未签状态，首次 Review agreement 可见 3962 ms，未拦截请求的独立复测 5603 ms（文档首字节 2335 ms、DOMContentLoaded 5512 ms），Content Library 回 Discovery 分别 870 / 836 ms。首次未达 1 秒，需分别分析文档首字节和页面资源加载。切换达标。非空内容另验。

## 2026-12-22 · 未签署时仅可下载的排查

先核对当前品牌编号、访问地址和管理员身份。通过该管理员自己的会话查看 Community 的 agreement 读取结果。无回执且 available 为 false 时，核对该服务进程是否加载了本次已核准版本的 HOMMIO_COMMUNITY_AGREEMENT_SHA256。本机 4180 读取被 Git 忽略的 .env，修改后重启开发服务。不得将未核准文本的摘要自动设为允许值。不要通过删除回执来处理配置问题。

可签时，Review agreement 应在正文下方显示未勾选的授权声明，勾选后才能点击 Agree and activate。下载或关闭均不构成同意。旧版线上确认框在可滚动的正文末尾。新布局已本机验证，待发布。

## 2026-12-22 · F04 正式环境弹窗更新

已发布到 Brand Hub 18522。仅更新 hub-community-1221-2301 挂载的 community.js（344fe7fe0fd0）和 community.css（08184bd50a98）。旧文件保存在 /srv/hommio-releases/f04-consent-1222.cfwO2g/old，若需回退，应先核对现行版本并保留原挂载文件的 inode。未修改角色判断、协议、配置或数据库。正式域名回读两文件与发布包一致。Chrome 以 833 管理员身份只读核验，接口 200，可签且无回执，1440、1073、809 宽均可见未勾选声明、下载及禁用的开通按钮。未提交签署。832 用户自行复测待确认。

## 2026-12-23 · F04 v1.0 开通文案简化（本机）

取代旧 Review agreement、全文默认展开及 SHA 环境配置约定。当前服务端代码提供修订后的 Community Terms v1.0，正文与阅读文件同步。既有记录保留其原文、摘要和签署时间。首次开通记录新正文及实际摘要；数据库表和迁移无需修改。旧页面提交旧摘要返回 409。品牌自行停用后恢复核对该品牌原始签署摘要，平台停用仍不能通过自助恢复。旧环境摘要即使保留也不影响使用。正常部署本轮代码即可更新文案；正式环境若还未应用 20261223022000 开关迁移，按既有停用功能发布步骤应用一次，本次没有新增迁移。

## 2026-12-23 · F04 一次功能授权（本机）

按用户决定取代独立 Community Terms 的 12 条正文、展开入口及 Download terms。Enable Community 弹窗直接显示现有三项授权说明、自动展示提示及勾选确认，只有 Cancel 和 Agree & enable 两个页脚按钮。现行 v1.0 授权原文、TXT 和内部阅读快照一致。用户提交时沿用实际品牌、登录人、渠道、数据库时刻、版本、原文和摘要的首次授权事务；历史凭证不覆盖并仍可从停用／恢复弹窗下载。无额外迁移、版本或环境变量。主合同和外部内容使用权仍需核对。

## 2026-12-23 · F04 停用复验

当前本机配置指向的业务 Supabase 只读 schema 检查确认 brand_disabled 列及 hommio_switch_community 函数存在。受控浏览器与隔离数据库复验管理员确认关闭后双渠道不可见、停止新发现、进行中的运行结束时拒绝结果写入，原有内容、规则及凭证保留，符合自助恢复条件时恢复。未对真实品牌执行开关。
