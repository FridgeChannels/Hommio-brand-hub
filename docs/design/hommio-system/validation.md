# DS01 · 验收报告

2026-12-03 · 主目录，`npm run dev` 的 4180 正式入口。独立预览使用源 HTML 或浏览器响应夹具，4178 与 8082 未监听。仓库未新增依赖、库表或提交。

| Item | Status | Evidence |
|---|---|---|
| Design Tokens | Completed | `tokens.css` 被正式、登录与预览加载，12 份 CSS 成功解析，无未解析的必需 token |
| Component Library | Completed | 复用 Hub 的按钮、链接、页头、空态、徽标、反馈、dialog 和 drawer。业务 CSS 复用基础值 |
| Button States | Completed | 对比度、禁用、busy、提交失败、同尺寸重试、键盘操作实测 |
| Input States | Completed | 既有原生 label、select/search/radio/checkbox、组合取色。错误、聚焦、只读流程经过受控验证 |
| Navigation | Completed | 侧栏、面包屑、渠道、当前页、发布标签、窄窗口焦点和原网址回跳 |
| Feedback States | Completed | 样例和受控正式走查保存、加载、失败、空结果、重试。未新增后台写入行为 |
| Responsive Design | Completed | Chromium 1440／1280／1024／768／390／360px，240 次正式路由、渠道与宽度组合及 6 次登录入口，及 200% 字号 |
| Accessibility | Pending | 已检查键盘、焦点、局部滚表、AX 名称、两套区域主题的 42 组对比度配对、触控目标和减弱动效。未做完整屏幕朗读器实操或 WCAG 2.2 AA 全站符合性声明 |
| Page Migration | Pending | 原有 V1.1 页面及登录已切换公共层。并行新增的 Recipes 编辑器待合并验收，预览资料页授权后的内容待验 |
| Build & Tests | Failed | 设计系统初验通过构建、类型和 75 项相关单测。当前工作目录的并行 Recipes 改动阻塞构建，DS01 Chromium 6/8，全量 Vitest 671/677。 |

## 一秒业务字段

直达列从文档导航起计。切换列从实际点击目标入口起计。自动化使用两帧后字段可见，应用内浏览器真实操作使用导航或点击到发现字段的墙钟上界。— 表示本次对应环境没有切换入口或未测量该项。测试用的样例和受控数据按以下环境标明。

### 真实 QA，4180 Chromium 应用内浏览器约 1194px

| 渠道和页面 | 可见字段 | 直达（ms） | 切换（ms） |
|---|---|---:|---:|
| DTC Orders | 首条购买数量 1,000 | 477 | 430 |
| DTC Batches | 首箱编号 | 476 | 702 |
| DTC Campaigns | QA 活动名称 | 584 | 813 |
| DTC Products | Chocolate Sea Salt | 381 | 734 |
| Amazon Products | Chocolate Sea Salt，详情打开及关闭 | 596 | 737 |
| DTC Shopping List | Blueberry overnight oats | 379 | 965 |
| DTC Survey | 首份 QA 问卷 | 367 | 490 |
| DTC Coupons | 首条 QA 券名 | 479 | 97 |
| DTC Quikr | 已保存的订单跟踪链接 | 440 | 497 |
| DTC Points | 首个已加载动作积分字段 | 391 | 800 |
| DTC Community Library | 首条已保存帖子 | 374、515 | 102 |
| DTC Community Preview | 首帖 | 504。一次重载上界 1,070 | 84 |

真实 Community 另走通侧栏 → Discovery → Library → 原帖抽屉 → Preview。Amazon 目录的真实商品可见，卖家目录显示当前没有记录。Membership 显示原有 Deep loyalty required 和样例标识，可连接状态与真实等级未取得。真实 Community Preview 冷开波动继续待验，不能据单次 504ms 判定稳定。其余真实尚未计时的子页与第三方有授权或非空的分支仍待验。

### 受控正式 API，4180 Chromium

