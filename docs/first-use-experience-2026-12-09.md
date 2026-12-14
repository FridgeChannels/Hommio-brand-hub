# Hommio 首次使用体验报告

2026-12-09 · Brand Hub 和磁贴消费者端 · 一次模拟品牌运营用户走查

## 我的第一反应

**你讲过各功能的用途以后，我能把单个页面用起来。让我停下来问你的，主要是两件事：我要的消费者结果应该去哪个页面改，以及我怎么确认它已经对这张卡生效。**

看到 Orders 我知道可以查采购数量和交付。看到 Banner 我知道要做一张活动图。真正开始布置消费者首页时，我自然会先去 Products，后来才知道这里管商品目录，Settings 里动态命名的 **More Fieldwork QA** 管首页下方的商品，**Banner** 管上方活动图，另有 **Preview** 可以看整个手机页面。这个关系解释一遍就能记住，但我在第一次找入口时需要你帮忙。

假设你在旁边给我的口头提示是：品牌买了一批磁贴，消费者碰一下进入对应渠道页面。我负责让他们看见活动、商品或问卷，再回后台看响应。你可以解释 DTC、Amazon、Batch、SN 和 Quikr 各是什么。具体点哪里、按钮做什么、操作后怎么看结果，由我自己找。

## 从登录开始，我实际怎么走

| 任务 | 我在浏览器里的操作和反应 |
| --- | --- |
| **登录和首页** | 空表单有必填拦截，故意输错显示 **Invalid login credentials**。从带状态筛选的订单地址进入，登录页保留了原地址。登录页只有 Email、Password 和 Sign in，拿到账号就能用，忘记密码或没有账号时页面没有指路。受控登录后的首页是 Analytics。右上角能看到渠道，数据来源未就绪有独立文字，我没有把它当成零。不过第一次进来，我更想先知道店、磁贴和消费者页面现在能用到哪一步。 |
| **Orders → Batches** | 搜不存在的订单得到空结果，清除后点进 **ORDER-8802**，看到数量 89、交付状态和关联批次。打开 **B01** 查看卡片记录。订单号也能把我带回对应订单。这条路符合我的预期。无任何批次时页面仍说 **No matching batches** 并要我清筛选。没有设置筛选的我会误以为选错了条件。 |
| **Banner** | 我能沿 **Basic Information → Audience → Creative → Review** 开始创建。空着点 Next 会明确要求输入 Banner name。列表的 **Default Banner** 就地说清仅在活动图都不匹配时显示，这比让我去找规则页好。需要你解释的是 **Matched Magnet** 的计数单位、**Priority** 在同一张卡命中多张图时的作用，以及 Review 中看到的样子是否就是指定磁贴上的实际顺序。受控回归点通了草稿发布确认、受众重名定位和 Review 中的目的地。 |
| **Survey** | **Add question → Write your own question** 加了一题两选项，进入配置。没题目时继续按钮置灰。流程分步能跟上，但题库、排期、受众和奖励都要懂一点才能发布。到 **Survey points** 时，我知道它关乎奖励，仍需要被告知具体分值在哪里设、保存后怎么回到这份问卷。受控用例实际走过 **Survey 草稿 → Points 改奖励 → 发布**，也走过独立手机问卷预览。 |
| **Products → More** | 用 SKU 搜索，目录从两条缩到一条。打开 **Sync products** 弹窗再取消。Products 本身容易理解。第一次要改消费者首页商品时，我还是会先留在这里找排序或上架按钮。实际需要去 Settings 找带品牌名的 **More**，选择已连接店铺的商品集合。这个选择会保存，操作的影响范围应在选之前说明。Amazon 切过去后目录字段变成 ASIN、Marketplace 等，两个渠道的任务语境明显不同。 |
| **Quikr** | 点 **Add User Intent** 打开 **Add Intent**。表单里的 Keywords、Destination name、Destination URL 让我明白最终是给消费者一个链接，但我仍要停一下确认：用户自己说的话、我配的意图、顾客看到的名字分别是什么。弹窗明确写了保存会发布，动作后果清楚。已有条目的 **Needs link** 也比一个空白表格格子明确。 |
| **Community** | Discovery 和 Content Library 能理解为找内容和管内容，点进内容库后可以按平台切。空态告诉我同步后才会出现帖子，但没有告诉我当前该看哪个规则或进度。Amazon 还有 Consumer Preview，受控用例走过来源、评价库和预览。要解释一次为什么两个渠道有不同内容来源。 |
| **Recipes** | **Create Recipe** 能找到，首图、食材、步骤分开填。空表单点 Publish，页面在配方名、图片、用时、食材等字段旁给了具体反馈，知道怎么改。第一次填时，我会下意识先点 Preview 检查手机效果，页面要先保存才可以；保存草稿是这里一个有明确提示的前置步骤。受控回归验证了已存食谱预览和份数换算。 |
| **Coupons、Points、Membership** | DTC 未绑定 Toki 时从 **Coupons** 看券库存、从 **Points** 配获取及兑换。实际点了兑换规则页签。受控已连接状态展示了会员等级和权益，Toki 状态可继续去集成详情。运营人要理解「导入或发行券」「赚多少分」「奖品由谁管理」是不同任务。连接前后侧栏在 Coupons 与 Membership 间切换，同事之间最容易发生「我怎么没有你说的那个菜单」。Amazon 后台还能看到 Coupons，测试卡底栏只有四项。第一次用时我会问 Amazon 后台这张券到底在哪给消费者看。 |
| **Brand identity、Preview、Integrations、Account** | Brand identity 的用途从标题和说明就能认出。编辑和写入需要真实账号复验。Preview 上有 **Cardholder profile**、**Audience** 和手机框，我还需要区分这是按条件模拟、预览当前对象，还是看一张指定卡的生效结果。Integrations 能区分 Shopify **Connected**、Toki **Not connected**、Klaviyo **Token refresh required**。我先在 Shopify 名称上找入口，实际从三点菜单里的 Settings 才能打开配置。Account 显示账号角色，点 Log out 回到登录页。 |
| **切换渠道和桌面布局** | 受控会话从 DTC 切 Amazon，再切回 DTC，逐项看到侧栏差异。订单导航和搜索在 809、1280、1920 px 以及 1150 px 下的 150% 缩放模拟均可达，页面无整体横滚。页面级标题若能把渠道和对象一起带上，我从不同入口进入同名页面时会更有把握。 |

