# Dashboard 指标的底数

2026-12-01。指标名单仍是 `hommio_metric_def`。这一页只说明每个数用什么底数、存在哪、能不能落到一张卡上。页面还不算这些数。没有底数时不显示 0。

一张卡是一个家庭。家庭数用 SN 去重。

三类口径，记在 `hommio_metric_def.basis`：

| basis | 含义 |
| --- | --- |
| `event` | 数 Hommio 自己记到的行为，或数已经落库的业务行 |
| `estimate` | 用卡上的动作猜测买过。不是订单 |
| `report` | 品牌归因平台按周期交来的金额。只到品牌和渠道，不到 SN |

## 写入和读取

只有两条写入。Dashboard 不自己造数，只读已经写入的表。

消费者端在动作发生时写入。品牌后台不来轮询卡片。

| 持卡人做的事 | 写入 |
| --- | --- |
| 打开卡片 | `hommio_event`，`open_card` |
| 看到推荐商品 | `hommio_event`，`product_impression`，带 `product_id` |
| 点击推荐商品 | `hommio_event`，`recommendation_click`，带 `product_id` |
| 从 Hommio 离开，去店铺、商品、券或链接 | `hommio_event`，`outbound_jump`，带该渠道的追踪串 |
| 兑换一张券 | `hommio_event`，`claim_coupon`，带 `coupon_id` |
| 在 Quikr 搜索 | `hommio_event`，`quikr_search`，带搜索词和有没有命中 |
| 点开一条搜索结果 | `hommio_event`，`quikr_open` |
| 使用购物清单或其他工具 | `hommio_event`，`tool_use`，带工具名 |
| 点社区里的商品 | `hommio_event`，`community_product_click` |
| 交卷 | `hommio_event`，`complete_survey`。选项另写 `hommio_survey_response` |
| 得到积分，且 Toki 未接 | `hommio_point_ledger` |
| 完成动作，且 Toki 已接 | `hommio_action_report`。积分合计仍不在这里 |

品牌后台按天同步外部平台。同步只覆盖当月，过去的月份不动。

| 来源 | 写入 | 渠道 |
| --- | --- | --- |
| Shopify 归因 | `hommio_attribution_report`，`source = shopify` | DTC |
| Amazon Attribution | `hommio_attribution_report`，`source = amazon_attribution` | Amazon |
| 已同步的社区内容 | `hommio_community_post` | 各自渠道 |
| Klaviyo | 维度行，不进 Dashboard | 不进这些数 |
| Toki 积分合计 | 还没有查询，不定时拉取 | DTC 的积分合计因此空着 |

样例同步走同一条写入，行上 `sample = true`。它代替还没接上的 Shopify、Amazon Attribution 和消费者埋点。真实来源接上之后，仍写入这些表，Dashboard 不用改。

打开 Dashboard 时按当前渠道和本自然月读取。行为数现算。归因金额加总本月报告。样例再同步一次，下一次读取用新写入的行，数字跟着变。

## 四条来源各自能给什么

Shopify 给出 DTC 的归因报告：这一段时间里，归因到 Hommio 这套追踪的成交金额和订单数。报告进 `hommio_attribution_report`，`channel = dtc`，`source = shopify`。Shopify 订单本身不能拆到 SN，因为归因发生在 Shopify 的归因里，不在卡上。

Amazon Attribution 给出 Amazon 的同一类报告。`channel = amazon`，`source = amazon_attribution`。同样不能拆到 SN。

Klaviyo 同步来的事件只写成维度行，给 Campaign 和问卷圈人。它不进入 Dashboard 的金额，也不进入家庭数。

Toki 接上之后，动作记在 `hommio_action_report`，积分余额不在 Hommio。Rewards 里「发出的积分」因此空着，直到 Toki 给出一份可核对的积分合计。这一版不写向 Toki 取数的查询。Toki 没接上时，积分仍读 `hommio_point_ledger`。

Hommio 自己的埋点写 `hommio_event`。消费者项目调用 `docs/consumer-integration.md` 里的埋点接口，由服务端写入。事件带 `customer_id`、`channel`、`name`、`occurred_at`，能对上卡时带 `sn`。附带字段放 `properties`。

## 归因金额存在哪

`hommio_attribution_report`。一行是一个品牌、一个渠道、一个来源、一个闭合周期的合计。没有 SN 列。

定时更新按自然月写一行。同一个月再次导入，靠唯一键 `(customer_id, channel, source, period_start, period_end)` 覆盖，不另插一行。`imported_at` 是这次写入的时间。`attributed_revenue` 用 `numeric(14, 2)`，币种在 `currency`。订单数可以空，金额不能空，且不能为负。

DTC 只接受 `shopify`。Amazon 只接受 `amazon_attribution`。

累计总收入、可验证归因成交、收入报表都读这张表里、落在所选时间范围内的月份，把金额相加。月份还没导入时，这三个数空着，不显示 0，也不用跳转次数去填。

