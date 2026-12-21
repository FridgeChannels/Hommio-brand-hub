# P0-A · H06b 家庭操作日志核对与补采

2026-12-21。设计和两仓实现完成，本机专项通过。没有部署或补写旧数据。只使用 B02 尾号 E9DA 的本机事务夹具。上次清理后缺少证据的 3 月访问仍为未知。

## 品牌可以核对哪些事实

|事件|如何读取|不能据此判断|
|---|---|---|
|product_loaded|For You 商品列表或当前商品 Banner 挂载。按 viewId、位置和商品核对。列表保留可解析的 price 和 packSize，Banner 仅采格式合规的价格。|是否可见，是否被阅读|
|product_impression、banner_visible（已有）|商品和 Banner 的合格曝光。前台、可见面积至少一半、16 点中至少 8 点命中并持续 1 秒。|消费者主动关注|
|product_visible_time|每个达到门槛的可见时段记录 durationMs。遮挡、离开、切后台或组件切换会截断时段。同一商品可有多段，按页面、位置、商品汇总，不能累加成曝光次数。|是否喜欢、是否读完|
|surface_scroll、product_rail_scroll（后者已有）|前者按前台时段记录有输入且实际纵向移动的首次滚动。后者是原有商品栏横向滑动。|阅读了具体价格|
|quikr_input、quikr_reply（扩展）|按 turn 关联。输入方式 inputMode，返回项数 resultCount，有结构化事实时另记 answerState。not_listed 表示回答缺少数据，partial 为部分缺少，listed 表示列出了值。|没列咖啡因不等于不含咖啡因。未提交草稿不采集。|
|quikr_result_click、product_detail（后者扩展）|商品结果卡点按记 turn 和 ref，同轮点击与站内商品页成功加载按同访次、同商品、同 turn 核对。历史重载不重造点击。原 quikr_open 仍按旧合同记录，不与新结果点击相加。|外站实际到达、非商品服务完成|
|product_offer|Shopify 当前选择的 variant、available，可用时保留 amount、currency 和说明文字是否含 Not for sale 的布尔值 notForSale。后到的字段可能更新快照，使用当时最近一条。|实际付款能力、用户看到了该句、放弃购买的原因|
|product_details_open、product_details_close、product_details_visible|说明的展开、折叠，以及展开正文在前台与视口相交时的 durationMs。路由切换结束计时，不伪造折叠。|阅读理解、完整读完|
|product_issue|脚本失败、16 秒仍未就绪、目录请求失败、购买按钮缺失、按钮矩形重叠、规格信息不完整。超时后可另有成功加载。|页面全部可能的视觉异常|
|surface_exit|路由切换、切后台或 pagehide 结束一段前台时间，记录 reason 和 durationMs。末次有效操作由同卡、设备、访次内先前行为按业务时间还原。|切后台不等于永久离开。浏览器被强杀或断网可能丢失末条，缺失保持未知。|

## 本机证据

- 初始 SQL 拒绝 product_loaded。旧构建 Chrome 可见价格和包装数，查库无加载事件。新增时长前 product_visible_time 的 durationMs 断言同样失败。
- [Chrome 测试](../../../tests/intelligence/simulation-b02.browser.ts) 使用 390×844、实际模拟入口及网关、隔离 PostgreSQL，外部模型、Shopify 商品和 OAuth 用本机响应。未对线上卡发请求。首屏 5 件商品已挂载、2 件达标曝光，第 5 件无曝光或可见时长。点击后展开、滚动、折叠、返回，核到 USD 14.99、规格 123、可售为真和说明中出现不可售文案。另模拟脚本失败读回 script_error。
- 输入 Mango Solstice 的咖啡因问题。相同 turn 查到文字提交、not_listed、商品结果点击及详情就绪。普通明细不含句子或音频，没有更改原件保留策略。
- [输入拒绝测试](../../../tests/intelligence/journey-events.sql) 与 [普通路径重放](../../../tests/intelligence/journey-readback.sql) 在同一事务执行。最后一轮读回模拟统一事件 121 条。其中 105 条观察记录用相同动作 ID 重放到本机普通采集函数，重复提交各读回 1 条。同 ID 两种来源不互相覆盖。两组总数差异来自模拟还有原 events 等通道，计数会随 UI 渲染和请求时序变化。测试结束回滚。
- 两仓类型检查通过。品牌仓 vitest run tests/intelligence/simulation-parity.test.ts tests/intelligence/simulation-feature-bridge.test.ts 共 11 项通过。消费者仓 node --test checks/quikr-*.test.mjs 共 105 项通过。复跑 Chrome 沿用 [B02 构建与测试步骤](simulation-time-device-review.md)，测试脚本另加载 083000 及 observations.sql。
- 本次验证到数据库可读视图。未新增 Brand Hub 报表，未验证真实 Shopify 响应、线上普通访问、移动设备系统强制终止、品牌页面读回及上轮全量回归遗留失败。仍需评估大规模商品列表带来的请求增长。

## 后续发布与回退

先在目标环境核对依赖，普通入口使用 reviewed observations.sql，模拟入口在既有模拟迁移后使用 20261221083000_hommio_journey_events.sql。两边校验均到位后再切换普通与模拟消费者构建。旧消费者仍可发送原格式。回退先切回旧客户端，保留已收到的数据及兼容校验，不清库。当前授权限本机。

## 后续线上记录

以上保留本机阶段状态。获准发布后的实际部署、线上通过项与未通过项见 [B02 发布与复验](journey-live.md)。