| 页面 | 可见字段 | 直达（ms） | 切换（ms） |
|---|---|---:|---:|
| Analytics，1161／390px | DTC、Amazon Active Household | 123–146 | 95–149 |
| Community Amazon Discovery，1161／390px | 已保存店铺链接 | 94–113 | 48–49 |
| Community Amazon Library／Preview | 首条评价 | 66–75 | 32 |
| Community DTC Library | 首帖 | 77 | 32 |
| Community DTC Discovery，1194／390px | 展开后已保存同步值 | 91–105 | 65 |
| Account，1161／390px | 保存邮箱 | 65–81 | 31–45 |
| Survey Amazon，1161／390px | 首份正式格式问卷名称 | 90–95 | 43–48 |
| Integrations，1194／390px | Shopify 连接状态 | 102–103 | 48 |
| Integrations 服务详情，1280／390px | Shopify 店铺，Amazon 配置状态 | 98–176 | 44–65 |
| Tracking，1280／390px | Shopify UTM，Amazon Attribution tag | 111–207 | 88–114 |
| Segment coupons，1280／390px | 保存的 All shoppers 配置 | 99 | 31–32 |
| Shopping List，1280／390px | 各渠道菜谱名称 | 65 | 48–65 |
| Amazon Coupons，390px | 首条优惠夹具 | 254 | — |
| Amazon Products，390px | Amazon 目录商品 | — | 444 |

登录在 360px 通过受控拒绝和成功回跳，错误可朗读、可重试，焦点与按钮尺寸保持。测试未改动真实积分、活动、菜谱、问卷或服务授权。

### 独立 HTML 预览样例，Chromium 六个宽度

| 页面 | 可见字段 | 直达（ms） | 切换（ms） |
|---|---|---:|---:|
| Orders | 2,400 数量 | 75–93 | 30–43 |
| Batches | BATCH-1048-01 | 55–78 | 30–44 |
| Campaigns | Morning ritual | 46–64 | 30–44 |
| Products | Daybreak blend | 63–64 | 30–32 |
| Quikr | 已配置产品链接 | 46–63 | 31–32 |
| Coupons | Morning ritual · 10% off | 46–64 | 31–32 |
| Segment coupons | New subscribers | 46–62 | —，此预览入口无跳转，正式入口已测 |
| Points | 已保存动作分值 | 47–63 | 30–32 |
| Brand identity | 已保存品牌名称 | 62–65 | 31–111 |
| Setup Status | 商品同步为 Sample data | 45–136 | 32–37 |

现有样例操作补测包括订单详情的数量和履约状态、批次配置入口、Campaign 向导、Preview & publish 标签切换、Amazon 六项 Community 检查、问卷创建和历史记录、Quikr 4/4、积分编辑/重试、色板和深链接。使用应用内浏览器查看真实 Community 和 Amazon 商品抽屉，核对对齐、文字与状态差异。页面聚焦使用原生 DOM，表格键盘测试从跳过导航进入能滚动的命名区域，外层保持 390px。360／390px 是电脑 Chromium 窄窗口测试。

## 命令及失败

- 设计系统初验 `npm run build`、`npm run typecheck` 通过。最终重跑在并行新增 Recipes 代码 `src/api/admin-recipes.ts:106` 的 Supabase 类型推断错误 TS2339 结束。`git diff --check` 通过，设计系统的 12 份 CSS 与原有 27 个 JS/模块成功解析。
- `node --test docs/design/brand-hub-v1.1/design-system.check.cjs` 初验原有页面 7/7，新增 Tracking 与共享对比度定向复测 2/2。当前重跑 6/8，新增 Recipes 编辑器引用已接入壳，但脚本在该次验证未上盘，Recipes 正式布局和菜谱读取两项待复验。其他键盘、登录、样例首字段、200% 字号及 Tracking 测试通过。
- `npx vitest run tests/dashboard/{brand-workspace-entry,dashboard-build,page-first-data,admin-recipes,admin-orders-batches,admin-products,live-points,live-analytics,live-community,integration-status,settings-provider-config}.test.ts` 75/75。
- `npm test` 初验 667/672。五项失败为 API key 开发环境预期、券码查询 mock 缺 `hasSecret`、历史 Campaign 保存 RPC 名、旧 coupon catalog 源码断言和 Reorder Survey 快照完成判定。最终运行 671/677，另外一项为并行新增 Recipes 测试未找到 `recipe-editor.js`。
- `npm run lint` 无脚本。语法、CSS 和 whitespace 检查范围见上。
- 既有 `live-tracking.check.cjs` 未提供现行 Integrations 已连接状态，原测试等待 Shopify settings 超时。补充连接响应后复现 390px Amazon 跟踪字段低于首屏，将两列事实区的最小宽度改为 9rem 后原用例通过，并在 DS01 保留对应回归测试。Amazon 资源旧用例先因入口设置失败，按自带 `HUB_RESOURCE_FIXTURES=1` 重跑后通过。
- 批量发布旧用例仍断言预览记录包含 `v/history`，打开、返回、确认和保存后读取已执行，旧字段断言失败。当前 `publishedBatch` 与 Git HEAD 的业务实现相同。另有 2 项旧 Campaign 用例等待历史样例 Banner，1 项需要独立消费者应用的 Use Coupons iframe 内容，相关先决条件本轮未闭环。未改动这些断言。

