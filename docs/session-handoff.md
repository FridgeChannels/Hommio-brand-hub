# 新会话交接

- 2026-12-18 H06a/H09 本机演示订单 74001709 总额 USD 35.50，成功退款 USD 7.25，退款行 5092 对应商品 90172 数量 1。订单域 11 表恢复及四组回归通过。 下一项按 H05/H07 接续按店审核的清单条目／商品映射，以及商品级待购状态的品牌读回。 [逐项证据](intelligence/2026-12-17/p0a-order-amounts.md)

- 2026-12-18 H03b/H06-H/H07 同店两笔订单中，已核验的工程画像只读到已付款 1 笔，访客退款留在店铺报表。连续续期、断档、撤权、重复归属、访客更正和旧状态回退已在本机复验。 保留本机试卡和测试画像，下一项为订单金额及退款行的来源对账。 [逐项验收](intelligence/2026-12-17/p0a-person-orders.md)

- 2026-12-18 H06a 两笔独立演示订单经 4180 验签与隔离库入账。品牌实读已付款 1、全额退款 1，重投新增 0；撤权返回未知，未关联购买积分或试卡。 下一项为店内 Customer ID 的个人使用依据及同店订单授权连续性。[本机两单实证](intelligence/2026-12-17/p0a-order-report.md)

- 2026-12-18 H06a/H06-H/H07 本机共享卡商品动作已从正常页面验到品牌后台。香草 10 笔、可可曝光 2 笔，共 12 个收据、24 条用途及 12 条分析事实。旧卡缺适用依据显示未知。 [本机验收](intelligence/2026-12-17/p0a-commerce-purpose.md) 保留工程卡、本机任务和试卡环境。下一项为订单及画像的来源核对；P0-B 保留进入门槛。

- 2026-12-18 H04。本机工程卡双浏览器实测手填新增、重复、改名和旧修订冲突。4 笔分别关联 1、0、1、0 个业务子操作。另一次丢回执从原号恢复，实际增量 1 条。品牌页面 Vanilla 匹配卡 1 张。 [双设备操作与逐笔证据](intelligence/2026-12-17/p0a-list-submit.md)

- 2026-12-18 H06b。工程卡 Quikr 手输原话与已提交原音通过浏览器、原件库和私有 Storage 逐笔对账；取消未发送，原件重投不重复。录音已收与转写结果分开，来源始终归卡。 [本机原件与实证](intelligence/2026-12-17/p0a-quikr-original.md)

- 2026-12-18 H03b。本机登记卡登录只取店内 Customer ID。Klaviyo 成员由同店、同人、有效双 ID 依据和用途核验，品牌受众估算切换到同一依据。服务角色读得 VIP；同卡两人、撤销及过期按未知处理。合成数据已回滚。真店依据来源、品牌页面非空数及上线兼容待验。 [身份与成员实证](intelligence/2026-12-17/p0a-identity-evidence.md)

## HOMMIO Intelligence · 长期交接入口

涉及 Intelligence 时，先打开 [HOMMIO Intelligence Roadmap](intelligence/ROADMAP.md)。从首页八项摘要确认所在阶段、当前任务和授权，再对照开发清单、本版范围及原始证据。每次交接都更新同一份 Roadmap，登记任务编号、实际变化、未验证项、阻塞和接续动作。没有状态变化也记录本次核对范围。下方带日期的历史交接只作当时证据。

## 2026-12-17 P0-A 演示卡与动作覆盖

5173→4180→h02t-handson 保留。品牌 1 的 SHARED-LOCAL 作原空态对照。新品牌 9017 的 DEMO-P0A-QA 留工程记录，DEMO-P0A-TRY 给负责人。商品、社区、食谱、问卷、券均有本库样本；购物车与真实曝光仍缺服务端事实，六个卡群已用只读 SQL 复算。FC 的 magnet 是发放来源，DTC 从券和卡核对。[入口、实证与可复试步骤](intelligence/2026-12-17/p0a-surface-coverage.md)

## 2026-12-03 本机目录与服务约定

本机主仓库位于 `~/Documents/Hommio/Hommio-brand-hub`，其他开发者使用各自的主仓库路径。只在主仓库工作，禁止自行创建额外worktree、clone或项目工作目录。主目录运行 `npm run dev`，由 4180 的同一个进程提供正式 V1.1 页面和完整后端；Account 按当前登录会话读取。4178、8082已停止，HommioBrandHub-upstream已删除。日志为 `/tmp/hommio-brand-hub-4180.log`。下方其他机器路径作为历史记录。

消费者独立项目5173的当前进程使用 `HOMMIO_API_PROXY_TARGET=http://127.0.0.1:4180` 运行时覆盖，接口已经过4180读取验证。未修改消费者项目文件；以后重启该消费者服务也须带此环境变量，避免其旧本地配置仍指8082。5173属于消费者应用，不是另一个Brand Hub后端。