登录后后台用真实页面和受控测试数据。订单 89、B01 和 Analytics 指标均为测试值。Setup Status 当前没有常驻侧栏入口，独立回归走过状态读取和刷新。入口报错与缺数据的判定见下文。 [后台操作记录](../.hommio-qa/first-use-walkthrough.json) · [订单与集成补查](../.hommio-qa/first-use-deep.json) · [Analytics 首屏](../.hommio-qa/first-use-analytics.png)

## 换成消费者，我感受到什么

- **DTC**。用登记测试卡打开 For You，能看到活动商品、价格、购买入口、Use Coupons 和更多商品。底栏切到 Shopping List，实际看到已有清单和已购区，能进入有三道菜的 Recipes，点开蓝莓隔夜燕麦看到份数、食材和步骤。清单与菜谱是我最快理解的一组功能，进入后就知道自己能做什么。
- **Quikr**。直接看品牌后台的名字，我不会知道这是「帮我找商品或服务」。手机首屏的 **What are you looking for?** 加快捷项把用途讲清楚了。DTC 点 **Find a bar** 后看到五款商品。用 Amazon 卡点 **Find a product**，得到两款结果，但两款都不可用，没法完成去购买的任务。
- **Community**。DTC 当前测试卡有可读内容和关联商品。部分测试帖标记 **Original post unavailable**，可以继续看卡片内容，但无法验证去原帖。Amazon 测试卡显示 **No posts yet**，属于当前样本空态。
- **Coupons 和 Earn points**。DTC 钱包能读到可用券数量，入口既出现在首页，也在底栏，找起来容易。在 **Earn points** 我看到测试券已存 80／100 分，点 **Get coupon** 后才发现它打开 **Unlock** 的赚分任务页，里面有问卷、加清单和看菜谱。这个按钮让我以为点一下就能领到券，实际还有 20 分要赚。
- **Amazon**。底栏按实际渠道只有 For You、Shopping List、Quikr、Community。购物清单空态会提示从上方添加，Recipes 明确提示还没有菜谱。这两个空态比后台的「清筛选」更能说明眼下发生了什么。

测试时保留消费者正式 UI 和 4180 返回的登记卡业务数据。因 5173 当前代理配置问题，仅在测试浏览器把消费者 API 读请求转到 4180。写入请求在测试会话内拦截，未下单、领用真实券或提交正式答卷。 [消费者操作记录](../.hommio-qa/first-use-consumer.json) · [DTC For You](../.hommio-qa/first-use-DTC-For-You.png) · [Amazon For You](../.hommio-qa/first-use-Amazon-For-You.png) · [DTC Recipes](../.hommio-qa/first-use-DTC-Recipes.png) · [菜谱详情复点记录](../.hommio-qa/first-use-consumer-followup.json) · [解锁任务](../.hommio-qa/first-use-earn-points.json)

## 卡点与复现