## 改动文件

- 新建 `docs/design/hommio-system/` 的审计、15 份规范、生成器原稿和本报告，实施顺序见 `docs/plans/2026-12-03-hommio-design-system.md`。
- 新建 `brand-hub-v1.1/tokens.css`、`design-system.check.cjs`。共享实现更新 `hub.css`、`hub.js`、`index.html`、`serve.mjs`，升级 Button/Field/Toast/Notice/Spinner、可命名滚表、移动侧栏和原生弹层。现有业务组件继续调用同一 Hub，基础表现由共享样式提供。
- 业务接入涉及 `community.css/js`、`community-amazon.js`、`insights.css`、`resources.css/js`、`resource-operations.js`、`amazon-resources.js`、`magnets.css/js`、`operations.css/js`、`coupon-parity.css`、`identity-colors.css`、`points.css/js`、`settings-native.js`。登录与资料入口涉及 `login.css`、`src/dashboard/login.html`、`src/dashboard/components/login.jsx`、`protein-series.css/mjs`。
- 开发清单、本版范围和功能变更记录已登记。原有 V1.1 页面均已接入基础层。并行新增 Recipes 路由待合并实测。历史 React 入口当前由服务端重定向。消费者应用由它自己的仓库提供。蛋白棒授权后资料、尚未覆盖的真实分支和完整屏幕朗读器验收仍待补。

## DS02 · 对象操作菜单（2026-12-03）

| 项目 | 结果 |
|---|---|
| 公共组件与页面 | `hub.js`、`hub.css` 加入 `Hub.actionMenu`。Campaigns、Batches 用 `magnets.js`，Survey、Membership 用 `resources.js`、`resources.css`，Recipes 用 `recipe-editor.js`、`recipe-editor.css`，优惠券和 Amazon 目录用 `coupon-parity.js`、`amazon-resources.js`，集成和品牌外观用 `insights.js`、`insights.css` |
| 行为与布局 | Campaign 的三个命令、确认及取消、键盘焦点与关闭，表格外的浮层、问卷状态与结果、菜谱编辑与上传、Shopify 优惠券同步及保存、Amazon 优惠及目录写入、集成权限、Logo 取色和批次 SN 回归均经过浏览器操作。菜谱回归覆盖 760、1024、1280、1920px，独立操作菜单使用 809px，问卷和集成也覆盖 390px 窄窗口 |
| 构建与回归 | `npm run typecheck`、`npm run build`、`git diff --check`、修改脚本的 `node --check` 和菜谱 Vitest 3 项通过。浏览器回归覆盖独立 Actions 3 项、问卷 23 项、设置与连接 5 项、Amazon 资源 1 项、菜谱编辑 1 项、Logo 1 项及批次 3 项。已报告的批次版本回归仍失败，详见下文 |
| 待验 | MOSH QA 的 DTC 集成卡片为未连接，会员映射为未连接，已连接卡和真实会员层级的数据场景待验。写入和断开使用受控数据 |

4180 已登录 DTC 浏览器实操。单位为 ms，记录到目标字段在页面可见时的墙钟上界。Campaign 的 End 仅打开确认并取消。问卷打开结果页，批次打开 SN，菜谱从菜单进入编辑，Logo 两项命令可见。

| 页面 | 可见字段 | 直达 | 切换 |
|---|---|---:|---:|
| Campaign 详情 | Basic information 内的活动名 | 999 | 66（列表） |
| Batches | 首条批次编号 | 489 | 67（侧栏） |
| Survey | 已保存的问卷名 | 377 | 49（侧栏） |
| Coupons | QA pantry 券名 | 380 | 53（侧栏） |
| Recipes | 已保存的菜谱名 | 805 | 472（侧栏） |
| Recipes 编辑 | 已保存的菜谱名 | 381 | 463（列表菜单） |
| Brand identity | 已保存的品牌名 | 711（复测，首轮 1005） | 671（侧栏） |

受控浏览器环境里，Campaign 详情保存名称直达／列表 123／44 ms。Amazon 优惠首条券名直达 149 ms，目录商品名侧栏 428 ms。Recipes 列表名称直达／侧栏 364／61 ms，编辑值直达／列表 142／64 ms。集成设置页 Shopify 店铺及 Amazon 配置状态直达／卡片分别为 350／152 ms 和 127／81 ms（1280px）。已连接集成与会员映射的真实业务读数留待对应品牌配置。