本轮验收以 [消费者体验驱动的 Brand Hub 菜单清单](brand-hub-menu-contract.md#以消费者体验为准的-brand-hub-菜单验收清单) 跟踪。先从正式磁贴的体验与动作倒查品牌菜单，再核对保存的字段、品牌和渠道隔离、实际回写及后台读回。

## 2026-12-02 商用联调交接

这一轮以真实磁贴验收整个产品。品牌保存配置后，符合条件的 SN 可以看见并使用；消费者操作形成有归属的数据；品牌可以从后台按同一口径读回。工作区保留了两个仓库尚未提交的开发成果。Brand Hub 已并入新版预览提交 `36d1386`。继续使用下面列出的本地项目。

| 已经验证 | 下一项验收 |
| --- | --- |
| Brand Hub V1.1 的 21 个页面入口已走查，并完成菜单、正式接口及库表对照。库表字典核对 75 张表、1 个视图、764 个字段。 | 逐菜单将样例读写换成正式保存、刷新读回、磁贴生效和品牌／渠道隔离。详见[菜单合同与剩余清单](brand-hub-menu-contract.md)及[逐字段字典](brand-hub-field-dictionary.md)。 |
| MOSH 824 的 DTC 测试卡 `MOSH-QA-2125139D866E6555` 曾读回 5 个不同的活动、5 张活动图和独立的 5 个商品。正式 SQL 的隔离测试验证第三天加入 coffee 后命中，已购或移除后退出。消费者浏览器验证直达提前读取、返回重读。 | 在独立 QA 活动上从品牌发布到实卡添加／移除再到品牌读回，保留正反例。首页首张图实卡冷开 2.98–3.46 秒、返回 1.40–2.17 秒，目标各 1 秒。两条活动查询索引只在隔离库验证过。 |
| 历史问卷问题已在隔离库复现。保存流程删除旧题，已有答案从 1 条变成 0。 | 保护已答原卷、题目和历史统计，验证复制新卷和并发交卷后再接入正式消费者入口。 |

本轮产品范围及证据以[开发清单](development-list.md)、[本版范围](this-version.md)、[消费者接口合同](consumer-integration.md)与[功能记录](feature-change-log.md)为准。接下来覆盖 Orders/Batches、Products、Campaign/Preview、Shopping List、Community、Quikr、DTC 券包与积分、可选 Shopify 顾客身份及 Klaviyo 验证，最后以真实事件核对报表和设置。Amazon 按四个消费者入口、渠道专属商品及本品牌 Amazon 商品好评验收。测试店为 `hommio-integration-dev.myshopify.com`；授权、同卡登录回跳和 Klaviyo 实际同步分别核实。待决定的业务项和外部数据来源见菜单合同。

以下为较早交接记录，供追溯初始目录与约定。

2026-12-02 后续更新：新版实体入口及手机会话以 `docs/consumer-integration.md` 顶部和 `docs/hommio-schema.md` 顶部为准。下文关于尚无消费者入口及按卡绑定个人身份的记录属于较早的交接。

2026-12-02。两个仓库放在同一个 Cursor 工作空间里继续做。品牌后台定标准，消费者端按标准对接。不要另起一套字段或接口。

## 仓库

| 工作空间里的名字 | 远端 | 本地路径 | 职责 |
| --- | --- | --- | --- |
| Hommio-brand-hub | https://github.com/FridgeChannels/Hommio-brand-hub | `/Users/markbai/Documents/Hommio/Hommio-brand-hub` | 品牌后台、库表、消费者要调用的接口。默认分支 `main` |
| HommioUserExperience | https://github.com/FridgeChannels/HommioUserExperience.git | `/Users/markbai/Documents/Hommio/HommioUserExperience` | 持卡人看到的移动端。界面是美国英语。本地 `npm run dev` 在 http://localhost:5173 |

本地品牌仓库在 `/Users/markbai/Documents/Hommio/Hommio-brand-hub`。Git 远端是 `Hommio-brand-hub`。`/Users/markbai/Documents/DTC-Dashboard-2` 是旧目录，不要再往那边改。

工作空间文件：`/Users/markbai/Documents/Hommio/Hommio.code-workspace`。

## 先读

1. 本文件。
2. `docs/consumer-integration.md`：消费者要调的接口、请求响应、对应的表。
3. `docs/hommio-schema.md` 里的「每个功能的读写」。
4. `docs/this-version.md` 和 `docs/development-list.md`。规格没写的行为不做。
5. 消费者仓库的 `README.md`，再看 `src/features/`。

## 现在各自的状态

品牌后台已经做好的页面按当前登录品牌读写 `hommio_` 表，不再把保存结果放在进程内存。订单和箱子只显示已经入库的 `order`。商品、追踪串、菜谱在该品牌还没有行时，按已定形状补样例。

这些外部拉取还没做：Shopify 商品、Amazon SP-API、Toki 等级查询、社区抓取、Shopify 归因和 Amazon Attribution。向 Toki 取等级的字段没到之前，不写查询。

消费者端现在是 MOSH 的移动端演示。商品、清单、社区、积分和券主要在浏览器本地，或走现有的 FC 券接口。它还没有调用 `docs/consumer-integration.md` 里的 `/api/consumer/cards/:sn` 那一组接口。那一组接口在品牌仓库里也还没有落地。

已经能用的只有 Shopify 顾客登录：

- `GET /auth/shopify/customer/start?sn=`
- `GET /shopify/customer/callback`
- `GET /auth/shopify/customer/unlink?sn=`
- `GET /api/consumer/me`

`/api/hommio/*` 是内存样例，不是对接合同。

## 页面对接

| 消费者现在的页面 | 品牌侧标准 |
| --- | --- |
| For You，`src/features/Home.tsx`、`src/features/mosh/products.ts` | 打开卡片。活动期内命中的卡看首屏、推荐商品、优惠，否则看默认内容 |
| Shopping List | 清单只属于这张卡，写入 `hommio_list_item` |
| Community，`src/features/mosh/Community.tsx` | 只读 `hommio_community_post`。消费者不抓取 |
| Quikr，`src/features/Quikr.tsx` | 调用和品牌预览相同的匹配结果。`autoNavigate` 永远是 false |
| Survey，`src/features/Survey.tsx` | `hommio_survey`。`repeat_days` 为 0 时一张卡只交一次 |
| Me、Member、Rewards | DTC 只交 SN 和 Shopify 顾客编号、邮箱。不传会员等级 |
| Coupons，`src/features/coupons/` | 发码仍用现有 FC 券。兑换和离开要写埋点。不把跳转次数当成归因订单 |

埋点名字和 `properties` 以 `docs/dashboard-metrics.md` 为准。商品、券和 Quikr 的跳转地址由品牌服务端附上 `hommio_tracking.tag`。

## 不做

- 订阅管理只使用品牌填写的公开链接。
- 不让消费者写 `hommio_attribution_report`。
- 不猜测 Toki 的 GraphQL 字段。
- 不把 Campaign 写进 `magnet_brand_param`。
- 不扩展 `reorder` 的批次规则。
- 不抓社区内容，不保存授权邮件。

## 改完要留的证据

品牌仓库跑 `npm test` 和 `npm run typecheck`。消费者仓库按它的 README 跑 `npm run dev`，并对上的页面走一遍真实操作。改了 `hommio_` 表时，同一轮更新 `docs/hommio-schema.md`。

- 2026-12-17 · 目前从新版基础库表和小陈全过程进入，具体画像维度延后确认。下一项为合同确认与候选 SQL 合并，未执行迁移。 [业务说明](intelligence/2026-12-17/foundation.md) · [库表与验收](intelligence/2026-12-17/foundation-physical.md)。

- 2026-12-17 · 原话及原音作为事实留存已确认。后续从原件覆盖、真机音轨、期限及调阅角色继续，无需重新确认是否保存。 [原始表达合同](intelligence/2026-12-17/source-utterances.md)。

- 2026-12-17 · 小陈的三条数据链给出样本、分数、策略、曝光与退款的关系；候选 SQL 尚待整合。 [结构与使用](intelligence/2026-12-17/learning-results.md)。

- 2026-12-17 · H02-F 已明确同一意图、当前特征或未来预测均可更换处理方法，保持同一任务合同和业务读法。 [库表合同](intelligence/2026-12-17/foundation-physical.md#processor-contract)。

- 2026-12-17 · 按品牌学习与个人结果的新合同已写入 H02-F。先采集真实数据；模型制品、训练样本和模型评估留 P2，单次个人评分只关联 run、版本及实际输入。 [字段及关系](intelligence/2026-12-17/foundation-physical.md#brand-learning)。

- 2026-12-17 · 从定稿单的两个业务边界与第二店排期继续。保留八组工程差额、原始数据要求和 P2 训练后置决定。 [定稿前复核](intelligence/2026-12-17/freeze-review.md) · [目标库证据](intelligence/2026-12-17/freeze-catalog.json)。

- 2026-12-17 · 从已确认的一次收件、逐用途依据、未绑定服务、服务意图优先与原件留档策略继续。工程建议同店已核验顾客跨市场一份档案；第二家真实店排期待定。下一项为候选 DDL 整合。 [身份、用途与同步](intelligence/2026-12-17/foundation-physical.md#identity-and-use) · [服务答复](intelligence/2026-12-17/foundation-physical.md#service-first) · [原件留档](intelligence/2026-12-17/source-utterances.md)。

- 2026-12-17 · H02-S 已区分本站按分群筛选内容与复用 Klaviyo 原活动素材；接续核验 VIP 纳入、静态名单排除、素材读入与撤回。[权限与 C01 对照](intelligence/2026-12-17/klaviyo-campaign-content.md#segment-to-content)。

- 2026-12-17 · H02-S 的源活动→原生 Banner 草稿与引用式受众建议待定稿。已明确换素材、改条件、成员变化和从冷启动走向站内排序的处理。 [原生 Banner 与受众合同](intelligence/2026-12-17/klaviyo-campaign-content.md#native-banner)。

- 2026-12-17 · 首访冷启动评审现从品牌批量初始化人群经营方案继续；此前 Banner 草稿流程仅适用内容分支。下一项为方案到商品、现有权益、内容或仅参考的映射定稿。 [品牌批量初始化建议](intelligence/2026-12-17/klaviyo-campaign-content.md#brand-initialization)。

- 2026-12-17 · 接续 H02 基础库表定稿。Klaviyo Campaign 长期同步已定方案方向；原首批初始化属于首次基线。三个消费者入口如何承接留作后续沟通，当前无需为此等待。 [长期互通与后续流程评审](intelligence/2026-12-17/klaviyo-campaign-content.md#ongoing-campaign-sync)。

- 2026-12-17 · Phase 0 总体架构已定案。请从首批物理稿接续 H02-F 的问卷、外部证据和按用途读档案，再补 H02-I/S 完整批次及成员历史。目标库 PostgreSQL 17.6 尚无 hi 架构，两个公共组合键缺失；候选仅离线核对。第一项真实业务验收仍为共享清单。 [首批库表与工程证据](intelligence/2026-12-17/physical-release.md) · [长期进度](intelligence/ROADMAP.md)。

- 2026-12-17 · 从第二批问卷／外部属性与成员历史接续。首批 44 张表和第二批 10 张表已做离线核对；接下来补可信权限输入、撤权反查、批次水位与恢复。目标库 13:06 北京时间仍无 hi。 [第二批工程依据](intelligence/2026-12-17/profile-membership.md) · [长期进度](intelligence/ROADMAP.md)。

- 2026-12-17 · H02b/F/S 继续按已核验的用途控制来源验收；消费者普通表达不触发控制事件。交叉核对画像、历史归属、外部状态及任务结果。 [复核与验收边界](intelligence/2026-12-17/action-authority.md)。

- 2026-12-17 · H02 商业终审后从 11 项重叠约束与共享清单 23／29 表依赖继续。两个候选 SQL 仍是原稿；读取权限、按店铺回退、原件联合恢复、规格等价和真实双设备仍待验。本轮未申请 H02-T 实施。 [商业终审与验收条件](intelligence/2026-12-17/commercial-review.md) · [逐项取舍](intelligence/2026-12-17/commercial-scope.csv)。

- 2026-12-17 · 当前首批候选已采用 11 项精简并保留商品规格表，两批合计 54 表、184 个外键、108 个表级 UNIQUE。沿 H04 验收脚本，从两个真实会话各自的购物回执追到品牌卡级待购数，区分同名复用、独立条目及原话采集缺口。两仓业务、数据库及后台读回待验。 [逐步写表与验收](intelligence/2026-12-17/shared-list-acceptance.md)。

- 2026-12-17 · H02b/G 新增一张手填收件对应两个独立回执的合同；54 表、184 个外键、108 个表级 UNIQUE，36 项限定离线用例通过。后续从可信适配层、父子操作指纹和并发/崩溃恢复的隔离验收继续。 [手填提交读回](intelligence/2026-12-17/list-submission.md)。

- 2026-12-17 · 清单服务端事务设计已定。接续 H02-T 准备、H01-R 基线及后续 H03a/H04 真卡试点。现库四个购物相关函数已比对，旧清单有存量操作证据，新 `hi` 链待实施。 [真卡可测内容与事务边界](intelligence/2026-12-17/list-server-transaction.md)。

- 2026-12-17 · H01-R / H02-G 已补一张卡两个会话的角色、故障预期及取证查询。旧服务角色可绕过 RLS；新链的实际角色与双连接仍待验。设计工作接续 H02-F/I 属性失效与成员更正。隔离演练从 Q3/Q4 及旧清单基线开始。[清单隔离验收单](intelligence/2026-12-17/list-drill.md)。

- 2026-12-17 · H02-F/I 已落实上一条中的属性反查与成员排序工作，新增 SELECT 和同序矛盾修正已限定验证。接续重点为同步来源水位与覆盖合同，以及获准后的 H02-T。[传播范围与验证](intelligence/2026-12-17/profile-membership.md)。

- 2026-12-17 · H02-S 已区分明确否定、完整有证缺席与未知。实库品牌 826 登记三项读取权限；来源 Campaign 接入和断点恢复待实证。后续 H03b 核点查，P1-OPS 验真实首页。 [小陈的受众判定与证据](intelligence/2026-12-17/campaign-audience-eligibility.md)。

- 2026-12-17 · H02-S 已定来源改版后已发布 Banner 的读写与审批边界。两次改受众之间生效的限制要保留；归档后恢复需另批。目标库 14:46 只读复核仍缺 Campaign / 模板读取，hi 未安装。下接归档位、发布映射物理整合和 H03b 来源样本。[来源改版、审批与停显验收](intelligence/2026-12-17/campaign-banner-revisions.md)

- 2026-12-17 · H02-S 已合入归档位和来源关联 Banner 发布映射，目标库公共键差异已有独立目录回执。先发布与先归档已离线重放；真实锁等待、RPC 原子性与真卡运行验收仍待 H02-T/C01。接续 H03b 确认同店来源覆盖、变更顺序与可用期限。 [候选物理 SQL 与两种提交顺序](intelligence/2026-12-17/publication-race.md)

- 2026-12-17 · H02-S 已补八步交互图、两向 REST 接口/权限与库表，及同连接水位、迟到归档、证据到期合同。32 项合成离线判定通过；试点 5/10 分钟参数、授权及真实吞吐待 H03b。接续目的端映射、受理/核验及清理回执合同。[交互图与接口/表对照](intelligence/2026-12-17/klaviyo-interaction.md) · [水位、迟到与过期](intelligence/2026-12-17/klaviyo-sync-progress.md)

- 2026-12-17 · H02-S 完成「香草新品」点击回传的入库、字段、两层幂等、受理/档案查证和 P1-SYNC 验收。依上次登记品牌 826 缺 events:write/read。53 项离线判定通过，实际写读和营销副作用待验。下一项将稳定键和双回执整合 P1 候选物理稿并核停传/清理。 [小陈点击的入库、回传与证据](intelligence/2026-12-17/klaviyo-banner-click.md)

- 2026-12-17　本次 Phase 0 集中评审交接。请从[退出评审](intelligence/2026-12-17/phase0-exit.md)与[长期 Roadmap](intelligence/ROADMAP.md)进入。下一步是 H02-T 环境核验、真实角色/锁、回退与复升；本轮仅完成只读和离线工作。源店、市场和投递账号须分开核验。

- 2026-12-17　H02-T 可使用独立 Supabase 云项目。当前只读盘点仅见线上 fridgechannel，未创建资源。接续先确认组织和报价，再按授权在独立项目重建必要旧结构、装入合成数据并演练。[环境边界](intelligence/2026-12-17/phase0-exit.md#supabase-云端演练环境)

- 2026-12-17　H02-G/T 本机 PostgreSQL 17.6 与 vector 0.8.0 已运行。40 项实库检查通过，真实旧清单 RPC 已覆盖。REST 冲突超时，专用 API 已停止；完整 Supabase 行为仍待验证。[设计总册](intelligence/2026-12-17/schema-handbook.md) · [本机验收](intelligence/2026-12-17/local-parity.md)。

- 2026-12-17　H02-T/LIST 本机冲突修复及购物端到品牌受众页验收已完成；下一项复核其余旧流程、同号多店及托管能力。实体设备、P0-A 专用业务采集另验。 [购物冲突与品牌读回](intelligence/2026-12-17/local-list-readback.md)。

- 2026-12-17　H01-R / H02a/b/F/I/S/G/T。本机三态各 27 项通过，含同号两店、换人重绑、问卷与券重试、品牌收入绘制。逐项权限、恢复、归档并发、跨月和保原版本 Storage 证据已回写 Roadmap。旧库 6 条 RLS、4 个触发器及 3 张外键来源表仍待本地结构导出，阶段保留未退出。[验收及缺件](intelligence/2026-12-17/exit-local-acceptance.md)。

- 2026-12-17　H02-T 仅本机。Hommio 根目录已保存结构导出并在空库验证 260 项关系、232 张表及分区表合计 0 行。旧迁移补验两条策略、两个地址触发器和三条外键，另有四条策略、两个触发器及 shop_order 结构待补。历史版本与目标版本等效性待签核。[验收与源定义清单](intelligence/2026-12-17/exit-local-acceptance.md#hommio-根目录的本地结构导出)。

- 2026-12-17　H02-T 只读核对专用演练的开卡流水，0→5 个不同事件 ID；日常端口仍须单独确认数据库目标。阶段及业务开发范围无变更。[隔离库读回](intelligence/2026-12-17/local-list-readback.md#开卡事件的本机读回)。

- 2026-12-17　H02-T 手动试卡环境在运行。5173 与 4180 均连接本机 h02t-handson；SHARED-LOCAL 浏览器开卡、增改清单已按事件／操作 ID 核对数据库，本地品牌登录及受众读回 0→1 通过。保留清单供负责人复试。原系统结构签核和 P0-A 新采集维持原状态。[试卡链接与读回](intelligence/2026-12-17/manual-card.md)。

- 2026-12-17　H02-T 已核对负责人回合的卡级业务记录及品牌快照。共 21 项，完整时间窗和 ID 见[本机试卡对账](intelligence/2026-12-17/manual-card.md#负责人试卡后的首次对账)。

- 2026-12-17　H02-T 本机 Quikr 逐轮采集已实现并在 5173 / 4180 启用。最终 Chrome 验收 10 轮、27 条事件，包括合成转写提交、同问两次、服务追问、前端快捷、直接按钮、候选点击和丢回执重试。此前负责人 16 条搜索逐行核过。阶段退出仍需对应版本的旧定义。P0-A 继续承担正式原件与用途收据，P1 继续承担实际推荐与效果验证。[按轮查询与验收](intelligence/2026-12-17/quikr-trial-intent.md)

- 2026-12-17　P0-A 准备已完成开卡、购物清单、Quikr 的首批 24 项覆盖核对。读回来自 h02t-handson 和 4180 登录品牌账号的页面。使用新表时先区分卡／轮次／条目，注意快捷点击与搜索归因的两种跳转率，以及两套本机清单演练的独立样本。[覆盖表、分群样例和可复用 SQL](intelligence/2026-12-17/p0a-action-coverage.md)

- 2026-12-17　P0-A H06a 同一香草商品双位置采集已在本机实现和验收。10 个真实动作 ID 与库逐一相符，同 ID 重投无重复。源表可复算卡群；品牌页面已读回汇总，动态成员、可靠离线重送和生产部署仍待实施。 public.hommio_event 复用 id、customer_id、sn、channel、name、occurred_at、properties。位置写入 placement、view_id、position、content_version；购物车写入 cart_id、variant_id、sequence、quantity_before/after。[合同与验收](intelligence/2026-12-17/p0a-commerce.md)

- H06a 本机。购物车链接实际触发后提交 checkout_started，public.hommio_event 使用事件 ID、卡 SN 及 properties.entry、line_count、unit_count。付款归因复用签名通知和 hommio_purchase_intent（仅满足积分条件的订单）。嵌入式测试已验，持久隔离库待对账。Quikr 原件按品牌保留，外部同步与身份匹配按无联系方式边界实施。[验收与证据](intelligence/2026-12-17/checkout-payment.md)

- 2026-12-18 H06a 本机复验。浏览器 Checkout 已按事件 ID 对上持久库，合成积分订单在事务内重投、退款后回滚。品牌近 7 天归因销售返回 no_report。演示店签名 HTTP 回执及通用订单事实待验。[证据](intelligence/2026-12-17/checkout-payment.md)

- 2026-12-18 H02-T / H06a。本机旧日志清理在写入 hi.receipt 前后从可删变为外键 23503。[生产影响判断](intelligence/2026-12-17/live-business-impact.md)。演示店签名经 4180 与隔离库逐步对账：已付款与重投共 1 笔 +3，退款净额 0；试卡服务恢复。[付款实证](intelligence/2026-12-17/checkout-payment.md)。P0-A 仍在推进，P0-B 待其退出，生产未部署。

- H02-T 已直接取得[生产 17 项目录定义](intelligence/2026-12-17/production-catalog-20261218.json)，无需负责人导出。按当前结构在隔离库补齐与复验，尚未发布。

- 2026-12-18 H02-T / H03b / H06a。17 项生产目录在本机三态匹配，27×3 项回归通过。月报 Checkout starts 实读 1。订单与券核销移除邮箱匹配和原始外部订单落库；旧登录及 Klaviyo 关系同步另验。[本轮实证](intelligence/2026-12-17/p0a-production-parity.md)

- 2026-12-18 P0-A H04。两浏览器同卡勾选、反选、删除已对账，序号 22–24，Vanilla 匹配 1 张卡，付款及已关联订单数均为 0。首批 12 个已有条目（11 项待购）与后续真实操作分开；预留 25–36 后双端可继续改，完成基线无重复。特征发布及生产仍待验。 [业务与验收证据](intelligence/2026-12-17/p0a-list-batch.md)

- H04 本机冷萃五步的业务条数为 1、2、1、0、1，品牌目录有冷萃后受众实读为 1、1、1、0、1 张卡。序号 81–86 由用途与增量独立复算；勾选、反选和删除的规范子事件另已逐号验收。 [双设备、品牌目录与回放](intelligence/2026-12-17/p0a-list-batch.md#冷萃五步与品牌目录)

- H07 已在本机落下首条卡级历史特征 open_item_count=11，关联 1 份完整清单及 12 份条目依据；重复计算、空清单、过期条目、撤权与跨品牌均经验收。当前值及品牌画像入口待验。 [计算与独立读回](intelligence/2026-12-17/p0a-list-batch.md#首条卡级历史特征)

- P0-A H07 本机工程卡待购总数已自动发布。真实提交从 15 到 16，序号 89，未追平及来源缺失返回未知，独立授权管理员能在 Analytics 按卡读到来源与时间。仍待商品级映射、其他画像与规模恢复验收。 [当前值、故障与品牌实读](intelligence/2026-12-17/p0a-card-evidence.md)

- H05 两件工程商品已绑定已知测试店并生成首个画像修订，消费者与品牌目录实读名称和标价一致。旧唯一键仍限制同品牌跨店同号；投影前可硬删的独立商品，投影后实得 23503。生产放行前待解决，库存、币种、人工复核与规格仍待验。 [两端读回与删除影响](intelligence/2026-12-17/p0a-product-observation.md)

- H05 本机修复商品硬删除。原品牌目录 1→0→1，卡详情 200→404→200，同 UUID 与外部号重建生成新对象；旧规格历史保留。八张关联表空库恢复并通过回归。还原库内四列键可隔离两店同号，旧三列写法实得 42P10。活动试卡库未切换多店唯一键。 [本机现行设计与证据](intelligence/2026-12-17/p0a-product-lifecycle.md)

- H05 两连接实测删除与画像的两个提交次序均无残留活动对象，先画像才有历史。[并发实证](intelligence/2026-12-17/p0a-product-race-result.json)

- 2026-12-18 H05 已在临时恢复库修正 Shopify 日更与换店串店。A 店商品转草稿、撤下、改名及缺席归档后，B 店同号商品保持可用；来源不明的旧行保留。原单店人工标题和每包数量通过回归。试卡库仍沿用原约束。 [失败与复验](intelligence/2026-12-17/p0a-shopify-stores.md)

- 2026-12-18 H05 手动 Shopify 导入已接入本机试卡库。恢复库两店同号各自保存；过期预览拒收，人工字段保留，精选与商品在同一事务入库。本机 HTTP 实读新增 1、更新 1、旧绑定 400。 [范围与证据](intelligence/2026-12-17/p0a-shopify-manual.md)

- 2026-12-18 H05 本机商品编辑已从两个真实页面验到 200、409，退回目录显示最新值。Amazon 两卖家两市场同 ASIN 存成 3 行，单市场归档；本地 HTTP 与登录品牌目录已读回。隔离试卡库保留三列键，生产未部署。 [范围、真实回执与限制](intelligence/2026-12-17/p0a-catalog-edit-and-amazon.md)

- 2026-12-18 H05/H06a 本机工程卡 10 个事件逐 ID 对上同一店与同一商品：曝光 4、点击 2、购物车变化 4。品牌商品行累计 20/21/4，恢复库两店同号与换店重投通过；浏览器规格与画像样例不一致，保留原值，规格及分析用途待验。 [逐项证据](intelligence/2026-12-17/p0a-card-commerce-store.md)

- 2026-12-18 H05/H07/H09 共享卡商品待购，本机 DEMO-P0A-QA 双设备产生 7 笔收据，序号 90–96。两条同名待购计 1 张卡，全部勾选后 0 张，反选后 1 张。原料需求独立。名称冲突、撤权、后台性能及 6 行审核历史恢复已验。 初版复用通用属性时重批返回 503，现有属性唯一约束保留，改用独立的多对多版本关系；历史回放与规模待验。 [实施与证据](intelligence/2026-12-17/p0a-list-product.md)

- 2026-12-18 H05/H06-H/H07 清单商品审核历史已按真实时间边界核验。工程卡三条试验条目在 11 个时点重算通过，序号 91 有原动作、没有单独发布的画像。重复并发批准只留一个有效版本，含并发试验在内的 10 行审核历史已恢复。其他拼写与多商品竞争的通用历史读回待验。 内部读取函数 hi.list_label_reviews_at 以店、可用与审核时间核对当时可知的最近版本。 [验收](intelligence/2026-12-17/p0a-list-product.md)

- 2026-12-18 H05/H06-H/H07 卡级商品历史已在本机按 9 次品牌页面读回验证。清单 96 的 18 条旧待购缺名称摘要；新基线 116、真实动作 117–118 可区分大小写／空格、同名歧义与撤下。撤权、旧预留和预留后改名通过回滚测试；五种桌面配置历史查询 46–47 ms。 字段 hi.list_delta.after_label_key_v1；品牌 GET list-demand 的 cardSn 与 asOf 成对传入。 [本机证据](intelligence/2026-12-17/p0a-list-name-history.md)

- 2026-12-18 H03a 本机 3 张可比登记卡的单卡与批量活跃时段全部不同。统一按美东分时后回滚对照差异为 0，16 个边界通过。130 条旧口径合格开卡均缺环境标识，其中演示品牌 109 条。限定对照已验，正式来源、去重及分母仍待验。 [本机影响](intelligence/2026-12-17/p0a-open-period.md)

- 2026-12-18 H03a 普通登记卡开卡，本机两次真实打开、2 张来源收据、4 项用途、1 张夜间卡。重投及客户端自报正式均未加数；旧来源、零分母、收据写入失败、撤权及正式模式回滚通过。原 Banner 夜间 2 张与获准演示夜间 1 张已对账。 复用 public.hommio_event、hi.receipt、hi.receipt_use 与既有授权／路由；本机品牌 GET evidence 的 view=opens 支持按卡或汇总。 [逐项验收](intelligence/2026-12-17/p0a-open-origin.md)

- 2026-12-18 H03a/H06b 本机同张工程卡从搜索和菜单分别打开券包，再从目录打开香草商品。五条事件逐 ID 对账；只有直接打开已返回结果计入搜索跳转。品牌本月演示读数 3/6，五种桌面设置冷开 151–413 ms、切换 79–96 ms。 下一项核验问卷正式声明、映射审核与更正；两阶段尚未放行。 [本机逐笔证据](intelligence/2026-12-17/p0a-quikr-jump.md)

- 2026-12-18 H06b 问卷基线。DEMO-P0A-QA 的正式答卷与完成事件按同一 submission_id 核对成功，完成事件记录 4 分。该题当前映射 0、这份答卷的画像证明 0、该品牌 DTC 问卷声明 0。旧答卷缺提交时冻结的题版，不能按今天的选项补推。 [只读基线](intelligence/2026-12-17/p0a-survey-declaration-baseline.json)

- 2026-12-18 H06b 普通 DTC 积分问卷。新工程卡实答 Vanilla 获 4 分，品牌提交卡数 2→3，答卷与当时两个选项逐事件核对。改题、重投、题版表被锁及两表空库恢复已验。 新工程卡 DEMO-P0A-SURVEY 保留；共享卡、个人试卡基线保留。下一项卡级映射、分析依据与纠错。 [实证](intelligence/2026-12-17/p0a-survey-form.md)

- 2026-12-18 H06b 普通 DTC 问卷已在本机从卡级答卷验到审核声明。逐 ID 验证 1 份来源、2 项用途；品牌页面五个时点读回未知→vanilla→未知→vanilla_flavor→vanilla_flavor。另一品牌 404，登出 401，撤权后历史隐藏。六表空库恢复通过。 新卡 DEMO-P0A-DECLARED 和原卡保留。定时任务每 10 秒运行。继续多选、评分、用途续期和其余入口。 [本机验收](intelligence/2026-12-17/p0a-survey-declarations.md)

- 2026-12-19 H06b 工程卡实际提交两种口味和 4/5，一次获 2 积分，1 个事件、1 份收据、2 道答复。品牌页面先读到部分审核的可可，再读到同题的香草和可可；评分保留整数及量程。13 项授权续期与历史边界回归通过。 隔离环境留用。继续核验社区收藏与撤销、食谱及问卷剩余入口。 [逐笔验收](intelligence/2026-12-17/p0a-survey-typed-renewal.md)

- 2026-12-19 H06b 社区收藏在两设备同卡实测。收藏和取消各 1 笔事件，两份收据各含服务及分析用途。品牌实读曾收藏 1 张、当前收藏 0 张、收藏后取消 1 张；迟到重投保持取消，原关系 0 行。 独立卡 DEMO-P0A-SAVED 的最后状态为未收藏。下一项验证奖励关闭时的食谱阅读和清单食材来源。 [实证](intelligence/2026-12-17/p0a-community-save.md)

- 2026-12-19 H06b 食谱在关闭奖励时已由两端验收。工程卡累计 4 次可见开始、2 次达到五秒、0 笔食谱积分。开启奖励的隔离事务读到 1 次奖励、3 分，重复请求未多发。 继续工程卡食材多项提交与来源历史。 [食谱逐事件及授权证据](intelligence/2026-12-17/p0a-recipe-read.md)

- 2026-12-19 H04/H06b 同卡两设备，一批加入两人份食谱两项食材，另一台删除香草。品牌保留两条加入依据，当前燕麦待购、香草已移除；旧重投没有重新加入。 下次优先复验同卡多入口用途，随后 H08 与画像整合。 [食材来源实证](intelligence/2026-12-17/p0a-recipe-list.md)


### 2026-12-19　同卡清单与食谱的用途依据

本机最终版本的五步测试、18 条用途记录、14 项回归、桌面及两表恢复均已留证。下接 H07 连续授权时的待购数读取，再验其余画像与 H08。生产未部署。 [工程记录与证据](intelligence/2026-12-17/p0a-purpose-set.md)


2026-12-19 H07 续期时计数与商品时点读回、后台快照与食材来源已修复并验证。接续三种需求状态的直接证据、身份和时效，之后验 H08。 [验收记录](intelligence/2026-12-17/p0a-list-renewal.md)

2026-12-19 H07 卡级存货完成问卷、读回、更正与恢复。下接 Quikr 真实会话及分析用途、改口与退出，参考六轮原件的事实边界。H08、阶段签核和 P0-B 仍待完成。 [验收与证据](intelligence/2026-12-17/p0a-demand-states.md)

2026-12-19 H07 同卡双设备文字会话、独立分析用途、再购／指导、退出及恢复已限定验收。下接 H08 四类影子检索及未覆盖的语音、个人归属与规模验收。 [工程实证](intelligence/2026-12-17/p0a-quikr-session.md)

2026-12-19 H08 本机限定实证。五个公开文档片段、两笔当前需求排名和取消退出已逐笔核对并从私有空库恢复。一个食谱的两个片段计一个对象，缺商品使用说明审核和市场库存时保留未知。首次共享实例大样本压测中断，试卡库和两端已独立复验，容量改用限额离线实例。未部署。 [工程实证](intelligence/2026-12-17/p0a-h08-report.md)

2026-12-19 H06b 在同一工程卡会话先键入再购再提交原音，经私有文件确认后，品牌读到两轮、当前需求未知；待确认文件不计正式提交。重试、他设备、未转写及旧收据已逐笔核对。 [录音及会话证据](intelligence/2026-12-17/p0a-quikr-audio-session.md)

2026-12-19 H09 本机。修正两轮 Quikr 冷开时取数过晚；5 种窗口冷开 592–917 ms、切换 120–266 ms，每次冷开只读一次本卡字段。原音元数据和用途空库恢复通过；Storage 字节恢复单列。H08 独立库 50 万工程片段的常见／稀疏集召回 56.67%／33.33%，不放行近似排序。 [Quikr](intelligence/2026-12-17/p0a-quikr-audio-session.md) · [H08](intelligence/2026-12-17/p0a-h08-report.md)

2026-12-19 H09 最终复验：语音 4 项、页面加载 14 项、工作区入口 57 项共 75 项通过。两仓类型检查通过。修复两处工作区识别演示标志时对精简 DOM 的兼容性。 [证据](intelligence/2026-12-17/p0a-quikr-audio-session.md)

2026-12-19 H06b/H09 单份原音二进制独立恢复完成。空卷有索引时授权下载 500；恢复原版本文件及两个存储属性后返回 200，9,703 字节逐字节相同，可解码；匿名读取 400。原实例保留。 [实证](intelligence/2026-12-17/p0a-audio-file-restore.md)

2026-12-19 按负责人要求合并 11 项 P0-A 验收状态：入口盘点限定完成，10 项实施／验收进行中。已修正单份原音恢复的状态；独立转写成功并衔接实际回复仍待验。 [已验与剩余](intelligence/2026-12-17/p0a-acceptance-status.md)

2026-12-19 · H05/H06b/R1/B-RULE/B-CHANGE/B-INSIGHT 本机功能。原音复用 hi.receipt、utterance_source、receipt_use，单轮独立转写写 hi.job、run、utterance_transcript。按店卡群写 hi.card_group_version 与 hi.card_group_observation，读取有效清单和购物来源。商品画像读 hi.variant、attribute、offer。旧受众模板补齐。各入口、隔离实证与缺口见[本机功能评审](intelligence/2026-12-17/functional-review.md)。

2026-12-19 · 两仓最新 main 加现有工作区已完成 P0-A 首版本机功能评审包。保留 5173、4180 与工程卡。长任务仍暂停，直接从 Roadmap 最新进度和[P0-A 首版试用与逐项实证](intelligence/2026-12-19/p0a-first-release.md)接手。核对生产前置结构、真实来源及发布授权是独立工作。

2026-12-20 P0-A 本机交接。两端远端基线已标记，整合在本地主目录。商品命中和英文拒答均独立进入获准的 HOMMIO 分析，录音可按同轮核到原件、转写和解释。两仓保留未提交状态。[Quikr 逐轮独立分析与实证](intelligence/2026-12-20/quikr-integration.md)

2026-12-20 · 本次发布目标已定为首店真实采集与基础画像。接手先固定两仓整合后的发布候选，核对正式意图和卡群任务安装及现网结构。线上部署、真实数据验证尚待执行。 [Roadmap 首店验收](intelligence/ROADMAP.md)。

2026-12-20 · 首店已定 Hommio · shop.hommio.ai，生产连接固定域名 bmyvk3-td.myshopify.com、工作区 826。旧长目标保持暂停，首店试点承接剩余发布工作。两端构建、34+118 项限定检查、旧库升级恢复、独立意图及待购卡群通过本机验证。目标实物卡、网关和正式部署待验。 [首店范围与验收](intelligence/2026-12-20/first-store-release.md)

2026-12-20 · 首卡尾号 989F6 已核准 826 / DTC。两个通用地址为 404，卡原音能力实际返回旧菜单。通用和单卡路由已在本机 HTTPS 验通，首店私有文件实际读写成功。已按历史会话复核同一台服务器，SSH 在认证前关闭，线上未部署。 [首店发布记录](intelligence/2026-12-20/first-store-release.md)

2026-12-20 · 首店 EC2 管理连接已恢复。Quikr 两个通用地址已上线；旧 404 已消除。待办为真实首店原音、数据库与新消费者端，不能用旧菜单或模型成功替代。 [实证及回切](intelligence/2026-12-20/first-store-release.md)

2026-12-20 · 首店 main 恢复点与一件 Shopify 样品已核准，10 个 ACTIVE 商品均有 not-for-sale 标志。临时库补测有来源／无来源及跨店商品、市场供给未知、备份恢复均通过。品牌原件保留和调阅口径待补；线上仅作只读核验。[首店发布记录](intelligence/2026-12-20/first-store-release.md)

2026-12-20 · 首店生产数据库和双端已发布；Hommio 826 / DTC 试卡可打开购物清单，采集仍关闭。 [生产实证](intelligence/2026-12-20/first-store-release.md)

2026-12-20 · 首卡基础采集已在生产启用至 12-27 10:33:03 UTC。真实浏览器三个基础事件已从品牌卡画像读取路径核准。新增动作及浏览器识别只完成本机，生产审批要求单独确认新函数及前端发布。 [首卡发布实证](intelligence/2026-12-20/first-store-release.md)

2026-12-20 10:45 UTC · P0-A 首卡增量。设计、开发、限定测试、生产部署已完成。首卡同浏览器刷新及第二浏览器共 3 个访问、2 个浏览器，商品栏横滑 1 次、赚券列表打开 1 次、两张券分别曝光。七个 ID 在生产品牌读取路径核准。其余卡范围与原件授权保持原设定。食谱及购物车实卡逐笔验收、品牌登录页待验。 [发布与证据](intelligence/2026-12-20/first-store-release.md)

2026-12-20 · P0-A 商品测量口径已确认。加载、可见曝光、注意线索、点击分列；For You 已有曝光和点击，商品级加载及可解释的注意代理待开发和验收。现网只横滑的试卡证据仅表明栏位交互。本轮为规格更新，未发布新采集或回填。 [消费者事件口径](consumer-integration.md#p0-a--for-you-商品加载可见曝光注意线索与点击)

Intelligence 产品交接增加[消费者服务与学习全图](intelligence/2026-12-20/consumer-intelligence-flow.md)，明确意图文档、执行模型和前端决策结果的用途。

P1/P2 选型评审已补 Quikr、推荐排序和复购三项输入、标签及比较方法。当前为决策参考，无新增训练或生产发布。[评审说明](intelligence/2026-12-17/learning-results.md#gpt-api-与自行训练的选型评审)

Quikr 产品定位已确认。一次需求提供真实页面入口或附依据的推荐清单，按首个结果可操作、选择后到达验收。以此更新此前默认追问的选型口径。P0-A 保留每次输入及处理分支采集，P1 负责推荐选择与效果。此次为规格变更，开发、端到端测试与发布状态未推进。 [产品定义与示例](intelligence/2026-12-20/consumer-intelligence-flow.md#quikr-产品定义)

Quikr 快捷导航影响复核：H06b、B-INSIGHT、P1-REC、P1-EFFECT 的任务行已补验收口径。保留原阶段目标与功能里程碑，现有搜索跳转指标的两项针对性测试通过；新首结果与到达链尚待实卡验收。 [工程差额](intelligence/2026-12-20/consumer-intelligence-flow.md#已有实现与差额)

首店 826/DTC 只读复核：卡 989F6 的品牌画像读取返回 28 条时间线记录，该店范围内有效个人主体 0，商品目录已填该试店 source_scope_id 的行 0。Klaviyo 目录 17 条（排除合成 All），登记 profiles:read / segments:read / accounts:read。Shopify 一条连接配置的 scopes 未含 write_customers。均为查询时快照。P0-A 画像读取实现可复用，P0-B 分群独立；P1-SYNC 客户标签与事件投递、P1-OPS/REC 原 Campaign 到站内内容和真实首访待开发验收，未作外部写入。 [Roadmap](intelligence/ROADMAP.md)

P1-OPS / P1-SYNC · 首店两份真实 Klaviyo 测试活动已建，读回纳入／排除和 draft 状态，19 项既有本机回归通过。Brand Hub 一键导入和实卡展示仍待实现及验收。 [测试活动与操作规格](intelligence/2026-12-17/klaviyo-campaign-content.md#首店-banner-一键配置的测试活动)

首店两账号场景目标对齐：双客户真实登录、A/B 纳入与排除、同卡换人、发布撤回及品牌事件对账作为单场景完成门槛。三文件 19 项既有回归通过；双人验收、Brand Hub 来源导入及阶段签核待办。详见[验收边界](intelligence/2026-12-17/klaviyo-campaign-content.md#首店双账号验收目标)。

首店 P1-SYNC／OPS／EFFECT 目标更新。Shopify 客户标签、Klaviyo 同人自定义属性及其 HOMMIO 点击事件均须真实读回；产品级曝光点击沿用 Analytics，来源 Campaign 新报表可后置。双账号验收待办。 [范围和验收](intelligence/2026-12-17/klaviyo-campaign-content.md#双账号回写纳入本次交付)

P1-SYNC：首店 Klaviyo 个人属性及行为事件优先，Shopify 写标签待品牌决定。已核正规格、请求与实际授予分离：首店设置与安装入口追加 profiles:write / events:write，其他工作区保留三项读取。新增断言先失败，四文件 21 项本地测试及类型检查通过。未部署、未改生产 customer_klaviyo_config.scopes，真实重新授权和外部读回待验。[候选属性与阶段状态](intelligence/2026-12-17/klaviyo-campaign-content.md#首店-klaviyo-profile-属性评审)

2026-12-20 · 首店 P1-OPS 双账号试卡。仅首店实际 OAuth 客户端的应用配置已核准 campaigns:read / templates:read 及此前批准的两项写权限。此前误加到多品牌客户端的两项写权限已移除并读回原三项。生产店铺当前 grant 仍为三项读取。候选 Banner 入口、来源模板解析、纳入排除、同来源幂等草稿、试卡限定、版本与品牌读回已在两仓实现。26 项定向回归、双仓类型检查及本机 PG17 回滚事务通过。真实来源 A/B 分别关联模板 UCs7sp、WCJKQx；两个版本均无主图。同一张试卡实测可切换至店铺邮箱登录，首位已发码，尚未验收甲乙。生产首店当时没有 Klaviyo 个人身份依据或 hi.connection；完整目录、品牌重新授权、个人依据与两人实际曝光点击、桌面 UI 速度和发布仍待验证。


2026-12-20 · 首店 Klaviyo Banner（仅工作区 826、DTC、已登记 989F6 试卡）。设计／开发：来源活动、模板、纳入排除、幂等草稿、版本、品牌曝光点击读回已实现。测试：26 项定向回归、两仓类型检查、本机 PG17 事务、三个桌面宽度的导入和结果界面通过；显式请求 Klaviyo 关系后再跑来源测试 3/3。生产：结构版本 `20261220144521` 已登记，迁移后来源映射与版本均为零；Brand Hub、试卡 API 和试卡网页已切换并经 HTTPS 入口核对，试卡采集仍启用，默认网页与切换前一致；保留前版回切配置。两封草稿未发送。真实品牌授权、同店两位客户身份、个人分群证据与目录新鲜度、补图发布、真实曝光点击、撤下和页面耗时仍待实证。Billy 的 Shopify 登录页曾显示已发码，邮箱送达和身份均未确认。首店测试档案清单仅本机复核；清理决定独立于登录。

2026-12-20 · P1-OPS / P0-B 首店。生产 OAuth 已实授五项读取；A/B 一键导入、A 重复导入、两份素材预览、单卡确认、正式发布 Active 与数据库版本均已核验，发布基线各 0/0。预览将试卡写成所有卡的问题已修正并上线。Klaviyo 实际成员确认 Billy 双组、Paula 仅 Routine，匿名同卡返回默认。Shopify 真实登录、身份关联、两人同卡曝光点击与撤下仍待验。 [测试与清理清单](intelligence/2026-12-17/first-store-banner-qa-2026-12-20.md)

2026-12-21 · P1-OPS 实卡首页连续加载：已设计、实现、本机回归和首店发布。资格未知时后台复核与有效期分开。9 项服务端、4 项浏览器回归通过，线上游客首页仅请求一次，4 款商品稳定可见，冷开 5.49 秒。真实登录同卡仍待验。[故障、实测与清理记录](intelligence/2026-12-17/first-store-banner-qa-2026-12-20.md)

- 2026-12-21 Brand Hub 已部署 hommio-banner-list-hub-20261221。线上刷新 Banner 页实测，列表下方结果按钮为 0，从创建菜单可打开选择器并看到 Include Cozy Home 和 Exclude Cozy Home 两个活动。此次仅打开选择器。

- 2026-12-21 · P0-A / P0-B 品牌页面 · 隐藏 Analytics 页头 Profiles 与 Card groups。设计、开发、本机浏览器回归及生产部署已完成。定向测试先复现两个链接，再于 1073、1440、1920 宽度通过；线上登录后刷新，入口 0 个，Active Household 213。发布版本 hommio-analytics-links:20261221。两仓工作区还有未提交内容，本轮只核对 Git 状态。

- 2026-12-21 · 首店双仓代码交接分支 codex/intelligence-first-store，分别基于品牌 61dc87d、消费者 52c07af。品牌类型检查、消费者生产构建通过。本机运行结果、原始导出与临时文件另存；交付分支用于版本核对，各阶段业务验收延续原状态。

- 2026-12-21 · 家庭模拟已更新为 1,000 户一年；本轮为规格与源码复核。下一步两户三设备、14 个模拟日，先证明真实业务回执、双时钟与零费用隔离。[专项规格](intelligence/household-year-simulation.md)。

- 2026-12-21 · 家庭模拟 · HOMMIO 仅负责隔离入口与日志对齐；按专项规格验双设备及动作回执，尚未实现。

- 2026-12-21 · H03b / P0-B / P1-OPS 首店复核。线上两份规则与外部分群名单匹配，实际服务依赖的身份核验和成员落库函数缺失，双人定向展示阻塞。两版真实曝光和点击各 0，结果接口仍在，列表入口已移除。先补同店身份依据和部署检查，再验同卡切换及读回。 [证据](intelligence/2026-12-17/first-store-banner-qa-2026-12-20.md#verification-20261221)

- 2026-12-21 · 隔离入口 sim.hommio.ai/sim/p/SIM-HOME-0001、0002 可用。qa-68fda751 两设备读回 17 条，品牌报表 /sim/report 使用独立只读凭据。[运行与证据](intelligence/household-year-simulation.md)。

- 2026-12-21 · 通用 Banner 增量发布、共享只读权限 Published，真实 B 幂等和详情通过。真实登录需用户验证码，按 docs/intelligence/2026-12-17/first-store-banner-qa-2026-12-20.md 的 general-1221 继续，不用原两邮箱。
- 2026-12-21 · 更新通用 Banner 验收。Hommio 已完成真实同卡甲 A、乙 B、访客默认、暂停 B 停显，事件和版本见 first-store-banner-qa-2026-12-20.md#general-1221。两个临时标签已清，QA 用途两小时到期。生产 A 发布 B 暂停。下一步自动化可信 ID 依据及第二商户，不允许把 QA 标签写入扩展到其他客户。

- 2026-12-21 · 同域、同库的模拟全局开关已开启。千卡准入与同卡双设备实测见[验收记录](intelligence/household-year-simulation.md)。后续逐项验年度场景与并发，保留真实业务约束。

- 2026-12-21 · 同域模拟的 B03 卡旅程已复核：[普通与模拟页对照、生产对账及后续门槛](intelligence/household-year-simulation.md#2026-12-21--按完整访次复核-b03-卡)。先核对正常读合同、模拟写回执、失败行为与会话边界，再做年度运行。此次未修改运行逻辑。

- 2026-12-21 · 家庭模拟交接：验收分普通与模拟两个入口，模式在整个访次内保持。按同一动作、同一日志口径核对成功和失败。当前部署仍有 B03 旅程差异。[最新版规格](intelligence/household-year-simulation.md#正式与模拟访问的统一验收口径)

- 2026-12-21 · [首店 DTC 接入与商品画像](intelligence/product-profile-and-identity.md)。Web 不启动目录任务，保留独立目录和活动检查进程。下次按纽约业务日核对游标和失败批次。无真实品牌 ID 凭据时不能外推两位测试结果。消费者 main 31c00e8 与线上静态版本分开。

- 2026-12-21 · 双入口网关 v5 已发布，现有 Supabase 库增量 20261221035652，模拟访问开关保持开启。B03 收藏与 8 条模拟食材保留。普通访问只读对照，正式表命中模拟 ID 为 0。未提交 Git。下次先读[家庭模拟实证](intelligence/household-year-simulation.md)，不要用 open_card 当作物理触卡次数。性能与同授权正式采集对照仍待验。
- 2026-12-21 · 模拟路径后续增量为 20261221041506，服务 v6 生效，v5 保留回退。仅补 Quikr 搜索来源和候选核验。品牌实际数据采集权限未扩大，测试设备 qa-pair、qa-origin、qa-paint 等须从正式研究样本中剔除。

- 2026-12-21 · B03 语音检查。普通页面 CardQuikr-BgBw2eiH 仅 aborted 显示本次提示，模拟 CardQuikr-BEZniNK8 另有仅临时英文字幕即结束的分支。模拟入口不开原件归档，不能依据普通 voice 接口的 enabled 推断模拟页有备用转写。未采集失败原因，不能从该设备缺少 Quikr 记录推断用户没说话。未修改运行行为。
- 2026-12-21 · B03 模拟卡 Quikr 实测补充。test 的 surface_open 为 a45cc693-92b0-45e6-bfeb-ab1b31d86239，独立 QA 设备的为 253ca842-13f7-4f50-8cc8-c505ec08def9。内置浏览器重试显示 network 分支，和用户报告的 interrupted 分支不同。当前模拟模式使用浏览器识别，失败前无最终文本时未记提问，数据库没有错误原因。独立 Chrome 的合成英文 “Show me my coupons” 自 audiostart 开始送入音轨，2.996 秒收到最终结果，2.997 秒提交一次。未使用正式语音转写接口。建议优先区分收音、临时结果、最终结果和错误码，仅留状态、时长与访次，不自动开启原音存档。

### Quikr Chrome B03

- 2026-12-21 北京时间。独立桌面 Chrome，B03 模拟访次 3f33abf6-65ad-4fb0-b914-5f0ee66730b2，设备 qa-chrome-voice-mxwscqyc。Quikr 打开 cba6265f-6359-4570-94e0-d5e2e0b0b585 和刷新 18a32f94-5ab8-43b0-adbf-9ca6648db39f 均核对设备与访次一致。测试中的额外开卡、Banner 和商品浏览属于 QA，请排除整次访次。
- 12:42:55–12:43:04 Chrome 表示正在使用麦克风，页面从 Waiting for microphone 进入 Listening，系统播放器播放合成英文 “Show me my coupons.” 后看到 Voice input was interrupted。12:43:28 第二轮再次进入 Listening，随后回到初始页，未取得第二轮错误码。其他未确认启动的点击不计入收音轮次。没有证据证明麦克风清晰接收了样本。文字对照前 sim_access.action 未见 quikr_input、quikr_reply 或 quikr_search。B01 普通卡已打开的页面也看到过相同提示，未代用户提交普通卡请求。当前探测的普通卡 B01 资源 CardQuikr-DkS-PZCX 有两处该文案，原件开关关闭。此前 B03 普通入口的资源记录不能直接套用到 B01。
- 12:45:15 文字对照输入 352e799f-44b8-48f2-b42b-af68d3585d30，回复 9cec37f7-6ebb-4635-8c1f-ee901825ec25。12:45:19 按钮重试输入 2a44e058-c000-4daa-896a-ed94d2e89b1c，回复 6444bbf9-4536-4c53-8809-2a807216b1d5。两轮均为 wallet / request_failed，页面提示无法检查优惠。未领券。下一步单独核对模拟卡 /records 的响应与消费者端校验。语音问题需区分 useVoiceInput 的 aborted 和只有临时英文字幕就结束的路径，两者在模拟版 CardQuikr-BEZniNK8 显示同一提示。缺少回调原因时保持未知，禁止把半句当最终指令。仅验收，无业务改动。

### Quikr B01 普通卡两处反馈

- 2026-12-21 · 截图为 /p/ 普通卡。只读核对线上 CardQuikr-DkS-PZCX，voice interrupted 同时用于浏览器 aborted 和英文临时字幕结束时没有最终文本。截图已出现答复，下一轮自动监听也能产生同一提示。没有回调证据，不能反推具体一次失败原因。匿名检查 view=original 为 enabled=false，只说明此次原件能力。没有提交线上问题或上传音频。
- 旧版在受众资格影响任一读取后，把普通商品也按个人结果保存。Chrome 用登记卡测试数据输入 “what do you have product?”，见到 Vanilla oat bar 后分别触发 18 秒资格期限、前后台事件、页面重载，三次均复现 Check again。无法确定截图对应哪次触发。原菜单 /quikr?view=menu 独立于商品查询。
- 修改消费者 CardQuikr.tsx、useVoiceInput.ts。仅同卡已知商品目录选项随回答保留，附券独立重读。中断回到输入框，未确认字幕、迟到结果不触发操作。Chrome 对照验证纯商品可见、会员券撤下、身份切换清空、定向指南撤下。登记卡和独立预览均通过混合语言拒绝、英文提问、自动续听中断、保留原答复。语音使用受控浏览器回调。线上真实收音、同店实际定向内容和上线后表现待验。前一次 B03 模拟券包 request_failed 单独跟踪。
- 复验命令在消费者主仓库。node --test checks/quikr-*.test.mjs 102/102、node_modules/.bin/tsc --noEmit 通过。5173 上用 Chrome 跑 tests/card-audience-refresh.spec.ts、tests/card-quikr.spec.ts 与 tests/quikr-english-only.spec.ts 相关用例。额外回归中仍有三项在本轮修正前后均失败，见功能变更记录。商品和附券使用测试接口，未以样例代替生产验收。此次无新业务页、未验真实数据首屏时延，无提交或发布。

- 2026-12-21 · H06b 发布复验 80642da。消费者两个提交已推送。B01 普通卡与模拟入口已切换，旧版保留。回退参考服务器 Caddyfile.before-quikr-80642da-1797829640278095068，仅回退该站对应的四个转发目标，须保留并发发布变更。两处各 63 个静态文件与公网 9 处抽验通过。正式站约 13:10 北京时间有一条本轮 QA 文字提问，刷新后 4 个商品链接仍在。普通 B03 未切换，模拟 B03 不能用来验证线上意图模型。未动数据库或授权。真人收音、此前的三条浏览器回归及模拟券包仍待验证。[查看流程和测试边界](intelligence/quikr-live-flow.md)。

- 2026-12-21 · H06b 提示修复 8ca0a32。北京时间 13:16:52 发布，替代 80642da 的首卡及模拟前端，网关逻辑未变。备用版本保留，配置快照 Caddyfile.before-quikr-8ca0a32-1797830208767891724，仅对应四条转发。公网 9 项比对通过，B01 浏览器刷新原会话 4 个商品、输入框、语音按钮可见。其他普通卡版本、业务表及授权未动。无后台请求失败原因实证，真实收音及其他页面风险见 [流程与排查](intelligence/quikr-live-flow.md)。
- 2026-12-21 · H06b 统一页面交接。tapnext 的 @hommioConsumerWeb 统一承接 /p、/p/*、/assets/*、/media/*、/rewards/*，当前消费者 main 8ca0a32。不得按 SN 再拆页面版本。其他路径包括品牌预览和模拟入口独立，后台能力按原权限判断。核对远程 main、运行配置和公网，B01 与 B03-003E、B03-795C 六个页面均匹配。浏览器实测 B01 与 B03-003E 直接及首页切入一致，产生的访问属于 QA。回退快照 Caddyfile.before-unified-web-1797831040509762687，只对照并恢复页面规则，避免覆盖后续改动。B03 旧后台的 observation 返回 404，原件检查返回菜单，会话接口不具备同等能力，未扩大其授权。
- 2026-12-21 · H06b 13:49:39 全店生效。三张卡公网服务及 8 条品牌读回均通过。普通卡静态 18478、卡服务 18472、登记意图服务 18372，旧单卡进程已停。不得恢复 SN 选服务。Hommio DTC 新明细单条 365 天，原件另验。参见[实卡事件、维护、回退和未验证项](intelligence/2026-12-21/registered-card-rollout.md)。
- 2026-12-21 · H06b 商品页动态求值修复。两端使用同一 Shopify 商品字段，测试店已允许从模拟路径进入 Shopify。静态普通 main-DzXaJT7c、模拟 main-B3JSM8dp，网关和数据库未改。回退副本 /var/lib/hommio-store-20261221-iyo0H2-d2kqulu3/prev，包含两个索引、模拟入口和导航脚本。未提交 Git。详见[验证记录](intelligence/household-year-simulation.md)。测试模式为人工核实，切换真实收款前要先停止模拟结账。
- 2026-12-21 · H06b Git 交接。消费者商品修复已推送 main 00eda93，品牌端保留远端 0847ab5 的修改，分别归档模拟依赖和结账修复。仅对本轮相关文件提交。后续测试需先核实 Shopify 测试模式，使用模拟设备单独对账。
- 2026-12-21 · P0-A / H06b [消费者模拟复核](intelligence/2026-12-21/simulation-time-device-review.md)。只读查库与离线 Chrome 对照已完成。2F836 出现同年 12 月退回 1 月，F97F5 模拟清单 8 项均由 QA 加入，1D952 有 1 个 QA 条目进入后续提交。未清数据。建议下一轮先用独立测试轮次验证同卡多设备按时间推进，再修业务日历与 Quikr 通道差异。当前未改业务代码、未发布，保留现有未提交成果。
- 2026-12-21 · H06b 已按要求仅清空线上模拟访问与动作日志。北京时间 15:23:33 复查模拟访次、回执、时间线、模拟事件均为 0，真实事件 3,743 条不变，模拟开关开启。旧访次已失效，重跑须重新进入 /sim/p/{SN}。模拟家庭状态保留，包括 16 个清单项和 1 项收藏。分析按 mode 分开真实和模拟，模拟顺序用 simulated_at，实际接收时间仅用于追溯。
- 2026-12-21 · H06b 追加授权已执行。B03 全批普通与模拟行为日志已清空，15:26:47 北京时间复核均为 0。其他卡普通事件 3,426。B03 普通清单 39 项、15 积分、模拟清单 16 项及模拟收藏 1 项仍保留。重跑用模拟入口新建访问。此后新日志属于新一轮，勿再次自动清理。
- 2026-12-21 · H06b [B02 E9DA 对照实证](intelligence/2026-12-21/simulation-time-device-review.md)。按用户指定使用 B02，未进入 B03。QA 访次 b7fd151，仅模拟入口创建访次，未落动作。意图浏览器内 403、me 禁止连接、月度开卡任务强制 syncing 均已实测，达标兑换待验。无功能变更与部署。

### 2026-12-21 · P0-A H06b B02，仅本机，未发布

用户仅授权本机回归，限定 B02 尾号 E9DA，不使用 B03。品牌仓 main 9efdca9，消费者 main 00eda93，包含此前未提交成果。未提交、未推送、未改线上。候选迁移 20261221082000 只在本机事务执行并已回滚。入口、网关、品牌控制器和消费者意图服务需配套，禁止只更新静态资源。浏览器已验 Quikr 分类、账号回调/换设备/注销、月度积分及券过期，外部身份和模型用本地替身。100/300 分兑换门槛和同 ID 两来源由 SQL 实测。完整清单见[专项记录](intelligence/2026-12-21/simulation-time-device-review.md)及[失败项](intelligence/2026-12-21/b02-regression-results.json)。扩大回归未全绿，先分辨旧断言和实际故障。保留真实第三方验证，当前不发布。


- 2026-12-21 · **P0-A / H06b [家庭操作补采](intelligence/2026-12-21/journey-events.md)**。设计完成，开发本机完成，测试为 B02 Chrome 和隔离库专项通过，生产未发布。商品加载、时长、说明、异常与 Quikr 商品结果点击和到达已核对。模拟 121 条，普通路径重放其中 105 条观察明细。下一步为获准后双入口发布和线上核对。旧日志及前轮扩大回归未结项。

- 2026-12-21 · P0-A / H06b [B02 线上实证](intelligence/2026-12-21/journey-live.md)。设计、开发和生产部署完成，线上三项核心功能通过，完整回归未通过。两入口 Quikr 意图均 200，10 类新增日志读回，模拟 105 分换券余 5。Shopify 回调已修正，真实 Shop 登录、刷新及断开通过。下一步核对商品返回、退出后跳页、独立邮箱验证码及此前扩大回归。 生产合并迁移版本不同，勿重复执行。

- 2026-12-21 · F06 服务器接续完成。hub-shopify-1221-2029 已上线，Onboarding 01 的 Connect Shopify 可用，当前入口要求先在 Shopify 店铺安装 Hommio Brand Hub。37 项专项、四档 Chrome 复测通过。真实店铺授权和解绑未执行，生产数据未改。具体范围、前版恢复入口及耗时见 feature-change-log.md 同日 F06 发布记录。

- 2026-12-21 · F06 生产 832 专属应用配置已切换，后台和定时同步均核实指向原店。仅改变 832 的单店入口分配，未复制 826 授权、卡或历史商品，真实连接须核实回调。见 feature-change-log.md 同日 F06 分配记录。

- 2026-12-21 · F06 832 授权结果补验。生产库读回 Onboarding 01 店铺为 Hommio，active，店铺 ID 已保存，9 张卡和 10 件商品。826 未连接，3000 张卡和 10 件商品仍在。现网运行配置仍按工作区 832 分配原店专属应用，未分配工作区走通用应用的 Admin 首页。主动解绑仅释放店铺归属。跨工作区自动选择应用仍未实现。本次仅核查，未再次解绑。

### 2026-12-21 · F06/D19 域名同步已部署

Brand Hub 18518，hommio-hub-domains-1221-2154。后续部署只在品牌服务一个实例保留 node --import ./dist/workers/storefront-sync.js。前版 18517 和 /etc/caddy/Caddyfile.before-hub-domains-1221-2154 保留。数据库 20261221135930，回退见 hommio-schema。未改消费者部署和多店。测试和旧预览脚本的限制见 feature-change-log。832 保持现有连接、无主域名、无队列，用户自行断开并重新授权验证自动补齐，验证前不要手动刷新或回填。线上重新绑定与 24 小时周期仍待实证。

### 2026-12-21 · F14 / D05 / P1-OPS

Brand Hub 生产 18519 hommio-hub-banners-1221-2202，前版 hommio-hub-domains-1221-2154 已暂停以避免重复轮询。回退先恢复 18518，核验后再恢复 /etc/caddy/Caddyfile.before-hub-banners-1221-2202 并停止 18519。保留三个前端文件的版本及现有域名任务。批次英文来自 613a50a，取消 Banner 预读的本地差异尚未提交。现网脚本已校验，真实账号未执行导入，不改 832。

### 2026-12-21 · F04 Community 自助协议
品牌管理员勾选 Agreement + Agree and activate，双渠道品牌级首开与凭证同事务。无需邮件或人工审批。历史开通不补签。协议 v1.0、商业使用前提、操作入口、SHA-256 发布配置、Chrome 5 项与 Community 48 项本机实证见 [交接说明](community/operations.md)。候选迁移 20261221142500 仅 PGlite 验证。待确认主体、主合同、投诉渠道与许可。未改生产、未代签、未提交。只处理 F04，不改 Intelligence 或其他并行事项。
- F04 第一版服务方名称按用户要求为 HOMMIO。使用 docs/community/operations.md 中更新后的摘要，签署专项与浏览器测试已通过。现稿沿用主合同的通知及适用法条款。
- F04 · 4180 开发服务的 [本机协议体验](http://127.0.0.1:4180/preview/community-agreement) 使用本地演示品牌，不需要登录。Review agreement → 勾选 → Agree and activate → Community agreement → Reset preview。仅演示签署，不启用真实采集，不向业务接口发送请求。

### 2026-12-21 · hub-community-1221-2301
- 生产已应用 20261221150154 和 20261221150208，主服务 18520，日同步 hommio-shopify-catalog-832-833-1221。旧 18519 及旧同步服务已停留作回退。若回退保留真实签署和受众，避免运行两个同步任务。后续发版保留协议摘要和 SHOPIFY_SINGLE_STORE_ADDITIONAL_BRAND_IDS 配置。
- F14/R1 模板列表 503 已解除，832 DTC 读到候选，833 线上弹窗空状态正常。F04 线上预览协议成功，不代签，真实首签与再次读回待用户，首次加载未达 1 秒。见 community/operations.md。
- 832 保留现有绑定。833 有独立的 1 单、3 批、9 卡和 UTM，9 张线上可读。用户自行在 832 Disconnect，退出并切换 833 后重新授权同店即可。尚未进行真实解绑和换绑。不要搬运历史、代签协议或将密码存进 Git。

### 2026-12-21 · Onboarding 01–05 配置
主服务 hommio-hub-onboarding-01-05-1221（18521）与目录同步 hommio-shopify-catalog-01-05-1221 使用相同专属应用映射。保留 SHOPIFY_SINGLE_STORE_BRAND_ID=832 和 SHOPIFY_SINGLE_STORE_ADDITIONAL_BRAND_IDS=833,834,835,836。与上版同镜像，后续发布保留配置。各工作区均有 1 测试单、3 批、9 卡及 DTC UTM。只允许先断开原绑定后再由另一个账号授权同店。01 保持绑定，未代换绑。证据见 feature-change-log。

### 2026-12-21 · Brand Hub main 5d362d7
- 当前主服务 hommio-hub-main-5d362d7-1221，18522。旧 18521 hommio-hub-onboarding-01-05-1221 已停。必要时先启动旧实例并验证 /ready，核对后恢复 Caddyfile.before-hub-main-5d362d7-1221 对应路由再停新版。日同步、工作区 832–836、Community 自助协议、归因、店铺绑定保持不变。
- 02 线上只读验证复购清单、批次及详情、Community、Shopify 入口、优惠券和积分。首次并行访问超时，另一次独立请求 TLS 连接中断，逐页 Chrome 通过。冷启动性能未达标。未绑定账号未实际导入券或发积分。未执行可独立的数据库提供方限制，未含本地未提交的成员管理。

- 2026-12-22 · F04/R1 版本交接。补交已发布的自助协议、受众模板修复、Shopify 指定工作区配置和相应测试。01 测试账号已按用户要求重置测试签署与两渠道开通状态。未重新发布服务，未执行新迁移。

- 2026-12-22 · F10 / H06b Quikr 具体动作优先级本机修复。登记卡文字和最终语音新增确定性 `POST /quikr?view=actions`，命中直接显示品牌 `link:` 结果，未命中继续原分类。后端 73/73，消费者 Quikr Node 133/133，两仓类型通过。浏览器自动审核超时，新增 Chrome 用例待实跑；未部署。后续获准发布时先 Brand Hub 后消费者，保留原搜索归因、原件与独立分析合同。[当前流程](intelligence/quikr-live-flow.md#2026-12-22--当前代码流程与技术)
- F10 合并复验。消费者端合并 886e0a8 后，后端 Quikr 73/73、消费者 Quikr 与预览 Node 135/135、两仓类型检查通过。Chrome 受控卡 4/4，文字命中九项订阅及品牌自定义动作时直接显示对应链接且不调用意图模型，未命中回退通用入口，最终语音取消命中后停留在 Quikr。生产待验。

### 2026-12-22 · main bec588e / 8deeed8 双端上线
- 活动 Caddy：brandhub.hommio.ai 18531（hommio-hub-main-bec588e-1222）；tapnext 登记卡 API 18532（hommio-card-main-bec588e-1222）、统一消费者 Web 18533（hommio-tapnext-main-8deeed8-1222，含 /for-you-preview.html）。Quikr 公共意图及模拟、Shopify 回调路由保留。Brand Hub 前版 18530 已停止；消费者前版 18472 / 18511 保留。回退先启动并验旧 18530，再比对 /etc/caddy/Caddyfile.before-main-bec588e-8deeed8-1222，仅还原相关路由，停止新 Brand Hub 周期任务。生产两迁移已生效，保留历史，不直接回退库表。
- 两端 main 构建及生产候选实卡 10 个读回、HTTPS 50 个资源校验、公网 Chrome Community 与钱包通过。新 SQL 生产版本见 schema；公网冷开超过一秒，真实品牌规则保存及新券领取待验。

### 2026-12-22 · EC2 Brand Hub 与登记卡 API 更新至 main 59b695b
- 正式 Brand Hub hommio-hub-main-59b695b-1222（18534），登记卡 API hommio-card-main-59b695b-1222（18535）。沿用原容器启动命令、环境及 Klaviyo 修补。tapnext 静态仍为 8deeed8（18533），其他专用路由保持。文件校验单 /srv/hommio-releases/hub-main-59b695b-1222/manifest.sha256。两服务均 healthy，公网 Chrome 实操见 feature-change-log。同轮未执行数据库迁移。
- 回退依据 /etc/caddy/Caddyfile.before-main-59b695b-1222。旧后台 hommio-hub-main-bec588e-1222 已停，原登记卡 API 18532 保留运行。回退时先确认旧登记卡就绪并协调新旧后台周期任务，启动旧后台验 18531，按备份仅还原相应两条路由，校验、重载并复核 HTTPS。根盘剩 4.3G。两项既有 Amazon VM 用例缺 AbortSignal，真实 DTC 商品加载成功。

### 2026-12-22 · VOLTERRA 正式站反馈复验
- EC2 Brand Hub 为 hommio-hub-feedback-1222-r2（18540），登记卡 API 为 hommio-card-feedback-1222-r1（18537），消费者为 hommio-tapnext-feedback-1222-r1（18538）。分别基于 59b695b、d4c9b96 加本地未提交改动，未推 Git。未迁移库。后台 r2 仅改等待状态和分群回读，原周期任务单实例。生产健康、校验值、Chrome 操作、时间见 feature-change-log.md 当日“正式站反馈复验与双端发布”。
- 实测旧入口、同店 Toki 每月四次 15 分只读匹配、Klaviyo 8 项授权和手动同步 17 分群、四条英文商品链接、商品占位图、三档游客权益、预览 Quikr 新标签和卡家庭。保留自定义图、邀请 Member、纽约运营日界、订单真实零金额。未映射活动仍不允许按名称认领。公网冷开与权益切换未达 1 秒，后续需核查首文档、脚本和钱包请求。根盘占用 92%，余 4.2G。
- 回退参考 /etc/caddy/Caddyfile.before-feedback-1222-r2（前一版后台 18536）和 .before-feedback-1222-r1（整批之前 18534/18535/18533）。旧后台已停。回退应先检查当前生效路由与备份差异，使用无周期任务的预检实例承接切换，协调后台单实例，验就绪后仅恢复对应上游，验证 Caddy 再重载并复测 HTTPS。两台临时预检容器已移除。

### 2026-12-22 · 双端首屏提速已发布
- 当前 EC2 hommio-hub-fast-1222-r1 18541、hommio-card-fast-1222-r1 18542、hommio-tapnext-fast-1222-r2 18545。应用目录在 /srv/hommio-releases。后台公共资源分组并版本化，消费者首页与钱包提早读取、快速切换共用在途钱包请求。保留独立入口、鉴权和失效，未迁移数据库或推送 Git。实卡点击权益三轮 814–847 ms，冷开仍超过 1 秒，公网首份 HTML 1116–2358 ms，需进一步核对接入网络和边缘静态分发。测试、计时见 feature-change-log.md。
- /etc/caddy/Caddyfile.before-fast-1222-r2 为仅静态回退（18543），Caddyfile.before-fast-1222-r1 对应整批之前的 18540、18537、18538。先校验当前配置差异，只改有关上游，若涉及后台保持任务单实例，确认旧实例健康后重载并验 HTTPS。原后台已停，候选已移除。

- 2026-12-22 18:54 · Shopify Customer Account API 加入 DTC Setup，本地未发布。按 20261222190000_hommio_customer_signin.sql → 登记卡 API → Brand Hub 的顺序发布。先核对两个服务的 HOMMIO_CONSUMER_ORIGIN 为相同的 HTTPS 来源，确认 Shopify 允许对应 /api/consumer/shopify/callback。原有凭据保留，未验证不计完成，管理员从 Setup 进入第二步完成真实测试。消费者静态站无需更换。121 项相关测试、类型、构建和专项浏览器通过，真实 Shopify 以及生产时延未验。详见 feature-change-log。

### 2026-12-22 · Shopify Customer Account API + Toki 回调刷新已发布

- EC2 活动后台 hommio-hub-signin-1222-r2（18551），登记卡及正式 Shopify 回调 hommio-card-signin-1222-r1（18547），消费者 Web 保留当前 hommio-tapnext-main-886e0a8-1222（18546）。媒体仍走 18490，模拟仍走 18513。SHA256 清单位于 /srv/hommio-releases/hub-signin-1222-r{1,2}。无 Git 提交。生产迁移 20261222110117 对应本机 20261222190000_hommio_customer_signin.sql，已生效，不要重复执行。
- 真实 VOLTERRA 834 绑定 Shopify 与 Toki，Setup 8/10 缺 Customer Account 配置、Klaviyo。生产两处入口均实点，实卡验证未配置提示，成功返回地址真实读取 Toki Connected，无需手动刷新。未轮换第三方授权，真实客户登录和重新授权须有对应配置，未做。详见功能变更记录。
- 仅后台顶部按钮回退参考 /etc/caddy/Caddyfile.before-signin-1222-r2（18549），整批回退参考 .before-signin-1222-r1（18541、18542、普通回调 18490）。先核对活动路由差异，保留其余上游，协调后台单实例任务，启动并检查旧实例再切换。保留兼容性新增列，回退卡 API 时先排空测试中的登录回调。

### 2026-12-22 19:14 · 拉取两仓 main 并发布 Quikr 具体动作优先

- 后台 db10bb3 加原本地未提交的 Shopify、Toki 等修复，消费站 0fa68c5，均已与发布时远程最新提交核对。正式服务 hommio-hub-quikr-1222-r1（18554）、hommio-card-quikr-1222-r1（18552）、hommio-tapnext-quikr-1222-r1（18555）。发布清单 /srv/hommio-releases/hub-db10bb3-1222-r1/manifest.sha256 和 /srv/hommio-releases/tapnext-0fa68c5-1222-r1.manifest.sha256。无新数据库迁移、无提交推送。
- 834 测试卡已实测品牌动作搜索、跳转、搜索与点击关联。功能记录见 feature-change-log.md。保留 Shopify 未配置与 Toki 自动刷新。回退参考 /etc/caddy/Caddyfile.before-quikr-1222-r1 的 18551、18547、18546。旧后台已停，协调周期任务单实例，再核对差异、启动并确认旧服务就绪后只还原三处上游。保留其他服务和此前登录迁移。

### 2026-12-22 · Coupon 9621b6f 已上线

- main 仅提交本次优惠券增量。EC2 沿用前版已上线的登录、Toki 等改动，部署清单 /srv/hommio-releases/hub-coupon-9621b6f-1222-r1/manifest.sha256。后台 hommio-hub-coupon-9621b6f（18558），登记卡 API hommio-card-coupon-9621b6f（18556），消费者 Web 仍为 18555。生产迁移 20261222124555、20261222124557 已生效，无需重复执行。
- 应用回退参考 /etc/caddy/Caddyfile.before-coupon-9621b6f。先核对路由差异和已配置的问卷奖励，确保后台定时任务单实例，按需用无任务过渡服务，启动并验旧后台 hommio-hub-quikr-1222-r1（18554），复核旧卡 API hommio-card-quikr-1222-r1（18552），仅回切对应上游。保留数据库和历史领取数据，旧页面的 campaign 保存请求仍会被拒绝。

### 2026-12-22 21:32 · Community 双端上线

- 后台 main c07e371、消费者 main e50d7ba。EC2 /srv/hommio-releases/community-c07e371-e50d7ba 的 manifest.sha256 与 web.sha256 记录本次增量和静态站，保留之前已上线的登录、Toki、Coupon 等差异。后台 hommio-hub-community-c07e371（18562），卡 API hommio-card-community-c07e371（18560），静态 hommio-tapnext-community-e50d7ba（18563）。无需迁移，云任务仍为每天北京时间 09:00。VOLTERRA 现为 0 帖，下轮按美东业务日去重，实卡月报待非空核验。
- 回退参考 /etc/caddy/Caddyfile.before-community-c07e371-e50d7ba。核对活动配置差异，旧后台 hommio-hub-coupon-9621b6f（18558）已停，使用无任务过渡并确保周期任务单实例。复核旧卡服务 hommio-card-coupon-9621b6f（18556）和静态站 hommio-tapnext-quikr-1222-r1（18555）后只回切相关上游。

### 2026-12-23 · 反馈 01–05 已发布
Brand Hub 为 hommio-hub-feedback-0105-1223（18566），基于线上 c07e371 叠加 16 件增量，见 /srv/hommio-releases/hub-feedback-0105-1223/manifest.sha256。生产迁移 20261223013406，未回填。未发布 f628959 共享受众，未改 18560 卡接口、18564 消费者。无新 Git 提交。回退参考 /etc/caddy/Caddyfile.before-feedback-0105-1223，仅恢复品牌路由。用无任务过渡，确保定时任务单实例，再启动核验已停止的 hommio-hub-community-c07e371（18562），保留兼容新增列。

### 2026-12-23 · D07 / H06b 实卡阅读、清单反馈与 Analytics
仅发布本次四项。后台 18571（唯一任务进程）、消费者 18569、卡 API 18572（R2 追加并行会员核验），迁移 20261223061000。发布与校验记录在 /srv/hommio-releases/recipe-rewards-1223-r1、同前缀 r2。回退单独 R2 可参照 /etc/caddy/Caddyfile.before-recipe-1223-r2，整次参照 r1，先核对现有线上差异，保留其他发布并确保任务单实例。无 Git 提交。
四项限定发布完成，真实会员验收未通过全流程。前台连续五秒，只有会员核验及规则同步通过才提示积分。836 月报原有 125 分、Citrus 一批加入，浏览采集未开启，浏览及阅读率不可用。下一步用有额度的匹配会员核对 +20、+10、钱包、Content Completion 与同期间报表。未改采集授权和发奖限制。

### 2026-12-23 · More、食谱和统计反馈增量已上线
生产基线 main-39186a8-d62e029-1223。新目录 /srv/hommio-releases/feedback-tracking-1223-r1，含 manifest.sha256、delta.sha256、web.sha256 及受限原函数备份。后台 18585（单实例任务），卡 API 18582，Web 18583。过渡后台 18584 已停。保留 Quikr 18581。未提交 Git。生产迁移 20261223061342 对应本机 20261223093000_hommio_click_timing.sql，旧版兼容。
回退参考 /etc/caddy/Caddyfile.before-feedback-tracking-1223-r1，先核对现行差异，仅还原相关三条路由。用无任务过渡，停当前任务再启旧后台 18580，验证旧卡 18577 和 Web 18578，校验并重载 Caddy。保留兼容迁移。
**2026-12-23 上线补记 · F07 / F03 / H06a / H06b**　反馈增量已发布至生产。登录 VOLTERRA 实测 More 切换为四件候选后放弃，仍为 Home page 的 Citrus Orbit 单品。新食谱 251 / 250 保留全文、提示超一字并阻止保存和发布，已丢弃。Analytics 显示 Partial data、CTR — 和 View tracking settings。Tracking 前三项 Active，食谱两项 Inactive，显示缺少授权及联系支持。未写品牌内容、未开通采集、未回填数据。线上未完成首屏 1 秒计时和授权后真实事件全链路验收。

2026-12-23 · 反馈版本归档。消费者 fe564e9，后台基于 e063719 提交此次反馈增量。现网基线 39186a8 与反馈增量的 19 个文件逐件校验一致，消费者资产校验通过。e063719 的独立 Community 变更未纳入此次上线。未重复迁移。

### 2026-12-23 · D02 / F05 双端品牌名称统一

- 本机品牌名称字段 `hommio_brand_setting.brand_name`，账号昵称归 `customer.nickname`。新迁移 `20261223081100`、`20261223081200`、`20261223081300`、`20261223081400` 按序应用。两端应用待发布。未配置时通用 Brand；旧签署凭证、旧磁贴及历史发布数据保留。共享工作区、授权、新预览、历史 FC 以及 Amazon 设置读当前品牌名。
- 本机隔离库、后台定向测试、Chrome 受控界面和消费者注册卡五栏目通过；具体命令和耗时见 feature-change-log。生产尚未应用迁移或部署。下一步获准发布后用同一 QA 品牌在两渠道核对真实改名与账号昵称，复测真实业务字段速度并验证另一工作区隔离。
- 2026-12-23 UTC 08:09 · 双端名称四条迁移已在 fridgechannel 成功执行；生产迁移版本依次为 20261223080935、20261223080946、20261223080949、20261223080952。9/9 已存名称及 12/12 DTC/Amazon 真卡只读匹配，未设置时通用名称。应用尚待上线；未回填名称，仅进行 DDL 和只读验收。

### 2026-12-23 · Nina 批注四项（本机）
后台 c414029 及消费者 774fae1 之上有未提交修改。Rewards 复用登录后首读、Community 按 Brand identity 签署、Shopify 管理员测试成功回显、Survey 默认立即并可排期。Toki 发分和开卡计数不在本轮。两仓类型及定向测试通过，扩大 Survey 回归存在原版失败，详见同日 feature-change-log。生产仍为前次 Tracking 移除版本。后续发布需纳入数据库迁移 20261223100200 和 20261223100100，再验证新签名、真实登录与问卷发布。

### 2026-12-23 · F10 / F13 · Toki 奖励页自动填充上线
应用 40e5316，生产迁移 20261223085605 对应仓库 20261223103000，勿重复应用。当前正式 Brand Hub 为 hommio-hub-toki-40e5316（18627），过渡 18626 与前版 hommio-hub-nina-bbda481（18613）已停。/srv/hommio-releases/toki-rewards-40e5316 保留前版校验、delta.sha256 和 Caddyfile.before。回退仅切仍属本次的 Brand Hub 路由，沿用无任务过渡避免同时运行两套定时任务。登记卡 API、消费者端均未改变。按用户选择仅模拟 Toki 授权，真实公开店铺和线上资源通过隔离联验，844 保持原状。

2026-12-23 · F13 / P1-SYNC 多品牌权限。线上 18627 使用旧模块 bb867a25，844 新授权五项。恢复普通品牌八项申请并纳入最新 main；旧授权经商家重新同意后更新。

### 2026-12-23 · Shopify 连接后补齐 Quikr 部署交接
d15ed0e 已上线，生产迁移 20261223092252 对应仓库 20261223090728。发布材料保留于 /srv/hommio-releases/shopify-quikr-d15ed0e。原 18627、过渡 18628 已停。本轮正式 18629 后由 a8ced53 的 18630 接管，实查 9 个文件一致。回退须以最新路由为准，保留后续发布和兼容迁移。844 未重绑，发布前后核对一致。

### 2026-12-23 · 消费者操作反馈生产交接

Brand Hub 43a8fc8 与消费者 d0bc5fd 已上线。后台 18651、卡 API 18648、消费者网页 18649 正式接流量；奖励对账进程使用同一后台版本。服务器发布材料与前版路由在 /srv/hommio-releases/shopper-43a8fc8-d0bc5fd。45 项服务测试和 845 真实磁贴只读浏览器验收通过，本次未迁移数据库。详见功能变更记录的「消费者操作反馈双端上线」。
