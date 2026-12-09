# Hommio 流程卡点审计 · 2026-12-09

测试以 2026-12-09 当时的工作区为准。审计期间工作区仍有其他改动进入，命令结果对应各自的执行时间。Brand Hub 使用 4180，消费者端使用 5173 并通过同源代理接 4180。浏览器使用 Chrome。后台用受控数据验证角色、写入、失败和重试。消费者用已登记的 MOSH DTC、Amazon 测试卡验证真实读取与操作入口。真实卡测试拦截写入，提交、领券和断开账号使用测试夹具或隔离数据库验证。

## 已观察到的卡点

| 编号 | 入口和复现步骤 | 实际结果 | 预期及证据 |
| --- | --- | --- | --- |
| QA-01 | **Amazon 实卡 → Quikr → Find a product** | 列出 Chocolate Sea Salt 和 Peanut Butter Cup，两项均为 `Unavailable`，没有下一步链接。 | 这张卡上的购买流程到此为止。首页目录请求返回 200，两项均缺少可用出站地址。现有保护按预期停用无有效地址的商品。是否应有有效地址，需要用品牌后台核对商品和卖家配置。 [截图](../.hommio-qa/flow-audit-amazon-quikr-product.png) |
| QA-02 | **DTC 实卡 → Coupons → Earn points → Get coupon → Survey** | 一次读取问卷任务返回 HTTP 503，约 5.1 秒。随后四次顺序读取均 200，均返回 1 份问卷。Chrome 实点 Get coupon 和 Start 已打开问卷题目。 | 间歇性读取失败。发生时问卷任务无法打开。当前样本不足以确定频率或原因，浏览器复测未再见 503。 |
| QA-03 | **旧版 Reorder → 同一 FC ID 完成已发布问卷 → 重新打开** | 服务层用例将该 FC ID 标成已完成，再读同一版仍返回原问卷。源码的演示分支绕开完成状态。 | 已完成的问卷应退出该入口。服务层可复现，旧版正式卡浏览器待验。 [失败断言](../tests/reorder/consumer-survey.test.ts#L58) · [服务实现](../src/services/reorder-consumer.service.ts#L391) |

## VOLTERRA DTC 食谱配置实测

2026-12-09，在 Brand Hub 4180 的 VOLTERRA DTC 会话，通过 `Resources → Recipes → Create Recipe` 创建 [Orange Equinox Citrus Energy Refresher](http://127.0.0.1:4180/brand/resources/recipes/c7f18e50-7094-4b36-8028-7fc61a41e76b/edit)。列表显示 `Draft`。重新打开确认 5 分钟、1 份、6 项食材及其用量和备注、5 个步骤和第一项食材的商品关联均已保存。浏览器解码了 1200 × 900 主图和六张 480 × 480 食材图。商品目录只展示标注 `CONCEPT – NOT FOR SALE` 的对应商品及九罐装主图，单罐食材图依据目录主图制作。此次执行只配置草稿和登记问题。

| 编号 | 入口和复现步骤 | 实际结果与复测 | 待统一优化 |
| --- | --- | --- | --- |
| QA-04 | **Create Recipe → Description → Save Draft**。向描述框通过浏览器自动化填入本次提交的 316 字符英文原文，然后保存。 | 字段 `maxlength` 为 250，填写前没有可见限额或计数提示。保存失败，页面只显示 `Check description`。压缩到 242 字符后首次保存成功，最终版以正好 250 字符再次保存并读回。 | 输入前展示 250 字符上限和计数。超限反馈明确给出上限并定位到描述栏。人工键入、粘贴和自动化填表分别验证输入反馈。 |
| QA-05 | **已保存的草稿 → Preview**。从编辑页点页头 `Preview`，返回编辑页后再次点击。 | 两次均打开 `Live preview`，消费者预览框显示 `Recipe unavailable`。返回编辑页仍能读到已保存的数据和图片。 | 定位消费者预览读不到该草稿的原因，验证预览能呈现草稿的主图、食材、步骤和商品关联。 |
| QA-06 | **Ingredients → 填写本次六个食材名**。等待自动匹配。 | 六项均曾显示 `No matching image. A placeholder is shown.`，包括第一项绑定了有目录图片的商品。逐项上传后，六张食材图都保存并读回。 | 核对已关联商品存在图片时的提示和回退行为，再评估常用食材的图库覆盖。 |
| QA-07 | **Cooking instructions → 填好第一个步骤 → Add Step**。首次批量填写时点按钮后立即查找第二个 `Step Description`。 | 首次自动化等待超时，随后读取表单仍只有一步。再次点击成功新增第二步，后续步骤逐项等待新输入框可见后全部录入。 | 在人工操作和相同自动化节奏下复测首击。当前仅观察到一次，尚未确认原因。 |

QA-05 复验。已保存食谱现在由侧栏 Settings → Preview 显示，刷新保留所选食谱，返回同一编辑页。修改未保存时 Preview 置灰。VOLTERRA DTC 的 Orange Equinox 实际已发布版本在消费者手机框显示，受控回归覆盖草稿并验证消费者可渲染草稿的只读响应。

以下字符上限来自编辑器实际字段。填写前都没有可见上限或计数，只有描述此次实际触发保存错误。

| 字段 | 字符上限 |
| --- | ---: |
| Recipe Name | 80 |
| Description | 250 |
| Ingredient Name | 160 |
| Preparation Note | 160 |
| Custom Unit | 50 |
| Step Description（每步） | 500 |

当前表单没有独立的 `Difficulty`、`Product Role` 或 `Product Usage` 字段。此次在描述中写入 `easy`，将商品关联到第一项食材，并用 1 份配方里的 `1 Can` 表达每份用量。如需在列表或消费者详情中独立显示或筛选这些属性，待确认规格。

## 需要复核才能判定的流程

| 入口 | 目前看到的现象 | 还需要验证 |
| --- | --- | --- |
| DTC 实卡账号退出 → 重新连接 Shopify | 受控浏览器配置为允许连接。点 **Disconnect this browser** 后账号面板关闭，原用例在当前画面找不到 **Connect with Shopify**。已发券与积分仍显示。 | 退出后重新打开 **My account** 能否恢复连接，以及真实 Shopify HTTPS 回跳。 |
| Shopping List → 推荐商品 → 购买 | 旧跨页用例在空清单夹具上找不到推荐商品链接。同一套当前菜谱、搭配商品和购物流程的用例通过。 | 已满足当前搭配规则、具有已归因地址的真实商品和独立测试店的完整回跳。 |
| Amazon 后台 Coupons → 查看已保存优惠 | 旧浏览器用例的新建后读回等待 **QA Summer Refill** 超时。 | 登录真实可写的 Amazon 测试品牌，按当前菜单重跑创建、保存、刷新、详情及回读。 |
| Shopify Settings、Tracking、Brand identity | 旧浏览器用例未进入当前登录后的控件，或等待旧预览按钮。 | 用当前账户打开相应详情，核对保存后读回及各渠道实际出站。 |
| Points、Membership | 旧用例等待旧券编辑按钮或已移除的 Connections 标签。另一条用例在 Membership 多出一次目录请求。积分门槛事务及当前 Membership 错误恢复用例通过。 | 已连接、未连接、有已发券和有现存门槛四种业务状态。 |

RealVoice 的三条失败使用固定的 12 月 8 日结果断言。首轮运行按当时的上海日期规则返回 12 月 9 日。本次审计期间新登记的美东日期规格需要随其功能交付单独复验。Setup 的旧断言期待 `Imported`，夹具提供已绑定 Toki，规格要求该分支显示 `Not Applicable`。商品页等待识别渠道时可使用四项共用导航，确认 DTC 后出现 Coupons，旧五项即时可见断言已落后。Klaviyo 首次受控直达 1,310 ms，独立复跑四组尺寸直达 122–225 ms、点击 57–76 ms。额外后台套件有历史 4178 入口和旧提示文本断言，详细结果见测试日志。

## 功能覆盖

| 功能 | 本轮证据 | 真实环境尚待验收 |
| --- | --- | --- |
| 后台登录、退出、账号和渠道 | 游客订单深链重定向登录并保留业务筛选，旧 `channel=amazon` 写入渠道 Cookie。受控退出失败可再次尝试。 | 有效账号登录后的深链回跳、同步标签页、DTC／Amazon 双向切换及只读角色。 |
| Orders、Batches、Cards | 受控列表 → 订单详情 → 箱及 SN，旧地址返回、桌面窄窗。 | 真实非空订单、历史待登记、同一订单和卡的完整对账。 |
| Setup Status | 受控配置、完成后回跳、已保存 Banner 发布、失败和重试、批次分发。 | 真实品牌任务状态、Toki 绑定分支及真实成功反馈。 |
| Banner、Audience、Consumer Preview、For You | 受控创建、编辑素材、保存、复开、发布、预览和已保存受众切换。DTC、Amazon 实卡首页可打开。 | 真实草稿发布后命中卡与未命中卡、暂停和排期全部对账。 |
| Products、商品排序、店铺购买 | 受控 DTC 商品目录、无地址商品、排序与 More 预览、变体和购买入口。Amazon 实卡缺下一步见 QA-01。 | Amazon 和 Shopify 测试店真实同步、购买地址、结账和付款后的回读。 |
| Surveys | 受控四类题目、创建、发布、保存重开、结果页和消费者提交。DTC 实卡进入答题页。 | 同一已授权问卷在真卡提交后核对答卷、去重和入账。 |
| Shopping List、Recipes | DTC 实卡有清单和菜谱列表，Amazon 测试卡的菜谱为空。双会话清单、菜谱编辑发布、搭配商品及回读由受控流程和隔离库验证。 | 两张真实测试卡和两个浏览器的新增、勾选、冲突、删除、品牌后台对账。 |
| Quikr | 实卡 DTC 显示 5 个快捷项，Find a bar 提供 5 个商品链接。Amazon 显示 4 个快捷项。受控测试验证配置、读回、无结果、失败及语音恢复。 | 真实服务目的地、语音真机和归因事件。 |
| RealVoice、Community | DTC 实卡有 6 条帖子。Amazon 已选卡无帖子。受控验证后台规则保存、按平台、消费者原帖、关联商品及收藏。 | 日常采集实际完成、采集失败后重试、Amazon 非空评价和跨设备真实收藏回写。 |
| Coupons、Points、Membership | DTC 实卡读到钱包、积分、优惠和问卷入口。Amazon 只有 4 项底栏，旧 `/coupons` 和 `/me` 地址都回到同一卡首页。受控验证积分门槛、领取、Toki 与 Shopify 来源、原有券保留。 | 真实终端领取、兑换、Toki 加分和商家端入账。 |
| Analytics | 受控真实路由、菜单、指标与配置读取。 | 各指标与真实操作事件、分群和 Shopify／Amazon 归因的完整对账。 |
| Settings、Shopify、Klaviyo、Toki、Amazon | 受控连接状态、授权入口、出错恢复、Klaviyo 目录及 Toki 规则。 | 真实授权与撤销、商店安装及回跳、写后读回、接入方同步与真实数据。 |
| 既有 Reorder、旧活动入口 | 后台单测覆盖旧 Reorder 读写，完成态问题见 QA-03。 | 旧活动专用浏览器套件依赖单独的旧版服务，当前验收复用现有 5173。 |

## 首屏 1 秒验收

MOSH DTC 登记测试卡，390 × 844 Chrome，每次用新的浏览器会话，真实非空数据可见作为终点。两轮共 20 次测量，19 次在 1 秒内。Coupons 第二轮从底栏切入为 **1,148 ms**。本轮后台有受控字段计时。当前 4180 的有效品牌会话待补，后台真实业务字段未重新计时。

另复核 VOLTERRA DTC Audience 的共享库只读查询。目录与编辑器选项分别为 1,307 ms、538 ms。匹配 3,000 张磁贴的全范围读为 2,536 ms，匹配 1 张磁贴的行为筛选为 2,156 ms，均返回成功。这里测量的是数据库查询，浏览器完整流程需要有效后台会话才能复验。

| 页面和字段 | 冷直达，两轮 | 底栏切入，两轮 |
| --- | --- | --- |
| For You · 首张海报 | 818／961 ms | 746／629 ms |
| Shopping List · 已保存条目数 | 667／508 ms | 348／349 ms |
| Quikr · 首个已配置快捷项 | 387／738 ms | 428／813 ms |
| Community · 首帖标题 | 431／494 ms | 795／764 ms |
| Coupons · 可用券数量 | 468／378 ms | 581／1,148 ms |

## 测试命令和环境限制

| 检查 | 结果 |
| --- | --- |
| `npm test` | 首轮 1,117／1,122 通过，Node 26 复跑 1,119／1,124 通过。两轮同样 5 项失败，分别来自 RealVoice 日期 3 项、Setup 优惠券 1 项、旧 Reorder 问卷 1 项。 |
| `npm run typecheck` | 通过。 |
| `npm run test:dtc:db` | 10／10 通过，使用隔离数据库。 |
| `npm run test:dtc:consumer` | 29／32 通过。 |
| `node ../HommioCustomerExperience/node_modules/@playwright/test/cli.js test -c .hommio-qa/flow-audit-consumer.config.mjs` | 消费者 Chromium 全部现有 5173 用例 121／125 通过。失败为 3 请求对比 2、账号断开面板关闭、渠道确认前五项导航、空清单推荐商品。 |
| Brand Hub Chromium 相关套件 | 主批次 37 通过、5 失败、1 因文件超时取消。补跑订单／集成 9／12，Quikr／Toki 6／8，导航和旧 Points 3／14，Survey 定向 4／5，Klaviyo 独立复跑通过。不同批次可能重复，数字仅代表执行记录。 |

三个已保存的隔离 QA 后台登录在当前 4180 均返回 401。该服务使用日常开发数据源，与这些账号原属的隔离项目不同。真实后台写入、生产集成及两端完整闭环仍处于待验状态。真机摄像头、麦克风和真实结账也需要各自的测试环境。

原始记录：[后台单测](../.hommio-qa/flow-audit-vitest-final.log) · [后台浏览器](../.hommio-qa/flow-audit-admin-tests.log) · [消费者浏览器](../.hommio-qa/flow-audit-consumer-all.log) · [实卡首屏计时](../.hommio-qa/flow-audit-consumer-performance.log)

## VOLTERRA DTC 已发布 Banner 按钮文字保存

- 复现。打开 Citrus Orbit 的 Edit → Creative，将 Button text 改为 Shop now，进入 Review 后选择 Publish → Confirm publish。
- 实际。Review 已显示新文案，提交后只提示「Could not save the banner.」。重新读取已发布配置，文案仍为 View product。随后确认共享库没有 `hommio_campaign.audience_groups`，保存前的重名查询因此返回 PostgreSQL 42703。
- 预期。只改按钮文字时可正常保存；若请求失败，提示具体原因并说明如何重试。
- 本次业务处理。只更新框选四条已发布 Banner 的按钮文字。后台逐条读回 Shop now、Active 及原商品链接。
- 修复复验。兼容缺少历史列的保存路径。已发布受众保留原名时可编辑 Banner，新增、改名及未发布草稿仍查重。真实库用回滚事务验证修改文案、拒绝重名和保留原投放范围。4180 核对 Add Filter 浅灰背景及点击后新增筛选。