正式 DTC 的累计总收入和可验证归因成交只有在报告同币种且周期不重叠时才相加。两种冲突显示独立原因，报告明细仍可读。自然月和可选天数的接口使用相同校验。

这张表不存估算。兑换了券再跳走，不会在这里变成一行订单。

## 复购家庭怎么估

`revenue_household` 和 `repurchase_rate` 的 basis 是 `estimate`。

在所选时间范围里，同一品牌、同一渠道、同一张卡，先有 `claim_coupon`，之后又有 `outbound_jump`，这张卡算一个复购家庭。它已经算在 Active Household 里，这里再算一次复购。两次都要有 `sn`。对不上卡的跳转不猜。

复购率是这个范围内的复购家庭数，除以 Active Household。Active Household 为 0 时，比率空着，不显示 0。

这个猜测不写回 `hommio_attribution_report`，也不写成购买事件。下次打开 Dashboard 时按事件重算。

## 行为事件

消费者项目按这些名字写入 `hommio_event`。`properties` 里缺了下面的字段，对应指标就空着，不用别的事件代替。

| name | properties | 用来算 |
| --- | --- | --- |
| `open_card` | 无 | Active Household |
| `product_impression` | `product_id` | 商品曝光、商品排名 |
| `recommendation_click` | `product_id` | 推荐点击、商品排名 |
| `outbound_jump` | `tag`，以及 `product_id`、`coupon_id`、`link_id` 里实际有的那些 | DTC jump、Amazon jump、复购猜测、商品排名 |
| `claim_coupon` | `coupon_id` | 券漏斗、复购猜测 |
| `quikr_search` | `query`，`outcome` 为 `hit` 或 `none`。DTC 新搜索保存 `result_ids` | 搜索量、热门词、无结果、命中率及 DTC 搜索跳转率的分母 |
| `quikr_open` | `candidate_id`。DTC 打开搜索结果时保存经核验的 `search_id` 与来源 `query` | DTC 搜索跳转率的分子 |
| `tool_use` | `tool` | 工具使用 |
| `community_product_click` | `post_id`，`product_id` | 社区关联商品点击 |
| `complete_survey` | `survey_id` | 问卷完成。答卷明细仍读 `hommio_survey_response` |

`outbound_jump` 的 `tag` 是该渠道 `hommio_tracking.tag`。DTC 是 UTM，Amazon 是 Attribution tag。跳转次数是 Hommio 数到的离开，不是归因平台认下的订单。

DTC 搜索跳转率按本月同品牌、同渠道和同卡的搜索 ID 去重。分母取已记录候选列表的所有搜索，空列表也计入。分子取同月打开至少一个已返回候选的搜索次数。原有不带候选列表的搜索继续计入搜索量和命中率。分母为空时显示缺源，分母大于零时展示比例及关联读数。

商品排名列出当前品牌、渠道目录的全部商品，按商品主键关联本月的曝光、推荐点击和出站跳转。四个指标列为 Impression、Click、Jump、Conversion rate。转化率为出站跳转数除以推荐点击数，零点击时显示横线；无可关联的曝光事件时曝光列显示横线。归因收入由渠道报告单独提供。

2026-12-05。登记 DTC 卡的 For You 推荐商品达到半张卡片可见时产生曝光。同一次页面停留内，按卡和商品去重。Analytics 的 DTC 曝光指标和排名表使用同一批实际事件。

## 每个指标

| 指标 | 渠道 | basis | 底数 | 存在哪 |
| --- | --- | --- | --- | --- |
| Active Household | 两边 | event | 范围内 `open_card` 的 SN 数 | `hommio_event` |
| Total card opens | 两边 | event | 范围内有效 SN 的 `open_card` 按事件 ID 去重的次数，含同卡重复开页 | `hommio_event` |
| Revenue Household | 两边 | estimate | 先 `claim_coupon` 再 `outbound_jump` 的 SN 数 | 由 `hommio_event` 现算 |
| Cumulative revenue | 两边 | report | 范围内各月 `attributed_revenue` 之和 | `hommio_attribution_report` |
| Product impressions | 两边 | event | `product_impression` 行数 | `hommio_event` |
| Recommendation clicks | 两边 | event | `recommendation_click` 行数 | `hommio_event` |
| DTC jump | DTC | event | DTC 的 `outbound_jump` 行数 | `hommio_event` |
| Amazon jump | Amazon | event | Amazon 的 `outbound_jump` 行数 | `hommio_event` |
| Product ranking | 两边 | event | 按 `product_id` 汇总曝光、点击、跳转 | `hommio_event` |
| Search volume | 两边 | event | `quikr_search` 行数 | `hommio_event` |
| Top search terms | 两边 | event | 按 `query` 汇总 `quikr_search` | `hommio_event` |
| No-result searches | 两边 | event | `outcome = none` 的搜索 | `hommio_event` |
| Search hit rate | 两边 | event | `outcome = hit` 的搜索，除以全部搜索 | `hommio_event` |
| Search jump rate | 两边 | event | `quikr_open`，除以全部搜索 | `hommio_event` |
| Tool usage | 两边 | event | 按 `tool` 汇总 `tool_use` | `hommio_event` |
| Survey completion | 两边 | event | `complete_survey` 的行数 | `hommio_event` |
| Survey results | 两边 | event | 按题目和答案汇总 | `hommio_survey_response` |
| Synced posts | 两边 | event | 按来源数已写入的帖子 | `hommio_community_post` |
| Related product clicks | 两边 | event | `community_product_click` 行数 | `hommio_event` |
| Points issued | DTC | event | Toki 未接时，账本 `points` 之和。Toki 已接时为空 | `hommio_point_ledger` |
| Points action completion | DTC | event | Toki 未接时读账本。Toki 已接时按动作数上报行 | `hommio_point_ledger` 或 `hommio_action_report` |
| Coupon funnel | DTC | event | `claim_coupon`，以及带 `coupon_id` 的 `outbound_jump` | `hommio_event` |
| Verified attributed sales | 两边 | report | 与累计收入同一批月份金额 | `hommio_attribution_report` |
| Repurchase rate | 两边 | estimate | 复购家庭数除以 Active Household | 由 `hommio_event` 现算 |
| Revenue report | 两边 | report | 同一批月份，按月列出金额、订单数、导入时间 | `hommio_attribution_report` |

