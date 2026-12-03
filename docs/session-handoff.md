# 新会话交接

## 2026-12-03 本机目录与服务约定

用户明确要求只使用 `/Users/ln/Documents/HommioBrandHub` 主目录，禁止自行创建额外worktree、clone或项目工作目录。当前本地只有4180，由同一个进程提供当前页面和完整后端；4178、8082已停止，HommioBrandHub-upstream已删除。主目录运行 `npm run dev` 即构建并启动统一服务；日志为 `/tmp/hommio-brand-hub-4180.log`。主目录.env及未提交修改保留；此约定取代此前upstream和双端口运行安排，下方其他机器路径作为历史记录。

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

- 不调用 Recharge，不保存 Recharge 邮件链接。
- 不让消费者写 `hommio_attribution_report`。
- 不猜测 Toki 的 GraphQL 字段。
- 不把 Campaign 写进 `magnet_brand_param`。
- 不扩展 `reorder` 的批次规则。
- 不抓社区内容，不保存授权邮件。

## 改完要留的证据

品牌仓库跑 `npm test` 和 `npm run typecheck`。消费者仓库按它的 README 跑 `npm run dev`，并对上的页面走一遍真实操作。改了 `hommio_` 表时，同一轮更新 `docs/hommio-schema.md`。
