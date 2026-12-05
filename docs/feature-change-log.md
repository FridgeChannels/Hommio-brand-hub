# 功能变更记录

## 2026-12-02 · 品牌后台去样例化的数据合同

- 同事随后推送 36d1386。原项目已快进到该提交，四份重叠文档保留双方记录。按实际 V1.1 预览重新核对菜单，独立 Chrome 离线打开 21 条路由。只读字典覆盖 75 张表、1 个视图、764 个字段。
- 产品确认：箱子用于圈人，覆盖仓内和已发卡的全量 Campaign 必须可选；不要求 SN 与 ASIN 绑定，不采用唯一胜者。Amazon 消费者只有四项且社区只读本品牌 Amazon 商品真实好评。购物搭配必须与渠道绑定。以上是对原型的规格修正，尚待相应业务界面和发布接口落实。

- 需求是以 GitHub main 的品牌操作为目录，核实正式磁贴的数据来源，逐项记录样例路径和需产品确认的冲突。
- 已获取指定 main，与工作区基准提交同为 912feb3。线上只读核对结构、受众维度和 824 首页计数，逐项比对本地尚未合入 main 的接口与迁移。结果见 [菜单合同](brand-hub-menu-contract.md) 和 [字段字典](brand-hub-field-dictionary.md)。本轮交付为合同核对。

## 2026-12-02 · MOSH 824 顾客登录与 Shopify 同步验收

- Shopify 登录后重新从正式 Brand Hub 生成测试店授权请求。新旧安装链接均被 Shopify 拒绝，开发后台当前组织的 Apps 列表为空。824 的商家授权仍为等待状态。
- 在 `hommio-integration-dev.myshopify.com` 安装官方 Headless 渠道并创建专用 storefront，验证公开 Web 客户端已启用 Read customer details。公开客户端 ID 已保存至 824。线上消费者回调返回 404，仍需配置 HTTPS 测试入口，随后才能走真实登录并回到同一 SN。
- 实际 QA 顾客已存在于测试店，现有 Klaviyo 账号按该顾客邮箱查无记录。测试店需要独立 Klaviyo 账号再进行原生同步验收。Brand Hub 顾客登录和连接配置 10 项回归通过。
- 线上消费者入口仍需部署回调。本次另建仅限该 SN 的临时 HTTPS 入口，Shopify 已保存回调和浏览器来源。Brand Hub 已通过正常配置接口启用 824 的顾客客户端。实卡券包经 HTTPS 打开后，Connect with Shopify 到达正确测试店并要求输入邮箱验证码。品牌后台应用仍无商家令牌。
- 首次实卡授权超过浏览器凭据和服务端尝试的 10 分钟有效期。用户完成 Shopify 验证码后，同浏览器从该卡重启授权，Shopify 复用已验证的顾客会话并成功跳回 `/p/MOSH-QA-2125139D866E6555/coupons?connect=success`。实卡显示 Connected on this browser，数据库有对应 824、SN、测试店和 Shopify 顾客 ID 的有效会话。
- 当前 Klaviyo 账户显示另一家店的网址。相同邮箱的 Klaviyo 档案创建和更新时间均早于此次登录，独立 QA 顾客仍未查询到。新测试店的原生同步须在独立 Klaviyo QA 账户上验收。

## 2026-12-02 · Shopify 商品展示与新店联测

- 收到 Chocolate Sea Salt 实卡截图反馈。旧组件限定商品图比例、购买按钮窄、下方有固定高度空白。实卡现显示官方商店的五张照片、完整包装、所选规格、价格和可展开的说明。320、390、586 像素宽均验证通过，Buy now 打开商家的 Shopify 结账，返回后保留磁贴入口。
- 独立 QA 品牌已登记新测试店并验证 Brand Hub 登录。商家授权和顾客登录各有自己的回调。Klaviyo 的插件授权、账号里的 Shopify 指标，以及品牌侧针对测试店的实际同步分别验收。

## 2026-12-02 · 浏览器六处标注

- 实卡券右侧为空，积分卡标志按 MOSH 名称硬编码；Quikr 缺少快捷入口，语音需要兼顾费用和准确性。用户要求展示真正的 Shopify 嵌入内容，并修正头像内的面板与登录流程。购买方式取代上一条变更中的自制商品预览。
- 新增回归最初复现了账号面板为未配置的品牌显示登录，以及登录回调没有回到券包并展示结果。后台分别提供旧 FC 和新版消费者回调，访客面板显示本机状态。实卡浏览器点头像后可继续以访客使用，已有 35 分和所领券保留。模拟店铺覆盖批准、取消、换设备和解绑。
- 按用户指出的品牌 5 只读核验，店铺连接状态为 active，Customer Account 客户端和密钥引用均存在。Shopify 的 OpenID 与 Customer Account 发现端点均实际返回 HTTP 402 和 Unavailable Shop；此品牌没有新版登记卡和箱子。原公开后台的新回调地址当前返回 404。真实邮箱授权尚未完成。
- 独立 QA 品牌 824 的积分卡使用已核验的公开 logo，测试券的购物入口是 MOSH 官网。公开店铺配置是 moshlife.myshopify.com，实卡五款商品在 Shopify 官方组件内显示真实图片与价格，五项导航与返回可用。Shopify 结账另开，测试只到打开结账页。品牌运营在 Products 设置公开店铺，在 Resources → Rewards 或 Brand Identity 管理钱包外观和地址。
- Quikr 复用品牌与渠道的服务链接，实卡显示五种意图，商品列表读取本卡的五款商品，券打开本卡钱包。三项服务打开品牌发布的地址。语音先生成可编辑草稿，消费者点发送才执行搜索。线上配置仅更新独立 QA 品牌；正式库新增了相应字段和读取函数。
- 本机 5173 连真实 QA 库测量。券包以 35 分和 Shop now 同时绘制为终点，首开 1701 / 1050 ms，从 For You 切回 1409 / 1115 ms。Quikr 以该品牌的 Find a bar 绘制为终点，首开 1048 / 748 / 788 ms，从券包切回 708 / 683 / 613 ms。券包和部分 Quikr 首开仍超过 1 秒。消费者和品牌后台构建通过，37 项相关后台测试通过；实机人声识别准确率仍待独立评估。

## 2026-12-02 · MOSH 券包、社区与购买入口

- 持卡人要求对齐原版的 My coupons、头像、积分门槛弹窗和社区商品卡。原先 Me 展示购物清单、活动和独立 Shopify 栏的决定由本条取代。券和收藏继续按注册卡共享，Shopify 身份只属于当前浏览器。

- 已在 fridgechannel 应用 20261202161000 和 20261202170000，核对迁移历史与仓库版本。仅独立 QA 品牌 824 配置 35 分、0/25/100 三档测试券、三种主题及对应商品和图片。
- 未登录的默认 5173 页面已通过实际操作领取欢迎券，返回券包显示可复制码、余额仍为 35。未达标弹窗显示 35 / 100 与还差 65 分。头像独立提供连接，QA 品牌尚未配置真实 Shopify 授权。测试码只用于 Hommio 验收。
- 两部新浏览器同卡验收社区，A 收藏后 B 可筛选到同帖和关联商品，B 取消后 A 恢复。首帖直达绘制分别为 760 和 669 毫秒，从 For You 切回均为 413 毫秒。MOSH 商品页和活动页声明禁止 iframe，站内商品详情保留底栏和返回，外部官方购买另开页面。

## 2026-12-02 · F04 / F10 默认 5173 的注册卡体验

- 用户实际打开 5173 时看不到最终体验。原先 5174 证明了接口与共享状态，未覆盖默认端口、原版页面视觉或线上注册。按这三项追加验收。
- 新验收用例先在 /?touchId=… 复现缺少原版海报区，再在 5173 的独立浏览器回归。已注册卡与原版共享 RecommendationSurface、底部导航、配色与商品横滑，清单、社区、Quikr 和 Me 的导航保留 SN。确定活动图与独立商品数据源后，4 个相关浏览器用例通过。
- 按用户确认在 fridgechannel 另外新建 MOSH QA 品牌、零金额测试订单、箱子和实体 SN。品牌 824 的测试行与已有码分开。产品与活动图片存入 product-images 的独立测试前缀，逐张核对文件摘要。QA 有 5 个商品、6 个海报、1 条社区测试内容和 Quikr 商品说明。
- 将这些线上测试行读回隔离 PostgreSQL，原样执行五份迁移、装箱确认和商品发布，断言活动和商品数量及图片地址均通过。默认 5173 使用目标库；迁移前新 SN 的线上读取为 503。真实 Shopify 登录需为独立测试品牌配置测试店授权。
- 已在 fridgechannel 主库的 SQL Editor 一次提交五份迁移。事务核验物理卡和隔离测试品牌后登记装箱与商品发布，提交前断言 MOSH-QA-2125139D866E6555 的 6 张活动海报与 5 个商品。5173 对应的首页接口返回 200。
- 在独立浏览器实测首页海报、商品图片和购买链接，两个标签页成功读写同一张卡的清单。验收条目已清理。社区读出 MOSH Test Kitchen，Quikr 搜索 Chocolate Sea Salt 返回实际商品链接，Me 以访客打开。重启本地 Brand Hub 后，首页显示已发布价格和购买按钮文案。未配置 Shopify 测试店时，Me 显示连接不可用，真实登录和结账仍待验证。

## 2026-12-02 · F04 / F10 手机连接与家庭清单

- 需求与基线　两仓库同步后，旧 FC 登录按 magnet_id 排他，新版按浏览器与 SN 独立登录，同卡共享清单。先在 development-list 和 this-version 定稿，保留旧 FC 业务记录。
- 先写双浏览器用例。实现前，注册卡页面找不到 Me；实现后，A 的邮箱仅 A 可见，B 可以读取共享清单、独立连接和退出。后端另测错误浏览器回调、重放、过期、换卡和 Amazon 入口。
- 改造旧入口时，新测试先复现旧 tap 查询会返回历史顾客号，以及旧登录链接仍指向 FC。对已登记并切换的卡，旧查询返回 409 和新入口，旧的登录及解绑链接都进入当前浏览器的 Me。这两项用例已转绿。
- 数据库与发布　增加正式装箱的预检与确认函数、设备会话、清单幂等修改、渠道独立商品列表和默认 Banner 发布。SQL 在隔离数据库验证了重复装箱、错品牌、清单修改冲突、活动命中、回落和表访问权限。Chrome 验证后台可调整商品顺序、配置默认 Banner、按批次发布带图片、跳转、颜色和优先级的活动。
- 本地联调　两份浏览器存储、真实 PostgreSQL 16、PostgREST 和两仓库实际消费代码。将 Oats 加入测试卡的清单会命中 Breakfast ideas；另一浏览器勾选后首页返回默认 Banner。商品列表独立，删除清单项、读取社区和 Me 访客态均已通过。首次开发服务器加载 1335 毫秒，另一轮新浏览器在服务器预热后为 503 毫秒，清单切换分别为 136 和 178 毫秒。这些数字来自本机开发构建。
- 回归　消费者端曾单轮通过 52 项浏览器测试；最后一轮有 3 项交互时序用例超时或断言失败，单独复跑 3 项均通过。另有 3 项券包单测通过。后台 536 项中 532 项通过，4 项在干净的 912feb3 也能复现，分别属于 API key、旧券核销、连接页和 Reorder Survey。两仓库构建和类型检查通过。正式数据库迁移、Shopify 测试店回调、真实订单清单及手机实机结账待验。

这里记录 HommioBrandHub 每次改动的原因、过程和验证结果，供下一位同事或 AI 接手时查阅。按日期和功能名追加条目，涉及开发清单中的功能时带上编号。每个关键步骤完成后，在当次条目下追加一行。

每条记录要让接手的人能回答三个问题：用户原先看到什么、改完应看到什么、用什么操作能验证。步骤中写明决定的原因和涉及的文件，验证时写明命令或操作、实际结果和待验项。后续决定取代旧决定时，另起条目引用旧记录，并说明新需求和理由。

## 2026-12-02 · 建立功能变更记录

- **需求**　用户要求每次改功能都逐步留痕，让同事和 AI 在修改前能查到当初的理由，避免误把已确认的行为改回去。
- **核对现状**　查看了仓库根目录的协作规则和现有日志。[构建记录](build-log.md) 记录特定版本的实现，[Workspace Setup 迁移日志](workspace-setup-migration-log.md) 记录单个模块的迁移。
- **建档**　从本次任务开始使用本文件记录关键动作。此前已存在的工作区改动保留其原有来源，不作为本次任务的功能变更记入。
- **接入协作规则**　在根目录的 [AGENTS.md](../AGENTS.md) 增加“功能变更留痕”。后来接手的人从这里进入记录，修改前查旧决定，工作中逐步追加，决定变更时保留前因后果。
- **验证**　运行 `git diff --check -- AGENTS.md`，通过。用 `python3` 逐一解析两份文档的 Markdown 链接，确认协作规则与日志能双向跳转，全部 4 个本地链接均指向现有文件。

## 2026-12-02 · D01 · Brand Hub V1.1 交互设计

- **需求与边界**　按用户附件《Page Inventory & Navigation Map V1.1》设计 25 个页面入口，重点验证从任务开始、预览、返回编辑、确认到完成的路径。交付独立、可点击的本地样例原型。已有 S06/S08 Admin 导航和生产接入范围继续按原记录执行。
- **规格与红测**　D01 已写入开发清单及本版范围。用本地 Chromium 运行 `node --test docs/design/brand-hub-v1.1/journeys.check.cjs`，首页入口文件缺失时按预期失败。三个模块的先行检查亦因各自的原型模块尚不存在而失败。
- **设计稿与模拟交互**　在 `docs/design/brand-hub-v1.1/` 完成全局外壳、Dashboard 和其余 24 个主要页面。资源抽屉、四步 Campaign、两个发布对象的共用预览和确认都在同一套交互里。示例为 Fieldwork Coffee，使用现有 Hommio 标识及一张生成的示例磁卡图，真实品牌素材待用户上传。
- **浏览器操作与修正**　实走订单→批次→体验→预览→发布→版本历史，Campaign 圈人→覆盖→发布及暂停/恢复/结束，商品与券导入（含实际 .xlsx 文件）、问卷编辑、积分与会员配置、五类分析下钻。修正问卷预览关闭后保存、商品引用返回批次 Experience、手机表格溢出和筛选控件可访问名称。
- **验收**　首页两项浏览器测试通过，首次配置三步完成、保存返回及日常首页已实走；Magnets/Orders 7 项通过；Resources 及 Insights 的 `--browser` 检查通过。直接导航 25 个本地 HTTP 入口并检查桌面与手机。首页 3,015 个样例家庭直达 84 ms、点击返回 31–32 ms。各页字段、命令、两类耗时及五个待确认事项详见 [原型评审说明](design/brand-hub-v1.1/README.md)。正式素材和生产数据分支待验。

## 2026-12-02 · D02 · 品牌主辅色与消费者前端实时预览

- **需求**　根据用户在 D01 Brand identity 页上的三条标注，替代原先的单色、字体选择及示意卡片。主辅色分别说明用途，允许复制粘贴色号和取色，右侧渲染消费者项目实际页面。保留原有品牌资料与保存返回流程。
- **真实前端与映射决定**　用户确认消费者项目 HommioCustomerExperience 和本地首页。路由实际渲染 Recommendation 与 BottomNavBar。用户选择主色驱动规格标签、当前底部导航，辅色驱动 Use Coupons 横条，商品海报沿用原素材。取色器采用 vanilla-colorful 和仓库已安装的 node-vibrant。
- **红测**　原界面运行 `node docs/design/brand-hub-v1.1/insights.check.cjs` 在缺少 Primary color 时失败；独立取色操作测试在找不到主色 HEX 输入框时失败。
- **取代本地副本**　依用户最新指示，Live preview 直连消费者 Vite 服务并允许完整页面导航；颜色通信仅在消费者开发态嵌入时启用。用户要求停止验证，最终链接、交互和热更新交给用户验收。

- **预览尺寸**　按用户要求将 D02 的消费者 iframe 内容区固定为 9:16；移除桌面和手机各自的高度值，外框绘制在内容区之外。依用户要求，浏览器验收由用户完成。

## 2026-12-02 · D03 · 展开导航的子菜单样式

- **需求**　根据 Brand identity 页左栏标注，所有一级导航展开时用缩进表示子项层级，移除子项左侧竖线。
- **实现**　从 hub.css 的 .nav-children 移除左边框，以内边距保留原文字对齐。浏览器效果按用户之前的要求交由用户验证。

## 2026-12-02 · D04 · 模拟数据标注与预览尺寸更正

- **需求**　用户要求所有模拟数据显示小写 mockdata 标签。用户更正 D02 的预览尺寸记录：外框恢复先前长度，只有消费者页面内容采用 9:16。
- **标注范围**　hub.js、dashboard.js、resources.js、magnets.js、insights.js 及对应样式加入统一的 mockdata 标签。指标与图表按整组标记，连接状态、同步时间、资源字段及用户可编辑的品牌配置分别标记。实际导入的券码与未被修改的演示字段按来源区分。旧版未记录来源的本地值仅标记可识别的示例。
- **预览更正**　insights.css 恢复原有桌面与手机外框高度，内部 iframe 单独按 9:16 居中。consumer-preview.js 与消费者工程的 main.tsx、brandHubPreview.ts 在本地嵌入时传递当前页的示例字段，后台将说明和标签显示在预览下方。
- **待验**　按用户“别验证了，我来验证”的要求，本轮未执行自动测试、浏览器验收或耗时测量。布局与标注的实际显示留待用户操作。

## 2026-12-02 · D05 · 订单详情重排与品牌模块

- **需求**　用户在 ORD-1048 标注删除已购模块面板和按钮，并要求重新设计订单信息。品牌已直接获得全部模块。
- **规格决定**　核对 D01 的订单到批次入口和 D04 的样例标记，在开发清单与本版范围增加 D05。用同一张订单明细核对模板、购买数量、单价和小计，配送沿用记录的预计日期。该决定取代 D01 原型对各订单购买模块不同的假设，覆盖订单列表和沿用此假设的样例批次、活动与预览。

- **红测**　订单专项浏览器测试在原版复现已购模块列仍可见、模板没有明细标题、手机数量在首屏以外；模块专项四项失败，覆盖旧批次、旧草稿、活动覆盖与发布检查。
- **原版复核**　按用户补充先重新核对 O02 附件、原型渲染、现行 Admin、历史 Orders & Delivery 和独立 Reorder。初版 D05 清单漏列签样、箱子入口及历史付款、追踪和待办。补充两份规格，以逐项对照表验收；保留真实字段的出现条件。

- **实现**　按[字段对照](design/brand-hub-v1.1/order-inventory.md)将模板、购买数量、单价、小计与按面签样放入同一张订单明细。配送保留收件方、地址、预计到货和关联批次；可展开履约阶段及按单查箱，手机可直接返回订单列表。费用、付款、发票、物流与有期限的待办由该单的演示快照呈现。涉及原型的 magnets.js、magnets.css、order-record.js 及入口。移除临时分档与购买模块展示，旧批次草稿可配置全部模块，历史值仍按已保存记录读取。
- **交互实走**　在浏览器中实走列表到 ORD-1048、BAT-024、该单箱号与 SN、锁定前的 ORD-1046 及待分配状态；在用户打开的 4178 订单标签页刷新，见两面签样、2,400 张和费用/履约历史入口。BAT-023、BAT-022 的活动覆盖能用于原先受限的模块。

- **条件分支及修正**　费用专项先复现套餐及折扣汇总缺失、无凭据却显示付款完成、到货后仍有旧待办；签样专项复现只有背面却生成正面；手机无法从明细直接返回列表。分别修正已保存费用与履约记录的读取、按单逐面签样及地址、手机返回入口，见 order-record.js、magnets.js 与相应浏览器用例。
- **最终命令与结果**　运行 `node --test docs/design/brand-hub-v1.1/order-detail.check.cjs docs/design/brand-hub-v1.1/order-record.check.cjs docs/design/brand-hub-v1.1/magnets.check.cjs`，20/20 通过。运行 `node --test --test-name-pattern='order stage determines' docs/design/brand-hub-v1.1/magnets-parity.check.cjs`，1/1 通过。两处原型脚本通过 `node --check`。
- **首屏数量**　Chromium，127.0.0.1:4178，新上下文直达、随后真实点击，目标数量进入视口连续两帧可见，以下为直达/点击的毫秒数。DTC 的 2,400 张，桌面 1698×945 详情 40/41、列表 41/48；手机 390×844 详情 38/38、列表 44/39。Amazon 的 1,500 张，桌面详情 33/52、列表 91/59，手机详情 36/37、列表 37/37。Amazon 样例未读取同尾号 DTC 账单。
- **模块页面与边界**　本地 1440×1000 浏览器上 BAT-023 概览数量 1,200 张 79/41 毫秒、Experience 欢迎语 36/32、批次预览欢迎语 50/31；活动工作区草稿名 35/33、Review 活动名 32/33、活动预览欢迎语 46/32。编辑步骤与活动共用 URL，点击后所选商品 31 毫秒可见。实际操作包含已存单面、无图、缺收件地址、费用未知、取消、暂停、追踪链接过滤及旧草稿。样例费用与发票标明 mockdata，真实收款、签样和承运商结果待验。

## 2026-12-02 · D06 · 补回原后台用户旅程
- **需求与规格**　用户要求优化步数同时保留原有功能。复核 D01–D05，原型已验证简化的通用 Excel 无法导入原 Amazon 券表。本轮追加 D06，仅在独立原型恢复操作；保留 D02 消费者预览、D03 导航、D04 数据标记、D05 六模块规则及用户其他并行改动。
- **先跑失败用例**　`node --test docs/design/brand-hub-v1.1/operations.check.cjs` 缺渠道选择器和 Add recipe，2 项失败。优惠券红测缺 Available for redeem，Magnets 红测缺履约阶段与活动时分，Analytics 红测缺 Metric library。分别保留失败断言，按原操作补交付。

## 2026-12-02 · Survey Content 合集（D07）

- **需求**　用户确认直接合并到 4178 原型并交付四类对照清单。旧 DTC 的界面与交互优先，功能或设计冲突按当前项目。已查 D01、D04、D06 及当前 Surveys 验收，涉及独立原型的问卷列表、编辑与汇总。

- **D07 规格与红测**　同意直接交付原型。在开发清单和本版范围登记 D07。Playwright 在 4178 点开 SUR-001，空交预览提示还需答两题。运行 `node --test docs/design/brand-hub-v1.1/survey-union.check.cjs`，3 项按预期失败，缺少分步新建及列表、编辑页的单卷汇总入口。

- **D07 合并实现**　在 resources.js、resources.css 及 resource-operations.js 接入旧 DTC 的步骤条、题卡展开和编辑、列表分页及每题分布，保留当前 SN 规则配置、渠道积分、可试答预览、资源引用及按渠道的本地草稿。在 hub.js 更正新建问卷面包屑。
- **D07 边界回归**　先复现从结果返回丢未保存文本、断开积分系统后改文案会清除旧维度、添加选项后汇总漏显示零，以及缺少原版就地展开的题卡。修正保存和显示，原问卷与副本按 ID 独立核对。三步新建、恢复、预览试答、复制、调序、配置与样例统计已在 4178 操作。
- **D07 验收**　运行 `SURVEY_TEST_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/survey-union.check.cjs` 7/7；`node --test --test-name-pattern='surveys keep timing' docs/design/brand-hub-v1.1/operations.check.cjs` 1/1；`npm test -- tests/dashboard/admin-surveys.test.ts` 7/7。资源视图静态检查和三个改动脚本的语法检查通过。桌面三页直达/点击分别 51/45、39/39、36/38 ms，手机分别 34/29、42/42、38/45 ms。字段、来源和真实非空数据待验项见[问卷合集对照](design/brand-hub-v1.1/survey-comparison.md)。

## 2026-12-02 · D08 · Magnets 导航标题调整

- **需求**　用户在活动页批注左侧一级组标题「Magnets」，建议改为「运营配置」。现有面包屑也展示组名，随导航保持一致。此调整适用于 D01 独立原型，业务路由和磁卡领域术语沿用现有命名。
- **规格决定**　依据开发清单 D08，将用户建议落实为原型导航与面包屑文案；D01 原分组显示名由本条取代，产品路由和领域术语继续保留。
- **D08 红测**　扩展原型用户旅程测试，先验证活动侧栏组名、批次入口及两类页面面包屑，再改导航。
- **D08 实现与验证**　在 hub.js 将侧栏分组显示名改为「运营配置」，沿用原导航键、入口和深链接，顶部面包屑随组名更新。README 与旅程对照同步显示名。先在原版上确认新增断言因组名仍是 Magnets 失败；改后运行 `node --test --test-name-pattern='Dashboard offers setup destinations' docs/design/brand-hub-v1.1/journeys.check.cjs`，通过。运行 `node --check docs/design/brand-hub-v1.1/hub.js` 与 `git diff --check`，通过。实际 4178 浏览器看到 Batches、Campaigns 页面均显示「运营配置」面包屑，Campaigns 位于「运营配置」分组内。手机菜单也通过 Batches 到 Campaigns 旅程。无待验项。

## 2026-12-02 · D06 · 旅程复核与实现

- 对照原 Reorder 解析器恢复两类工作簿，原格式进入错误渠道时可带文件切换。单券管理恢复来源、库存、全员积分、同步、撤回及受保护的已核销状态。Amazon 促销支持无需码、共享码及单次码、补库与异常文件。涉及 coupon-parity.js、coupon-workbook.js、resources.js。
- 从原菜单和现行实现追到分群、Shopify 折扣自身的创建与编辑。原服务部分旧菜单已重定向，单靠链接无法完成这类操作。D06 两份规格已补充。分群先复现路由缺失，现可在 Rewards 多选、清空、保存和设置默认；原型实测 88/81 毫秒。Shopify 四类折扣交互另验。
- 订单与批次增加九阶段、按面签样及卡号反查。批次与活动恢复多商品、店铺促销、时分、按渠道和来源可用的人群维度。保留已有批次与活动草稿的读取，以及 D05 同期调整的订单明细。涉及 magnets.js、resources.js、order-record.js。
- 复用原 Setup Status 规则与指标库。Sales channel 在刷新、回退和跨页面时带回所属渠道。新增的 Quikr 测试先复现未知卡也命中活动，首次配置测试先复现首页没有到 Integrations、Amazon 商品步骤无法完成。现可由相同 SN 匹配已发布胜出活动、显示多条匹配，或从已确认 Amazon 目录继续配置。另复现真实导入的原表行仍显示 Sample data，已按本地保存的源文件修正。
- **范围更正与用户决定**　前项把旧代码中保留的四类折扣表单误认为改版前可达。对照提交 4dc2ce2 与 b54df99 发现创建及编辑入口早在 2026-06-22 主动关闭。用户确认按改版前状态只保留导入、同步和管理。此条取代上项关于 Shopify 折扣创建/编辑的判断，两份规格已更正。

## 2026-12-02 · D06 · 复验结果

- 在 4178 独立浏览器会话上传中英文 Seller Central 格式及通用 Excel，走通 ASIN 匹配、未知列复核、换账户、导入后重开、重复与错误行下载。旧表可在通用入口选一次后带入 Amazon。实走源切换、逐券唯一码/共享码限制、逐码撤回、全店/人群分配和保留已核销码。四类历史 Shopify 自建表单沿用原版关闭状态。
- 实测资源及设置时也补回原积分动作，保留旧三项数据并展示五项；可在同一次保存写入每次、每日及每卡规则。验证 Toki 钱包可清空 Design ID 或填写合法 UUID，重取等级继续保留草稿。Community 的来源、标签、星级、发表时间和原链均已复核。
- 对照当前原菜单，共核对 20 个 DTC、17 个 Amazon 的导航项和 36 个源端路径。Admin 登录后沿用自身渠道；未登录会返回登录并保留深链。本机 8080 的 Reorder 会自动进入演示环境。原型入口及说明已区分二者。
- 命令：`npm test -- tests/dashboard/{admin-shell-nav,brand-admin-nav,admin-surveys,admin-quikr,admin-products,admin-coupons,admin-rewards,metric-library,setup-status,setup-status-api}.test.ts tests/reorder/discount-files.test.ts tests/coupons/coupon-code-sync-removal.test.ts tests/segment-coupon-config`，14 套、68 项通过。`npm run typecheck` 退出码 0。原型 operations 专项 6/6、Dashboard 2/2、问卷 7/7，通过。优惠券、分群、订单及磁卡、各资源和设置的浏览器操作、初次与点击后字段耗时见[对照清单](design/brand-hub-v1.1/journey-parity.md)。真实商户数据、第三方授权与生产写入待验。

## 2026-12-02 · D09 · Shopify 设置内查看 Tracking

- 用户要求在 4178 的 Shopify settings 内查看 Tracking。已在开发清单和本版范围登记：取代 D06 为 DTC 单列 Tracking 的入口，保留只读参数、样例标记、真实 Admin 链接和旧书签。Amazon 的标签仍由原入口查看。
- 扩展 `settings-parity.check.cjs` 后在改动前运行 `node docs/design/brand-hub-v1.1/settings-parity.check.cjs`，断言失败，确认 Shopify 设置尚未显示 DTC 的 UTM 值。
- 在 `insights.js` 把追踪字段和 Admin 链接放进 Shopify 设置的只读面板，在 `hub.js` 按渠道显示侧栏并兼容 DTC 旧书签。DTC 总览经 Shopify 卡片进入，Amazon 仍可点击 Tracking。原操作对照已同步更新。
- `HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/settings-parity.check.cjs --browser` 通过。Chromium 全新上下文测得，直接打开 / 点击页面入口至首屏字段可见：Shopify UTM 桌面 1280×900 为 93 / 45 毫秒，手机 390×844 为 92 / 46 毫秒，Integrations 的 Shopify 连接状态为 100 / 48 毫秒，Amazon Tracking 的归因标签为 85 / 45 毫秒。旧 DTC 地址保留查询参数，后退返回原页。并在 Mosh 的内置浏览器确认 UTM、只读状态与真实 Admin 入口。同轮脚本语法及 `git diff --check` 通过。以上为原型样例，真实商户数据待验。

## 2026-12-02 · D09 · 蛋白棒系列
- 用户指定将新建的蛋白棒系列写到现有预览账号并在 4178 展示。核对 D01、D04、D05、D06 与线上字段，确认 customer 21 已有三条商品、三张券，订单、箱子、活动和问卷目前为零。在两份规格登记 D09，仅追加本系列记录。

## 2026-12-02 · D10 · 优惠券资源命名统一
- **需求与规格**　用户要求把当前原型 Resources 下的「Rewards」统一显示为「Coupons」。本轮只调整优惠券目录及其相关用户可见名称，保留 Analytics 的 Rewards 指标板和已有数据/路由键。
- **D10 红测**　在 coupon-parity.check.cjs 增加导航标签、页面标题和当前渠道首张券名检查。用 Playwright 直连 4178 运行，先在 Resources 下等待 Coupons 链接超时失败（旧版无此名称），确认断言命中预期缺口。
- **Campaign 编辑器红测与修复**　magnet parity 浏览器用例新增精确字段标题断言，先因标题仍是 Rewards 失败。将 `magnets.js` 的可见模块名改为 Coupons，保留内部 `rewards` override 键，并同步更新三个选择器。
- **D10 实现**　在 `hub.js` 更新 Resources 导航名；`resources.js` 更新资源显示名；`coupon-parity.js` 更新券页标题；`setup-rules.js` 与 `operations.js` 更新配置任务及旧工作区链接文案。同步更新 README、原后台旅程和订单模块名称说明。保留 `/brand/resources/rewards`、资源类型与浏览器存储键。Analytics 的 Rewards 菜单和指标定义未改。
- **D10 验收**　`COUPON_CHECK_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/coupon-parity.check.cjs` 通过，覆盖 DTC/Amazon 导航、旧工作区 Coupons 快捷入口、优惠券导入/管理、码池和 Amazon 工作簿流程；`node --test docs/design/brand-hub-v1.1/operations.check.cjs` 6/6；`node --test docs/design/brand-hub-v1.1/magnets-parity.check.cjs` 11/11；`node --test --test-name-pattern='Dashboard offers setup destinations' docs/design/brand-hub-v1.1/journeys.check.cjs` 1/1。九个受影响 JS/CJS 脚本通过 `node --check`，`git diff --check` 通过。
- **首屏耗时与实际页面**　Chromium 1440×960，4178 无业务缓存的券名可见耗时：DTC 直达 77ms、侧栏切换 50ms；Amazon 直达 28ms、侧栏切换 42ms。390×844 手机无横向溢出。实际打开 4178 的 `/brand/resources/rewards`，侧栏和标题均显示 Coupons，首张券名可见；Analytics → Rewards 仍保留。

### 蛋白棒系列的入库记录

- 入库前只读 SQL 验收报出 DTC 六项计数全为 0。4178 未登录入口测试收到 200 而期望 302，两项均按预期失败。线上表目录显示订单与明细由序列发号，两张表没有 INSERT 触发器。
- 单事务试写并回滚，两渠道关联核对通过后提交。已创建 6 个商品、2 单 2 条明细、3 箱 36 个 SN、2 个草稿活动、2 张券、2 份问卷与 4 道题。涉及的表与读取字段见库表文档 D09。

## 2026-12-02 · D05 订单信息去重

用户确认取代原 D05 重复摘要，商品行统一在首屏，费用与履约细节各有一个入口，保留签样、付款、发票及缺值状态。

- **规格与红测**　逐项复核原型、品牌 Admin 和历史 Orders & Delivery，更新两份规格和[字段对照](design/brand-hub-v1.1/order-inventory.md)。旧布局无法在首屏商品表定位 2,400 张，桌面与手机均超出 1.5 秒观察窗。历史费用/时间线专项最初 0/5，批次旧链接显示旧编号前缀。
- **实现**　商品行保留签样与历史附项，订单金额、收款和抵扣按凭据展示。页头承接下单日、实际签收和待办；税运、付款与时间线可分别展开。Order Batches 统一实物批次用词及编号，保留体验批次链接、按 SN 查找、旧编号和深链接读取。变更涉及原型 magnets.js、order-record.js、hub.js、magnets.css 和对应字段说明。
- **验证**　在本地独立样例原型用 Chromium 执行 `node --test docs/design/brand-hub-v1.1/{order-detail,order-record,magnets}.check.cjs`（23/23）及 `node --test --test-name-pattern='order stage determines|filtered fulfillment batches|order list retains|Amazon orders and serials|direct and clicked' docs/design/brand-hub-v1.1/magnets-parity.check.cjs`（6/6）。实际点击订单、展开账款/履约、放大签样、进入批次及查询 SN；覆盖同单/跨单、DTC/Amazon、历史缺项与部分付款。DTC 的 2,400 张在 1698×945 直达/点击分别为 77/39 毫秒，390×844 为 63/48 毫秒。首批 BATCH-1048-01 在桌面 1440px 为 52/43 毫秒，手机 390px 为 50/43 毫秒。生产品牌、实收与真实物流仍待真实数据验证。
- **4178 复验**　写回项目后在正式预览地址重跑上述两组命令，共 29/29 通过。桌面、手机订单磁卡数量分别为直达/点击 71/51 和 70/46 毫秒，首个实物批次编号分别为 61/40 和 65/38 毫秒。

## 2026-12-02 · DATA01 · 蛋白棒系列验收

- 原 D09 蛋白棒条目与并行交付的 D09 Shopify Tracking 重号。蛋白棒使用独立编号 DATA01，两份规格及库表文档已校正，原始记录保留。
- 4178 侧栏已加入「蛋白棒系列」。页面复用项目登录、会话校验和 Supabase 连接，按已验证账号、渠道与系列读取当前分类，服务端直接输出业务字段。离线设计稿继续独立使用。主要涉及 serve.mjs、hub.js、protein-series.mjs、protein-series.css、src/api/protein-series.ts。
- 验证命令：`supabase db query --linked --project-ref vggkiumpajbvaxiflrtu` 执行 seed_trailform_preview.sql 与 verify_trailform_preview.sql；正式写入后再跑一遍，核对前后数量一致。`node --test docs/design/brand-hub-v1.1/protein-bars.check.mjs` 在 4178 上 2/2 通过，浏览器完成登录、两渠道商品切换、五个分类点击及刷新问卷。`npm run typecheck` 和脚本语法检查通过。
- 本机 Chromium 1440×950，预览账号登录，直达使用无业务缓存的新浏览器上下文，切换从点击分类到业务字段进入视口后连续两帧。下列每项依次为直达/点击毫秒数。DTC：商品名 404/397、购买数量 384/381、箱号 383/364、活动名 357/381、券名 364/362、问卷首题 384/397；Amazon：商品名 480/398、购买数量 366/396、箱号 402/348、活动名 376/380、券名 349/365、问卷首题 381/381。两渠道均展开首箱核对了 SN。数值为新建入库数据，本轮未接第三方销售或发券。

## 2026-12-02 · DATA02 · 正常后台入口读库

- 用户纠正 DATA01 的落点。核对 DATA01、D01、D04、D05、D06，4178 原页面仍引用咖啡 fixture。已在开发清单与本版范围登记 DATA02。库内已存在两条渠道的采购链和资源，部分补充资源及分析事实尚空。

## 2026-12-02 · D11 · Survey 模块命名
- **需求与规格**　用户要求去掉 “Survey content” 中的 Content，将 D01 原型中的问卷模块统一显示为 Survey。D11 已登记为仅限 4178 原型的标签调整，保留问卷路由和数据键。
- **D11 红测**　在 `survey-union.check.cjs` 增加 DTC/Amazon 的侧栏标签、面包屑、页面标题与首条问卷名检查，并记录直达及点击耗时。改前在侧栏等待 Survey 链接超时失败，确认命中旧标签。
- **D11 实现**　在 `hub.js` 把 Resources 子项改为 Survey；`resources.js` 将资源显示名和问卷主标题改为 Survey，因而面包屑同步更新。README、问卷旅程、Survey 对照页、页面耗时标签与登录账号验收脚本同步更名。保留 `/brand/resources/surveys`、问卷 ID、保存键及编辑/汇总行为。
- **本地源文件验收**　`node --test docs/design/brand-hub-v1.1/survey-union.check.cjs` 8/8。Chromium 1440×900、首条问卷名：DTC 直达/侧栏 297/107ms，Amazon 34/32ms；390×844 创建与切换用例检查无横向溢出。`node --check` 4 个受影响 JS/CJS/MJS 脚本通过，`git diff --check` 与目标文件空白检查通过。
- **4178 页面验收与待验**　一次 `SURVEY_TEST_ORIGIN=http://127.0.0.1:4178 node --test --test-name-pattern='Survey module label is concise' docs/design/brand-hub-v1.1/survey-union.check.cjs` 通过 1/1；当前登录浏览器重新打开 `/brand/resources/surveys`，可见 Resources → Survey、`Resources / Survey` 面包屑、Survey 标题和首条“Sample survey”。4178 的完整 `survey-union` 回归另有旧的跨渠道隔离断言失败（Amazon 切换后仍检出 DTC 的 “Size test”），随后重跑又遇到页面加载/旧标签等待超时；本轮未更改该隔离逻辑。登录账号自动化脚本引用了测试密码环境变量，未运行。

## 2026-12-02 · D12 · Survey 多维受众选择

- **需求与规格决定**　用户指出 Batch 不应是自由文本，而应能组合多个受众维度；空的 Eligible batches 区也没有用途。核对 D07：投放仍按当前批次或可用维度，已有 `batchIds` / `dimensions` 保存结构与来源规则沿用。新增 D12：在 4178 原型统一受众条件区，多个不同维度按同时满足组合，同一批次维度可多选；无真实来源时展示 mockdata 参数，不接真实投放。
- **红测待运行**　在 `survey-union.check.cjs` 加入多维度选择、批次多选、保存重开及移除空旧控件的浏览器断言。
- **红测确认**　首次 Playwright 启动在沙箱内被 macOS Chromium launch service 拒绝；获批外部运行后，新增用例按预期因旧 “Eligible batches” 仍存在而失败（期望 0、实际 1）。实现后第一次全套回归中，mockdata 断言误把页面中其他标记一起计数；将断言收窄到受众区标记后继续回归。
- **实现**　在 `resource-operations.js` 合并空批次框和自由文本维度输入，改为批次复选多选、属性复选与枚举值；多属性按 AND 组合，沿用 `batchIds` / `dimensions`、未知旧条件保留与 DTC/Amazon 来源约束。缺少现成样例维度时提供本地参数，并在界面显示 mockdata。`resources.css` 加入桌面/手机布局，`survey-comparison.md` 同步操作对照；在开发清单和本版范围新增 D12。
- **验证**　`node --test docs/design/brand-hub-v1.1/survey-union.check.cjs` 10/10；新受众字段直达 69ms、从清单点击 49ms，手机 390px 无横向溢出。`node --check` 与 `git diff --check` 通过。
- **4178 实走与边界**　在当前 DTC 样例问卷编辑页选择两个批次、City = Seattle 和 Coffee ritual = Morning brewer，辅助树显示四项选择生效；撤销勾选并刷新，确认未保存到现有问卷。最终页面显示 mockdata 标记。真实人群匹配、真实非空业务来源及生产投放仍待验；本次只搭原型选择器。
- 首页红测 `node --test --test-name-pattern='normal dashboard' docs/design/brand-hub-v1.1/workspace-database.check.mjs` 收到 200 而期望登录跳转 302。既有蛋白棒入口的通过结果不能证明正常首页已切换。

## 2026-12-02 · D05 每箱独立配置

用户澄清一箱就是一个 batch，取代此前 D05 把整单体验与箱号并列为两类批次的方案。清单、订单入口、卡与配置使用同一箱号。

- 验收先行：旧清单返回 0 个样例箱，期望 ORD-1048 的三条配置记录；卡详情的单一 Batch 字段测试也先失败（实得 0，期望 1）。
- 实现：magnets.js 从订单中的箱子生成清单。按箱号关联详情、卡号、草稿、预览和版本。现存样例整单配置与草稿由各箱承接，旧链接可回到对应订单的箱清单。更新表说明、字段对照与验收旅程。
- 样例实测：本地用 node --test 运行 magnets.check.cjs、magnets-parity.check.cjs、order-detail.check.cjs，28/28 通过。Chromium 检查每箱 Configure、Show SN / Hide SN、序列号反查、订单入口，以及中间箱预览、发布后同订单另外两箱独立。1440px 两个批次入口直达 58/64ms，点击 46/45ms；390px 直达 61/56ms，点击 48/165ms。真实品牌的数据库发布沿用既有管理入口，本轮未写入真实品牌。
- 写回后复测 28/28 通过，桌面和手机的两个批次入口首条箱号直达 54–56ms，点击 45–164ms。实际打开 4178 已登录的 DTC 批次清单，当前显示空结果。真实账号非空数据与发布仍待验。

## 2026-12-02 · D05 多箱批量配置

- 用户要求多个 batch 一起配置。继承 D05 每箱独立配置，增加跨箱的字段修改。验收涵盖原有草稿、未选字段与箱、取消、渠道隔离、刷新重开以及批次入口耗时。

## 2026-12-02 · DATA03 · 撤回本对话的 DATA02

- 用户指定恢复 DATA01，其他对话的修改保留。按本对话编辑记录核对重叠文件，以 4178 上原 Quikr 分析筛选器、指标明细和独立蛋白棒入口验收。
- 恢复前在 4178 实测普通分析页返回 302，原界面直达验收失败。已恢复普通页面服务和首次交付的侧栏入口。

- DATA03 验收：撤回 DATA02 的页面数据注入、覆盖组件、操作重定向及专用读取接口，恢复 DATA01 的服务路由、侧栏入口及原业务页面。按本对话原编辑逐处逆向处理，保留并行的批次编号、Survey 命名及受众选择修改。数据库未执行回退。
- 4178 桌面 Chromium 实操：Quikr 样例匹配率可见，直达 148ms、由 Utility 侧栏点击切换 32ms；修改日期后搜索词明细可见。蛋白棒导航触发登录，登录后可读两个渠道的数据库商品及关联记录。原界面 node --test（insights、resources、magnets）13/13；独立入口 protein-bars.check.mjs 2/2。npm run typecheck 与 git diff --check 通过。

- D05 多箱配置与 DATA03 对齐：4178 普通 Batches 已恢复为独立原型，沿用渠道隔离的浏览器存储。取代本轮初始关于读库页面的范围说明。增加可选择的批量发布确认。旧界面测试等不到首箱的多选框。

- D05 批量配置实现：在 magnets.js 的全渠道内批次清单和订单箱单增加勾选、筛选结果全选及共同字段编辑；共用单箱版本生成规则。hub.js 用一个渠道内存储记录提交本次全部变更，读取兼容原草稿和版本。批量发布测试在缺少 Review and publish 时先失败。
- D05 实际验收：在独立 Chromium 会话运行 BRAND_HUB_PREVIEW_URL=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/{magnets,magnets-parity}.check.cjs，24/24 通过。跨订单选箱后保存欢迎语和商品，刷新逐箱核对，并测试取消和缺值；在订单箱单给 1,000 张和 800 张的两箱共同发布，核对旧版本、其他字段草稿、同单第三箱及 Amazon 隔离。首箱号 BATCH-1048-01 在桌面（1440px）订单箱单与总列表直达/点击分别 62/46ms、55/45ms，手机（390px）56/45ms、58/132ms。两份脚本通过 node --check。4178 使用当前浏览器样例存储。

## 2026-12-02 · D05 单箱与多箱共用配置页

- 按用户补充，取代「D05 多箱批量配置」中的编辑弹窗，改为跳转到配置页。保留已有草稿、字段合并、当前渠道及发布确认；清单和本版范围已登记。

- D05 配置页失败测试：现有批量入口不提供可导航的链接，跨单草稿、订单内发布两个新页面旅程均在找到链接前失败。随后验证直接编辑，旧的勾选后才出现欢迎语输入框也未通过。
- D05 配置页实现：magnets.js 的单箱编辑与多选入口复用一套顶部批次表和 Default experience 编辑器。多选参数按当前渠道解析并随 URL 保存；显示共同值或 Multiple values，输入或选资源自动标记修改，取消、保存或发布后可返回来源清单。magnets.css 调整批次表在手机上的列宽。
- 验证：BRAND_HUB_PREVIEW_URL=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/{magnets,magnets-parity}.check.cjs，24/24 通过。在本地样例的 Chromium 中走通跨单选箱、刷新后核对两个箱号/订单/张数、直接改欢迎语和商品、取消后重开、保存草稿，以及在订单内退回修改和确认发布。桌面 1440px 的首箱号 BATCH-1048-01 单箱直达/点击为 51/42ms，多箱为 56/33ms；手机 390px 单箱 61/45ms，多箱 53/32ms。node --check 两份相关脚本与 git diff --check 均通过。

## 2026-12-02 · D13 优惠券导入菜单与独立选择页

- 需求与规格：按用户批注将 D06 的 DTC 优惠券导入弹窗改为来源菜单及整页选择。已在开发清单和本版范围登记；保留 Shopify 与 Toki 的来源优先级、Excel 合并规则及 Amazon 工作簿识别。

- D13 失败测试：先运行 node --test docs/design/brand-hub-v1.1/coupon-import.check.cjs，直达 Shopify 选择页等候候选券 Coffee club welcome 超时，旧页面未提供选择入口。
- D13 实现：coupon-parity.js/css 增加来源菜单、绑定返回和分页多选；resources.js 复用工作簿校验与库存合并，hub.js 处理切换渠道。调整原有三个操作测试的入口，保留对重导、Amazon 文件及首次配置返回的断言。浏览器验证进行中。

- D13 容量不足验收先失败：模拟浏览器库存写入失败后，旧逻辑离开选择页，未显示错误。hub.js 增加按次要求持久化的写入选项，两种券库存储均先成功写入才确认导入；失败可原页调整数量或重试。

## 2026-12-02 · D14 Quikr 五项能力的品牌配置规划

- 需求：按 Notion《Quikr能力》和品牌方说明，重新规划 4178 的 Resources → Quikr。Hommio 自动取得默认跳转目标，品牌查看并修改关键词与链接。
- 核对：已在 Notion 桌面端读到五项能力、优惠的两个入口和售后的邮件草稿。浏览器中的 MOSH / DTC 是样例，当前资源页仍显示咖啡意图、目标类型、Fallback、带 SN 的测试、自由添加链接及 Hommio guide。D06 的预览和分析记录用于识别旧入口。
- 规划：开发清单与本版范围已登记 D14。以「五项固定能力、关键词、生效链接」取代 D06 的自由意图配置，以及 12 月 1 日 Quikr 的「只新增链接」。按商品和优惠子入口覆盖，自动更新保留人工改动，真实数据的性能终点为商品名及对应生效链接。
- 草图验收：新增独立的 quikr-destinations.html 作方案演示。草图检查先因目标文件缺失退出 1，完成后运行 `node /private/tmp/quikr-d14-preview-check.cjs`，Chromium 在 736、390、320px 下都走通五项展示、修改并保存物流地址与关键词、恢复默认并保留关键词，以及取消优惠修改。三种宽度均无横向溢出。真实品牌自动发现、业务保存和 1 秒实测留给实施验收。
- 2026-12-02 实施需求：按用户确认将上述草图接入 4178 的实际资源入口。开发清单标为可开发，本版范围登记商品目录、公开官网来源和浏览器覆盖值。复用独立消费者预览地址处理优惠内部路径。
- 失败测试：`node --test docs/design/brand-hub-v1.1/quikr-destinations.check.cjs` 在旧代码上 0/3。官网发现模块缺失，浏览器找不到 Find products 配置分组，商品名称与生效地址的直达验收超时。
- 实操发现：4178 已保存的 Mosh 官网为 moshlife.com，商品目录是六条 Fieldwork 咖啡样例。新增 MOSH 测试先复现首屏找不到 Peanut Butter Cup；Notion 商品页实测 HTTP 200。仅为缺目录的 MOSH 预览使用该品牌已确认的商品样例。
- 实现：quikr-destinations.js 接管资源路由，resources.css 定义桌面与手机布局，consumer-preview.js 复用消费者应用地址。quikr-discovery.mjs 与 serve.mjs 从公开官网读取订阅、查件和售后，缓存来源；品牌覆盖值另按品牌、渠道保存在浏览器。已重载 4178 服务。
- 官网验收：4178 的 `/api/preview/quikr-destinations` 对 moshlife.com 返回 HTTP 200，包含 `/account/login`、`/pages/order-tracking`、`mailto:hi@moshlife.com`。在用户工作区打开并刷新资源页，五项、MOSH 商品样例及三个官网目标均可见。
- 浏览器验收：`BRAND_HUB_PREVIEW_URL=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/quikr-destinations.check.cjs`，4/4 通过。桌面 1440px、手机 390px 的首个商品名称和生效地址直达 / 侧栏耗时分别为 MOSH 样例 90/45、108/30 ms；Fieldwork 样例 93/44、80/43 ms。未用商户生产账号验证商品目录。
- 回归：`node --test --test-name-pattern Quikr docs/design/brand-hub-v1.1/operations.check.cjs` 2/2 通过（混合用例最初在问卷步骤失败；更新后的工作区已通过）。`node docs/design/brand-hub-v1.1/resources.check.cjs`、两份 Quikr 脚本的 `node --check`、`npm run typecheck`、`git diff --check` 均通过。

- D13 浏览器验收通过。运行 node --test docs/design/brand-hub-v1.1/coupon-import.check.cjs，在 4178 桌面 Chromium（1161px）实测候选券名：Shopify 直达 293ms、菜单点击 86ms；Toki 直达 50ms、菜单点击 64ms。两种来源分别验证断开后去绑定、连接后回到正确页面、只导入所选券及库存隔离。390px 手机宽度下选择 57 行 Excel 后，第一条券名 61ms 可见。搜索、跨页选 3 张、刷新库存核对、取消与模拟容量不足保留勾选全部通过。Excel 首次进入等待用户选择文件。
- 回归：COUPON_CHECK_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/coupon-parity.check.cjs 通过（DTC 库存首券直达 69ms、点击 46ms）。node --test docs/design/brand-hub-v1.1/{resources,journeys}.check.cjs、node docs/design/brand-hub-v1.1/resources.check.cjs --browser、npm run typecheck、三个改动脚本的 node --check 和 git diff --check 通过。平台券与连接状态为 4178 样例；使用实际生成的 .xlsx 验证，真实账号的授权、远端券源仍待生产环境验证。

## 2026-12-02 · D15 移除顶栏个人账号入口

- 需求与范围：按用户批注移除顶栏 Jamie Moore 账号入口。已在开发清单及本版范围登记。设置侧栏的 Account 页面与退出登录保留。

- D15 实现完成：hub.js 顶栏移除 Jamie Moore 按钮及独用的账号弹窗动作；hub.css 清除相关头像、按钮和手机样式。保留账户设置页面、品牌导航和渠道切换。本次未运行测试。

- D15 静态检查：node --check docs/design/brand-hub-v1.1/hub.js 通过；已检查顶栏代码与样式中不再含个人账号按钮、头像、账号弹窗入口。未运行浏览器测试。


## 2026-12-02 · D16 Account 页退出登录按钮

- 需求与规格：按用户批注，按钮简化为「Log out」并使用红色背景，保留当前 Admin 退出地址。D16 已加入开发清单及本版范围。

- D16 实现：insights.js 将按钮改为简洁的「Log out」，采用 hub.css 红色 danger 实心样式。hub.js 允许单个外链按钮隐藏站外箭头；退出地址及新窗口打开方式保留。


## 2026-12-02 · D17 Integrations 移除重复重连入口

- 需求与规格：根据用户批注移除集成服务总览及单个服务设置页的所有 Reconnect 操作。保留未连接服务的 Connect 和已连接服务的 Disconnect。规格已加入开发清单和本版范围。

- D17 实现：insights.js 的集成卡片与服务设置页按连接状态决定显示 Connect 或 Disconnect，不再提供已连接服务的重新授权动作；确认处理也拒绝对已连接服务发起 Connect。

## 2026-12-02 · D12 更正：Survey 只按维度发布

- 需求与规格：用户在 4178 问卷编辑页指出发布问卷与 Batch 无关。开发清单和本版范围已更正 D12 的批次多选及 D07 的批次投放规则。保留属性组合、既有非批次条件、草稿及渠道范围，旧批次不能通过发布检查。
- 失败测试：修改 survey-union.check.cjs 中原来要求批次多选的验收，先运行 4178 浏览器专项（survey publishing uses only、copies and resumed），2/2 如期失败。受众区仍列出两个旧批次，清单受众列显示两个批次加 Seattle。
- 实现：resource-operations.js 的问卷选择器、表单读取和发布检查只处理属性维度。resources.js 在展示、复制及保存时剔除两种旧批次字段，现有活动样例使用 Coffee ritual；resources.css 和 survey-comparison.md 同步移除批次控件及说明。
- 实操：在批注对应的 MOSH / DTC 问卷副本中，受众列表直接从 Coffee ritual 开始。另在独立 Chromium 会话中走通手机新建并按排期保存、旧批次单独激活被拦截、同时选择 City 和 Coffee ritual、刷新、复制、恢复草稿及切换渠道。批注中的原草稿未写入。
- 验收：`SURVEY_TEST_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/survey-union.check.cjs` 12/12 通过。DTC 样例首题可见时间（无业务缓存直达 / 从清单点击）为桌面 1440px 104/97 ms、手机 390px 106/97 ms；桌面清单首个问卷名直达 / 侧栏点击为 DTC 143/80 ms、Amazon 30/30 ms。两份改动 JS 的 `node --check` 和规格 `git diff --check` 通过。真实受众投放及生产耗时待验。
- D17 检查结果：node --check docs/design/brand-hub-v1.1/insights.js 通过。集成总览与服务设置页中的提供方重连入口已移除；未运行浏览器测试。

## 2026-12-02 · DATA03 移除蛋白棒系列侧栏入口

- 按本次侧栏批注更新开发清单和本版范围，取代 DATA03 恢复主导航中系列链接的决定。范围为共享侧栏菜单项。

- 先运行 protein-bars.check.mjs 中的 workspace sidebar 测试，侧栏查到一条链接，预期为零。随后从 hub.js 的共享导航模板删除该链接。

- 运行 node --test --test-name-pattern="workspace sidebar|requires a signed-in brand" docs/design/brand-hub-v1.1/protein-bars.check.mjs，2/2 通过。4178 Chromium 实际打开 DTC、Amazon 菜单并检查系列入口已移除。Shopify 设置页样例店铺域名在桌面 1161px 直达 / 点击为 137 / 29ms，手机 390px 为 58 / 111ms。直接访问独立页面仍要求登录。


## 2026-12-02 · D18 订单签样图片比例

- 需求与规格：用户指出订单详情 Front 与 Back 实际为 9:16 竖版。开发清单和本版范围登记为 D18。


- D18 实现：magnets.js 改用 180 × 320（9:16）签样画布，并让放大视图按可视高度完整呈现；magnets.css 将订单缩略图宽度设为 48px，保持竖版可辨识比例。

## 2026-12-02 · D07 Survey 状态与操作权限讨论

- 需求：品牌从清单 Status 列启用或停用问卷，Active 期间锁定编辑。用户本轮要求梳理规则。已核对 D07、D12 及 4178 的状态、详情、预览和结果入口；当前状态列是展示标签，已保存的问卷可直接编辑。
- 规格：开发清单与本版范围登记已明确的启停入口和 Active 只读规则，以及待讨论的五态权限。停用后如何修改有历史答卷的问卷单列为产品决定。预览、汇总、复制分别沿用 D07 的统计口径。此轮未改交互或业务代码。

- D18 静态检查：node --check docs/design/brand-hub-v1.1/magnets.js 通过。浏览器中的缩略图和放大比例本轮未实测。


## 2026-12-02 · D19 移除商品详情的批次引用列表

- 需求与规格：按用户批注，Products 详情不需要显示关联批次。仅在产品抽屉隐藏引用列表。

- D19 范围补充：界面截图来自 DTC。为保持 Products 一致，Amazon 商品详情抽屉中同名列表也一并移除。

- D19 实现：resources.js 的 DTC 商品抽屉与 resource-operations.js 的 Amazon 商品抽屉均移除 Used in references 区域。优惠券详情仍使用共享引用组件。

- D19 静态检查：node --check docs/design/brand-hub-v1.1/resources.js 与 resource-operations.js 均通过。浏览器中两个渠道的商品抽屉尚未实测。

## 2026-12-02 · D07 新问卷的判定

- 用户追问停用后零答卷的问卷修改并再启用是否算新问卷。细化前述 D07 状态讨论：开发清单与本版范围现用 Survey ID 区分新旧，并用历来是否收过正式答卷判断停用后的修改应在原卷或副本进行。此次为权限规格提案。


## 2026-12-02 · D20 批次详情移除版本历史入口

- 需求与规格：按用户批注移除 Batch detail 的 Version History。开发清单和本版范围登记 D20，可开发，取代 D05 中可打开版本历史的界面要求。范围同时覆盖单箱和多箱配置页里的 View history 入口及版本比较弹层。保留发布版本号和内部快照，避免影响发布流程与预览。
- 开始检查：已确认 `magnets.js` 中历史列表只通过批次详情页、比较弹层查看；发布时继续更新版本号和快照。
- D20 实现：`magnets.js` 移除单箱与多箱配置页的 View history、批次详情的 Version History 页签、历史列表及版本比较弹层。旧的历史 tab 深链接自动落到 Overview。发布版本号及内部快照写入逻辑保留。
- D20 检查：`node --check docs/design/brand-hub-v1.1/magnets.js` 通过；源码检索确认批次 UI 不再含 Version History、View history 或 mx-compare 入口。未进行浏览器实操，首屏编号的一秒耗时和桌面、手机布局待验。

## 2026-12-02 · D07 问卷启停与同一问卷判定实施

- 需求与规格：用户确认上方 D07 讨论稿及新问卷判定。两份规格已开放 4178 实施；核对清单状态、只读详情、旧编辑页保存、预览独立及副本 ID。
- 红测：先运行本地 4178 的 survey-union.check.cjs 中 lifecycle locks 与 lifecycle uses lifetime，2/2 按预期失败。Active 页仍显示 Save survey，本期零答卷的历史问卷也只有 Edit survey 返回入口。原已发布问卷的编辑用例按新权限转到草稿副本，旧版历史答卷另用已保存的原卷数据回归。
- 实现：resources.js、resource-operations.js 与 resources.css 中的清单状态选择、排期边界刷新、只读详情、草稿预览、复制及保存权限已接通。状态及保存操作读取当前渠道的最新记录并串行写入，已有编辑页也会重新核对权限。magnets.js 的问卷引用按实际生效状态判断。历史答卷按 ID 独立读取；新增非 SUR-001、有历史答卷且本期为 0 的失败用例后修复其编辑锁。原型存储边界已记入库表文档。
- 实操：独立 Chromium 验证启用、排期、撤回、自动开始和结束、原卷停用与恢复、零答卷原地编辑、64 卡原卷保留汇总、复制新 ID、试答不计数和旧标签页迟到的保存被拦截。未修改用户浏览器中的问卷。
- 验收：`SURVEY_TEST_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/survey-union.check.cjs` 21/21 通过。DTC 样例清单首条问卷名与 Active 同屏（直达 / 侧栏点击），桌面 1161px 96/120 ms、手机 390px 97/314 ms。详情首题（直达 / 清单点击），桌面 1440px 98/108 ms、手机 390px 112/90 ms。`npm run typecheck`、改动业务脚本的 `node --check`、operations.check.cjs 的 surveys keep timing 及 magnets.check.cjs 的 draft surveys 用例通过。
- 综合资源检查 `node docs/design/brand-hub-v1.1/resources.check.cjs --browser` 中的问卷编辑、预览及保存已通过；随后商品详情旧断言仍等待 D19 已移除的 Used in references，导致该综合脚本退出 1。生产消费者交卷的状态复核与生产耗时待联调。


## 2026-12-02 · D21 批次预览复用真实消费者应用

- 需求与规格：用户要求 Consumer mobile preview 与 Brand identity 的真实效果一致。已核对 D02、D04 和 D05，开发清单与本版范围登记 D21，取代批次/活动右侧简化手机卡片。
- 可执行性：Brand identity 通过 consumer-preview.js 嵌入现有消费者 Vite 页面，支持主辅色通信、真实导航和示例来源回报。当前协议没有批次与活动字段消息，本次复用已有能力并明确实时画面的数据范围。
- 修改前实操：4178 批次预览页面没有真实消费者 iframe（0 个），仍有 .mx-device 简化手机；与 Brand identity 不一致。
- 实现：consumer-preview.js 抽出共用面板与连接状态；insights.js 和 magnets.js 共用它。移除旧手机样式，原六项配置值合入 Field sources 保留核对能力。实时预览注明其当前内容范围。
- D21 静态检查：consumer-preview.js、magnets.js、insights.js 的 node --check 均通过。刷新 4178 批次预览后，浏览器快照显示真实消费者 iframe 内的 Chocolate Sea Salt 商品、价格及底部导航，原简化手机已替换；这里只证明页面已渲染。
- D21 待验：两次申请运行已有 consumer-preview.check.cjs 均被自动审批拦截，理由为本次用户未明确要求测试；命令未执行，不能记为通过。导航点击、颜色同步、手机布局、首次/切换一秒耗时仍待用户明确授权验证。测试仅使用本机独立浏览器，当前样例/真实消费者界面均不代表批次业务数据已接通。


## 2026-12-02 · D22 取消体验历史版本管理

- 需求与规格：用户要求项目中所有 Experience version 消失，明确不做历史版本管理。D22 取代 D20 保留内部版本号与快照的决定，覆盖批次、活动、预览、发布确认/提示、Setup Status 及品牌发布页说明。
- 调查：magnets.js 的 v 同时用于展示、发布计数与批次发布状态，operations.js 还通过 c.v 判断已发布。以批次 published 和活动现有 status 替换；旧记录读取兼容并在下次保存时去掉历史字段。
- D22 实现：magnets.js 使用 published 标识批次发布状态，活动依据 status；发布覆盖当前值并移除 v/history 累计，旧数据兼容转换。operations.js 同步 Setup Status。批次概览和预览移除版本区块及重复字段，活动页头、发布确认、成功提示不再出现版本。品牌发布页说明及当前操作文档同步。
- D22 字段说明：hommio-schema.md 记录浏览器当前配置/草稿结构与旧字段转换方式。本次不修改数据库迁移。
- D22 测试限制：自动审批拒绝了更新相关回归断言的命令，理由为本次未明确要求修改或运行测试；测试文件未改动、测试命令未执行。既有测试中要求 Version History 和旧 v/history 的断言仍待按 D22 更新。
- D22 静态检查：magnets.js、operations.js 的 node --check 通过；brand-campaigns.jsx 经 esbuild JSX 解析通过；本次已跟踪文档及 JSX 的 git diff --check 通过。体验运行代码中的 v/history 仅剩旧记录转换读取，不再生成、显示或累加版本。浏览器实操及一秒字段计时未执行。


## 2026-12-02 · D23 移除 Coupons 页 Manage promotions 入口

- 需求与规格：按用户标记移除 Coupons 页面头部的 Manage promotions 按钮。开发清单和本版范围登记 D23，可开发；优惠券清单、导入和分群入口继续可用。
- 检查：已确认该按钮位于 coupon-parity.js 的 Coupons 页面头部，连接独立促销管理抽屉。本次仅移除所标记的页头入口，不改优惠券或促销数据。
- D23 实现：coupon-parity.js 删除 Coupons 页头部 Manage promotions 按钮，导入、分群和券清单入口保持原样。
- D23 范围更正：批注截图为 DTC。仅在 DTC 隐藏 Manage promotions；Amazon 保留该入口和 Record Amazon promotion 流程，以免移除未被批注的渠道操作。
- D23 实现更正：coupon-parity.js 按渠道渲染该入口；DTC 不显示，Amazon 保留。

## 2026-12-02 · D07 整理只读问卷详情页头

- 需求：用户在 SUR-001 详情标记了并排显示的四个入口，要求整理操作层级。已核对 D07「问卷启停与同一问卷判定实施」的权限及历史答卷约定。
- 规格：开发清单和本版范围已登记本次可开发项。复用详情面包屑和既有结果、预览、复制动作。桌面和手机验收页头层级、键盘操作、回列表和首题可见耗时。
- 红灯：在改页面前运行 survey-union.check.cjs 的 read-only survey header 用例，1161px 和 390px 均发现 3 个可见按钮，预期 2 个；旧页还单列了返回清单链接。
- 实现：resources.js 和 resources.css 让只读详情从 Survey 面包屑返回清单，以 View results 为主按钮，More 内的两个动作沿用当前问卷 ID。菜单支持鼠标、触控和键盘，预览关闭后回到触发按钮。
- 浏览器验收：`SURVEY_TEST_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/survey-union.check.cjs` 通过 23/23。1161px 和 390px 均在只读详情展开菜单，使用 Escape 和外部点击收起，预览返回后恢复焦点，查看 64 张填写卡并通过面包屑返回。补充从菜单实际复制为独立草稿后，以 `--test-name-pattern='read-only survey header'` 重跑，两种宽度均通过。
- 首屏实测：本地 Chromium 的 DTC 样例 SUR-001，首题「How do you usually brew coffee?」从直达、从清单点击到绘制分别为桌面 1440px 80ms、78ms，手机 390px 97ms、75ms。真实品牌非空数据留待联调。资源脚本和测试脚本的 Node 语法检查通过。

## 2026-12-02 · Points 动作积分的维度与配置方式

- 需求：核对 Points 是否需要按维度设置同一动作的分值，以及截图中未连接 Toki 时应出现的控件。
- 规格核对：沿用 Membership 和 Actions 的所有人默认值、会员等级例外、Shopify 与 Toki 前提。4178 已有按动作的 Tier rules 弹层，目前等级靠手输。开发清单和本版范围记录选已同步等级、只改每次及每卡上限、统一保存的交互提案。本次只更新规格。
- 2026-12-02 用户确认实施：本条取代上条的提案状态。开发清单及本版范围已标可开发。4178 的动作默认值和已同步等级例外统一保存，问卷行进入单份问卷配置。核对过既有会员同步、动作上限和问卷奖励字段。
- 红灯：修改页面前在 4178 运行 `node --test docs/design/brand-hub-v1.1/points-tiers.check.cjs`，3/3 按预期失败。旧页缺少 Configure in Survey，新增和既有规则都没有已同步等级选择框。resource-parity 和 resources 走查中的全局问卷编辑步骤改为验证 Tap a card，同时保留对旧问卷值的断言。
- 实现：resources.js 和 resources.css 将动作默认值放到首屏，手机按动作分组；问卷行前往 Survey。等级选择复用 Membership 同步记录，以等级 ID 保存，旧名称允许唯一匹配，已撤销的等级可移除。resource-operations.js 移除立即写入的旧弹层。hub.js 兼容旧 Points 分项读取，整页保存改为一次写入本地记录；保存失败保留草稿。仅涉及 4178 浏览器数据。
- 浏览器验收：`node --test docs/design/brand-hub-v1.1/points-tiers.check.cjs` 最终 3/3 通过。在独立浏览器上下文实际同步等级、选择 Regular、取消与 Apply、保存、刷新、移除及断连后重新连接。每日上限不足或浏览器写入失败时，旧值完整，修正后可重试。通过问卷行进入 Your first cup，将完成奖励设为 12、每卡上限设为 36，等待 Survey saved 后刷新，两个值均保留。
- 首屏：4178 DTC 样例、Chromium、无缓存业务页面，观察 Tap a card 已保存的 7 分及 1 条等级例外。桌面 1440px 直达 83ms、侧栏点击 40ms；手机 390px 直达 80ms、侧栏点击 41ms。真品牌的非空会员数据与 Toki 实际入账待联调。
- 回归：`HUB_RESOURCE_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/resource-parity.check.cjs`、`node docs/design/brand-hub-v1.1/resources.check.cjs`、`npm test -- --run tests/dashboard/admin-rewards.test.ts`（8/8）、`npm run typecheck`、语法与差异检查通过。另用现有本地积分计算函数复核：命中等级得 10 分，未命中或无等级得 5 分，移除后得 5 分，关闭动作得 0 分。

## 2026-12-02 · Points V2 四区配置

- 需求与范围：登记开发清单和本版范围。取代上条中的平铺动作、Configure in Survey、单券选择和 Save points，以及 4178 Shopify 详情的积分门槛输入。新版依据给出的四区前端规格，以本地演示验证待确认的四项业务规则。
- 可执行性：当前原型已提供五个动作、独立问卷及提交间隔、按来源的券目录、模拟授权与本地原子写入。旧 daily limit 是得分上限，继续在高级配置读取。生产接口没有 V2 所需的完整配置合同，本轮先交付现行 4178 Points 工作区，沿用已有数据库字段。
- 红灯：`node --test docs/design/brand-hub-v1.1/points-v2.check.cjs` 使用本地 Chromium 运行，四项均按预期失败。旧页区块顺序不符，且没有问卷配置、添加奖励或 Integrated Loyalty 控件。
- 实现：points.js/css 将计划、目录分组、问卷与高级设置抽屉、券门槛抽屉、样例预览和确认保存接到现有原型。resources.js、resource-operations.js 与 coupon-parity.js 复用 Points 的已保存规则作只读摘要，原有资源数据与流程保留。待跑对应原型与现有回归。
- 验收范围更新：按用户后续要求专注桌面自适应，纳入 1024、1280、1440、1920px 的页面、抽屉与保存栏。重启原型服务使新版静态资源在 4178 可访问。

## 2026-12-02 · Analytics overview 所选指标标题栏

- 需求与范围：用户在 4178 Overview 标记 Selected metrics 标题行并要求删除。已核对 D06 的指标库决定及样例标识要求；开发清单和本版范围登记为可开发。沿用共用渠道模板，保留指标卡、指标库配置及区域的无障碍名称。
- 浏览器操作：用 4178 Chromium 样例完成全部四区配置，验证问卷范围及覆盖、已导入优惠券搜索与重复拦截、门槛校验、过期券、奖励停用、样例同时解锁、模拟授权往返、发布取消与刷新；等级回归覆盖旧名称、断开重连及写入失败后的重试。视觉检查后调整桌面列宽、券搜索样式，并给所有可选券已绑定时增加原 Coupons 入口。
- 回归更正：Survey 旧行的提交间隔可以为空，恢复原校验口径，重新运行 8 项相关生命周期和编辑用例均通过。资源走查里的商品抽屉和 Coupons 走查里的促销入口断言与已生效的 D19/D23 对齐。
- 命令：`HUB_RESOURCE_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/points-v2.check.cjs` 最终 5/5。Points 等级回归 3/3、Operations 6/6、Survey 受影响用例 8/8，resource-parity、coupon-parity 和 resources 的浏览器走查通过。 `npm test -- --run tests/dashboard/admin-rewards.test.ts tests/dashboard/admin-coupons.test.ts tests/dashboard/admin-surveys.test.ts` 20/20，`npm run typecheck`、改动脚本 Node 语法检查和 `git diff --check` 通过。
- 首屏实测环境：本地 4178 DTC 样例，Chromium，冷浏览器上下文，无页面业务结果缓存。表中每格为直达 / 实际点击至绘制的耗时，单位 ms。四个桌面宽度的页面、编辑抽屉和保存栏均通过可见与无横向溢出检查。

| 桌面宽度 | Points · Tap a card 保存的 7 分 | Coupon 详情 · Morning ritual · 10% off | Survey 详情 · 首题 How do you usually brew coffee? |
| --- | ---: | ---: | ---: |
| 1024px | 98 / 64 | 83 / 51 | 86 / 64 |
| 1280px | 89 / 65 | 98 / 48 | 73 / 43 |
| 1440px | 80 / 65 | 96 / 44 | 78 / 41 |
| 1920px | 94 / 65 | 95 / 44 | 76 / 44 |

- 待验：真实品牌数据、第三方授权失败、生产积分发放与领取。预览保留已记录的四项演示口径。
- 红灯：实施前运行 `node docs/design/brand-hub-v1.1/settings-parity.check.cjs`；首张已选指标卡存在，断言旧标题行已移除时失败。
- 实现：insights.js 删除 Selected metrics 标题行，区域仍可通过读屏名称定位；将样例标记移至相邻的渠道归因说明。insights.css 调整卡片区内边距。

## 2026-12-02 · Points V2 桌面可读性与键盘操作

- 需求与可执行性：按用户要求用 ui-ux-pro-max 复查桌面 Points。现有三组动作各自重复列名，积分抽屉短内容把操作区留在中段。继续使用已验收的四区结构和现有品牌样式，登记共用表头、首字段焦点和底部编辑操作的验收范围。
- 红灯：桌面键盘用例修改前读取到 3 张表格，断言共用 1 张表时失败。
- 实现：points.js 将四组放进同一张有列标题的原生表格，在积分抽屉设置首字段焦点。points.css 收紧区块标题间距，表单区域可滚动，编辑按钮置于抽屉底部。
- 键盘复测：Chromium 搜索框有内容时第一次 Escape 默认清空搜索而未关闭抽屉。已在该券搜索框改为调用现有关闭流程，使 Escape 直接退出并返回新增按钮。
- 验收：在本地 4178 Chromium 实际查看 1024px 页面和抽屉，键盘打开、搜索、Escape 返回以及底部 Apply 可见性检查通过。核心文字与状态的 5 组颜色对比为 4.94:1 至 6.45:1。
- 首屏：以已保存的 Tap a card 7 分为终点，无页面业务缓存，1024、1280、1440、1920px 的直达 / 侧栏耗时分别为 99 / 93、87 / 65、86 / 65、86 / 65 ms。样例 Coupon 详情及 Survey 首题的同批回归也均在 1 秒内。
- 命令：`HUB_RESOURCE_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/points-v2.check.cjs docs/design/brand-hub-v1.1/points-tiers.check.cjs` 9/9，`node docs/design/brand-hub-v1.1/resources.check.cjs`、`npm run typecheck`、Node 语法和 `git diff --check` 通过。

## 2026-12-02 · Analyse 恢复早晨拉取版本

- 需求与规格：按 4178 侧栏批注恢复 Analyse。Git reflog 确认 09:43 拉取的 `a6fb092`，其 Admin Dashboard 将分析指标集中于一个本月看板。该提交未包含 4178 原型目录。开发清单与本版范围已追加恢复规格，取代本记录中 Analytics overview 所选指标标题栏及 D01/D06 的独立报表方案。4178 复用现有样例及按渠道保存的指标选择。
- 红灯：在本地 4178 运行 `HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/analyse-restore.check.cjs`，直达无法显示恢复后的 Analytics 看板，侧栏仍是七项报表分组。
- 实现：hub.js 将分析收为独立入口，旧地址保留。insights.js/css 复用已有指标目录、渠道存储和样例聚合，按早晨看板恢复本月家庭趋势、收入摘要及分组指标。Dashboard 与 Survey 仍可进入分析。正式后台和数据库没有这项变更。
- 标题栏验收更正：并行恢复的 Analyse 规格取代旧 Overview 的标题容器、统计周期与侧栏入口。原红灯断言迁至当前 analyse-restore 浏览器测试，按同一用户可见结果核对旧 Overview 地址无 Selected metrics 标题且 Active Household 数值可见。沿用新版的报表样例来源说明。
- 验收：本地 4178，Chromium 1161×960，每个直达和侧栏场景使用各自的新浏览器上下文。实际从 Coupons 点击 Analytics，观察对应渠道本月 Active Household 绘制。DTC 样例 262，直达 145 ms，切换 78 ms。Amazon 样例 243，直达 87 ms，切换 45 ms。390×844 从手机菜单进入可见首字段且无横向溢出。
- 浏览器操作：两个渠道各走七条旧地址。DTC 增加 Search volume、移除 Cumulative revenue、调整家庭指标顺序，保存刷新后核对。Amazon 单独保存 Amazon jump，并核对 DTC 布局仍保留。实走 Load sample data 和 Run scheduled update、Coupons 与 Survey 结果入口、Settings 渠道追踪及返回。专项 4/4，Survey 受影响用例 1/1，Coupons、Insights、Settings 浏览器回归通过。按新规格更新被取代的报表断言，并把既有设置测试定位器对齐到当前页面可见名称和入口。
- 命令：`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/analyse-restore.check.cjs`，`SURVEY_TEST_ORIGIN=http://127.0.0.1:4178 node --test --test-name-pattern='results retain the answered wording' docs/design/brand-hub-v1.1/survey-union.check.cjs`，`COUPON_CHECK_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/coupon-parity.check.cjs`，`node docs/design/brand-hub-v1.1/insights.check.cjs --browser`，`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/settings-parity.check.cjs --browser`。
- `npm test -- --run tests/dashboard/metric-library.test.ts tests/dashboard/brand-admin-nav.test.ts tests/hommio/dashboard-facts.test.ts tests/hommio/dashboard-read.test.ts` 17/17，`npm run typecheck`、Node 语法检查及 `git diff --check` 通过。验收环境使用样例。真实非空品牌指标和归因数据仍待生产环境验证。

## 2026-12-02 · D19 单个商品编辑移除 UTM

- 需求与规格：按 4178 Products 编辑抽屉批注，移除 UTM campaign 及展开 Shopify 商品信息后的 Channel UTM，采用 D09 的渠道级只读追踪。已查 D19 商品抽屉和 D09 追踪的既有决定。沿用原保存记录和跳转拼接，开发清单与本版范围已补充桌面、手机及首屏字段验收。
- 红灯：`HUB_RESOURCE_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/resources.check.cjs --product-browser` 在改动前运行，Daybreak blend 已打开，浏览器找到 1 个 UTM campaign 输入，预期为 0。
- 实现：resources.js 移除商品编辑输入及对应保存赋值，保留原商品记录上的追踪字段。resource-operations.js 移除 Shopify 商品资料里的只读 UTM 信息，沿用商品链接拼接。专项测试取代综合资源检查里已取消的 UTM 编辑操作。
- 浏览器验收：在 4178 的全新 Chromium 上下文用 DTC 样例实际直接打开商品深链接及从清单点击。Daybreak blend 的 Product name 已保存值在 1161×960 桌面直达 129 ms、列表点击 63 ms，390×844 手机直达 91 ms、列表点击 61 ms。两种宽度均展开 Shopify 信息核对无 UTM，编辑名称、标签、购买地址后保存并刷新。Open product 链接保留原有 utm_source、旧 utm_campaign 和新购买地址的 variant，Shopify settings 仍显示只读渠道 UTM。
- 命令：`HUB_RESOURCE_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/resources.check.cjs --product-browser` 通过，`npm test -- --run tests/dashboard/admin-products.test.ts` 3/3。`npm run typecheck`、改动脚本的 Node 语法检查和 `git diff --check` 通过。真实 Shopify 商品数据仍待对应环境验收。
- 标题栏实测：`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/analyse-restore.check.cjs` 4/4 通过。浏览器在两个渠道的旧 Overview 地址均确认标题消失、指标数值可见，并验证指标库增减和保存。当前看板样例首屏的 Active Household：DTC 262，直达 106ms、侧栏 64ms；Amazon 243，直达 84ms、侧栏 46ms。手机菜单走查、类型和差异检查通过。生产非空数据待验。

## 2026-12-02 · D19 移除 DTC 商品清单详情入口

- 需求与规格：按 4178 Products 首行右侧箭头批注，去掉 DTC 清单的详情操作列和同一抽屉的整行点击。开发清单与本版范围已登记。此决定取代上一条 D19 的抽屉列表点击验收，原详情链接继续走查。保留搜索、同步、商品选择器和 Amazon 目录交互。
- 红灯：`HUB_RESOURCE_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/resources.check.cjs --product-browser` 在改动前打开 DTC 商品列表，4 条默认样例仍各有一个详情按钮，预期为 0。
- 实现：resources.js 仅在 DTC 商品清单省去操作表头、单元格和行点击属性，保留表格数据及过滤字段。resources.css 把可点击行的光标和悬停样式限于有动作的行。详情链接、保存与共享列表的其他操作沿用原路径。
- 浏览器验收：本地 4178，Chromium 新上下文，DTC 首条样例 Daybreak blend。1161×960 商品列表直达 147 ms、侧栏点击 128 ms，390×844 直达 93 ms、侧栏点击 373 ms。两种宽度均核对清单 7 列、无详情按钮，点击商品名称不开抽屉，按 SKU 搜索和清除有效。商品深链接首字段桌面 116 ms、手机 99 ms，桌面验证编辑保存及原跳转参数。另实际完成桌面样例同步并打开 Community、Amazon 各自的详情。真实 Shopify 目录仍待对应环境验证。
- 命令：`HUB_RESOURCE_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/resources.check.cjs --product-browser` 通过。`npm test -- --run tests/dashboard/admin-products.test.ts` 3/3，`npm run typecheck`、Node 语法检查和 `git diff --check` 通过。

## 2026-12-02 · Points 删除消费者预览和动作 Configure

- 已核对 Points V2 四区和桌面键盘操作记录。用户确认移除整个消费者预览及入口，且所有动作的 Configure（包括问卷）都删除。已在开发清单及本版范围登记新决定，保留行内编辑、券门槛、旧配置与发布。
- 红灯：改页面前运行 points-v2.check.cjs 的 three sections 与 desktop earning rules 用例。前者实际多出 Consumer Preview，后者实际发现 5 个 Configure；2/2 按预期失败。
- 实现：points.js 删除预览渲染、余额模拟、所有动作 Configure 和对应抽屉事件，切换积分模式及编辑券后不再刷新预览。points.css 移除这些区域的样式，四列表格重排并适配手机。已有积分上限的校验给出可在表格内填写的数值。走查按新范围验证历史会员／问卷配置保留、行内保存与优惠券抽屉。
- 浏览器验收：4178 独立 DTC 样例会话中，确认两种积分模式都无预览，五个动作共有四列、零个 Configure；用键盘在分值和每日次数间切换，修改并发布后刷新、编辑券门槛、模拟写入失败后重试均通过。历史会员等级、问卷范围和分值覆盖均保留。
- 首屏：观察已保存的 Tap a card 7 分。1024、1280、1440、1920px 直达／侧栏分别为 104／65、87／65、88／49、77／45ms；390px 手机同时显示旧等级摘要，直达 88ms、侧栏 30ms。限本地样例，生产数据待验。
- 命令：`HUB_RESOURCE_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/points-v2.check.cjs docs/design/brand-hub-v1.1/points-tiers.check.cjs` 9/9 通过。resource-parity.check.cjs 浏览器走查、resources.check.cjs 静态检查、`npm run typecheck` 及 `git diff --check` 通过。

## 2026-12-02 · Points 优惠券解锁规则改表格

- 用户在 4178 的 Coupon Unlock Rules 框选券卡片网格，要求用表格展示。已核对 Points V2 的券来源、门槛编辑及三块布局决定，在开发清单与本版范围登记此次可开发变更。
- 红灯：改实现前运行 points-v2.check.cjs 的 Coupon unlock table 浏览器用例，旧页面的券卡片能加载，但找不到名为 Coupon Unlock Rules 的表格。
- 实现：points.js 以原生行列展示每条券规则，券名作行标题。列表与编辑抽屉共用来源、库存、有效期及每户上限的格式。已有领取上限时增加对应列，来源缺失的规则继续显示和可编辑。points.css 复用资源表格样式，窄屏在表内滚动。
- 浏览器验收：4178 DTC 非空样例中，逐行核对券名、门槛、状态、来源、库存、有效期和每户上限，把 Morning ritual · 10% off 的门槛从 100 改为 125，发布刷新后仍为 125，同表另一张券保留 0 分。验证缺失来源、空规则、Toki 管理态及 390px 表内滚动后打开正确行的编辑抽屉。
- 可见耗时：直接打开／从侧栏进入到滚至已保存的 125 分并绘制，1161px 为 123／65ms，390px 为 131／90ms。本地 Chromium 使用样例券，真实品牌非空记录待验。命令 `HUB_RESOURCE_ORIGIN=http://127.0.0.1:4178 node --test --test-name-pattern='Coupon unlock table|Coupon drawers|Integrated Loyalty' docs/design/brand-hub-v1.1/points-v2.check.cjs` 3/3 通过；资源静态检查、`npm run typecheck` 和 `git diff --check` 通过。

## 2026-12-02 · Analytics 指标库全选

- 需求与规格：用户在 Dashboard metric library 批注添加全选。已核对 Analyse 的渠道隔离、指标排序和持久化规则，开发清单与本版范围已登记。全选追加缺少的指标，清空及单选均使用原草稿。
- 红灯：修改实现前运行 analyse-restore.check.cjs，原有 4 项通过，新增场景在指标库中找不到 Select all 复选框，按预期失败。
- 实现：insights.js 在指标分组前加入原生三态复选框，使用当前渠道目录追加缺项；再次点击清空草稿，单选后同步更新全选状态，键盘操作后保留焦点。insights.css 让全选与原说明在窄屏可换行。
- 验收：4178 Chromium 桌面及手机实际操作部分选中、键盘全选、单项取消、全选后清空、Cancel／Escape 退出、保存与刷新。DTC 已选顺序保留，Amazon 全选仅含本渠道指标；保存空选择后刷新仍为空，DTC 的选择独立保留。
- 首屏：本月 Active Household 样例 DTC 262、Amazon 243；直达／侧栏到绘制分别为 146／62ms、88／43ms。生产品牌的非空指标待验。命令 `HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/analyse-restore.check.cjs` 5/5 通过；settings-parity.check.cjs、`npm run typecheck` 和 `git diff --check` 通过。

## 2026-12-02 · D09 · Amazon Tracking 移除查看实时追踪按钮

- 需求与规格：用户要求删除 4178 Amazon Tracking 面板内标注的「View live tracking」。已核对上文 D09「Shopify 设置内查看 Tracking」的共用面板和渠道判断，在开发清单及本版范围登记。原 D09 的 DTC 链接及 UTM、Amazon 归因标签和页面下方的原工作区入口继续沿用。
- 红灯：在 `settings-parity.check.cjs` 增加按渠道区分的断言，修改实现前运行 `node docs/design/brand-hub-v1.1/settings-parity.check.cjs`，因 Amazon 面板仍显示「View live tracking」而按预期失败。
- 实现：`insights.js` 按已有渠道判断生成按钮和对应容器，仅 DTC 面板渲染。归因字段、路由和数据读取沿用现有实现。
- 浏览器验收：本地 4178 的 Chromium 新上下文中，直达 Amazon Tracking 和点击入口后均见到只读样例标签 `tag=hommio-20`，面板无该按钮，原工作区入口仍可见。直达／点击到字段绘制，1280×900 为 97／43 毫秒（侧栏），390×844 为 75／43 毫秒（Integrations 页内入口）。切到 DTC 后，Shopify settings 仍显示 `utm_source=hommio`，原链接地址为 `http://localhost:8080/tracking`。真实商户数据待验。
- 命令：`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/settings-parity.check.cjs --browser`、`node docs/design/brand-hub-v1.1/settings-parity.check.cjs`、两份改动脚本的 `node --check` 及 `git diff --check` 均通过。

## 2026-12-02 · D09 · Shopify settings 移除查看实时追踪按钮

- 需求与规格：用户在 4178 Shopify settings 批注删除 DTC 追踪面板的「View live tracking」。开发清单和本版范围已登记，取代原 D09 和上一条 Amazon Tracking 记录中保留 DTC 按钮的决定。只读 UTM、旧书签跳转以及同页两处 Shopify 配置入口继续可用。
- 红灯：修改渲染前执行 `node docs/design/brand-hub-v1.1/settings-parity.check.cjs`，新增断言因 Shopify settings 仍输出「View live tracking」而按预期失败。
- 实现：`insights.js` 从共用追踪面板删除按钮及容器。`settings-parity.check.cjs` 核对桌面和手机的两种导航方式，并验证两条 Shopify 配置链接及旧书签。
- 浏览器验收：4178 的 Chromium 新上下文中，桌面 1280×900、手机 390×844 均验证按钮已删除且只读样例值 `utm_source=hommio` 可见。直达／从 Integrations 点击到绘制分别为 91／47 毫秒、86／36 毫秒。已检查商家授权与消费者登录配置入口地址，旧 Tracking 书签保留查询参数，浏览器后退可返回。Amazon 面板也复验了只读归因标签、无按钮和原工作区入口。真实商户数据待验。
- 命令：`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/settings-parity.check.cjs --browser`、`node docs/design/brand-hub-v1.1/settings-parity.check.cjs`、两份脚本的 `node --check` 及 `git diff --check` 均通过。

## 2026-12-02 · Analytics 时间段和 Batch 筛选

- 需求与范围：用户在 Analytics 页头要求按时间段和 Batch 查看数据。已核对 Analyse、本月默认口径、物理批次以及渠道归因边界。开发清单和本版范围已登记可开发项，沿用当前样例与指标库。
- 红灯：开始改实现前单独运行 analyse-restore.check.cjs 的 date range and physical batch 浏览器用例，旧页面找不到 Date range 控件，按预期失败。

## 2026-12-02 · D05 Campaign Experience 的 Banner 文案

- 需求与规格：按 4178 的 CMP-013 产品推荐标题批注，将 Campaign Experience 中的 Product Recommendation 显示为 Banner。复用 D05/D06 的多商品覆盖，已登记开发清单和本版范围。此轮验收以活动名及已有商品名为可见字段。
- 红灯：本地 4178 Chromium 由活动列表进入 Morning ritual，再切到 Experience。1161px、390px 两个新增断言均因 Banner 标题数量为 0 失败。
- 实现：magnets.js 在 Campaign 的商品覆盖行使用 Banner 作标题，沿用 product 键、原商品选择器和批次标题。magnets-parity.check.cjs 核对活动的显示名、草稿及既有多商品流程。
- 浏览器验收：Chromium 4178 的 Morning ritual 样例。1161×930 活动名直达 95 ms、从列表点击 45 ms，Experience 点击至 Daybreak blend 绘制 33 ms。390×930 分别为 87、46、32 ms。两种宽度确认 Banner、原覆盖勾选和原选商品。DTC 多商品、审核预览和发布，以及 Amazon 商品与优惠选择用例也通过。真实目录留待对应环境验收。
- 命令：`BRAND_HUB_PREVIEW_URL=http://127.0.0.1:4178 node --test --test-name-pattern='campaign Experience shows Banner|campaign saves exact minute|Amazon campaign phones' docs/design/brand-hub-v1.1/magnets-parity.check.cjs` 4/4。`npm test -- --run tests/dashboard/admin-campaigns.test.ts` 11/11。`npm run typecheck`、Node 语法检查和 `git diff --check` 通过。
- 实现：magnets.js 向分析页提供当前渠道实际箱号与 SN 对应关系；insights.js/css 在看板顶部增加日期、批次及应用操作，按筛选后的事件计算总数、逐日趋势与选配指标。渠道收入只随日期变化，自定义日期及批次写入 URL。首次浏览器复测发现原生下拉框的标签文本包含选项，已给两个控件明确可访问名称。
- Analytics 筛选验收：4178 DTC、Amazon 样例及手机宽度操作通过。逐箱核对近 7 天的活跃家庭数之和等于全部批次；核对单日首尾包含、无活动、失效批次、自定义起止颠倒、渠道级收入、指标库变更后继续沿用筛选，以及刷新、重置、浏览器后退。
- Analytics 首屏：1161px Chromium 本月 Active Household，DTC 262 直达／侧栏 189／59ms，Amazon 243 为 86／43ms。直接打开 DTC 指定 BATCH-1048-01 近 7 天到 37 户绘制为 86ms。390px 完成 Amazon 批次筛选，无整页横向溢出。当前为非空样例，真实品牌数据待验。
- 命令：`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/analyse-restore.check.cjs` 6/6。settings-parity.check.cjs、insights.check.cjs、`npm run typecheck`、JS 语法和 `git diff --check` 通过。

## 2026-12-02 · Campaign 的 Banner 排序与问卷发券

- 规格确认：用户确认同一持卡人命中的生效 Campaign 按活动优先级排入 5 个 Banner 位置，以及持卡人完成指定问卷后自动发券、与兑换分开。开发清单和本版范围已记录 Banner 与问卷发券两组配置，取代 D05 六项均可单独覆盖的活动设计。单活动配置一张图和一个跳转链接，问卷与券成组选择。本轮只记录业务规则，展示与用户旅程待讨论。
- 开发方案：梳理 4178 编辑器、正式 Campaign API、消费端轮播、开发态预览桥接、问卷提交与既有券码池。实施提案写入 docs/plans/2026-12-02-campaign-banner-survey-coupon.md，开发清单和本版范围已链接。方案保留已确认规则，注明同优先级、同问卷多活动及跨次发放口径待确认。

## 2026-12-02 · D23 移除 DTC Coupons 页头的 Segment coupons

- 需求与规格：按用户标记删除 DTC Coupons 页头的 Segment coupons 链接，取代 D23 先前保留该链接的决定。已更新开发清单和本版范围；本次仅涉及入口，验收导入菜单、库存清单和首条券名的可见时间。
- 失败测试：在 coupon-parity.check.cjs 为 DTC 页头添加精确链接断言。对 4178 实跑时找到 1 个 Segment coupons 链接，预期为 0，测试按预期失败。
- 实现：coupon-parity.js 删除生成该链接的分支，复用现有的导入、列表与详情交互。
- 浏览器走查：`COUPON_CHECK_ORIGIN=http://127.0.0.1:4178 node docs/design/brand-hub-v1.1/coupon-parity.check.cjs` 通过。DTC 页头已无该链接，实点 Import coupons 进入 Excel 导入，点击库存清单可打开详情。Chromium 桌面下，首条样例券 Morning ritual · 10% off 直达 66ms、侧栏进入 30ms。真实品牌非空数据待验。类型检查 `npm run typecheck` 和 `git diff --check` 通过。
- 规则更正：用户要求在配置侧防止同一问卷同时参与多个活动，并让问卷只填写一次。开发清单、本版范围和开发方案按 Campaign 问卷登记，同品牌、同渠道的同一问卷在活动时间重叠时阻止重复绑定发布。同一 SN 按 Survey ID 只接受一次正式答卷，完成后收起入口，发券重试复用该提交。取代开发方案原先按优先级发券和按券限额允许跨次发放的建议。

## 2026-12-02 · Campaign Banner 与问卷自动发券实施

- 需求与规格：用户确认按开发方案开发，开发清单登记可开发。先验证 4178 草稿、实时预览与发布校验，再接正式 Campaign、消费者显示、问卷单次提交和既有券码池。已核对 D05、D21、D22 与最新发券规则。
- 红灯：4178 Chromium 专项进入 Experience 后找不到 Survey reward。旧编辑器仍展示独立覆盖项，无法完成问卷与券的成组配置。
- 4178：Campaign 编辑器已接入商品合图、单链接及问卷券绑定，发布校验覆盖成组填写和同问卷排期冲突。专项浏览器用例已从红转绿，实际保存草稿并重开核对。已有批次编辑使用原入口。
- 正式后台红灯：新增前五 Banner 和重叠问卷用例，旧服务拒绝只有 Banner 的内容。领域用例已通过，正式持久化、消费者接口和发券联调继续实施。

## 2026-12-02 · Analytics 替换侧栏 Dashboard

- 需求与规格：按 Amazon Coupons 的批注更新开发清单和本版范围，调整此前 Analyse 单一入口的位置。主菜单首项为 Analytics，两个渠道共用导航配置，保留原 Dashboard 地址与设置旅程。
- 失败测试：在 4178 运行 analyse-restore.check.cjs 的桌面 DTC、Amazon 和手机菜单用例。三项均报告第一项实际为 Dashboard，预期 Analytics。
- 实现：hub.js 将既有 Analytics 菜单配置移至首项，删除单独拼接的 Dashboard 菜单。journeys.check.cjs 改由品牌标识返回旧 Dashboard；identity.journey.check.cjs 改从 Analytics 回到品牌设置。
- 实际操作：4178 Chromium 从 DTC、Amazon Coupons 点击首项 Analytics，确认选中状态和渠道业务值。1161×960 下，本月 Active Household 样例 DTC 262 户，直达／侧栏 182／73 ms；Amazon 243 户，97／48 ms。390×844 展开菜单并点击首项后字段可见。真实品牌数据待验。
- 命令：`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/analyse-restore.check.cjs` 通过 6 项；`node --test --test-name-pattern='Dashboard offers setup destinations' docs/design/brand-hub-v1.1/journeys.check.cjs` 通过 1 项；`npm run typecheck`、`git diff --check` 通过。

## 2026-12-02 · Preview & publish 清单改为两个标签

- 需求与规格：依据 Amazon Preview & publish 的页面批注，在开发清单和本版范围登记可开发项。更新 D01/D06 发布入口的展示方式，共用一块区域切换活动与批次，复用既有详情和发布流程。
- 失败测试：在 operations.check.cjs 增加 Amazon 桌面、DTC 手机两个真实浏览器用例。改实现前在 4178 运行，两项均在标签数量检查处失败，实际 0，预期 2。
- 实现：operations.js、operations.css 使用现有标签样式和清单行，增加选中态、方向键切换及 URL 恢复。magnets.js 复用原有活动和批次记录，按选中的类型取数，打开本页无需计算投放人群。

- 首轮验收：operations.check.cjs 的 8 项浏览器用例、类型检查和差异格式检查通过。Amazon 样例首条活动名直达 158 ms、侧栏 30 ms、切换到批次编号 31 ms；DTC 手机批次直达 106 ms、侧栏活动名 41 ms、切换批次 30 ms。单独对照 magnets.check.cjs，该套件在已提交版本与本地均有同样的 9 项失败，包括历史版本断言和预览测试替身缺少方法。

## 2026-12-02 · 从运营配置侧栏移除 Preview & publish

- 需求与规格：用户圈选侧栏子项。已在开发清单与本版范围更新 D08 及上一条双标签清单的侧栏入口约定，保留既有发布地址、面包屑和 Setup Status 发布任务。
- 失败测试：operations.check.cjs 等待运营配置菜单可见后检查完整子项，4178 桌面与手机实际均多出第三项 Preview & publish。

## 2026-12-02 · Campaign Banner 支持上传与 AI 生成

- 需求与规格：按 Campaign Experience 图片批注更新开发清单和本版范围。取代「Campaign Banner 与问卷自动发券实施」中的商品自动合图编辑流程。运营可上传成图或从描述生成，预览区展示当前选定的一张图。已有图和单链接继续使用。
- 失败测试：在 4178 的 Amazon Campaign 进入 Experience，新增专项用例等待 Upload Banner image 时失败，旧区域只有选商品入口。
- 实现：4178 图片区新增 Upload image 和 Generate with AI，上传和 AI 结果复用同一张预览图。正式 Campaign 编辑器与图片接口复用既有资产表和归属校验，支持有图、无目录商品的发布。预览服务已重启以加载本地 AI 路由。
- 实际操作：4178 Amazon 样例上传、保存并刷新，确认图片恢复；用受控 AI 返回替换，模拟失败后仍保留新图和原链接。发布后 Banner 图直达 57 ms、活动清单点击 30 ms。原 DTC 商品图在桌面和手机切到 Experience 后各 32 ms 可见。真实品牌数据、正式后台存储操作及真实 AI 提供方待验，本机未配置 `OPENAI_API_KEY`。
- 验证：`node --test --test-name-pattern='Campaign Banner can upload a finished image|campaign Experience shows the saved legacy Banner' docs/design/brand-hub-v1.1/magnets-parity.check.cjs` 通过 3 项。`npm run typecheck` 和 `npm test -- --run tests/dashboard/admin-campaigns.test.ts -t 'orders the first five eligible Banners'` 通过。
- 实现与走查：hub.js 从共用侧栏移除发布清单，并为原地址保留面包屑。桌面 Amazon、手机 DTC 实际确认菜单只列 Batches 和 Campaigns；从 Setup Status 进入发布清单、切换标签、打开两类详情、后退及刷新均通过。
- 首屏和命令：4178 非空样例，1161px Amazon 直达活动 Morning ritual 173 ms、点击发布任务 31 ms、切换到批次编号 31 ms；390px DTC 直达批次 BATCH-1048-01 为 94 ms、点击发布任务到活动名 31 ms、切换批次 32 ms。真实品牌待验。`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/operations.check.cjs` 8/8；`npm run typecheck` 和 `git diff --check` 通过。

## 2026-12-02 · D09 Amazon 集成卡片与 Tracking

- 需求与规格：按 4178 Amazon Integrations 的两处批注，已在开发清单和本版范围登记。使用 DTC 同款卡片布局，把只读 Tracking 并入 Amazon settings，取代此前 D09 保留 Amazon 独立 Tracking 页入口的决定。两渠道既有归因值、旧书签及连接流程继续可用。
- 失败测试：settings-parity.check.cjs 在 4178 浏览器实测时，Amazon 卡片标题贴边，卡片内边距断言失败。另运行页面测试，Amazon settings 缺少 Attribution tag，断言按预期失败。

## 2026-12-02 · Campaign Audience 条件来源

- 需求与规格：按用户确认，4178 Campaign Audience 移除原独立来源状态卡片，运营从 Attribute 旁核对当前条件的来源。保留右侧受众估算与既有属性可选范围。已登记开发清单和本版范围。
- 失败测试：4178 Chromium 从 Amazon 已保存活动进入 Audience，独立来源卡片仍出现，专项断言预期 0 张，实际 1 张。
- 实现与实际操作：`magnets.js` 从现有属性定义读取来源，在 Attribute 旁显示。4178 Chromium 实际打开 Amazon 活动，确认显示 Hommio behavioral data 与受众估算。切到 DTC 的 Klaviyo 样例属性后，来源随选项更新。
- 验证：`node --test --test-name-pattern='Campaign Audience shows the selected attribute source' docs/design/brand-hub-v1.1/magnets-parity.check.cjs` 1 项通过。1161px 下 Amazon 已保存条件直达 177 ms、列表点击 79 ms，切到 Audience 后来源与匹配户数 64 ms。数据为 4178 非空样例。相关文件 `git diff --check` 通过。

## 2026-12-02 · Campaigns 列表显示 Banner 顺位

- 规格：按用户圈选的 Priority 表头更新开发清单与本版范围，沿用已确定的 Banner 相对顺序和已保存的数值。

## 2026-12-02 · Campaign Banner 两步向导

- 需求与规格：按 4178 图片区批注，已登记可开发。取代「Campaign Banner 支持上传与 AI 生成」中的左右栏布局，将 Banner 标题和图片放在同一列，先配图片再配链接。沿用图片预览、草稿与发布校验。
- 失败测试：4178 Chromium 进入 Experience 后找不到 Banner steps 导航和第 1 步，证明旧布局没有顺序配置。
- 实现与实际操作：`magnets.js` 和 `magnets.css` 把标题、步骤导航和图片预览对齐在同列。实际选择图片后进入链接步骤，返回时查看已附链接的图片，保存重开后两步的内容及所选券均能恢复。手机专项走通图片、链接及问卷券配置。AI 替换使用受控响应。
- 验证：`node --test --test-name-pattern='Campaign Banner wizard walks through image and link|Campaign Banner can upload a finished image|Amazon campaign phones can choose a Banner image' docs/design/brand-hub-v1.1/magnets-parity.check.cjs` 3 项通过，相关文件 `git diff --check` 通过。4178 Amazon 桌面样例的已保存活动名称直达 57 ms、列表点击 31 ms，Banner 图和链接切换各 32 ms。验证使用 4178 样例。

## 2026-12-02 · Banner 图片步骤移除重复顺序列表

- 需求与规格：按图片区列表行批注登记开发清单及本版范围，删除「Campaign Banner 两步向导」第 1 步底部重复列出的活动名称与优先级，继续显示对应图片的顺位提示。
- 失败测试：4178 Amazon 样例的 Banner 图片步骤包含 2 个活动顺序列表项，专项预期为 0。
- 实现与验证：`magnets.js` 移除列表渲染，`magnets.css` 移除对应样式。4178 Chromium 从活动列表进入样例草稿，确认图片步骤仍显示顺位提示，重复行已移除，并走通链接步骤。`node --test --test-name-pattern='Campaign Banner wizard walks through image and link' docs/design/brand-hub-v1.1/magnets-parity.check.cjs` 1 项通过，相关文件 `git diff --check` 通过。1161px 下活动名直达 58 ms、列表点击 32 ms，图片和保存链接切换各 32 ms。

## 2026-12-02 · Campaign Review 内嵌消费者预览

- 需求与规格：按 Review & Publish 的两处批注登记可开发。取代原 Review 的 Experience summary、固定 Validation 清单与独立预览入口，直接嵌入可操作的预览。保留基本信息、受众摘要及点击发布时的现有检查。
- 失败测试：4178 Chromium 打开已保存 Amazon 活动，Review 仍出现一张 Validation 卡片，新增断言预期 0 张。
- 实现：`magnets.js` 将 Basic information、Audience summary 和预览放到同一页，`consumer-preview.js` 复用 9:16 消费者 iframe 的内嵌模式。`magnets.css` 更新同列布局并移除旧清单样式。图片、链接和奖励仍随活动草稿读取。
- 实际操作：4178 Amazon 样例从已保存活动和草稿进入 Review，同页切换样例卡，在 5173 的消费者画面内操作两张 Banner 的轮播。缺少链接时点击 Publish campaign 会给出缺项；手机完成样例券配对后能打开发布确认。1161px 下已保存匹配条件直达 191 ms、列表点击 138 ms，受众人数在切到 Review 后 51 ms 可见。验证数据为 4178 样例。
- 验证：`CAMPAIGN_LIVE_PREVIEW=1 node --test --test-name-pattern='Campaign Review embeds an interactive consumer preview' docs/design/brand-hub-v1.1/magnets-parity.check.cjs` 通过 1 项。相同设置下运行 `campaign saves exact minute|Campaign Banner wizard walks|Campaign Banner can upload|scheduled campaigns can choose|equal-priority household campaigns|Amazon campaign phones` 通过 6 项。相关文件 `git diff --check` 通过。

## 2026-12-02 · Campaign 与 Brand identity 共用消费者预览地址

- 需求与规格：按 Campaign 内嵌消费者画面批注登记。取代活动预览单独选用环回地址的做法，直接复用 Brand identity Live preview 已使用的消费者首页。当前开发机已确认该首页可读。
- 失败测试：4178 Amazon 浏览器测试对比两个画面的实际地址，Campaign 为 `http://127.0.0.1:5173/`，Brand identity 为 `http://192.168.8.192:5173/`。
- 实现与验证：`consumer-preview.js` 让内嵌画面、Open consumer app 与重连使用同一消费者首页。4178 桌面 Amazon 样例核对两个地址一致，在 Campaign 看到样例 Banner，并从预览内切换到 Community。已保存匹配条件直达 139 ms、列表点击 99 ms。`node --test --test-name-pattern='Campaign and Brand identity Live Preview use the same consumer link' docs/design/brand-hub-v1.1/magnets-parity.check.cjs` 1 项通过。

## 2026-12-02 · Campaign 预览保留完整 For You 首页

- 需求与规格：用户反馈画面没有变化。实际检查 Amazon `CMP-013` 与 Brand identity，确认两处地址相同；前者收到活动 Banner 后移除了商品主图、购买按钮、优惠券和推荐。登记在现有消费者首页中预览活动 Banner，补充上一条仅核对入口的验收。
- 失败测试：Brand identity 的 Use Coupons 可见；同一地址的 Campaign 画面加载 Banner 后，浏览器找不到 More Mosh。
- 实现与实际操作：消费者项目的 `CampaignDelivery.tsx`、`Recommendation.tsx`、`mosh.css` 和入口将开发预览 Banner 嵌到正常 For You 首页。直接在用户当前的 4178 Amazon `CMP-013` 确认 La Mesa single origin 与 MOSH 商品主图、Buy it now、Use Coupons 和 More Mosh 同时显示。
- 验证：`node --test --test-name-pattern='Campaign and Brand identity Live Preview use the same consumer link' docs/design/brand-hub-v1.1/magnets-parity.check.cjs` 通过 1 项，用户页面的样例内容另行实际确认。1161px 下样例活动匹配条件直达 120 ms、列表点击 97 ms。消费者项目 `npm run build` 通过。

## 2026-12-02 · Campaign Banner 一键生成和 3:4

- 需求与规格：按图片生成入口的批注登记。取代「Campaign Banner 支持上传与 AI 生成」中品牌填图像描述的做法。平台使用服务端预设提示词，点击后结果直接替换当前图。上传、生成和预览采用 3:4 竖图。
- 失败测试：4178 上传图实际宽高比为 2，专项要求 0.75；服务端测试在省略用户描述时拒绝生成。
- 实现：4178 和正式编辑器的 Generate with AI 直接调用服务端。`campaign-banner.service.ts` 使用内置提示词，可由 `CAMPAIGN_BANNER_AI_PROMPT` 覆盖；上传、生成和消费者轮播统一为 3:4，已有横图完整显示。4178 服务已重启。
- 实际操作与验证：4178 Amazon 样例上传横图后得到 3:4 文件，单次点击替换图，模拟失败后保留当前图片与链接。真实消费者 iframe 显示 3:4。已保存活动名直达 70 ms、列表点击 33 ms；样例匹配条件直达 126 ms、列表点击 114 ms。`node --test --test-name-pattern='Campaign Banner uploads and generates 3:4 artwork|Campaign and Brand identity Live Preview use the same consumer link' docs/design/brand-hub-v1.1/magnets-parity.check.cjs` 通过 2 项；`npm run build` 及 `npm test -- tests/dashboard/campaign-banner.test.ts` 通过。真实生成待配置 `OPENAI_API_KEY`，本轮使用受控响应。

## 2026-12-03 · Toki 连接后显示设置入口

- 拉取与规格：品牌后台 `main` 快进至 `origin/main` 的 `828cd58`，逐个核对当前工作文件保持原样。按 Integrations 批注登记 Toki 连接后才出现设置入口，补充「D17 Integrations 移除重复重连入口」。
- 失败测试：在 4178 的 DTC 样例从未连接状态打开 Integrations，仍存在 1 个 Toki / Loyalty settings 链接，专项预期为 0。
- 实现与验证：`insights.js` 依据已有连接状态显示 Toki 设置入口。4178 Chromium 实际完成 Connect、打开 Settings、Disconnect，断开后恢复为仅显示 Connect。DTC 样例状态 1161px 直达 173 ms、侧栏点击 33 ms。`node --test docs/design/brand-hub-v1.1/toki-settings.check.cjs` 1 项通过，相关文件 `git diff --check` 通过。

## 2026-12-03 · Community 列出可绑定官方账户

- 需求与规格：按 Community 官方账户区域批注登记可开发。DTC 卡片列出已定义的 Instagram 和 X，未连接显示 Connect，已连接显示账户或状态。4178 复用 Integrations 的模拟连接，与已有书面授权和渠道规则相衔接。
- 失败测试：4178 Chromium 打开 DTC Community，旧 Official account 面板内的 X 数量为 0，预期为 1。
- 实现与验证：`resources.js` 读取 `insights.js` 的官方账户平台与现有连接状态，`resources.css` 支持两行及操作换行。4178 Chromium 从 Community 连接 X、刷新保留连接、从 Integrations 断开并返回，确认恢复 Connect。Amazon 样例继续显示评价。DTC 已绑定 Instagram 账号在 1161px 直达 173 ms、侧栏进入 63 ms。`node --test docs/design/brand-hub-v1.1/community-accounts.check.cjs` 1 项通过，相关文件 `git diff --check` 通过。连接为本地模拟。

## 2026-12-03 · Community 与 Integrations 增加 TikTok

- 需求与规格：用户在 Community 的 X 行批注要求两页加入 TikTok。已核对上条「Community 列出可绑定官方账户」和共享平台目录，在开发清单与本版范围登记可开发。本条扩展原 Instagram、X 平台范围，并将 TikTok 纳入同一目录的自选收集渠道。验收覆盖桌面、手机及两处连接状态往返；4178 使用本地模拟连接，真实授权及账号数据待接入。
- 失败测试：实现前执行 `HUB_PREVIEW_ORIGIN=http://127.0.0.1:63601 node --test --test-name-pattern='TikTok shares' docs/design/brand-hub-v1.1/community-accounts.check.cjs`。Chromium 在 Integrations 找到 0 张 TikTok 卡片，预期 1 张，按预期失败。
- 实现：`insights.js` 在共用目录增加初始未连接的 TikTok，沿用 Community 与 Integrations 现有渲染和确认流程。`resource-operations.js` 从同一目录读取自选渠道，保留原收集设置的读取与保存。
- 测试定位修正：首轮连接、刷新与断开已走通，随后收集模式测试因原控件没有关联 label 而超时。测试改用原有 `#ops-community-mode` 定位，继续验证 TikTok 勾选与刷新持久化。
- 浏览器验收：`HUB_PREVIEW_ORIGIN=http://127.0.0.1:63601 node --test docs/design/brand-hub-v1.1/community-accounts.check.cjs` 2/2 通过。1161×960 和 390×960 的全新 Chromium 会话均实际从 Integrations 连接 TikTok、刷新、从 Community 管理并断开、取消确认、从 Community 重连；自选 TikTok 与商品标签保存刷新有效。原 Instagram、X 行和 Amazon 评价及渠道隔离通过。视觉核对两处平台名称、Connect 和卡片布局通过。
- 首屏实测：本机 63601、DTC Fieldwork 样例、无页面业务结果缓存。TikTok 的 Disconnected 状态直达及 Manage TikTok 点击后 Connected 状态绘制，桌面 132／65 ms、手机 135／65 ms。Community 的已绑定 Instagram 账号 `@fieldwork.coffee` 直达及侧栏点击绘制，桌面 94／66 ms、手机 81／79 ms。真实 TikTok 授权及非空账号数据待接入。用户的 4178 地址返回 HTTP 200。
- 相关检查：`HUB_PREVIEW_ORIGIN=http://127.0.0.1:63601 node docs/design/brand-hub-v1.1/settings-parity.check.cjs --browser`、`npm run typecheck`、改动脚本的 `node --check` 与相关文件 `git diff --check` 通过。
- 后台回归记录：`npm test -- tests/dashboard/admin-community.test.ts tests/dashboard/admin-connections.test.ts` 10/11 通过。既有 `admin-connections.test.ts:123` 按源码第一个 Amazon 条件截取分支，截入前面的 Toki 表单而失败；`brand-connections.jsx` 与该测试均无工作区改动。本次平台目录的原型浏览器验收通过。

## 2026-12-03 · Community 删除官方账号标题栏

- 需求与规格：用户标注 `Official accounts mockdata` 的 panel-head 并要求 delete。已核对「Community 列出可绑定官方账户」及「Community 与 Integrations 增加 TikTok」，按标注范围在开发清单和本版范围登记可开发。此次取代两条记录中的账号卡标题栏展示，账号卡通过无障碍名称定位，直接显示三行账号及操作。
- 失败测试：实现前执行 `HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test --test-name-pattern='Community lists official accounts' docs/design/brand-hub-v1.1/community-accounts.check.cjs`。Chromium 找到 1 行账号标题栏，预期为 0，按预期失败。
- 实现：`resources.js` 的官方账号卡直接生成卡片正文，并使用 `aria-label="Official accounts"` 提供区域名称。测试按账号行定位卡片，核对标题行和对应 mockdata 标签已删除。
- 浏览器与首屏验收：`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/community-accounts.check.cjs` 2/2 通过。Chromium 的 1161×960、390×960 新会话实际完成 X、TikTok 连接、取消、管理返回、断开、刷新及渠道切换。Community 已绑定样例账号 `@fieldwork.coffee` 的直达／侧栏点击到绘制分别为桌面 92／65 ms、手机 98／79 ms。真实品牌非空账号待接入验收。
- 检查：`npm run typecheck`、`node --check docs/design/brand-hub-v1.1/resources.js`、`node --check docs/design/brand-hub-v1.1/community-accounts.check.cjs` 及相关文件 `git diff --check` 通过。

## 2026-12-03 · Community 删除收集设置授权说明

- 需求与规格：用户标注「Hommio has approved written authorization for this sample brand. mockdata」并要求 delete。已核对原 Community 书面授权与最近两次卡片变更记录，在开发清单和本版范围登记可开发。此次删除共享收集设置中的已授权说明段落，按已保存同步开关值验收两个渠道、桌面和手机。
- 失败测试：实现前分别运行 `community-accounts.check.cjs` 的 `Community lists official accounts` 与 `Collection settings start` 浏览器用例，二者均找到 1 段已授权说明，预期为 0，按预期失败。
- 实现：`resource-operations.js` 的共享收集设置正文省去该段落及其模拟授权标签，正文从同步开关开始。
- 浏览器验收：`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/community-accounts.check.cjs` 3/3 通过。1161×960 与 390×960 的 Chromium 新会话在 DTC、Amazon 都确认该说明与标签已删除，实际关闭同步、刷新并从侧栏返回看到已保存关闭状态；未授权时进入书面授权页。DTC 的 TikTok 来源与标签保存、官方账号连接管理回归通过。
- 首屏实测：本地 4178、样例品牌、无页面业务结果缓存，以同步开关已保存值绘制为终点。直达为默认开启，从侧栏进入为已保存关闭。1161px DTC 219／66 ms、Amazon 123／65 ms，390px DTC 130／76 ms、Amazon 131／76 ms。真实品牌非空状态待接入验收。
- 检查：`npm run typecheck`、`node --check docs/design/brand-hub-v1.1/resource-operations.js`、`node --check docs/design/brand-hub-v1.1/community-accounts.check.cjs` 以及相关文件 `git diff --check` 通过。


## 2026-12-03 · Community 四工作区设计文档

- 需求与规格。用户要求严格按所附 UX/UI Design Proposal 实施。原文保存到 `docs/design/brand-hub-v1.1/community-proposal.md`，开发清单和本版范围已登记可开发，取代此前 Community 收集设置和账号卡方案。
- 可执行性。已核对 Hub 路由、渠道存储、帖子字段和消费者 Comments 组件。四页交互采用现有原生控件与抽屉，存量帖子继续读取。真实搜索、AI、流量和消费者同步接口缺失，当前预览明确标为样例演示，真实接入待验。
- 视觉决定。运营从品牌关键词找到相关帖子、确认关联商品、选择消费者可见内容。按文档采用 #F8F7FA 页面、白色卡片、#6741A5 主色与 #C2A8F0 强调，26/18/14/12px 字级、8px 间距、12px 卡片与44px控件。发现页以平台和条件为焦点，内容库以媒体和关联商品为焦点，预览以手机双列内容为焦点。
- 失败测试。实施前运行 `HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/community-redesign.check.cjs`，旧页找不到 Community Discovery，浏览器超时，按预期失败。
- 实现。新增 `community.js`、`community.css`，在原 Community 地址及四个子地址提供文档的工作区。`index.html` 与 `serve.mjs` 加载静态资源。复用 Hub 路由、原生按钮、输入、抽屉和渠道存储；存量 Visible / Hidden 状态映射到新内容库。保存失败显示重试提示，先前已保存状态继续可读。平台选择150ms反馈，隐藏200ms淡出并提供6秒撤销。
- 入口修正。首轮浏览器发现旧脚本在新模块注册前已执行首次渲染，已在 Community 模块注册完成后刷新当前路由，冷直达可进入 Discovery。Selected 添加显式 aria-label 与 aria-pressed，读屏名称和勾选图标同时正确。
- 浏览器验收。`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/community-redesign.check.cjs` 3/3 通过。1161×960、390×960 实际完成平台选择、标签Enter、发现、内容选择与隐藏撤销、只读详情、刷新后预览、分析、渠道切换、空发现、空预览、部分平台异常及存储失败重试。新版规格取代 `community-accounts.check.cjs` 中旧配置卡的界面断言，新验收以 community-redesign 为准。
- 首屏字段。Discovery 是已保存 Instagram 选中状态，Content Library 是首条作者，Consumer Preview 是所选帖标题，Analytics 是 Content Collected 数值。4178 本地 Chromium 样例，无页面业务缓存，直达／点击切换耗时如下。真实社交非空数据及真实消费者页面同步待接入。

| 宽度 | Discovery | Content Library | Consumer Preview | Analytics |
| --- | --- | --- | --- | --- |
| 1161px | 120／66 ms | 145／80 ms | 98／66 ms | 98／65 ms |
| 390px | 107／65 ms | 98／65 ms | 99／64 ms | 99／67 ms |

- 检查。`npm test -- tests/dashboard/admin-community.test.ts` 5/5、`npm run typecheck`、Community 与服务脚本 `node --check` 及相关文件 `git diff --check` 通过。已在桌面截图检查 Discovery 和 Content Library 的层级、媒体比例、商品关联及平面样式；手机无横向溢出。
- 待接入。发现仅对本地帖子按平台与关键词筛选并按URL去重，AI分析、流量指标与媒体使用标注样例。预览按现有消费者 Comments 的双列和商品结构展示本地所选帖子；真实消费者应用尚无接收所选帖子的接口。

## 2026-12-03 · Discovery 输入后按钮仍禁用

- 需求与定位。用户在已选 Instagram 且三个输入框均有文字时反馈 Start Discovery 不可点击。核对四工作区规格与 community.js，校验仅读取按Enter确认后的标签数组，输入事件未更新按钮。开发清单及本版范围登记可开发，改为按钮即时识别当前文字、点击自动确认。
- 失败测试。实现前运行 `HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test --test-name-pattern='Discovery accepts typed' docs/design/brand-hub-v1.1/community-redesign.check.cjs`，输入 coffee 后切换平台时读到空值，预期 coffee，按预期失败。
- 实现。`community.js` 为各渠道保存待确认输入，input事件即时更新按钮而不重绘表单。Enter和点击发现共用规范化、去重逻辑，点击先保存三个框的当前值，成功后清空输入再进入发现。保存失败保留输入供重试，平台切换与删除标签恢复原输入。
- 浏览器验收。完整 `community-redesign.check.cjs` 4/4 通过，1161px和390px实际输入未按Enter的关键词、Hashtag、账号并开始发现，覆盖空白、仅前缀、无平台、清空、平台切换、大小写重复、自动确认、刷新及保存失败重试。原四工作区流程回归通过。
- 首屏。4178本地Chromium样例，Discovery已保存平台选中状态直达／实际点击，桌面121／66 ms，手机122／66 ms。真实社交搜索仍待接口接入。
- 检查。`npm run typecheck`、两份脚本 `node --check` 与相关文件 `git diff --check` 通过。

## 2026-12-03 · Community 搜索条件社交格式

- 需求与规格。用户标注三个输入区域，要求按社交平台正常格式展示 Hashtag #、Account @。已核对四工作区与输入即时启用记录，登记可开发。Keywords显示普通文字，输入区和标签使用统一前缀，覆盖旧记录。
- 失败测试。实现前运行 community-redesign 的 `Search fields display social` 用例，Hashtags 输入区找不到 # 前缀，按预期失败。
- 实现。community.js 在 Hashtags、Accounts 输入前分别提供固定 #、@，三个字段使用各自示例。输入与粘贴统一剥离重复前缀，Enter和直接发现共用既有规范化；读取旧标签时规范化和去重。community.css 使用输入前缀和整组焦点样式，前缀不作为单独标签。
- 浏览器验收。`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/community-redesign.check.cjs` 5/5通过。1161px与390px实际输入普通关键词、粘贴##MoshProtein和@@mosh、Enter确认、直接开始、删除、刷新，并读取无前缀及重复前缀的旧记录。规范化后的#和@标签各显示一次。桌面、手机截图确认输入前缀、普通关键词和整体焦点框显示正确。
- 可见耗时专项。另以带视口检查的 `Search fields display social` 用例复测，先滚至已保存的#legacy标签再以双帧绘制为终点，直达和点击均在一秒内。数值记录见开发清单。真实社交数据待接入。
- 检查。`npm run typecheck`、两份脚本的 `node --check`、相关文件 `git diff --check`通过。

## 2026-12-03 · Community 分析迁入整体 Belonging

- 需求与规格。用户标注 Community 内 Analytics 要求放到整体 Analytics 的 Belonging。已核对四工作区、整体分析看板和现有Belonging指标，开发清单与本版范围登记可开发。取代四工作区中的独立分析页及入口，报告复用同一数据读取，旧地址定位整体Belonging。
- 失败测试。实现前运行 community-redesign 的 `Community analytics live` 用例，Community 导航仍找到1个Analytics入口，预期0个，按预期失败。
- 实现。community.js 提供原有报告渲染给整体分析使用，Community仅列三个工作区。insights.js将报告挂到现有Belonging分组，未选该分组指标时仍提供报告。旧地址按原渠道replace到整体分析并定位区域。报告明确当前内容库存与样例累计互动口径。
- 手机修正。首轮浏览器发现内容表现表的最小宽度撑开外层Grid。community.css将Belonging轨道限制为minmax(0,1fr)，报告子项允许收缩，表格在自身区域滚动。390px页面滚动宽度复测390px。
- 浏览器验收。`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/community-redesign.check.cjs docs/design/brand-hub-v1.1/analyse-restore.check.cjs` 12/12通过。桌面、手机实际验证三入口、整体Belonging六项指标及两报告、空库存、旧地址定位、DTC/Amazon隔离及切换；原整体指标增减排序、全选保存、日期与批次过滤、刷新与后退通过。
- 首屏。4178 Chromium新上下文，本地样例Content Collected=2。直达整体Analytics并滚至字段／从Community侧栏点击Analytics后滚至字段绘制，1161px为135／115 ms，390px为108／97 ms。真实社交互动数据待接入。
- 检查。`npm run typecheck`、相关脚本的`node --check`和相关文件`git diff --check`通过。桌面、手机截图复核Belonging报告布局，原生表格横向滚动位于报告内。

## 2026-12-03 · Community 展示发现成功mockdata

- 需求与规格。用户希望看到有搜索结果时的样式，并明确允许写mockdata。核对四工作区及Belonging迁移记录，开发清单、本版范围登记可开发。采用六条MOSH样例帖子和工作区专用商品，图片复用现有消费者项目素材，沿用现有卡片及选择流程。
- 失败测试。实现前运行 `Load mockdata demonstrates` 浏览器用例，空结果区找不到 Load mockdata，按预期失败。
- 实现。community.js 在空结果中增加样例加载动作，原完成提示显示实际6条样例数量。六条帖子包含六平台、两条已选、一个未匹配商品和一个多商品案例；样例商品仅进入社区工作区专用sampleProducts，供卡片、预览及Belonging商品表现读取。serve.mjs白名单加入9份现有消费者项目图片。
- 视觉与测试修正。用较清晰的MOSH产品图替换三张低分辨率小图。手机浏览器对远处封面启用懒加载，图片测试逐张滚入视口再验证decode，覆盖整份长清单。
- 浏览器验收。`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/community-redesign.check.cjs` 7/7通过。1161px与390px实际从空结果加载样例、进入六卡清单、核对两条Selected、解码六张封面、查看关联商品、进入双列预览、刷新及切换Amazon；Belonging显示Content Collected=6和三条商品表现。
- 首屏。4178 Chromium新会话，加载样例后观察首条作者@mock.morningritual。冷直达／点击Content Library后到滚至作者绘制，桌面95／66ms、手机92／66ms。图片均可加载，页面无横向溢出。所有内容与互动数据为演示样例。
- 检查。`npm run typecheck`、相关脚本`node --check`、相关文件`git diff --check`通过。

## 2026-12-03 · Belonging 删除两张旧社区指标卡

- 需求与规格。用户框选Related product clicks、Synced posts并要求delete。已核对Belonging迁入及mockdata记录，在开发清单与本版范围登记可开发。取代迁入时同时展示旧卡的决定，指标库同步移除两项，读取旧布局时过滤。
- 失败测试。实现前运行 `Belonging omits legacy` 浏览器用例，选择全部指标后仍出现1张旧卡，预期0张，按预期失败。
- 实现。insights.js 的页面指标目录统一过滤 related_product_clicks、synced_posts，旧布局读取、指标库显示、全选、排序和报告渲染共用这份目录。Belonging的新社区报告沿用当前读取。
- 浏览器验收。`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/community-redesign.check.cjs docs/design/brand-hub-v1.1/analyse-restore.check.cjs` 14/14通过。1161px、390px在DTC和Amazon载入含两项旧指标的布局、打开指标库全选保存、刷新与切换，旧卡及对应选项均已删除，新六项社区指标及两报告正常显示。原指标库、日期、批次与Community流程回归通过。
- 首屏。4178 Chromium样例Content Collected=2直达／侧栏点击到滚至绘制，桌面108／99ms、手机118／97ms。真实互动数据待接入。
- 检查。`npm run typecheck`、相关脚本`node --check`、相关文件`git diff --check`通过。

## 2026-12-03 · Community 使用渠道品牌图标

- 需求与规格。用户标注六平台字符图标，要求使用真实渠道icon。已核对Community原设计和现有marks数组，开发清单与本版范围登记可开发。采用固定版本Simple Icons品牌矢量并本地提供，选择与输入行为沿用现有流程。
- 失败测试。实现前运行 `Discovery uses six local brand` 用例，原按钮内品牌图片数量为0，预期6，按预期失败。
- 来源与实现。采用Simple Icons 13.21.0六份SVG原始path，根fill使用其品牌色。包元数据核实license为CC0-1.0。源链接及各品牌来源记录于platform-icons/SOURCES.txt。community.js通过本地img加载，community.css统一24px图标和32px容器，serve.mjs增加六个image/svg+xml白名单。
- 浏览器验收。完整community-redesign浏览器回归9/9通过。1161px、390px确认六图可解码且同源，实际鼠标选择和取消、键盘Space选择、刷新、输入保留及侧栏回到Community。截图复核Instagram、TikTok、YouTube、X、Facebook、Reddit的品牌图形与颜色，两个宽度均无横向溢出。
- 检查。`npm run typecheck`、相关脚本node --check及相关文件git diff --check通过。图标本地提供，页面加载期间无外部图标依赖。
- 首屏。4178本地Chromium新会话，已保存Instagram样例选中状态直达／侧栏点击绘制，1161px为110／81ms、390px为141／82ms。真实品牌数据待接入。
## 2026-12-03 · Community 找到的内容默认全部展示

- 需求与规格。用户明确所有发现内容默认展示，品牌只需隐藏。核对四工作区、mockdata及Belonging记录，开发清单登记可开发，本版范围同步。取代原Select/Selected流程，保留明确隐藏记录和渠道隔离，预览与分析可见数量统一。


- 2026-12-03 默认全部展示失败测试。`node --test --test-name-pattern="Discovered content is visible by default" docs/design/brand-hub-v1.1/community-redesign.check.cjs` 按预期失败，旧selected入口只显示1条，预期两条非隐藏内容均展示。

- 2026-12-03 默认展示实现。community.js 将旧new/selected及其他非隐藏记录统一读取为visible，保留明确hidden；移除Selected页签和选择动作，旧入口归All Content，普通卡仅不展示、隐藏卡可恢复。预览读取全部非隐藏内容，Belonging显示Visible Content，同步六条样例默认可见。community.css移除已选按钮样式。原回归按新规格替换逐条选择步骤，保留保存失败、渠道隔离、撤销与空预览覆盖。

- 浏览器回归。`node --test docs/design/brand-hub-v1.1/community-redesign.check.cjs` 中8项通过，另两项暴露测试适配问题。已修正旧选择断言改写时的选择器，并用独立Amazon非空样例验证渠道隔离，等待渠道重载后的实际业务卡片；手机侧栏操作先展开菜单。随后 `node --test --test-name-pattern="Community preserves channels|Discovered content is visible by default" docs/design/brand-hub-v1.1/community-redesign.check.cjs` 中默认可见用例通过，再以 `--test-name-pattern="Community preserves channels"` 复测，渠道、保存失败及刷新用例通过。10项用例最终均通过，未修改新默认可见行为的断言。
- 实际操作。1161px与390px覆盖旧new/selected自动可见、明确hidden保持、旧selected地址归All Content、隐藏Undo、Hidden恢复、刷新保持、预览一致、分析Visible Content计数和六条mockdata全显。当前用户IAB刷新后All Content 6、Hidden 0，每张卡仅不展示，进入Consumer Preview确认6条，返回内容库供查看。
- 一秒可见。4178本地Chromium样例，桌面／手机内容库首条作者冷直达与点击分别98／65ms、98／65ms；预览首条标题98／66ms、98／65ms；Belonging Visible Content=2直达与侧栏分别114／65ms、103／66ms。均按实际字段滚入视口后绘制计时，真实社交非空生产及消费者同步保留待验。
- 检查。`npm run typecheck`通过，community.js和community-redesign.check.cjs的`node --check`通过，相关文档`git diff --check`通过。仅修改4178原型和对应规格、测试、记录，没有创建commit。

## 2026-12-03 · Community 内容库平台筛选

- 需求与规格。用户要求原Content status位置展示不同平台并能筛选。已核对默认全部展示及品牌Logo记录，开发清单登记可开发，本版范围同步。平台单选加全部、包含零条计数，隐藏管理移到独立入口，保留恢复与预览全显。使用原紫色平面标签和本地品牌SVG，条件写入URL。

- 失败测试。实现前运行 `node --test --test-name-pattern="Content Library filters by platform" docs/design/brand-hub-v1.1/community-redesign.check.cjs`，找不到Content platforms平台导航，按预期失败。
- 实现。community.js按平台与隐藏范围筛选并计数，七个常驻标签复用六个品牌SVG，条件写入URL。Hidden管理移到独立操作，恢复与Undo沿用保存流程。community.css沿用紫色选中反馈、44px可点击区域及窄屏换行。

- 渠道切换失败定位。平台新用例扩展到DTC/Amazon时，切回DTC后出现6条而非Instagram的2条，发现hub.js既有switchChannel仅保留路径、丢弃查询条件。按已登记规格，仅为Community library保留platform/tab参数，其他页面渠道逻辑沿用。截图复核后把Hidden独立放在平台行下方右侧，桌面平台标签获得整行空间。

- 浏览器验收。`node --test docs/design/brand-hub-v1.1/community-redesign.check.cjs` 最终11/11通过。1161px和390px实际筛选Instagram、TikTok、Reddit零条及全部，键盘Enter、刷新、后退、隐藏Undo、按平台查看隐藏并恢复、预览全显、DTC/Amazon切换及追加Amazon来源标签均通过。当前用户IAB已实际点击TikTok只显示1条，再点击All Platforms恢复6条，品牌图标和数量正常。
- 首屏与切换。4178本地Chromium新会话，用非空样例平台首条作者为终点，冷直达／点击平台筛选至滚入视口绘制，1161px为94／66ms，390px为95／65ms，均小于1秒。真实社交非空分支继续待接入。
- 检查。`npm run typecheck`通过，community.js、community-redesign.check.cjs及hub.js的`node --check`通过，相关文件`git diff --check`通过。仅修改原型与对应规格、测试、记录，没有创建commit。

## 2026-12-03 · Community 品牌编辑关联商品

- 需求与规格。用户要求Related Product允许品牌从商品列表编辑。已核对四工作区只读详情、样例商品、默认全显和平台筛选记录，开发清单登记可开发，本版范围同步。新增独立搜索多选商品弹窗，保留原只读详情，多商品按首个商品作为主商品及+N展示。手动关联按渠道和帖子保存，不改商品目录和可见状态，保存失败保留草稿。

- 失败测试。实现前运行 `node --test --test-name-pattern="Brands edit related products" docs/design/brand-hub-v1.1/community-redesign.check.cjs`，卡片找不到编辑关联商品入口，按预期失败。

- 实现。community.js在卡片Related Product加入Edit，复用Hub.dialog和res-filter提供带缩略图、名称及SKU的原生多选清单。productOverrides按渠道/帖子保存ID数组，读时覆盖自动匹配，空数组可清空；失败在弹窗提示并保留草稿。相关渲染与统计继续读取同一主商品。community.css补充编辑头、搜索及选择状态，弹窗沿用原生焦点约束。无需库表或迁移变更。

- 浏览器验收。`node --test docs/design/brand-hub-v1.1/community-redesign.check.cjs` 12/12通过。为新用例补充只读详情、Belonging主商品与弹窗宽度断言后，`node --test --test-name-pattern="Brands edit related products" docs/design/brand-hub-v1.1/community-redesign.check.cjs` 在1161px和390px再次通过。实际搜索名称/SKU、多商品保存、取消不写入、保存失败保留草稿并重试、刷新、移除全部关联、隐藏帖子保持隐藏、空目录Products入口及渠道隔离均通过；其他帖子和商品目录保持原值。
- 视觉实操。在独立后台IAB标签用当前MOSH样例打开Edit、搜索Blueberry、勾选后看到2项，再Cancel确认仍关联Peanut Butter Cup。弹窗缩略图、选中反馈、搜索与保存入口正常，临时验证标签已关闭，用户原页面保持原位置。真实保存及刷新由隔离的桌面/手机浏览器验证。
- 一秒字段。4178 Chromium本地非空样例，已保存关联商品Blueberry Almond Crunch，冷直达内容库／点击Content Library／点击Edit到选中商品绘制，1161px为107／65／65ms，390px为115／65／66ms。真实商品目录及消费者同步待接口接入。
- 检查。`npm run typecheck`、community.js与community-redesign.check.cjs的`node --check`及相关文件`git diff --check`通过。变更为4178本地原型及配套规格、测试、记录，无库表迁移，没有创建commit。

## 2026-12-03 · Community 封面平台Logo

- 需求与规格。用户要求帖子封面左上角直接显示平台Logo、省去文字。核对品牌图标、平台筛选及关联商品记录，开发清单登记可开发，本版范围同步。复用六份本地Simple Icons SVG，保留无障碍/悬停名称，不改筛选标签和其他来源回退。

- 失败测试。实现前运行 `node --test --test-name-pattern="Content cards use platform logos" docs/design/brand-hub-v1.1/community-redesign.check.cjs`，封面平台图片为0，预期6，按预期失败。
- 实现。community.js六平台封面标记读取对应本地SVG，移除可见文字，来源span提供role=img、aria-label和title。community.css使用36px白色底与20px品牌图形，原视频角标及封面按钮保留。平台筛选测试的来源断言同步读取无障碍名称。

- 验证环境变更。五项相关回归在4178均失败，原因是该端口现由PID23319、cwd=/Users/ln/Documents/HommioBrandHub-upstream的服务提供旧页面，未加载本工作区community.js；并非本次卡片实现的运行结果。保留现有服务，在当前工作区启动4180独立预览继续验证，交付明确标明端口。

- 浏览器验收。`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4180 node --test --test-name-pattern="Content cards use platform logos|Content Library filters|Community proposal supports|Load mockdata demonstrates|Brands edit related" docs/design/brand-hub-v1.1/community-redesign.check.cjs` 5/5通过。1161px与390px六个Logo均可解码且20px，来源可见文本为空、aria-label与平台对应，点击角标可开详情，视频标记、筛选、隐藏Undo和商品编辑回归通过。
- 实际页面与字段耗时。IAB在4180通过Discovery空结果加载六条mockdata后进入内容库，截图确认Instagram、TikTok和YouTube封面角标使用Logo，六平台来源无障碍名称均正确。当前工作区样例首条作者冷直达／内容库点击至绘制，桌面95／66ms、手机104／65ms。预览标签已保留供查看，原4178页面和服务未更改；真实社交数据仍待接入。
- 检查。`npm run typecheck`、相关脚本`node --check`及文档`git diff --check`通过。改动仅为卡片渲染、样式、浏览器测试与规格记录，没有创建commit。

## 2026-12-03 · Community 删除Hidden入口

- 需求与规格。用户标注Hidden 0要求delete。核对默认全显、平台筛选及隐藏恢复记录，在开发清单登记可开发，本版范围同步。删除工具栏Hidden链接，无论数量；不改隐藏/Undo保存逻辑，保留旧隐藏地址和返回兼容。

- 失败测试。实现前在4180运行 `Content Library removes the Hidden entry`，零条隐藏时仍出现1个入口，预期0，按预期失败。
- 实现。community.js删除Hidden链接及正常清单中的空管理容器，旧隐藏视图仅保留All Content返回。原隐藏恢复测试改用旧地址进入，按新规格不再依赖已删除入口，其数据与恢复断言保持。

- 浏览器验收。`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4180 node --test --test-name-pattern="Content Library removes|Community keeps successful|Discovered content is visible|Content Library filters|Brands edit related" docs/design/brand-hub-v1.1/community-redesign.check.cjs` 5/5通过。1161px及390px覆盖零/非零隐藏数量无入口、正常视图无空容器、平台筛选、不展示/Undo、刷新保存、预览过滤、旧隐藏地址恢复和商品编辑。IAB实际从6条清单筛到TikTok一条，再回全部，确认没有Hidden入口，预览已保留。
- 首屏。4180 Chromium本地非空样例，首条作者@first冷直达／点击内容库到绘制，1161px为91／65ms，390px为96／65ms。真实社交非空数据仍待接入。
- 检查。`npm run typecheck`、community.js及community-redesign.check.cjs的`node --check`、相关文档`git diff --check`通过。4178另一目录的服务保持，没有创建commit。

## 2026-12-03 · Community 不展示移到封面右上角

- 需求与规格。用户要求不展示移到右上角、与渠道同行。核对平台Logo、删除Hidden入口和商品编辑记录，开发清单登记可开发，本版范围同步。封面外包定位容器，隐藏操作与详情button并列，视频角标改到右下角，卡片正文底部不留操作占位。

- 失败测试。实现前在4180运行 `Hide control sits at the cover`，不展示按钮不在封面顶部，按预期失败。
- 实现。community.js增加封面容器，将原操作按钮移到媒体按钮旁，保持两个独立button；正文删除底部操作占位。community.css将操作置于封面top12/right16，以44px高度与top16/36px平台Logo中心对齐，视频标记移到bottom16/right16。隐藏和恢复动作沿用原逻辑。

- 浏览器验收。`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4180 node --test --test-name-pattern="Hide control sits|Community proposal supports|Content cards use|Content Library removes|Content Library filters|Brands edit related|Load mockdata demonstrates" docs/design/brand-hub-v1.1/community-redesign.check.cjs` 7/7通过。1161px、390px实际校验Logo和隐藏操作垂直中心差不超过2px、操作位于封面右上且高度至少44px、视频角标不重叠、无button嵌套及正文底部占位。键盘Enter隐藏未触发详情，Undo、详情点击、刷新隐藏、消费者预览、恢复显示和商品编辑正常。
- 实际页面。独立IAB标签截图确认六条样例的白色不展示按钮位于Logo同一行右侧，点击TikTok封面仍可打开只读详情并关闭。未改动用户当前Shopping list页面；临时验证标签已关闭。
- 首屏。4180 Chromium本地非空样例，首条作者@photo冷直达／点击Content Library至绘制，1161px为90／65ms，390px为94／65ms。真实社交接口分支仍待接入。
- 检查。`npm run typecheck`、community.js及community-redesign.check.cjs的`node --check`、相关文档`git diff --check`通过。没有创建commit。

## 2026-12-03 · Community 关联商品横向滑动且最多三件

- 需求与规格。用户要求多商品横向滑动、最多关联3件。核对编辑关联商品和封面操作记录，开发清单登记可开发，本版范围同步。取代+N与无限多选，采用原生横向滚动，满三件禁用未选项且取消后恢复；旧记录按原序去重取前三，读取不写回存储，保留报告主商品口径。

- 失败测试。实现前在4180运行 `Related products scroll horizontally`，关联商品列表项为0，预期前三件，按预期失败。
- 实现。community.js统一商品数组去重及三件上限，Related Product逐件渲染到原生可聚焦横向滚动列表，卡片/详情/预览共用。编辑显示已选/3，满额禁用未选项，取消释放并在动作和保存入口保护上限。community.css增加横向滚动、吸附、下一商品露出和禁用反馈。读取旧数据不写回，保存保留当前最多三件。

- 浏览器验收。`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4180 node --test --test-name-pattern="Related products scroll|Brands edit related|Load mockdata demonstrates|Community proposal supports|Content Library filters|Hide control sits" docs/design/brand-hub-v1.1/community-redesign.check.cjs` 6/6通过。1161px、390px旧四件读取前三但原记录保持四件，选择三件后第四件禁用、取消释放、取消不写入、保存数组最多三件、刷新、横向滚动至末件及键盘滚动均通过。消费者预览和只读详情显示全部三件，单件无溢出、零件沿用未匹配提示。原商品编辑用例更新为检查完整商品名称数组，替代+1断言，保存失败和渠道隔离继续通过。
- 视觉实操。IAB当前样例编辑显示3 of 3、未选项禁用；取消La Mesa后显示2 of 3并恢复可选，再Cancel保持原关联。卡片去掉+N，逐件显示图片/名称。实际向右滑动至scrollLeft440.5、可视244、总宽685，末件可见；截图确认商品区域独立滚动和下一件露出，临时验证标签关闭。
- 首屏。4180 Chromium本地非空样例，首个关联商品Peanut bar冷直达／点击内容库到绘制，1161px为91／65ms，390px为106／65ms。真实商品接口与消费者同步仍待接入。
- 检查。`npm run typecheck`、community.js与community-redesign.check.cjs的`node --check`、相关文档`git diff --check`通过。无新增数据字段或库表迁移，没有创建commit。

## 2026-12-03 · 提交并推送当前工作区

- 用户明确要求push to git，沿用会话指定的FridgeChannels/Hommio-brand-hub main。核对当前改动仅设计原型、配套规格和测试及本地素材，无.env和密钥。远程main已领先两项实时业务接入提交，先保存本地改动再合并远程，避免覆盖其他工作。
- 提交前基线检查。`npm test`为528通过、6失败（99个文件），失败涉及API key开发环境、coupon lookup mock、Admin连接/券源码断言、Campaign持久化mock、消费者Survey。上述源码及单元测试不在本地待提交改动中，保留实际结果，合并远程后复核。`git diff --check`通过。首次HTTPS fetch遇到TLS连接失败，HTTP/1.1重试成功。


## 2026-12-02 · 修正 Me 记录归属

- 持卡人反馈上一轮只验证访客可以打开 Me，页面却仅有连接按钮。开发清单与本版范围已补上同卡跨设备共享业务记录、Shopify 仅补充本机身份的验收条件。
- 双浏览器回归首先复现同卡已发券未显示。品牌 API 增加只读 /records，消费者 Me 将卡数据和 Shopify 区域分别加载。预览退出后也能打开券、积分及问卷。
- 本机 5173 的真实 QA 卡无 Shopify 会话时可读 0 积分、空券包、1 项待购和真实活动。点进购物清单看到原有 beef，返回 Me 时保留同一 SN。
## 2026-12-02 · 一个 Campaign 对应一张 Banner

- 用户确认一个 Campaign 只配置一个商品或一个活动页。消费者只看命中的活动，每条显示一张。已核实线上多图旧记录只有一条，属于独立 MOSH QA 品牌 824。
- 本地先复现后台同时接受两张 Banner，以及正式商品 Campaign 走站内预览。修改后 Brand Hub 拒绝重复，商品和活动目标使用单独字段。PostgreSQL 实验确认同一 ASIN 5 条全命中时返回 5 张，2 条不符合后返回 3 张。
- 线上数据库已应用迁移，只拆分 MOSH QA 824 的旧多图数据。实卡接口现返回 5 条活动、5 张 Banner 和独立的 5 个商品。MOSH Munch 因原目标是 Peanut Butter Cup，保留为可编辑草稿。
- Chrome 验证本地 5173 的实际磁贴首张 Banner 约 0.94 秒，活动页与商品使用各自的直达链接。品牌后台 8081 的活动列表约 2.37 秒，进入编辑器至已选商品可见约 1.34 秒，后台两项仍高于 1 秒目标。Amazon 的 5/3 匹配已在 PostgreSQL 测试数据验证，824 当前没有 Amazon 实卡。

- 2026-12-02 消费者出站归因。按卡收敛所有商业链接、停止自动写入样例追踪值、保持第三方未知目的地不可购买。新增 resolver 测试先确认缺少模块时失败，再验证同品牌店铺、旧 UTM、优惠及变体保留、Amazon Ads 参数与联盟标签拒绝。清单商品使用已发布的食材 Campaign，复用正式卡和商品关系。保存配置及测试品牌的真实 Shopify/Amazon 落地归因仍需验收。
- 2026-12-02 消费者出站归因验收。Chrome 73 个测试通过，其中出站用例覆盖弹窗最终 URL、各正式卡入口、旧响应和缺配置禁用。双设备模拟数据首页商品渲染 299 ms，导航至共享清单可见 102 ms。隔离 PostgreSQL 16 用隔离夹具验证清单 RPC 的品牌与渠道约束、已购过滤及角色权限。品牌端类型检查与消费者相关 26 个测试通过。全量单测有 4 个失败，分别是既有券查找 mock 缺少 hasSecret，及 3 个 Reorder Survey 缺 SUPABASE_URL。真实非空品牌与线上归因报告未验。

## 2026-12-02 · 正式卡按当前事实匹配 Campaign

- 已在两份规格登记第三天加入咖啡的场景，核对之前的 Campaign、购物清单及 D07 决定。线上只读核查显示卡维度已有索引，活动和规则只有主键。
- 浏览器红测：从 Shopping List 回到 For You，4 秒内没有新首页请求。阻塞界面加载时，直达首页也没有提前取卡。隔离 PostgreSQL 中 3 万条额外活动下候选扫描回归失败。另按原保存路径删除旧题，原有 1 份答卷变为 0，未操作线上问卷。

- 已修复：消费者 `CardLayout` / `card-api` 在从共用首页数据的模块返回时丢弃旧结果并重读；直达机会通过 `preload-card-records` 提前开始同一个读取。浏览器红测改前均失败；改后 `PLAYWRIGHT_CHANNEL=chrome npx playwright test tests/card-current-facts.spec.ts tests/card-presentation.spec.ts` 3/3、消费者 `npx tsc --noEmit` 通过。
- 数据库核查：按消费者正式函数在隔离库实测清单加入、勾选、取消勾选、移除、其他 SN/品牌/渠道和日期边界。插入另 3 万条活动及其规则，开启顺序扫描的正常优化器下，两条候选与规则查找从 2.067/2.281 ms 降至 0.060/0.016 ms，执行计划实际使用本地迁移的两条索引。这是两段数据库查找耗时。此次没有把迁移应用至共享库。
- Chrome 实卡实测，三次无业务缓存冷开和返回的全部值已写入逐菜单合同；首图与返回均超过 1 秒。旧问卷删题导致原答卷丢失已在隔离数据库复现；正式问卷写入保护及两端闭环尚待开发。

## 2026-12-02 · MOSH QA 824 品牌发布与实卡复验

- 接手核对活动期内按当前事实匹配的规格、两个工作区和逐菜单合同。优先复测独立 QA 品牌的活动发布、清单增删、实卡命中及品牌读回，并重新测量首图。
- 真实 QA 清单 GET 返回 503，发布脚本在写入前中止。共享库只读核对确认缺清单推荐函数，824 有一张 DTC 卡、零张 Amazon 卡。新增 `card-shopping.test.ts`，先复现 PGRST202 时真实清单无法读取。
- 实现：`consumer-cards.ts` 在推荐函数不可用（PGRST202）时返回真实购物项及空推荐。其他数据库错误沿用已有处理。40 项定向测试和类型检查通过。
- 真实复验：824 发布 DTC 活动 `7fc3906e-c985-42ba-a97f-56e821dab335`；品牌 DTC 列表读回规则，Amazon 列表不含该活动。经同一实卡清单接口走通添加、已购、撤销已购、移除。Chrome 实际显示活动图，共享库查询核对发布字段与测试项已清理。详细边界与 6 次未达标的首图实测见菜单合同。此次未应用共享库迁移或正式部署。

## 2026-12-02 · 按 Brand Hub 菜单倒查正式消费者体验

- 直接查询 GitHub 远端，默认分支 `main` 与本地 `HEAD` 均为 `36d13864a239c48c4b18eebdb146d70e0358373e`。复用现有工作区，在菜单合同新增逐菜单验收清单，并从开发清单、本版范围和交接链接到同一处。每项以手机结果为准，记录操作者、正式字段、隔离和行为回写。
- 用正式品牌编辑器点发布独立 QA 活动 `19dac8a1-ec68-4b36-b74f-ac9b2da14180`。购物清单浏览器点击添加、已购、撤销已购和移除均完成，返回 For You 后活动图按实时事实变化。共享库只读查到四笔操作，测试项目移除。品牌分析页未对账。
- Orders / Batches 只读浏览器复验。824 账号看到订单 150 的真实数量 1000，从 View boxes 打开有实际 SN 的箱；查卡能定位同一订单和箱，未登记编号无匹配，消费者正式接口为 DTC。直达／切换到真实字段可见，Orders 为 881／61 ms、Batches 为 847／807 ms，单次测量。共享库只读核对了归属，未操作履约配置。

## 2026-12-02 · F03 正式购物清单的菜谱和商品搭配

- 用户在消费者样式参考页标记 Recipes、食材行内菜谱及商品搭配卡。开发清单和本版范围已登记。正式体验由 Brand Hub Resources → Shopping List 配置，复用原购物项事务、正式目录与出站规则。
- 红测：正式卡 Chrome 用例 `card-shopping-recipes.spec.ts` 在原页面找不到 Recipes 入口，按预期失败。此用例同时覆盖后续菜谱和搭配交互。
- 第二条红测在配置菜谱的清单中重复输入同一食材，旧逻辑出现两行。正式卡现在复用同名待购项，已购同名项恢复为待购；启用购物项读取后才提交添加。
- 实现：Brand Hub Resources → Shopping List 新增发布入口，持久化 `hommio_recipe`、食材及渠道发布与目录搭配。公开卡清单输出正式菜谱和搭配，沿用按 SN 的读写及购买归因；购物页用原有排版组件呈现入口、食材行内卡、搭配和已购分组。存量文字搭配留在旧数据，不按商品名猜测归属。
- 验证：本地独立 PostgreSQL 实际保存、读回、草稿隔离、跨品牌及渠道外键拒绝、保存回滚、商品下架、服务端授权检查通过。Chrome 通过品牌页面改封面、保存刷新、测试卡查看图片与做法、加匹配食材、跟踪购买链接、加商品、勾选后退出和恢复。直达／切换的非空业务字段数据见菜单合同。品牌定向 42 项、消费者 Chrome 5 项、两端类型检查和品牌构建通过。此次未应用共享库迁移或正式部署。

## 2026-12-02 · V1.1 Shopping List 三道菜谱与后台维护

- 用户要求按最新 Brand Hub 菜单逐项接通真实数据，优先补齐 MOSH 风格三道菜谱。已从 GitHub 拉取并快进到 `828cd58`，原有修改保留在本地备份，正在合并重叠代码。目标和验收步骤见本轮计划。
- 红测确认最新版 Shopping List 与 Products 原本从原型存储读取。新版在线界面接真实查询和权限，Shopping List 保存用正式发布接口，Products 先接目录只读。原正式后台接口和消费者入口继续保留。
- 三道菜谱切换到现成高清 MOSH 素材。Chrome 在隔离库从新版后台保存、刷新、消费者打开三道、识别行内菜谱和商品搭配，通过了本地 DTC 与 Amazon 空目录隔离。品牌 60 项定向测试和构建、消费者类型检查通过。未应用共享库迁移。上游 Campaign 迁移已兼容已有 priority 列；隔离库缺 `fc_user_identity`，未通过完整问卷发券迁移验证。

## 2026-12-02 · Brand Hub 双服务启动与新版菜单入口

- 停止旧 Hommio 开发进程与临时隔离服务，从当前工作区重新启动 8081 和 5173。命令检查确认两个应用可响应，但 8081 的 `/brand/resources/recipes` 返回 404，按预期复现 V1.1 依赖独立预览进程的问题。
- 8081 已可直接打开新版 V1.1 与同源 API，旧端口未恢复。curl 核对新版 Products、Shopping List 与静态脚本均返回 200，未登录目录接口返回 401。
- 按用户澄清保留新版产品搜索、原深链编辑和同步向导。Chrome 用 QA 824 验证实际目录 Chocolate Sea Salt、搜索过滤、打开 Sync products 与返回；测试店凭据源当前为未连接。5173 QA 实卡返回 200。共享库的菜谱接口仍未具备迁移。
- 推进 Orders / Batches 的独立读取。V1.1 原组件有筛选、详情、Show SN 与按箱配置，但读的是模拟仓库清单。可直接沿用的查询交互先接正式订单及箱卡；按箱体验发布冲突继续记录。
- 恢复新版原 Orders 和 Batches 的正式查询适配。Chrome 用 QA 824 在新版界面核对订单 150、数量 1,000、从详情进入箱号、Cards 中登记 SN 和 5173 同卡。交互顺序保留，原独立按箱发布及预览标记冲突。正式构建与产品、订单读取和消费者定向测试通过。
- Account 核对发现 V1.1 页面写死示例姓名、邮箱及管理员角色。保留 Account 页的工作区信息和 Log out 原入口，在线状态改为正式会话读取。
- Account 复验通过。QA 824 的真实登录邮箱在新版显示，原退出路线继续使用现有会话退出。退出后账号 API 401，消费者登记磁贴 200。Products 当前真实首屏仍高于 1 秒，记录于菜单合同。

## 2026-12-03 · V1.1 各菜单去样例验收标准

- 明确按菜单动作判断可直接接入、兼容补齐、业务冲突、来源或环境待验。核对真实 Quikr 快捷入口与原型目标覆盖、Analytics 布局归属及 Integrations 权限与同步路径，写入菜单合同和实施计划。未变更产品代码或共享库。

## 2026-12-03 · V1.1 Quikr 订阅与查件接入

- 计划核对通过。正式快捷接口已有订阅与查件字段，原编辑流程可兼容。客服邮箱、关键词与原型自动默认值无对应保存契约。
- 红测确认原 V1.1 未调用 save-shortcut。实现接通原编辑入口，支持保存或清空 HTTPS 链接，并保留标签。Chrome 用受控接口验证编辑、保存、刷新、清空；快捷入口单测 2 项通过。共享库写入、实际磁贴生效和 1 秒实测还待验证。

## 2026-12-03 · V1.1 商用接入首批

- 开始 Tracking、Setup Status 与历史问卷风险梳理。范围更新了开发清单和本版说明。Tracking 和 Setup Status 只使用真实数据。
- QA 824 只读发现三个服务快捷地址已保存，但正式卡三个 URL 均为空。按现有外链合同补后台可用性提示，避免把保存当作消费者可用。
- 已确认原 Survey 保存删除题目，历史回答外键会级联。登记商用护栏为可开发，先保护历史和失败回滚。
- Quikr QA 824 真实 Chrome 只读复验，后台显示查件地址已存但磁贴不可打开，同一 SN 的快捷接口 URL 为 null。另核对 Amazon 品牌无配置。真实状态直达 1448、2249 ms，Account 切回 829 ms，直达未达标。6 项定向测试、类型检查和差异检查通过。
- 登记 Integrations 状态可开发。同步与授权独立；仅在现有已验证的品牌权限和授权入口范围内接入。
- Tracking 新版 DTC Shopify 设置及 Amazon Tracking 改为按当前品牌和渠道读 `hommio_tracking.tag`，使用正式卡同一套归因校验。QA 824 两渠道均为无有效配置，桌面和手机直达 413–888 ms、切换 347–398 ms。真实非空字段待验。受控非空 Chrome 直达 172–304 ms、切换 80–110 ms。
- Setup Status V1.1 已接 `view=live`，查询当前品牌连接、目录、箱卡与发布。QA 824 DTC 显示真实目录，7 项；切换 Amazon 5 项。Refresh 重读正式接口。Chrome DTC 已有目录状态直达 1944 ms、侧栏 1347 ms，均超过 1 秒。9 项定向测试与受控 Chrome 通过。无共享库写入。
- 开始 Dashboard 近期订单、批次两块的正式数据接入，保留首页交互。
- Survey 在隔离 PostgreSQL 16 双会话复验。旧删除动作使答卷 1→0。护栏迁移在缺 Campaign 完成表的旧结构可运行，答卷先提交时拒绝覆盖原卷，编辑先提交时旧题答卷被拒绝并且没有残缺记录。正式 Campaign 迁移在隔离夹具上同样验证并发题目复验和仅有完成记录时的保护。跨品牌／渠道、无权限和失败回滚通过。真实 Shopify 发券及共享库部署未验。
- Survey 配置保存已复用正式写权限。两种只读身份在原路径可返回 200；修复后返回 401、未触发数据库写入，GET 仍可读。问卷相关 11 项测试通过。
- Dashboard 近期订单和批次两块改读正式接口。QA 824 Chrome 验证订单 150、数量 1,000、一个已登记卡的箱以及详情链接。切到 Amazon 清掉 DTC 记录并显示空。真实直达两个字段均 1055 ms，侧栏切换分别 113、897 ms。其它首页指标和活动摘要继续待接。
- Dashboard QA 824 复测直达两个字段 449 ms，侧栏 96／380 ms。两轮直达 449–1055 ms，1 秒尚不稳定；侧栏实测均达标。3 项 Chrome 检查及 8 项既有订单／批次测试通过。
- Integrations V1.1 商家配置改读正式 Shopify、Klaviyo、Toki 和 Amazon 状态。QA 824 DTC 三个供应商未连接，Amazon 无卖家配置；桌面／手机 DTC 列表直达 1095／1109 ms，切换 676／628 ms；Amazon 列表直达 543／504 ms，切换 329／356 ms。外部授权及真实同步时间待验。保留原正式授权入口，正式页停用样例连接按钮。13 项定向测试、Chrome 受控及实际 QA 验证通过。

## 2026-12-03 · Quikr 首屏读取

- 延续已登记的真实字段 1 秒验收。直达目前等待新版脚本完成才读取地址状态。这轮复用已有直达提前读取，在当前品牌会话、当前渠道只消费一次，切换重新读。
- 红测确认旧提前读取没有 Quikr。复用 Products 的提前读取机制，按直达页及渠道启动，同一页面只消费一次。脚本校验通过。受控 Chrome 保留编辑／保存／刷新／清空，QA 824 真实 Chrome 直达 1402 ms、由 Account 切回 815 ms。直达仍未达标，未改共享库。

## 2026-12-03 · V1.1 Community 去样例读取

- 核对正式 Community 接口和新版样例库。登记只读范围，先接真实设置、帖子与详情；现有读路径需避免商品空库自动补样例。

- 正式路径用当前品牌与渠道从 `hommio_community_setting` 和消费者共用的 `hommio_visible_community_post` 读取。新增 4 个回归测试先失败，再与既有 Community 测试一起通过，共 11 个。QA 824 DTC 显示已授权、3 条库内测试帖子，授权字段直达 832 ms、侧栏切换 653 ms；Amazon 直达 364 ms 显示待授权、无帖子。另用 Chrome 受控数据走搜索、详情、渠道切换、详情直达。
- 核对采集设置可以沿用原操作直接写现有字段；登记同步开关、模式和 DTC 自选来源／标签的保存范围。外部采集和审核独立。

- V1.1 同步开关、模式和自选来源／标签接正式设置保存。先跑失败测试，再通过 13 项定向测试及类型检查。Chrome 受控保存、切换模式、选择来源与标签、刷新均通过。QA 824 三条 DTC 帖子 ID 与实卡一致，实际打开一条详情。浏览器首行直达 1117 ms、侧栏 664 ms，直达尚不达标；读取共享库，写入另验。
- 消费者合同复核发现共用视图仅检测 Amazon 的 `source`，允许 `kind=post` 绕过高星评价限制。登记共享视图行为和历史报表样例过滤，先做隔离库负例。

## 2026-12-03 · 正式磁贴 Earn points

- 用户要求显示问卷和未绑定账号的连接任务，移除记忆游戏。旧正式券包在积分不足的弹窗固定传空任务，Earn points 只显示可兑换券。已在规格登记普通问卷与当前设备连接，复用 D07 历史答卷保护和独立的 Campaign 发券边界。

- 隔离库旧视图测试先失败，使用 `20261203021003_hommio_community_review_visibility.sql` 后通过合法 Amazon 评价、错误记录类型、历史样例、跨渠道商品和跨品牌商品过滤；消费者收藏接受本卡可见帖并拒绝错误品牌／渠道／记录。隔离库 Chrome 用原开关、模式和选项保存后刷新，确认仅品牌 1 DTC 行改为开启／自选／product_review／almond，品牌 1 Amazon、品牌 2 DTC 保持原值。实际库内测试帖标题绘制直达 527 ms、侧栏 79 ms。共享库迁移未应用。

## 2026-12-03 · V1.1 Analytics 正式事件和归因

- 复核 V1.1 分析看板仍从浏览器生成消费和收入数字。登记本月正式事件与归因读取，保留原指标库与看板布局，缺来源明确显示。

- 新版 Analytics 走正式、只读的 `dashboard-metrics?view=live-overview`。按品牌、渠道、当前 UTC 月读取 `hommio_event` 和 `hommio_attribution_report`，保留指标选择、趋势图及旧深链。历史样例行排除；来源缺口明确显示。红测确认旧路径混用样例并接受模拟刷新；实装后通过定向测试。用隔离接口测试正例 USD 12.50／2 笔和同周期样例排除。
- QA 824 的 Chrome 显示 DTC Active Household 为 1；只读核对 178 笔 DTC 开卡行中 176 笔正式记录归同一 SN。Amazon 一条样例被排除，两渠道真实归因均缺报告。DTC 直达／侧栏 748／430 ms；Amazon 旧深链空状态 432 ms。打开原指标库。Community、Analytics 相关 26 个测试、类型检查、两组预览行为检查、diff 检查通过。
- 红测：Chrome 中未关联 Shopify 的正式卡点击 Earn points 后找不到账号任务。修复后新增用例走通访客必答题、交卷、积分从 35 到 45、任务收起、连接成功和已连接隐藏。另验原券解锁及未配置账户时可以继续使用卡。
- 实现：消费者 `EarnChallenges`、`CardAccount` 和直达预读接入普通问卷、独立账号状态。积分不足弹窗回到实际任务列表。服务端 `consumer-cards` 调用 `20261203023000_hommio_earn_surveys.sql` 的只读和原子提交 RPC。
- 验证：`PLAYWRIGHT_CHANNEL=chrome npx playwright test tests/card-earn-challenges.spec.ts tests/card-coupon-unlock.spec.ts tests/card-account-panel.spec.ts --workers=1` 3/3。品牌端四套账号、券包与问卷测试 17/17。两端 TypeScript 检查通过。隔离 PostgreSQL 验证品牌、渠道、当前卡事实、错填、重复提交、重填、积分封顶、历史保护和服务角色授权。
- 实卡：MOSH QA 824、Chrome 390×844、本机 5173，账号任务冷开／从券页切换可见为 1602／1348 ms，均高于 1 秒。打开任务面板显示本机 Shopify 登录不可用。共享库当前有效问卷数为 0，迁移工具返回账号权限不足，真实问卷接口现为 HTTP 503。原卷保护与问卷任务迁移安装、非空实卡问卷耗时和真实 Shopify 登录均待验。

- 全仓测试 589 通过、7 未通过。用 GitHub main 同基线 `828cd58` 的独立快照复跑这 5 个文件，同 7 个用例也失败，涉及 API Key 环境、Shopify 券查询模拟、优惠券目录静态断言、Campaign 持久化和旧 Reorder 问卷超时。保留原仓库工作，未改旧 Reorder。构建与双服务入口检查通过。

## 2026-12-03 · V1.1 Survey 正式清单与结果

- Brand Hub 当前基线已推送。核对新版 Survey 仍在浏览器保存示例问卷及结果，正式表有时间区间、题目和答卷，但没有草稿和暂停状态。先登记同渠道只读范围，保留清单、详情和预览流程；草稿、暂停、复制与发布待补可持久化的生命周期。

## 2026-12-03 · MOSH 824 Earn points 实卡验收

- 现有 Supabase 管理连接已成功安装原卷保护和 Earn points 两个迁移。MOSH 824 的 DTC 测试箱创建前仅登记指定测试 SN。用原卷保存函数创建独立 90 分钟 QA 问卷，锁定箱并确认箱内只有指定卡。奖励为 10 分、每卡上限 10、单次提交。
- 本机 Chrome 在 MOSH 824 实卡看到问卷、以未连接状态选择 Black coffee 并提交，HTTP 200，积分 35→45，刷新仍为 45，问卷收起。共享库核对 1 份提交、1 条答案、1 条 10 分事件。首次打开／券包切换到问卷可见为 2660／1314 ms，仍高于 1 秒。
- Shopify：恢复原测试店备案的受保护 HTTPS 入口。Chrome 同一张 824 QA 卡解除当前浏览器的旧测试会话，Earn points 出现 Connect with Shopify。重新连接后回到该 SN 的 /coupons?connect=success，面板显示 Connected on this browser，连接任务收起，积分仍为 45。共享库有 1 个本次创建的对应测试店浏览器会话。

## 2026-12-03 · Shopping List 品牌维护

- 核对新版菜单、正式卡读取和共享库。共享库返回 PGRST202（菜谱读取函数）、PGRST205（渠道发布表）；本地已有菜谱发布迁移。保留 F03 合同，按品牌与渠道补齐维护和失败反馈。

- 推送 `ccbb69f` 后，在本地把 V1.1 Survey 列表、详情、预览和结果接到正式只读接口。先确认两个定向测试失败，再加服务端品牌／渠道筛选、本期每卡最后一份答卷和 REST 分页校验。最终 28 项定向测试、构建和差异检查通过。
- MOSH QA 824 Chrome 真库 DTC 读到 1 份，冷开首个标题 1202 ms；Amazon 读到 0 份，空态 476 ms。隔离 PostgreSQL Chrome 实测清单名称直达／切入 407／62 ms，详情首题 97／79 ms，结果卡数 114／43 ms。搜索、筛选、渠道隔离、必答试答、预览关闭和深链均通过。试答未发写请求，答卷行保持 5；其它品牌和旧样例隐藏。共享库未写入。新版草稿、复制、启停待持久化状态，QA DTC 冷开仍超过 1 秒。

- 红测覆盖无关联商品的搭配文案及错误食材行，均在旧校验失败；实现后两项通过。新版增加渠道搜索和状态筛选、食材排序、草稿/发布/确认下架。后台保存确认与列表刷新分开，复用发布 RPC、品牌写入权限、渠道商品目录及正式归因。

## 2026-12-03 · V1.1 Survey 持久化状态及编辑

- 用户确认正式草稿、复制、发布、暂停和恢复按 D07 原有交互接库。开始补状态、修订和元数据；正式卡和 Campaign 问卷提交一起核对，保留原卷和已有奖励。

## 2026-12-03 · 正式磁贴 Earn points 加载速度

- 用户要求在同一张测试卡把直达及从 Coupons 切换优化到 1 秒。已查阅 Earn points 实卡记录，登记以真实 QA 问卷标题的实际绘制为验收字段。
- Chrome 隔离 PostgreSQL 联调通过：新版创建草稿、食材重排、商品搜索、编辑发布、刷新读回；正式卡展示菜谱、别名匹配、商品搭配、活动推荐与品牌 UTM；其他品牌/渠道不可见；确认下架后保留消费者购物项。后台标题冷开 70 ms、导航切换 48 ms，消费者菜谱标题直达 299 ms，均为本机隔离数据。现有迁移通过数据库级品牌/渠道外键、回滚、草稿、归档商品及 RPC 权限验证。共享库只读确认缺少菜谱发布迁移与活动清单推荐函数。
- 品牌类型检查通过，Shopping List 与出站归因定向 10 项通过。消费者类型检查通过，菜谱与 DTC/Amazon 出站归因 Chrome 用例 3 项通过。品牌全量 596 项通过、5 项失败，失败用例分布在 API Key、Shopify 券查询、后台券目录、活动保存及 Reorder 问卷。
- 最后再次运行品牌构建时，同工作区后续出现的问卷编辑改动在 `src/api/brand-store.ts` 产生 4 处 TS7006。保留并行变更。隔离浏览器联调使用此前构建成功的 Brand Hub，最终工作树的完整构建待问卷错误解决后复验。
- 基线：MOSH 824 的指定测试箱仅有一张已登记卡。新增限时、零分、未作答的测速问卷，保留已有答卷及 45 分。Chrome 390×844，本机 5173 和后台 8081 连接真实共享库；每次新浏览器上下文，测量可见真实问卷标题绘制。直达 1711／1495／1656 ms，切换 1020／1262／1040 ms。
- 红灯：模拟慢券包和 Shopify 响应，直达 4 秒内问卷不可见。服务端测试验证读取依旧占两个请求。修复后前端优先读问卷、绘制后释放券包及 Shopify 请求，切换按当前卡读取；服务端通过已应用的只读函数一次请求完成，兼容迁移前版本。
- 复测同环境直达 468／552／608／401／427 ms，切换 446／445／427／373／496 ms。浏览器相关 5 项和 Brand Hub 账号、券包及问卷读取 9 项通过；共享库验证测试卷可读、未登记卡为空、匿名角色没有函数权限。

## 2026-12-03 · Points 正式读取

- 核对 Points 原菜单仍使用浏览器的积分配置和券门槛样例。先接正式方案来源、动作与门槛读取。按次发分、每卡上限和单日次数保留为不同口径，不能用已有每卡字段直接代替单日次数。

### 2026-12-03 · Shopping List 共享库上线验收

- 当前工作树的问卷关系结果已有明确类型，品牌 `npm run typecheck` 和 `npm run build` 通过。已将现有活动推荐及菜谱发布迁移应用到共享 Supabase，并确认正式函数已安装、匿名角色无法调用菜谱读取函数。
- 使用新版应用连接共享库，以 MOSH QA 824 实卡 Chrome 验证后台发布和刷新读回、消费者 Recipes、食材别名、商品搭配、活动推荐、确认下架及购物项保留。共享库事务验证同品牌 DTC 可见，同品牌 Amazon 与另一个真实品牌 DTC 不可见。共享库只找到一个正式登记卡，其他渠道/品牌负例使用正式读取函数验证。
- QA 推荐活动编辑 API 依赖共享库缺失的 `draft_payload`，验收改用现有活动表创建仅匹配唯一 QA 食材的临时规则。测试结束已结束该活动、移除运行产生的购物项，测试菜谱保留为未发布草稿。测试推荐显示商品名称，现有归因规则未返回购买地址。
- 公网后台 `/health` 返回 200，新版 Shopping List 路由仍返回 404。本机新版连接共享库验证通过，公网应用仍需要部署入口。

- Points 现有可写全员券门槛可直接映射给真实钱包读取；登记原抽屉和确认流程的单事务保存。领券配置和单日积分结算独立。

- 新增生命周期迁移的独立 PostgreSQL 测试先确认入口缺失，再验证草稿、重复新建的幂等保护、发布、撤回排期、暂停、恢复、历史及品牌渠道隔离。隔离 Chrome 实走新版向导、刷新、Status、只读详情和 More 复制。
- 共享库已装 Survey 生命周期迁移。QA 824 唯一 DTC 实卡发布后可看，暂停时旧表单返回 409，恢复后同表单返回 200。实卡直达测试标题 726 ms；后台与库表对账 1 份答卷、1 条答案、1 条完成事件，副本零答卷。零分测试卷最终暂停。
- 按用户更正将先前已提交的 `ccbb69f` 快进推到远端 `main` 并独立核对。后续 Survey 和 Points 文件继续保存在本地工作区。

- Points V1.1 改读正式 DTC 积分方案、品牌动作、Shopify 券和全员门槛。QA 824 读到同渠道 3 个门槛，实测首个 25 分门槛直达／侧栏 784／429 ms；品牌动作分值未配置。隔离 Chrome 走原 Edit → Apply → Save Changes → Publish changes，将同品牌启用券的全员规则从 50 写到 55，刷新读回，原受众专用 32 分保持。隔离视图验证旧样例不出现，数据库测试验证跨品牌拒绝及旧值冲突的整批回滚。独立环境中已保存的动作分值直达／侧栏 222／46 ms。Points 门槛迁移当前仅隔离库。
- Survey、Points、Campaign 相关 31 项测试通过，构建和差异检查通过。尚未交付的 Points 模式切换、单日次数与按行为结算继续按实际口径处理。

## 2026-12-03 · Campaign 正式列表兼容

- MOSH QA 824 只读复核：V1.1 活动列表显示 CMP 样例且没有调用正式活动 API，正式列表 HTTP 400，原因是共享库缺 `hommio_campaign.draft_payload` 列。登记列表读兼容，避免已发布活动因草稿列缺失而不可读。

- 缺草稿列的正式列表请求先在测试中复现 400，再改为兼容当前表结构读取，正式发布状态及受众仍按品牌和渠道映射。相关 15 项测试及类型检查通过。复测时浏览器 QA 重登返回 401，用 QA 824 数据层只读核对 DTC 9 条（已发布 8 条）、Amazon 0 条。共享库具备旧单 Banner 发布 RPC，缺当前编辑器依赖的保存 RPC 和草稿列。这次只修复正式读取；V1.1 菜单和发布写入待继续。

## 2026-12-03 · 新版 Campaigns 全流程

- 用户明确要求当前新版菜单完整接库、补共享迁移、按真实 SN 预览并用 MOSH QA 824 实卡验多个 Banner 与暂停退出，完成后推到 main。沿现有四步向导和状态菜单，自独立草稿、原子发布与当前卡正式读取实现，保留现有工作区的其他待提交改动。

## 2026-12-03 · MOSH 824 Amazon 测试卡

- 用户需要 MOSH Amazon 消费者预览的 SN。只读确认 824 没有 Amazon 登记卡、订单、商品、活动或评价。已登记单卡 QA 验收范围，素材复用本品牌已有 QA 图片。
- 单事务在 824 新增 QA 订单 MOSH-AMZ-QA-20261203、单卡箱 MOSH-AMZ-QA-20261203-B01、磁贴 MOSH-AMZ-QA-20261203-01，走正式箱卡登记。为该箱发布一张限时 Amazon Banner 并发布两件 QA 商品。数据库在同次操作断言原 DTC 首页数据完全相同。
- 本机 Chrome 390×844，5173 读取真实 Amazon 磁贴，首张图可见 3098 ms。Chocolate Sea Salt、Peanut Butter Cup 出现，Shopping List、Quikr、Community 都可以切换。当前底栏仍有 Coupons，钱包读回零张。Amazon 暂无授权评价及购买目标。首图超过 1 秒，底栏的 Amazon 四项限制仍待实现。

## 2026-12-03 · 新版 Campaigns 共享库与隔离回归

- 失败测试在隔离库确认新版写事务不存在。安装 Banner 交付依赖后实现单事务草稿、发布、状态、版本检查、渠道范围与单 Banner 校验。隔离库复测通过：重复提交、购物事实变化、两个不同目标、一个命中一个 Banner、暂停恢复、跨品牌及渠道隔离。
- 新版 `magnets.js` 沿用列表、原四步向导和管理操作。列表先加载实际活动，延后计算匹配数；按 SN 预览使用真实卡及当前及有效投放，并可同时核查草稿。已应用 3 项 Campaign 共享库迁移，Brand Hub 通过 824 登录读回 DTC 已保存活动、商品及箱。
- QA 824 品牌端用浏览器保存草稿并刷新，再分别上传两张图、发布活动页和商品目标。实卡分别绘制这两张和原有五张 Banner。暂停 A 后 B 仍在，恢复 A 后两张回归；已将两条测试活动暂停。真实 DTC／Amazon 隔离和错误 SN 返回 404。Brand Hub 活动名称直达／切换 447／86 ms；For You 首图绘制 3292／1408 ms，尚未过 1 秒。QA 的默认追踪配置使真实 CTA 不可点击，保留原设置。
- 迁移执行成功，服务已使用新对象。自动审批拒绝直接改共享迁移记录的版本号。实际登记号由连接器生成，仓库编号与共享历史的对齐须有单独授权及正规修复。

- 合并冲突决定。保留双方文档记录、远程真实资源/Setup读取与本地独立原型交互。Analytics正式读取和独立样例筛选按入口共存，Amazon settings含Tracking，Toki正式设置入口保持，独立样例仅连接后显示。Community新增模块需隔离正式入口，避免覆盖远程真实读取，开发清单登记可开发。

- 合并兼容失败测试。新增正式入口隔离用例，先复现社区样例模块在/brand-ui-assets注册并覆盖Community路由，预期不注册。community.js在该入口提前返回，正式Community和报告继续由远程真实读取接管。Analytics合并保留正式远程读取函数与独立样例筛选函数，按原入口分派。

- 合并后检查。全量单元测试594通过、5失败，均在原先未通过范围；正式入口隔离用例通过。类型检查复现远程原有admin-campaigns-live.ts向单参数listCouponCatalog传入channel，TS2554。登记可开发，仅删除多余参数，既有按channel/source的结果过滤保持。

- 合并后商品回归定位。Community编辑与三件滑动用例失败，远程H.resources对HTTP商品默认读取真实目录且初始为空，独立社区样例因此失去已有目录。给既有读取增加显式localSample选项，仅被已隔离的独立Community使用；正式商品默认真实读取不变。原保存不改目录断言改为核对resource-products持久值，编辑、限额、预览完整断言保留。

- 合并验证完成。`npm run typecheck`通过；独立Community完整回归、Analytics、正式Setup Status和Toki浏览器合计25/25通过，`operations.check.cjs`9/9、`settings-parity.check.cjs`通过。Community样例与正式入口隔离、原商品选择/三件横滑/隐藏/预览、日期批次和真实Setup读取均已验证。相关JS语法及差异检查通过。
- 全量单元测试。合并后`npm test`594通过、5失败：auth/api-key开发环境；coupons/coupon-lookup的hasSecret mock；dashboard/admin-coupons源码loadCouponCatalog断言；reorder/consumer-survey已完成问卷；hommio/brand-persistence的Campaign RPC断言。与origin/main比较，src/tests仅多删除Campaign调用冗余channel参数，其余失败来源保持远程版本；本轮不扩展修改这些业务行为。
- 推送准备。保留本地社区界面提交6db4a34并合并远程两个提交，密钥检查未发现私钥或访问令牌。.env.example仅合并原有远程的注释说明，未提交.env。将以正常main推送保留两边历史，不强制覆盖。

## 2026-12-03 · V1.1 Preview & publish 正式读取

- 在完成 Campaigns 推送后，按现有菜单顺序接同组发布页。复用渠道 Campaign 和箱卡接口，明确批次登记与活动投放的各自职责。

- Chrome 先在旧页面复现首条已暂停 QA 活动不出现。替换两栏读取后，Chrome 用同一账号核对已保存活动、真实登记箱及保留的详情跳转，Amazon 隔离通过。首条活动直达／侧栏 924／87 ms，箱编号直达／侧栏 924／872 ms。仅修改本机工作区。

## 2026-12-03 · V1.1 Amazon Products 目录标记

- 复用真实 Amazon 渠道目录，核对已保存记录被原型标签错误标记的情况。保持现有表格、搜索及抽屉交互。

## 2026-12-03 · Amazon 实卡四项导航

- QA Amazon 卡已有真实订单、箱和测试商品。核对在真实登记卡上覆盖底栏、首页入口、Quikr 入口及旧收藏的钱包链接。DTC 同品牌卡作为正例。

- Chrome 红测确认实际 Amazon 商品名称旁有样例标记。修复后用 QA 824 验证实际目录、搜索、详情、两渠道隔离。首条真实商品直达／侧栏 905／826 ms。

## 2026-12-03 · 共用库复核三道 Shopping List 菜谱

- 初始读回缺三道已发布菜谱。通过 8081 原编辑抽屉发布三道至独立 MOSH QA 824 DTC，复核共享库三条渠道发布均启用。给搭配商品、发布状态下拉项补明确可访问名称。Chrome 验证 Recipes 三道、封面、做法、行内食材、商品搭配及勾选已购后的库表读回，Amazon 实卡无该渠道菜谱；本次产生的购物项已移除。

- 品牌端增加直达预读后，QA 已发布菜谱标题直达／侧栏 889／842 ms。消费者菜谱标题无预缓存直达 1910 ms，从已绘制清单点 Recipes 为 110 ms。保留三道已发布 QA 菜谱，测试购物项已再次清理。

## 2026-12-03 · Amazon 四项导航实测

- 实卡红测显示 Amazon 第五项 Coupons。修复后用 Chrome 实操四个入口和旧钱包网址，Amazon 首页和 Quikr 无券，DTC 原券入口仍可用。Amazon 首条真实商品 3588／1889 ms，均未过 1 秒。消费者构建通过。

## 2026-12-03 · V1.1 顶部会话品牌名与 Coupons 正式数据

- 已 fetch 最新 main，本机与远端在 801a332 同步。保留两仓库现有改动。截图所示顶部及券清单来自本地样例，授权和实际库存需从正式服务取。

- Coupon 菜单名、真实库存和详情的基线已验证。Segment coupons 当前仍从样例套餐读写。查明旧实现先删后存绑定，先接新版同品牌只读，保留其它合法管理入口及既有绑定。

- Chrome 红测实际登录应为 MOSH · Hommio QA 20261202，旧顶部显示 Fieldwork Coffee。修复后同账号显示真实品牌昵称，未登录显示 Brand Hub。首条优惠券标题直达／侧栏 535／55 ms，库存另从真实码池读取。
- 真实 QA 824 浏览器核对三张券、两条可用码、领取上限保存并刷新、DTC 与 Amazon 隔离。暂停和恢复一张 QA 券，真实 DTC 卡 `/records` 先退出后恢复，码池数量相同。测试字段回到原值。
- Shopify 只读折扣候选请求确认管理授权凭据缺失，提供授权入口；已验证 Excel 和 Toki 显示真实限制，不生成本机样例。新版 Segment coupons 使用同一品牌真实套餐、分群和绑定，只读切换 850 ms。
- `npm run typecheck`、`npm run build`、Coupons、Campaigns、首屏及消费者出站定向 15 项均通过。额外执行旧 admin-coupons 测试，已有一条断言要求 Campaign 源文件包含旧函数名 `loadCouponCatalog`，在 801a332 就不满足。本轮无新共享库迁移，代码保留在本机。

## 2026-12-03 · Amazon Community 页面与功能方案

- 需求。用户确认前述Community为DTC，本轮要求列明Amazon版本完整页面与功能改动，平台仅Amazon且默认选中，以品牌frontstore下全部商品为范围。用户进一步明确全部商品仍仅展示4–5星。当前仅整理方案，不写实现或创建commit。
- 现状核对。独立community.js目前两渠道共用六平台发现及关键词；正式admin-community.ts与可见视图已有Amazon渠道/商品隔离和4–5星过滤，但后台仅返回前100条。消费者已有按卡读取及收藏。仓库存在amazon_frontstore和selling account storefront_url两处店铺配置，单条真实外部评价来源仍待接入；进入实施前需统一有效来源，不能将店铺URL等同评论接口。

- 范围澄清。用户已回复“覆盖全部商品，仍只展示4–5星”，保留现有评分约束，不将1–3星纳入。计划建议Amazon评论固定原商品ASIN映射，DTC三件关联规则独立保留；该建议及配置来源需实施前落为确定规格。
- 方案产物。新增docs/specs/2026-12-03-amazon-community.md，列出收集页、内容库、详情、预览、Belonging、Amazon设置及完整同步/去重/隐藏/消费者流程；记录现有后台100条上限、双店铺配置来源、真实评价来源缺口与分页/权限验收。开发清单与本版范围均登记方案状态。本轮仅文档，不运行代码/迁移、不创建commit。

## 2026-12-03 · Amazon Community mockdata实施

- 授权与规格。用户批准按Amazon方案开始，仅mockdata跑通，DTC保持。核对原方案、渠道隔离、三商品/隐藏/预览记录，新增本轮可开发范围。Amazon原商品锁定、独立同步和商品筛选，不改变DTC社交流程；正式入口继续隔离。采用新Amazon专属模块，通过原Community壳及共享隐藏/Undo动作分派。
- 视觉决定。沿用现有紫色/白色平面组件和44px操作。收集页以店铺及覆盖状态为主，评价卡以星级/正文/原商品为主，无媒体不留海报占位。样例来源、同步及统计持续标注mockdata。

- 失败测试。实施前运行Amazon专用浏览器主流程，Amazon渠道仍出现6个平台，预期固定1个，按预期失败。
- 实现。新增community-amazon.js，独立样例工作区/店铺配置、三商品及8条合格评价、来源去重过滤、同步场景与126条分页、锁定原商品、详情、预览样例收藏及零互动统计。community.js仅在Amazon渠道分派并共享既有隐藏/Undo，DTC原路径保留；Amazon settings接入独立样例配置区。CSS新样式均以Amazon前缀为主，正式入口仍提前退出。
- 店铺切换负例。新增A→B→A真实页面保存/返回用例，复现回到A时自动同步被本页去重缓存挡住，4秒内仍无评价。保存店铺时清除任务尝试缓存，并按店铺范围读取最后成功时间/结果，避免显示上一店铺的完成状态。原DTC回归只替换被本轮Amazon专属流程取代的跨渠道断言，其余DTC筛选、商品编辑、三件上限及可见性断言保留。
- 冷开设置负例。性能检查复现直接打开Amazon settings时不显示样例店铺输入框（点击进入可见）；初次壳渲染早于新模块注册。将Amazon模块移到insights和首次渲染之前加载，保持正式入口提前退出，补齐直接导航和刷新设置闭环。
- 授权负例。关闭原型授权后，虽显示授权提示，afterRender仍启动样例收集，测试复现8条而非0条。样例任务在启动及完成前均检查原Community授权，关闭同步保留旧值；正式授权实现未改动。
- 推送授权。用户在实施中明确要求“push to git”，本轮允许创建当前改动的commit并正常推送main，取代本轮最初“不创建commit”的执行限制。
- 验证完成。`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4180 node --test docs/design/brand-hub-v1.1/community-amazon.check.cjs` 6/6；同入口`community-redesign.check.cjs`17/17，加载顺序调整后4项受影响DTC/正式隔离复测通过；`insights.check.cjs`通过。`npx vitest run tests/dashboard/admin-community.test.ts tests/dashboard/live-community.test.ts tests/consumer/card-community.test.ts tests/dashboard/live-analytics.test.ts`16/16，`npm run typecheck`、JS语法及diff检查通过。未执行与本次改动无关的全仓失败用例。
- 实操及耗时。4180 Chromium 1161×960、390×960，默认三商品8条评价、126条完整分页、部分/失败/空/未配置/未连接、关闭同步/授权、保存失败/重试、商品筛选、只读详情、隐藏Undo/刷新和样例收藏均走通。IAB另核对Amazon文字/媒体卡，实际隐藏后从兼容恢复页还原该测试评价。新页面字段直达81–111ms、点击65–115ms，详细表见方案；这是本地样例数据源，真实接口与实卡消费者一致性继续待验。

## 2026-12-03 · Brand Hub 统一新版入口

用户要求只保留新版效果，移除 V1.1 中打开旧界面的入口。已定位页尾 Open original workspace、资源和设置中的 Admin/Reorder 链接，以及正式服务同时输出两套订单界面的静态路由。按本日开发清单和本版范围验收。

- 红测。旧路由、授权回跳及连接写权限 23 项在修复前失败，旧订单返回旧 HTML，只读账号能请求 Toki 断开。镜像和构建检查也复现了新版静态文件被忽略且仍打包旧管理界面。
- 实现。正式服务对旧 Admin/Reorder 收藏返回同站新版菜单，旧订单业务单号用登录品牌和所选渠道内的订单解析。登录使用 V1.1 视觉及原有认证，供应商授权回到新版提供方页面，Toki 配置写入复用账号权限。发布包加入 V1.1 静态资源，保留消费者磁贴和正式 API。
- 本机 Chrome 初验。MOSH QA 824 的旧列表与旧业务单号分别在 534 / 416 毫秒绘制真实购买数量 1,000，详情归到 /brand/orders/150。已访问后从 Account 再点 Orders 用时 42 / 34 毫秒，Amazon 打开同一 DTC 单号显示找不到订单。独立会话经正式登录表单返回 Setup Status，再首次点击 Orders 为 828 毫秒。以上均为本机 8081。
- 菜单走查。QA 824 在 Chrome 打开 DTC 22 项、Amazon 17 项，覆盖全部当前侧栏、发版预览、分群与提供方设置。页面标题、脚本加载和本机旧界面链接检查通过。Amazon 卖家配置在此账号为空；写入与错误分支使用受控浏览器回归。实际分群读取和菜单覆盖见菜单合同。
- 打包检查。本机 Docker 使用同一 .dockerignore 及 COPY 规则构建静态资源层，并从临时容器读回核对入口 30 个依赖和 4 个其他公开资源。未向镜像仓库发布。
- 旧 Amazon 新建券、促销、新商品 3 个书签均在 8081 真实 QA 824 打开对应新版弹窗，取消无写。Amazon 实卡目录首条 Chocolate Sea Salt 直达/切换 455/862 毫秒，独立卖家资源无数据。独立设计预览补齐 Amazon 脚本的白名单后 Chrome 导航检查由 404 转绿。
- 全库测试复核。在本机执行 npm test 时，旧 API key 环境用例、领券服务测试替身、旧券目录与活动发布断言、Reorder 消费者问卷超时仍有 7 项失败，项目旧基线记录中可复现同七项。本次入口、登录回跳、读取范围与只读写保护的专项测试另行通过。未执行共享迁移或发布。
- 补验原首次配置的两种查询参数书签。两条失败用例原先丢失步骤，修复后指向新版 Brand identity 和 Klaviyo。390px Chrome 验证旧书签沿用之前的 Amazon 渠道，新版里改选 DTC 后旧选择失效，明确属于 Amazon 的书签仍打开 Amazon。删除本机仍可读到的旧后台样式和历史截图入口，旧样式在 8081 实测返回 404。
- 卖家商品的新版单条及 CSV 入口复用了 ASIN、商品链接和卖家匹配校验。红测发现旧实现会接受不完整数据；逐行导入修复后受控用例只写入 1 条有效商品，4 条无效行分别报错。Chrome 验证错误时保留表单并可改正，图片和 SKU 仍按原约定可选。
- 设置验证。QA 824 在桌面和手机读回实际配置，并在手机退出后回到原页登录。第三方授权、断开、凭据写入与外观写入验证均使用受控数据。店铺域名、渠道状态及有条件才能完成的非空验收详见菜单合同。
- 性能。Shopify 域名桌面直达曾为 1268 毫秒。追加失败用例后，将首次按已验证身份查品牌和取该品牌已保存店铺改成一次查询，仍单独核验凭据。6 个新登录会话直达到真实域名 420–847 毫秒、实际切换 346–510 毫秒。
- 最后复测。9 个相关测试文件的 76 项用例通过，npm run typecheck 通过。可联网的完整本机测试 666 项通过、5 项失败，与上述旧基线中的 API key、领券替身、券目录、Campaign 发布及 Reorder 问卷 5 个用例相同。另两项之前超时的问卷用例在此次运行通过。
## 2026-12-03 · Integrations删除四张服务卡片

- 需求与决定。用户标注Instagram、X、TikTok、Other supported integrations整卡删除。核对「Community与Integrations增加TikTok」旧决定，开发清单及本版范围登记当前要求取代总览展示，Community六平台和旧连接数据保持。只过滤总览卡片集合，保留已有深链兼容，DTC其他四项及Amazon卡片不变。
- 失败测试与实现。insights.check.cjs新增四标题不得出现断言，运行后以“Integrations omits Instagram”失败。最初按data-provider定位在简化mock中不适用，已改为实际卡片标题断言后复现失败。insights.js仅在总览过滤四项，原平台目录、连接存储和Community代码保持。
- 验证。`HUB_PREVIEW_ORIGIN=http://127.0.0.1:4180 node --test docs/design/brand-hub-v1.1/integration-cards.check.cjs docs/design/brand-hub-v1.1/insights.check.cjs`2/2；首次浏览器断言误用Shopify详情标题，按既有“Shopify settings”实际标题修正后走完两种宽度。`npm run typecheck`、JS语法及diff检查通过。1161px/390px验证四卡删除、Shopify设置刷新及侧栏回流、Amazon卡/店铺设置、Community六平台保留。Shopify已保存样例Connected冷直达／侧栏201／66ms、124／79ms。IAB视觉复核剩余四卡正常。真实数据分支待验，未提交。

## 2026-12-03 · 本地服务与目录清理

- 用户授权。将8082后端迁回主目录、停4178、删除upstream，此后只在主目录修改且不新建其他目录。取代此前另一个聊天自行创建worktree和切换4178服务的运行安排；保留4180和当前Integrations未提交修改。规格登记可开发，AGENTS.md新增明确目录/端口约束。
- 清理前核对。upstream HEAD 801a332已包含于主目录6214baf，无独有提交、未提交源码或非忽略新文件。忽略项仅.env软链接、node_modules和dist。旧8082 PID23922及其esbuild子进程、4178 PID23319来自upstream，4180 PID31056来自主目录。
- 失败检查及迁移。8082 cwd为主目录的断言先失败；npm run build通过。保存旧服务健康/页面/API返回基线，停止旧8082并以相同Node运行时、8082端口及127.0.0.1绑定从主目录启动PID35413。迁后/health、/login、/brand/resources/community均200，未登录Community API维持401；Amazon测试卡仍为Amazon渠道、2件商品、1张Banner，新主目录静态资源正常。
- 清理及最终核对。停止4178 PID23319，确认旧API子进程已退出，再执行git worktree remove删除upstream（不需要force）。目录已不存在、worktree列表仅主目录；8082和4180 cwd均主目录，4180 PID31056未重启。主.env原文件及既有未提交修改保留。AGENTS.md与session-handoff.md写明禁止自行新建工作目录。未改业务行为、未写数据库、未创建commit。

## 2026-12-03 · 本地单端口4180

- 需求与规格。用户进一步要求只保留一个端口；取代上条8082/4180双端口约定。4180保留当前页面，复用完整后端请求处理，校验接口与页面后关闭8082。开发清单登记可开发；不通过代理保留隐藏后端端口，不创建新目录，不修改业务规格或库数据。
- 红测与实现。single-port.check.cjs先复现4180 /health为404而非200。src/index.ts导出同一请求处理和显式startServer，直接运行仍自动启动，scripts/dev.mjs显式启动；导入路由不会另开监听。serve.mjs将非预览请求交给同一后端，保留当前页面、资源及既有Origin检查，默认端口改4180。不代理到8082。
- 默认启动收敛。scripts/dev.mjs改为构建后启动统一serve.mjs，使npm run dev也只开4180；保留src/index.ts正式直接启动方式。消费者5173原有两个Vite进程的代理目标仍8082，合并为同端口一个Vite进程并以运行时环境变量指向4180，不修改消费者目录中的文件。后续重启命令条件写入session-handoff。
- 验证。npm run build通过；npx vitest run的admin-connections、admin-quikr、admin-campaigns、admin-surveys、FC隔离、Reorder安全和e2e共53项通过。node --test docs/design/brand-hub-v1.1/single-port.check.cjs 2/2，通过实际HTTP鉴权/Origin/静态资源与1161px/390px页面操作。显式导入src/index.ts无新监听。测试卡在旧8082及新4180均返回Amazon、2件商品/1张Banner。
- 运行结果。8082已停止，消费者5173运行时代理4180，关闭8082后两入口测试卡仍200且内容数量相同。再以npm run dev实际启动统一服务并复跑2项检查通过；启动脚本最后一次lsof快照短暂未捕获监听，后续独立进程/监听核对及完整HTTP/浏览器复测通过。当前4180 PID36496、npm PID36474，主目录运行；4178/8082无监听。AGENTS.md和交接文档只保留4180启动约定，未创建新目录或commit。
- 推送与远程合并。用户明确要求push。fetch发现远程758c093新增统一新版入口及真实菜单接入，先在主目录stash保留本地修改，快进远程后恢复。源码自动合并；三份规格/日志追加冲突保留双方全部记录。远程新版导航、原书签映射、真实设置与新资源保留，本地四卡删除、同进程4180和禁止新建目录约束保留。不应用新增共享迁移，不强推。
- 合并后验证。npm run build通过（含类型检查）；11个Vitest文件97/97通过，覆盖新版入口、构建、相关后台路由及消费者Community；single-port/integration-cards/insights三文件4/4通过，桌面/手机页面与同端口鉴权、旧端口停用保持。diff无冲突/空白错误。按用户本次push授权提交上述本地改动并正常推送main。

## 2026-12-03 · Logo进入Analytics并删除Dashboard

- 需求与决定。用户标注Logo要求直达Analytics，删除/brand/dashboard。核对旧首页引导、真实订单/箱卡摘要和统一新版入口决定，本次取消Brand overview展示，保留对应原菜单及Setup Status。开发清单/本版范围登记可开发，统一默认/旧地址/登录/完成返回，保留渠道和查询，不改库表或指标定义。
- 红测与实现。brand-workspace-entry单元测试6项按预期失败（默认仍Dashboard及旧Dashboard返回200），新浏览器用例同样复现200而非302。删除dashboard.js及加载/服务映射；hub.js在DOMContentLoaded初始化，并兼容旧hash、统一Logo/默认/回退至Analytics。服务端/独立入口共用旧地址映射，旧Dashboard保留原查询；登录默认和设置/导入完成返回一并更新。
- 旧用例更新及回归修正。原Dashboard订单/箱卡摘要和首页引导用例按用户删除需求改为Analytics首页、原菜单与设置返回验收，新增受控正式Analytics数值与禁止旧摘要请求断言，不跳过测试。导入回流回归发现Coupons仍引用重命名前的backToDashboard，导致页面报错；补齐coupon-parity.js两处调用，保留原优惠券逻辑。蛋白棒独立页Logo及启动提示同样改为Analytics。
- 验证完成。npm run build通过；npx vitest run tests/dashboard/brand-workspace-entry.test.ts tests/dashboard/live-analytics.test.ts tests/dashboard/dashboard-build.test.ts 40/40。analytics-entry 3项、旧Dashboard替代1项、journeys2项、navigation-v11 1项、operations相关2项、single-port2项、integration-cards1项均通过（分次执行）。覆盖Logo、302旧地址、首次根入口、文件hash、登录默认/拒绝外部回跳、刷新/后退、渠道和设置完成返回。
- 字段与实操。4180 Chromium 1161×960/390×960，DTC样例Active Household直达/Logo220/112、140/94ms；Amazon128/65、126/79ms。受控正式接口37的直达/Logo220/112、143/98ms，切Amazon读12，旧订单/箱卡摘要请求为0。真实品牌数据分支未登录实测，保留待验。IAB确认旧地址自动到Analytics，从Integrations点Logo返回成功，截图核对正常。语法及diff检查通过，无库表变更、未创建commit。

## 2026-12-03 · 4180 默认进入正式 V1.1

- 需求与定位。用户指出 Account 仍显示 Jamie 样例邮箱及 mockdata。实际 4180 `/brand/settings/account` 载入独立设计稿，资源以根路径为 base，`insights.js` 由此选择样例身份。取代「本地单端口4180」中默认保留预览页面的安排，开发清单与本版范围登记为同端口复用正式 V1.1 路由和现有鉴权。
- 红测。新增 `local-live-entry.check.cjs`，在默认 4180 真浏览器跑出两项失败。未登录 Account 绘制 Jamie、样例邮件和 mockdata，Amazon Survey 未读取受控正式接口的问卷。
- 实现。`serve.mjs` 由常规 dev 入口加载时交给现有正式请求处理，直接运行该文件时仍可做独立原型验收。本地登录来源校验继续在同一监听处理，更新交接约定。
- 浏览器验证。首轮复测发现测试把问卷标题按钮误定位为链接，按实际可访问角色修正。 `node --test docs/design/brand-hub-v1.1/local-live-entry.check.cjs` 2/2 通过。实际 4180 下 Account 未登录引导和原页登录回跳通过。桌面／手机用受控响应走完 Amazon Survey 与 Account 直达及相互切换，Account 65／64 ms 和 64／41 ms，Survey 125／64 ms 和 100／63 ms（直达／侧栏）。应用内浏览器实页显示 Sign in，真实非空业务数据待有登录会话后验证。
- 回归。 `npx vitest run tests/dashboard/brand-workspace-entry.test.ts tests/dashboard/admin-surveys.test.ts` 42/42、`npm run typecheck` 及以 4180 运行的 `settings-native.check.cjs` 通过。4180 单独监听，4178、4280、8082 无监听。

## 2026-12-03 · 正式 V1.1 使用新版 Community

- 需求与定位。用户要求把刚改的新版 Community 用在正式入口。核对「Community 四工作区设计」「Amazon Community mockdata实施」及「独立原型与正式后台」记录，现有新版脚本在正式路径避开样例状态，同时保留了旧正式表格。登记可开发，保留独立原型并把已核实的新界面接正式数据。
- 红测。默认 4180 上的 `community-live-workspace.check.cjs` 两项均失败。Amazon 入口没有新版 Amazon Community 标题，未登录直达 Library 没有新版工作区导航。
- 实现。正式路由复用 Community 三页导航、DTC 卡片和 Amazon 评价卡，接现有按会话与渠道读取及采集偏好保存。Amazon Discovery 的店铺从 `view=brand-hub` 的 Amazon Setup 读取，避免使用旧 Reorder 配置帐号的回退范围。首屏只在 Discovery 并行读取店铺设置，Library 和 Preview 共用已读可见内容。更新视图已有商品字段和店铺读取的库表说明。
- 验收。默认 4180 Chromium 的 `community-live-workspace.check.cjs` 3/3。桌面／手机受控正式响应的直达及切换毫秒数为店铺 176／49、99／48；首条评价 91／48、60／31；评价预览 66／29、66／31；DTC 首帖 76／48、74／32。实点商品筛选、详情、预览、旧书签、店铺设置回流与采集开关，保存响应到达前切页仍会读回新值。原型正式隔离 2/2、统一入口浏览器回归 2/2、正式设置浏览器回归、相关 Vitest 48/48、类型检查以及 `git diff --check` 通过。
- 正式数据实操。MOSH QA 应用内浏览器在 4180 显示 DTC 已保存同步状态和 3 条库内 QA 帖子。冷直达／点击到字段可见的浏览器操作上界为 Discovery 803／500 ms、Library 490／90 ms、Preview 476／69 ms；实际打开首条原帖详情。Amazon 显示 Awaiting written authorization，非空店铺、真实评价及 Amazon 来源采集待相应条件。未写共享库或创建提交。

## 2026-12-03 · 正式 DTC Discovery 对齐独立预览

- 需求与规格。用户在正式 DTC Discovery 标注主区应按独立预览显示。核对「Community 四工作区设计」「搜索条件按社交格式展示」和「正式 V1.1 使用新版 Community」。取代上条将 Collection settings 作为主区的安排。复用原表单；正式采集设置通过默认折叠入口保留，正式搜索暂按不可用显示。
- 红测和实现。浏览器先验证独立预览存在 Select Platforms，再在正式 DTC 入口等待同一标题超时。随后 `community.js` 两个入口复用 Discovery 表单和标签动作，正式表单使用页面会话中的条件，启动按钮标明服务不可用。`resource-operations.js` 复用原采集表单，配合 `community.css` 收进默认折叠区，保存后保持当前展开状态。
- 复验。 `node --test docs/design/brand-hub-v1.1/community-live-workspace.check.cjs` 4/4。1194 px／390 px 对照独立预览验证六平台与图标、三类标签输入，以及正式按钮不可用状态和无样例存储写入；受控采集开关展开、保存、切换读回通过。11 项 Community 单测、两项预览隔离检查、类型、语法和 diff 检查通过。
- 正式账号实操。4180 的 MOSH QA 会话刷新用户原标签页，首屏显示预览式六平台和搜索条件，采集设置默认折叠。展开后看到已存自选模式、同步关闭。键盘展开操作上界为直达 392–718 ms、侧栏 927 ms。鼠标自动滚到折叠区再展开的操作上界为 1758／1668 ms。未改共享库配置。

## 2026-12-03 · 正式入口与 Community 提交

- 用户授权提交并推送当前工作。正式 Community 的首屏渲染依赖新版壳在 DOMContentLoaded 初始化，和 Analytics 首页调整一起提交当前已验证版本。
- 推送前验证。远端 main 与本地起点同为 `08fef93`。`npm run build` 及相关 Vitest 55/55 通过。4180 正式入口和 Community 浏览器回归 6/6。合并验证先复现 Analytics 入口测试沿用独立预览的假设，正式未登录会话显示空指标。补上正式接口的受控非空响应并等待数值绘制，保留原路由和性能断言，Analytics 入口与摘要替代回归复跑 4/4 通过。

## 2026-12-03 · 正式 Integrations 卡片按连接状态展示操作

- 需求与定位。用户要求未连接仅显示 Connect，连接后显示 Settings、Disconnect。核对 F13、D17、真实集成状态和「Integrations 删除四张服务卡片」记录。正式卡片此前始终显示设置深链。开发清单登记为可开发，复用已有服务确认与品牌权限，Amazon 按卖家停用，Recharge 保留卡片和禁用的连接操作。
- 红测与实现。 `integration-cta.check.cjs` 先复现三个失败，未连接的 Shopify 只有旧设置深链，Amazon／Toki 的已配置卡片也缺正确操作。 `insights.js` 在正式状态返回后更新各卡片操作；`settings-native.js` 将原断开确认共用于卡片和详情，失败留在确认框，成功重读。Amazon 断开进入原卖家表单，Recharge 禁用 Connect。连接状态读写沿用原接口。
- 验证。 `node --test docs/design/brand-hub-v1.1/integration-cta.check.cjs` 3/3，现有 live-integrations 与 settings-native 浏览器回归通过，集成状态和配置单测 7/7，类型、语法、diff 检查通过。覆盖桌面和手机的按钮互斥、断开确认或取消、失败重试、刷新读回、只读与未登录、Amazon 按卖家停用。
- 真实页面。4180 MOSH QA 验证 DTC 三个可连接服务都只给 Connect，实际点击 Shopify Connect 进入已有授权设置，再从侧栏返回。Amazon 真实无卖家配置，卡片显示 Connect。DTC 直达有一次 2394 ms，其后三次 694–707 ms，侧栏 958 ms。Amazon 直达／侧栏 689／425 ms。连接或断开真实账号的写操作未执行。

## 2026-12-03 · Analytics 默认显示全部指标

- 需求与规格。用户标注删除 Metric library，默认采用全选展示。复核「Analytics 指标库全选」「V1.1 Analytics 正式事件和归因」和 Belonging 旧卡处理。取代指标选择及排序保存，沿用每个渠道和运行入口当前的指标目录和分组。
- 红测与实现。正式 Analytics 的浏览器回归先将 DTC 保存成两项、Amazon 保存成空布局，复现 DTC 只显示两项。 `insights.js` 的正式及预览渲染改为由当前渠道目录生成完整分组，移除选择、排序及保存动作和 UI，清理专用样式。正式 Belonging 分组复用旧深链锚点。旧选择流程的浏览器断言改为全量、旧布局兼容与渠道隔离，日期、批次和样例刷新断言保留。
- 验证。 `node --test docs/design/brand-hub-v1.1/analytics-entry.check.cjs docs/design/brand-hub-v1.1/dashboard-fulfillment.check.cjs docs/design/brand-hub-v1.1/analyse-restore.check.cjs` 11/11；独立 Belonging 定向回归和设置浏览器回归通过。正式 Analytics 和指标目录单测 9/9，类型、语法及 diff 检查通过。测试跨文件渠道前以独立导航避开 hash 换渠道引发的自动重载。MOSH QA 实际看到 DTC 23 项、Amazon 20 项，Active Household 均为 1，直达／侧栏 390／514 ms 与 374／519 ms。未改库表或提交。

## 2026-12-03 · Brand Hub 项目级设计系统

- 需求与审计。按用户要求使用已安装 UI UX Pro Max，先核对 D01、Community 四工作区、统一新版入口、正式集成卡片及 Analytics 全量指标决定。现行 V1.1、登录、独立资料页和旧网址映射见 `docs/design/hommio-system/01-project-audit.md`。4180 在 360px 复现 Community 与其他页面标题和按钮规格不同。
- 规格与可执行性。开发清单和本版范围登记 DS01。共享原生样式和组件入口经过核对，覆盖正式、独立预览及正式登录。在 UI UX Pro Max 生成的 Data-Dense Dashboard 建议上保留同一套暖色基调、衬线页面标题，以及已定 Community 区域强调色。实施计划和独立状态表记录组件、键盘行为和验收。
- 红测。4180 默认正式入口运行 `node --test docs/design/brand-hub-v1.1/design-system.check.cjs`，Analytics 根样式缺少 `--primary`，移动菜单触发器 `aria-expanded` 为 null。先修共享样式与菜单语义，随后跑相同断言。
- 实现。建立 `tokens.css` 和共有按钮、输入、表头、状态、弹层、反馈及响应式规则。迁移履约、资源、Analytics、设置、Community、登录和独立资料页的样式。Community 使用集中维护的区域紫色，页面标题、表面、间距和控件与全局共享。键盘焦点覆盖窄窗口侧栏、跳过链接、弹层返回及表格容器。保持当前 API、数据字段与权限。
- 浏览器验收。设计系统初次 Playwright 7/7，覆盖 1440/1280/1024/768/390/360 和 200% 字号；独立样例首字段直达 45–136ms、切换 30–111ms。4180 已登录实操订单、批次、Campaign、DTC/Amazon 商品及详情、券、问卷、Quikr、Points、Shopping List、Community 帖子与预览。真实 QA 大部分受测字段在 1 秒内，Community Preview 一次重载上界 1,070ms，保留待验。详细值及环境见验收报告。
- 最终检查。构建、类型、CSS/JS 语法、diff 和相关 Vitest 75/75 通过。全量 Vitest 667/672，现有 Tracking、部分旧 Banner/批量发布测试或独立 iframe 仍有前置缺口，报告列明。仓库未配置 lint 命令。无数据库变更，未提交。
- Tracking 复验。为旧浏览器用例补受控连接响应后，在 390px 复现 Amazon 跟踪值低于首屏。调整 `insights.css` 的事实网格最小列宽，根据可用空间保留两列，加入浏览器回归。1280/390px 的 DTC 和 Amazon 实际深链接及设置入口切换、重试通过，直达 111–207ms，切换 88–114ms。
- 最终工作目录复验。并行 F03 新编辑器在静态入口注册后仍在实施，`npm run build` 与 `npm run typecheck` 复跑在 `admin-recipes.ts:106` 报 TS2339。DS01 浏览器 6/8，当前两项 Recipes 因新编辑器未就绪待验。全量 Vitest 671/677，新增失败为该编辑器测试缺脚本。保留并行变更。


## 2026-12-03 · Brand Hub 电脑端适配范围

- 需求与规格。用户要求品牌后台只适配电脑端，并覆盖不同尺寸的电脑。已在 `AGENTS.md`、开发清单、本版范围和 DS01 响应式规范登记。取代上述 DS01 及历史后台规格中的手机、平板和触控适配要求，电脑窄窗口与缩放仍需验收。本次更新规范，消费者磁贴及消费者端按各自规格验收。

## 2026-12-03 · 正式 Analytics 恢复紫色 Belonging

- 需求与规格。用户框选正式 Analytics 的 Belonging，要求恢复改动前的紫色版本。核对「Community 分析迁入整体 Belonging」「Belonging 删除两张旧社区指标卡」「Analytics 默认显示全部指标」。开发清单和本版范围登记可开发。正式页面采用六项社区指标和两份报告，沿用既有授权、正式库存与商品点击，保留其他分组的全量展示。
- 失败测试。4180 的 `Hosted Belonging` 浏览器用例等不到 Content Collected；`live-analytics.test.ts` 有 3 项失败，正式接口未读取社区库存、授权及明细。确认正式渲染只读取旧指标目录，原社区报告来自独立预览。
- 实现。`insights.js` 以紫色报表替换正式 Belonging 的两张旧卡，`community.js` 和 `community.css` 复用报表组件与紫色样式。Analytics 接口并行读取现有 Community 授权和精简可见库存，用当月非样例事件汇总商品点击，库表用法已登记。首轮实测在 1024px 通过；定位 1194px 测试计时监听随导览重绘丢失，移到文档捕获。社区辅助查询遇到 503 直接进入报告的重试入口，避免自动退避拖延其余 Analytics。
- 验证。`analytics-entry.check.cjs` 与 `analyse-restore.check.cjs` 合计 11/11。修正状态文案换行、指标列排列及表格缩略图对齐后，正式定向用例及独立文件 `Standalone Belonging` 复测通过。旧 HTTP 预览用例仍指向停用的 4178，本轮的独立预览使用本地文件，旧地址在正式 4180 浏览器用例中验收。正式 Analytics、Community 和指标目录单测 17/17，类型、语法和 diff 检查通过。
- 真实浏览器。4180 的 MOSH QA DTC 账号显示 3 条库存、3 行内容和 0 次商品点击，直达／侧栏并滚动至库存可见为 405／480 ms。Amazon 显示待书面授权，真实非空库存待验。768–1920px 受控响应复测直达 133–208 ms、侧栏 82–100 ms，覆盖 Amazon 非空及正数商品点击。

## 2026-12-03 · F03 Recipes 单页编辑与发布

- 用户要求 Brand Hub 运营在一个页面创建、编辑、预览与发布菜谱。新版以 Recipes 替换列表标题与编辑抽屉，保留 2026-12-02 F03 的已发布渠道隔离、下架、已有搭配和购物清单合同。
- 可执行性已写入开发清单与本版范围。复用现有发布 RPC、目录、图片存储和模型服务。依据现有事务保留 30 条食材上限。独立消费者项目仍按旧模板读取兼容内容，新增交互需消费附加字段。
- 红测：`npm test -- tests/dashboard/recipe-editor.test.ts` 的 3 项按预期失败。原写入拒绝空草稿，无结构化发布校验和读取，新编辑器也未注册。

## 2026-12-03 · DS01 页面底色改为纯白

- 需求与决定。按用户指示将整个 Brand Hub 页面的底色改为纯白，取代 DS01 原暖纸底色。同步登记两个规格文件。复用全局 token，保留控件状态颜色及紫色 Belonging 报表。
- 红测。4180 Recipes 直达时计算后的 body 为 rgb(248, 247, 244)，白底断言失败。
- 实现与验证。`tokens.css` 的共享页面底色改为 #fff，`index.html` 的主题色同步改为 #ffffff，更新设计原则和色板。白底及对比度浏览器检查 2/2，`git diff --check` 通过。4180 已登录的 1280px 浏览器实际从 Recipes 切入 Analytics 并返回，主区、侧栏和顶栏均为白色。真实 DTC Active Household 趋势显示的操作上界为直达 632ms、切换 518ms。Recipes 显示现有 querySelector 读取错误，真实菜谱字段本次仍待验。
- 实现：新增 Recipes 列表及新建／编辑路由，复用 Hub 控件与目录选择器；上传、描述确认、排序、草稿、发布校验及实时预览接入当前 Recipes API。现有事务和消费者文本合同得到保留。文档记录结构化输出、30 条上限与消费者端接入边界。
- 定向单测第一轮 8 项通过。类型检查发现目录查询在条件选择字段时推导失败，已改为两条类型明确的选择分支，待重跑。

## 2026-12-03 · 正式 DTC Coupons 页头移除 Segment coupons

- 需求与规格。按用户页面标注移除该入口，延续 D23 预览的页头决定，并取代「V1.1 Segment coupons 正式读取」中的 Coupons 页头入口。开发清单与本版范围已登记。正式分群深链和 Klaviyo 设置链接继续可用。沿用 UI UX Pro Max 对后台主要操作的建议，范围限该页头的次级链接。
- 红测。4180 正式 DTC Coupons 页头断言找到 1 个 Segment coupons 链接，预期为 0。
- 实现与验收。正式 DTC 页头在 `coupon-parity.js` 仅渲染导入菜单。原分群回归经既有 Klaviyo 设置入口切换。Playwright 专项 1/1，通过 809px 受控正式首条券名直达/侧栏 126/65ms、导入菜单、券详情和分群深链。4180 已登录 DTC 实点导入菜单正常，首条 QA 实券直达/侧栏 711/64ms，页头入口计数为 0。类型、语法及 diff 检查通过。未执行真实导入或写入。

## 2026-12-03 · 正式 Campaign Review 移除独立预览入口

- 需求与规格。按浏览器标注删除 Review & Publish 下方的 Open consumer preview，延续 D05 原型将预览放在同页的决定。开发清单和本版范围已登记。采用 UI UX Pro Max 的主要操作建议，同页 Preview by SN 继续使用已有交互和真实卡读取。
- 红测。4180 正式活动详情的 Review 专项找到 1 个 Open consumer preview 按钮，预期为 0。
- 实现与验收。只移除 `magnets.js` 正式 Review 的独立按钮。4180 Chromium 专项 1/1，809px 受控正式活动名直达／列表进入 156／75ms，并实提 SN，确认同页呈现返回商品。应用内浏览器已登录 DTC 复核标注活动，真实活动名直达／列表进入 731／66ms，独立按钮为 0，Preview by SN 可见。真实 SN 读回由受控专项覆盖，本次未提交正式 SN。类型、语法和 diff 检查通过。
- MOSH QA 824 DTC 浏览器实操：发布前必填拦截并定位；保存并恢复不完整草稿；关联真实目录 Chocolate Sea Salt；上传现有 MOSH 食谱成品图，解码为 1200 × 900；生成描述并确认替换；自定义单位、两份用量、步骤重排、手机预览与未保存确认均通过。已有食材图沿用消费者 cutouts 素材。当前环境无图像生成配置，已实测未知食材显示占位与反馈。
- 正式卡读取到发布后改名的标题、封面、食材用量、做法、商品搭配与原归因。加入购物清单后读回并清理该测试购物项；下架后实卡显示不可用，QA 菜谱保留为草稿。正式消费者模板仍需接入结构化份数、图标与按份数量写入。
- 4180 真实 QA 可见字段为已保存菜谱名。浏览器自动化测得列表直达 802 ms、侧栏点击 781 ms，编辑页直达 863 ms、列表点击 493 ms。计时含浏览器工具的等待开销。一次列表重载记录 1133 ms，重载复测 407 ms。1280px 本地受控数据通过渲染帧验收。
- 受控响应 Chromium 用例覆盖保存、上传、AI 失败重试及内容保留，图片替换和删除，食材与步骤拖拽，分数来回换算、排序筛选、渠道切换，以及 1024、1280、1920、760px 布局。正式外部图像模型成功路径待有服务配置后验收。
- 最终验证：`npm test -- tests/dashboard/recipe-editor.test.ts tests/dashboard/recipe-publication.test.ts tests/dashboard/admin-recipes.test.ts tests/dashboard/campaign-banner.test.ts tests/consumer/card-shopping.test.ts tests/consumer/outbound.test.ts` 通过 14 项；`npm run typecheck`、`npm run build`、`node --test docs/design/brand-hub-v1.1/recipe-editor.check.cjs`、`git diff --check` 通过。1280px 浏览器受控数据绘制耗时分别为列表直达／点击 240／62 ms，编辑直达／点击 80／51 ms。

## 2026-12-03 · Campaigns 默认 Active 优先

- 需求与决定。按用户要求将当前渠道列表里的 Active 活动排在最前。核对正式列表兼容和 Banner 顺位记录，保留组内现有顺序、筛选和消费者 Banner 优先级。开发清单及本版范围登记可开发。复用 UI UX Pro Max 数据表格模式及现有状态字段。
- 红测。4180 的混合状态列表按来源顺序显示，实际已过期的活动排第一，两个 Active 分散在其中。默认顺序断言按预期失败。

## 2026-12-03 · D08 Engagement 导航名称

- 用户在 Recipes 页批注将侧栏「运营配置」改为 Engagement。取代 2026-12-02 D08 的旧显示名，侧栏与面包屑沿用共享分组配置，子项、路由和展开交互保持。
- 规格已登记到开发清单和本版范围。更新 `journeys.check.cjs` 后先运行同一导航旅程，新文案断言按预期失败，旧页面匹配到 0 个 Engagement 按钮。
- 实现：在 `hub.js` 更新共享显示名，侧栏及两类页面的面包屑自动更新。同步更新当前使用说明和旅程对照。
- 实现与验证。`magnets.js` 只在列表展示时按现有状态稳定排序。4180 的 809px 受控正式数据两项相关浏览器回归及原型 Banner 顺位回归通过。混合状态下首条 Active 直达／侧栏 108／48ms，过期活动排在 Active 组之后，Paused 筛选和清除正常。4180 已登录 DTC 实操确认前五条均为 Active，首条真实活动名直达／侧栏上界 404／70ms，Ended 筛选只显示已结束活动。类型、语法和 diff 检查通过。真实 Amazon 混合状态本次未测。
- 验证：原导航旅程 1/1、Hub 脚本语法检查和 `git diff --check` 通过。在 4180 的 MOSH QA Recipes 实际展开、收起 Engagement，分别导航至 Batches 与 Campaigns 并核对共享面包屑，再返回 Recipes。本次改动为共享导航文案，未改业务页面的读取。

## 2026-12-03 · DS02 同一对象的并列操作统一用菜单

- 需求与规格。用户标注 Campaign 的 Pause、End、Edit campaign，并将同一对象多个操作的规则扩展到全项目。核对 Campaign 正式管理、问卷状态、集成连接权限、Recipes 编辑及设计系统。开发清单和本版范围已登记。采用 UI UX Pro Max 的数据表格、键盘和焦点建议，复用白色表面和现有状态色。
- 红测。正式 Campaign Review 的操作区实测有 3 个直接按钮，预期为 1。专项浏览器用例先失败。
- 实现。Hub 新增共享 Actions 原生浮层，接入 Campaign、批次、问卷、Recipes、优惠券详情、集成卡片、品牌外观和会员映射。问卷状态变更移到行菜单，继续调用同一生命周期动作。新增 Recipes 行菜单红测并确认在变更前直接显示 Preview。Campaign 专项与 Recipes 表格窄窗口测试已通过。

## 2026-12-03 · Analytics 按指标口径展示经营数据

- 需求与规格。用户确认 UI UX Pro Max 审查方案并要求实现。核对 V1.1 正式事件、全量指标及紫色 Belonging 的历史决定。开发清单和本版范围登记可开发。合并重复归因金额及同源社区库存，估算改按事件口径命名。沿用正式月报与已有事件、授权和原型筛选。
- 红测。正式 4180 浏览器专项无法找到 `Coupon-to-store households`，同一用例锁定趋势、键盘、排序、库存及可见读数。正式接口测试 2 项按预期失败，未提供归因行、分母、Quikr、问卷或优惠券阶段结构。
- 实现。正式接口在同一次事件查询复用 Quikr 搜索和问卷提交，补回比例分母、独立券阶段及归因周期行。Analytics 与独立样例共用 KPI、键盘趋势、排序表格和率值展示。紫色社区报告用一项合并库存、保留两份报告，库表文档已更新。首轮接口测试与类型检查通过。图表及尚未接入指标使用独立样例验收，正式页面保留缺源状态。
- 浏览器实操。4180 的 MOSH QA DTC／Amazon 活跃家庭均为 1。1280px 直达／侧栏操作读数上界为 DTC 886／478ms、Amazon 465／373ms。DTC 紫色区显示 3 条内容、0 商品点击，实点表头排序和趋势方向键，Amazon 显示社区待授权。两个渠道均暂无正式归因报告。
- 验证。`node --test docs/design/brand-hub-v1.1/analytics-entry.check.cjs docs/design/brand-hub-v1.1/analyse-restore.check.cjs` 13/13，通过 768–1920px、150% 缩放、冷启动、渠道切换、回退与过滤、零和缺数、币种和重叠周期、排序及失败重试。768–1920px 受控社区库存直达 129–333ms、侧栏点击并滚到实际字段 82–95ms。最后追加逐题、商品排名、工具和积分图表的受控断言并复跑两项，2/2。正式 Analytics、指标目录、入口和社区的 Vitest 58/58，`npm run typecheck`、`npm run build`、样例渲染、语法与 diff 检查通过。真实平台报告、Amazon 非空社区和待接来源指标保留为待验。

## 2026-12-03 · DS02 操作菜单验收

- 范围与规范。补全菜谱图片、Logo 和 Amazon 商品目录的同对象命令。设计系统 07／08／09 记录公共入口、状态及迁移范围。原有回归通过菜单进入原命令，保留业务断言。
- 实操。4180 DTC 查看真实 Campaign 三个命令并取消 End，查看问卷结果、批次 SN、菜谱编辑和 Logo 菜单。Campaign 活动名直达／列表 999／66 ms。受影响页面字段、环境、首屏时间和待验项记录在设计系统验收报告。
- 验证。构建、类型、脚本语法与 diff 检查通过。独立 Actions 3 项、问卷 23 项、设置与连接 5 项、菜谱编辑、Amazon 资源、Logo 与批次 3 项通过。批量发布旧用例对版本号的断言仍失败，以原直接按钮重跑复现相同结果。真实品牌的已连接集成和会员层级待验。

## 2026-12-03 · Campaign Review 显示 Banner page

- 需求与规格。按 4180 Campaign 详情批注，将 Review & Publish 的 Priority 行改为 Banner page，显示 Banner 配置中的跳转目标。沿用 2026-12-02 活动列表 Banner 顺位及 Review 内嵌预览的决定。开发清单和本版范围已登记。沿用 UI UX Pro Max 的语义 HTML、可描述链接和窄窗口长文本处理建议。
- 红测。4180 Chromium 读到已保存活动数据，Basic information 实际依次显示 Campaign name、Priority、Start / end。新专项断言要求第二项为 Banner page，按预期失败。
- 实操发现。圈选活动存的是商品目标。初版通过关联商品入口打开后，当前真实目录显示 Resource unavailable。更新规格为直接解析有效商品页面，已移出目录则就地显示不可用。延续原有品牌和渠道读取边界。
- 补充红测。浏览器证明商品分支仍缺实际链接，API 专项读取商品目的页时收到 405。随后实现按品牌、渠道和商品 ID 的只读查询，不读整个目录。
- 实现。`magnets.js` 在正式与本地预览共用 Banner page 摘要，活动页直接读取已保存 URL。商品页仅在 Review 通过 `admin-campaigns-live.ts` 查当前已关联商品的有效名称与地址，商品不存在时就地显示不可用。数据库说明和页面模板已同步。
- 验证。4180 真实圈选活动从直达和列表分别在 810／481 ms 显示 Peanut Butter Cup 的商品链接。809px 受控活动页链接为 124／81 ms。Campaign 浏览器回归 4 项、读取接口测试 4 项、构建、类型及语法检查通过。Amazon 商品链接和不可用分支使用受控数据。

## 2026-12-03 · Campaigns Banner position 最多 #5

- 需求与规格。按 4180 列表 #97 批注，取代 2026-12-02「Campaigns 列表显示 Banner 顺位」中的裸权重显示。确认正式位置按同一卡的有效活动动态排序。列表显示按卡确定或不投放，SN 预览显示 #1–#5。实查现行正式 CardHome 使用服务端返回的全部 Banner，交付边界一并取前五。沿用 UI UX Pro Max 的表格语义和可见说明，开发清单、本版范围已登记。
- 红测。4180 Chromium 专项读到 Active 行的 #-4，预期 By card。过期记录夹具有 #97。接口专项用六个已按序匹配的 Banner，正式首页原来返回六条，预期五条。
- 实现。Campaigns 列表改为 By card／—，按 SN 的预览标示实际序号。正式 Card Home 与预览在既有排序后取前五，全部命中集留给已有业务逻辑。消费者接口合同与库表文档已同步。
- 实操和验证。4180 真实 DTC 列表直达／侧栏 387／67 ms，Ended 筛选的截图行显示 —。真实卡的 SN 预览与首页接口返回相同的五项顺序。809px 浏览器六条夹具验证排除第六项。Chromium 6 项、Vitest 19 项、类型检查、构建和 diff 检查通过。

## 2026-12-03 · Analytics 移除 Business 区块

- 需求与决定。用户框选 Business，要求删除整个区块。核对「Analytics · 按指标口径展示经营数据」中的占比及归因表安排，本次仅取消这两项在 Analytics 的展示。正式与独立样例同用分组目录，首屏归因金额和报告读取仍用现有合同。开发清单与本版范围已登记。
- 红测。4180 专项已绘制 DTC Active Household 后仍找到 1 个 Business 区域，预期为 0。
- 实现。正式与独立预览在 `insights.js` 的共享分组中排除 Business，清理两张卡的前端模板，Overview 继续从周期行计算归因收入。更新浏览器目录与排序断言，在商品与社区表格继续验证原排序操作。
- 验收。应用内浏览器两渠道均未找到 Business，且核对 Overview 归因收入标题。已登录 Active Household = 1 的直达／侧栏为 DTC 356／373ms、Amazon 479／475ms。809px 与 1440px Chromium 使用受控非空报告确认原 Business 地址及侧栏均显示当前渠道的 Analytics，受控金额可见。浏览器 14/14、Vitest 12/12、类型、脚本语法、样例渲染及 diff 检查通过。两渠道真实账号暂无归因金额，金额正例由受控报告验证。

## 2026-12-03 · 后台原生下拉箭头留白

- 需求与规格。按 4180 Campaigns 状态筛选批注统一下拉箭头留白。查过 DS01 控件、区域 CSS 及已有 Actions 规范。原生单选下拉通过共享 token 使用 12px 侧边留白，文字与图标之间预留间距。设计沿用 UI UX Pro Max 原生语义、标签和键盘建议。开发清单和本版范围已登记。
- 红测。4180 Chromium 的 Campaigns 状态筛选仍使用浏览器默认箭头，计算样式为 appearance:auto。共享箭头和间距专项按预期失败。

## 2026-12-03 · Brand Hub 紫色统一为 CTA 色系

- 需求与规格。用户要求所有后台紫色统一使用现有 CTA 及同色系。核对 DS01、Community 和正式 Belonging 的旧颜色决定，开发清单与本版范围登记可开发。清查区域主题、样例标记、报表、品牌样例及预览默认值；真实自定义品牌色和素材继续使用各自来源。
- 红测。4180 Belonging 标题为 rgb(103, 65, 165)，预期与系统按钮同为 rgb(156, 67, 45)。Community 交互令牌仍使用紫色覆盖。独立 Brand identity 样例为 #B850D1／#EADBF3，预期 #9C432D／#F4E7DF。三项颜色断言按预期失败。
- 实现。去掉 `tokens.css` 的区域覆盖，样例标记绑定共享主色、选中底和描边，Belonging 使用主色和由选中底衍生的浅色。移除仅用于局部主题的 body 标记。品牌样例和无配置预览从同一根令牌取值，明确标为样例的旧颜色随默认值更新。设计原则、色板和实现规范已同步。
- 实操与验证。4180 已登录 DTC 切 Instagram 筛选、打开详情及检查 Belonging，切 Amazon 检查授权态。真实和受控首屏操作上界按开发清单记录，真实内容库一次直达为 1316ms，复测 366–470ms。真实 Brand identity 主色为空，非空自定义色由独立配置验证。Analytics 浏览器 8/8，设计系统专项 4/4，Vitest 47/47，类型、脚本语法、样例渲染、旧紫色色值审计及 diff 检查通过。
- 实现。tokens.css 定义共享箭头间距，hub.css 统一原生单选下拉的图标和文字区，区域样式调整局部 padding 和背景层以保留共享箭头。无业务读取或请求改动。
- 实操和验证。4180 已登录 DTC 核对 Campaigns 状态筛选、顶栏渠道和 Recipes 排序的 12px 图标留白，用键盘进入 Ended。真实活动名直达／侧栏为 359／69 ms。下拉专项、基础响应式、键盘导航、缩放、活动筛选与菜谱回归通过。

## 2026-12-03 · Recipes 嵌入真实消费者预览

- 需求与方案。按 Recipes 弹窗批注，延续 D21 与 Brand identity 的真实手机页面，取代 F03 弹窗里的本地重绘。复用同一个 iframe、9:16 手机框与正式消费者详情路由。开发清单及本版范围已登记，沿用 UI UX Pro Max 原生对话框、焦点、加载和窄窗口建议。
- 红测。Chromium 从已保存食谱打开 Preview 后找不到消费者 iframe。接口专项创建已存草稿和未保存输入的预览均落入保存校验，返回 400。两个入口按预期失败。

## 2026-12-03 · Batches 行操作仅显示 Configure

- 需求与规格。用户框选 Batches 总列表的 Actions，要求移除 Show SN，直接显示 Configure。核对 DS02 及按箱配置记录，开发清单与本版范围登记可开发。范围是总列表每行的动作。
- 红测。4180 已绘制一条批次记录，浏览器找不到可见的行级 Configure，按预期失败。
- 实现。总列表行直接渲染原 Experience 配置链接。浏览器断言覆盖两渠道和窄窗口，旧箱单的 SN 验收通过原深链接进入。
- 实操与验证。4180 已登录 DTC 实点 Configure 进入同一批次的 Experience。真实批次号总列表直达／侧栏 574／50ms，配置直达／行按钮 476／61ms。809px DTC 和 1440px Amazon 受控非空数据均在一秒内。浏览器 4/4、Vitest 8/8、类型复测、脚本语法和 diff 检查通过。
- 实现。共享消费者 iframe 支持指定路由。Recipes 列表及编辑器弹窗使用真实 5173 食谱路由。4180 为已授权品牌提供短期只读数据，复用原菜谱读取、解析及配对范围。
- 真实 DTC 实操。列表的 Raspberry yogurt bowl 草稿在消费者 CardShopping 中加载真实标题、图片、食材和步骤，弹窗点击到实际标题 530 ms。编辑器未保存标题预览 505 ms，丢弃后列表保留已保存原名。

## 2026-12-03 · 批次详情移除 Experience 标签

- 需求与规格。用户框选批次详情中的 Experience 标签，要求删除。核对 D20、行级 Configure 及 Preview & publish 的入口规则，开发清单与本版范围登记可开发。详情保留 Overview 与 Cards，配置由显式编辑链接进入。
- 红测。4180 受控正式批次的旧只读地址实际显示 Overview、Cards 和 Experience，预期只有 Overview 和 Cards。
- 实现。详情和配置导航共用两个批次标签。旧只读地址按 Overview 渲染，配置及引用统一使用显式编辑地址。Preview 返回相应流程，样例发布后打开 Overview。更新受影响的配置和发布浏览器断言。
- 实操与验证。4180 已登录 DTC 直达旧地址／总列表鼠标点击到真实批次号 476／77ms，键盘进入 28ms。走通 Cards 和 Configure，配置号点击后 53ms 可见。809px DTC 和 1440px Amazon 受控入口均在一秒内。浏览器 6/6、批次流程单测 3/3、正式订单和批次 Vitest 8/8，类型、语法及 diff 检查通过。
- 验收。Recipe 编辑器 Chromium 回归在同一消费者 Vite 页面验证列表和当前编辑的实际标题、9:16 手机框、步骤显示及关闭。9 项相关 Vitest 通过，包括跨品牌读拒绝、清单写拒绝及草稿字段不保存。类型检查、构建及语法与 diff 检查通过。

## 2026-12-03 · Recipes 内嵌预览同步真实消费者页面

- 需求与规格。按 Recipes 新建页内嵌 Consumer Preview 批注，取代上一条中保留本地 Draft preview 的决定。延用 D21 和 Recipes 弹窗所用的手机框与真实消费者路由，短暂停止输入后同步快照。两个 iframe 的连接状态分别处理。沿用 UI UX Pro Max 的异步反馈、可访问标签与保留焦点建议。开发清单和本版范围已登记。
- 红测。Chromium 在新建页内嵌区未找到消费者 iframe。接口独立更新测试发现旧逻辑每次生成新号，未按原会话刷新，均按预期失败。

## 2026-12-03 · 批次详情移除 Edit experience 操作

- 需求与规格。用户明确要求删除批次详情 Actions 中的 Edit experience。核对同一对象操作菜单、批次标签移除及行级 Configure 约定，开发清单和本版范围登记可开发。页头唯一的 Preview 采用 DS02 单操作规则。
- 红测。4180 专项加载批次详情后，Preview 仍收在 Actions 内，直接可见断言按预期失败。
- 实现。Overview 和 Cards 的共享页头直接渲染 Preview，移除 Edit experience 命令及其处理。相关测试从总列表 Configure 或正式配置链接进入配置页。
- 实操与验证。4180 已登录 DTC 点 Preview、切 Cards 并由列表 Configure 进入配置。正式 Preview 显示现有待启用提示。真实批次号直达／点击 462／17ms。809px DTC、1440px Amazon 受控详情均在一秒内。浏览器 4/4、批次流程 3/3、正式订单与批次 Vitest 8/8，类型、语法和 diff 检查通过。
- 实现与验证。Recipes 内嵌复用真实 iframe 和 9:16 手机框，合并连续输入后更新短期会话。弹窗状态与内嵌独立。真实 4180 新建页从改名到消费者标题显示 351 ms，输入焦点保留，关闭弹窗后仍能再次同步。Chromium 编辑器回归、7 项相关 Vitest、类型与语法检查通过。

## 2026-12-03 · Brand identity 保存入口可见

- 需求与定位。用户标注 Amazon Brand identity 缺少保存。在 4180 的 MOSH QA 实际复现 Preview only 和孤立的 Extract website colors。核对 D02、品牌资料的原生接口及 DS02，补充本表单的保存规则，保留现有实体 Actions 约定与品牌写入范围。开发清单和本版范围已登记。
- 红测。4180 的 809px Chromium Amazon 受控可写品牌已加载，Save 在菜单关闭时不可见，直属按钮断言按预期失败。
- 实现。`insights.js` 与 `insights.css` 将 Save brand identity 作为表单主操作直接呈现，取色作为辅助操作。无可写资料时，禁用按钮并关联旁边的说明。请求期间显示 Saving…，沿用原保存校验、失败反馈和读回。登录账号与品牌资料并行读取，未改接口和库表。
- 实操与验证。4180 已登录 Amazon MOSH QA，实测昵称绘制直达 684ms、从 Account 侧栏进入 683ms，保存可见且说明可读。此前从 Analytics 切入的工具计时为 1083–1103ms。当前 QA 缺可写品牌资料，未写真实品牌。浏览器受控流程验证 809px Amazon 按钮可见、非法颜色聚焦、失败保留输入、保存重试和刷新读回，以及 1440px DTC 无资料禁用和只读账号。`settings-native.check.cjs`、品牌资料 Vitest 2/2、类型、语法、diff 检查通过。

## 2026-12-03 · Brand identity 保存移至页头

- 需求与规格。按 Amazon 页面批注，将上一条位于表单底部的保存主操作移至全页标题行右侧。复用公共页头及主按钮，与 Website URL 的取色工具分开。保留禁用说明、Setup 返回及保存校验。已更新开发清单和本版范围。
- 红测。4180 专项浏览器用 809px Amazon 可写数据加载页面，页头未找到 Save brand identity，按预期失败。
- 实现。`insights.js` 将单一主按钮放入共享 `.heading-actions`，按已读权限呈现并保留 Setup 返回入口。禁用说明紧接页头，取色留在 Website URL 下。交互规范同步更新。
- 实操与验证。4180 已登录 Amazon MOSH QA，品牌昵称直达 690ms，从 Account 侧栏进入 676ms。首屏标题右侧只有一个保存按钮，禁用说明位于表单上方。真实品牌无可写资料，受控浏览器验证 809px Amazon、1440px DTC、Setup 返回、非法值聚焦、失败重试及刷新读回。设置浏览器专项、品牌资料 Vitest 2/2、类型、脚本语法和 diff 检查通过。

## 2026-12-03 · Analytics 商品排名表

- 需求与规格。按 Amazon Product ranking 区域批注，将来源占位改成当前渠道完整目录表。沿用页面列举的曝光、点击、跳转和转化率，取代「按指标口径展示经营数据」中样例的 Recommendation CTR。核对 schema、事件合同和消费者实际埋点，登记开发清单与本版范围。
- 红测。正式 Analytics API 两条专项用例因缺少 products 字段失败。4180 Chromium 表头断言发现仍显示旧的 Recommendation CTR 等列，按预期失败。
- 实现。目录按品牌／渠道分页与原事实并行读取。现有事件按实际目录主键汇总，旧指标读数沿用同一计数函数。网页复用可访问排序表，默认按 Click 降序，处理缺数、零、空目录及局部失败重试。数据库使用和指标口径同步登记。
- 实操与验证。4180 已登录 MOSH QA，Amazon 真实目录 2 件，DTC 真实目录 5 件；DTC Chocolate Sea Salt 为 9 次点击、4 次跳转、44.4%，两渠道曝光均暂无数据。实际切渠道并用键盘排序。首条真实商品名在 Amazon 直达／Account 侧栏 814／465ms，DTC 901／471ms。Chromium Analytics 8/8，复测缺数、失败重试、空目录、排序及 768px／150% 的表格内滚动；类型、构建、语法与 diff 检查通过。

## 2026-12-03 · Batches 行入口改为 View

- 需求与规格。按 Amazon 列表批注，将此前「Batches 行操作仅显示 Configure」的单行入口文案替换为 View。保留原链接和批量文案。开发清单与本版范围已登记。
- 红测。4180 的受控 DTC 批次行仍显示 Configure，View 可见性断言按预期失败。
- 实现与验收。`magnets.js` 将共享列表行文案改为 View；同一批次链接、订单内操作和 Configure selected 沿用原逻辑。4180 已登录 Amazon 实点 View 进入同一批次配置，再从侧栏返回。真实批次字段总列表直达／侧栏 481／59ms，配置直达／点击 379／57ms。受控 809px DTC／1440px Amazon、箱单流程及旧链接浏览器 3 项通过，独立批次流程 2 项、语法和 diff 检查通过。

## 2026-12-03 · Batches 整行查看与移除总列表批量配置

- 需求与规格。按两条 Amazon 批注，取代此前「Batches 行入口改为 View」及 D05 在总列表选箱配置的安排。整行打开 Overview，保留 Batch ID 键盘入口和独立 Order 链接，移除总列表行操作列及批量勾选。订单箱单和配置深链接继续可用。开发清单与本版范围已登记。
- 红测。4180 正式入口的受控批次列表仍渲染一条批量配置栏，新增浏览器用例按预期失败。
- 实现与验证。`magnets.js`、`magnets.css` 复用整行路由和焦点样式，移除总列表批量栏及两端操作列；配置链接、订单内选箱及搜索回退沿用原流程。4180 已登录 Amazon 点击 Product 单元格和用 Batch ID 按 Enter 均进入 Overview，实查无勾选或 View。真实批次号总列表直达／侧栏 477／37ms，详情直达／整行点击 474／51ms。809px DTC、1440px Amazon 正式受控与订单箱单浏览器 4 项通过，独立批次流程 2 项、脚本语法和 diff 检查通过。

## 2026-12-03 · Batches 移除状态筛选

- 需求与规格。按 Amazon 批注移除总列表状态下拉，取代「Batches 整行查看与移除总列表批量配置」中保留该下拉的安排。共享搜索、状态列及整行查看继续使用。开发清单和本版范围已登记。
- 红测。4180 批次目录仍找到一个 Filter by status，下拉缺失断言按预期失败。
- 实现与验收。`magnets.js` 的 Batches 共用工具栏只渲染搜索。4180 已登录 Amazon 实测无结果、真实序列号找回记录、点击行进入 Overview。首条实际批次号直达／从 Account 经侧栏为 489／91ms。两渠道浏览器与 SN 反查 2 项、Campaign 状态筛选键盘回归 1 项，语法和 diff 检查通过。

## 2026-12-03 · 统一页面级搜索位置

- 需求与规格。按 Batches 批注盘点页面级查询，覆盖两渠道的订单、批次、活动、商品、券、问卷和食谱。沿用 UI UX Pro Max 对焦点、键盘和窄窗口建议，复用共享页头。原列表过滤、授权和数据路径继续使用。开发清单与本版范围已登记。
- 红测。4180 的受控 Batches 列表能加载真实形态的数据，页头仍找不到已存在的搜索输入，断言按预期失败。
- 实现。共享 `Hub.head/pageSearch` 接入订单、批次、活动、DTC／Amazon 商品与券、问卷及食谱；旧样例 Community 列表也用同一个页头。保留各列表查询和筛选处理，窄窗口沿用页头换行。样式与模板规范一并更新。
- 浏览器验收。实际 4180 登录 MOSH QA 核对两渠道七个列表的搜索均在标题右侧。DTC 有非空数据；Amazon 的 Coupons、Survey、Recipes 只见空目录，非空行为由受控数据验证。在真实 DTC 批次搜索中实点无结果和找回批次，焦点保留。809px 和 1440px 两渠道 28 组受控检查覆盖页头位置、搜索、焦点、直达与侧栏、页面横向溢出；附开页耗时见设计系统验收。旧独立 `resources.check.cjs` 在运行模块前缺少 `location`，用正式浏览器矩阵验证商品页。

## 2026-12-03 · Points 正式清单动作与后台对账

- 用户要求原 Points 流程真实发布、消费者实卡发分及品牌读回。优先采用正式清单事务的新增记录作为计分凭据，保留每卡上限，另存 UTC 每日次数，沿用 Rewards 读回账本。
- 红测。积分读写 API 缺少动作发布接口，真实 PostgreSQL 清单新增未写账本，正式 Rewards 未显示已获得积分，三处分别复现。
- 实施。Points 原行内编辑和确认流程原子发布清单规则及已存在的券门槛。结算触发器沿同卡已有事务记账，保留每卡上限；旧已启用规则需品牌另外发布才生效。Rewards 按真实问卷和清单结算事件读出本月积分。
- 已获用户授权安装两份 Points 迁移。共享库记录为 `20261203060917`（券门槛）、`20261203060927`（清单）。本机 Chrome 的 QA 824 已保存分值首次打开／侧栏切换 961／347 毫秒。DTC 卡钱包 45→49，刷新后仍为 49，Rewards 本月 10→14。成功操作 `89c30e39-feb5-449b-8d61-1f2e27d0926b` 精确对到一条事件和一条 4 分账本；同操作重试无重复，超日限有 0 分事件且无账本，Amazon 无计分事件与账本。测试清单项已移除，QA 规则恢复关闭，保留 4 分测试记录供回查。
- 隔离 PostgreSQL 补验并发。两次并发新增争用一个剩余名额，均成功新增清单项，积分只写一条 4 分记录。核对发布冲突回滚、每卡积分上限产生 4 分及最后 2 分、已存在的启用旧规则在发布前不发分、服务角色调用及匿名无发布权限。
- 本机 Chrome 复核现有 QA Shopify 券 Edit → Apply → Save Changes → Publish changes，25→26 分，后台刷新与真实 DTC 钱包 offer 一致。复核后恢复 25 分。

- 补充 Points Earning Rules 的可用性说明。用户报告多项控件不能操作，并指明积分动作区块。直接核对已打开的 MOSH QA DTC 页面，清单字段可编辑，逐卷奖励已有管理来源，其他自动发分待接通。
- 页面用例先复现问卷行无管理入口、只改清单仍出现优惠券门槛确认文案。改为逐卷管理入口和对应的发布提示。实操已登录 QA 页面，确认清单开关和分值能进入发布确认，取消并丢弃验证草稿。问卷链接到新版 Survey。未修改 QA 规则。15 项定向测试、类型检查通过。

## 2026-12-03 · Points 完成三个实际结算入口

- 用户明确要求接通打开实卡、点击推荐商品、领取优惠券。复用实卡的活动事件、首页推荐解析和领券事务，先登记三种动作的去重与真实凭据。
- 红测复现新版 API 将 Open card 返回为不可写，隔离 PostgreSQL 旧发布函数拒绝该动作。接入三项原子发布、实卡结算和 Rewards。消费者对首页商品 Banner 同样记录明确商品 ID，钱包在该卡计分事件写完后刷新。
- 隔离库运行真实首页与领券函数。单次打开 4 分，次日命中每卡封顶仅发 2 分。推荐点击累计 3 分，未推荐、不同品牌及重复商品均未发分。新领券 2 分，重复领券、门槛不足及 Amazon 不多发或扣码。两会话并发同卡打开只计 1 笔。品牌端 26 项、消费端浏览器 10 项及双构建通过。
- 获用户批准安装共享迁移与领取一张 QA 测试券。共享库仅应用本次迁移 `20261203072628`。
- QA 824 实测。品牌新版同时发布三条测试规则。浏览器打开真实 DTC 卡得到 2 分，后续推荐和领券通过正式实卡 API 操作。钱包从 49→51→54→59 分，Chrome 手机钱包实读 59 分，后台 Rewards 从 14→24。三笔账本逐条与事件连接，领取只分配一张 Test only 券，核销未执行。重试推荐与领券无额外积分。QA 三条规则已恢复关闭，账本和测试券保留。Points 非空分值直达／切换实测 417／381、455／423、1033／382 毫秒。
- 恢复 QA 规则后，另用移动 Chrome 从真实首页点推荐商品，核实客户端发送当前已登记商品的 ID。清理临时验收服务，保留 Brand Hub 8081 和消费者 5173。

## 2026-12-03 · Membership 移除样例等级

- 用户要求逐菜单处理正式页 mockdata。核对 Membership 现有 Shopify、Toki 连接与等级合同，以登录品牌的只读状态替换模拟授权，保留原连接入口。
- 红测复现了 Membership 读取不相关的 Klaviyo 状态。正式页只读本品牌 Shopify 与 Toki。先绘制真实 Toki 状态并独立核验已保存的 Shopify 授权，厂商失联时允许重试。Chrome 验证 QA 824 实际未连接、无样例和等级同步按钮、设置跳转及 Amazon 不出现该菜单。直达／侧栏测得 1166／729、1277／1112、788／397 毫秒，尚未稳定达到各 1 秒。

## 2026-12-03 · Analytics 的 Quikr 搜索指标

- 红测复现正式 Analytics 未返回 Search volume 和 Search hit rate。沿原指标库接入当前品牌渠道、当月的 `hommio_event.name=quikr_search`，统计 `properties.outcome`，无样例填充。
- 本机 Chrome 中，QA 824 的 DTC 实卡和 Amazon 实卡各提交一次未命中查询。后台 DTC 搜索量 3→4、命中率 25%，Amazon 0→1、命中率 0%，每次只影响自己的渠道。共享库确认两个 SN 分别落一条 `outcome=none` 的真实 QA 记录。
- Points、Analytics、Membership、消费者 Earn 和路由相关定向测试通过，构建及差异检查通过。QA 搜索量直达／切换 DTC 1001／814 毫秒、Amazon 391／830 毫秒。
- QA 实际走查品牌 Quikr，红测复现 Amazon 的 Find offers 和消费者样例券包链接。正式页按渠道展示券能力，DTC 说明券包由已登记实卡打开。

## 2026-12-03 · Dashboard 替换剩余样例

- QA DTC 走查发现首页 4 个样例区块。浏览器红测复现，保留实际订单和批次。首页改读真实日期指标、活动与 Setup Status，使用常规日期切换，未配置与读取失败分别展示。DTC 带真实活动；Amazon 空活动。
- 隔离 Chrome 验证首页无样例、真实指标和活动跨渠道不串、订单查询失败不挡批次。共享 QA Chrome 验证 DTC/Amazon 各 1 个活跃家庭，直达／点击 1220／496、953／565 毫秒，日期切换验证 7 个 UTC 日。补提前读取并复跑 64 项定向测试和构建通过。
- 提前读后共用 QA 直达／切换达到 DTC 1023／456、Amazon 444／415 毫秒。首页区间请求随后限定为首页字段需要的事件，隔离浏览器、定向测试及构建复跑通过。

- 2026-12-03 · 实卡 Quikr 按登记 SN 单独读取快捷菜单，商品和外部服务在点选时读取。消费者不在首屏等待 Campaign、商品目录或出站配置。独立 MOSH QA 824 的原 DTC 样例 UTM 被合同拦截。QA 专用配置保存后，实卡返回 5 个商品及 3 个品牌服务地址，均带 QA UTM。
- Quikr 联调验收：本机正式磁贴构建、新移动浏览器上下文，MOSH QA 的 Find a bar 冷开 640／839／541／422／505／538／938 ms，券包切回 403／777／543／660 ms。开发服务另有一次 4788 ms。5 个带 QA UTM 的真实商品页均返回 200，物流进入品牌页面，订阅进入 MOSH 的 Shopify 登录。真人操作窗口出现 Track my order 草稿并进入物流入口。精确标题现在可在品牌已筛选目录内直接返回带 UTM 的商品；泛化搜索实测有一次 503。后台定向 24 项通过，消费者定向 24 项串行通过。

- 2026-12-03 恢复 DTC For You 商品展示与结账。已核对旧归因规则并用 Chrome 重现点击商品直接离站。标准商品 Banner 和商品卡重新打开经验证店铺的 Shopify 商品组件，Buy now 用所选可售规格生成 Shopify checkout permalink，携带服务端已解析的品牌 UTM 和折扣。通过浏览器测试商品展示、规格切换、真实窗口导航到模拟 checkout 地址、缺配置回退和篡改地址拒绝。消费者构建通过。三项账号、导航测试在修改前的版本也失败。实店核销与订单归因未验。


### 2026-12-03 · 登记卡 Quikr 品牌文档检索（可开发）
按品牌和渠道把商品详情、规格、活动公开内容及入口说明组成 Markdown。只返回本卡可见且能由资料支持的结果。文字和语音使用相同查询，严格比较数值与计量基准，区分资料缺失和无结果。以真实 MOSH 商品、订阅入口和首屏快捷名验收。此项更新此前只按页面标题匹配的范围。

## 2026-12-03 · 同步 Brand Hub main 并恢复本地改动

- 需求。处理本地未提交工作与远端 main 两个提交的重叠。Git stash 保留合并前跟踪及未跟踪文件，main 快进至 `5aa0db8`。
- 合并决定。遵循开发清单中 Analytics 接替 Dashboard 的现行规格，保留旧 URL 跳转和远端浏览器回归；旧 Dashboard 模块及预读退出工作区，原代码留存于 stash。正式预读合并远端 Community 子路径和本地 Membership 接口；开发清单、本版范围与功能记录保留双方历史。
- 验证。合并前后分别运行 `npm test`，合并后 679 项通过，7 项失败及 Quikr guide 测试文件缺实现无法加载，失败清单与合并前一致。`npm run typecheck`、`git diff --check` 通过，Git 索引无未合并条目，本地 main 与 origin/main 同步。
- 本机 4180 Chrome 验证 Analytics 入口与旧书签、正式 Community、Account 和 Amazon Survey，10 项浏览器测试通过。受控非空字段的直达／切换耗时为 Analytics 活跃家庭数 232–320／81–129 ms、Community 已保存店铺与首条内容及同步状态 76–184／30–98 ms、Account 邮箱 80–95／46–95 ms、Amazon Survey 首条标题 181–188／64–81 ms。另以受控响应核对 Membership 的 Connected 状态，桌面 223／95 ms，手机 159／47 ms，每次进入各发一次状态请求。真实账号非空数据与性能沿原验收记录待复验。

## 2026-12-03 · Community Discovery 规则、正式内容与采集交接

- 需求与规格。根据本次补充，替代此前正式 DTC 的 Collection settings 折叠区与仅会话 Discovery。开发清单、本版范围登记保存回显、外部采集交接和三处共用可见内容。保留书面授权与 Amazon 高星评价范围。
- 失败测试。运行 `npm test -- tests/dashboard/live-community.test.ts`，原有六项通过，两项新增回归因保存返回 400、旧设置仍渲染而失败。


### 2026-12-03 · Quikr 已登记卡品牌知识文档
先运行新增规格、卡可见性、菜单单次读取及语音候选用例并确认失败。接通当前品牌文档与品牌前台出处后，MOSH QA 五款商品的每条蛋白质已核对。实卡测过中英文严格比较、未命中、品牌入口和归因；口味查询已排除同名活动。后台覆盖商品导入、Amazon 已确认规格与营养计量。启用实卡的正式构建七次无缓存到 Find a bar 为 494/655/421/607/926/790/491 ms；开发服务器仍有超过 1 秒。真人本轮未获得蛋白质问句录音，MOSH Admin 正式读取和私人顾客会话仍待授权验证。
- 实现。新增任务迁移和独立领取／回传接口，Discovery 保存回显并显示队列状态，移除 DTC 折叠设置。Brand Hub 和登记卡沿用可见帖视图，缺关联商品的 DTC 社交帖可仅展示内容。同步更新库表、对接和采集交接文档。隔离 PostgreSQL 已成功安装迁移，继续验证浏览器实操和回传。
- 隔离验收。Chrome 经实际 Brand Hub API、PostgREST 与 PostgreSQL 保存四类 Discovery 配置、刷新回显、启动、领取和回传。同一条测试帖在 Library、Consumer Preview、DTC 登记卡读回且可收藏。验过不同品牌和 Amazon SN、关联商品隔离、重复原帖、条件不匹配和旧租约。直达／页内切换实测 Discovery 96／47 ms、Library 74／30 ms、Preview 82／30 ms、消费者卡 267／113 ms。21 项相关单测和 4 项 Chrome 回归通过，两个项目构建和 Brand Hub 类型检查通过。本轮截至此记录只写入隔离库，真实平台采集交由指定团队接入。

内置浏览器实测曾报告语音服务网络失败。复用既有 Groq 服务，为 QA 824 增加按用户确认上传的 Whisper large-v3 录音路径。模型查询 HTTP 200，实卡可用性为 true。最终 70 项后台及 14 项消费者浏览器测试通过。用重新启动的正式后台复测，正式实卡新上下文冷开 464/590/627/472/488/473/406 ms；券包切入 859/830/829/830 ms。真人发声和品牌账户验证仍需测试者完成。

## 2026-12-03 · Brand Hub 与消费者端同步远端

- 两个仓库均备份本地跟踪和未跟踪文件后快进。Brand Hub 至 `f313f1b`，User Experience 至 `4188166`。处理远端设计系统、Analytics、Recipes 与本地 Discovery、Points、Membership、Quikr 的重叠，保留 Campaign 前五条和标准 DTC 商品购买流程。
- 最终复验。共享库仅查询元数据，发现原有设置和帖子基表允许普通角色直接读取。迁移启用行级安全并收回直接授权，在新建隔离库重放及验证。等待授权期间未改共享数据。消费者一次开发服务冷开超一秒，随后并行读取帖子与外链配置并加入底栏预读。在 `f313f1b` 新版设计及启用登记卡入口的消费者构建上，隔离 Chrome 直达／切换为 126／31、114／45、82／30、221／113 ms。新版 Brand Hub 四项 Chrome 回归、消费者三个相关浏览器用例均通过。
- 冲突处理。保留设计系统的 Community 样式、Belonging 报告与 Points 表格键盘访问，正式 DTC Discovery 沿已确认的保存和排队操作。合并 Recipes 与 Membership 预读、Quikr 路由和 Analytics 的正式月报及旧日期接口。消费者 Quikr 沿共享 Type／Speak 控件，保留独立菜单读取、结果依据、录音确认与失败重试。For You 只为有可用券的 DTC 卡显示 Use Coupons。
- 品牌后台验证。 `npm run typecheck` 与 `git diff --check` 通过。`npm test` 为 721 项通过、7 项失败，失败项与已记录的 API key、领券替身、券目录、Campaign 发布和 Reorder 问卷基线一致。此前缺少实现的 Quikr 测试文件本次已能运行。本机 4180 Chrome 的 12 个 Analytics／Community 浏览器用例均通过，Analytics 有一次直达 1114 ms，独立复测受控活跃家庭数的 DTC 169／49 ms、Amazon 151／48 ms。Discovery 已保存标签直达／切换桌面 175／30 ms、手机 113／47 ms。Community 受控店铺、评价和帖子直达 65–172 ms、切换 30–64 ms，真实业务数据未重测。
- 消费者端验证。 `npm run build` 与 `git diff --check` 通过。Chrome 30 项相关用例通过，覆盖正式卡导航、DTC 有券才显示入口、两渠道共享 Quikr 控件、录音和搜索分别确认、Shopify 规格及受控结账、外链归因。两仓库均无未合并文件，本地改动保留为未提交状态，合并前工作仍各有一份 stash。

- 推送前远端新增 `dbc1dcd`。重放尚未发布的提交，合并搜索和列表规格、Analytics 的正式商品曝光数据和本地积分来源，并保留双方的测试与功能记录。
- 重放后类型检查、70 项定向测试和 3 项 Chrome Analytics 用例通过。4180 受控活跃家庭数直达／侧栏切换为 DTC 374／64 ms、Amazon 178／63 ms。

## 2026-12-03 · Points 移除 Add Coupon Reward

- 需求与规格。按 Coupon Unlock Rules 批注，移除正式 Points 标出的 Add Coupon Reward。正式规则兼容既有券门槛的编辑权限与保存，独立样例仍用于演示新增流程。开发清单及本版范围已登记。
- 红测。4180 正式页面已加载门槛数据，浏览器仍找到一个 Add Coupon Reward，断言按预期失败。
- 实现与验证。`points.js` 在正式页省略新增按钮，现有行的 Edit 沿用原事件和权限。4180 已登录 DTC 的真实 QA pantry 门槛 25 pts 直达／从 Coupons 点击 373／404ms；实际打开抽屉读到 25 并取消。1259px Chromium 验证编辑、Apply 和 Discard 恢复，正式 Points Vitest 3/3、脚本语法和 diff 检查通过。

## 2026-12-03 · Quikr 与 Points 编辑状态

- 需求与规格。已登录 4180 实操复现 Quikr 有无法保存的 Edit、服务关键词仍取焦点。Points 把只读规则渲染成 12 个禁用输入，干净页面仍有禁用保存栏，变更审核没有列出前后值。保留原字段权限、批量发布与独立样例。已登记开发清单和本版范围。
- 红测。正式 Chromium 中 Quikr 带 `edit=support` 仍显示编辑表单；Points 只读区仍包含四个控件。两条可执行断言按预期失败。
- 实现。`quikr-destinations.js` 按账号权限和可保存字段显示编辑入口，订阅和查件在用途摘要下编辑地址，并统一校验、保存中和返回焦点。`points.js` 用文本呈现只读设置，券门槛先应用到草稿、标记待发布，再列出分值变化供确认。发布失败保留草稿。样式与受控浏览器用例在各自模块同步更新。
- 实际页面验收。4180 登录 DTC 后，Quikr 已保存的查件链接直达 465 ms，从 Account 经侧栏点击 508 ms。打开编辑后修改草稿再取消，焦点回到 Edit。Points 已保存的 QA pantry 券门槛 25 pts 直达 376 ms，从 Quikr 经侧栏点击 799 ms。应用草稿显示 30 pts 和待发布，审核显示 25 pts → 30 pts，取消并放弃后恢复 25 pts。真实账号操作到审核和取消为止。
- 自动验收。Quikr Chromium 5/5，正式 Points Chromium 1/1，独立 Points 样例以 Chromium HTTP 路由载入后 7/7。受控正式用例覆盖无配置权限、失败重试和发布后重新读取。`npm test -- tests/dashboard/live-points.test.ts tests/dashboard/quikr-delivery-api.test.ts tests/dashboard/quikr-shortcuts.test.ts tests/dashboard/admin-quikr.test.ts` 16/16，`npm run typecheck`、`npm run build` 和 `git diff --check` 通过。

## 2026-12-03 · Quikr 请求路由配置 V1.0

- 需求与可执行性。按 PRD 更新 Resources → Quikr，取代前条正式链接内联编辑。核对快捷入口保存、正式目录、渠道及消费者链接合同。现有接口支持订阅、物流和售后 HTTPS，未提供品牌关键词、独立目的地名称或商品和优惠覆盖字段。开发清单和本版范围已登记正式交付与独立样例验收。先写浏览器测试，再实现表格、弹窗及保存和失败状态。
- 红测。4180 受控正式页未显示加载骨架，独立样例也没有带四个列标题的语义表格与路由级弹窗。两个新增浏览器用例按预期失败。
- 实现与首次实操。正式页已使用语义表格、快捷入口读写、只读权限、局部错误、弹窗校验与取消确认。独立样例持久化 Chip、名称和地址覆盖。已登录 MOSH QA 打开物流弹窗，编辑草稿并放弃，原地址保留。真实 DTC 的五个商品逐行占用过多首屏高度，补充浏览器用例覆盖首个商品、查看更多和服务链接同时可见。
- 红测与修正。1280×850 受控正式目录含六个商品时，已保存查件地址跌出视口。正式商品列折叠次要目的地，保留首条和展开入口。另一项红测允许 Find offers 的第二条路由加入已由第一条使用的 WALLET。统一按当前能力对新关键词做去重，存量样例与恢复默认仍保留既有关键词。
- 正式实操。已登录 Chrome，4180、1920×1080、MOSH QA DTC。首屏为已保存的 `https://moshlife.com/pages/order-tracking`。工具计时上界直达 632 ms、Account 侧栏切回 962 ms。实点展开后看到第五个商品。Amazon 该账号显示渠道无可用商品、无钱包，服务无地址时显示 Needs link。正式账号只操作到编辑、取消与确认放弃，保存和清除用受控接口验证。
- 自动验收。Quikr 专项 Chromium 7/7，覆盖 809、1440、1920px 和 768px／150% 缩放。独立样例商品名称与地址直达／侧栏分别为 68–74／41–45 ms。Quikr 与 Survey 混合回归按 Survey 当前 Actions 入口提交，Quikr 相关操作 2/2。Admin、快捷入口、卡端交付及模型 Vitest 17/17。类型、构建、脚本语法与 diff 检查通过。正式品牌关键词、独立名称和受限路由覆盖尚无法持久化，消费者语义联动待验。

## 2026-12-03 · Quikr 正式页补齐 PRD 交互

- 需求与规格。重新逐节核对 PRD。取代上一条把关键词与独立目的地表单限于样例的决定。正式页按路由开放编辑，按现有账号权限启用表单。原快捷接口可发布的字段保持读写，缺少接口的字段明确保存为当前浏览器草稿。数据库和消费者 AI 实现不纳入前端范围。
- 红测。正式 4180 浏览器已读到 Find offers 的 My coupons 行，找不到 Edit；新增的两条优惠路由编辑用例按预期失败。
- 实现。正式页每条可用路由进入统一表单，包括 Find offers 两条优惠和展开后的逐个商品。Capability 只读。增加关键词 Chip 与校验、允许覆盖的名称和地址、恢复与放弃确认。真实服务链接继续走现有快捷接口。其他改动写入当前账号和渠道的浏览器草稿，同次混改不发布部分字段。列表标明草稿和原已发布地址。
- 实操。4180、已登录 MOSH QA、1259×886。实点 My coupons 输入并保存中文关键词，刷新读回草稿，Available offers 保持独立。删除测试关键词，第二条编辑相对路径并放弃，仍显示已发布的 `/me?tab=earn`。以真实查件地址可见计时，直达 916 ms、从 Account 点击 937 ms，均为工具计时上界。
- 自动验收。Quikr 浏览器专项 9/9，Quikr 混合回归 2/2，相关 Vitest 17/17，类型、构建、语法及 diff 检查通过。受控覆盖数据加载、局部重试、只读权限、路径校验、重复词、清空、恢复、保存失败保留输入及品牌／渠道隔离。跨浏览器发布和消费者语义路由待正式接口。

## 2026-12-03 · Quikr 弹窗的 Capability 文本展示

- 需求与规格。按 Quikr 弹窗批注，将系统固定的 Capability 从只读文本框改为静态标签和值，继续使用同一能力名称。开发清单和本版范围已登记。
- 红测。正式 4180 的 Quikr 浏览器用例已打开物流弹窗，仍找到一个名为 Capability 的文本框，缺失断言按预期失败。
- 实现。共享 Quikr 弹窗用静态文本对呈现 Capability 和能力名。描述项位于表单控件区上方，复用全局字体和间距。浏览器断言覆盖商品、优惠和物流弹窗中的名称和文本语义。
- 实操与验收。4180 已登录的 MOSH QA DTC 打开 Manage subscription，看到静态能力名称。焦点在 Keywords，按 Tab 到 Destination Name，取消后返回列表。1280×720 的真实订阅链接在视口内可见，直达／Account 侧栏切入上界 705／418 ms。Quikr 浏览器专项 9/9，相关操作回归 2/2，类型、脚本语法和 diff 检查通过。

## 2026-12-03 · Campaigns 日期筛选英文格式

- 需求与规格。按 Campaigns 列表的 From date 批注，将中文浏览器的日期年月日和日历文字固定为英文。沿用 Campaigns 原日期区间比较、日历入口和清除行为。开发清单和本版范围已登记。
- 红测。4180 的中文 Chromium 打开 Campaigns Date filter 后，From date 没有 YYYY/MM/DD 格式提示，新增的两字段筛选用例按预期失败。


- 回填红测。先打开真实日期筛选，再返回延迟的活动匹配数，日历被整页重绘关闭。受控 Chromium 在收到新匹配数后复现了同一问题。
- 实现。Campaigns 的两个日期框固定 YYYY/MM/DD，日历的月份、星期、日期名称、按钮和验证提示固定为英文。选择或输入日期仍转换为原 ISO 值。匹配数异步回填只刷新对应单元格，保留日期面板、日历与焦点。
- 实操与验收。4180 已登录 MOSH QA DTC 在 1280×720 查看英文占位和日历，选择 2026/12/03，输入起始日得到无匹配，再清除并恢复清单。首条真实活动 MOSH QA · Peanut Butter Cup 直达／Account 侧栏切入上界为 396／101 ms。中文 Chromium 日期范围、无效日期、匹配数回填、键盘和清除测试通过，相关浏览器 5/5、Vitest 19/19，类型、脚本语法和差异检查通过。

## 2026-12-03 · Campaign 向导步骤按钮

- 需求与规格。按 Audience 底部两条批注，统一相邻主步骤的 Previous 和 Next，图标分别向左和向下。核对四步向导、Banner 内部步骤及现有校验。开发清单和本版范围已登记。
- 红测。4180 浏览器进入 Audience 后，底部仍为 Back to Basic Information 和 Continue to Experience，新文案断言按预期失败。
- 实现。Campaign 的相邻主步骤复用 Hub 左箭头和下箭头，底部显示 Previous／Next。保留 Banner 子步骤、现有校验、草稿及发布事件。正式和独立样例的受影响测试选择器切换到新文案。
- 实操。4180 已登录 MOSH QA，1280×720，打开 Lemon White Chocolate Crunch 的编辑向导。该活动打开时 Priority 为 -3，验收临时在独立标签页填入有效值并关闭，未保存。实点 Audience 的 Previous 退回 Basic Information，再用 Next 回 Audience 并进入 Experience。真实活动名直达／从列表进入的可见上界为 362／119 ms。
- 自动验收。正式 Campaign 浏览器专项 3/3，涵盖 809px／1440px 图标位置及步骤跳转。原型在 Chromium HTTP 路由中加载后，分钟校验、Banner 向导和受众来源回归 3/3。类型、脚本语法与差异检查通过。旧跨页面组合测试在进入 Campaign 前等待原批次 Preview 按钮超时，旧 VM 样例另有早于正文的布局断言未通过。

## 2026-12-03 · Campaign Audience Builder V1

- 需求与规格。按 Audience 批注登记 F14 V1。核对新版 Campaigns 正式全流程和「正式卡 · 活动期内按当前事实匹配」。对新分组活动采用按优先级冻结的发布快照，现有活动继续沿用其动态规则。开发清单明确生产证据资格、不可用维度、独立体验以及首屏验收字段。
- 红测。专项 Vitest 3 项按预期失败，分别确认正式预览接口仍返回 405、分组发布仍走旧事务、快照迁移缺失。
- 浏览器红测。4180 的活动详情打开后找不到 Audience Groups，新增 Chromium 路径按预期失败。
- 实现。正式 Campaign 第二步接入 Audience Groups、推荐、自定义组合与排除、优先级、预览及保存规则。Experience 按 Group ID 配置商品、内容／服务和现有券，Review 点击后重新校验，发布在同一事务冻结去重归属和投放体验。证据与环境资格、字段写入、资格撤回和消费者读法已记入库表文档。
- 隔离 PostgreSQL 验收。实际执行迁移，覆盖 20 维度、真实结构事件、推荐组、组内 AND／组间 OR、排除、重叠、兜底、缺失与过期标签、跨品牌／环境／渠道、模板更新及发布的最小组规模。实测行为删除不改快照，撤回资格后停止 Banner，DTC 券只对有该组券资格的测试卡显示。
- 4180 Chromium 受控非空数据。完成推荐与自定义、预览失败重试、修改条件后过期、键盘与拖拽优先级、保存和加载、分组配置、审核、确认发布并读回。809／1440／1920px 和 1150px／150% 缩放下，已保存组人数直达 71–81 ms、切换 25–30 ms；Experience 已保存组 URL 直达 66–75 ms、切换 27–42 ms；Review 发布快照直达 36–40 ms、切换 30–42 ms。
- 4180 已登录 MOSH QA DTC、1259×886。旧活动已保存箱条件直达上界 381 ms、从 Review 切入上界 326 ms。同一页打开新版 Audience Builder 和 Custom Audience，正式接口反馈共享库尚缺迁移。生产资格、真实非空分组与 Experience、正式发布和实际券库存的验收仍待部署。本次未保存或发布测试活动到共享库。
- 定向 Vitest 7 文件 30 项通过，带隔离数据的 PostgreSQL 1/1、浏览器 2/2、类型检查与构建、脚本语法和 diff 检查通过。另运行旧独立原型 magnets.check，4 项通过、7 项失败。在同一组测试上加载 Git 基线复现相同 7 项，涉及旧批次历史、旧 Banner 流程及跨页面 Preview。
- 最终复测。按稳定的 Audience 深链接及桌面尺寸复跑：组人数直达／切换 69–83／29–30 ms，组 Experience URL 68–74／28–32 ms，Review 快照 36–37／29–40 ms。包含商品分类、Community 收藏、明确环境事件及分组券的迁移集成再次通过。

## 2026-12-03 · Audience 20 个筛选维度全部可选

- 需求与规格。按用户复核取代 F14 V1 把没有证据的 Attribute 设为不可选的界面决定。20 个维度可配置，固定值在数据未就绪时仍提供，匹配继续校验证据。开发清单与本版范围已登记。
- 红测。4180 模拟当前共享库返回 503 时，Custom Audience 已打开，Attribute 的五个选项组实际为零，新验收按预期失败。
- 实现。Audience Builder 在浏览器按五类提供 20 个可配置选择及固定预设。实时证据只更新可用状态和实有值。动态商品、品类和清单选项按需读取同渠道正式商品目录，输入筛选值不会创建标签。前端补足选项，现有预览仍由服务端按证据验证。
- 4180 实操。已登录 MOSH QA DTC、1259×886，逐项核对五类 20 项均可选，实际勾选 Flavor Preference → Chocolate，另在排除条件选 Subscription Interest → Active Subscriber。Specific Product 从真实目录读到 Chocolate Sea Salt，选择维度到选项载入上界 747 ms；点 Custom Audience 到 20 项出现上界 547 ms。Custom Audience 为向导内编辑入口，旧活动没有单独直达此编辑状态。旧活动外层冷开这次工具上界 1390 ms。未写入活动，真实人群预览仍待共享库迁移。
- 自动验收。Chromium 专项 3/3，覆盖缺迁移与部分证据、五类全部可选、固定值、真实目录结构的商品与品类值、排除选项、预览拒绝及既有发布流程。受控非空组人数直达／切换 70–95／24–36 ms，四档桌面尺寸和缩放均通过。Campaign 定向 Vitest 8/8，类型、脚本语法及 diff 检查通过。

## 2026-12-03 · Audience 移除排除条件编辑

- 需求与规格。按 Exclude Households 批注精简 Audience Builder，更新 F14 V1 和上一项 20 个维度的排除编辑范围。当前向导不再新增或编辑排除，历史配置继续生效。开发清单及本版范围已登记。
- 红测。4180 Chromium 已加载五类 20 项选项，编辑器仍找到一处 Exclude Households，新增缺失断言按预期失败。
- 实现。Audience Builder 只渲染 Filters，移除排除字段的编辑、按钮及预览和汇总中的独立人数。新组随原接口提交空的排除集合，历史草稿与模板保留已保存的排除规则及其组摘要。数据库结构与已有归属读取沿用同一兼容路径。
- 实操。4180 已登录 MOSH QA DTC，在独立标签进入原活动。真实已保存箱条件直达／Review 切换可见上界 543／98 ms。进入 Custom Audience 后实选 Chocolate，Attribute 有 20 项，排除区块为零，预览入口仍可见。验收未保存活动。
- 自动验收。浏览器专项 4/4，覆盖缺迁移、旧规则读回预览、所有 20 项及原发布流程。非空受控组人数直达／切换 77–98／26–40 ms，覆盖 809、1440、1920px 和 1150px／150% 缩放。

## 2026-12-03 · Audience Builder 来源单选

- 需求与规格。按四个来源入口批注，将原来两枚动作按钮和两枚切换按钮合为单选下拉。每次只编辑一种来源，各自配置在原面板内呈现。开发清单和本版范围已登记。
- 红测。4180 Chromium 已显示 Audience Groups，找不到 Audience Source 单选控件，新增断言按预期失败。
- 实现。Audience Builder 用一个原生 Audience Source 下拉切换四种来源。已保存人群在原面板里选择，按需读取模板及错误重试。切换后只显示当前来源的配置，回切可以读回已填内容，计算仍需重新预览。
- 实操。4180 已登录 MOSH QA DTC，在独立标签核对四个下拉项，默认推荐。勾选 Chocolate 后切入剩余家庭，Filters 隐藏。选择已保存人群时，原面板内显示共享库待迁移及重试。切回自定义仍勾选 Chocolate。真实已保存箱条件直达／从 Review 切换可见上界 743／98 ms。未写入该活动。
- 自动验收。Chromium 4/4，覆盖原生键盘按首字母选择、四种来源互斥、回切保留、内联模板读回、已存在剩余组时禁用重复选项及缺迁移处理。受控非空组人数直达／切换 70–96／26–44 ms，覆盖窄窗、常规桌面、大屏及 150% 缩放。Campaign 定向 Vitest 8/8，类型、脚本语法与 diff 检查通过。

## 2026-12-03 · Audience Builder 浏览器演示

- 需求与规格。按数据重试按钮批注，F14 分组向导改为仅浏览器演示。先完成单选来源、条件、样例预览、保存及分组体验，暂缓原 V1 数据接入、真实 SN 预览与发布。开发清单及本版范围已更新。
- 红测。4180 浏览器阻断受众及分组写接口时，页面找不到 Sample data 标记也无法选中推荐人群，新增离线流程验收按预期失败。
- 实现。分组界面的推荐、规则计算、优先级和模板改用本地样例。按已登录品牌与渠道保存草稿和模板。体验改用样例商品、优惠券和浏览器图片，Review 可保存本地预览。新建和已保存的浏览器草稿直达也不读取正式活动数据，正式活动仍可从原列表打开。此前编写的数据库代码本轮未应用。
- 实操。4180 已登录 MOSH QA DTC，从原活动打开 Builder。在 268 ms 工具计时上界内选择 High Purchase Intent 并绘制 18 个样例家庭。实际配置样例 Banner、Chocolate Protein Bar 和 15% off，进入 Review 看见对应组合及 Save preview。无数据库重试入口，未在账号写入草稿或预览。
- 自动验收。Chromium 3/3，阻断 Campaign、商品、优惠券与旧图片接口后完成推荐、自定义、优先级、保存／刷新／复用模板、剩余组、样例图片、分组券及 Review，确认浏览器草稿跨品牌与渠道隔离。受控非空样例下，Audience 组人数直达／切换 73–82／27–36 ms，Experience 已保存目标 47–57／66–110 ms，Review 目标 37–48／35–38 ms。8 项定向 Vitest、类型、脚本语法和 diff 检查通过。

## 2026-12-03 · 下拉只列出可选值

- 需求与规格。按 Audience Attribute 批注核对 DS01。正式 Brand Hub V1.1 及同版演示的下拉展开时只显示实际选项，字段未选时留空，保留业务默认值和可清除值。开发清单和本版范围已登记。
- 红测。4180 Chromium 在自定义人群中读取到 Attribute 当前值为空，但首项仍为可选择的 Select attribute。新增断言按预期失败。
- 实现。`hub.js` 提供原生下拉共用的空白状态。Campaign、Recipes、Survey 和 Amazon 相关选择器仅在未选时使用该状态，菜单保留实际选项。Survey 可选用途通过 No purpose 清空，保存时仍为原来的空字符串。修改仅涉及前端渲染及表单逻辑。
- 实操。4180 已打开独立的新建 Campaign，选择 Custom Audience 并展开 Attribute。当前值为空，首项为 Product Category，共有 20 个维度。选择 Purchase History 后 Value 首项为 First-time，选入 Repeat Buyer 后显示该值。未保存测试草稿或修改原活动。
- 自动验收。4180 受控非空样例 Chromium 4/4。验证空白选中项从菜单隐藏、业务值可选、Survey 目的清空后提交空值、Amazon 切换卖家后产品重新待选，以及样例分组向导在数据接口被阻断时可完成。Campaign 业务字段直达／切换耗时为 Audience 组人数 90–103／34–39 ms、Experience 已保存目标 52–63／89–106 ms、Review 目标 41–50／35–42 ms，覆盖窄窗、常规桌面、大屏及 150% 缩放。1280 px 下 Recipes 首条食谱 85／55 ms、Survey 首条问卷 56／134 ms、Amazon 促销默认卖家 64／388 ms。Recipes、Survey 和 Amazon 的正式非空数据分支待验。定向 Vitest 22/22，类型、脚本语法和 diff 检查通过。

## 2026-12-03 · Audience 左右工作区与实时汇总

- 需求与规格。按 Audience 标题批注应用 UI UX Pro Max，恢复左侧 Builder、右侧实时 Summary。F14 增补布局、预览与已确认统计、纯前端计算和桌面验收，引用此前「Audience Builder 浏览器演示」。
- 红测。4180 Chromium 打开新版 Audience，找不到作为独立侧栏的 Audience Summary，新增浏览器断言按预期失败。
- 实现。`audience-builder.js` 和 `audience-builder.css` 以左侧 Builder、分组表和右侧 Summary 重排工作区。推荐卡合并人数和选择操作，分组表保留优先级与组操作。右栏区分活动总数与正在编辑的组，随完整筛选条件自动计算，保留手动预览和确认。窄工作区按 Builder、Summary 和 Groups 依次排列。计算继续使用浏览器样例。
- 实操。4180 MOSH QA DTC 独立标签打开批注活动的 Builder，确认 High Purchase Intent 后去重人数为 18。勾选 Active Time 的 Morning 后，右栏自动显示 24 个去重家庭、6 个重叠家庭，新组最终 6 个。向下滚动核对右栏保持可见，取消后恢复已确认的 18。未保存或发布测试草稿，原标签页保留未保存编辑。
- 自动验收。`BRAND_TEST_CHROME=… node --test docs/design/brand-hub-v1.1/audience-builder.check.cjs` 4/4。覆盖双栏、窄窗及 150% 缩放、自动预览、零匹配、输入焦点、取消与确认、优先级重算及样例分组向导原流程。4180 Chromium 809、1440、1920 px 以及 1150 px／150% 缩放下，已存组人数直达 72–97 ms、从 Review 切换 26–42 ms，页面无横向溢出。`npm test -- tests/dashboard/audience-builder.test.ts tests/dashboard/live-campaigns-read.test.ts` 8/8，`npm run typecheck`、脚本语法和 `git diff --check` 通过。本阶段业务人数来自样例。

## 2026-12-03 · Audience Batch 筛选

- 需求与规格。按用户要求在 F14 Custom Audience 增加 Batch，Value 使用批次列表。继续沿用此前「Audience Builder 浏览器演示」的样例数据范围，更新开发清单和本版范围。
- 红测。4180 Chromium 进入 Custom Audience，Attribute 缺少 Batch 选项，新增批次流程测试按预期失败。
- 实现。`audience-builder.js` 把 Batch 放入 Household Profile，复用单选 Value、运算符和草稿规则。`audience-sample.js` 给现有 48 个样例家庭分别分配三个批次，列表由同一批次归属数据生成。
- 实操。4180 独立的新建活动标签选择 Custom Audience → Batch，Value 显示三个批次编号。选 SAMPLE-BATCH-002 后右栏显示 15 个样例家庭，关闭测试标签，未保存草稿。
- 自动验收。4180 Chromium 5/5。批次专项验证 Value 未选时留空、切换批次后人数由 12 更新到 15、确认保存、重新打开与编辑恢复。1259 px 已存批次组人数直达／切换 58／33 ms，桌面宽度回归通过。定向 Vitest 8/8，类型、脚本语法和 diff 检查通过。

## 2026-12-03 · 现有活动 Attribute 补齐标准选项

- 需求与规格。批注定位到旧活动的 Household conditions，核对 F14 的 20 个维度原先只在样例 Builder 展示。两个入口共用目录，选到样例维度时直接配置它，正式条件与写入沿用现有路径。开发清单及本版范围已更新。
- 需求更正。按随后明确的「Audience Builder 就是 Household Condition」，取代上一条合并下拉的方案。既有活动的原区域默认展示 Custom Audience Builder。保留显式的旧卡条件编辑入口，预览以新浏览器草稿隔离。开发清单和本版范围已更正。
- 红测。4180 Chromium 在既有活动直达 Audience，Attribute 只显示两个正式配置选项，未看到 20 个标准维度与 Batch，默认 Builder 验收按预期失败。
- 实现。`magnets.js` 在既有活动打开 Audience 步骤时直接进入同一区域的 Custom Audience，移除中间入口确认框。`audience-builder.js` 复用现有 Attribute、筛选和右侧汇总，并为这类预览提供原卡条件入口。样例保存生成独立浏览器草稿，隐藏原卡规则并保留源活动的编辑副本。保留旧条件的导航回归，测试显式选择旧卡条件模式。
- 实操。4180 独立标签直达批注活动 MOSH QA 824 · Banner A 8429652，默认已显示 Custom Audience。读取 Attribute 的 20 个标准维度及 Batch，选择 Purchase Intent → High 后右栏自动显示 18 个样例家庭。从 Basic 返回 Audience 时原选择仍在。未保存或发布测试草稿，原标签页未重载。
- 自动验收。`BRAND_TEST_CHROME=… node --test docs/design/brand-hub-v1.1/audience-builder.check.cjs` 6/6，含既有活动直达、步骤切换、独立草稿保存与重载、原卡条件恢复及零 API 写入。4180 受控 1259 px Chromium 中既有活动 Attribute 直达／切换 112／46 ms，样例组人数保存后直达 43 ms。`node --test --test-name-pattern='Campaign wizard uses Previous|Campaign entity Actions' docs/design/brand-hub-v1.1/design-system.check.cjs` 2/2；Audience 和 Campaign 定向 Vitest 8/8，类型、脚本语法与 diff 检查通过。

## 2026-12-03 · Household Conditions 仅用 Audience Builder

- 需求与规格。按用户明确要求，取代「现有活动 Attribute 补齐标准选项」中的旧条件编辑入口。移除入口、旧查询参数切换和正式旧条件表单。样例草稿隔离与历史读回保留，开发清单和本版范围已更新。
- 红测。4180 Chromium 在既有活动的 Audience Builder 仍找到一个 Edit saved card conditions 按钮，新增单入口断言按预期失败。
- 实现。`magnets.js` 删除旧正式编辑表单、入口事件与 `audience=cards` 分支，并保留只读历史条件。`audience-builder.js` 删除右上角切换按钮。活动向导回归改为从 Builder 确认分组后进入 Experience。
- 实操。4180 独立标签打开批注活动的旧 `audience=cards` 链接，页面仍显示 Builder，右上角无旧入口，Attribute 有 21 个选项。选择 Batch 的 SAMPLE-BATCH-002，右栏预览为 15 个样例家庭。未保存测试草稿。
- 自动验收。`audience-builder.check.cjs` 6/6，Campaign 导航及管理专项 2/2，`npm test -- tests/dashboard/audience-builder.test.ts tests/dashboard/live-campaigns-read.test.ts` 8/8。4180 受控 Chromium 1259 px 的既有活动 Attribute 直达／切换为 101／42 ms，已存样例首组人数直达 75 ms。类型、脚本语法及 diff 检查通过。

## 2026-12-03 · Campaign Next 右箭头

- 需求与规格。按 Audience 的 Next 批注，向导相邻主步骤的 Next 改用后置右箭头，取代「Campaign 向导步骤按钮」的下箭头。开发清单和本版范围已更新。
- 红测。4180 Chromium 检查到 Next 仍渲染下箭头 SVG，右箭头断言按预期失败。
- 实现。`magnets.js` 的共享向导底栏改用 Hub 的 `arrow-right` 图标，右箭头仍在 Next 文案后。
- 实操。4180 独立标签打开批注活动，确认推荐样例人群后核对 Next 右箭头，点击成功进入 Experience，未保存测试草稿。
- 自动验收。`node --test --test-name-pattern='Campaign wizard uses Previous' docs/design/brand-hub-v1.1/design-system.check.cjs` 1/1，覆盖 809 和 1440 px 的箭头方向及位置、键盘和步骤切换。Audience 既有活动专项 1/1，4180 受控 1259 px 环境下 Attribute 直达／切换 166／96 ms，已存组人数直达 72 ms。类型、脚本语法与 diff 检查通过。

## 2026-12-03 · 直接选择 Audience Source 新增组

- 需求与规格。按 Audience Builder 的 Add Audience Group 批注，取代此前的独立新增按钮。直接在 Audience Source 选择创建方式，更新开发清单与本版范围。
- 红测。4180 Chromium 确认首个推荐组后仍找到 Add Audience Group，按钮数量断言按预期失败。
- 实现。`audience-builder.js` 移除面板标题的独立按钮和对应事件。每组确认后清空来源，将焦点移回可用的 Audience Source。
- 实操。4180 独立标签打开批注活动，先确认 High Purchase Intent，再从自动聚焦的 Audience Source 直接选择 Custom Audience，按 SAMPLE-BATCH-002 确认第二组，两组均显示于列表。未保存测试草稿。
- 自动验收。`BRAND_TEST_CHROME=… node --test docs/design/brand-hub-v1.1/audience-builder.check.cjs` 6/6。窄窗、常规桌面、大屏及 150% 缩放下，已存样例组人数直达 75–108 ms、切换 27–37 ms。脚本语法、类型和 diff 检查通过。

## 2026-12-03 · Selected Group 标题

- 需求与规格。按 Audience 分组区标题批注，编辑步骤的分组区改为 Selected Group。开发清单和本版范围已更新。
- 红测。4180 Chromium 确认首组后未找到 Selected Group，新增标题断言按预期失败。
- 实现。`audience-builder.js` 在 Audience 编辑步骤的空列表和已确认列表使用 Selected Group 标题。
- 实操。4180 独立标签进入批注活动，确认标题为 Selected Group。选择 High Purchase Intent 后标题仍显示 Selected Group，组人数为 18。未保存测试草稿。
- 自动验收。`audience-builder.check.cjs` 对应浏览器专项 2/2，4180 受控桌面宽度和 150% 缩放下，已存组人数直达 69–112 ms、切换 30–39 ms。类型、脚本语法和 diff 检查通过。

## 2026-12-03 · Campaign Audience V1.2

- 需求与规格。按 V1.2 PRD 取代来源菜单、确认组、重叠指标和自动预览。默认直编、手动计算、按顺序分配及 Experience 门槛写入开发清单和本版范围。继续在 4180 使用浏览器样例，保留旧草稿。
- 红测。4180 Chromium 进入 Audience 后找不到默认 Audience 1 区域，V1.2 多组端到端验收按预期失败。
- 实现。`audience-builder.js` 和 `audience-builder.css` 改为直接编辑各组、单层 AND 与多值 OR、组内排除、手动预览及双栏汇总。`audience-sample.js` 按当前顺序去重，对缺证据保留未知状态。`magnets.js` 校验各组预览和 Experience 后才进入对应步骤。保留已有草稿的组 ID、条件和体验。
- 实操。4180 已登录 MOSH DTC，独立标签直达批注活动并实看默认双栏。两组同时配置 Purchase Intent = High，手动预览后为 18／0 户；提升第二组后变为 0／18 户。进入 Experience，第二组缺配置时 Review 被阻止，分别加两张样例券后进入 Review。未保存或发布测试活动。
- 自动验收。`audience-builder.check.cjs` 7/7，覆盖 AND、OR、排除、启用状态、预览失败重试、零匹配、组顺序、前序修改、确认删除、品牌和渠道隔离、旧 Batch 及稳定体验关联。4180 Chromium 样例复测覆盖 809、1440、1920 px 和 1150 px／150% 缩放。Audience 已存组人数直达／切换 74–132／27–38 ms，Experience 目的地 53–81／71–106 ms，Review 目标 54–66／31–44 ms。正式活动 Review、管理动作和步骤导航专项 3/3，定向 Vitest 8/8。`npm run typecheck`、脚本语法及 diff 检查通过。生产标签和正式投放未在本阶段验收。

## 2026-12-03 · 移除 V1.2 Exclude 编辑区

- 需求与规格。按 Exclude 区块批注取代 V1.2 的排除编辑范围。删除区块及新增按钮，保留历史规则匹配，开发清单和本版范围已更新。
- 红测。4180 Chromium 打开有历史排除的草稿仍可见 Exclude 标题，无编辑区断言按预期失败。
- 实现。`audience-builder.js` 删除排除区块及编辑路径；旧排除规则保留，只显示简短状态。移除 `audience-builder.css` 对相邻排除区的专用样式。
- 实操。4180 独立标签打开批注活动，确认 Exclude 与 Add Exclusion 都已移除；Purchase Intent = High 的样例预览显示 18 户。未保存测试草稿。
- 自动验收。`audience-builder.check.cjs` 7/7，包含旧排除继续影响结果及修改普通筛选后重新算人数。4180 受控桌面宽度及 150% 缩放下，已存组人数直达 73–97 ms、切换 34–41 ms。类型、脚本语法和 diff 检查通过。

## 2026-12-03 · 恢复右侧 Audience Summary 指标

- 需求与规格。按用户反馈恢复旧版 Audience 右侧统计，取代 V1.2 隐藏汇总重叠数的决定。保留手动预览与顺序分配。开发清单和本版范围已更新。
- 红测。4180 Chromium 打开已有三组的草稿，右侧缺少 Unique Households，恢复指标断言按预期失败。
- 实现。`audience-builder.js` 右栏恢复主去重指标、总匹配、重叠与更新时间，失效预览从汇总移除。`audience-sample.js` 按家庭累计去重重叠数，旧浏览器草稿缺字段时按有效预览补算。
- 实操。4180 独立标签打开标注活动，预览两个匹配相同的人群。右栏显示去重 18、总匹配 36、重叠 18，带有样例数据更新时间。未保存测试草稿。
- 自动验收。`audience-builder.check.cjs` 8/8，覆盖三组重复命中仍只计算一次重叠、旧草稿读回、失效及重算。4180 受控桌面宽度和 150% 缩放下，右侧已存去重人数直达 80–90 ms、切换 29–41 ms。脚本语法、类型和 diff 检查通过。

## 2026-12-03 · 紧凑人群卡布局

- 需求与规格。按 Audience 1 批注使用 UI UX Pro Max 的表单标签与视觉层级指导，收拢组名、人数、筛选及底栏动作。开发清单和本版范围已更新。
- 红测。4180 Chromium 测到空卡的人数区仍在筛选下方，首行并列布局断言按预期失败。
- 实现。`audience-builder.js`、`audience-builder.css` 将名称与人数放入卡片首行，把 Add Filter 放到筛选标题行，预览和删除放在同一底栏。保留原生预览详情、已存规则提示和异常状态。
- 实操。4180 独立标签打开标注活动，默认人群卡实测约 310 px 高。选择 Purchase Intent、增加 Product Category 后预览 12 户，展开详情可见人数与时间；移除第二条重新预览为 18 户。未保存测试草稿。
- 自动验收。`audience-builder.check.cjs` 8/8，追加名称同步与新增条件焦点断言后相关专项 1/1。Campaign 导航专项 1/1。4180 Chromium 窄窗、常规桌面、大屏及 150% 缩放下，已存去重人数直达 72–79 ms、切换 31–34 ms，页面无横向溢出。类型、脚本语法和 diff 检查通过。

## 2026-12-03 · 人群全匹配

- 需求与规格。按 Audience Segments 箭头批注，取代 V1.2 互斥分配和顺序优先，删去排序控件，各组完整匹配并保留右栏去重覆盖。更新开发清单和本版范围。
- 红测。4180 Chromium 配置两个相同的受众组，第二组未显示预期的 18 户，全匹配验收按预期失败。
- 实现。`audience-sample.js` 按各组自身规则返回完整匹配，右栏聚合去重。`audience-builder.js` 删除箭头和优先级说明，按组独立维护有效预览并重算旧互斥草稿。历史剩余人群仍取所有其他条件的补集。
- 实操。4180 独立标签打开批注活动，先预览 Audience 2，再预览同条件的 Audience 1，两组均显示 18 户，右栏总匹配 36、去重 18、重叠 18，无排序控件。后续可进入两个组的 Experience，未保存或发布测试活动。
- 自动验收。`audience-builder.check.cjs` 9/9，包含相同条件全匹配、独立预览、旧草稿升级、历史剩余组和双券配置。Campaign 导航与正式 Review 专项 2/2、定向 Vitest 8/8。4180 受控桌面及 150% 缩放下，已存去重人数直达 69–168 ms、切换 28–37 ms。类型、脚本语法和 diff 检查通过。

## 2026-12-03 · Audience 右栏仅保留汇总

- 需求与规格。按用户要求移除右栏重复的 Audience Segments，左卡显示各组人数、右栏显示总汇总。更新开发清单和本版范围。
- 红测。4180 Chromium 的 Audience 右栏仍包含两个标题，仅汇总断言按预期失败。
- 实现。`audience-builder.js` 去掉右侧分组卡和改名时的重复渲染。`audience-builder.css` 清除对应样式，Review 分组清单继续使用原组件。
- 实操。4180 独立标签打开标注活动并预览两组，左侧人数各为 18，右栏只显示 Audience Summary，去重人数为 18。未保存测试草稿。
- 自动验收。`audience-builder.check.cjs` 9/9，涵盖左侧更名、两组人数、右侧单卡和 Review 分组清单。4180 受控桌面及 150% 缩放下，右侧已存去重人数直达 74–107 ms、切换 25–34 ms。类型、脚本语法和 diff 检查通过。

## 2026-12-03 · 同步 Brand Hub main 并合并 33 个本地文件

- 按用户确认，以远端 `918602a` 为基线恢复已确认的 33 个文件。解决 Points、Quikr 和四份规格及记录的冲突，保留双方的迁移和行为记录。
- Points 继续发布有权限的动作规则，并在同一次审核中显示券门槛的原分值和新分值。Quikr 保留 DTC 优惠草稿编辑，登记卡目的地在后台显示为文本，正式 Amazon 隐藏该能力。同步更新开发清单、本版范围和对应测试。
- 合并复验。`npm run typecheck` 通过，Audience、Campaign、Points、Quikr 和登记卡定向 Vitest 39/39。4180 Chromium 的 Points、Quikr、Audience 与 Campaign 专项共 22/22。隔离 PGlite 的 Audience SQL 迁移 1/1。受控 DTC 数据在 1259 × 886 窗口下，Points 券门槛直达／侧栏切换为 77／105 ms，Quikr 查件地址为 63／125 ms。Audience 样例组人数在 809–1920 px 及 150% 缩放下为 59–68／25–30 ms。合并后的正式品牌数据读回与发布仍待真实环境复验。

## 2026-12-03 · Points 七条动作核对和可验证规则

- 需求。核对首次 NFC、Survey、Purchase CTA、首次订阅、月碰卡目标、菜谱 5 秒、Shopify 绑定。开发清单和本版范围确认三项新动作的实际触发与观察口径，三项依赖真实 NFC／订阅事实的入口显示原因。共用账本和品牌发布流程。
- 失败测试。正式 Points API 原回归 8 项通过，新增规则可用性回归失败，因为三个待来源动作未显示，也未在 API 层拦截无事实来源的发布。
- 实现与隔离数据库测试。原积分发布函数对新动作返回 Check the earning rule。新增三条真实动作、菜谱计时和成功会话触发器，复用多动作原子发布与账本。新迁移在隔离 PostgreSQL 验证普通链接、外品牌商品、Amazon、未发布菜谱、过早完成、重复提交和 Shopify 重连均不会多发积分。三项有效积分 2、3、5 与事件对账；数据库普通角色不得绕过服务接口直接写规则或账本。
- Community 共享库故障核对。QA 824 的 DTC 授权已开启。共享库缺 Discovery 配置字段和任务表。新版页面在该状态明确显示需要数据库升级。

## 2026-12-03 · Membership 本地测试模式

- 用户接受正式 key 绑定后重启读回及 Shopify 顾客等级匹配标准，要求现在能直接操作有数据的测试。核对「Membership 移除样例等级」与现有正式 Toki 状态，开发清单和本版范围登记独立测试模式。正式页面和外部同步继续按供应商合同推进。
- Points 验收。37 项定向测试、8 项消费者 Chrome 回归、两个项目构建和差异检查通过。隔离的真实接口、Chrome 和 PostgreSQL 验证运营发布菜谱 4 分、刷新回显、消费者停留后钱包 0→4、重复打开余额不变。Points 首个真实分值直达／侧栏切换为 203／76 ms。Shopify 顾客账号绑定验证了服务端会话入库到积分，仍待 QA 店铺真人授权。Community 与 Points 共享库迁移本轮均未执行。
- 失败测试。4180 Chrome 的 `membership-test.check.cjs` 在正式 Membership 等待 Test Membership 入口超时，确认功能实现前不可进入。复用当前 Resources 面板、表格、表单和语义状态；用同一等级列表承接受控数据，允许本地刷新重读。

## 2026-12-03 · 页面打开计作 Tap 与自然月累计

- 按用户补充替代「物理 NFC 凭证」要求。以登记卡打开为事实，首开与每月四次分别计分。开发清单和本版范围记录 UTC 自然月、同卡去重、发布生效和既有月内进度。
- 实现。正式 Membership 增加仅回环地址可打开的 Test Membership。等级和权益沿用页面的正常展示入口，测试 key 只用于浏览器校验。浏览器单独保存连接状态和虚构顾客选项，测试模式跳过正式 Membership 预读。未新增后台写入或数据库迁移。
- 实操。4180 桌面与手机 Chrome 验证了错误 key、连接、等级及权益、访客和已登录无等级、VIP 命中、刷新或切回读回、断开、正式 Membership 隔离及 Amazon 禁止进入。受控样例 VIP 等级直达／点 Test Membership 绘制为 1161 px 时 123／32 ms，390 px 时 109／32 ms。应用内浏览器已用测试 key 连接并切到 Alex Morgan，刷新后同样显示 VIP 和 Free shipping，保留此页供用户直接试用。
- 验证。`HUB_CHROME_CHANNEL=chrome node --test docs/design/brand-hub-v1.1/membership-test.check.cjs` 通过；`npm run typecheck`、四个 Membership／连接相关 Vitest 文件的 16 项、JS 语法及 `git diff --check` 通过。正式密钥持久化、重启后真实供应商读取和 Shopify 实卡匹配继续等 Toki API reference 与测试账号。
- 失败测试。Points API 原八项通过。新增两项因 Tap 仍显示需物理验证，且已有动作定义时仍禁止发布而失败。只读检查确认共享库尚未安装新积分迁移。
- 验证。原库拒绝发布新增规则。新迁移在隔离库验证首次记录、同一天多次打开、重复事件 ID、样例事件、第四次达标、第五次不重复、月末 UTC 边界、月内已有进度、其他品牌和 Amazon 隔离以及账本对账。旧的 Buy now、菜谱阅读和 Shopify 绑定数据库回归同一版本复测通过。
- 浏览器实测发现数据库与服务时钟相差约一秒，刚发布后连续打开被标为发布时间前。开卡记录改用数据库同一时钟，发布与事件归入 UTC 自然月的口径一致。旧环境缺开卡 RPC 时继续用旧记录入口。
- 浏览器闭环。更新使用数据库时间后，Chrome 正式页面发布首开 2 分和月目标 4 分。消费者五次真实打开，钱包读回 2、2、2、6、6。第二张测试卡并发六个请求且包含一次重复，余额增加 10 分，由首开 3 分和月目标 7 分组成。Points 首次／侧栏绘制 131／75 ms。

## 2026-12-03 · F09/F10 · DTC 品牌选择积分系统与 Toki 断线处理（规格讨论）

- 用户确认同卡按动作发生时的登录顾客识别。游客需先登录才可参加积分任务或使用积分。品牌实际启用 Hommio 或 Toki 二者之一，本版不提供切换。Toki 模式下不暂存游客积分、不建故障补发清单、不对账或重放历史发奖。品牌运营维护连接。
- 已将决定追加到开发清单和本版范围。正式模式的约定取代以 Toki 连接状态自动选择积分来源、以卡代认会员的旧口径。F10 本地模拟的连接和断开继续用于测试。通知渠道、检测频率、修复入口和未确认结果的提示为待评审提案。只更新规格，未做实现或真实 Toki 联调。
- 官方资料核对。Toki 每个账户同一时间只有一个有效 Key，重新生成会立即使旧 Key 失效；LoyaltyLion 区分访客与已入会顾客；Smile 的同步兑换按外部结果向顾客提示；Shopify Flow 支持合并重复错误通知。拟采用品牌级连接状态、单次故障通知和同店验证恢复，具体方案待评审。[Toki 密钥](https://www.buildwithtoki.com/docs/merchants/integrations/integrations-and-api-key) · [LoyaltyLion 顾客身份](https://help.loyaltylion.com/articles/customer-accounts) · [Smile 奖励状态](https://help.smile.io/en/articles/4036256-understand-reward-issuing) · [Shopify Flow 故障通知](https://help.shopify.com/en/manual/shopify-flow/create/troubleshoot)

## 2026-12-03 · Points 动作库展示、Subscription 暂缓及本机服务对齐

- 用户标注 8081 的规则表缺新增动作，并要求本版移除 Subscription。以同一 MOSH QA 824 DTC 会话对照。8081 进程仍执行旧的编译后台，只显示共享库已有五条；4180 从源码运行，显示新增动作待升级及原 Subscription 占位。两个页面均加载同一正式前端目录。共享库只读核对仍缺新积分迁移。

## 2026-12-03 · Amazon SP-API 商品同步与卖家购买链接

- 需求与规格。用户确认在本机 Brand Hub 主目录实现和验收。补足 LWA 授权、卖家与站点目录同步到 `hommio_product`，以及卡端带卖家参数的购买链接。承接此前真实目录条目。Amazon Featured Offer 由 Amazon 决定，验收独立核对落地页 Sold by。
- 失败测试。九项原回归通过。三项新增回归分别因订阅仍出现、停用动作仍显示或被当作待升级、未预设分组的动作库条目没有渲染而失败。
- 实现与复核。正式 Points 读取动作库的启用状态，让未设分组的活跃定义在 General Actions 可见，并只允许已接通事件和结算的动作发布。Subscription 自表格和正式接口移除。25 项定向测试和构建通过。重启 8081 后用 MOSH QA DTC 会话刷新两个端口，确认五个新增动作及待升级提示一致，并无 Subscription。共享库没有执行写入。
- 失败测试。相关 Vitest 首跑确认 Amazon 商品写入口返回 405，已验证卖家链接在未配置归因时返回空，SP-API 同步服务尚不存在。原有 DTC 导入和外链测试通过。
- 服务端和界面。Amazon 设置核验 LWA、卖家站点与 Catalog 权限，凭据走既有密钥存储。Products 弹窗按已连接卖家同步，SQL 按卖家站点做事务内写入和下架，消费者 resolver 保留 smid。Chrome 首次验证发现旧共享遮罩在关闭后保留密码输入节点，Amazon 授权弹窗已在关闭时移除表单。
- 本机隔离 PostgreSQL 16 验证迁移、重复同步保留商品主键、多卖家和多站点的同 ASIN、跨品牌拒绝、旧快照拒绝、空目录下架、复活、停用账号屏蔽链接和角色权限。共享数据库未应用迁移。
- Chrome 4180 用受控非空 API 响应实操错误凭据、重试、授权保存、关闭后移除凭据输入、选定卖家站点同步、商品重读和打开卖家链接。桌面 1161px 时已保存 Seller ID 直达／页内切换 853／92 ms，同步商品名称直达／侧栏切换 140／96 ms。809px 和 1440px 校验操作可达及页面无横向溢出。消费者 5173 实际点击并核对新窗口保留站点、ASIN、smid 和归因参数，已下架商品没有购买链接。Chrome 2 项、Vitest 定向 65 项、TypeScript、JS 语法和 diff 检查通过。真实 Amazon 卖家、实时非空目录与 Sold by 待授权实测。
- 线上迁移与归因核对。用户要求线上迁移，在 fridgechannel 应用 Amazon 商品目录迁移，线上版本为 `20261203100259`，本地迁移文件按该版本对齐。核对同步表、四个目录字段、服务端执行权限、匿名与普通登录权限限制以及消费者报价 RPC 读回。既有商品仍为 17 行。线上 Amazon 归因配置 3 行均为旧样例，无品牌真实 Attribution 链接。本次核对的出站 resolver、卡页和商品接口测试共 9 项通过。

## 2026-12-03 · DTC 开发店绑定与成交验收基线

- 目标是由品牌绑定 Shopify 和 Klaviyo，从来源商品、折扣到指定消费卡、测试订单和对账。开发店内创建 HQA-DTC-1203 三款商品和三张限定测试商品的券。两款商品发布到 Online Store 后仍未返回 onlineStoreUrl，第三款保留草稿。开发店仅登记在 QA 品牌 824，商品读取实际返回 Connect Shopify to continue。该品牌当前缺少有效的 Shopify 商家令牌、Klaviyo 授权及公开 HTTPS 顾客回调。
- 修正 tests/coupons/coupon-lookup.test.ts 的授权模拟并补测缺少令牌时不改写已分配码。tests/dashboard/admin-coupons.test.ts 对应核对活动编辑器从实际品牌目录读取并应用优惠券。消费者项目 tests/card-me.spec.ts 验证旧 DTC 入口回到原卡券包以及另一渠道独立回到其首页。
- 定向回归后台 79 项、消费者浏览器 27 项通过，消费者类型检查和构建通过。后台全量类型检查在 src/services/amazon-catalog.service.ts 第 112 行读取 access_token 时报 TS2339。真实品牌同步、交易与外部回传待双方授权后复验。

## 2026-12-03 · DTC 开发店商家授权和商品读取

- 824 的旧 Shopify 权限未含 read_products。从品牌页发起旧应用安装被 Shopify 拒绝，店铺为 Hommio Integration Dev。独立 Hommio DTC QA 应用首个版本已在本店所属开发组织发布。
- tests/shopify/catalog-oauth.test.ts 用旧权限首次复现缺少商品读取，更新后的配置对照通过。src/api/shopify-oauth.ts 在发起时去重补上读取商品权限，保存 Shopify 返回的实际授权范围。src/dashboard/components/brand-config.jsx 和 data.jsx 同步新品牌默认配置。
- 30 项定向回归、npm run typecheck 和 npm run build 通过。开发店绑定的令牌回写、Shopify 真实同步与后续核销仍须实测。Klaviyo 官方登录已到达，公开回调和本地发起进程不同，后续须从登记的公开品牌服务重新发起。
- 本机和协作者可以使用各自的主仓库路径。AGENTS.md 与 docs/session-handoff.md 已将本机示例更正为 `~/Documents/Hommio/Hommio-brand-hub`。已核实 4180 从该仓库运行，移除了此前临时创建的短路径链接。
- Shopify 开发工具已确认登录。开发店 QA 应用已发布指向本机 4180 的版本 `hommio-dtc-qa-4180`。品牌后台的 Shopify 设置页实测仍显示测试店域名和 `Not connected`。当前服务共用一组 Shopify 应用配置，尚未使用 QA 应用取得该品牌的店铺授权。

## 2026-12-03 · Toki 商家 API、动作分值与会员钱包

- 用户授权按结果开发。品牌决定动作分值，会员账本和券兑换价取 Toki。本条更新此前由供应商配置动作分值的提案。
- 在旧版官方开发者帮助中找到仍在线的 ReDoc 和 TOKI Public API 1.0.0。确认商家 Bearer Key、Shopify 顾客精确查询、个人余额和积分交易；全量兑换目录需要单独可验证的读取合同。[公开规范](https://api.buildwithtoki.com/public/docs)
- 红测。官方 Bearer 验证与精确会员查询、按配置积分单次入账共四项先失败，旧实现调用未经公开合同确认的 GraphQL 探测。按公开 REST 规范实现这三项；不向客户端返回供应商响应正文。
- 手机红测。Chrome 实际进入已登记卡券包，受控 Toki 响应带 12.5 分，原页面不显示，测试按预期失败。积分展示复用现有钱包；受控供应商结果用于页面回归。

- 2026-12-03 F09/F10 Toki 圈人和有奖问卷。红测重现同卡游客问卷列表未带登录状态、主页仍使用按卡投放。会员等级取自本次登录顾客；运营可选择本品牌已由 Toki 返回过的等级名称。SN 数量不能推断会员覆盖人数。券目录接口未确认期间禁止为接入品牌新发布 Shopify 发券奖励。


## 2026-12-03 · Klaviyo 本地品牌授权

- 更正之前建议从公开 FridgeChannel 页面发起测试的记录。用户确认该页面属于其他版本。本机 MOSH QA 会话有效，旧回调配置会离开 Hommio。Klaviyo 的 Hommio 账户已建立未公开的本地测试应用，登记 4180 回调与账户、资料、分群三项读取权限。
- 两项新增回归先失败，分别复现 QA 请求选中旧应用和缺少 QA 密钥仍发起授权。设置、授权发起、换取和刷新令牌现按已鉴权品牌选择同一套应用配置。本机覆盖只在开发模式对指定品牌生效。

- 2026-12-03 F09/F10 数据库实测：已在独立 PostgreSQL 库应用迁移，用测试店、两位 Shopify 顾客和同一 SN 验证 21 个断言，包括来源隔离、换 Key、问卷资格、重复行为、等级投放和本地账本保持空。新增锁定迁移保留已启用积分来源；运营“检查已保存的 Key”和本机提交问卷演示分别先复现了未知操作与缺失样例余额。
- 真实浏览器已从本机品牌页进入 Klaviyo，核对独立测试应用、4180 回调和三项只读权限。实点 Deny 后返回同一页，显示 Authorization was declined、Not connected 和可重试按钮。此轮未授权读取当前关联另一家店的 Klaviyo 账户。
- 本轮 39 项定向测试、npm run typecheck、npm run build 和变更格式检查通过。成功绑定及账号资料、分群的真实读回仍待确定测试账户。

- 2026-12-03 F09/F10 发现两人同时读同一张卡的菜谱时，原按 SN 的计时凭证会覆盖。隔离库先复现 A 不能完成，再改为会员级凭证；实际等待 5 秒，两人各完成一次。SN 预览新增“按当前 Toki 等级确定资格”的状态，保留卡本身投放计数语义。
- 2026-12-03 F09/F10 实际 Chrome 操作。4180 测试 Membership 用测试 Key，Alex 的问卷分从 120 到 130，Sam 为 20，访客不可领。桌面 / 手机等级字段直达与入口切换分别为 89/31、77/32 ms。Brand Hub 的 9 分规则读回、改 12 并发布、等级与失效 Key 提示成功，规则直达 / 导航为 141/66 ms。消费者钱包 12.5 的直达 / 导航为 208/115 ms；验证刷新、退出、游客登录提示以及问卷已保存但积分未确认。均在本机使用隔离或模拟数据；真实商家联调和真实网络 SLA 保留待验。
- 2026-12-03 F09/F10 代码回归。Brand Hub 类型检查、消费者生产构建通过。既有 brand-persistence 的 Campaign RPC 名断言失败：在独立导出的原 HEAD 上同一测试也失败，代码调用 hommio_save_campaign，旧测试期望 hommio_publish_campaign。保留原用例和现行发布契约。


## 2026-12-03 · Shopify 与 Klaviyo 同店联测

- 用户要求两者属于同一家店。Shopify API 核实名为 Hommio Integration Dev 的店铺 ID 为 83773882598，域名为 hommio-integration-dev.myshopify.com。当前 Klaviyo 原生 Shopify 集成 Store URL 实际显示 bmyvk3-td.myshopify.com。保留原连接，为开发店单独走开户流程。原生表单需要企业电话，开发店面向买家的店铺地址中未登记电话。
- 核对 4180 商家授权会读取公共应用并发送旧回调。本机需要按指定品牌和指定店铺发起已登记的 QA 应用授权。

- 2026-12-03 F09/F10 最终复验。隔离库执行 `psql -v ON_ERROR_STOP=1 -d hommio_toki_flow_1203 -f tests/hommio/toki-program.sql`，34 条断言通过。覆盖购物清单、推荐/购买点击、已登录顾客首次连接、首刷及当月第四次打开、两位顾客并行阅读、问卷、品牌和受众隔离。先复现发布规则后历史访客重新开卡误获首刷，再验证仅首次已识别的访问符合资格。数据在测试事务内回滚。
- 2026-12-03 F09/F10 最终检查。Brand Hub 的 `npm run typecheck` 与消费者 `npm run build` 通过。相关 18 个 Vitest 文件共 79 项，78 通过，1 项为原 HEAD 上复现的旧 Campaign RPC 断言。运营端 `HUB_CHROME_CHANNEL=chrome node --test docs/design/brand-hub-v1.1/{toki-program,membership-test}.check.cjs` 2 项通过，消费者 `PLAYWRIGHT_CHANNEL=chrome npx playwright test tests/card-toki.spec.ts tests/card-me.spec.ts --workers=1` 3 项通过。最终一轮桌面/手机 Membership 等级直达与切换 260/182、460/78 ms，后台动作分值 399/161 ms，消费者余额 276/89 ms。以上均为本地样例。未执行共享数据库迁移或真实商家交易。
- 商家授权回归先复现两个失败：本地使用旧应用、QA 品牌能向另一店发起连接。本机开发配置现匹配品牌与登记域名后选择 QA 应用，发起和回调验签使用相同应用。

- 实际浏览器完成 Hommio DTC QA 安装，回到 4180 报失败却显示 Connected。真实 Shopify Admin API 用回调保存的凭据返回 403，明确不再接受新应用的长期离线令牌。新设立的 Klaviyo 账户已跳到同一家开发店，官方 Klaviyo 安装需要店主身份验证。

## 2026-12-03 · F09/F10 · Toki 券 GraphQL、OAuth 与 Wallet SDK（调研）

- 重新对照 Toki Manage API 的 `rewards` 文档、下载的 GraphQL SDL、公开 OpenAPI 和 Wallet SDK。确认后台可枚举兑换规则，但只读结果不含 `amountToSpend`。钱包可按顾客查看标价并按规则扣分发券。两份官方文档对同一 GraphQL 地址的认证说明不同，无凭据请求验证 HTTP 401，实际店铺 Key 与 OAuth 授权待验证。更新开发清单、本版范围及消费者接口合同。

- 回调回归先复现未请求 expiring。修复后向 Shopify 请求可续期令牌，核验店铺身份，完成后将同一对令牌保存到既有 Vault 引用。Brand Hub 商品、折扣、订单和商品管理共用读取与续期。

- MOSH QA 4180 实际重试授权成功，连接显示 Hommio Integration Dev。Products 的 Shopify 导入预览真实读到 Cocoa、Oat、Berry 三款测试品。预览按整店导入，也包含其它店铺预置条目，本次保留预览。Coupons 真实刷新显示两张进行中与一张未开始的测试券，只确认导入 ONE10 和 SHARED2，品牌券库回读两条且当前均未配置可用库存与积分门槛。66 项定向测试、类型检查、构建和变更格式检查通过。Klaviyo 官方应用的 Shopify 安装仍需组织身份验证。
- 补跑续期并发回归。两次同时读取过期凭据只向 Shopify 发一次续期请求，轮换后的访问令牌和续期令牌共同写回，后续读取复用。定向测试最终 67/67。真实令牌自然过期后的跨进程续期待验证。

## 2026-12-03 · F09/F10 · Toki 券目录与钱包联测

- 用户确认开发目录同步、消费者按资格报价、扣分发码与两端样例验收。后台沿用 Coupons 的来源与数据表格，钱包沿用积分余额、券列表及现有确认面板。目录名称与消费者积分价是首屏验收字段。

## 2026-12-03 · DTC 开发店商品、领券和测试订单
- 用户要求先验收 Shopify，Klaviyo 验证通过后接同一家店。开发店 Test payment gateway 已启用。ONE10 的真实单次码已从 Shopify 同步，Brand Hub 开启领取并设置总量 1。实际卡仍未显示新券，Points 正式版只能编辑已有门槛，新增入口不可用。商品预览含 Shopify 默认目录与 QA 录入商品，本轮须可仅选择 QA 商品。
- 商品选择的失败测试复现空集合仍执行全量导入。实现选中项校验后，实点只把 Cocoa、Oat、Berry 写到品牌目录，库存品与草稿状态保留。QA 单次券以既有表添加 0 分门槛后实卡领取成功。已领券 Shop now 错跳到钱包通用 MOSH 官网，按品牌配置的 UTM 正确，必须为已绑定的 Shopify 券使用对应店铺和券码。

- 2026-12-03 兑换目录及样例红测。运行 `npm test -- tests/hommio/toki-catalog.test.ts` 两项先失败，Chrome 双端流程先失败于缺少目录同步入口。实现后遇到消费者请求走原代理，通过仅指定样例路由的代理修复。
- 2026-12-03 Brand Hub 新增 Toki 目录分页读取、按已绑定 Shopify 店铺的数据库快照、旧同步保护和运营 UI。消费者接官方 Wallet SDK 的当前会员核对、积分价、按规则兑换及已发券展示。本机样例支持同步、会员切换、扣分与返码。
- 2026-12-03 执行 `tests/hommio/toki-catalog.sql`，隔离库的服务角色权限、快照替换、并发顺序、错误店铺和品牌、凭据已变更断言均通过。27 项 Brand Hub 定向 Vitest、`npm run typecheck`、消费者生产构建、4 项消费者 Chrome 回归和 1 项双端实际 Chrome 演示通过。4180 目录券名直达 163 ms、页内切换 55 ms。5173 样例 VIP 的 120 分直达 157 ms、切换 97 ms。样例实际核对 150→30、返码、再次请求返回 409、Sam 余额独立、第二浏览器隔离。真实店铺 Key、GraphQL 权限、后台积分价、Wallet 会话与 Shopify 核销待联调。
- 实卡出现绑店与钱包首页不同。测试先复现已发券没有同店 URL，修复后实点进入测试店，并在商品列表核对 UTM。消费者 5173 原进程还连旧后端，将注册卡接口默认指向本机 4180，允许环境变量覆盖。Cocoa、Oat 两个 Active 商品的 Shopify 导入仍无 onlineStoreUrl，访问开发店目录后两款均可购买。Berry 草稿仅做目录数据验收。
- 实卡已领 ONE10 后，Shopify 自动应用券，Cocoa 单条 USD 4.00 实减 0.40，含测试运费模拟支付 USD 11.60。真实订单 #1001，确认号 PDXH1HJDF，Shopify Admin API 读回 test=true、PAID。QA app 查无 webhook 订阅，自动同步未发生。用现存单笔同步读取正式订单两次，只落一条带原领券关联的核销；券包历史实际显示 Used。Shopify 订单的 customerJourneySummary 尚未就绪，暂不能确认交易侧归因。定向 48 项与双端构建和变更格式检查通过。
- 本地浏览器计至真实数据可见。Products 的 Cocoa 测试商品直达三次 1060／1127／500 毫秒，侧栏 695 毫秒，冷开尚未稳定达标。Coupons 的 ONE10 已保存记录直达 600 毫秒、侧栏 708 毫秒。已发券刷新后从 Coupon history 验证 Used 且未再显示领取入口。第二次查询订单归因仍显示 ready=false。

## 2026-12-03 · F09/F10 · Toki 正式绑定与数据库发布

- 用户要求把 Key 之外可由 Hommio 完成的开发和数据库处理完。共享库只读确认五张 Toki 相关表及连接/同步函数未安装。官方 GraphQL SDL 在 `loyaltySettings` 中提供含价目录，取代仅检查 `rewards` 时的结论。按同店授权、原子绑定、消费者官方兑换入口验收。
- `toki-catalog.test.ts`、`toki-activate.test.ts`、`toki-health.test.ts` 先复现旧查询读不到价格、不同店铺仍可绑定、健康检查漏掉目录权限。实现同店 GraphQL 含价目录、绑定时校验及原子写入、保留来源的同店 Key 更换、手动刷新和钱包入口。隔离 PostgreSQL 执行 `tests/hommio/toki-program.sql` 和 `tests/hommio/toki-catalog.sql`，36 项 `PASS`，覆盖身份、问卷、圈选、配置生效、幂等、来源锁、失败回滚及权限。
- 用户明确授权后，Supabase 将 `20261203125656_hommio_toki_activation_release` 应用到共享项目 `fridgechannel` 并登记。复查五张表的 RLS、服务角色权限、绑定和刷新 RPC，现有积分记录数量和原领券、记分及卡片读取函数的定义保持一致。Brand Hub 4180 对未接入 Toki 的真实 MOSH QA 卡读取首页和钱包均返回 HTTP 200，分别读到原活动和原积分券数据结构。该品牌已锁定 Hommio，且当前未配置 Shopify Customer Accounts。
- 64 项 Brand Hub 定向 `npm test`、`npm run typecheck`、消费者 `npm run build`、3 项 Brand Hub/双端 Chrome 与 4 项消费者 Chrome 通过。Brand Hub 全量 765/770，5 项失败在发布前的代码版本同样复现，分别为开发 API 鉴权、Campaign 旧 RPC 断言和 3 项 Reorder Survey 超时。
- 本机 4180 Chrome 样例直达／切换计至业务字段可见。Points 保存的动作分值 240／63 毫秒，Membership 的 Tea VIP 105／63 毫秒，Toki 设置的已存 Key 状态 81／66 毫秒，Coupons 的 Tea club coupon 198／47 毫秒。实点刷价 120.5→100，刷新仍显示 100。双端样例目录 104／29 毫秒，5173 的 VIP 券积分价 147／64 毫秒，消费者独立钱包余额样例 296／114 毫秒。实点验证 Alex 150→30、显示测试券码、同券再次请求受限，Sam 与访客无交叉数据。真实商家非空目录、店铺钱包的登录、扣分、发码、Shopify 核销及真实数据首屏仍待联调。

## 2026-12-03 · Community Discovery 线上迁移

- 用户授权测试通过后将 Community 迁移应用到线上。17 项定向测试与全新 PostgreSQL 隔离回放通过，核对规则保存、回传时间、去重、可见范围和权限。
- 线上应用并登记 `20261203075225_hommio_community_discovery`。设置、任务及采集接口就绪，普通数据库角色不能直接读取队列。MOSH QA 824 DTC 在 Brand Hub 保存测试规则及刷新回显后恢复原规则。Library、Consumer Preview、实卡社区接口均读回同三条已有帖子。原有 11 条线上帖子保持，线上任务表仍为空。

## 2026-12-04 · Brand Hub Setup Checklist

- 按用户十节产品定义启动 S06 扩展，取代早期「Setup Status 只读清单」决定，保留真实状态、当前渠道和现有配置入口。开发清单与本版范围登记七任务、依赖、返回、反馈和验收。
- 可执行性已核对。正式 Excel 原入口缺持久化，Shopify 授权和目录导入是独立操作，箱子存在不能判定已分发。复用既有数据库表、授权 state、FC 券码、实际登记卡及发布规则，使用专用配置块存适用性与返回元数据。
- 红测。状态 Vitest 因缺新派生模型失败；4180 Chromium 找不到 Brand Hub Setup 主标题。新增用例覆盖进度、适用性、正式状态、无批次草稿及引导入口。派生模型实现后定向 Vitest 5/5。
- 实现。原 Setup Status 接入真实状态、适用性、下一步和统一反馈。Checklist 返回上下文和 Shopify OAuth state 使用现有配置块保存，OAuth state 一次消费，授权后独立启动目录同步。Quikr 链接、Toki、券码、批次分发确认和活动发布沿用原入口。DTC Excel 使用现有 FC 码池并保留明确来源，数据库结构无变更。
- 4180 Chrome 实地只读直达进入 Brand Hub Setup 并显示登录要求，当前浏览器无可用品牌会话，真实非空品牌字段、第三方授权和正式发布留待已登录环境验证。
- 合并验收。定向 Vitest 42/42，工作台入口和旧书签 Vitest 36/36，`npm run typecheck`、`npm run build`、`git diff --check`通过。4180 的 Setup Checklist、Setup Status、Analytics、Quikr 和 Audience 页面专项 29/29，正式 Integrations 与 Settings 脚本另均通过。受控操作走通条件项重启、订阅返回与直达、Shopify／商品两次反馈、Excel 无 Shopify 导入、指定批次保存、无批次发布、正式分组发布、失败重试和 Dashboard 重开。
- 首屏验收。4180 受控 DTC 的 Shopify Connected 在 809、1440、1920 px 与 1150 px／150% 缩放下直达 94–111 ms、侧栏 129–132 ms，无整页横向溢出。现有 Analytics 的实值字段 37 在 1161 px 直达／Logo 切换为 142／164 ms。Integrations 的 DTC 已保存商店在 1280 px 单独复测为 241／97 ms，Amazon 已配置账户 140／98 ms。Quikr 样例商品和地址直达 69–74 ms、切换 39–46 ms。真实品牌会话的非空数据及第三方正式写入继续待验。

## 2026-12-04 · Integrations 详情按钮宽度

- 需求与规格。按 809 px Shopify 已连接页面批注，Disconnect Shopify 及同类独立操作按钮以内容决定宽度。核对「正式 Integrations 卡片按连接状态展示操作」记录，保留原权限与确认。开发清单及本版范围已登记。
- 红测。4180 Chrome 的正式设置回归在 809 px 复现按钮和 Shopify URL 输入框同为 531 px，新增宽度断言按预期失败。
- 实现。`insights.css` 把集成详情原生表单的直接按钮左对齐并限定在表单宽度内，使用内容宽度。
- 验证。4180 已登录 MOSH QA 的 Shopify 详情实测按钮 149 px、URL 输入框 531 px，左侧对齐。实点断开后取消，仍显示已连接的断开入口。受控 Chrome 在 809／1440／1920 px 和 1150 px／150% 缩放通过按钮宽度、长保存按钮与溢出检查。DTC 1280 px 已保存 Shopify 店铺字段直达／切入 134／98 ms，Amazon 配置字段 100／98 ms，均为受控数据。带 `HUB_LIVE_ORIGIN=http://127.0.0.1:4180` 的 `settings-native.check.cjs`、`live-integrations.check.cjs` 及 `git diff --check` 通过。

## 2026-12-04 · Integrations 视觉规范复核

- 按用户要求用 UI UX Pro Max 逐项对照《UI 设计规范》及 DS01，查阅 F13 按连接状态展示操作、详情按钮宽度及 Quikr 订阅编辑记录。按 F13 / DS01 在开发清单及本版范围登记状态反馈、卖家按钮及文案修正和验证。
- 4180 已登录 MOSH QA，809 px 下实点 DTC 的 Shopify 操作菜单及取消确认、Klaviyo 和 Toki 表单、订阅编辑及取消，切 Amazon 实点新增和移除未保存卖家。卖家移除按钮与输入同为 485 px。订阅编辑显示 `Edit Request Configuration` 和 `Save Changes`，项目采用自然大小写。
- 红测。4180 的设置、连接状态、Quikr 和 Amazon 专项分别复现无关联的 Shopify URL 错误、状态失败无重试、弹窗标题大小写差异，以及 SP-API 校验失败未显示错误提示样式。
- 扩展红测。适用性读取失败缺少可操作的区块提示。1150 px／150% CSS 缩放下，通用 Actions 菜单将工作区实测坐标再次按缩放绘制，导致 Shopify 菜单项落在视口外。
- 修正。`insights.js/css`、`settings-native.js` 使用共享语义色和错误组件，增加区块重试、字段关联、内容宽度与空消息收起。`setup-checklist.js` 反馈条件项读取和保存。`quikr-destinations.js` 统一弹窗大小写与忙碌反馈。`hub.js` 将操作菜单的定位坐标换算成浮层布局尺寸，保留菜单原有键盘关闭逻辑。相关正式状态接口与第三方接入方式沿用原实现。
- 总览截图复核及红测确认订阅入口高于同排卡片主操作。订阅卡的说明沿用次级文字色，按钮与同排卡片底部对齐。
- 已登录 4180 MOSH QA，809 px。总览页介绍与父容器均为 573 px，订阅和 Klaviyo 按钮底边同为 755 px，无整页横向溢出。键盘打开 Shopify Actions 后焦点进入 Settings，Esc 回原按钮。点断开后取消。进入 Klaviyo 的 Segment coupons，打开订阅弹窗确认保存地址及 Keywords 焦点并取消。Amazon 新增和移除未保存账户，移除按钮由 485 px 变为 187 px，与 485 px 输入左对齐。测试后浏览器停在 DTC Integrations。
- 已登录首字段上界含浏览器操作与可见性检测耗时。809 px 下 DTC 总览 Shopify Connected 三次复测直达 700–707 ms、侧栏 672–786 ms；Shopify 店铺 377–400／465–475 ms；DTC 已保存 UTM 382–494／473–484 ms；Klaviyo 未连接 689／483 ms，Toki 未连接 396／385 ms，订阅已保存地址 389／467 ms；Amazon 总览未连接 372／394 ms、详情卖家未配置 374／465 ms。首轮 DTC 总览侧栏 1009 ms、追踪切换 1000 ms。该真实账户 Amazon 追踪与卖家均未配置，非空追踪与卖家及授权写入用受控场景。
- 4180 受控 Chrome 在 809／1280／1920 px 及 1150 px／150% 缩放下通过 `live-integrations.check.cjs`，总览及服务已加载字段直达／入口切换为 64–202／36–178 ms。`settings-native.check.cjs` 验证回调复制、Shopify 校验、Klaviyo 失败重试、Toki 拒绝和验证、Amazon Logo／复选项／卖家、取消及权限；`live-tracking.check.cjs` 两渠道追踪值及失败重读通过。`node --test --test-concurrency=1` 的 `integration-cta`、`amazon-catalog`、`quikr-destinations`、`setup-checklist` 四组共 22 通过，真实实卡样本分支按测试条件跳过。Quikr 操作专项另通过。`npm test --` 定向集成、OAuth、Toki、Quikr、Amazon、追踪和 Checklist 共 41 项通过，`npm run typecheck`、修改脚本 `node --check` 及 `git diff --check` 通过。

## 2026-12-04 · 页头返回按钮左置

- 需求及可执行性。用户在 809 px Shopify 详情指出 Integrations 返回按钮应在标题左侧，并要求统一同类按钮。核对 F13 / DS01、Brand identity 的右侧保存规则与订单、问卷、预览原返回入口。已写入开发清单、本版范围和视觉规范。复用各页原有动作与返回地址。
- 红测。4180 Chrome 的 `live-integrations.check.cjs` 在 809 px 复现 Integrations 按钮在标题右侧，同排左置断言按预期失败。
- 实现。`hub.js/css` 以共享标题组渲染 `back`，订单的独立页头复用同一标题组。Integrations、Brand identity、订单、实物批次、消费者预览、Survey、Recipes、商品与 Toki 样例的已有返回入口迁移到该组。Order Batches 的旧书签也可返回对应订单。保留 Brand identity 右侧保存和标题说明全宽。
- 实操。4180 已登录 MOSH QA，809 px 的 Shopify 返回按钮右边为 339 px，标题左边为 351 px，二者同高居中；说明和页头均为 573 px。键盘 Enter 返回 Integrations，再从 Actions 实点进入，已保存店铺直达／切入 509／794 ms。Klaviyo、Toki 点击回总览，Amazon 点击 Back to Community 后仍为 Amazon 渠道。已保存订单实际购买数量直达／点击 461／706 ms，All orders 返回列表。浏览器停回 DTC Shopify。
- 验证。`live-integrations.check.cjs` 在 809／1280／1920 px 及 1150 px／150% 通过几何位置、全宽说明及原返回目标。供应商字段直达／切入 64–198／32–120 ms。`settings-native.check.cjs` 通过，含 Brand identity 左返回与右保存。订单数量受控 146／31 ms，Order Batches 首批次 81 ms；消费者预览样例首卡直达／点击 308／53 ms；Amazon 商品样例确认并返回 Analytics。Recipe 受控保存标题直达／点击 82／64 ms，Survey 首题样例 79／96 ms，Membership 样例 VIP 103／31 ms，Toki 样例券名 92／68 ms。
- 命令结果。Community、Membership、Recipes、Survey 的 `node --test` 29 项通过，订单、实物批次、预览及 Amazon 商品返回定向 3 项通过。`npm test -- tests/dashboard/brand-workspace-entry.test.ts tests/dashboard/integration-status.test.ts` 44 项通过。`npm run typecheck`、JS `node --check` 与 `git diff --check` 通过。旧订单脚本指向停用的 4178，旧综合营销样例依赖直出的 Preview，跨项目 Toki 钱包用例未取得 Sample customer；本轮返回位置和路径已用 4180 和独立样例的定向浏览器操作复核。

## 2026-12-04 · Integrations 四卡片

- 按用户确认采用同一组四张 DTC 卡片。核对 F13 / DS01、Setup Checklist 的适用性和 DS02 对象菜单规则。开发清单及本版范围登记在现有卡片里合并状态、配置和适用性操作，取代独立 Setup preferences。
- 红测。`node --test` 的 DTC Integrations 专项在 4180 读到四张卡片，同时发现仍有一个独立 Setup preferences 区域，按预期失败。
- 展示修订。用户指出未连接已经能表达不可用，卡片无需 Mark Applicable。开发清单登记取代初版 Not confirmed／Pending／Not Applicable 主徽标，以实际配置决定主徽标，跳过和恢复沿用已有 Checklist 选择且放在卡内菜单。
- 红测。未配置订阅卡的菜单仍有 Mark Applicable，更新后的 4180 浏览器用例按预期失败。
- 实现。`insights.js/css` 保留四张 DTC 卡，订阅和 Loyalty 卡同时承接配置链接、主徽标及 Setup 操作。`setup-checklist.js` 复用 Actions、原保存及错误重试。卡片用 Configured／Not configured 或 Connected／Not connected 表示实际业务状态，菜单保留 Skip in setup／Resume setup。已跳过的配置仍可查看且保留真实状态。Checklist 能独立恢复原适用性判断。
- 首屏读取。`first-resource-read.js` 预读 DTC 总览现有 `scope=preferences`。`setup-checklist-live.ts` 与 `setup-progress.repo.ts` 合并卡片响应，复用 Shopify 授权、Klaviyo 状态、Quikr 链接、Toki 验证和品牌适用性，只查卡片所需字段，同店核验和显式跳过区分。保留 Amazon 与各服务详情原读取。
- 实操。4180 已登录 MOSH QA，809 px 确认仅四卡片，无整页横向溢出。订阅已保存链接显示 Configured，Loyalty 显示 Not connected；实际由 Actions 打开订阅编辑并取消，Connect Toki 直接进入原 Toki 设置。菜单显示 Connect Toki 和 Skip in setup。跳过与恢复、写失败、读失败重试及只读权限由受控浏览器覆盖。
- 首屏耗时。受控 Chrome 覆盖 809／1280／1920 px 与 1150 px／150% 缩放，DTC Shopify 连接状态直达／侧栏 76–89／48–65 ms，订阅 Configured 109–122／82–98 ms。最终 809 px 已登录三轮全卡状态中，直达 685／699／1396 ms，侧栏 683／685／776 ms，含浏览器操作和可见性检测耗时。首次直达超过一秒，后续复测达标。
- 测试。`npm test -- tests/dashboard/setup-checklist.test.ts tests/dashboard/setup-status-api.test.ts tests/dashboard/integration-status.test.ts` 23 项通过，`npm run typecheck` 通过。`live-integrations.check.cjs`、`live-tracking.check.cjs` 与 `integration-cta`／`setup-checklist` 的 12 项浏览器回归通过。专项覆盖未标记适用即可配置、真实状态与跳过可并存、恢复、错误反馈及 Amazon 渠道隔离。

## 2026-12-04 · Shopify 与 Klaviyo 详情 UI 对齐 8081

- 按用户要求对照两页已登录画面。核对 F13「详情按钮宽度」「Integrations 视觉规范复核」和 DS01「页头返回按钮左置」。只替换两页详情主内容的布局和样式。保留工作区导航、已有功能和状态口径，详情表单操作回到旧版右侧。已登记开发清单及本版范围。
- 红测。4180 现有正式设置浏览器用例加入参考页断言，Klaviyo 三项权限列表期望非空、实际为空，按预期失败。另覆盖 Shopify 两步顺序、回调复制同排、操作右对齐及真实字段在模板中的呈现。

## 2026-12-04 · 移除 Klaviyo 分群券快捷按钮

- 按 809 px 页面批注删除 Configure segment coupons。核对 D23 与 F13 详情原决定，开发清单及本版范围已登记此次变更。授权、返回与分群深链接沿用现有路径。
- 红测。4180 浏览器的正式 DTC 回归读到 Klaviyo 设置页仍有一个分群券链接，目标为零，断言按预期失败。
- 实现。移除 `insights.js` 正式与独立样例 Klaviyo 模板中的快捷链接及专用容器。更新现有浏览器用例为断言无该链接、直接验证原分群路由。
- 验证。4180 已登录 MOSH QA 在 809 px 验证 Klaviyo 页面无分群快捷按钮、Connect Klaviyo 可用，实点页头返回并从 Klaviyo 卡重进。未连接状态及授权按钮可见的直达／卡片进入为 1527／460 ms，复测 468／454 ms。定向 `design-system.check.cjs` 通过并验证分群深链接；`settings-native.check.cjs` 通过 Klaviyo 授权状态、断开取消及无快捷链接断言，后续停在 Shopify 回调复制按钮选择器。`node --check` 与 `git diff --check` 通过。

## 2026-12-04 · Integrations 详情返回图标

- 按 809 px Shopify 页头批注，移除同类供应商详情返回按钮的可见文字与边框。核对 DS01 标题左置和 F13 详情规格，开发清单、本版范围及 UI 设计规范已登记。复用现有图标按钮和返回路径。
- 红测。4180 浏览器验证返回入口应仅有图标，实际仍读到可见文字 Integrations，断言按预期失败。
- 实现。`insights.js` 的共享供应商详情页头使用现有 `.icon-btn` 和左箭头。可访问名称、返回地址和渠道继续由原入口决定。
- 验证。4180 已登录 MOSH QA，809 px 的 Shopify 页头显示左箭头，点击区域为 40 × 40 px，边框透明，文字为空。用 Enter 返回 Integrations，再从 Shopify 卡进入设置。已保存店铺直达首轮 1005 ms，复测 389／383 ms，卡片进入 470 ms。受控 `design-system.check.cjs` 验证四个供应商在 809／1280／1920 px 及 1150 px／150% 下的左置、无可见边框、键盘焦点和返回目标，Amazon 仍返回原 Community。两项定向浏览器回归、`node --check` 和 `git diff --check` 通过。

## 2026-12-04 · Shopify 与 Klaviyo 详情 UI 对齐 8081 验收

- 实现。正式 Shopify 与 Klaviyo 改用 760 px 无卡片表单，复用旧供应商图标及原事件绑定。Shopify Tracking 移到两步之后，接近可见区域时读取。配置接口复用已保存的供应商名称、掩码邮箱与令牌状态，取消可写详情的重复状态查询。只读账号继续用状态接口。沿用后续页面批注中的左箭头和 Klaviyo 分群券快捷按钮移除决定，保留额外回调与原授权、复制、保存、断开和确认行为。
- 首轮真实登录。Shopify 已保存店铺可见，复制及断开取消通过；Klaviyo 实际账户名、Token expired 及断开取消通过。Shopify 冷直达为 1365 ms，其后为 861／862 ms；从 Integrations 进入为 815／813／813 ms。接入已有首屏预读，让配置与工作区账号并行，并消费同一配置请求，复验真实字段耗时。
- 复核发现并行预读配置会让只读账号发出原先不会发出的配置请求。首屏预读改为复用工作区账号检查，确认有写配置权限后只发一次详情读取。只读用例继续验证无配置请求。
- 只读红测复现轻量 Shopify 状态收到已存域名后停在 Checking。恢复已登录只读用户的完整状态核验，继续使用原状态接口，无配置读取与写入。
- 最终验收。4180 真实账号 1280 px 桌面，Shopify 已保存店铺直达 885／861／872 ms、卡片进入 831／832／831 ms。Klaviyo 已保存账户名直达 840／862／862 ms、卡片进入 831／816／830 ms。实点两页断开并取消，焦点回到按钮。Shopify 旧卡回调复制成功，DTC Tracking 当前状态可见。实际授权写入、断开提交及凭据保存用受控接口覆盖。
- 命令。4180 的 `settings-native.check.cjs`、`live-integrations.check.cjs`、`live-tracking.check.cjs`、`design-system.check.cjs` 的返回图标专项与 `integration-cta.check.cjs` 通过。受控覆盖 809、1280、1440、1920 px 和 1150 px／150% 缩放。配置投影、集成状态与 Shopify OAuth 的 Vitest 18 项、`npm run typecheck`、JS 语法和 `git diff --check` 通过。

## 2026-12-04 · Tuft & Paw DTC 演示数据与真实店铺联测

- 用户确认本次使用 Shopify `bmyvk3-td.myshopify.com`。同店已安装 Klaviyo 和 Toki。Shopify 建立 Really Great Cat Litter、Cove Litter Box、Dock Bowl 三个草稿；逐条读回测试声明、售价及 `READY` 主图，均无公开商品地址。
- 两张 Shopify 测试码 `DEMO-TUFT-ONE10`、`DEMO-TUFT-SHARED5` 均生效，仅适用于本次三款商品。以 19 美元 Dock Bowl 通过 `draftOrderCalculate` 观察分别减 1.90 和 5.00 美元，未创建订单。实际测试网关当前未启用。
- Klaviyo 创建两个演示分群，专用属性 `hommio_demo_run=tuft-paw-2026-12` 限定测试档案。会员组读回 1 人，买家组另要求 Shopify `Placed Order` 至少一次，读回 0 人。测试档案无营销订阅。
- 在同店 Toki 实存并读回 `DEMO Tuft & Paw — Dock Bowl`，100 分兑换白色 Dock Bowl，每人 1 次、合计 3 次，于北京时间 12 月 14 日 09:26 结束。在已发布的 `Hommio Tuft & Paw Demo` 钱包中核对 Spend Screen 的 Spending By Redemption Rules 模块。
- 主仓库 `npm run dev` 在 4180 启动，Integrations 返回 HTTP 200 且可在浏览器打开。用户准备在新演示品牌手动绑定。该品牌的商品导入、Klaviyo 分群读回和买家入群、Toki 正式接口读回、会员扣分发码和 Shopify 测试结账尚待实测。
- 用户要求从新账号开始操作。已以既有 Auth 流程建立独立 DTC 测试账号 Tuft & Paw（品牌 826）。本机 4180 实测登录、账号和 Integrations 接口均返回 HTTP 200，Shopify、Klaviyo 与 Toki 初始均未连接。浏览器打开登录后直达 Shopify 设置步骤的入口。当前共享库缺少自动首次跳转所需字段。该新品牌的 Shopify 与 Klaviyo 默认授权回调指向线上，线上登录能识别同一账号，但新版 Integrations 状态接口返回 404，授权回跳尚未验收。

## 2026-12-04 · 登录门禁、渠道 Cookie 与商用逻辑检查

- 需求与规格。用户要求登录后才能看后台，DTC / Amazon 由 Cookie 管理，并检查类似商用逻辑。已对照开发清单、本版范围及旧 Account、Analytics 入口记录。此项取代先显示工作区再在 Account 引导登录、渠道跟随页面 URL 的旧决定。
- 可执行性通过。4180 正式页面与生产入口同经 serveStatic。页面可复用 getCurrentCustomer 和现有登录回跳。hub.js、首屏预读、历史记录及 OAuth 回跳均需统一。
- 红测。入口 Vitest 41 项中 24 项失败，复现匿名详情 200、旧 URL 携带渠道及 OAuth 回跳保留参数。4180 上 Chrome 直达 Account 等待登录表单超时。
- 实现。serveStatic 在品牌 HTML 和旧菜单重定向前验证会话，授权服务异常返回 503。旧书签和 OAuth 回跳设置渠道 Cookie；预读和导航共用 workspace-context.js，换渠道时清理详情与历史上下文。首轮 41/41 项入口 Vitest 已通过。
- 退出红测。SDK 返回退出错误时旧 handler 仍应答 200，且未限定当前会话。两项回归均失败。按当前浏览器退出和失败可重试的规格修正。
- 真数据验收发现 DTC 问卷首次直达 1101ms，侧栏 813ms。新增回归先验证失败，再将首屏预读与渠道初始化随已鉴权 HTML 送达，同时复用服务端已读取的 Account，避免额外账号请求和两次串行脚本加载。
- 问卷计时复核。第二次实测浏览器在 682ms 已收完问卷，定位器等待结束在 1174ms。真实首条问卷改用逐帧检查正确文本及其位于视口的绘制时间，保留一秒断言。另核对旧独立设计预览测试的渠道与地址断言。
- 多标签换账号回归先失败。已鉴权文档加载时通知同源标签核对身份，身份变化时重新加载；切回标签也向账号接口复核。已确认退出失败及只读操作拒绝不会误报已退出。
- 商用走查。在开发清单追加五项待处理，涵盖履约写权限、共享演示路由、读空库写样例、旧订单归属不一致，以及鉴权错误码混用。证据均为当前服务端控制流，未以写入真实品牌数据验证这些风险。
- 4180 实机 Chrome。QA 密码登录、保留原业务参数、切换 Cookie、跨标签、DTC 专属菜单、后退、刷新、退出和再次访问均通过。补测业务接口拒绝只读操作时保留登录，移除会话后通过侧栏打开 Survey 自动回登录。DTC 15 个、Amazon 13 个可见侧栏入口全部实际点击，走查期间未观察到后台 API 错误响应。
- 性能。无浏览器业务结果缓存、已登录 QA，1440px 实库有问卷的两个渠道。DTC 首条标题直达 470ms、侧栏 348ms，Amazon 直达 470ms、侧栏 922ms。真实 Account 邮箱在 1024、1440、1920、760px 的直达／侧栏分别为 95/62、110/94、113/94、97/45ms；同一组受控 Amazon 问卷标题分别为 156/65、152/62、186/46、180/63ms。另验窄窗口、150% 页面缩放下的渠道操作及独立设计预览导航。
- 最终验证。 `npm test -- tests/dashboard tests/shopify/catalog-oauth.test.ts tests/auth/brand-logout.test.ts` 运行时 55 个文件、275 项通过。`npm run typecheck`、`npm run build`、`git diff --check` 均通过。Chrome 针对 `local-live-entry.check.cjs` 与 `navigation-v11.check.cjs` 的 5 项验收通过，补充的会话失效／只读及最终多标签改动另行复跑对应场景通过。外部供应商真实授权和交易未在本次重复执行。历史浏览器脚本中仍有依赖匿名进入正式页或等待 URL 出现 channel 的旧断言，后续复用这些脚本时需迁移至登录态及 Cookie 断言。


## 2026-12-04 · Integrations 商家一键授权

- EC2 的 Brand Hub 只配置了共享 Supabase 和站点地址，Shopify、Klaviyo 的 Hommio 生产授权应用尚未登记。原 Shopify 设置还要求手填店铺，并在供应商授权前写入配置。用户确认 Hommio 和旧 FridgeChannels 的授权应用分开。
- 红测复现新品牌选择及已有品牌无输入连接均返回 400。实现 Integrations 直接发起两项 OAuth、Shopify 官方安装入口、受签名和品牌会话保护的店铺回跳。仅在确认 Shopify 返回的店铺身份后保存；授权失败或取消不改既有店铺。
- 验证。63 项定向测试、类型检查和差异检查通过。EC2 候选版本的 Chrome 390 px 受控验收覆盖两项缺配置提示、总览 Connect 直接跳转、Shopify 首连没有店铺输入或预写，授权后的已选店铺只读展示。模拟供应商回跳核对合法签名、跨品牌会话拒绝及身份验证后保存。
- Caddy 已切换到 Brand Hub `5ad792f-ec2.4`。新设置脚本上线，未授权的两项 OAuth 接口拒绝请求，消费者同域 API 仍读出 QA 实卡的 5 张 Banner。未接入 FridgeChannels 凭据。仍待在 Hommio 自有的两个开发后台登记应用、配置正式回调和安装入口，再执行真实商户授权验收。

- 2026-12-04。用户确认先在 REDCASTLE GLOBAL PTE. LTD. 组织创建独立开发店并使用新 Hommio Brand Hub 应用验证。已在 Shopify 创建 Basic 开发店 Hommio Brand Hub Dev，实际列表读到 Shopify 生成的 The Collection Snowboard: Liquid。补齐本机指定开发店可仅请求商品读取权限的验收规格。
- 2026-12-04。定向测试先复现本机商品验收发起 OAuth 时仍申请订单、顾客及折扣权限。新增开发环境的显式只读选项，限指定品牌和店铺。
- 2026-12-04。Shopify 已将 `hommio-brand-hub-catalog-test` 标为 Active。确认开发店域名 `hommio-brand-hub-dev.myshopify.com`，新版本声明 `read_products`，保留正式回调并登记本机 4180 回调。23 项 OAuth、连接状态、商品目录定向测试和类型检查通过。本机浏览器停在品牌登录页，现有本机 Shopify 配置指向另一家店，待使用新应用的临时配置与获准的测试账号做真实授权回跳和商品读回。
- 2026-12-04。用户确认免费开发店优先，要求并行恢复 EC2 Connect，以商品和券只读闭环和送审检查为验收，My Store 留到过审后。EC2 Caddy 当前指向 18183，服务环境仅有 `SHOPIFY_APP_HOST`，缺少新 Shopify 应用的授权配置。评审官方要求补登记隐私通知与 Shopify 发起的 OAuth。
- 2026-12-04。公开安装红测先确认 Shopify 无 Brand Hub 会话时没有独立入口，绑定竞争红测确认原写入缺少应用来源的条件保护。新增独立回调和明确确认工作区页面，先验证 Shopify 签名、浏览器及可续期只读授权，再由当前有写权限的运营确认。绑定记录写入 Shopify 应用 ID，在数据库复用店铺唯一约束及原连接比较，过期或切换身份时拒绝写入。现有 Brand Hub Connect 路径继续使用原回调。
- 2026-12-04。Shopify 新发离线凭据会使同应用同店的旧续期凭据失效。重复绑定红测先复现过早换取凭据及并发确认误释放关联，修复后已登记店铺完成 Shopify 许可后，只有当前绑定工作区的运营确认才兑换新凭据。同店的另一回调须等前一关联完成或过期。公开、数据层、原 Connect 与试点共 38 项定向测试通过，类型和差异检查通过。待正式 HTTPS 回调登记并在开发店实测；关联当前使用单进程、10 分钟有效。
- 2026-12-04。Shopify 后台已激活 `hommio-brand-hub-ec2-pilot`，声明商品及优惠券只读权限。EC2 白名单开发先复现 7 项失败，再通过 35 项定向测试。追加红测复现回跳使用旧 API 版本以及对额外或缺失权限未及时拒绝，修正后试点固定走 2026-10，并在写连接前逐项检查返回的实际权限。
- 2026-12-04。EC2 候选已加载限定配置，消费者首页仍返回 200。用已登录的 Tuft & Paw 实点，发现设置详情接口漏发 `shopifyStoreSelectionConfigured`，首次 Connect 依然为灰。用红测复现并补回该布尔值。另核对连接成功后保存本次应用 ID，供审核与隐私处理辨别来源。
- 2026-12-04。线上 Tuft & Paw 实点 Connect，完成 Shopify 回跳，设置显示 `Connected` 和 `hommio-brand-hub-dev.myshopify.com`。Products 预览读到 `The Collection Snowboard: Liquid`，Coupons 实点刷新读到 `FREESHIPPING2026` 及两张暂停的 Shopify 券。预览后留给用户选择导入。公网 DNS 指向 EC2，源站 HTTP 返回 308，HTTPS 域名及证书链验证通过，TapNext 首页仍返回 200。Shopify 定向回归共 76 项通过，公开送审路径、隐私任务迁移与实测仍独立于该试点。
- 2026-12-04。继续公开送审。复跑隐私与公开安装 20 项测试、隔离库测试和 Shopify CLI 配置校验。已在 EC2 实际连接的共享 Supabase 安装隐私收件队列，登记 `20261204045046`。该表为空，RLS 已启用，匿名不可读、登录角色不可写、仅服务角色可写。仓库迁移名与实际登记版本对齐。Shopify 保存未激活的送审预检版 `hommio-brand-hub-review-preflight`，等待正式 HTTPS 验证。
- 2026-12-04。送审版已激活，公开安装暂限独立开发店及 Tuft & Paw 测试品牌。EC2 HTTPS 对未签名的隐私回调返回 401。三类签名测试均返回 200，同一擦除通知重发仍仅入一条记录。实点导入一件商品及一张测试券。Shopify 开发店的 Open app 已到达正确的店铺和品牌确认页，现有 `no-referrer` 导致 Chrome 同源表单的 Origin 为空，严格检查因此拒绝提交。修复保持同源校验，且外部链接不发送该页来源。
- 2026-12-04。浏览器确认修复部署到 EC2，Shopify Admin → Open app → Connect to this workspace 当场回跳显示 `Connected`。刷新 Products 后仍读到 `The Collection Snowboard: Liquid`，Coupons 读回测试券 `FREESHIPPING2026`。20 项安装及隐私回归、类型检查、构建通过。Shopify 最近流量测试结果为 EC2 单 IP 白名单不会阻挡任一近期 Admin API 请求。保存白名单时触发 Shopify 账户持有人验证，启用结果待确认。另备好 1200 像素图标和待审批隐私文案。
- 2026-12-04。Partner 页面显示注册完成，应用进入 App Store review，仍为 Draft。打开英文上架内容时 Shopify 触发真人验证。复核只读首版权限边界时发现 Coupons 生成按钮只核对 Brand Hub 操作者权限，旧商品 REST 写入也未核对新应用的实际授权。
- 2026-12-04。先复现只读授权仍可进入旧写入调用，以及券预览未传连接的 API 版本。补上商品、券生成的权限分支和 `2026-10` 版本传递。83 项定向测试、类型检查、构建与差异检查通过。EC2 发布后以同一开发店读取 `FREESHIPPING2026`，返回可预览且无生成 Shopify 券码权限，TapNext 首页保持 HTTP 200。
- 2026-12-04。公开应用的隐私回调红测先复现三种通知均返回 404。实现 `shopify-privacy.ts` 和服务端持久请求表，覆盖原文验签、应用隔离、只保存必要定位字段、等待持久化再回执。实际数据查找、交付和擦除由核实安装归属后的运营流程处理。
- 2026-12-04。隐私接收的 7 项路由测试和类型检查通过。隔离 PostgreSQL 先复现未核实安装归属也能标记已处理，新增约束后验证角色权限、同应用同店重试、不同应用或店铺隔离和办结时清除定位字段均通过。共享库和 Shopify 真实投递留待发布验收。
- 2026-12-04。用户完成 Shopify 真人验证，确认首版商品与券预览和导入免费。实际保存英文上架草稿、三个联系邮箱及公开 Free 套餐，页面回显两项功能说明。图标刷新后读取到 1200 × 1200 原始尺寸，Partner Dashboard 接受自动检查。更新待确认隐私政策，按实际只读权限及隐私通知处理区分数据用途。自动检查结果、无商业账号信息的媒体和专用审核登录仍待复验。
- 2026-12-04。确认隐私政策主体 REDCASTLE GLOBAL PTE. LTD.。保存 Shopify 紧急联系人并刷新读回。Partner 回显应用无需读取受保护顾客数据。EC2 单地址通过近期流量测试后尝试启用白名单，Shopify 跳转至单独的账号验证。24 项安装、权限边界和隐私回调定向测试及类型检查通过，Shopify 自身的自动检查仍运行。
- 2026-12-04。用户完成 Shopify 白名单账户验证。保存后 Dev Dashboard 回显 Enabled，仅允许 `18.235.247.207/32`。已在同一组织创建免费的 Hommio Review Demo 开发店，使用 Shopify 虚构种子数据。独立审核登录和两个测试品牌的绑定隔离按开发清单验收。
- 2026-12-04。双品牌安装失败测试先复现第二家店返回 401。两个独立工作区各绑定指定域名后，两店交叉确认拒绝，第三家店拒绝，配置重复拒绝。39 项定向测试、类型检查和构建通过。EC2 候选服务健康检查通过，本机回路对两家签名测试店返回 302，未登记店返回 401。工作区 827 使用专用密码真实登录返回 200，当前未绑店。现有 QA 实点商品预览仍读到开发店数据。Shopify 组织的新店实读到 `The Collection Snowboard: Liquid` 和 `FREESHIPPING2026`。
- 2026-12-04。候选端点验证审核账号在商品和券请求中带原 QA 品牌编号仍读回审核空目录，Shopify Connect 可用。上架草稿已保存独立店验收说明。隐私成稿已通过静态解析和无草稿标记检查。生产 Brand Hub 切换和隐私政策线路修改被自动审批拒绝，候选保留且线上路由未动。Supabase 备份设置因管理权限暂未核实。Partner 自动检查仍显示运行中。
- 2026-12-04。用户明确批准生产切换和隐私政策发布。Caddy 的 Brand Hub 后端切到 18190，原 18189 容器健康且保留切换前 `Caddyfile.before-shopify-review-launch-20261204061106`。TapNext 路由逐字相同，公网返回 200。隐私原路径与 `/privacy` 返回同一已批准文件，Shopify 接受无 Shopify 字样的后者。
- 2026-12-04。独立审核店真实浏览器确认 Brand Hub Connect 和 Shopify Admin Open app 两条回跳路径。只读范围写入工作区 827。商品 `The Collection Snowboard: Liquid` 与券 `FREESHIPPING2026`、视频用券 `CODE_DISCOUNT_BLACKFRIDAY` 确认导入并刷新读回。商品、券非空字段的刷新分别 2103、2227 毫秒，页内切换 810、57 毫秒。
- 2026-12-04。实际上传并刷新读回一张主图和三张 1600×900 截图。用独立审核工作区的实操画面剪辑英文字幕视频，公开 HTTPS 视频能播放 208 秒，分段请求返回 206。Shopify 草稿已保存链接，材料页只剩审核账号凭据空缺。Partner 自动检查仍进行中，提交按钮禁用。
- 2026-12-04。经用户明确授权，专用审核账号填写到 Shopify 非公开审核表单。刷新确认两个字段保存，上架草稿无字段错误。Partner 自动检查首项报告使用临时店铺的安装入口返回 HTTP 401。当前生产候选的未登记店铺签名安装也会返回 401；新增送审认证流程，保持独立工作区和业务数据边界。
- 2026-12-04。新增失败测试先复现未登记店铺在合法签名时仍返回 401。开启送审认证后，验证新店的 OAuth 回调、签名、同浏览器状态、只读范围和拒绝重放。待开通页面不读写品牌库表、商品、券或 Vault。40 项定向测试、类型校验与生产构建通过。EC2 候选端口验证两间登记店和合成未登记店均跳 Shopify 授权页，未签名请求仍返回 401。
- 2026-12-04。Caddy 发布三条公开安装与回调路径，保留原 Brand Hub 服务、旧会话路径和 TapNext 配置。生产实测合成未登记签名请求返回 302，未签名仍返回 401。真实审核店从 Shopify Admin 重走 Open app 和工作区确认，读回同店 Connected。Shopify 配置校验通过。Partner 已再次启动自动检查，等待结果。
- 2026-12-04。Shopify 上架资料和自动检查回显通过。完成官方要求复核并点击 Submit for review，刷新显示 Submitted，Shopify 正在指派审核员。审核结论及商店正式上架待 Shopify 处理。
- 2026-12-04。用户要求 EC2 发布本机完整版本并开通自己的独立商家测试账号。只读核对生产普通绑定和公开安装入口均使用审核中的同一应用，提交仍为 Submitted。新建 Hommio Merchant QA 免费开发店，保留原测试和审核店的归属。

## 2026-12-04 · Points 开放新增动作及首开优先

- 按用户确认，首开和普通开卡同次互斥，月度奖励可独立叠加。开发清单与本版范围替代本文件「页面打开计作 Tap 与自然月累计」中普通开卡可独立结算首开的口径。
- 只读核对，本机 main 与远端都是 `21ccb15`。共享库已安装 Toki 版本定义，五个新增定义均为 `toki_only=true`，且缺 Hommio 开卡、菜谱计时 RPC。已确认 QA 824 使用 Hommio Points。Disabled 属于实际结算尚未发布。
- 失败测试。已按当前 main 恢复隔离库的 Hommio 发布函数后，三条规则可发布；首开却同时落入两笔账本。Toki 隔离测试也在首开返回两笔待发奖励处按预期失败。
- 实现与数据库验证。新增 `20261204050310_hommio_tap_priority.sql`，关联首开事件与原始开卡，结算普通开卡时跳过同次已计首开的事件。Toki 同次只预留首开奖励，月度奖励独立。新增 `tap-points-priority.sql` 与扩充的 `toki-program.sql` 在隔离 PostgreSQL 通过，涵盖首开、后续开卡、月度叠加及重试。17 项定向测试、`npm run typecheck` 和差异检查通过。
- 浏览器验证。4180 使用隔离响应展示 First NFC Tap 已存分值 7，并实点侧栏、改为 8、进入发布确认。900、1259、1920 像素窗口复测直达 623、185、198 毫秒，切换 94、96、96 毫秒，首轮 900 像素直达 1472 毫秒。当前无验收登录会话，真实发布和非空共享库耗时仍待 QA 824 实卡验收。
- 产品澄清。五个新增动作均属于未连接 Toki 的 Hommio Points 品牌可用的能力。共享库 `toki_only=true` 和 Hommio RPC 缺失只描述当前部署状态。专项回归覆盖无 Toki 的品牌发布规则并写入卡积分账本。
- 隔离验收。扩展 `tap-points-priority.sql`。以共享库一致的 `toki_only=true` 重现动作不可用，再重放 `20261203165900` 和 `20261204050310`。测试品牌没有 Toki 连接，五项均能发布并正确记账。验证购买商品归属、菜谱阅读满五秒、重复点击／阅读／顾客绑定去重。共享库仅复查，未执行迁移。
- 用户明确授权后，将 `20261203165900_hommio_confirmed_earning_actions` 和 `20261204050310_hommio_tap_priority` 在共享库同一事务安装，并按仓库版本登记。五项规则面向 Hommio Points 可用，只有服务端角色可提交记账入口。迁移没有替品牌启用规则。
- 用 QA 824 登录 4180，确认无 Toki，五项和普通开卡均可在原界面编辑、Review changes、Publish changes、刷新回显。真实分值 7 在 1259 像素窗口的两轮直达／侧栏切换为 865／814 和 868／831 毫秒。完成后恢复原来的停用配置。
- MOSH QA 824 DTC 物理卡 `MOSH-QA-2125139D866E6555` 在手机尺寸 Chrome 浏览 `Blueberry overnight oats` 满五秒记 3 分，在 `Chocolate Sea Salt` 商品面板实际点击 Buy now 记 2 分，同操作重试未重复发放。老卡已有 370 次当月打开，规则发布后的下一次打开记普通 1 分和月度 4 分。实际券包余额从 59 到 69 分。
- 首开和第 4 次临界在共享库使用全新 QA 登记与同一实卡的独立回滚事务各验一次。首开只有 7 分，前三次无月度奖励，第 4 次跨 UTC 日后同一原始事件记普通 1 分和月度 4 分，第 5 次与请求重试未重复记账。回滚保留原历史。用该实卡已验证的 Shopify 店铺顾客会话回放两次入库，仅记一次 5 分，亦回滚。本机 5173 无经 Shopify 登记的 HTTPS 回调，刷新态显示 Connect unavailable，入口返回 409。真实顾客重新授权、同卡回跳和持久的 5 分到账仍待打开可用 HTTPS 入口复验。

## 2026-12-04 · 本地 main 同步 21ccb15

- 拉取远端的会话校验、Cookie 渠道和 Shopify 商户授权更新。合并 12 处文件冲突，保留本地 Setup Checklist、两页配置外观及原未提交改动。Shopify 由远端新版流程选择店铺，已确认的 Checklist 上下文随签名授权流回传并触发商品同步。
- 117 项定向 Vitest、`npm run typecheck`、4180 原生设置浏览器用例与匿名登录保护专项通过。依赖按锁文件安装，当前 Node 22.17.0 低于仓库声明的 Node 25 要求，安装有版本提示。

## 2026-12-04 · Setup Status 分组徽标配色

- 按 809 px 页面批注为 Required、Conditional、Launch 分别配色。核对 S06、项目颜色系统及视觉规范。开发清单和本版范围已登记，复用现有浅底徽标组件与主题色。
- 红测。4180 的 Setup Checklist 浏览器用例读取 3 个分组徽标，实测只有 1 种底色，按预期失败。
- 实现与验收。`setup-checklist.js` 为三组指定配色，`operations.css` 用现有品牌文字和浅底定义 Required。4180 已登录 MOSH QA 在 809 px 核对 Required 陶土红、Conditional 琥珀色及 Launch 信息蓝，文字对比度依次为 7.35、6.02、6.73。Shopify Connected 仍显示项目成功色。受控回归覆盖 809／1280／1920 px 与 1150 px／150% 并走通条件项选择、刷新和后续跳转。真实 Shopify 已连接状态首轮直达／侧栏分别为 1364／2100 ms，直达复测 859 ms，含浏览器操作与可见性检测。定向浏览器回归、`node --check`、`git diff --check` 通过。

## 2026-12-04 · 提交并推送 Brand Hub 现有改动

- 按用户确认提交本机工作区改动，合入远端积分提交 `2ea595e`。变更记录同时保留积分验证与本地 Setup Checklist、集成页面的进度。
- 推送前浏览器回归复现 Checklist 的旧用例未提供页面会话，因会话门槛重定向登录。定向更新 `setup-checklist.check.cjs`，让用例使用同一受控页面与账号响应，正式鉴权继续由现有入口验证。
- 121 项定向 Vitest、类型检查、4180 Settings 原生浏览器流程和 9 项 Checklist 浏览器用例通过。受控 Shopify Connected 在 809／1440／1920 px 与 1150 px／150% 缩放下直达 95–112 ms，侧栏进入 115–132 ms。合并后的差异格式检查通过。
## 2026-12-04 · F14 / Survey 共用圈选维度核对

- 需求。按 Notion《数据标签维度v1.0》的删除线核对 Campaign、Survey 及其他圈选入口，逐项追踪消费者行为能否落到正确 SN 和正式可见性。整组 Product Preferences 与 Purchase Channel 不计入范围。本轮核对规则与证据，生产接入状态另行标明。
- 规格核对。Notion 原文在 Shopping Behavior、Price & Promotion、Household Profile、Content Interests 共保留 5＋3＋3＋2 项。更新开发清单与本版范围，替代 F14 旧 20 项新建条件口径，保留渠道隔离与既有箱子规则。
- 数据与入口。沿两个仓库查登记卡清单、开卡与商品埋点、券、社区收藏、菜谱阅读、问卷答案和 Shopify 账号归属。Campaign 新组在浏览器保存；Survey 读正式维度选项。逐项记录已有字段、候选推导及缺口，同时记录发布快照单组分配与已确认多组全匹配的差异。
- 只读实核。fridgechannel 无 F14 卡资格／证据／目录／分配表和画像函数。QA 824 的 DTC 与 Amazon 各一张登记卡，同一已观测食材以正式 Campaign 函数返回 1 / 0，缺失食材返回 0 / 0。Survey 选项 DTC 为箱和食材，Amazon 仅箱。未发布新内容或变更共享库数据，实际商用覆盖和两端共用 13 项仍待验。
- 验证。主仓库执行 `npm test -- tests/dashboard/audience-builder.test.ts tests/dashboard/live-survey.test.ts tests/consumer/card-shopping.test.ts tests/consumer/card-open.test.ts tests/consumer/card-earn-read.test.ts`，5 个文件、14 项通过。本次交付为规格与数据核对。

## 2026-12-04 · 正式 SN 受众与消费者可见性

- 用户确认实施。开发清单与本版范围将单纯调研推进为可开发。Campaign、Survey 与共用受众的消费者功能须由服务端判断；沿用历史活动与个人身份边界。
- 红测。新增 tests/hommio/sn-audience.sql。共享库在回滚事务内按预期报 42883，缺少统一目录函数 hommio_sn_catalog。覆盖真实登记卡、跨渠道、空证据否定条件、分组重叠和去重。
- 2026-12-04。登记 SN 统一受众。共享库在回滚事务内验证既有 DTC／Amazon 首页、普通与 Toki 问卷返回不变。新活动与问卷共用待购食材，实卡 A 命中，已购后退出，实时覆盖数由 1 变 0；旧规则继续生效。迁移已应用，版本 20261204063654。独立事务验证本卡正式问卷提交家庭人数 3–4 后能匹配，另一卡不继承，重复提交不增加记录。
- 2026-12-04。同卡同时命中两组的归属断言先失败，原因是管理端按去重后的活动序号推断 Banner 所属。修正后每个 Banner 带独立的活动归属，去重活动数保留；显式重新发布全卡条件时清除旧分组。迁移 20261204064902 已应用，通过完整回滚断言。正式 Survey 的自定义维度与批次、已保存旧条件在编辑器分开显示。
- 2026-12-04。QA Chrome 实操 `node tests/dashboard/sn-audience-live.check.cjs`（从本机 QA 登录文件读取凭据）。品牌选择香蕉，预览 0 → 1，指定 SN 命中，界面发布 Campaign；Survey 界面保存同一清单条件及家庭人数映射，回读后激活。消费者打开 DTC 首页和 Earn 均看到测试项，Amazon 首页没有该 Campaign，其 Earn 接口为 404。DTC 将香蕉标已购后两项都退出。复验结束并暂停 QA 投放、移除临时清单项。SQL 另验无证据的反向筛选、重填幂等与活动从分组改发全卡。
- 2026-12-04。QA Chrome `sn-audience-paint.check.cjs` 测有值的已保存条件，从无预存业务结果的直接导航及页内点击到真实字段绘制（毫秒，直达／切换）。1024×768：Campaign 841／53，Survey 452／359。1440×900：682／48，868／372。1920×1080：752／51，367／363。1050×900、页面缩放 125%：734／52，429／725。全页未出现横向溢出。
- 2026-12-04。受众、现网 Campaign／Survey、消费者与设置引导的定向 Vitest 20 个文件 97 项通过；`npm run typecheck` 与 `git diff --check` 通过。全量 `npm test -- --reporter=dot` 在允许本机回环网络下 833 项通过、3 项失败：开发环境 API key、旧 Campaign 保存函数名断言、Reorder 旧版答卷完成态。这三个失败所指实现及测试均未在本轮修改。

## 2026-12-04 · Product catalog 移除 Purchase URL 列

- 用户要求删除 DTC Product catalog 中显示 Missing 的 Purchase URL 列。核对 D19 商品目录与深链接约定，开发清单及本版范围登记移除列表表头和单元格，详情字段与消费者购买目标沿用原配置。
- 红测。4180 Chromium 受控目录包含一条已有购买链接和一条缺链接的商品。列表期望六列，实际仍读到第七列 Purchase URL，按预期失败。
- 实现。 `resources.js` 一并移除 DTC 商品列表采购地址的表头、状态单元格与示例字段提示。保留详情字段、同步、搜索及 Amazon 目录。更新旧原型预期的表头和列数。
- 验收。4180 Chrome 实际品牌账号有一条正式商品，809／1280／1920 px 及 1150 px／150% 四组直达 390–959 ms、侧栏进入 314–831 ms。均验证六列、搜索及无整页横向溢出。定向受控用例验证有链接和无链接，以及详情中的原链接。目录 API 4 项、类型、JS 语法和差异检查通过。旧 `resources.check.cjs` 的独立 Node 模拟缺浏览器环境，本轮以 4180 Chromium 专项和真实账号验收。

## 2026-12-04 · Brand Hub 列表分页盘点与设计

- 需求。确认 Product catalog 和正式 Brand Hub 各列表的当前分页行为，为缺分页或仅在已加载记录中翻页的入口补充规格。沿用上条 D19 的商品列、详情和购买跳转约定。
- 盘点与规格。DTC／Amazon 商品目录一次展示接口返回行。Amazon Community 每次追加 6 条，正式社区接口在两渠道最多返回 100 条。按列表记录现状、默认条数、完整范围搜索、翻页和首屏字段。产品和缺少分页的业务表默认 25 条／页，已有低页数及券码游标沿用，各清单已链接 [分页规格](specs/2026-12-04-brand-hub-list-pagination.md)。
- 实操与验证。4180 Chrome 1280 px 使用受控数据，DTC 与 Amazon 商品均一次显示 31 条且可搜最后一条。箱列表一次显示 22 条，批次内磁卡 12＋5 条，订单 3→2→3，问卷 8→2 并能搜索后回到第一页，社区 DTC 一次 14 条，Amazon 6→12→14。21 项定向测试和类型检查通过。新分页及真实数据性能验收待开发。

## 2026-12-04 · Shopify 商品库每日同步

- 用户确认正式 DTC 目录每天同步一次，Draft 移出，恢复 Active 后重新加入，仅实际变更时 Products 顶部显示新增、更新及移出数量。核对 F07、手动选择导入、D19 目录及 Setup Checklist 恢复。开发清单及本版范围已登记。
- 红测。Vitest 找不到每日同步入口。4180 受控浏览器在目录接口提供有效的三项计数后仍找不到顶部提醒，两项均按预期失败。

## 2026-12-04 · 主列表移除重复标题与统一底部条数

- 用户确认移除 Products 的 Product catalog 整行，并统一其他主列表。已查阅 D19 的 Product catalog 列管理和列表分页规格。开发清单与本版范围已登记，复用原搜索、操作、详情、列与数据。
- 红测。4180 Chrome 的受控目录、Survey 和 Coupons 在期望整个重复标题区域消失时，均仍读到该区域。定位 Amazon 原包裹层后单项复跑，亦按预期失败。
- 实现。Hub 提供共用列表页脚，短表也有结果数量。Products、Survey、Coupons 和 Segment coupons 移除重复主列表标题，其他主列表及社区卡片流统一把数量放底部。Orders、Cards 和 Survey 沿用原页大小，新增分页以当前接口返回的数据为工作集。订单箱列表支持选中多页批次，并可从 SN 查询跳到其他页。新增用例先复现 Order Batches 重复标题，再验证此流程。
- 验收。4180 已登录 MOSH QA 实际核对 Products 仅有页头标题、商品 7→1→7 条、底部计数与首条名称直达／侧栏约 834／440 ms。Chrome 列表专项 11 项、正式商品和 Amazon 优惠操作回归 2 项、定向 Vitest 22 项、类型与脚本检查通过。受控窗口及各字段计时记入开发清单。
- 旧原型专项另有 7 个失败项，使用 HEAD 的旧页面资源和旧用例也复现这些用例失败。新版列表通过上面的 4180 流程验收。

- 实现。新增生产每日检查和数据库店铺租约，复用 Shopify token 续期与分页，明确查询 Active／Draft。按同品牌和有效店铺在事务中保存目录与三项计数，恢复沿用原商品 ID，保留品牌手工字段。Products 首屏独立读商品，目录呈现后再读顶部提醒。Amazon 路径保持现有接口。
- 实验。首次将提醒与商品同步等候，4180 真账号两次超过一秒。拆分为独立提醒读取后，真实商品名在 809／1280／1920 px 和 1150 px／150% 的直达为 909／441／383／396 ms，侧栏为 814／831／930／362 ms，搜索和窄窗均通过。含迟到提醒、三项计数、刷新和无变化的 4180 受控浏览器专项通过。
- 命令。29 项目录、同步、授权定向 Vitest，类型检查、脚本语法与差异检查通过。隔离 PostgreSQL 验证每日幂等、租约、失效重试、Draft、恢复、品牌隔离、失败回滚、覆盖保护与权限。Shopify 2026-10 校验通过，现有 featuredImage 有弃用提示。共享库迁移与正式任务尚未发布。

## 2026-12-04 · Active 状态徽标统一绿色

- 用户在 809 px DTC Products 批注，将所有 Active 状态标签用绿色底色。核对 DS01 及其他页面的成功色，开发清单和本版范围登记复用共用徽标颜色。
- 红测。4180 Chromium 用 `active` 与 `Active` 两条目录记录核对计算后的背景色，实际两条都是灰色，和预期绿色不同。
- 实现。`hub.js` 的共用状态徽标将 Active（忽略大小写和首尾空格）映射到已有绿色样式，保留显示文字和其他状态原有配色。
- 验证。4180 已登录 MOSH QA，DTC 商品列表 7 个 Active 标签均为 `rgb(233, 242, 233)`。从重载／Account 侧栏切入到首条商品状态可见分别为 809 px 407／406 ms、1280 px 484／718 ms、1920 px 486／514 ms。1280 和 1920 px 首轮改尺寸后重载测到 1019／1610 ms，复测在一秒内。`resource-live-navigation.check.cjs` 的 DTC Product catalog 定向用例、`node --check` 和 `git diff --check` 通过。

## 2026-12-04 · 正式 DTC Coupons 移除 Excel 菜单入口

- 用户批注删除 Import coupons 的 Excel 选项。核对 D13 原型、D23 正式入口和现有导入路由，登记正式 DTC 的可见来源为 Shopify、Toki，已有书签和记录继续可用。
- 红测。4180 Chrome 在 809 px 展开正式 DTC 导入菜单，读取 Shopify、Excel、Toki，按预期与仅有 Shopify、Toki 的断言不符。
- 实现。`coupon-parity.js` 的正式菜单和来源选择页共用可见来源列表。Excel 书签、已有券记录及原型入口仍可访问。
- 验证。4180 已登录 MOSH QA 核对菜单只有 Shopify 和 Toki，均实点进入。1280 px 首条实际券名直达／侧栏约 611／86 ms。809 px 定向浏览器覆盖两个可见入口和旧 Excel 上传控件，连同券清单、Amazon 导入共 3 项浏览器检查通过。Coupons 定向 Vitest 5 项、类型、脚本语法和差异检查通过。

## 2026-12-04 · Shopify 券导入页按钮布局对齐视觉规范

- 用户要求按视觉规范调整正式 Import from Shopify 的按钮样式及位置，并认可当前流程。核对 D13、D23、DS01、页头返回规范和表单模板。在 4180 已登录页面看到 Refresh、Confirm、Shopify integration 紧邻在候选列表内，Cancel 位于页头右侧。开发清单与本版范围已登记。
- 红测。809 px Chromium 断言返回入口和主标题同组，旧页实际匹配 0 个书写为 Back to Coupons 的返回控件，按预期失败。
- 实现。`coupon-parity.js` 和 `coupon-parity.css` 按 UI/UX Pro Max 核对表单动作层级，复用 Hub 表面、按钮状态和间距。刷新和集成入口归页头，返回图标左置，取消和确认归列表下方。确认请求沿用原负载，显示共享忙碌状态。
- 验证。4180 已登录 MOSH QA 在 1280 px 查看实际候选、禁用确认、标题返回及菜单切入。首条券名直达约 705 ms、菜单切入约 844 ms。受控 Chrome 3 项通过，覆盖 809／1280／1920 px、1150 px／150%、键盘勾选、刷新和确认仅送出选中券。5 项 Coupons Vitest、类型、脚本语法和差异检查通过。

## 2026-12-04 · 选择途径时复用 Integrations 图标

- 用户从 Coupons 批注要求在 Shopify、Toki 选项前显示集成卡片的图标，并同步到其他服务途径入口。核对 D13／D23 导入来源、F13 集成卡片和 DS01 图标规范。开发清单与本版范围已登记。
- 红测。4180 Chrome 在 809 px 读取 Shopify 集成卡片图标后，导入菜单中的 Shopify 选项实际匹配 0 个共享图标，按预期失败。
- 实现。Integrations、Coupons 和共享按钮由同一图标入口提供 Shopify、Toki、Klaviyo 和 Amazon 图稿。覆盖导入菜单与来源页、Amazon 导入、Membership、Points、Segment coupons 和 Setup 的相关入口。图标隐藏辅助语义并保留前导位置，渠道、服务路由和选择行为沿用原规则。
- 验证。4180 已登录 MOSH QA 实点 Shopify、Toki 和 Integrations。受控浏览器 16 项列表及来源、2 项 Setup、1 项 Amazon 流程通过，覆盖桌面及缩放、Logo 一致性和键盘跳转。Coupons Vitest 5 项、类型、脚本语法及差异检查通过。真实券库存与集成状态的耗时达标，Shopify 候选券加载超时的实测值已写入开发清单。

## 2026-12-04 · Toki 导入页复用 Loyalty API key 卡片

- 用户指定 Integrations 的 Loyalty API key 卡片，未连接时在 Import from Toki 原地输入并绑定。核对 D13、F09/F10 来源锁与同店规则，开发清单和本版范围已登记。
- 红测。4180 Chrome 使用未连接的 DTC 账号响应，Import from Toki 等待卡片内密码输入框超时，按预期失败。
- 实现。`coupon-parity.js` 和 `insights.js` 复用 `settings-native.js` 的 Loyalty API key 卡片及现有绑定行为。绑定成功后导入页原地切换为已连接入口。只读账号沿用公开集成状态读取，无密钥编辑控件。
- 首屏优化。4180 连接状态从菜单切入曾测得约 1836 ms。`first-resource-read.js` 预取当前配置权限范围内的连接状态。`toki-activate.test.ts` 先复现 GET 执行全量会员前提，`admin-connections.ts` 再改为 GET 读取当前品牌的持久连接状态，POST 保留原验证路径。
- 验证。4180 已登录 MOSH QA 在 1280 px 复测，导入页直达／菜单约 746／369 ms，设置页直达／卡片入口约 388／682 ms，均看到已保存的未连接状态和可用输入框。三项定向浏览器检查和六条设置页路径通过，覆盖客户权限、空密钥、拒绝、成功、刷新、重试、Amazon 边界及桌面缩放。真实账号验证未连接，绑定通过受控数据验收。11 项 Vitest、类型和差异检查通过。
- 验证命令。`node --test --test-name-pattern='Toki coupon import|shared Toki connection card|formal DTC Coupons offers' docs/design/brand-hub-v1.1/list-presentation.check.cjs`，`HUB_LIVE_ORIGIN=http://127.0.0.1:4180 node docs/design/brand-hub-v1.1/settings-native.check.cjs`，`npm test -- tests/dashboard/toki-activate.test.ts tests/dashboard/toki-health.test.ts tests/dashboard/admin-coupons.test.ts tests/dashboard/connection-write-permission.test.ts`，`npm run typecheck` 和 `git diff --check`。

## 2026-12-04 · Shopify 优惠券导入候选表格

- 用户要求把候选优惠券改成与 Coupons 一致的可勾选表格，显示关键属性。核对 D13、DS01 和同日按钮布局记录，开发清单与本版范围已登记。保留按钮位置、导入范围及已导入不可重复选择的规则。
- 红测。4180 受控 Chrome 等待 Shopify discounts 表格超时。`live-coupons.test.ts` 复现 GET 缺少折扣类型、值和币种。
- 实现。`coupon-parity.js` 和 `coupon-parity.css` 使用 Coupons 的表格、徽标和分页样式。候选接口返回已有折扣字段，搜索和翻页保留勾选，确认请求仍仅发送所选 ID。`first-resource-read.js` 预取首次候选，GET 并行读取当前品牌的来源限制及候选。
- 验证。4180 MOSH QA 实测 1280 px 的真实折扣 `USD 2.00 off` 直达复测／菜单约 469／441 ms，服务重载后首次直达约 1139 ms。按编号过滤命中 `10% off`。实点刷新显示当前 Shopify 授权不完整，重试恢复两条已导入候选。五项受控浏览器检查通过，覆盖刷新、仅提交所选 ID、跨页搜索、只读和重试。10 项 Vitest、类型、脚本语法及差异检查通过。
- 验证命令。`node --test --test-name-pattern='Shopify coupon import uses|Shopify import actions fit|Shopify import table exposes|formal DTC Coupons offers|import sources reuse' docs/design/brand-hub-v1.1/list-presentation.check.cjs`，`npm test -- tests/dashboard/live-coupons.test.ts tests/dashboard/admin-coupons.test.ts`，`npm run typecheck` 和 `git diff --check`。

## 2026-12-04 · Shopify 导入页按绑定显示动作

- 用户批注要求已绑定时隐藏 Shopify integration，并把 Refresh from Shopify 改为 Sync coupons。替代同日“Shopify 券导入页按钮布局对齐视觉规范”中固定展示设置入口和同步按钮旧名称的决定。开发清单和本版范围已登记。
- 红测。4180 受控 Chrome 在已绑定场景仍匹配到 1 个 Shopify integration 链接。候选接口测试复现响应缺少绑定标志。
- 实现。`admin-coupons-live.ts` 复用正式 Coupons 的同品牌 Shopify 配置查询，并行返回候选和绑定标志。`coupon-parity.js` 按绑定和配置权限显示页头操作，改用 Sync coupons 文案。
- 验证。4180 MOSH QA 在 1280 px 实测直达／菜单约 496／471 ms，实点 Sync coupons 触发原授权错误，重试后恢复已保存候选。已绑定时页头没有 Shopify integration。五项受控浏览器检查、10 项 Vitest、类型和脚本语法及差异检查通过。
- 验证命令。`node --test --test-name-pattern='Shopify coupon import uses|unbound Shopify shop|Shopify import actions fit|Shopify import table exposes|formal DTC Coupons offers' docs/design/brand-hub-v1.1/list-presentation.check.cjs`，`npm test -- tests/dashboard/live-coupons.test.ts tests/dashboard/admin-coupons.test.ts`，`npm run typecheck` 和 `git diff --check`。

## 2026-12-04 · Coupons 表格来源图标

- 用户批注要求 Coupons 表格 Source 单元格显示 Shopify 和 Toki 图标。核对同日“选择途径时复用 Integrations 图标”记录，沿用同组图稿。开发清单与本版范围已登记。
- 红测。4180 受控 Chrome 在 Shopify 来源单元格找到 0 个 Shopify 图标。
- 实现。`coupon-parity.js` 共用来源名称和现有服务商图稿，应用到 Coupons 来源列和 Toki 兑换目录。`coupon-parity.css` 让图标与文字同排。
- 验证。4180 MOSH QA 在 1280 px 核对真实 Shopify 券、搜索、直达及侧栏切入，首条来源直达／切入约 426／54 ms。四项受控浏览器检查通过，包含 Toki 兑换目录、Excel 历史来源、图稿一致性和桌面缩放。10 项 Vitest、类型、脚本语法及差异检查通过。
- 验证命令。`node --test --test-name-pattern='Coupons source cells display|import sources reuse|Coupons and Segment coupons|formal DTC Coupons offers' docs/design/brand-hub-v1.1/list-presentation.check.cjs`，`npm test -- tests/dashboard/live-coupons.test.ts tests/dashboard/admin-coupons.test.ts`，`npm run typecheck` 和 `git diff --check`。

## 2026-12-04 · 全站服务商图标与名称

- 用户将 Shopify、Toki、Klaviyo、Recharge 的图标和名称扩展至整个品牌后台。核对同日选择途径及 Coupons 来源图标两项，开发清单与本版范围已登记。沿用各服务授权、数据和现有入口。
- 范围检查。旧后台入口在正式服务重定向到 Brand Hub，构建仅保留登录 React 页面。保留单独的 Shopify 授权确认页。浏览器红测复现集成卡片的图标和名称未同组、详情及导入标题尚未使用共享标识。
- 实现。共用文字和图标渲染，扩展到集成标题、表单、导入、来源列、设置状态、积分和受众等入口。Recharge 使用官方图稿，Klaviyo 复用项目 Logo 的旗标。安全转义、控件名称和原路由继续沿用。
- 验证。4180 MOSH QA 实际加载四家图标，实点 Toki 设置、侧栏 Integrations、Setup 和 Coupons。受控 Chrome 覆盖四家图标一致性、列表、菜单、设置及桌面缩放。真实字段耗时见开发清单，Setup 的侧栏切入高于一秒。7 项列表浏览器检查、6 条设置页路径、70 项 Vitest、类型和差异检查通过。
- 验证命令。`node --test --test-name-pattern='Brand Hub service labels show|Coupons source cells display|import sources reuse|Membership, Points and Segment|formal DTC Coupons offers|Shopify import actions fit|unbound Shopify' docs/design/brand-hub-v1.1/list-presentation.check.cjs`，`HUB_LIVE_ORIGIN=http://127.0.0.1:4180 node docs/design/brand-hub-v1.1/settings-native.check.cjs`，`npm test -- tests/dashboard/live-coupons.test.ts tests/dashboard/setup-status.test.ts tests/dashboard/setup-status-api.test.ts tests/dashboard/brand-workspace-entry.test.ts tests/shopify/public-install.test.ts`，`npm run typecheck` 和 `git diff --check`。

## 2026-12-04 · 全站状态标签规范

- 用户以 Already imported 为例，要求用 UI/UX Pro Max 建立并应用全站状态标签规范。核对 DS01 的 Active 使用绿色和 Shopify 导入表决定。开发清单与本版范围已登记。UI/UX Pro Max 核对了清晰的文字状态、普通文字对比度和窄窗表格处理。沿用 Brand Hub 发布的语义色与现有业务状态。
- 红测。4180 受控浏览器复现 Already imported 是纯文字，商品状态未按同一语义标记颜色。五组色板及跨页断言按预期失败。
- 实现。`Hub.badge` 将常用状态统一映射到五组语义色，保留可读文案和旧色名兼容。Shopify 导入、订单履约及支付、集成授权、会员、Setup、积分、菜谱和原有共用徽标使用同一形态。设计系统 02／07／08 同步记录配色、规格及使用边界。
- 验证。4180 MOSH QA 实走 Shopify 导入、Products、Integrations 和 Setup，真实字段耗时写入开发清单。全量列表浏览器 23 项、集成操作 3 项、Setup 定向 3 项、六条设置路径和 21 项 Vitest 通过。五组状态色的实际文字对比度均至少 4.5:1。集成操作测试补齐受控页面入口，保持原断言。订单详情 6 项通过，历史发票 PDF 缺订单编号在本次改动前的版本即可复现。类型、脚本语法及差异检查通过。
- 验证命令。`node --test docs/design/brand-hub-v1.1/list-presentation.check.cjs`，`node --test docs/design/brand-hub-v1.1/integration-cta.check.cjs`，`node --test --test-name-pattern='Brand Hub Setup displays|saved checklist status paints|DTC Integrations keeps' docs/design/brand-hub-v1.1/setup-checklist.check.cjs`，`HUB_LIVE_ORIGIN=http://127.0.0.1:4180 node docs/design/brand-hub-v1.1/settings-native.check.cjs`，`node --test docs/design/brand-hub-v1.1/order-record.check.cjs`，`npm test -- tests/dashboard/live-coupons.test.ts tests/dashboard/admin-coupons.test.ts tests/dashboard/setup-status.test.ts tests/dashboard/setup-status-api.test.ts`，`npm run typecheck` 和 `git diff --check`。

## 2026-12-04 · Shopify 优惠券属性与只读清单

- 用户确认将正式 DTC Shopify Coupons 列表改为 Code、Type、Details、Source、Unlock conditions，并移除详情编辑。开发清单 D13 及本版范围已登记。新决定取代原列表券属性、详情编辑及码池更改入口，导入选择及 Points 门槛配置继续用各自流程。
- 红测。定向 Vitest 复现 Shopify 快照及确认导入缺少展示字段，并复现管理员旧保存请求仍返回 200。初次浏览器运行未进入已登录的目标视图，改用 4180 上受控应用壳补测。
- 用户在 4180 批注要求去掉整个只读详情抽屉。此决定取代前述保留只读详情的做法，所有内容在五列表格内展示。追加排查 MOSH QA 旧券 Code 显示 `—` 的数据来源。
- 红测。真实旧样式基线未通过五列表头。用户批注后的浏览器测试又复现行和箭头两个详情触发器。Vitest 复现已有 Shopify 兑换码的旧券仍显示空值。
- 调研。4180 当前 QA 品牌第一个正式折扣有一条带 `shopify_redeem_code_id` 的历史码，第二个无本地码。当前绑定无法自动续签，直接通过现有 Shopify 服务刷新返回需重新授权。
- 实现。Shopify GraphQL 读取真实 Code、Type、Details。确认导入用数据库事务保存品牌目录和服务端专用展示记录。历史已同步的真实码直接回读。正式 DTC Coupons 只保留五列和筛选，移除行详情、箭头及券记录写入路由。表、权限和字段写入链路在 `hommio-schema.md` 登记。
- 实测。4180 MOSH QA 的五条券中四条显示实际存储的兑换码。点击表格不打开抽屉，`SHARED2` 仍需同店授权。Coupons 和 Shopify 导入候选的真实字段直达及切换耗时已写入开发清单。隔离 PostgreSQL 验证私有表权限、同品牌原子导入、错误回滚和重复导入。
- 验证。33 项定向 Vitest、8 项 Chromium、类型检查、脚本语法和 git diff 检查通过。Shopify Admin 2026-10 的两条 GraphQL 查询通过模式验证，保留现有查询和国家字段的弃用提示。4180 所连数据库已登记 `20261204063000`，读回服务端权限和限权结果，空导入返回 0。MOSH QA 的旧授权所属 Shopify App 与当前应用不一致，未进行依赖重新授权的真实新券导入。

## 2026-12-04 · Shopify 导入三列与全选

- 用户要求导入候选的业务列只保留 Code、Type、Details，支持行勾选和表头全选。D13 及本版范围已登记，取代同日 Shopify 导入候选表格的扩展列决定。已导入禁用、搜索、翻页、所选 ID 提交沿用原规则。
- 红测。4180 受控 Chromium 复现旧表头含 Coupon、Discount reference 等列，表头缺少全选框。
- 实现。`coupon-parity.js` 和 `coupon-parity.css` 将业务列收为三列，表头选择框按当前筛选结果跨页选择。提交沿用原接口和每次一百条上限，已确认批次成功后标记对应行，保留失败批次的勾选。没有改变接口或库表。
- 验证。7 项定向 Chromium、`npm run typecheck`、脚本语法和 `git diff --check` 通过。4180 已登录 MOSH QA 核对三个表头和两条已导入券禁用。受控页面实点单选、全选、清空、分页、搜索、确认及批次重试。真实首条 Shopify Code 直达和从菜单进入的耗时记录在开发清单。

## 2026-12-04 · Resources 导航将 Coupons 放到 Products 下方

- 根据 Shopify 导入页侧栏批注补充 D10 和本版范围。沿用 D10 的 Coupons 命名和路由，只移动 Resources 中的入口顺序。
- 红测。4180 Chromium 复现 Products 下方仍是 Quikr。
- 实现与验收。`hub.js` 中移动共用 Resources 导航项。4180 MOSH QA 实点 Products 和 Coupons，顺序、高亮及首条实际 Code 正常。两项定向 Chromium、`npm run typecheck`、`node --check docs/design/brand-hub-v1.1/hub.js` 和 `git diff --check` 通过。实际首屏耗时见开发清单。

## 2026-12-04 · Coupons 移除重复来源提示

- 用户批注要求移除正式 Shopify 券表上方的 Current source。D13 与本版范围已登记，沿用 Source 列和既有来源图标决定。
- 红测。4180 受控 Chromium 在含 Source 列的 Shopify 券表中仍找到一处 Current source 提示。
- 实现与验证。`coupon-parity.js` 省去正式 DTC Shopify 表的重复来源提示。三项定向 Chromium、脚本语法与差异检查通过。4180 MOSH QA 实测保留首行来源，顶部提示消失。直达与侧栏耗时见开发清单。

## 2026-12-04 · Resources 导航分隔线

- 用户要求在目录资源和品牌配置之间加分隔线。补充 D10 和本版范围，沿用 Products、Coupons 相邻及两渠道共用导航的决定。
- 红测。4180 受控 Chromium 找不到 Resources 中的分隔线。
- 实现与验证。`hub.js` 在 Coupons 后输出分隔线，由 `hub.css` 统一描边和间距。4180 实测分隔线位置及两侧链接跳转，两项 Chromium、脚本语法和差异检查通过。

## 2026-12-04 · Points 获取与兑换标签页

- 四条页面批注已登记至开发清单和本版范围。取代正式 Points 页面三个区块及兑换列表扩展列的布局，沿用 2026-12-03 的只读权限、草稿和统一发布决定。
- 红测。4180 受控 Chromium 复现正式页面仍显示 Points Program，新的标签导航断言失败。
- 实现。`points.js`、`points.css` 用共用标签样式切换正式获取与兑换规则。分值单元格内保留可写 Edit，Toki 连接入口随获取规则显示，既有发布请求继续使用同一份草稿。
- 验证。三项定向 Chromium、`npm run typecheck`、脚本语法和差异检查通过。4180 MOSH QA 实点标签、25 → 30 草稿、审核并撤销，三个表头正确。真实字段计时、各宽度和发布覆盖见开发清单。

## 2026-12-04 · Quikr 表格圆角与 Products 对齐

- 页面批注要求遵循全局表格圆角。开发清单和本版范围登记 DS01。现行 Quikr 把 `.panel` 和 `.table-scroll` 放在同一元素上，滚动容器的继承规则覆盖了表格外框圆角。
- 红测。4180 受控 Chromium 复现 Quikr 外框和滚动容器四角均为 0 px，Products 对应四角均为 12 px。
- 实现与验收。`quikr-destinations.js` 复用 Products 的外框和滚动容器结构，设计系统组件库登记共用圆角规则。4180 实测 Products 与 Quikr 四角均为 12 px，查件地址正常读回。四项 Chromium、脚本语法与差异检查通过。

## 2026-12-04 · Shopify 券同步的授权恢复

- 按 Sync coupons 批注登记 D13／F06 和本版范围。4180 复现候选表消失以及 Try again 只取回旧候选。核实 MOSH QA 的 Shopify 授权所属应用与 4180 当前应用不同，当前配置的 OAuth 回调也指向另一站点。恢复入口必须按同店、同工作区回调处理。

## 2026-12-04 · 正式 DTC Community 三步流程

- 需求与规格。用户要求三个页面按照业务顺序通过 Next 前进。核对 2026-12-03「正式 V1.1 使用新版 Community」与「Community Discovery 规则、正式内容与采集交接」。当日开发清单和本版范围登记三步、地址限制与返回，替代正式 DTC 三个平级入口。复用现有正式采集状态和可见内容，保留 Amazon 工作区与独立原型。
- 红测。4180 上运行 `node --test --test-name-pattern='advances only in sequence' docs/design/brand-hub-v1.1/community-steps.check.cjs`，已保存的 MOSH 关键词绘制后仍找到一组平级 Community workspaces 导航，按预期失败。
- 实现与实操。`community.js`、`community.css`、`resources.js` 按正式 DTC 采集、已入库内容与当前会话限定动线。4180 MOSH QA 已确认队列仍为排队、Next 禁用、直达 Library／Preview 回到 Discovery。已保存 Mosh 关键词从真实冷直达／Resources 侧栏可见约 462／705 ms。
- 补充批注。用户要求实时展示三个步骤分别是什么。规格补充有编号的三步名称、当前步骤高亮及 Next／Back 行为。在同一规则发起新采集时清除本标签页的旧预览进度。
- 补充红测与实现。受控浏览器先确认页首没有具名步骤，再加入只读顺序列表，当前步骤以 aria-current 标记并高亮。最终实际页面看到 1 Discovery、2 Content Library、3 Consumer Preview。三项新 Chromium 回归通过，覆盖四组桌面与缩放尺寸，计时见开发清单。
- 完成验证。旧正式工作区浏览器测试先在匿名上下文被当前登录保护重定向。补齐签入页面、渠道 Cookie 与新动线前置，保留真实匿名重定向用例。正式工作区四项、分步流程三项 Chromium 回归、四个相关测试文件共 17 项、类型检查、脚本语法和差异检查通过。真实 MOSH QA 仍等待采集回传，完成到预览的验证使用受控帖子。

- Shopify 券同步红测。`list-presentation.check.cjs` 在模拟 503 后确认候选行消失。`catalog-oauth.test.ts` 确认从不匹配的工作区也会返回授权地址。两项按预期失败后开始实现。
- Shopify 券同步实现。`admin-token.ts`、`shopify.client.ts` 和 `sync-campaigns-from-shopify.ts` 区分失效授权与临时故障。`admin-coupons-live.ts` 与 `shopify-oauth.ts` 校验同一品牌、店铺和回调，成功后只允许当前品牌执行一次自动同步。`coupon-parity.js` 与 `settings-native.js` 保留候选及选择，按原因显示恢复入口。
- Shopify 券同步验收。4180 MOSH QA 实际点击后保留两条候选，显示当前工作区还不能续授权，移除通用 Try again。首个已保存 Code 直达／菜单切换约 518／586 ms。`npm test -- tests/shopify/catalog-oauth.test.ts tests/shopify/public-install.test.ts tests/shopify/discount-sync-rules.test.ts tests/dashboard/live-coupons.test.ts` 49 项通过，`node --test --test-name-pattern='Shopify import' docs/design/brand-hub-v1.1/list-presentation.check.cjs` 3 项通过，`npm run typecheck` 与 `git diff --check` 通过。真实重新授权与实时刷新待配置兼容应用和回调。

## 2026-12-04 · Shopify 导入状态列和筛选

- 按当前页面批注补充 D13 和本版范围，覆盖同日「Shopify 导入三列与全选」仅显示三列的决定。状态用现有候选接口的 `imported`，支持搜索与状态同时筛选，已导入禁用勾选。
- 红测。`list-presentation.check.cjs` 先验证新表头，旧页面缺少 Import status，按预期失败。
- 实现。`coupon-parity.js` 加入右侧状态列与搜索旁的三项筛选，复用共用状态标签、搜索与分页。已导入行禁用，部分批次完成后重新绘制状态和可选结果。`coupon-parity.css` 让筛选窄窗换行，表格滚动留在共用容器内。
- 验收。4180 MOSH QA DTC 实点三个状态，核对两条已导入、禁用及未导入空结果。首条实际导入状态直达／菜单约 489／451 ms。`node --test --test-name-pattern='Shopify (coupon import|import|select all)' docs/design/brand-hub-v1.1/list-presentation.check.cjs` 五项通过，覆盖四组桌面及缩放尺寸、筛选与搜索交集、跨页全选及部分批次。`npm test -- tests/dashboard/live-coupons.test.ts` 十项通过，`npm run typecheck`、脚本语法和 `git diff --check` 通过。

## 2026-12-04 · DTC Consumer Preview 条件与预览双栏

- 需求与规格。用户标注第 3 步要求左侧显示条件、右侧显示预览。核对当日「正式 DTC Community 三步流程」与「Community Discovery 规则、正式内容与采集交接」，开发清单和本版范围登记只读条件、消费者可见帖及桌面宽度验收。
- 红测。4180 受控浏览器从内容库进入第 3 步后，帖子已绘制，找不到显示已保存 Mosh 的 Discovery criteria 区域。
- 实现。community.js 在正式 DTC 第 3 步用已鉴权响应构建只读条件摘要，沿用原有消费者预览；community.css 用双栏配比并按实际工作区宽度回流。无新增请求。
- 验收。community-steps.check.cjs 三项、community-live-workspace.check.cjs 四项、17 项相关单测、类型检查、脚本语法和差异检查通过。809×749 px Chromium 有图页面验收左右布置；四组尺寸及缩放以两栏的实际字段计时，见开发清单。已登录 MOSH QA 仍显示排队，未修改共享任务或规则。

## 2026-12-04 · DTC Discovery 合并 Next 与启动采集

- 需求与规格。用户批注要求把 Start Discovery 作为 Next。核对同日三步流程和 2026-12-03 Discovery 采集交接，登记单主入口、自动前进、失败重试、即时识别待输入条件、已有结果直达和同条件再次采集。
- 红测。4180 内真实浏览器渲染正式工作区后，仍找到同时存在的 Start Discovery 与 Next，按预期失败。
- 实现。正式 DTC 页面用 Next 提交当前条件和决定是否直接前进。沿用原有轮询，在发起采集的浏览器历史条目记录继续意图，刷新后仍可继续，失败留在原处。保留 Save settings 和已完成结果旁的 Run again。同步更新采集交接操作。
- 实际操作。4180 MOSH QA 在 809 px 刷新真实页，只有一个 Next，排队时禁用。已保存关键词冷直达／侧栏切入约 429／380 ms。受控浏览器通过 Next 发起、排队、刷新、自动推进、重试及读取既有结果。
- 验证。正式工作区及三步流程共 7 项浏览器回归通过，新条件和离开页面后的行为另行复验通过。17 项相关测试、类型检查、脚本语法和差异检查通过。当前真实任务的完成待采集服务回传。

## 2026-12-04 · Ended 问卷禁用积分操作

- 需求与规格。按页面批注和已有 D07 终态规则，在开发清单和本版范围登记 Ended 的 Manage in Points 置灰禁用，保留已保存积分和历史详情操作。正式清单的选择入口是问卷名称，积分入口在该问卷的 Survey details 中。
- 红测。4180 受控 Chromium 从真实路由结构打开 Ended 问卷后，仍找到一个可用的 Points 链接，新增断言按预期失败。
- 实现。`resources.js` 复用详情与清单的现有状态判定。Ended 的积分入口改用共用禁用按钮，已有排期刷新到点后会自动应用。
- 实际操作。4180 MOSH QA 从 Survey 清单进入两条已结束问卷，均确认按钮禁用。已保存的每份 10 分及历史结果仍可查看。实际首题直达／清单点击约 419／111 ms。
- 验证。`node --test --test-name-pattern='Survey (disables|, Orders)|other primary lists' docs/design/brand-hub-v1.1/list-presentation.check.cjs` 两项、`node --test --test-name-pattern='read-only survey header|lifecycle uses the schedule boundaries' docs/design/brand-hub-v1.1/survey-union.check.cjs` 三项、`npm test -- tests/dashboard/live-survey.test.ts` 三项通过。类型、脚本语法和差异检查通过。

## 2026-12-04 · DTC Discovery 平台多选下拉框

- 需求与规格。用户要求用一个可多选的下拉替代平铺平台和独立标题。核对「正式 DTC Discovery 对齐独立预览」和现有采集条件，在开发清单和本版范围登记正式 DTC 控件变化及原流程验收。
- 红测。4180 受控 Chromium 已加载正式 Discovery，找不到合并的 Select platforms 按钮，多选回归按预期失败。
- 实现。`community.js` 和 `community.css` 加入正式 DTC 平台下拉，展开复用本地平台图标和原生复选框。勾选原地更新摘要及 Next，沿用当前草稿数据和既有写入入口。根据可用视口定位选项，窄窗口和缩放保留选项内部滚动。
- 实际操作。4180 MOSH QA DTC 读取实际保存的四个平台，浏览器展开六项，增选和取消两项，Escape 收起并读回原选择。未提交测试草稿。实际平台名称冷直达／侧栏切入约 377／365 ms。
- 验证。`node --test docs/design/brand-hub-v1.1/community-steps.check.cjs` 和 `node --test docs/design/brand-hub-v1.1/community-live-workspace.check.cjs` 各四项通过，覆盖四组桌面尺寸、鼠标键盘、草稿、保存回显及 Next 提交。`npm test -- tests/dashboard/live-community.test.ts` 八项通过，类型、脚本和差异检查通过。

## 2026-12-04 · Banner区配置入口与 Experience 标题

- 需求与规格。按两条页面批注，核对 F14 与 Engagement 共享导航。开发清单和本版范围登记侧栏、面包屑、清单统一改名及 Experience 单组标题栏的移除。多组据标题区分，现有字段和路由继续保留。
- 红测。4180 受控浏览器读取到清单标题 Campaigns，单组 Experience 的目的地卡仍含一个标题栏。两项断言按预期失败。
- 实现。`hub.js` 与 `magnets.js` 共用 Banner区配置 名称。`audience-builder.js` 在单组编辑时省略卡片标题栏，用现有面板和字段继续编辑。多组和只读详情仍显示组名。
- 实际操作。4180 MOSH QA 实际活动名直达／侧栏约 708／70 ms。新建流程进入 Experience，验证单组标题栏消失，选商品与券后 Review 可见。未保存或发布真实工作区测试草稿。受控页面已存样例目的地直达／切入约 48／27 ms。
- 验证。`node --test` 定向运行 `audience-builder.check.cjs`、`list-presentation.check.cjs`、`journeys.check.cjs`、`magnets-parity.check.cjs` 和 `operations.check.cjs`，八项通过。`npm run typecheck`、脚本语法和 `git diff --check` 通过。`npm test -- tests/dashboard/live-campaigns-read.test.ts tests/dashboard/audience-builder.test.ts` 八项通过，一项既有发布测试的模拟请求缺少 `headers`，在读取 Setup 请求头时报错并返回 400。相关 API 和测试未涉及此次界面修改。

## 2026-12-04 · Banner 优先级五档和首步返回

- 需求与规格。两条批注要求 Priority 从 1 至 5 选择、首步返回放左上角。核对「Campaigns Banner position 最多 #5」及 Campaign 主步骤的 Previous／Next，并在开发清单和本版范围登记历史值、写入校验及按钮位置。
- 红测。4180 受控浏览器发现新活动与旧优先级草稿仍没有 Priority 下拉。正式 API 红测确认缺少优先级的草稿请求仍会进入写入 RPC 并返回 200。
- 实现。`magnets.js` 与 `magnets.css` 使用共用下拉和页首返回。新草稿默认 3，越界历史值显示原值提示并等待明确选择，后续步骤按同一规则校验。`admin-campaigns-live.ts` 在保存与发布前验证五档优先级，沿用库字段和正式轮播排序，无数据库迁移。
- 实际操作。4180 MOSH QA 从新建选择 5，前进后返回核对值，成功从页首回清单。历史记录显示 -3 并阻止推进，未保存测试操作。已保存活动名直达／侧栏约 702／66 ms，受控已存优先级直达／步骤切换约 46／43 ms。
- 验证。`node --test --test-name-pattern='Banner (first step|legacy priority)|single-audience Experience|audiences preview all matches independently' docs/design/brand-hub-v1.1/audience-builder.check.cjs` 四项通过。用文件原型入口运行 `magnets-parity.check.cjs` 的 `campaign saves exact minute|Campaign Banner wizard walks through image and link` 两项通过。`npm test -- tests/dashboard/live-campaigns-read.test.ts tests/dashboard/audience-builder.test.ts` 十项通过，发布测试补齐正式请求的头与优先级。类型、脚本语法和差异检查通过。
- 推送前复验。合入登记卡受众的远端版本并保留原有读写分流。候选提交上定向 API 测试 10 项通过，Chrome 受控用例覆盖首次进入、步骤切换、旧优先级及单组与多组 Experience。已保存优先级直达／切换为 48／41 ms，已保存目的地为 51／31 ms。活动清单在 809 px 的样例活动名直达／侧栏切换为 483／61 ms，步骤导航和活动排序断言均通过。正式 QA 登记卡发布脚本的测试优先级改为 5，本次推送前只验证模拟写入。

## 2026-12-04 · 全局页头返回图标

- 按新建 Survey 批注，将此前 DS01「页头返回按钮左置」扩展为全局页头返回入口使用图标。沿用已有地址及可访问名称。
- 红测。Chromium 在 4180 的新建 Survey 页读取到可见文字 Survey list，按预期失败。
- 实现与复验。共享 `link`、`button` 支持图标模式，Survey、Recipes、订单、Banner、预览及其他同类导航采用左箭头，沿用原返回地址和可访问名称。4180 Chromium 键盘实点从新建 Survey 和 Recipes 回列表，检查 809／1280／1920 px 及 1150 px／150% 缩放。消费者预览样例字段直达／点击 279／98 ms；Survey API 定向 11 项及类型检查通过。旧 Recipes 和订单用例在返回操作前等待各自的列表样例字段超时，真实业务数据计时待验。

## 2026-12-04 · Step 04 Creative

- 按用户 Creative 规格，更新开发清单和本版范围。取代 2026-12-02 的 3:4 自动替换和两步 Banner 子向导。品牌仓负责 16:9 成图和当前消费者卡槽预览，沿用单图正式发布。
- 红测。Creative 服务测试验证 16:9 用户裁切与原商品像素保留，旧实现缺少支持，2 项按预期失败。
- 实现。Campaign 第 3、4、5 步分别为 Destination、Creative、Review。已确认新图统一为 1200×675。Creative 候选和已选图分别维护，重复生成或上传失败保留已选图。服务端按品牌与渠道读取商品，原图与可用现有标志合成到 AI 背景；只有确认后才入资产表，发布继续传同一个选定图片 URL。
- 验证。4180 MOSH QA 真实商品目录无预存业务结果直达约 818 ms，从 Review 切入 Creative 到已发布素材解码约 110 ms，未保存真实活动改动。4180 Chromium 受控数据的已保存商品与素材直达／步骤切换 147／104 ms，验证 809／1280／1920 px 和 1150 px／150% 缩放。覆盖生成等待与防重、失败保留旧图、确认生成图、移除、上传裁切、正式发布请求只带选定图。另通过原型 9 项和浏览器草稿 3 项。定向 Vitest 14 项、类型检查和差异检查通过。真实 AI 请求待环境配置 OpenAI 凭据，消费者独立卡槽仍按 3:4 完整容纳 16:9 图片。

## 2026-12-04 · Creative 合并商品选择

- 五条批注要求移除旧 Destination 表单并考虑合并。用一个商品同时决定跳转和 AI 输入，合并后少一次导航和一次选择。规格登记在 F14 和本版范围。
- 复核用户补充，删除原第 3 步，而不是把第 3 步的旧表单搬到 Creative。四步浏览器断言针对旧五步实现先失败。
- 实现和验收。移除独立 Destination 与四个旧字段，旧链接打开第三步 Creative。切换生成或上传继续使用同一个当前渠道商品，多组草稿保存相同商品，正式发布请求使用同一 productId。4180 在 Peanut Butter Cup 真实活动核对旧书签、已选商品与切换上传，未写入活动。真实商品从页内进入 828 ms，受控非空商品直达／切换 66／32 ms。Creative／受众浏览器 4 项、原型 9 项、定向 Vitest 13 项和类型检查通过。

## 2026-12-04 · Creative 先选商品再制作图片

- 按用户补充，选定商品后再显示生成或上传入口，沿用同一 Creative 步骤。
- 红测。4180 打开已有图片但尚未选商品的草稿，生成按钮仍被渲染，浏览器断言按预期失败。
- 实现和验证。商品未选时隐藏制作操作，选定后出现生成与上传。4180 Chromium 验证首次进入、选商品、切换上传和发布仍使用同一商品。受控商品直达／切换 101／31 ms，受众单组、向导导航及类型检查通过。

## 2026-12-04 · Creative 商品选择区左置

- 按批注在 Creative 内添加「选择要展示的商品」标题并左置选择区，延续上次的四步向导。
- 红测。浏览器在商品下拉出现后找不到指定标题，按预期失败。
- 实现及验收。先渲染带标题的商品与制图区，随后渲染预览。4180 Chromium 验证 1280／1920 px 左右布局、809 px 上下布局及 1150 px／150% 缩放，生成、上传和商品保存两项定向用例通过。受控已保存商品直达／切换为 62／31 ms，差异检查通过。

## 2026-12-04 · Banner 图片预览标题

- 按批注添加英文标题 Banner Image Preview，与商品选择标题使用同级样式。
- 红测。预览区缺少 Banner Image Preview 标题，浏览器按预期失败。
- 完成。独立预览标题替代空态的 Consumer preview 标签，裁切、候选和已选提示继续显示。4180 Chromium 受控素材直达／步骤切换为 165／28 ms，预览区域、图片操作及差异检查通过。

## 2026-12-04 · Creative 移除生成模式切换

- 按批注删除 Generate with AI 按钮。保留 Generate Banner 和 Upload Image 两个直接动作。
- 红测。选定商品后仍存在 Generate with AI，浏览器断言失败。
- 实现。移除模式状态，选中商品后生成按钮和文件选择器同时可用。4180 Chromium 验证生成、重试、直接打开文件选择器、确认与发布，受控商品直达／切换 182／33 ms。Creative／受众 3 项、导航 1 项与原型 8 项通过。390 px 的旧预览原型要求整张图片首屏可见，当前较窄尺寸需要滚动。脚本及差异检查通过。

## 2026-12-04 · Campaign Review 汇总前三步

- 依据 UI UX Pro Max 的视觉层级、响应式布局和图片缩放规范，复用现有面板、文字及间距，左侧展示基础与受众信息，右侧展示商品和确认图片。
- 红测。原 Review 没有统一汇总区域，浏览器断言按预期失败。

## 2026-12-04 · Engagement 统一消费者预览

- 需求。品牌运营在 Engagement → Preview 左侧选择 Audience，右侧沿用 Live preview 手机框查看该人群的内容。用户要求本轮先给开发方案。
- 盘点。`consumer-preview.js` 的公开面板有 5 处调用，涉及 Brand identity、Recipes 和 Campaign／Batch 原型分支。当前 4180 的 Campaign 实卡核对由 `magnets.js` 单独渲染。另核对 D02、D21、F03、F14 及 Community 的独立流程。方案已记入开发清单和本版范围，待确认旧入口迁移及代表卡口径，尚未做运行时验收。
- 实现。Review 统一为 Basic information、Audience summary、Creative。合并受众计数与分组条件，紧凑显示确认图，商品目标及已配问卷奖励集中在 Creative。原实卡预览留在汇总后。
- 验收。4180 MOSH QA Peanut Butter Cup 已保存商品直达／步骤切换约 863／410 ms，核对历史优先级、时间、正式受众及图片。受控草稿所选商品在 809／1440／1920 px 和 1150 px／150% 下，直达 40–47 ms、切换 30–33 ms。浏览器草稿及正式 6 项、原型 4 项、Vitest 10 项、类型和差异检查通过。

## 2026-12-04 · Review 页头放 Save draft 和 Publish

- 按页面批注调整两项操作的布局。延续 F14 的浏览器样例隔离决定，禁止样例受众进入正式发布。
- 红测。Review 页头只有 Save draft，浏览器断言按预期失败。
- 实现与验收。可编辑 Review 页头显示次按钮 Save draft 和主按钮 Publish，页尾 Previous 左置。浏览器样例可保存草稿且禁用正式发布。正式发布保留确认、错误重试及 Setup 回跳，沿用未改动的服务端草稿，包括历史活动页目标。4180 受控商品直达／切换 230／33 ms；草稿与正式浏览器 2 项、Setup 2 项、原型 4 项及 Vitest 10 项通过。
- 推送前复验。合入远端正式登记卡受众后，确认商品应用到各受众组，Review 继续显示确认图。窄窗口回归先捕获图片溢出，复用共享圆角并约束图片宽度后通过。4180 Chromium 的返回图标、Creative、Review 与受众共 6 项通过。受控已保存商品直达／步骤切换为 48–124／31–43 ms，受控 Review 直达为 45–49 ms、切换为 36–43 ms。Vitest 的 Banner、受众与列表读取共 14 项通过。发布已通过受控浏览器请求验证，真实消费者发布待验。

## 2026-12-04 · EC2 完整发布与商家独立 Shopify 测试

- 第三个工作区的 Shopify 签名启动红测先复现 HTTP 401。`src/lib/shopify-oauth-app.ts` 和 `src/api/shopify-public-install.ts` 支持品牌 828 和 `hommio-merchant-qa.myshopify.com` 的独立配对，复用送审应用的商品和优惠券只读权限。签名入口覆盖未知店、跨店和重复配置。未增加或调整业务库表。
- `npm test -- tests/shopify` 涉及的 8 个测试文件 71 项通过；`npm run typecheck`、`git diff --check`、临时目录 TypeScript 和 Dashboard 完整构建通过。全量 `npm test` 为 831 项通过、5 项失败。失败为开发 API key、旧 Campaign 保存函数名断言，以及三项 Reorder Survey 超时。Brand Hub 当前 Products、Coupons、Campaigns 和 Survey 的实际读取接口在新 QA 工作区均返回 200。
- EC2 使用镜像 `hommio-brand-hub:local-ed5335d-merchant-qa-20261204`。包含当时本机完整前后端及未提交运行改动，依赖锁与复用镜像一致。Brand Hub 普通及 Shopify 入口统一切至 18192，保留原服务和 `/etc/caddy/Caddyfile.hommio-merchant-qa-20261204T074716Z` 供回滚。隐私页、审核视频及 TapNext 可达，TapNext 路由未变。审核状态仍为 Submitted。
- 线上浏览器使用独立账号登录，点击 Connect Shopify，实际进入 Hommio Merchant QA 的 Install app 页面，显示 Hommio Brand Hub 和 Products, discounts。用该账号指定审核店被拒绝。新店保留未安装，待用户完成安装、回跳和读回。未连接状态直达与页内进入约 3036／1488 ms，均高于 1 秒。真实已连接显示待其安装后验收。

## 2026-12-04 · F13 Toki 商家密钥绑定指引

- 用户已安装 Toki，希望在品牌后台填写密钥前能知道在哪拿密钥、是否需要选权限、授权后 Hommio 用来做什么。已将页面范围和验收步骤写入 `development-list.md` 与 `this-version.md`。
- 核对 Toki 官方商家文档及 `src/api/admin-connections.ts`。商家密钥由 Toki Integrations 生成或复制，无逐项授权步骤；现有服务核验 REST、同店身份和含价兑换目录，Manage API 读取被拒绝时由 Toki 确认店铺访问。保留 12 月 3 日确定的激活和换钥边界。[Toki 官方建钥说明](https://www.buildwithtoki.com/docs/merchants/integrations/integrations-and-api-key#generate-and-copy-the-key)
- 用户提供 Chrome 实店。实际路径为 Shopify Admin → Apps → Toki Loyalty → Integrations → External API integrations → Manage integrations；该店 Integrations 底部无 Toki API Key 卡片。已核实页面字段为 Client ID、Client secret、Callback URL 和 Permissions。此事实更新上一条按官方文档推定所有商家可见 Key 卡片的结论。开发清单和本版范围已修订。现有后端无 Toki OAuth 回调和令牌刷新，实店权限不能按复选框名称推断。
- Chrome 红测 `node --test docs/design/brand-hub-v1.1/toki-credentials.check.cjs` 在 4180 正确绘制当前状态后，因页面缺少 `Connect your Toki store` 指引失败。测试也覆盖权限被拒、同店接受及更换密钥。
- 实现。`insights.js` 在现有 Connection 状态与密钥输入之间展示两种 Toki 入口、同店 Shopify 链接及权限处理。`insights.css` 沿用设置页间距、表面和强调样式。真实 Chrome 检查页面布局后补足链接下划线。激活接口和表结构无改动。
- 验证。4180 的 `toki-credentials.check.cjs` 和现有 `settings-native.check.cjs` 通过。三份相关 Vitest 文件 6 项通过，`npm run typecheck` 与 `git diff --check` 通过。Hommio Merchant QA 实际直达并从 Integrations 返回详情，四种桌面布局真实 `Not connected` 绘制为 437–726／335–863 毫秒，无横向溢出。真实商家 OAuth、已连接数据与生产发布仍待验。

## 2026-12-04 · F05 · 按品牌预览当前编辑与真实卡交付

- 需求。品牌运营希望配置后直接看到本品牌消费者效果，并能核对多个 Campaign 对各自受众的实际交付。登记于开发清单及本版范围，方案待确认。
- 可执行性。核对 D02、D21、D22、Campaign Review 和 Recipes 的已有决定。Brand identity 手机框默认加载开发演示，颜色消息未带品牌数据。当前按 SN 预览校验品牌和渠道，读取正式结果及匹配，但草稿展示仍受 SN 事实和当前时间限制。食谱已具备临时只读预览的品牌访问校验。
- 方案。正式预览复用消费者渲染，默认从当前编辑对象即时看效果。Campaign 可换受众组查看其草稿，并通过可选 SN 核对发布态、草稿叠加和正式顺位。建议替换 D02／D21 的固定开发地址依赖，沿用 D22 和 F05。当前仅记录规格和来源，正式渲染、生产会话、真实浏览器及一秒指标待验。

## 2026-12-04 · F13 Toki API Key 入口公开复查

- 查阅 Shopify App Store 商家评论、Shopify Community、Reddit、供应商集成教程及 Toki 更新日志。未找到其他商家的同类可核实报告或入口移除公告。Omnisend、Greenspark 的教程使用各自生成的密钥，不构成 Toki 商家 Key 的开通证据。
- 复核 Toki 商家指南、Manage API 与 `/public/schema`。当天规范返回 HTTP 200，活动读取列 Key 或 OAuth，GraphQL 仅列 OAuth，而 Manage API 指南仍示范商家 Key。公开定价将 Custom integrations 列于 Power，未写商家 Key 的最低套餐。结论补入开发清单和本版范围，实店入口可见条件和实际 GraphQL 权限待确认。[商家指南](https://www.buildwithtoki.com/docs/merchants/integrations/integrations-and-api-key) · [开发者指南](https://www.buildwithtoki.com/docs/manage-api) · [OpenAPI](https://api.buildwithtoki.com/public/schema) · [定价](https://www.buildwithtoki.com/pricing)

## 2026-12-04 · F05 · Preview 独立菜单与画像模拟

- 需求。用户在更新代码后确认将内部预览从 Brand identity 移到其下方同级菜单。左选通用画像标签，右看该画像的消费者体验。取代同日 F05 上条将 Live preview 留在 Brand identity 的入口建议。已把产品决定和拟商用步骤写入开发清单及本版范围。
- 可执行性。核对 Brand Hub `9316762` 的现行 Settings、固定演示地址、登记卡首页及共用 13 项标签目录。消费者主项目的正式路由已带业务事件，预览须复用展示组件并隔离读写入口。正式目录现有查询附带全卡统计，预览首屏建议独立取轻量目录。当前实现按 SN 和真实证据匹配，模拟事实将作为共用规则的第二种输入。
- 方案与证据。发布态作为默认基线，允许 Brand identity 或 Banner区配置带入单份当前草稿。显示多个命中活动的生产顺位及未展示原因。真实覆盖人数、外部证据和个人核验独立区分。先交 For You 商用闭环，其他消费者页面逐项接入。交付方案待确认，未修改运行代码，生产消费者渲染、真实实卡对照及一秒耗时待验。
- 交互示意。使用虚构品牌与活动，在 `docs/design/brand-audience-preview-mockup.html` 展示独立菜单、左侧画像标签和消费者画面。用 Playwright 启动 Chrome 验证多活动叠加、Banner 切换、换标签、切渠道、清空回退，以及 320／736／1024 px 宽度无横向溢出。此验证只覆盖示意，正式功能仍待开发。

## 2026-12-04 · F13 · Toki OAuth 工期评估

- 按用户要求核对逐店 OAuth 的改动范围。现有 Klaviyo 接入可参考授权回调和刷新，Toki 激活、连接复查、目录同步及消费者会员查询共用长期凭据的假设。现有 Toki 业务请求已使用 Bearer，店铺核验、目录解析和积分去重逻辑可复用。
- 开发清单和本版范围已记录条件估算。范围覆盖新旧凭据共存与实店读写回归。店铺 OAuth 授权、权限勾选和刷新仍待实测，本次仅核对接口规范和现有代码。

## 2026-12-04 · F13 · Toki 商家 API 和 OAuth 字段对照

- 用户要求先确定两种凭据调用哪些接口及其请求、响应字段。重新下载 Toki 公开 OpenAPI 与 Manage GraphQL 字段定义，按 HTTP 方法和路径计得 45 个双凭据 REST 操作和一个 GraphQL 入口。
- 对照 `src/integrations/toki-client.ts` 的三个 REST 操作及目录查询的完整字段路径，核出会员余额是字符串、兑换积分价是浮点数、规则 ID 官方允许为空而现有解析要求非空。接口明细写入 `docs/consumer-integration.md`，并同步开发清单与本版范围。仅调研，未用真实凭据读取会员或发分。

## 2026-12-04 · F10 · 消费者 Quikr 手机语音

- 需求与规格。用户反馈手机点击 Speak 时 Listening 闪现即消失。核对 12 月 2 日实卡语音确认及 12 月 3 日共享 Type／Speak、备用录音记录，并把状态、补救操作和验收写入开发清单及本版范围。浏览器提供开始收音事件，可用现有语音钩子和操作区完成。真机触发事件待复验。
- 红测。消费者 Chromium 320 × 568 触控下的四条新用例均失败。启动时页面未收到收音事件已显示 Listening，提前结束误报 No speech，拒绝麦克风后自动显示输入框，浏览器中断后直接回到 Speak 且无原因。
- 实现。`useVoiceInput.ts` 按浏览器收音事件更新状态，区分中断、启动失败与收音后无语音。`CardQuikr.tsx` 把语音反馈放在操作旁，只在主动打开打字入口时聚焦输入框，继续让消费者先审阅草稿再搜索。旧预览的共享语音视图也同步显示等待状态。
- 补充规格与红测。旧预览的独立收音页在失败时仍会自动跳回会话并聚焦键盘，也符合闪回表现。开发清单补充旧预览留在收音页并显式选择重试、打字或返回。权限失败和浏览器不支持的两条留屏断言均按预期失败。
- 旧预览修正。`Quikr.tsx` 和 `VoiceCapture.tsx` 在失败时保留收音页和操作，停止失败状态下的动画。用户可重试、不支持时可切换打字，也可取消返回。
- 回归。消费者 Chromium 的 Quikr 实卡及旧预览 22/22 通过，包含 320 × 568 触控下等待、听写、中断、拒绝权限、静默结束、取消及重试。原有草稿纠正、显式搜索和备用录音分别确认通过。`VITE_HOMMIO_CARD_ENTRY=true npm run build` 及两仓库 `git diff --check` 通过。Brand Hub Quikr 菜单及快捷 API 定向 4/4，类型检查通过。
- 真实首屏。登记的 MOSH QA DTC 卡经 4180 读取真实快捷菜单。消费者正式构建在 Chromium 触控新会话以 Find a bar 出现在视口的绘制帧计时，320、390、430 px 的冷开／从已加载 For You 切入分别为 528／911、410／313、408／459 ms，菜单每次一条请求。早期由测试端轮询判断元素可见时，320 px 曾记录冷开 1004 ms、切入 1347–1450 ms，包含轮询及部分首页未加载下的等待。iOS／Android 真机权限与真人录音仍待复验。
- 窄屏操作。320 × 568 Chromium 打开真实 MOSH 测试卡，在模拟权限拒绝后，提示、Type、Try voice again 和底部导航均在同一视口内可见，输入框保持关闭。
- EC2 发布。消费者仓库 `main` 已推送 `7ed893d`，登记卡生产构建以 `hommio-tapnext:7ed893d` 上线。TapNext 静态流量切到 18193，同域消费者 API 沿用已验证的路由。保留 18181 容器和 `Caddyfile.before-tapnext-7ed893d-20261204T103236Z` 供回滚。公网构建 SHA-256 与本地一致，TapNext 和 Brand Hub 健康入口均返回 200。线上 Chromium 320 × 568 用真实 MOSH 菜单与模拟麦克风事件走通等待、收音、权限拒绝、重试及草稿，并验证旧预览报错时停在收音页，主动切换才进入打字。真机语音仍待复验。
- 真机反馈。18:34 录屏为 Android Chrome 的 `tapnext.hommio.ai` 实卡。两次点击后显示 Voice input was interrupted，证明新版提示已上线，但浏览器识别持续中断。当前线上实卡 `view=voice` 为 false；现有备用录音也不会在 aborted 后启用。开发清单及本版范围补充同一 Speak 入口使用品牌已启用的录音、保留两次确认与线上 MOSH QA 配置。
- 真机修正的红测和实现。Android、无浏览器识别及识别被中断的三条录音入口断言先失败。`CardQuikr.tsx` 使用现有能力接口选择录音，`VoiceRecording.tsx` 复用 MediaRecorder 和发送确认，触控按钮增加可点击面积。24 项相关 Playwright 用例、实卡正式构建及差异检查通过。
- 线上切换。消费者 `main` 推送并部署 `bab01af`。EC2 18194 仅承接消费者的 Quikr `view=voice`，只开启 MOSH QA 824；消费者静态构建切至 18195。候选用合成英文音频通过真实 Groq 转写。公网资源校验值一致，实卡能力返回 enabled，两站健康入口返回 200。保留 18193 容器和 `Caddyfile.before-tapnext-bab01af-20261204T104139Z` 供回滚。
- 公网操作。Android 规格 Chromium 注入合成音轨，由真实 MediaRecorder 录制。点击 Speak 后显示 Recording，结束后仅在点击发送时上传一次，真实 Groq 转写进入可编辑草稿，未提交搜索。录屏音频未用于转写。本机 Chromium 虚拟设备停在等待麦克风，实际手机的麦克风权限仍待复验。Brand Hub 转写定向测试 3/3。
- 公网首屏。Chromium 320、390、430 px 新会话分别在 8143／2679／7786 ms 冷开绘制真实 MOSH 快捷名称，从已加载 For You 切入分别为 512／762／523 ms。直达菜单请求为 376–473 ms，公网冷开未达到一秒目标。

## 2026-12-04 · F14 历史圈人页面与当前受众存储核对

- 用户要求先还原昨晚最后一次 Bayro 提交及全卡／Batch 的来源，确认选人后再讨论品牌 Preview。Git 本地历史记录作者为 beril-dotcom，12 月 3 日北京时间 21:05:04 的 55dc08c 直接继承 918602a。其历史回归明确断言新建组没有 Audience Source 和 Batch 选项，已存 Batch 可编辑。当前普通新建默认走 sn-v1 分组，Setup 发布向导另有全部登记卡和指定单批次选择。
- 两份离线页从对应提交提取原向导、控件、样式及相关样例脚本，包装层负责离线样例读取、文件跳转、定位 Audience 和版本标识。Chrome 中在 55dc08c 选择 Purchase Intent = High 两组，各匹配样例 18，总匹配 36、去重 18。918602a 实际切换全部卡、按条件、添加两个样例箱和食材。两份截图记录对应操作后的状态。
- 对 fridgechannel 的 public 目录执行只读查询。hommio_campaign.sn_groups、draft_payload、hommio_audience_rule 和 13 个标签定义已存在。3 条 Campaign 有带 name 的 sn_groups。hommio_saved_audience 和旧 assignment 表的 to_regclass 均为空。已有 fc_segment.name、fc_segment_version.rules 等独立分群结构。推荐范围写入开发清单及本版范围，等用户看页确认。

## 2026-12-04 · F14 每组 Batch 与正式标签

- 用户确认每个 Audience 单独选卡范围，默认全部登记卡，可选多个 Batch 及 13 项正式标签，沿昨晚命名组体验。核对 55dc08c、918602a 与现行 sn-v1 后，已更新开发清单、本版范围。用户授权隔离通过后应用共享库并验实卡。

- F14 独立范围红测：隔离 PostgreSQL 复现旧函数拒绝无标签命名组（22023），编辑器测试复现新组 cardScope 缺失。新增 sn-audience-batch-db 与 sn-audience-batch-editor 检查。
- F14 数据库：新增组范围校验、限定渠道批次目录、草稿校验与登记卡范围匹配。5 张隔离样例卡覆盖正反例，核对共享库待替换函数与仓库基线的摘要一致。

## 2026-12-04 · Community Discovery 后台自动采集

按用户启动的 QA 824 DTC 任务核对待办和规则快照，并补上持续领取、公共来源核实及租约回传。规格记入开发清单和本版范围。沿用 2026-12-03 确认的全部所选平台完成后提交、真实零结果允许完成和源不可用时报失败。
- F14 编辑器已接入本渠道批次和 13 项正式标签，分四类选择；支持组内 AND、OR 条件，切范围使历史预览失效。草稿、逐卡预览、投放共享相同组标识；编辑器红测转绿。
- F14 隔离测试通过后，按授权将迁移 20261204103352 应用到 fridgechannel；已核对迁移历史。消费者合同与库表文档补充字段流向。

- 首轮测试：`npm test -- tests/dashboard/community-discovery-automation.test.ts` 已失败，提示后台自动采集模块尚未实现。测试覆盖按快照搜原帖、来源失败、空结果和持续轮询。
- 实现：`src/services/community-discovery-worker.ts` 通过原子领取 RPC 和现有租约定时消费。每个已选平台独立搜索，原帖必须在搜索工具打开过。不会复制图片或猜商品关联。外部采集接口保留，内部轮询在明确启用且凭证齐全时启动，复用 4180，无新迁移。
- 线上实操：QA 824 DTC 的任务 `3fa5fd71-07a3-4879-b0a4-cc02c7b35334` 从 queued 领取一次并结束为 Failed。搜索发现第三方样本索引，但无法完成选中平台的原帖核验，未提交帖子。共享库回查该任务新增 0、原 Library 仍为 3。本机 4180 真实登记磁贴接口同样返回 3 条，单次接口耗时 2.12 秒（非页面绘制计时）。浏览器打开线上和本机 Community 时登录的是其他品牌，此轮未完成 QA 824 页面绘制计时。真实采集器成功路径仍待配置服务端搜索密钥并通过原帖验收。
- 验证：Community 自动采集、交接 API、正式 Library 和消费者接口共 22 项定向测试通过。 `npm run typecheck` 与 `git diff --check` 通过。
- F14 实卡验收：品牌 824 的同一 QA 登记卡在全渠道组与多箱标签组各命中一次，覆盖去重为 1。仅从第二组移除所属箱后，按 SN 的预览由两组变为一组。发布后，消费者页面实际显示第一组的活动，Amazon 实卡未收到。QA 发布已结束；保留一份单独的未发布草稿供查看。
- F14 交互细节：红测发现编辑早先的 OR 分支会把 AND 规则加到最后一个分支，已修正为在对应分支添加。数据库逐一接受 13 个标签的实际选值；该 QA SN 在这一组对照中命中 5 项，与 13 组汇总一致。
- F14 性能：复测中直达曾用 1554 ms、切换曾用 3049 ms。定位到已保存配置等待标签选项和整渠道 Campaign 列表。编辑页先显示已保存的组名、范围及数量，后台按品牌、渠道、活动 ID 单条读取详情，并跳过无关的全渠道计数。API 和独立 PostgreSQL 红测转绿后，更新共享库迁移 20261204104652。
- F14 最终验收（本机 4180、共享 fridgechannel、品牌 824 DTC）：保存草稿 b56f43da-7c1a-4b1f-a439-4903a1c81ecc，冷开与从 Basic 点击 Audience，实测已保存首组名及卡范围从导航／点击到绘制。1024×768 为 887/92 ms，1440×900 为 654/247 ms，1920×1080 为 715/74 ms，1024×900、125% 为 793/46 ms。四种窗口页面横向溢出均为 0；浏览器实际操作覆盖列表新建、默认全卡、独立双箱、空选校验、13 标签四类、两个 OR 分支、指定分支加 AND、保存重开、每组 Experience、指定 SN 和消费者轮播。
- F14 最终命令：`npm run typecheck` 通过；`npm test -- tests/dashboard/audience-builder.test.ts tests/dashboard/live-campaigns-read.test.ts tests/dashboard/admin-campaigns.test.ts tests/dashboard/setup-checklist.test.ts` 32/32；以 AUDIENCE_PGLITE_MODULE 指向独立 PGlite 运行 `node --test tests/dashboard/sn-audience-batch-{db,editor}.check.cjs`，3/3；旧样例 Batch 与排除的 Chrome 回归 2/2。使用 HOMMIO_QA_LOGIN_FILE 运行 `node tests/dashboard/sn-audience-batch-live.check.cjs` 与 `node tests/dashboard/sn-audience-batch-paint.check.cjs b56f43da-7c1a-4b1f-a439-4903a1c81ecc 'Channel members'` 均通过。最终实卡活动 cdcf18b8-6c06-4c95-a9c5-d9c52b69fd80 验收后已结束。

## 2026-12-04 · F10 · Quikr 自动目录与品牌直达链接
- 用户要求核对旧版配置。当前正式表格的商品和优惠只保存浏览器草稿。旧页和接口已有 Add link，正式页缺入口。已登记本轮固定商品／优惠、服务发布及自定义入口。现有 SQL 铺入产品、活动、服务和普通链接，没有优惠名称。实卡继续按当前品牌和渠道的已发布事实过滤。

## 2026-12-04 · F05 · 独立 Preview 的交互与消费者接入评审

- 需求：沿用本日已验收的 F14 Audience，以当前登录品牌、渠道、单张模拟卡所属 Batch 和 13 项画像事实预览消费者页面。本轮交付交互、草稿对照与跨仓接入方案，状态为待评审。
- 核对 F14 批次匹配函数、首页 Banner 合成和五位上限，以及消费者 CardLayout、CardHome 和开发态预览。规格补齐单箱与空箱的语义、草稿/发布切换、未来时间、真实排序、同优先级稳定标识、同活动多组命中和分模块验收。记录在 development-list.md、this-version.md。本轮仅审阅接口与源码并交付规格，消费者并版、共享库与浏览器功能验收留待实施。
- 红测确认现有配置读取没有自定义链接，服务关键词不会写入。当前表格保留四列和服务弹窗，商品／优惠仅显示同步来源和目的地；正式新增、编辑自定义链接和服务配置都使用现有表。受控 Chrome 覆盖新增保存、刷新编辑、权限、服务发布失败后保留输入和重试。实机 Tuft & Paw 查看已入库商品与两个固定钱包入口，点击 Add link 和查件 Edit 后取消，未修改该品牌。

## 2026-12-04 · Community Discovery 独立采集自动化

用户明确 Start Discovery 只入队，搜索和回写由 Hommio 外部自动化执行，外部启停由用户掌控。本条取代前一条「Community Discovery 后台自动采集」中的服务内启动方案。已更新开发清单和本版范围。
- 失败测试：`npm test -- tests/dashboard/community-discovery-external.test.ts` 因独立 worker 不存在而失败。用例覆盖服务进程不启动采集、空队列不调用 AI、使用原租约回传及过期租约停止回传。
- 4180 真实 Tuft & Paw DTC、1280px，以首个同步商品 The Minimal Snowboard 可见计，直达 573／492 ms，侧栏切入 784 ms。首开同时请求正式配置与商品目录。MOSH QA 实卡实搜「Which bars have more than 10 g of protein per bar?」返回五款带 12 g／20 g 每条证据的现有商品。实搜 QA reward coupon，实际点击打开同一 SN 券包的优惠弹窗，显示 69／100 分及锁定状态。读回 QA 文档含 7 商品、4 优惠、5 活动和 5 固定入口。该 QA 无既有自定义链接，当前登录的实际品牌只验表单和取消，自定义发布／重读以受控 Chrome 验收。
- 品牌后台定向 49 项、消费者 Chromium 21 项、Brand Hub 类型检查和两个仓库构建通过。新接口沿用已有表和租户鉴权。
- Brand Hub Quikr Chrome 10 项行为和布局均覆盖。一秒断言在并行构建时有一次 1358 ms，单独复跑通过。809／1440／1920／768px（窄窗含缩放）独立页面的直达 189–350 ms、侧栏 92–111 ms。
- 实现：移除 Brand Hub 启动时的 worker 钩子。新增 `src/workers/community-discovery.ts` 作为独立入口，使用现有 HTTPS 交接接口，不读取数据库凭据。用户通过外部调度器或进程启停控制，测试覆盖空队列跳过 AI、任务快照搜索、原租约回传及停止后不再领取。
- 验证：26 项 Community 定向回归、`npm run typecheck`、`git diff --check` 通过。实际执行 `--help` 正常，清空独立凭证后执行 `--once` 以配置错误退出。本机未配置独立 worker 地址和两把密钥。线上自动化未启用，当前会话缺少 Codex 自动化编辑入口。未执行线上领取探测，等待独立执行环境配置后再验收。

## 2026-12-04 · F05 · 直接嵌入消费者应用的边界核对

- 用户要求复核以画像替代 SN 取证、由同一个消费者页面展示的思路。核对 CardLayout 的开卡事件、CardHome 的券记录读取以及服务端品牌和渠道校验。开发清单和本版范围补入部分画像、个人状态、同版本部署及新增数据依赖的验收口径。此步为方案评审。

## 2026-12-04 · MOSH 与 Tuft & Paw 测试 SN 补登记

- 用户报告刚建立的批次 SN 在消费者端显示 This card has not been registered。线上 TapNext 用 MOSH 订单 150 和 Tuft & Paw 订单 156 各一张新卡复现。共享库确认原 MOSH 实卡已关联同品牌 magnet，新测试 SN 当时只写入 hommio_card。
- 修复：在共享库为 MOSH 29 个及 Tuft & Paw 6 个测试 SN 补同品牌 magnet 记录，Tuft & Paw 使用该品牌专用的测试磁卡配置。六个批次按原 SN 清单调用 hommio_register_box，事务内验证每张卡的订单渠道和消费者上下文。
- 验证：提交后逐箱重查，订单 150 的三批各 10 张、订单 156 的三批各 2 张全部可解析。线上 TapNext 重开原报错的两张卡，MOSH 显示 Chocolate Sea Salt 活动，Tuft & Paw 显示品牌首页和未精选商品的空态。

## 2026-12-04 · F10 · Quikr 配置表只显示动作链接
- 用户复核后明确固定 Find products／Find offers 无需占配置行。取代上一条只读展示决定。Brand Hub 保留可编辑服务和新增、编辑自定义直达链接；消费者固定入口和 Markdown 的自动数据源照常按原合同提供。
- 回归先在 Chrome 复现正式页面仍有 Find products 行（期望 0、实际 1）。更新 `quikr-destinations.js`、`first-resource-read.js` 和 `resources.css`，去掉正式配置的两组固定行、相关布局和商品请求，保留既有 Add link、Edit、鉴权和保存。浏览器用例覆盖两渠道、现有服务、品牌链接新建和再次编辑。
- 在本机 4180 的 Tuft & Paw DTC 浏览器会话确认两组固定入口消失，Add link 显示名称、说明和 URL，查件行 Edit 可打开并取消。本账号的查件配置为 Needs link，未写真实品牌记录。1280px Chrome 测试配置以已存查件 URL 绘制为计时终点，直接打开 488 ms，侧栏切换 88 ms。
- Chrome 全组第二次测得查件地址直接打开 710 ms、侧栏 40 ms。11 项中 10 项当次通过，服务编辑等待按钮有一次超时，定向复跑服务编辑、品牌链接新增与修改、固定行移除与零商品请求共 3 项全部通过。
- 54 项定向接口、消费者菜单及后台入口测试通过。全仓 `npm run typecheck` 和 `npm run build` 均在 `campaign-banner.service.ts` 的 `sharp.OverlayOptions` 类型上停止。本机安装 `sharp@0.35.1`，锁定版本为 `0.35.5`。

## 2026-12-04 · F10 · Quikr 自定义动作关键词与订阅模板

- 用户要求可由品牌添加动作链接、设置关键词，并参考 Recharge 订阅顾客可执行的操作。核对官方 Customer portal settings、Accessing the customer portal 和 Affinity 订阅详情。规格允许使用店铺公开门户和品牌自填词，沿用租户、渠道、登录与归因；已经登入个人会话的临时链接不属于配置用途。
- 红测复现后台响应遗漏 `keywords`，并且明确的取消短语仍返回泛订阅。新增 `hommio_quikr_link.keywords` 迁移、在现有 Markdown 提取匹配短语，在原 Add link／Edit 表单增加词条并提供 DTC 订阅模板。模板不填写地址，从品牌设置获取的出站归因继续由既有解析器处理。
- 81 项 Vitest 定向回归、`npm run typecheck` 与 `npm run build` 通过。一次性本机 PostgreSQL 测试库应用实际迁移，验证旧行、品牌与渠道隔离、更新／清空及 RPC 权限。4180 Chrome 受控用例验证模板预填、地址留空、关键词保存和刷新读回、编辑清空及固定行继续隐藏。本地 4180 连共享 Supabase，本次仅验证隔离迁移。实店门户登录与订阅操作待真实 Recharge 店铺验收。
- 4180 恢复后，Chrome 的新增编辑、固定行与商品请求检查通过。首屏用例单独复跑通过，1280px 中非空查件地址直接打开 533 ms、侧栏 45 ms。计时使用受控配置数据，应用内真实账户浏览器连接未恢复。

## 2026-12-04 · F10 · Quikr 共享库迁移与 MOSH QA 门户联测

- 用户明确授权在当前 4180 使用的共享 Supabase 应用已隔离验证的关键词迁移，再用 MOSH QA 正式配置发布取消订阅和跳过配送并从实卡测试搜索、点击。核对项目 `fridgechannel` 的 API 主机与本机配置一致，原目录函数仍为商品详情版，关键词列和同名迁移尚未应用。
- 共享库应用成功。以 Supabase 生成的版本 `20261204115955` 对齐本机文件名。复查列默认空数组、目录函数带关键词，保留 service_role 执行权限及 anon／authenticated 禁止执行。MOSH QA 卡确认为品牌 824 DTC；库中现有 QA UTM 为 `utm_source=hommio&utm_medium=magnet&utm_campaign=mosh_qa`。品牌已有公开门户 `https://moshlife.com/account`，MOSH 官网 FAQ 确认取消和跳过均使用该账号入口。
- 4180 使用既有 MOSH QA 品牌管理员会话，校验 824 DTC 后从正式 `save-link` 接口保存两条动作，并刷新读回称呼、关键词及带 QA UTM 的 `cardUrl`。5173 实卡输「Please skip my next delivery」匹配 Skip the next delivery，点击后打开 MOSH 的 Shopify 顾客登录。输「Please cancel my subscription」却命中前端的通用 My subscription。按已有 F10 优先级补消费者回归，修正服务文本绕过品牌搜索的问题。
- Chrome 红测同步复现没有 Cancel a subscription 链接。消费者 `CardQuikr.tsx` 将文字及确认后的语音具体服务请求送至品牌搜索；原回归要求商品、券包和通用订阅管理的既有问法及五个固定按钮沿用原流程。
- 实卡修复后，「Please cancel my subscription」匹配 Cancel a subscription，点击进入 MOSH Shopify 登录。两条链接的出站目标均为带 `hommio / magnet / mosh_qa` 的 MOSH 官方账号页。共享库确认已保存 Markdown 含两条动作词，指定实卡各产生 1 条动作点击。登录后的取消与跳过需要 MOSH 正式店的有效订阅顾客，本次验收止于门户登录页。
- 消费者 Chrome 定向 22/22 通过，覆盖通用订阅、自然语言取消、已配置动作优先和语音提交确认；`npm run build`（含 TypeScript）及两仓 `git diff --check` 通过。4180 恢复后从 5173 正式卡接口复测两句，命中对应结果、现有 UTM，`autoNavigate` 与 `cancelApiCalled` 均为 false。

## 2026-12-04 · F05 · 独立 Preview 首期开发

- 用户确认实施。品牌后台拉取 ad6361d，保留本地提交并重放到 aedc0eb；解决文档及 Creative 与 Audience 页面冲突。消费者 bab01af 已是远端最新。双方未提交改动保留。
- 红测先复现了预览接口缺失及无 SN 的首页函数缺失。新首页 SQL 在隔离 PostgreSQL 对照原首页原始 JSON 通过，覆盖多个活动、同活动两组、六个顺位、无批次、默认回退和草稿替换。已收到共享库接入及实卡复核授权。

## 2026-12-04 · MOSH 与 Tuft & Paw 订单演示补全

- 用户要求两笔测试单及各自的批次尽量使用完整且真实形态的数据。开发清单和本版范围登记 D05 演示数据。核对订单 150 和 156 当前缺少金额、配送与签样，页面正式读取也未透出对应的详情字段。
- 红测：`npm test -- tests/dashboard/page-loading.test.ts -t 'saved demo line'` 先确认订单接口缺少演示明细。继续使用一次已鉴权的订单读取，补足两笔指定 DTC 演示单的费用、箱号、签样和时间线。
- 数据：两笔测试单在同一事务补商品行、模拟费用与发票、收件、虚构追踪号、正反两面演示签样和履约事件。通过 demo_payment 事件显示模拟付款，真实付款时间仍为空。MOSH 150 演示签收，Tuft & Paw 156 演示待发货。共享库读回每单 3 批，登记数分别为 10／10／10 和 2／2／2。

## 2026-12-04 · Community Discovery 定时任务和 QA 824 真实交接

- 原生任务 Hommio Community Discovery 已创建，间隔 15 分钟，初始暂停，用户拥有开关。专用认证保存在本机钥匙串和权限 0600 的 Brand Hub 配置，正确令牌通过鉴权，无效令牌被拒，未改生产服务的密钥配置。
- 本次 QA 暂用 Reddit 单平台及 `chocolate mosh bar`，只操作品牌 824。核验公开原作者、原始发布时间与正文后，通过认证的本机接口领取并写回。首轮在本机服务重新加载时丢失响应，对精确 QA 任务归还租约后重试。共享库记录 `641373d1-7d45-44ba-9749-b798ca9eda86` 完成并新增帖子 `7143fb4f-8f22-4f84-8640-8ee17a0544af`。线上 DTC 实卡读回该帖，Amazon QA 卡未显示该帖。
- QA 对账：用临时 QA 824 认证会话请求 Content Library 实际使用的接口，返回 DTC 4 帖及任务 Completed／新增 1，帖子编号与线上 DTC 实卡接口一致。浏览器在已登记实卡 Community 看到原帖内容与作者。Amazon 对照卡没有该帖。QA 824 的四平台与关键词 Mosh 已按修订号恢复，验收帖子仍可见。服务端重试及浏览器检查均未泄露令牌。
- 定时状态：主任务配置复核为每 15 分钟且暂停。包含一次性条件的采集验收未获调度器接受，持续运行的替代验收被自动审核拦截。另建的只读单次探测到点后未回传验证记录。真实入库和两端读回由本轮 Codex 手动调用同一交接流程完成，原生定时自动领取与回写仍待实测。

2026-12-04 · F05 · 隔离库先验证实卡原始首页、多 Campaign／多 Audience、第五与第六位、草稿替换、默认回退及错误输入。接入共享只读函数后，MOSH QA 的 DTC 与 Amazon 实卡原始首页校验和分别仍为 247b4ebdbfbeaa12bb5fcc1cc91ed76f 与 78eb359286d0fc671f06d2027e4d59e6。Chrome 从独立入口操作 DTC、Batch、活跃度、草稿与 Amazon 均已通过，消费者卡 API 请求为零。QA 批次已更名，浏览器用例改以同一箱的稳定 ID 选择。首轮冷开与缩放未达标，继续测量消费者构建入口、后台加载范围及数据库往返。
- 订单与批次预读复用现有机制，同渠道两项并行且只消费一次。MOSH QA Chrome 实测 1024／1440／1920／800px，订单数量直达 406–895ms、点击 32–64ms，批次号直达 400–871ms、点击 32–64ms，均未出现整页横向溢出。150% 附加走查遇到本机 4180 中途停服。Tuft & Paw Chrome 实点费用、发票入口、正面签样放大以及批次 Cards。定向 Vitest 20/20、类型、脚本语法与差异检查通过。

## 2026-12-04 · Tuft & Paw Community 品牌授权

- 用户要求给 Tuft & Paw QA 826 开启 Community 配置权限。按已有品牌级开关，在 DTC 与 Amazon 两行写入 enabled=true。独立读回两行均已启用，两个渠道的 sync_enabled 均为 false，采集任务数均为 0。
- 4180 以 Tuft & Paw 登录直达 DTC Community，平台、关键词、标签和账号字段可配置，Save settings 可用，空配置下 Start Discovery 禁用。切换 Amazon 时本机服务断连，Amazon 授权以共享库读回为准。

## 2026-12-04 · Community Discovery 生产执行和 QA 824 纠正

用户指出生产采集应运行在服务器上，并要求只按已选平台验收。上轮为取得真实来源临时把 QA 824 改成 Reddit，恢复原配置后，该 QA 原帖仍已发布。此次仅撤下同一任务 `641373d1-7d45-44ba-9749-b798ca9eda86` 写入的帖子 `7143fb4f-8f22-4f84-8640-8ee17a0544af`，保留审计记录。生产库可见视图和线上 DTC 实卡各读回原有 3 条，测试帖不可见。规则修订仍为 5，平台为 Instagram、TikTok、X、Facebook。

生产 Brand Hub 健康检查返回 200，GET 交接路由返回 405，符合只走 POST 的接口合同。本机 Codex 定时任务仍暂停，没有确认可用的服务器定时任务执行入口，也没有迁移生产凭据。生产执行及按原规则验收见交接文档。

2026-12-04 · F05 · 新增共用的品牌外观与出站读取，先在隔离库以不同商户外观验证，再接入共享库。新增外观没有更改两个 QA 实卡 SQL 首页的校验和。HTTP 对照使用与实卡相同的 Batch 和当前可选事实，验证 DTC 与 Amazon 的 Banner、CTA 目标、商品、品牌、店面与次序。DTC 的一个私人购物条目不在品牌可选目录；单独用全套实卡事实核对底层排序亦一致。以第二个品牌实际打开首页，跨品牌箱和草稿均返回 400。
2026-12-04 · F05 · Chrome 操作 QA 草稿的两个 Audience、选标签、单组示例填入、发布态／草稿切换、未保存 Campaign 和 Brand identity。iframe 没有发起实卡请求。数据库回归覆盖跨品牌和跨渠道、单活动多组、多活动、第六位、缺字段、未来／生效／结束、草稿不影响实卡。
2026-12-04 · F05 · 修复首次打开等待整套后台脚本、消费者模块和重复账号读取的问题。直接导航只载入当前后台页和消费者构建，开始认证后的服务端读取并流式送达；菜单沿用页面请求。账号复用仅在已独立验证相同身份后消费一次，五秒失效。此前偶发 1183–1545 毫秒，最终四组直接进入 405–689 毫秒、菜单进入 549–731 毫秒，缩放未出现整页横向滚动。命令为 npm run typecheck、消费者 npm run build、定向 npm test、PGlite profile-preview-db.check.cjs 及 Chrome profile-preview-live.check.cjs 和 profile-preview-paint.check.cjs。
2026-12-04 · F05 · 最终 Chrome 回归复现了从 Preview 返回后品牌名称会恢复为已保存值；已在 insights.js 保留本次编辑器内存快照，返回同渠道 Brand identity 后可继续修改，离开编辑／预览流程则清除。再次实际输入、往返和切换两个版本通过。早期自动化命令级 Batch 计时为 365–1153 毫秒；消除测试驱动调度开销后，从浏览器 change 事件到新画面实际绘制为 471 毫秒。后台 21 项定向测试、类型检查、消费者生产构建、两仓 diff 检查均通过。

## 2026-12-04 · Community Discovery Codex 直连 Supabase

按用户确认取代服务器定时方案。独立令牌仅可调用受控领取及回传函数，保留现有发布规则和任务租约。品牌只负责入队。本次使用 QA 824 已排队任务及现有 Instagram、TikTok、X、Facebook 快照，禁止验收临时改平台。
- 隔离 PostgreSQL 先跑新增权限回归，确认缺少受限令牌表及队列 RPC 时测试失败。

## 2026-12-04 · Orders 侧栏收纳 Batches

- 需求与规格。按订单详情侧栏批注，将 Order list 改为 Orders，Batches 移到其正下方。更新 2026-12-03 D08 中批次的导航及面包屑归属，沿用现有地址。已在开发清单和本版范围登记。
- 红测。`node --test docs/design/brand-hub-v1.1/navigation-v11.check.cjs` 复现 Orders 分组只有 Order list，预期依次为 Orders、Batches。
- 实现。`hub.js` 重排共享菜单，面包屑按实际所属菜单查找，订单列表只显示一层 Orders。浏览器回归按新入口验证目录、订单返回和菜单折叠。
- 实际操作。4180 已登录 MOSH QA DTC 从订单 150 切到 Orders、Batches，核对 URL、高亮、独立折叠和批次面包屑，再回到订单详情。1259 × 886 直达／侧栏见首条订单购买数量约 507／635 ms，见首个批次编号约 805／529 ms。809 和 1920 px 入口可用，页面无横向溢出。
- 验证。`navigation-v11`、`journeys`、`operations`、`list-presentation` 的五项定向 Chromium 检查通过，包含 1150 px／150% 及 Amazon 样例。`npm test -- tests/dashboard/brand-workspace-entry.test.ts tests/dashboard/admin-orders-batches.test.ts tests/dashboard/page-loading.test.ts` 通过 59 项。`npm run typecheck`、脚本语法及 `git diff --check` 通过。Amazon 真实非空字段未实测。
- 红测。Review 页头只有 Save draft，浏览器断言按预期失败。
- 实现与验收。可编辑 Review 页头显示次按钮 Save draft 和主按钮 Publish，页尾 Previous 左置。浏览器样例可保存草稿且禁用正式发布。正式发布保留确认、错误重试及 Setup 回跳，沿用未改动的服务端草稿，包括历史活动页目标。4180 受控商品直达／切换 230／33 ms；草稿与正式浏览器 2 项、Setup 2 项、原型 4 项及 Vitest 10 项通过。

## 2026-12-04 · 开发 Engagement 统一消费者预览

- 用户确认 Preview 的 Audience 与手机框双栏，补充删除原页局部消费者预览。开发清单已标为可开发，取代 D02、D21、F03、F14 及 Community 既有的消费者画面位置。原入口通过 Campaign、批次、当前编辑快照或资源上下文进入 Preview。
- 红测。Chromium 首先复现 Engagement 侧栏没有 Preview。后端测试首先复现创建临时预览号返回 405。随后实现 `engagement-preview.js` 的双栏、上下文和切组，以及 `experience-preview.ts` 的临时只读消费者读取。
- 迁移。移除 Campaign Review、Creative 的已选图画面、Brand identity、Recipes、Community、问卷和会员原页的消费者预览。Creative 的候选图编辑仍可裁切与确认，Recipes 和 Brand identity 返回时恢复草稿，旧 Reorder 书签进入统一页。保留 Campaign 发布的素材检查并验证回到 Review 后发布。
- 浏览器及后端。Chromium 验证 4180 侧栏、旧链接、切组、无匹配卡、授权前 Community 步骤、原页草稿保留与旧入口。5173 实际消费者前端和受控 Banner 的冷直达／侧栏／切组为 237／413／236 ms。受控社区预览帖子冷直达／从内容库切入为 67–89／60–61 ms。21 项定向 Vitest、类型、语法和差异检查通过。真实非空 Audience 与生产域会话待验。

## 2026-12-04 · 侧栏分组标题 Orders & Batches

- 需求与规格。按订单详情分组按钮批注，将上条 Orders 分组的侧栏标题改为 Orders & Batches。子项仍为 Orders、Batches，沿用面包屑和路由。已补充开发清单和本版范围。
- 红测。`node --test docs/design/brand-hub-v1.1/navigation-v11.check.cjs` 在订单详情读到旧标题 Orders，预期 Orders & Batches。
- 实现。`hub.js` 为侧栏分组配置展示标题，复用原折叠按钮及子项。
- 实操与验证。4180 刷新批注地址，核对 Orders & Batches 标题、收起与展开、子项顺序及 Orders 返回面包屑。809、1259、1920 px 标题完整且页面无横向溢出。当前登录品牌在该地址显示订单未找到，非空订单详情与两个入口由 Chromium 样例覆盖，含 1150 px／150% 缩放。两项导航浏览器回归、`npm run typecheck`、脚本语法和 `git diff --check` 通过。

## 2026-12-04 · Banner 入口名称

- 需求与规格。按侧栏批注，将「Banner区配置」改为 Banner。延续 F14 的共享命名，侧栏、面包屑和清单页头同步，沿用现有地址。已补充开发清单和本版范围。
- 红测。`navigation-v11.check.cjs` 及 `list-presentation.check.cjs` 分别读到侧栏和页头的旧名称，两个断言按预期失败。
- 实现。`hub.js` 更新共享名称，浏览器用例按新名称校验同一入口、选中状态、面包屑和列表标题。
- 实际操作。4180 从批注地址点入 Banner，核对选中状态、面包屑、页头和原地址。初次列表读取报错，实点重试后显示 0 个活动。1259 px 空状态直达／侧栏约 416／1058 ms，809 和 1920 px 的入口完整可见。
- 验证。7 项 Chromium 定向测试、`npm run typecheck`、脚本语法和 `git diff --check` 通过。4180 受控首条活动名直达／侧栏约 112／66 ms，当前账号无活动，真实非空场景待验。

## 2026-12-04 · Quikr 移除重复登记卡说明

- 需求与规格。按 Available offers 批注，移除 Find offers 的 My coupons 和 Available offers 共用说明「Opens on the registered DTC card」。取代 Analytics 的 Quikr 搜索指标记录中对这行提示的决定，继续在后台显示两项目的路径。
- 红测。4180 Chromium 在两个目的路径绘制后仍找到两处待删文案，断言预期零处、实得两处。
- 实现与验证。`quikr-destinations.js` 去掉共用说明。4180 Tuft & Paw DTC 检查两条路径、可打开和取消的 Edit 及零处旧文案。可见 `/me?tab=earn` 的刷新／侧栏约 309／95 ms，包含自动化开销。优惠编辑 Chromium 用例 1 项、Quikr 快捷入口和实卡菜单 Vitest 6 项、脚本语法及差异检查通过。

## 2026-12-04 · Quikr 编辑弹窗移除名称与草稿按钮

- 需求与规格。按 Manage subscription 两处批注，从共享编辑弹窗删除 Destination name 和 Discard link draft，更新 2026-12-03 正式编辑交互。已有名称继续使用，草稿可通过清空 URL 并保存恢复已发布地址或空态。
- 红测。4180 Chromium 打开已有链接草稿后，断言名称输入框和草稿丢弃按钮均为零处，实际各一处。
- 实现。`quikr-destinations.js` 移除两处控件，为清空草稿 URL 的保存提示动作结果，沿用现有浏览器草稿和服务链接 API。
- 验证。4180 Tuft & Paw DTC 已有订阅草稿实测 Edit 与 Cancel，URL 绘制刷新／侧栏约 532／441 ms，含自动化开销。Quikr 专项 9 项及 API／实卡菜单 8 项通过，覆盖已有名称、清除草稿、已发布链接、关键词与权限。脚本语法和差异检查通过。

## 2026-12-04 · Quikr 目的地址取消编辑模式

- 需求与规格。按 Available offers 批注，进入 Edit 即可修改 Destination URL，移除默认与覆盖的模式按钮。取代 2026-12-03 正式编辑交互中的默认地址只读与恢复确认，继续用 Save changes 保存。
- 红测。Chromium 打开 Available offers，断言地址可编辑且无模式按钮。旧实现实际为只读且有一个按钮。
- 实现。`quikr-destinations.js` 删除地址编辑模式，保存时根据输入处理默认地址、已发布链接和浏览器草稿；`resources.css` 删除只读输入样式。
- 验证。4180 Tuft & Paw DTC 在 Available offers 实测直接输入并取消，模式按钮为零处。原地址可见刷新／侧栏约 67／100 ms，含自动化开销。Quikr 专项 9 项、订阅操作浏览器回归 1 项和快捷入口／实卡菜单 8 项通过，脚本语法及差异检查通过。

## 2026-12-04 · Recipes 展开步骤操作

- 需求与规格。按 Cooking instructions 的 Step 1 批注，将可用的移动和删除按钮摆在步骤标题旁，沿用 F03 的排序及删除确认。
- 红测。4180 Chromium 在单步标题旁只找到 Actions，预期看到可直接点击的 Remove。

## 2026-12-04 · Recipes 列表发布草稿

- 需求与规格。按 Draft 行批注在 Actions 旁直接显示 Publish。对此操作调整 2026-12-03 DS02 的列表展示。已经在开发清单和本版范围登记，沿用 F03 已有校验、权限及渠道发布。待验证草稿缺项、发布失败重试、成功状态及桌面布局。
- 红测。`recipe-editor.check.cjs` 在 4180 的草稿行找到零个独立 Publish 按钮，预期为一个。
- 实现。`recipe-editor.js` 在 Draft 行复用既有校验和发布请求。缺项时打开同一菜谱，完整草稿提交后读回列表。首轮实操发现图片校验尝试聚焦隐藏的文件输入，已改为聚焦可访问的图片操作按钮，浏览器断言也以可操作控件为准。
- 实现。`recipe-editor.js/css` 在步骤标题旁渲染可用方向和 Remove，复用原移动及删除动作。对齐旧测试中的预览入口断言与已交付的 Engagement Preview。
- 验收。4180 Tuft & Paw DTC 新建页确认两步的移动和删除，打开已有未命名草稿确认单步显示。受控菜谱标题在编辑页直达／列表进入约 131／48 ms，Recipes 列表直达／侧栏约 203／49 ms。浏览器回归、8 项定向 Vitest、脚本语法及差异检查通过。

## 2026-12-04 · Recipes 展开页头操作

- 需求与规格。按新建食谱页批注，将编辑器页头 Actions 里的保存、预览和发布操作直接显示，沿用 F03 各状态及原动作。
- 红测。4180 Chromium 在已发布食谱的编辑页只看到 Actions，预期直接看到 Save Changes 与 Preview。
- 实现。`recipe-editor.js/css` 让页头按钮直接可见，沿用主次样式和粘性区域，窄时换行，保存与上传期间预览按钮同步禁用。
- 验收。Tuft & Paw DTC 新建页核对三个按钮及必填校验；受控编辑名称直达／列表切入约 94／63 ms。页头和统一预览定向浏览器 2 项、Recipes Vitest 8 项、脚本语法及差异检查通过。同文件另有列表行独立 Publish 用例当时仍失败，属于「Recipes 列表发布草稿」交付。

## 2026-12-04 · Recipes 列表发布草稿验收

- 4180 Tuft & Paw DTC 实点未命名草稿的 Publish，按首个缺项定位 Recipe Name，侧栏返回确认仍为 Draft。1259 × 886 下列表实际草稿行刷新／侧栏约 551／810 ms，含自动化开销。完整草稿成功、失败重试、已发布行和刷新读回由受控浏览器覆盖，未发布真实草稿。
- `node --test docs/design/brand-hub-v1.1/recipe-editor.check.cjs` 通过 2 项。1280px 受控非空菜谱标题直达／侧栏为 127／65 ms，809／1920 px 及 1150 px／150% 布局检查通过。定向 Vitest 8 项、`npm run typecheck`、脚本语法与 `git diff --check` 通过。库表文档已记录列表复用的发布事务。

## 2026-12-04 · Preview Audience 多选与移除手动 SN

- 需求与规格。按两处 Preview 批注，空人群时保留多选框，有人群时可勾选多组并逐组查看。取代原统一预览规格中的手动 SN 核对。
- 红测。Chromium 进入 Engagement Preview，预期一个 Audience 多选入口且零个按 SN 按钮，旧页实际为零个多选入口和一个按 SN 按钮。
- 实现。`engagement-preview.js/css` 加入始终可展开的复选列表和右栏人群切换，链接保留选择，取消勾选后回到其他已选人群或清除画面。`experience-preview.ts` 移除手输 SN 请求方式，保留组内正式投放读取。对接合同同步记录在 `consumer-integration.md`。
- 验收。4180 Tuft & Paw DTC 1259 × 886 实际打开空的多选框，确认可键盘收起和无 SN 输入。以受控 Banner 验证实际消费者页面的直达／侧栏进入／切组约 140／295／239 ms。受控浏览器也覆盖多选刷新、清除、Amazon 隔离、窄窗和缩放。真实非空人群数据待验。
- 回归。`engagement-preview.check.cjs` 的两项专项检查及 5173 消费者联调通过。`design-system.check.cjs` 的两项 Campaign 检查按现行规格验证共享预览、返回 Review 和列表位置。809 px 下 Review 的活动名称直达／列表进入约 108／48 ms。Banner 前五项与顺序在统一预览 API 中继续验证。三份定向 Vitest 共 16 项，类型和差异检查通过。

## 2026-12-04 · Recipes 移除时间与份数列

- 需求与规格。按 Recipes 两处批注，取代 F03 V1.0 列表上展示 Total time 和 Servings 的决定，范围为列表显示。开发清单与本版范围已登记。
- 红测。4180 Chromium 校验四列表头时实际读到六列，两列仍可见。
- 实现。`recipe-editor.js` 移除两个表头及对应单元格，`recipe-preview.js` 删除仅供列表使用的时长格式化函数。
- 验收。4180 Tuft & Paw DTC 查看实际已发布菜谱，确认四列，进入编辑读回 5 分钟与 1 份，再从侧栏返回。1259 × 886 下菜谱名直达刷新／侧栏约 699／371 ms，含自动化开销。`node --test docs/design/brand-hub-v1.1/recipe-editor.check.cjs` 通过 2 项，涵盖四列、草稿发布、窄窗口、大屏和缩放。`npm run typecheck`、脚本语法及差异检查通过。

## 2026-12-04 · Recipes 移除排序下拉

- 需求与规格。按列表批注移除 Sort by，取代 F03 单页编辑与发布中的手动排序。沿用最近更新优先和状态筛选，已同步开发清单和本版范围。
- 红测。4180 Chromium 在 Recipes 列表找到一个 Sort by 下拉，预期为零。用乱序返回的两条菜谱验收默认顺序。
- 实现。`recipe-editor.js` 删除排序控件和反向排序分支。`recipe-editor.css` 将工具栏简化为一列。共享下拉样式用例改为验证 Recipes 的 Status 控件。
- 验收。4180 Tuft & Paw DTC 实际通过 Draft／Published 切换和侧栏返回查看唯一菜谱，直达／侧栏复测约 957／762 ms，首轮串行侧栏测量约 1237 ms，均含自动化开销。`node --test docs/design/brand-hub-v1.1/recipe-editor.check.cjs` 两项通过，1280 px 受控最新菜谱可见约 169／48 ms，覆盖多条顺序与桌面布局。共享下拉专项、三项 Recipes Vitest、类型和差异检查通过。

## 2026-12-04 · Batches 精简详情页头与 Cards

- 需求与规格。按六处批注去掉批次详情页头 Preview 和 Cards 的五列。取代 2026-12-03 批次详情保留 Preview 的决定，继续在 Card ID 打开详情，保留搜索和现有配置入口。
- 红测。4180 Chromium 核对只读批次页头，找到一个 Preview 按钮，预期为零。专项还覆盖单列表头、搜索及 Card ID 打开的详情。
- 实现。`magnets.js` 的只读详情页头删除 Preview，Cards 表头和数据行缩为 Card ID 一列。单箱配置的 Preview 通过现有统一预览进入并返回。`magnets-parity.check.cjs` 更新只读详情与原配置预览的验收，核对卡片详情可继续进入箱单。
- 验收。4180 Tuft & Paw DTC 的 2 张实卡只显示 Card ID，实点搜索和卡详情。1280 × 720 下首条 Card ID 直达／切换约 532／109 ms，包含自动化开销。DTC 和 Amazon 受控浏览器覆盖单列、返回、窄窗、大屏和缩放，定向 4 项通过。`npm test -- tests/dashboard/admin-orders-batches.test.ts` 8 项、`npm run typecheck`、脚本语法和 `git diff --check` 通过。Amazon 非空数据使用受控响应。

## 2026-12-04 · Batches 详情标题与概览精简

- 需求与规格。按批注将共用标题换为 Batch ID，并移除 Overview 的 Card distribution 卡片。调整 2026-12-04 Setup Checklist 的分发确认位置，沿用原任务条件、提交和反馈。
- 红测。4180 受控详情读到标题 Sample magnet 和一个 Card distribution 卡片。Setup 专项同样找到旧卡片，两个断言按预期失败。
- 实现。`magnets.js` 共用页头显示批次编号和数量，Overview 移除独立分发卡片。仅从有登记卡的 Setup 批次流程进入时，在 Batch overview 显示原确认按钮和失败信息。
- 验收。4180 Tuft & Paw DTC 实点列表进入和 Cards 切换，核对实际 Batch ID 标题和区块移除。首屏概览 Batch ID 直达／列表约 526／108 ms。`magnets-parity.check.cjs` 与 `setup-checklist.check.cjs` 三项专项浏览器回归通过，覆盖 DTC／Amazon 受控数据、809 至 1920 px、150% 缩放、Setup 失败重试与成功返回。定向 Vitest 16 项、类型、语法和差异检查通过。

## 2026-12-04 · DS01 隐藏 Brand Hub 内容面板外框

- 需求与规格。按 Orders 批注隐藏全站同类内容面板的装饰性外框。取代 2026-12-04 Products／Quikr 共用表格可见外框的决定，保留圆角裁切、内部行线、控件和键盘焦点。
- 红测。4180 受控 Orders 面板四边均为 1px，预期为 0px。
- 实现。`hub.css` 移除共享面板可见外框，`magnets.css` 和 `community.css` 同步移除对应内容容器外框。更新共享组件规范并保留表格裁切、内部分隔及控件边框。
- 验收。4180 Tuft & Paw DTC 实点 Orders 状态筛选、侧栏及订单详情，核对订单和列表面板四边为 0px，表头与控件边线为 1px。实测订单数量直达／侧栏约 422／107 ms，其他页面结果见开发清单。四项定向 Chromium 检查、类型、脚本语法和差异检查通过。Products 和 Community 非空状态使用受控响应。

## 2026-12-04 · 订单详情按需展开关联批次

- 需求与规格。按 Batches 字段批注，取代 D05 在订单详情直接展示批次号的规则。复用现有批次数量、记录和逐箱详情链接。
- 红测。4180 受控订单默认找到三个可见批次链接和零个展开控件，分别预期为零和一个。
- 实现。`magnets.js` 用原生折叠区显示批次数量与链接列表，`magnets.css` 支持长批次号换行及整行点击。继续使用同一订单已读取的批次和 Overview 路径。
- 验收。4180 Tuft & Paw DTC 的订单 156 核对默认折叠、键盘展开、收起及三个实批次详情往返。批次数量直达／列表约 517／110 ms，含自动化开销。`magnets-parity.check.cjs` 两项定向浏览器回归通过，包含无批次、单批次、不同桌面宽度及缩放。`npm test -- tests/dashboard/admin-orders-batches.test.ts` 8 项、类型、脚本语法和差异检查通过。

## 2026-12-04 · Batches 总表移除 Product 列

- 需求与规格。按两处总表批注去掉磁卡模板名所在的 Product 列。沿用 2026-12-03 Batches 整行查看、订单链接与搜索行为。
- 红测。4180 受控 Batches 总表读到七列表头，其中包含 Product，预期六列。
- 实现。`magnets.js` 移除 Product 表头和对应单元格，复用原批次清单和导航。整行浏览回归从 Quantity 点进详情，仍核对键盘和订单链接。
- 验收。4180 Tuft & Paw DTC 三个实批次每行六列，批次号搜索和 Quantity 跳转可用。首屏实测及首轮直达超过 1 秒的记录见开发清单。两项定向 Chromium、8 项 Vitest、类型、脚本语法及差异检查通过。

## 2026-12-04 · D13 Shopify Coupons 回填既有折扣码

- 需求与实查。Shopify `DiscountRedeemCode.code` 来自码型折扣的 `codes.nodes`。Tuft & Paw 的三个 Shopify 折扣有本地规则，均没有展示快照或已同步码。店铺保存的 access token 已过期，当前工作区的 OAuth App 与旧授权不匹配。开发清单和本版范围登记列表后补读与授权反馈。
- 红测。定向 Vitest 复现 Coupons 列表未提示补读及补读地址返回 405。Chromium 在受控 Shopify 返回兑换码后，Code 列仍无值。
- 实现。`admin-coupons-live.ts` 从当前品牌 DTC 清单识别缺码旧券，`sync-campaigns-from-shopify.ts` 复用按 ID 读取真实折扣。`coupon-parity.js` 在列表可见后补读并提示授权状态，保留搜索及焦点。`hommio-schema.md` 已记录展示快照回填和并发处理。
- 验收。4180 MOSH QA 五条折扣四条有已保存码，首个真实 Code 在直达／侧栏约 628／113 ms，含自动化开销。两个 Coupons 专项及三个 Shopify 导入 Chromium 回归通过。32 项定向 Vitest、类型、脚本语法和差异检查通过。Tuft & Paw 三条当前仍缺真实码，阻塞为同店 OAuth 授权过期且本机没有可续签的原应用配置。

## 2026-12-04 · F14 Creative 使用已导入商品

- 需求与实查。按 Creative 商品区批注，补充 F14 商品选择及本版范围。Tuft & Paw DTC 的 Products 可见 16 条目录记录，旧 Banner 查询因要求已保存的 HTTPS URL 返回 0 条。商品仍使用同品牌、同渠道目录与内部 ID，缺链接时允许准备图片及草稿，发布继续校验链接。
- 红测。Vitest 模拟目录读取，发现缺链接商品被筛掉。Chromium 在返回该商品的受控目录选中它后，等待缺链接指引超时。
- 实现。`hommio-brand.repo.ts` 与 `admin-campaigns-live.ts` 增加 Creative 专用目录读取和链接状态，`magnets.js` 使用已有单选控件并在返回编辑器时重新读取目录。`hommio-schema.md` 记录读取范围和字段。Tuft & Paw DTC 实库读取 15 件符合状态的商品，均缺有效购买链接。
- 验收。4180 MOSH QA DTC 在 Creative 与 Products 核对同一实商品并成功选择，直达／切入约 545／735 ms。`npm test -- tests/dashboard/live-campaigns-read.test.ts tests/dashboard/banner-creative.test.ts tests/dashboard/admin-products-catalog.test.ts` 19 项通过，`node --test docs/design/brand-hub-v1.1/banner-creative.check.cjs` 两项通过，涵盖缺链草稿、目录刷新、空目录、图片流程及不同桌面宽度。类型、脚本语法和差异检查通过。Tuft & Paw 实库已查，登录浏览器流程待验。

## 2026-12-04 · F14 Banner 空列表创建入口

- 需求与规格。按 Banner 列表 Clear filters 批注，在当前渠道没有任何活动时显示 Create campaign。核对「Banner 入口名称」决定，沿用原创建路径及筛选无结果提示。开发清单及本版范围已登记。
- 红测。4180 受控清单返回零条活动时，Chromium 等待「No campaigns yet」超时。
- 实现。`magnets.js` 根据筛选前的当前渠道清单选择空状态，空清单复用页头创建链接，筛选无匹配继续使用共享入口。
- 验收。两个定向 Chromium 用例通过，已在受控空清单中用键盘打开向导，并覆盖桌面尺寸。4180 MOSH QA DTC 实点 Clear filters 恢复列表。Tuft & Paw DTC 实库为零，当前登录会话为 MOSH QA。首屏耗时见开发清单。类型、脚本语法和差异检查通过。

## 2026-12-04 · F03 食谱食材名称匹配商品

- 需求与实查。食谱商品弹窗按食材名自动模糊匹配，运营只选一件。核对 F03 V1.0 的食材搭配和目录规则。Tuft & Paw DTC 可关联目录共 15 件，旧 HTTPS 筛选返回零条，目录名称没有「鸡蛋」或 Egg。登记无匹配时浏览全部和缺购买链接可关联。
- 红测。定向 Vitest 模拟已导入商品无 URL，旧目录返回空。受控 Chromium 打开商品弹窗后等待按食材名预填的商品搜索框超时。
- 实现。食谱编辑器把食材名交给共用商品选择器，`recipe-presentation.js` 对名称和拼写结果排序，共用选择器保留手动搜索与单选。食谱目录读取、预览与保存校验复用当前品牌和渠道的有效目录，继续检查跨品牌商品。`hommio-schema.md` 已更新字段和搭配口径。
- 验收。4180 MOSH QA DTC 实选 Peanut Butter Cup 并核对 Toast 无匹配时能浏览目录。食谱直达、列表进入及候选显示的实测耗时见开发清单。`node --test docs/design/brand-hub-v1.1/recipe-editor.check.cjs` 三项通过，定向 Vitest 27 项通过，类型、脚本语法和差异检查通过。Tuft & Paw DTC 已读实际目录，该品牌的登录界面待验。

## 2026-12-04 · F03 食材图片上传

- 需求与实查。每个食材提供独立上传。核对 F03 V1.0、现有封面上传及食材选图。Supabase 实库的 `hommio_recipe_ingredient` 没有 `image_url` 列。「西红柿炒鸡蛋」的 `hommio_recipe.body` 已有两个 `ingredients[].imageUrl` 键，值均为空。开发清单登记沿用该路径及图片显示优先级。
- 红测。Vitest 中食材上传请求被识别为保存食谱并报缺少发布状态。4180 Chromium 等待食材行 Replace ingredient image 超时。
- 实现。`recipe-editor.js` 将上传、重试和结果绑到食材行，保存时仍提交对应 `imageUrl`。`admin-recipes.ts` 与 `recipe-media.service.ts` 使用既有媒体存储，`hommio-recipes.repo.ts` 让食材图片优先于商品图及内置图。库表文档已记录写入路径。
- 验收。4180 MOSH QA DTC 的真实食谱三行各显示上传入口，冷直达／列表进入约 487／381 ms。`node --test docs/design/brand-hub-v1.1/recipe-editor.check.cjs` 4 项通过，定向 Vitest 13 项通过。覆盖两张图并发、失败保留原图、重排、保存后重开、移除和预览。类型、脚本语法和差异检查通过。实库只读，上传与保存通过受控媒体和 RPC fixtures 验证。

## 2026-12-04 · 合并 Preview 和 Quikr

- 用户确认两项以远端代码为主。沿用 Settings → Preview 的画像模拟、Campaign Review 的登记卡 SN 核对和 Quikr 的可配置链接。取代「Engagement 统一消费者预览」「Preview Audience 多选与移除手动 SN」和「Quikr 目的地址取消编辑模式」对冲突入口的决定。已写入开发清单和本版范围。
- 实现。合入远端 `profile-preview`、登记卡受众和 Quikr。品牌与活动编辑使用远端预览，食谱、社区及其他资源从原入口打开各自的只读预览。为避免与远端活动预览路由冲突，资源预览使用 `/brand/magnets/context-preview`。保留本地 Banner 空清单、Creative 缺链接商品、订单、Shopify 同步和优惠券回填。
- 验收。4180 受控 Chromium 核对画像、箱子、DTC／Amazon、编辑快照及桌面宽度，Banner 标题直达／侧栏约 150／65 ms。Quikr 三项受控浏览器、Creative 两项、食谱只读预览及 Banner 空清单通过。78 项定向 Vitest、类型及差异检查通过。生产画像和共享库变更未在本轮验证。

- 复验。Quikr 5 项浏览器检查通过，受控物流链接直达／侧栏约 163／47 ms。Campaign Review、前五张 Banner、批次和订单的 5 项复验通过。809 px 受控 Campaign 名称直达／列表进入约 281／74 ms，订单批次数直达／列表进入约 281／32 ms。
- `20261204121127_hommio_community_discovery_worker_rpc.sql` 已登记并应用共享库。独立隔离 PostgreSQL 回归和 Community 定向 12 项测试通过，覆盖精确领取、失效租约、未勾选平台、伪造来源、去重与直接表权限。线上无效令牌和直接读任务表都返回 401。受限令牌保存在本机钥匙串，数据库中只存摘要。
- 原有 Codex 定时任务已改为 Supabase Data API，保留原模型、15 分钟节奏和暂停状态。用同一受限连接手动执行 QA 824 的既有任务 `6c7840ff-228e-42c0-b997-1d138a2ee475` 一轮，未改平台配置。Instagram、X、Facebook 搜索未返回合格原帖，TikTok 原帖核验受访问限制，按规则回写 Failed。共享库任务仅领取一次，规则修订保持 5，新增 0 条。线上 DTC 实卡和 Library 保持 3 条，Amazon QA 卡为空，两张实卡均无 Reddit。本轮没有打开定时任务验证自动唤醒。

## 2026-12-04 · F14 Campaign Review 移除 SN 预览区

- 需求与规格。按 Review 中 Consumer experience preview 批注移除整块正式页面内嵌预览。取代「合并 Preview 和 Quikr」保留 Review SN 表单的决定。活动摘要、审批前校验和现有预览入口沿用。
- 红测。4180 受控正式 Review 检测到一个 Consumer experience preview 标题，预期数量为零。
- 实现。`magnets.js` 移除正式 Review 两个分支的内嵌预览。SN 表单及处理集中于现有独立预览路由，编辑器的 Open preview 继续打开 Settings → Preview。
- 验收。4180 MOSH QA DTC 实际打开已保存活动核对 Review 和 Settings → Preview。5 项定向 Chromium、13 项定向 Vitest、类型、脚本语法和差异检查通过。受控流程从 Creative 进入 Review，打开预览并返回，随后确认发布。独立预览仍能按旧链接查看卡片前五条 Banner。

## 2026-12-04 · Community Discovery 主按钮改为 Start

- 需求与规格。按 Discovery 主按钮批注，把正式 DTC 第一步的 Next 改为 Start，包含无障碍名称和重试提示。已登记替代原 Next 文案，沿用采集流程。
- 红测。`community-steps.check.cjs` 在 4180 找到旧按钮名称 Next to Content Library，预期为零。
- 实现。`community.js` 使用可见的 Start 作为按钮名称，并同步更新失败重试文案。
- 验收。4180 MOSH QA DTC 实查按钮可见文字及无障碍名称为 Start，排队时禁用。两份 Chromium 回归中 6 项通过，包括启动和重试。Amazon 预览的帖子定位和 DTC 独立预览的 Audience 定位超时，分别用修改前的资产与测试复现。类型、脚本语法和差异检查通过。

## 2026-12-05 · F03 卡片购物流程复用参考页

- 用户确认正式卡片复用消费者 `/shopping-list` 的清单、菜谱、食材选择和商品去向。清单继续按 SN 保存，食谱和商品继续读取已发布内容。
- 现有购物条目只有标签、已购和修订号。需要将食材份量、待购顺序和批量更新和撤销加入 F03 接口，同时保留已有清单及积分动作。
- 消费端共用清单、菜谱列表、菜谱详情及食材选择组件。商品详情读取本卡发布的商品，返回购物来源。实卡缺少介绍和耗时字段时按已有内容显示。
- 54 项 Chrome 消费者测试通过，覆盖参考页、卡片读写、选份量、批量添加、撤销、商品返回及双设备。消费者构建、Brand Hub 类型检查、8 项定向 API 测试和 2 项隔离 SQL 测试通过。
- 同一张 MOSH QA 实卡用 Chrome 对照 390 px 和 1280 px 的清单、菜单及食材弹窗。390 px 实测清单实际条数直达 1,909 ms，底栏切入 2,317 ms，打开菜谱至首条标题 1,366 ms。
- 迁移已应用于独立 QA 项目。实接口写入两项后重新读取份量，并验证重复请求幂等、过期快照返回 409、另一张卡无变化。临时条目已清理。5173 常规共享库尚未应用本次迁移。

## 2026-12-05 · F03 回填 MOSH QA 存量食谱食材图片

- 用户明确授权将消费者参考目录的图片写入 MOSH QA DTC 三道现有食谱。读取核对租户、发布渠道和 8 条食材。实卡蓝莓隔夜燕麦本轮前 0/3 张图片，浏览器验证在此处失败。
- 实库回填。8 张参考 WebP 原图已上传到现有 Supabase `product-images`，下载校验与原文件一致。事务核对当前食谱和食材快照，落库至 3 道食谱的 `hommio_recipe.body` → `ingredients[].imageUrl`。保留配方封面、食材原行、原始用量、别名和搭配商品。
- 验证。数据库与 5173 登记卡接口均读回 8 张图片。390 px Chrome 逐道核对图片成功解码及做法文案。蓝莓隔夜燕麦 3 张冷直达 4,029–5,049 ms，食谱列表进入覆盆子酸奶碗 2 张 609 ms、花生酱香蕉吐司 3 张 712 ms。购物接口与食谱预览 Vitest 8/8 通过。