| 优先级 | 怎么遇到 | 看到什么、影响什么 |
| --- | --- | --- |
| **P0 · 本机联调** | 原配置直接打开 DTC 测试磁贴 → Try again | 两次操作都停在 **Could not load this page**，读卡请求返回 HTTP 500。同一登记卡直读 4180 返回 200。5173 当前配置指向已停用的 8082。这个问题挡住本机原样演示，发布环境是否受影响需要单独核对。 |
| **P1 · Amazon 购买断点** | Amazon 测试卡 → For You，或 Quikr → Find a product | Chocolate Sea Salt 和 Peanut Butter Cup 都显示 **Unavailable**，没有可继续的购买地址。前端正确挡住无效目标，但这张卡的购买任务确实走不下去。应先核对两个商品的可用目的地及该渠道的数据来源。 |
| **P1 · 整卡预览底栏** | 受控 Chrome 打开 Settings → Preview → 点手机底栏 Quikr | 定向浏览器检查两次在同一步失败。Quikr 在页面结构里，但点击时在可视区外。独立的 Quikr 预览能搜索、打开已配链接并得到无匹配反馈，失败发生在整卡框的跨页操作。真实商户会话下、不同窗高及手动滚动路径仍需复验。 |
| **P2 · 后台首开没有操作方向** | 新手进入 Analytics，看到 Awaiting data source，接着想开始配置 | 能看出缺数据，难判断应该连接 Shopify、等待同步，还是还没有活动。首页两张大卡的空白面积突出，数据缺口的下一步没有同样显眼的提示。 |
| **P2 · 导航按后台对象组织，第一任务按消费者结果组织** | 想让持卡人看到某张图、某组商品和某个优惠 | 在 Banner、Products、More、Coupons、Points、Preview 之间来回找。理解目录和首页展示后，这些页各自都能用。首用成本主要出在入口之间。 |
| **P2 · 优惠券按钮和点击结果有落差** | DTC Coupons → Earn points → 锁定券 Get coupon | 页面跳出赚分任务，我以为会领取。已经有进度和剩余积分，可让动作直接告诉我下一步是去解锁。 |
| **P2 · 状态和指标名称需要进一步解释** | 无订单或批次、第一次设置 Quikr、看转化报表 | “No matching”把没数据说成筛选没命中；“Matched Magnet”需要解释是不是去重卡数；“DTC jump”“Conversion rate”在页面上主要是跳转与点击的比值，我第一眼容易理解成成交率。 |

[原配置消费者错误画面](../.hommio-qa/first-use-consumer-original.png) · [预览定向复跑](../.hommio-qa/first-use-targeted.log)

## 如果只先改三件事

1. **把「预览 → 对的卡 → 实际能操作」连起来。** 修整卡框的导航点击。预览入口明示当前渠道、预览对象和取用的保存状态。发布后给一个可直接打开的结果入口，让我能核对实际显示和购买链接。
2. **把第一次配置的路径摆到数据缺口旁边。** Analytics 可保留首页。缺该渠道目录、连接或磁贴时，告诉我现在缺哪一项，并从提示直接进入对应页。选择 More 的商品集合前说明它会展示在消费者 For You 的哪一块。
3. **优先处理到达了却做不下去的地方。** 本机关联到正确 API 后，再用有有效商品地址的 Amazon 测试卡走完整跳转。区分尚未配置、筛选无结果、读取出错三种空态，并在对应位置放一个能推进的动作。

## 首屏与证据边界

DTC 消费者端使用 390 × 844 Chromium，每次新浏览器上下文，读 4180 的真实非空测试卡字段。两轮直达和底栏切入共 20 次，均在 1 秒内。最接近阈值的是 Shopping List 切入，980 ms。这个结果使用测试会话的 API 转发，后台真实首屏与部署环境不在这组数据内。

| 页面与可见字段 | 直达，两轮 | 点击底栏切入，两轮 |
| --- | ---: | ---: |
| For You · 首张 Banner 图片 | 511 / 525 ms | 479 / 397 ms |
| Shopping List · 已存条目数 | 514 / 514 ms | 299 / 980 ms |
| Quikr · 第一个已配置快捷项 | 530 / 548 ms | 600 / 597 ms |
| Community · 第一条帖子的标题 | 408 / 481 ms | 547 / 564 ms |
| Coupons · 可用券数 | 394 / 413 ms | 664 / 664 ms |

- **后台账号**。干净会话、失败反馈和深链行为在实际服务上验证。现有隔离 QA 登录资料属于另一套认证数据源，成功后的后台任务使用浏览器测试夹具覆盖。真实商户保存、授权、发布和权限隔离没有在本轮重新验证。
- **跨端动作**。实际打开两个渠道登记卡并走过底栏。真实付款、核销、积分入账、第三方 OAuth、麦克风、实物 NFC 和真实场景数据回写均未验。旧版 Reorder 独立链路也未走，本轮以当前 Brand Hub 菜单和对应磁贴体验为范围。
- **浏览器回归**。初跑 89 条，55 通过、34 失败，其中包含引用已停用的 4178、8081 和旧界面断言的用例。定向复跑 12 条，9 通过。3 项失败分别是整卡 Quikr 点击、Membership 请求次数预期 1 实际 2，以及 Products 同步弹窗样式断言。Products 的基本操作可用，宽屏初跑通过而定向批次一处样式断言失败。后两项保留复验，未当作用户流程卡死。
- **复跑入口**。后台走查运行 `node .hommio-qa/first-use-walkthrough.mjs login admin actions`，消费者运行 `node .hommio-qa/first-use-walkthrough.mjs consumer`。测试脚本、原始记录和截图位于本机已有的 `.hommio-qa`。本轮仅输出报告，无应用实现变更。

[消费者计时](../.hommio-qa/first-use-consumer-timing.log) · [初跑日志](../.hommio-qa/first-use-regression.log) · [定向复跑日志](../.hommio-qa/first-use-targeted.log)
