# My coupons · Earn points 实施计划

**进度 80%** · 2026-12-07，已完成开发、隔离验证和共享库迁移，真实店铺验收待完成。

持有已登记 DTC 磁贴的消费者，从 My coupons 打开 Earn points 后，能看见本品牌现在对自己开放的任务、奖励、完成进度和再次得分的时间。消费者完成动作后，页面显示已到账、等待确认或本次无分。任务进度、积分余额、领券资格各自由服务端事实决定。

[可操作页面样例](design/my-coupons-earn-points-preview.html)

## 现状和代码入口

- **品牌配置。** [Points 表格](design/brand-hub-v1.1/points.js#L7) 和 [Points API](../src/api/admin-points.ts#L165) 读取原始动作库、启用状态、分值、每日和累计上限。普通问卷分值在 Survey 逐卷发布。运营端的事件名称用于配置和分析，消费者端需要面向实际操作的文案。
- **消费者展示。** [CardAccount.tsx](../../HommioUserExperience/src/features/member/CardAccount.tsx#L253) 在 Earn points 同时挂任务列表和 Hommio 券；[EarnChallenges.tsx](../../HommioUserExperience/src/features/member/EarnChallenges.tsx#L66) 读取 /earn-surveys 和 /me，目前没有通用动作目录或剩余资格读取。实看 MOSH QA 卡，任务区只出现 Shopify 连接，未见普通问卷或其他积分任务。
- **批注中的 0/0。** [OfferTasks.jsx](../../HommioUserExperience/src/features/coupons/fc/components/OfferTasks.jsx#L128) 先绘制领券进度，[CardAccount.tsx](../../HommioUserExperience/src/features/member/CardAccount.tsx#L296) 随后写不可领提示。实卡同时显示 0 pts to go、0 / 0 pts 和 This coupon is currently unavailable。已定位显示条件，这张 QA 券返回不可用的具体发券条件待独立复查。
- **动作到积分。** [消费者 API](../src/api/consumer-cards.ts#L290) 处理普通问卷、钱包、菜谱计时和卡事件。[Hommio 结算](../supabase/migrations/20261204050310_hommio_tap_priority.sql#L22) 检查已发布规则、资格、限次和去重。购物清单随实际新增结算，绑定从同卡同店 OAuth 成功判定，余额和券读 /records。Toki 原生活动经过[规则同步和待投递记录](../supabase/migrations/20261205074237_hommio_toki_activity_events.sql#L118)，以供应商回执确认积分。
- **购买。** [StorePage.tsx](../../HommioUserExperience/src/features/store/StorePage.tsx#L59) 在 Buy now 发送 purchase_cta_click，已发布的旧规则同日每商品可发一次，另套品牌每日上限。[Shopify 支付服务](../src/services/shopify-order-payment.service.ts#L25) 已有验签后处理支付通知的入口，当前结果是同步券核销，也接受部分支付更新。购买积分须独立判断完整付款。Shopify 提供订单及退款主题，同一业务事实可收到多次投递。[Shopify 订单通知](https://shopify.dev/docs/api/webhooks/latest#list-of-topics-orders/paid) · [投递去重](https://shopify.dev/docs/apps/build/webhooks/verify-deliveries)

## 品牌开关与两种发分路径

- **开关由品牌维护。** 对 Brand Hub 管理的积分动作，品牌在 Resources → Points → Points Earning Rules 设置分值和上限，勾选 Enabled，经 Review changes → Publish changes 后才能成为消费者有奖任务。草稿、留空、未启用、停用或无有效正分值的动作不展示奖励，也不发新分。取消 Enabled 并发布后，服务端停止接收新奖励资格，旧页面也必须重新检查。保留原有购物、浏览或账号连接入口。普通问卷的配置和开关沿用 Campaigns → Survey 的逐卷分值、发布、暂停、排期和人群资格。
- **Hommio 管理积分。** 品牌发布的规则生效后，Hommio 按 DTC 卡校验真实动作、限次和去重并写入本卡账本。余额读取账本，符合条件的访客也可赚取卡积分。界面在确认入账后显示已赚分值。
- **Toki 管理积分。** Brand Hub 仍是这批 Hommio 动作的规则和 Enabled 开关入口。发布后系统把品牌配置同步成对应 Shopify 店铺的 Toki 活动。消费者有奖任务还需对应活动当前发布版本完成同步、同店 Shopify 顾客登录且匹配 Toki 会员，并由 Toki 按活动规则确认奖励。待同步或同步失败的版本不向消费者承诺奖值。动作完成但供应商结果未确认时，可显示进度和待确认状态，积分和余额读取 Toki 确认结果。Toki 断线时提示暂不可用，已选来源仍为 Toki。供应商独立运营的原生任务和兑换由 Toki 管理，无须复制成 Brand Hub 的动作开关。

验收按同一个动作贯穿品牌和消费者：未启用 → 只勾选未发布 → 启用并发布 → 真实完成 → 停用并发布 → 从旧页面重试。Hommio 应仅在有效期间按卡入账一次。Toki 加测待同步、同步成功、同卡访客与两位不同顾客、供应商回执确认前后和断线；已受理的动作按原记录核对，同一动作只确认一笔奖励。

## 消费者页面

2026-12-07 确认最终入口。Coupons 只放已发券和历史；Earn points 首屏放尚未领取且可获取的券。Get coupon 打开该券弹层后才显示本卡当前动作、进度、Shopify 账号和适用问卷。下方关于任务排序的说明应用于弹层，原型的页级任务列表留作早期设计参考。

页首显示品牌和已确认余额，有月度目标时在余额下突出进度。Earn points 按「现在可做 → 下次何时能赚 → 已完成／待确认」组织。每条给一个清晰动词、真实奖值、剩余进度或可用时间，以及最多一个主要操作。一次性任务完成后收进记录。仅发布、符合身份与投放、结算可用且有具体入口的任务公开。达限时原内容仍可访问，任务行说明下一次得分时间。未配置绑定奖励时，连接入口只说明会打开哪家品牌店的账号，以及登录后能做什么。

**示例文案。** “Open your magnet on 4 days this month · 3 of 4 days · 1 more day to earn 5 pts”。当天资格用完时显示 “You earned today’s point. Open again after 4:00 PM.” 服务端提供重置时间，浏览器按本地时区显示。样例使用建议的新口径。当前月度按 UTC 自然月累计页面打开次数。

**券包。** Coupons 负责已领及可领优惠，Earn points 可提供去看优惠的入口。可领零门槛显示 “Available now”；确实可解锁且积分不足显示 “12 more points to unlock”；已领、库存不足、过期优先显示对应状态，旧深链也按状态展示。领取时服务端复核。Hommio 的现行门槛领取保留余额，Toki 的兑换资格、价格和扣分由同店钱包确认。余额读失败或尚未拿到时显示相应状态。

## 当前动作库到消费者任务

每项都以品牌发布的分值、消费者资格和可验证的动作作为显示奖励的前提。

1. **Open card → Open your magnet.** Hommio 同卡每 UTC 日最多计一次；Toki 按签名登录会员及已同步的供应商规则。显示今天是否得分和可再得分的时间。同次首开获奖后，显示普通开卡的实际剩余资格。
2. **First NFC Tap → Open your magnet for the first time.** 现行证据是首次打开登记页。Hommio 按卡，Toki 按登录会员。首次奖励与同次普通开卡互斥，首次打开仍计入当月进度。首开通常已经在进入 Earn points 前发生，优先放在完成反馈。
3. **Tap at least 4 times per month → Open your magnet on 4 days this month.** 当前刷新也可推动月度次数，月度奖励每月一次，可和当天奖励叠加。建议改为至少 4 个不同 UTC 日期，同日重复访问的进度保持原值。建议次月起用新口径，保留本月口径和历史已到账积分。
4. **Click recommended product → Explore featured products.** 当前按商品和日期去重，点击不同商品可继续获得积分。建议停止新的裸点击奖励，保留推荐入口和点击分析；已有发布规则需按确认的日期收口。
5. **Purchase CTA Click → Shop eligible products.** 建议另建 purchase_completed。核验同店完整付款、合资格商品和归因，一笔订单最多奖一次。页面说明 “Points after payment is confirmed”。付款、归因及退款等验收通过再展示奖励。现行点击规则要确定停止日期。
6. **Claim coupon → 查看 Coupons。** Hommio 旧分值只随首次成功分配，Toki 由供应商管理。建议默认无领取返分，尤其排除积分解锁券。若保留例外，仅限明确的独立活动券和一次性分配，审核领取返分可否连续解锁其他券。
7. **Add shopping list item → Add something to your shopping list.** 现有实际新增与积分同事务，同一操作重试去重。删除再加、同义项、批量添加需业务去重。建议按归一条目和有效周期限制，初始每天最多一次有奖新增，并保留品牌可发布的总上限。
8. **Complete Survey → Take [survey title].** 按排期、本卡、人群和重填规则显示，分值来自该卷配置。提交后显示已完成、确认中或下一次可做日期。校验必答、并发和过期旧表单，重试沿用提交操作号。普通问卷和 Campaign 自动发券走各自资格与回执。Toki 有奖卷先验证同店会员。
9. **Content Completion → Read a recipe.** 只推荐该卡可访问的已发布菜谱。沿用连续前台 5 秒及服务端计时，同一篇只记一次并套额度。读过可继续回看。
10. **Shopify Integration → Connect your [Brand] account.** 支持可连接、已连接和暂不可连接。仅实际成功授权同店账号视为完成，已发布且首次仍有资格才显示 +pts。Hommio 游客可继续用卡积分，Toki 用连接确认个人会员。授权返回原卡和 Earn points，退出或换户清除上一人状态。
11. **Subscription。** 现有正式动作表排除，等首次成立事实、顾客身份和收分归属可验证后再考虑。

## 服务端状态和防刷

- **任务资格从服务端读。** 扩展现有 Earn 首读，或增加同卡 GET /earn 复用原有查询。返回来源、任务 ID、状态、分值、进度、入口、下次资格时间和最近回执摘要。至少覆盖可做、需连接、窗口已满、已完成、待确认、暂不可用。账本、券目录与重任务可并行或延后。按品牌、渠道、SN、当前设备的验证身份隔离读取，处理换户及旧响应。实际写入重新校验当前发布规则、对象资格和剩余额度。
- **Hommio 与 Toki。** 已有固定来源表 hommio_points_provider；品牌 Points 和部分读取仍以 Toki 集成 ready 推断，数据库另有防切换约束。建议钱包、任务和结算统一读持久选择，另以连接健康展示暂不可用。Hommio 按品牌／DTC／卡，Toki 按品牌／同店／当前验证会员。测试同一会员多卡一致、同卡换人隔离，游客历史不补计。待入账用已有事件和供应商回执确认。TOKI 官方支持原生下单奖励和自定义活动，实店确认同一购买只走一条奖励路径，同时验证退款逆向能力。[TOKI 奖励类型](https://www.buildwithtoki.com/docs/merchants/rewards-program/creating-rewards)
- **请求去重和事实去重。** 用操作 ID 吸收网络重试，再用每卡每日、每会员每月、问卷周期、菜谱、同店订单或券分配等业务键限制实际奖次数。在同一事务复核上限和事实。两台设备并发、发布改分、暂停恢复和跨页都沿用原记录。每日次数、任务累计积分上限、进度分别计算；只差少量到上限时显示实际可得分值。
- **订单与退款。** 首期建议同店验证顾客、明确归属、合资格商品且全额付款，每店每订单一笔。Hommio 同顾客多卡需要验证结账归因并确定唯一 SN，无归因、缺身份、他店订单和部分支付均不计；Toki 对应同店会员。全退、取消及拒付的冲销，已花积分和已领券的处理办法需要确认。部分退款建议判断合资格商品是否仍满足奖励条件。测试付款／退款乱序、同订单多种通知和跨店。
- **刷新与故障。** 页面区分已参加、待入账和已到账。Toki 断线提示暂不可用，刷新可确认结果；已答用户可看提交状态。UTC 重置由服务端判定，本地时区只负责文案。下次打开、操作成功和退出登录时用正确身份刷新，余额以确认结果为准。

## 实施与验收

- [x] 🟩 **阶段 1 · 现状定位与样例。** 已追查两仓、读取当前 MOSH 页面并验证定向基线。样例采用演示分值和状态。
- [x] 🟩 **阶段 2 · 规则和失败测试。** 已跑接口缺失、任务进度、券 0/0、订单处理缺失的红测。十二月沿用打开次数，从 2027-01-01 UTC 起按不同日期。关闭裸点击和领券返分，购物清单为默认日限一和同名归一去重。
- [x] 🟩 **阶段 3 · 任务读取和消费者页面。** 已接动作读回、问卷和账号入口、任务状态、条件券进度。浏览器走通达限、旧券链接、访客授权入口、同卡换户及 Toki 未确认反馈。
- [x] 🟩 **阶段 4 · 隔离结算和付款流程。** SQL 验证 Hommio 完整付款、同店归因、同单重复、退款撤回，以及 Toki 开关、同步、待确认和会员隔离。Chrome 验证 Buy now 带结账归因，点击后余额保持原值。Toki 购买用供应商原生能力，Brand Hub 关闭 Hommio 已付款动作，避免两条路径同时计分。
- [ ] 🟨 **阶段 5 · 真卡验收。** `fridgechannel` 已登记 `20261207163000`，共享库可读取 MOSH 和 Tuft & Paw 注册卡。需在真实非空 Hommio／Toki 品牌记录冷开／切入计时，并核对真实同店 checkout 属性、商家通知、退款及 Toki 入账余额。[功能变更记录](feature-change-log.md)保留迁移和隔离验证证据。