原型 `magnets-parity.check.cjs` 批量发布用例走通菜单、确认和批次写入，随后在旧断言 `published.v === 3` 失败。以原直出按钮渲染重跑，同一断言仍失败。现行 `publishedBatch` 写入发布状态和值，未生成测试所读的版本历史。

## Campaign Review · Banner page（2026-12-03）

4180 已登录 DTC 的真实活动「MOSH QA 824 · Banner B 8656277」显示商品 **Peanut Butter Cup** 并指向商品页。目标链接可见的计时上界为直达 810 ms、列表点击 481 ms。809px 受控浏览器的已保存活动页链接直达和列表点击分别为 124／81 ms。四项 Campaign 浏览器回归与四项 Campaign 读取接口测试通过。Amazon 商品页和商品不可用状态通过受控浏览器数据验收。

## Campaigns · Banner position（2026-12-03）

4180 真实 DTC 首条活动名称和 By card 状态可见上界直达 387 ms、侧栏 67 ms。Ended 筛选下，原截图 #97 的活动显示 —。现有 SN 预览显示 #1 到 #5，与同一真实测试卡的正式首页接口返回顺序一致。809px 的六条 Banner 夹具验证编号、前五和历史状态。Amazon 和 DTC 独立样例验证列表。相关 Chromium 回归 6 项、Vitest 19 项、类型检查和构建通过。

## 原生下拉箭头间距（2026-12-03）

4180 已登录 DTC 的 Campaigns 状态筛选、顶栏渠道和 Recipes 排序均使用 12px 箭头右侧留白。真实 Campaigns 首条活动名直达／侧栏为 359／69 ms。用键盘筛选 Ended，已结束活动出现，Active 活动从列表隐藏。Chromium 专项覆盖 809、1280、1440px 的边距和布局，以及焦点、筛选、高对比度原生箭头与 Recipes 排序。基础响应式、键盘导航、缩放、活动和菜谱回归通过。

## Recipes · 真实消费者手机预览（2026-12-03）

4180 品牌后台的 Consumer Preview 使用现有 5173 消费者项目的 CardShopping 食谱详情和 Brand identity 共用的 9:16 手机容器。已登录 DTC 的实际 Raspberry yogurt bowl 列表点击到真实食谱名可见 530 ms。未保存标题从编辑器点击到真实手机页显示 505 ms。关闭并丢弃编辑后保留原菜谱名。浏览器编辑器回归使用真实消费者路由和夹具数据，在 760、1024、1280、1920px 验证打开、关闭和当前编辑内容，验证已保存食谱的预览比例为 9:16。1280px 夹具的列表直达／侧栏为 178／48 ms，编辑直达／列表为 80／64 ms。9 项相关 Vitest、类型、构建及 diff 检查通过。

## Recipes · 编辑页内嵌预览同步（2026-12-03）

4180 新建页的内嵌区通过 5173 真实食谱页面显示初始标题，修改标题到消费者页面可见的操作上界为 351 ms。验证输入焦点保留，完成并关闭弹窗后继续编辑可再次同步。Chromium 编辑器回归包含 9:16 比例、名称、食材与步骤、两类预览并存，以及 760／1024／1280／1920px 桌面布局。1280px 夹具编辑直达／列表点击的已保存名称为 91／65 ms。7 项相关 Vitest 与类型检查通过。

### 页面级搜索进入标题栏（2026-12-03）

4180 已登录 MOSH QA，应用内桌面浏览器。测量从直达／点击至首条真实业务记录绘制。Amazon 的 Coupons、Survey、Recipes 本次只验空态，其非空真实分支待验。受控 Chromium 在 809px、1440px 两渠道验证七个列表的同排搜索、查找、焦点、无结果及内容横向滚动边界。

| 列表 | 计时字段 | DTC 直达／点击 ms | Amazon 直达／点击 ms |
|---|---|---:|---:|
| Orders | 首条订单号 | 516／761 | 384／83 |
| Batches | 首条批次号 | 384／90 | 477／95 |
| Campaigns | 首条活动名 | 581／432 | 584／495 |
| Products | 首条商品名 | 370／438 | 368／402 |
| Coupons | 首条券名 | 374／521 | 空目录 |
| Survey | 首条问卷名 | 378／484 | 空目录 |
| Recipes | 首条食谱名 | 414／407 | 空目录 |