问卷完成和问卷结果是两件事。完成看有没有交卷。结果看每题选了什么，读已经存在的答卷表。答卷表还没有 `submission_id`，所以一次交卷里的多题现在还不能收成一份提交。完成数先以 `complete_survey` 为准。

券漏斗不读 Shopify 或 Toki 的核销。核销不在 Hommio。漏斗只数卡上的领取，和领取后的跳走。

积分两个指标只在 DTC。Amazon 的指标库里没有它们。

## 更新频次

行为事件在消费者做出动作时写入 `hommio_event`。Dashboard 打开时按所选时间范围现算，不另做小时汇总。

归因报告每天拉取一次，只覆盖当月这一行。已过去的月份留着上次导入的数；平台以后更正某个月时，再覆盖那一行。存储粒度仍是自然月，所以一天内多拉几次不会得到更细的金额。当月还没有第一次成功导入时，金额空着。

问卷答卷、社区帖子、积分账本沿用各自已经写库的时机，不跟着这条归因任务走。Klaviyo 不进入这条更新。Toki 的积分合计还没有查询，不定时拉取。

## 页面上怎么区分

有底数时三类看起来不一样。`event` 显示数出来的次数或人数。Active Household 和 Revenue Household 同时画出本月每一天，总数仍是整月去重后的人数。`estimate` 显示人数，并标明是估算，不标成订单。`report` 显示金额、所含月份和 `imported_at`，并写明这是归因到 Hommio 的合计，不对应某张卡。金额没有按天的曲线，因为归因报告只到一个月。

没有底数时不显示 0。行为指标显示还没有活动。归因金额显示还没有报告。

## 还没有接上的外部来源

2026-12-05。登记 DTC 卡的开卡、推荐点击和可见曝光等动作已写入 `hommio_event`。Shopify 定期归因导入仍需用正式报告验证。样例同步沿已有路径写带样例标识的行，正式 Analytics 读取实际事件。Klaviyo 用于受众维度，Toki 积分总数以供应商提供的口径为准。

DTC Quikr 的直接搜索跳转按同一搜索 ID 去重。快捷菜单与展开目录后的单品打开单独记录。空候选数组计入分母，分母缺失时显示缺源。 [本机 3/6 与逐笔对账](intelligence/2026-12-17/p0a-quikr-jump.md)

### AM01 · 2026-12-29 Amazon 指标修订

Amazon 的 active_household 显示 Active cards。移除 revenue_household 和 repurchase_rate。amazon_jump 为期间外跳次数，amazon_visiting_cards 为外跳的独立 SN 数，repeat_visit_rate 为至少外跳两次的 SN 占外跳 SN 的比例，无分母时显示破折号。商品点击率为推荐点击除以曝光，Jump rate 为商品跳转除以点击。Amazon attributed sales 和 Attributed orders 使用完整归因报告。以上覆盖旧表中涉及两个渠道的领券与复购估算。

### 2026-12-29 · AM04 Amazon Analytics
Amazon 的 Survey submissions 按统计窗口内的问卷、SN、submission_id 去重，旧行无提交号时使用创建时间。按工作区日期画趋势。结果按问题统计，复选每个选项单独计数，分母为该题回答数，自由文本只显示回答数量。读取失败显示不可用。工具面板区分打开及成功的清单操作，缺少历史事件不反推。搜索命中以是否有匹配候选为准，跳转率仅用可追踪的搜索为分母，同一搜索的多次候选点击只记一次。社区当前库存与区间内互动分别计算。指标含 836 装箱 QA 卡的实际操作，仅供联调，不能当成真实顾客或归因销售。
