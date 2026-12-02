# Campaign Banner 与问卷自动发券开发方案

## 目标

品牌运营可以发布带一张图片和一个链接的 Campaign，并可配置完成问卷自动发放一张指定券。持卡人看到按活动优先级排列的最多五张 Banner，完成符合条件的问卷后在券钱包看到已发放的券。

以开发清单的「Campaign Experience · Banner 与问卷发券」为准。下述界面、交互、存储和发券边界是实施提案。每步先编写和运行失败用例，再实现并实际走查。 [开发清单](../development-list.md)

## 架构与现状

品牌库继续保存活动、受众和内容。服务端根据 SN 取得品牌、渠道和箱卡关系，统一解析该卡命中的生效活动。消费者首页和品牌预览共享 Banner 渲染。正式提交问卷的服务端入口负责判断奖励并调用现有发券能力。

| 环节 | 已有基础 | 本次需要补齐 |
| --- | --- | --- |
| 4178 编辑器 | 四步向导、商品资源选择器、活动优先级、已保存的活动草稿 | Experience 收敛为 Banner 和问卷发券，显示草稿的实时合成结果 |
| 正式后台 | 已鉴权的 Campaign Admin、受众匹配、`hommio_campaign`、`hommio_content_block` | 服务端存储优先级、新配置校验和原子发布。当前生产内容合同仍要求 `hero`、`recommended_products`、`offer` |
| 消费者首页 | `Recommendation` 的首页内容，以及消费端嵌入预览的握手和配色 | `CampaignDelivery.tsx` 展示正式卡片接口的 Banner 数组，保留原首页作为默认内容。预览可传入草稿图 |
| 问卷与优惠券 | 已有 `submission_id`、问卷校验、DTC 发券码池与券钱包 | 消费端正式交卷入口、问卷奖励与可发行券的映射、发放幂等及钱包回读 |

相关代码见 [4178 Campaign 编辑器](../design/brand-hub-v1.1/magnets.js)、[正式 Campaign API](../../src/api/admin-campaigns.ts)、[问卷提交与校验](../../src/api/admin-surveys.ts) 和 [DTC 现有发券服务](../../src/coupons/assign-coupon.ts)。消费端文件位于 `HommioCustomerExperience`，使用 React、Vite 和 Playwright。品牌端使用现有 TypeScript、Node、Supabase 和 Playwright。

## 1. 先走通 4178 运营配置和草稿预览

运营沿用 **Basic Information → Audience → Experience → Review & Publish**。Experience 只提供以下两组配置。

1. **Banner**。运营上传完成的图片，或点击生成按钮让平台使用内置提示词生成。编辑器预览 3:4 竖图并填写一个跳转链接。正式后台复用图片存储与品牌、渠道资产校验。既有图片保留内容，换图即更新草稿预览。AI 由服务端 `OPENAI_API_KEY` 启用，可通过 `CAMPAIGN_BANNER_AI_PROMPT` 设置平台提示词。
2. **问卷发券**。运营可跳过整组。启用后同时选一份问卷和一张可发放的券，摘要显示完成问卷将自动发哪张券。选到已绑定且生效时间重叠的问卷时提示对应活动。First Screen、Utility、Coupons、Belonging 和 Points 的独立配置行从 Campaign 编辑器移除。

**实时预览**按一张代表性样例卡和一个模拟时间展示结果。使用当前草稿替换这条活动后重新排列同一张卡的 Banner，并直接渲染图和位置。Review 保留受众、排期及资源校验，展示最终图片、跳转链接和问卷发券绑定。模拟提交只用样例结果。

涉及 `docs/design/brand-hub-v1.1/magnets.js`、`magnets.css`、`consumer-preview.js`、`magnets-parity.check.cjs`，以及消费端 `src/features/CampaignDelivery.tsx`、`src/lib/brandHubPreview.ts` 和 `tests/campaign-delivery.spec.ts`。预览握手保留开发环境限制、指定来源校验和独立的草稿数据。正式页面数据由卡片读取接口提供。

先写浏览器失败测试。上传一张图、保存并重开，然后用 AI 结果替换。失败时保留原图，替换时保留链接。问卷或券缺一时发布校验提示相应字段。活动列表实际打开后检查已发布图片，消费者 9:16 画面继续使用选定的单张图。

## 2. 发布 Campaign 并交付五位 Banner

1. 给 `hommio_campaign` 补优先级，使用 `hommio_content_block` 持久化 `banner` 和可选的 `survey_coupon_reward`。建议字段为 Banner 的 `productIds`、`imageUrl`、`alt` 和 `targetUrl`，以及奖励的 `surveyId` 和 `couponId`。继续使用现有活动状态和受众规则。已发布活动另存当前草稿，下次发布时用一次数据库事务更新活动、受众和两块内容。将数据定义及兼容处理写入 `docs/hommio-schema.md`。
2. 正式后台重用已有鉴权和按渠道读取的商品、问卷及券目录。发布时要求图片已生成、链接可用，以及资源均属于当前品牌与渠道。对同品牌、同渠道、同一 Survey ID，在发布事务中串行检查生效时间重叠的绑定，确保两个并发发布只能有一个成功。改期和恢复活动时沿用同一检查。旧活动按旧格式可读。运营补齐 Banner 后可发布到新版轮播，只有显式配置问卷券绑定的活动才参与自动发券。
3. 在 `docs/consumer-integration.md` 约定的 `GET /api/consumer/cards/:sn` 提供 `banners` 数组。从受众和生效时间均满足的已发布活动取有 Banner 的活动，按优先级数字从小到大排序，最多返回五条。消费端轮播按返回顺序展示，图片和一个链接组成一张 Banner。商品链接沿用服务端的渠道归因。少于五项时展示实际数量，零项时走原首页默认内容。

涉及 `src/dashboard/components/brand-campaign-editor.jsx`、`src/brand-console/admin-campaigns.ts`、`src/api/admin-campaigns.ts`、`src/api/brand-store.ts`、`src/repositories/hommio-brand.repo.ts`、`src/index.ts` 和相应 Supabase 迁移。用 `tests/dashboard/admin-campaigns.test.ts` 先证明当前缺少配置合同与优先级排序，再加卡片读取 API 测试，覆盖六条命中取前五、仅有两条、空结果、活动起止、渠道及品牌隔离、草稿与发布冲突。用消费端 `tests/recommendation.spec.ts` 验证真实轮播顺序和跳转。

## 3. 正式提交后自动发券并回读钱包

1. 接上 `POST /api/consumer/cards/:sn/surveys/:surveyId`。复用 `src/brand-console/admin-surveys.ts` 中的问卷、受众和验证规则，接到已存在的 `submission_id` 持久化能力。服务端从卡与可验证的会话获取身份，按正式提交时间判断规则。活动绑定的问卷仅向未正式提交该 Survey ID 的卡提供填写入口，提交成功立即收起。此前通过其他入口完成的正式答卷也计入完成。问卷预览、无效提交及不匹配活动的提交均不给奖励。
2. 正式交卷和应发奖励记录同一事务落库。对同品牌、同渠道、SN 和 Survey ID 保证最多一次有效提交，即使并发请求携带不同请求标识也只接受一份答卷。奖励按首次提交记录幂等发放，之后的重试回读已有结果。对已有数据库发券路径，在事务内复用券码分配及结果落库。来源发行需外部请求时，再在已有可追踪、可幂等的发行能力验证后接入。发行状态分为待发、已发和失败。待发或失败时，后续发放沿用原答卷。
3. 以 `hommio_coupon` 做品牌与渠道校验，并验证目录条目能映射到真实发行来源。建议先用已配置 DTC Shopify 券码池实走一条。复用 `src/coupons/assign-coupon.ts` 的独享码与共享码分发能力及 `task_completed` 原因。Toki、Amazon 目录存在可展示条目时，须用真实来源证明可以分配券并在钱包回读，再纳入自动发券可选项。现有积分和券兑换各走原流程。
4. 提交页根据服务端状态显示实际发券结果。已发后刷新 `HommioCustomerExperience/src/features/coupons/wallet.ts` 所用券钱包，用户能按原券使用规则消费。失败或暂未发放时说明状态，重试回到同一提交及对应奖励。

涉及 `src/index.ts`、`src/brand-console/admin-surveys.ts`、`src/repositories/hommio-brand.repo.ts`、`src/repositories/hommio-coupon.repo.ts`、`src/coupons/assign-coupon.ts` 和新发放记录的迁移。消费者接入 `HommioCustomerExperience/src/features/Survey.tsx` 及券钱包。先在 `tests/dashboard/admin-surveys.test.ts` 和 `tests/coupons` 补有效交卷发券、无匹配、并发重试复用发放记录、库存不足后重试、兑换状态独立等失败用例，再用消费者测试验证提交、钱包回读、再次打开钱包和实际使用跳转。

## 待确认的业务口径

| 情况 | 建议 |
| --- | --- |
| 同优先级的活动同时命中 | 沿用 4178 在重叠时阻止同优先级发布的做法，避免 Banner 顺序不明 |

## 交付验收

- 4178 和正式编辑器均以活动名、已配置的 Banner 商品或图片、指定问卷与券名作为对应首屏业务字段。分别测无业务缓存的直达、活动列表点击及打开 Experience，从导航或点击到对应值实际绘制均须一秒内。桌面和手机记录数据字段、渠道和耗时。
- 消费者用能命中至少六条活动的卡验收前五位置和链接，再用另一张卡及活动前后时间复核资格。尝试并发发布两条同问卷、时间重叠的活动，确认只发布一条。用有效答卷核对实际发券和钱包里的券，完成后刷新、重新开卡、从旧链接打开及并发提交时均按首次提交认定已完成，券只发一次。生产环境记录非空目录、券来源及实测结果，样例验收单独标明。
- 品牌仓库运行 `npm test -- --run tests/dashboard/admin-campaigns.test.ts tests/dashboard/admin-surveys.test.ts tests/coupons` 和 `npm run typecheck`，预期通过。4178 用 `BRAND_HUB_PREVIEW_URL=http://127.0.0.1:4178 node --test docs/design/brand-hub-v1.1/magnets-parity.check.cjs` 中相关专项用例实走。消费端用 `npm run build` 和 `npm run test:e2e -- tests/recommendation.spec.ts`，再运行新增的问卷发券旅程测试。实现与验收证据追加到 `docs/feature-change-log.md`。
