# 品牌后台库表

2026-12-17 · Quikr 商品优惠。已有 `hommio_shopify_coupon_display.display.quikr` JSON 子项保存 Shopify 同步时核实的范围、商品 GID 与门槛。按品牌和 DTC 渠道，通过 `hommio_coupon.id` 或 `fc_coupon_assignment.campaign_id` 关联券，再由当卡可见的 `hommio_product.external_id` 映射到 `id`。不增表或列。
- 2026-12-18 H04。本机工程卡双浏览器实测手填新增、重复、改名和旧修订冲突。4 笔分别关联 1、0、1、0 个业务子操作。另一次丢回执从原号恢复，实际增量 1 条。品牌页面 Vanilla 匹配卡 1 张。 [双设备操作与逐笔证据](intelligence/2026-12-17/p0a-list-submit.md)

- 2026-12-18 H06b。工程卡 Quikr 手输原话与已提交原音通过浏览器、原件库和私有 Storage 逐笔对账；取消未发送，原件重投不重复。录音已收与转写结果分开，来源始终归卡。 [本机原件与实证](intelligence/2026-12-17/p0a-quikr-original.md)

- 2026-12-18 H03b。本机登记卡登录只取店内 Customer ID。Klaviyo 成员由同店、同人、有效双 ID 依据和用途核验，品牌受众估算切换到同一依据。服务角色读得 VIP；同卡两人、撤销及过期按未知处理。合成数据已回滚。真店依据来源、品牌页面非空数及上线兼容待验。 [身份与成员实证](intelligence/2026-12-17/p0a-identity-evidence.md)

2026-12-04 的 [Hommio V1.1 数据库与菜单手册（Word）](Hommio-V1.1-数据库与菜单手册.docx) 可按菜单或完整表名查阅。只读核对共享库 `fridgechannel` 的 `public` 目录后，确认本手册涉及的 56 张 `hommio_` 业务表、1 个社区视图和 61 张复用或历史依赖表已存在。另有 6 张受众分组表和 1 张 Hommio 菜谱阅读计时表仅见于仓库迁移，逐表用途与受影响的功能见手册第 12 章。

本轮确认：装箱登记不要求 ASIN，箱子是活动受众条件。已建的 amazon_asin 维度属于较早的实验，正式投放不依赖它。活动可显式面向本品牌渠道所有卡；实现须区分有意全量与遗漏受众。当前库无独立批次页面配置，按最新合同无需新增。食谱商品搭配的渠道约束和建议字段见 [菜单合同](brand-hub-menu-contract.md)。

2026-12-02 品牌后台复核。当前线上列、类型、可空、默认值和关系见 [字段字典](brand-hub-field-dictionary.md)。各菜单实际读写、仍会补样例的路径和已失效的早期约定见 [菜单合同](brand-hub-menu-contract.md)。

2026-12-05 DTC 数据访问护栏。`20261205055400_hommio_private_dtc_business_tables.sql` 为 `customer`、`order`、`order_item`、`hommio_order_channel`、`hommio_box`、`hommio_card`、`hommio_list_item`、`hommio_coupon` 启用行级安全并收回 `PUBLIC`、`anon`、`authenticated` 的表权限。Brand Hub 和消费者接口在服务端按现有身份和归属读取或修改数据。该迁移应随数据库恢复及候选部署完成验收。

2026-12-05 DTC 箱卡履约。`20261205055700_hommio_dtc_fulfillment_box_settings.sql` 为 `hommio_brand_setting` 启用行级安全并收回公开及浏览器角色的表权限。`hommio_set_dtc_default_box_capacity(p_customer, p_capacity)`、`hommio_create_dtc_box(p_customer, p_order, p_code)`、`hommio_set_dtc_box_capacity(p_customer, p_box, p_capacity)` 和原 `hommio_register_box` 仅授予 `service_role` 执行。固定箱号在同品牌同订单重试时返回原箱。改容量与登记使用同一箱锁，容量至少为已登记卡数。品牌的服务端读取继续使用现有权限。

## 2026-12-02 · 登记、家庭清单与浏览器身份（已应用到 fridgechannel）

- `magnet` 是实体。新版装箱可用 `hommio_card.magnet_id` 唯一关联实体，并通过三列外键校验品牌与 SN。历史空字段继续按 SN 与品牌核对。每张登记卡经箱子和订单渠道确定公开上下文。
- `hommio_card_import` 一行保存同品牌、箱子、装箱凭证以及规范化 SN 清单。`hommio_register_box` 默认只预检；确认模式校验容量、订单数量、实体归属、重复与冲突，写入同一事务。只允许履约服务角色执行。
- `hommio_device_session` 用随机凭证的摘要作主键，关联 `(customer_id,sn)`，保存店铺、Shopify 顾客 ID、邮箱和过期时间。同卡可有多部手机。浏览器只保留 HttpOnly cookie；服务器不保留本流程的 Shopify access / refresh token。过期会话拒绝读取；退出删除当前行。
- `hommio_device_oauth` 按 state 摘要保存十分钟内有效的 PKCE verifier 与独立浏览器校验值摘要；正确浏览器回调时一次性消费。两张身份表启用 RLS，只授予服务角色访问。运维可定期清除两表 expires_at 已过期的行。
- `hommio_list_item` 按品牌及 SN 共享，新增 purchased 与 revision。旧行保留，新增和更新受卡复合外键约束。`hommio_list_operation` 以同卡操作号防重。清单及 shopping_ingredient 当前值在同事务更新；本轮基础清单使用去首尾空白、小写的条目名称。
- `hommio_product_list` 每品牌每渠道一份人工排序，`hommio_product_list_item` 同时校验商品与列表归属。`hommio_channel_content` 持有默认 Banner 内容块，`hommio_campaign.priority` 决定多活动展示顺序。品牌发布活动及其规则、内容块时原子生效。

2026-12-07 · Products 的 Featured on For You 读取当前品牌、渠道的 `hommio_product.id/title/status` 和精选项 `product_id/position`。发布通过 `hommio_publish_products` 按提交顺序原子替换名单。默认 Banner 仍由既有渠道配置读写。消费者按位置取有效精选项，过滤 `draft` 和 `archived`。

2026-12-07 · Shopify Featured on For You 规则改存 `hommio_product_list.shopify_rule`。`hommio_product.shopify_rating` 和 `shopify_rating_count` 保存该绑定店铺商品的可选标准评分汇总。目录成功同步后按规则物化最多五个商品 ID 与位置，保存规则和结果使用同一事务。`hommio_dtc_featured_candidates` 按当前绑定店铺和品牌过滤候选。日同步对完整源结果补记移出目录的商品，缺评分不影响目录保存。`hommio_read_dtc_featured` 返回已保存规则、实际生效规则和配置状态，卡首页沿用 `hommio_product_list_item`。Amazon 列表保留已发布数据。

2026-12-04 · Brand Hub Banner 活动的正式保存草稿和发布接口要求 `priority` 为 1 至 5 的整数。保留旧库中已保存的优先级，其读取、投放顺序和状态变化沿用现有字段和事务。
- 实体与发布相关五份迁移和本日新增的券包、社区收藏迁移均已在 fridgechannel 应用。

2026-12-01。字段以这些迁移为准：

- `supabase/migrations/20261130200000_hommio_order_box_card.sql`
- `supabase/migrations/20261201120000_hommio_brand_console.sql`
- `supabase/migrations/20261201170000_hommio_community_post_fields.sql`
- `supabase/migrations/20261201180000_hommio_community_setting.sql`
- `supabase/migrations/20261201193000_hommio_dimension_library.sql`
- `supabase/migrations/20261201190000_hommio_action_rewards.sql`
- `supabase/migrations/20261201200000_hommio_coupon.sql`
- `supabase/migrations/20261201210000_hommio_survey_points.sql`
- `supabase/migrations/20261201220000_hommio_quikr_document_channel.sql`
- `supabase/migrations/20261201230000_hommio_quikr_document_entries.sql`
- `supabase/migrations/20261201240000_hommio_dashboard_facts.sql`
- `supabase/migrations/20261201250000_hommio_attribution_report_sample.sql`
- `supabase/migrations/20261201260000_hommio_feature_fields.sql`

2026-12-01 已应用到线上项目 fridgechannel（`vggkiumpajbvaxiflrtu`）。`20261201260000` 给商品补上渠道目录字段，给问卷补上 `repeat_days`、题目 `options` 和答卷 `submission_id`。`20261201190000` 给动作补上 `enabled`、`max_points` 和 `hommio_action_tier_reward`。品牌后台这些页面按当前登录品牌读写库，不再用进程内存当保存结果：订单和箱子、Campaign、问卷、动作、Community 开关、商品、追踪串、菜谱、Toki 连接、优惠券、Quikr、Dashboard。Shopify、Klaviyo、Amazon 连接仍用原来的配置表。真实的 Shopify 商品拉取、Amazon SP-API、Toki 等级查询、社区抓取、归因导入还没接。没有行时，商品、追踪串、菜谱和店铺活动会按已定形状补一行样例。订单和箱子只读已经入库的 `order`、`hommio_box`、`hommio_card`。

改 `hommio_` 迁移、复用表的用法，或功能读写的字段时，同一轮更新本文。文档和迁移不一致时，以迁移文件为准，并立刻把本文改到和迁移一致。

`public."order"`、`fc_coupon_*`、`magnet_sn` 的建表不在这几份迁移里。本文只写品牌后台用到的关系，不补造迁移里没出现的列。

## 流转

一张卡从订单出来。活动、问卷、清单、积分都挂在这张卡的 SN 上。社区和商品按品牌、渠道另走一条线。

```mermaid
flowchart TB
  customer[customer]
  order["order"]
  fulfillment[fc_order_fulfillment]
  channel[hommio_order_channel]
  design[hommio_order_design]
  setting[hommio_brand_setting]
  box[hommio_box]
  card[hommio_card]
  dimValue[hommio_dimension_value]
  event[hommio_event]
  campaign[hommio_campaign]
  audience[hommio_audience_rule]
  block[hommio_content_block]
  product[hommio_product]
  tracking[hommio_tracking]
  post[hommio_community_post]
  commSet[hommio_community_setting]
  action[hommio_brand_action]
  ledger[hommio_point_ledger]
  report[hommio_action_report]

  customer --> order
  customer --> setting
  order --> fulfillment
  order --> channel
  order --> design
  order --> box
  setting -->|"建箱时抄入 capacity"| box
  box --> card
  card --> dimValue
  card --> event
  campaign --> audience
  audience -->|"kind = batch"| box
  audience -->|"kind = dimension"| dimValue
  campaign --> block
  block -->|"recommended_products / offer"| product
  customer --> product
  customer --> tracking
  customer --> commSet
  commSet -->|"enabled 且 sync 开着才允许写入"| post
  product --> post
  tracking -->|"拼进 product_url"| post
  customer --> action
  card --> ledger
  card --> report
  action --> ledger
  action --> report
```

Community 旧版开关来自书面授权。2026-12-21 自助开通候选迁移下，管理员明确同意后由单次事务留下凭证并开启两个渠道。原有已开通品牌沿用原状态。详见下文 F04。

```mermaid
flowchart LR
  customer[customer] -->|核对品牌和身份| rpc[hommio_accept_community_agreement]
  rpc -->|同一事务| receipt[hommio_community_agreement]
  rpc -->|同一事务| setting[hommio_community_setting]
  setting -->|DTC 有有效搜索条件| run[hommio_community_discovery_run]
  run --> post[hommio_community_post]
  setting -->|Amazon 独立评价条件| post
  post --> visible[hommio_visible_community_post]
  product[hommio_product] --> post
```

积分按有没有接 Toki 分叉。Toki 连接记在 `hommio_integration`，不记在动作表上。

```mermaid
flowchart TB
  def[hommio_action_def]
  brand[hommio_brand_action]
  toki[hommio_integration provider = toki]
  ledger[hommio_point_ledger]
  report[hommio_action_report]
  def -->|"active 的动作才给品牌选"| brand
  brand -->|"没接 Toki：记分"| ledger
  brand -->|"接了 Toki：只上报"| report
  toki --> report
```

正式 DTC Coupons 始终读取本渠道保存的 Shopify 折扣属性和 Hommio 解锁条件。Points 页面负责未接入 Toki 时的资格门槛。绑定后保留 Shopify 清单供查阅，Toki 等级与权益走 Membership，Amazon 读取自身促销目录。发码使用 `fc_coupon_campaign` / `fc_coupon_code`。

DTC 后台以当前品牌 `hommio_integration` 中 Toki 的 `status` 判断实际绑定。已绑定时资源导航展示 Membership，Points 获取规则跳过 `hommio_coupon` 清单及 Shopify 券显示资料，已有记录仍可从旧直达地址读取。需要重新授权的已绑定品牌继续使用 Membership 入口。未绑定时导航展示 Coupons，Points 在打开兑换页签时读取门槛与优惠券原始权益。

```mermaid
flowchart TB
  page[Coupons 页]
  campaign[Campaign 优惠选项]
  coupon[hommio_coupon]
  asin[hommio_coupon_asin]
  unlock[hommio_coupon_unlock]
  codes[fc_coupon_code]
  page -->|"当前来源的清单"| coupon
  page -->|"同步：只改名称、状态、时间"| coupon
  page -->|"Shopify 点开保存"| unlock
  coupon -->|"source = amazon"| asin
  coupon -->|"campaign_id，可空"| codes
  campaign -->|"同一张清单里、当前来源、可用的券"| coupon
```

## 每个功能的读写

- **新版订单书签**。订单接口同时返回同品牌的业务单号 `order.order_no` 与主键 `order.id`，按 `hommio_order_channel.channel` 筛选后将旧订单单号定位到新版详情；同一查询读取 `order.quantity`。打开书签只读。

- **Shopify 设置首屏**。首次打开按已验证的 `customer.auth_user_id` 关联 `customer_shopify_config.customer_id`，读取 `shop_domain`、`status` 与 `access_token_ref`。页面先显示域名，再独立检查凭据。已解析品牌的会话仍按自己的品牌 ID 读取当前店铺，凭据引用仅供服务端使用。

- **新版 Amazon 卖家资源**。Resources → Products 的实卡目录仍读本品牌渠道的 `hommio_product`。同页的卖家目录按 `customer_id / selling_account_id` 管理 `reorder_product_version` 的 `asin / sku / product_name`。Coupons 保存卖家优惠 `reorder_discount`、导入记录 `reorder_discount_import`、匹配关系 `reorder_discount_product` 及单次码 `reorder_claim_code`。Settings → Integrations → Amazon 读取、维护 `reorder_brand_settings` 与 `reorder_selling_account`。管理页操作沿用卖家记录和既有写权限。Amazon 磁贴仍使用四个已确认的消费者入口。
- **新版品牌资料和提供方设置**。身份页对 `magnet_brand_param` 按与保存相同的账号和磁贴范围读回。Shopify 商户与顾客端配置使用 `customer_shopify_config`，Klaviyo 授权使用 `customer_klaviyo_config`，Toki 的实测连接状态落在 `hommio_integration`。Account 退出仅结束当前品牌后台会话。
- **DTC 券包品牌资料**。按卡所属的 `customer_id` 通过 `hommio_brand_appearance` 读取 `hommio_brand_setting.brand_wordmark_url / brand_logo_url`，尚未保存品牌默认资料时沿用已核实的 `magnet_brand_param` 外观。积分卡优先字标，通用券购物按钮使用当前有效绑定 `customer_shopify_config.shop_domain` 的 HTTPS 根地址，Shopify 专属券沿用券码入店链接。迁移 `20261207170000_hommio_wallet_brand_appearance` 移除 `hommio_card_wallet_read` 对两个旧钱包字段的读取。旧列 `wallet_logo_url / wallet_shop_url` 保留历史数据，当前后台和消费者路径停用。
- **Quikr 快捷入口**。`hommio_quikr_link.shortcut` 在同一 `customer_id, channel` 内唯一；缺省文案可覆盖。商品和券的目的地是本卡内容。订阅、物流、订单帮助的 HTTPS 地址允许为空，撤下后立即停止提供该服务链接。普通自由文本链接保持原有非空地址约束。
- **商品嵌入**。后台验证公开店铺后，将 `storefront_shop_domain` 和 `storefront_origin` 保存到 `hommio_channel_content` 的 DTC 行。服务端 `hommio_storefront_home(p_sn)` 按卡返回公开配置。消费者顾客登录仍用 `customer_shopify_config`、`hommio_device_oauth` 和 `hommio_device_session`。
- **商品同步来源**。Products 用 `customer_shopify_config.shop_name` 显示店名。DTC 的 `storefront_shop_domain` 与有效绑定的 `shop_domain` 一致时，用 `storefront_origin` 的主机名展示公开域名，否则回退到绑定域名。授权、同步及商品归属继续使用 `shop_domain`。

消费者券包按正式卡的品牌和 SN 汇总 `hommio_point_ledger.points`。品牌已有 Toki 时隐藏 Hommio 余额。已发券通过 `hommio_card.magnet_id → fc_coupon_assignment.magnet_id` 关联同品牌活动、码和本次分配的核销状态。可解锁券取自 `hommio_coupon.campaign_id → fc_coupon_campaign` 及 `hommio_coupon_unlock.points`。满足门槛后在同一事务内检查库存并写入 FC 分配、券码状态和一次领券事件。同卡重试返回原分配。头像通过设备会话单独查当前设备的账号。

社区用 `hommio_community_post.title/topics`、关联的 `hommio_product` 和渠道开关组装信息流。帖子无主题时使用关联商品标签。`hommio_community_save(customer_id,sn,post_id,saved_at)` 以品牌、卡和帖子为唯一键，复合外键核对卡与帖子的品牌。读最近 100 帖并保留更早的收藏。

DTC 社区与购物清单从 `hommio_card_program_context` 核实登记卡，再复用 `hommio_for_you_presentation` 取同品牌展示名及已保存归因配置，与本页业务读取并行。浏览器仅收到公开品牌名、SN、渠道及归因合同版本，归因配置和内部品牌 ID 留在服务端。

`hommio_card_community_read` 合并 DTC 卡归属、`hommio_card_community` 可见帖子与收藏状态，以及 `hommio_for_you_presentation` 的展示归因读取。函数只授予服务角色，由服务端投影公开字段。收藏的写入仍由 `hommio_set_community_save` 处理。

轻量清单由 `hommio_card_shopping_list(p_sn)` 一次查询完成，复用 `hommio_card_context` 核实箱、磁卡、品牌及渠道，从 `hommio_list_item` 按 `(customer_id,sn,created_at,id)` 读取本卡行。迁移 `20261208070100_hommio_consumer_first_read_appearance.sql` 直接复用 `hommio_brand_appearance` 取得公开展示名和品牌外观。函数仅允许 `service_role` 执行。Amazon 继续使用完整清单路径，现有写入及食谱查询沿用原合同。

`20261205080529_hommio_kitchen_toki_activity.sql` 将 `hommio_edit_kitchen_batch` 中的 Toki 新增项接到 `hommio_toki_native_card_action`，在同一事务保存购物项、数量和对应的 Toki 活动事件。批次版本检查、重试去重及 Hommio 品牌写入沿用原函数。此次合并在本机隔离数据库验证，共享库尚未应用此文件。

`hommio_card_home_read(p_sn)` 与 `hommio_card_wallet_read(p_sn)` 为 `service_role` 函数。各用一次读请求取 `hommio_card_program_context` 的卡归属。DTC 首页复用 `hommio_storefront_home` 和 `hommio_for_you_presentation`，Hommio 模式同次读取根据本卡的发放、活动和券有效期及核销记录返回 `hasReadyCoupon`。Hommio 券包在已核实品牌及 SN 上聚合 `hommio_point_ledger.points` 与本卡可领券，按 `hommio_card.magnet_id` 读取本品牌 `fc_coupon_assignment`、`fc_coupon_campaign`、`fc_coupon_code` 和 `fc_coupon_redemption`。钱包外观和 Shopify 目的地沿用 `hommio_brand_setting` 与 `customer_shopify_config`。20261208070100 将 Toki 的既有券与外观放入独立的内部 `tokiWallet` 字段，并用 `hommio_toki_earning_shop` 在同次读取返回店铺可用状态。Toki 的真实余额继续通过已验证会话和供应商获取。发码、核销、到期及公开响应字段沿用现有合同，旧应用可继续从原始回退路径读取。

后台接口按页面读取。Orders 从订单嵌入读取渠道、明细、交付阶段和设计图。首次解析客户时，用认证用户 ID 过滤 customer，再沿其订单外键读取同一组字段；服务端按 customer_id 复用最多 30 秒的结果。无 `hommio_order_channel` 行的历史订单仍可在 DTC 查看，显示待登记。Batches、按 SN 查询和实卡归属均要求本品牌订单明确登记渠道。Batches 读订单、渠道、箱子、卡和默认箱规。Campaign 清单读活动和对应的规则、内容块，编辑器另外读取圈人和优惠选项。问卷仅在提交时加载卡号关系。已有两渠道追踪配置和完整样例券时，读取直接使用现有行。Quikr 匹配只读当前品牌和渠道保存的说明。

Batches 首次解析品牌时，从已验证用户对应的 `customer` 嵌入订单、订单渠道、`hommio_box`、`hommio_card.sn` 和 `hommio_brand_setting.default_box_capacity`。装箱清单用 `hommio_box.box_code` 显示实际标签，以 `hommio_box.id` 定位箱子。箱子与卡的关联包含 `customer_id`。问卷页按问卷嵌入题目和提交记录，分析页沿同一关系取题目、答案和提交时间。菜谱读取本品牌的搭配，社区帖子通过商品外键取同品牌的商品标题。会员页单独查询本品牌 `hommio_integration` 的 `provider = toki`、`status`。

设置页按既有配置账号权限读取 Shopify、Klaviyo 配置及对应凭证的存在状态。品牌资料单独读品牌字段。旧版 Segment Coupons 首次读取按已验证用户关联 `customer_packages`、`klaviyo_segment`、`fc_segment_coupon_config`、`fc_coupon_campaign` 和 `fc_coupon_campaign_segments`。只读账号继续使用既有的演示配置。Presence 已有有效默认分组时直接使用已保存的行。

迁移 `20261205140514_hommio_dtc_segment_coupon_eligibility.sql` 用 `magnet.sn` 和 `hommio_card_context` 确认同品牌的已登记 DTC 卡。此类卡的两个旧百分比区间回退在读取 `fc_coupon_campaign` 时排除有 `fc_coupon_campaign_segments.status='active'` 的券。明确绑定的匹配和默认分群入口沿用，发放函数仍以同一资格结果决定是否分配 `fc_coupon_code`。无新表或字段。

| 功能 | 读 | 写 |
| --- | --- | --- |
| 订单、箱子 | `order`、`order_item`、`fc_order_fulfillment`、`hommio_order_channel`、`hommio_order_design`、`hommio_box`、`hommio_card`、`hommio_brand_setting` | 履约服务通过 DTC 专用函数写默认箱规、单箱容量和新增箱子。每只箱子归属指定品牌的已登记 DTC 订单。品牌后台只读，购买数量沿用订单原值。 |
| Campaign | `hommio_campaign`、`hommio_audience_rule`、`hommio_content_block`，圈人名单读 `hommio_dimension_def`，商品、问卷和券来自当前渠道目录。兼容编辑器从 `hommio_store_promotion` 读取同品牌及渠道的店内促销 | 新版通过 `hommio_change_campaign` 原子写活动、圈人和唯一 `hero` Banner。可选问卷奖励写独立的 `survey_coupon_reward`。保存草稿只更新 `draft_payload`；上传或生成图片写 `hommio_campaign_banner_asset` |
| 问卷 | `hommio_survey`、`hommio_survey_question`、`hommio_survey_response`、`hommio_audience_rule` | 保存写 `repeat_days`、`points`、`max_points` 及题目的 `question_type`、`options`、`rating_scale`。交卷用同一个 `submission_id` 写入各题。`repeat_days` 为 0 时一张卡只交一次 |
| V1.1 Survey | `hommio_survey`、`hommio_survey_question`、`hommio_survey_response`、`hommio_audience_rule` | 按品牌和渠道读取问卷和排期，分页读取所属正式答卷。本期每张卡采用其最后一次提交。`hommio_change_survey` 原子保存草稿、复制和变更生效状态，按品牌、渠道、修订和历史校验。含其他题型的草稿从 `hommio_change_typed_survey` 进入。试答只在界面产生预览。 |
| V1.1 Points | `hommio_action_def`、`hommio_brand_action`、`hommio_integration`、`hommio_coupon`、`hommio_coupon_unlock` | DTC 读取正式积分来源、动作及券门槛。`hommio_publish_point_thresholds` 同一事务更新现有启用 Shopify 券的可写 `points/everyone` 门槛，核对原值，保留库存、券启用状态和其他受众规则。 |
| Actions | `hommio_action_def`、`hommio_brand_action`、`hommio_action_tier_reward` | 开关、每人分值、最多分值和会员档写入这两张配置表。Toki 是否接上看 `hommio_integration` |
| Community | `hommio_community_agreement`（自助版）、`hommio_community_setting`、`hommio_community_discovery_run`、`hommio_visible_community_post`、`hommio_community_post`、`hommio_product`、`hommio_community_save`、`reorder_selling_account` | DTC 品牌按授权保存 `discovery_criteria`（platforms、keywords、hashtags、accounts）及 `discovery_revision`。每日 Codex 读取最新有效规则，回传时复核授权与修订，运行记录按 `scheduled_on` 留痕，帖子按品牌、渠道、原帖 URL 去重。作者账号、显示名和头像来自同一原帖作者。Library、Preview 与登记卡读取可见帖；消费者收藏写入 `hommio_community_save`。Amazon 使用独立评价条件。详见 [采集方交接](community-discovery-worker.md)。 |
| Products | `hommio_product`、`hommio_tracking`。目录及兼容工作区加载时空目录返回空列表 | DTC 商品从已授权 Shopify 目录导入。授权同步与已保存 Quikr 说明沿用各自流程。品牌不能在这里改追踪串 |
| Tracking | `hommio_tracking` | 没有行时补 DTC 的 `utm_source=hommio` 和 Amazon 的 `tag=hommio-20`。已有的串不覆盖 |
| Recipes | `hommio_recipe`、`hommio_pairing`。已认证的兼容入口只读取当前品牌已保存菜谱与搭配，空目录返回空列表 | 品牌新增写入 `owner = brand` 的菜谱和搭配 |
| Connections | Shopify、Klaviyo 用原配置表。Toki 读 `hommio_integration` | Toki 探测通过后写 `provider = toki`、`status = ready`、`secret_ref = toki`。API key 不入库。断开写成 `missing_secret` |
| Coupons | `customer.nickname` 来自登录会话。券清单读 `hommio_coupon`、`hommio_coupon_asin`、`hommio_coupon_unlock`，Shopify 展示资料读 `hommio_shopify_coupon_display`，历史码读 `fc_coupon_campaign` 和 `fc_coupon_code` | Shopify 确认导入写入品牌目录和服务端展示资料，关联所属 `fc_coupon_campaign`。正式 DTC 券表只读，积分门槛由 Points 保存。 |
| Quikr | `hommio_quikr_link`、`hommio_product`、`hommio_coupon`、`hommio_campaign`、`hommio_quikr_document` | 新链接写入 `hommio_quikr_link`。说明和条目写入 `hommio_quikr_document` |
| Dashboard | `hommio_event`、`hommio_attribution_report`、`hommio_point_ledger`、`hommio_action_report`、`hommio_community_post`、`hommio_survey_response` | 样例同步写入带 `sample` 的行。真实埋点和归因导入还没接 |
| V1.1 Analytics | `hommio_event`、`hommio_attribution_report`、`hommio_community_setting`、`hommio_visible_community_post` | 按品牌、渠道和本月读取非样例开卡、领券、跳转、推荐点击、Quikr 搜索、问卷提交、社区曝光、原帖打开与社区商品点击。活跃家庭按 `sn` 去重，Quikr 采纳 `properties.query`、`properties.outcome` 聚合搜索词和命中，问卷按 `complete_survey` 事件计完成数，带 `properties.coupon_id` 的 `outbound_jump` 计带券出站。归因报告使用 `source`、`period_start`、`period_end`、`currency`、`attributed_revenue`、`attributed_orders`，排除样例。Belonging 读取授权 `enabled`、消费者已发布且可见总数和最新 100 条明细。视图字段为 `id`、`title`、`author`、`source`、`rating`、`image_url`、`product_id`、`product_title`，按 `posted_at` 和 `id` 排序。`community_product_click` 按 `properties.post_id`、`properties.product_id` 汇总。社区曝光和原帖点击按 properties.post_id 汇总，统计自接入起的实卡事件。DTC 搜索跳转率使用下方新的搜索与打开关联。 |
| V1.1 Product ranking | `hommio_product`、`hommio_product_list_item`、`hommio_event` | 目录按已登录 `customer_id` 和 `channel` 分页读取 `id`、`title`，用 `hommio_event.properties.product_id` 与目录主键匹配。DTC 曝光写入前以登记卡归属核对推荐名单的 `customer_id`、`channel`、`product_id` 及关联商品 `status`，通过后用事件主键去重。报表读取本月非样例曝光、推荐点击和出站事件。无目录曝光记录时曝光列缺数。点击为零时无转化率。 |
| 会员前提 | `customer_shopify` 配置、`hommio_integration` | 不在这里写等级。Toki 查询字段还没有 |

### Setup Status

2026-12-21 · S06。Quikr 的商品推荐指引使用 `GET /api/admin/setup-status?view=checklist&channel=dtc&scope=product-guidance`。只返回渠道、清单已有的店铺状态和是否存在有效商品。沿用登录品牌和渠道隔离，检查 `hommio_product` 排除样例、草稿及归档后按 `catalog_saved_at` 取一行。每项读取失败独立返回 null。无写入及表结构变化。

同项展示。设置清单按 `hommio_integration` 中 Toki 的 ready 状态和非空 `secret_ref` 判断是否绑定，与导航一致。账号需要续期时保留绑定判断，历史记录本身不代表仍绑定。该显示判断不切换积分来源，也不开放新券领取。

Analytics 首个读数使用 `GET /api/admin/dashboard-metrics?view=live-overview&channel=dtc&scope=active-households`，同样支持 Amazon。仅查询登录品牌、选中渠道下本工作区月初至当前时间的 `hommio_event` 中 `open_card` 记录，按发生时间和 ID 分页，排除样例及空卡号，按 `sn` 去重。仅返回渠道和数量，读取异常返回 null。随后使用原报表结果，不向浏览器下发卡号。

`GET /api/admin/setup-status?channel=dtc|amazon` 只读。登录身份决定品牌，渠道来自当前选择。店铺连接沿用设置页的配置账号范围。DTC 检查 `customer_shopify_config.shop_domain`、`access_token_ref` 和凭证是否存在，Amazon 检查 `reorder_selling_account.seller_id`。DTC 的 Loyalty 读当前品牌 `hommio_integration` 的 Toki 状态。订阅门户使用 Quikr 的手工链接。

资源检查按当前品牌和渠道读取 `hommio_product.external_id` 和当前券来源的 `hommio_coupon.external_id`。种子单列为 Sample data，有其他条目显示 Catalog available。订单的渠道和 `hommio_box.order_id` 用于判断有无箱子，旧订单缺少渠道行时归入 DTC。Batches available 表示已有箱子。Published 表示该渠道存在 `hommio_campaign.status = published` 的活动。失败的检查返回空值，界面显示 Unknown。检查过程不补种子、不保存状态。

## 和现行规格还没对齐的地方

这些是迁移文件里的现状，不是待办清单之外的新需求。

| 功能 | 迁移里的现状 |
| --- | --- |
| Products | `hommio_product` 是正式目录。DTC 从授权 Shopify 店铺导入。Amazon 从指定卖家和站点的 SP-API Listings／Catalog 同步。卖家 CSV 导入单独写 `reorder_product_version` |
| Coupons | 三张表已应用。DTC 的码仍用 `fc_coupon_campaign` / `fc_coupon_code`。还没有真实来源拉取 |
| Surveys | `repeat_days`、题目 `options`、答卷 `submission_id` 已在 2026-12-01 应用到 fridgechannel。问卷页保存和交卷写入这些列 |
| Points | `enabled`、`max_points`、`hommio_action_tier_reward` 已应用。Actions 页写入这些列。没有「是否奖励券」 |
| Community | `origin` 仍必填，只允许 `official` 或 `unofficial`。现行内容用 `source` 和 `kind`。开关写入 `hommio_community_setting`。每日发现及可见性见后续迁移 |

## 订单与箱子

`customer` 是品牌。订单沿用 `public."order"`，外键用 `(id, customer_id)`。数量、金额、模块、模板、地址在订单表上，这几份迁移没有改那些列。

Orders 列表的 `TotalPrice` 使用同一已鉴权订单读取返回的 `order.total_amount` 和 `order.currency`。原 `amount` 继续代表原小计。批次数取当前品牌、渠道、订单在既有 Batches 响应中关联的 `hommio_box` 数量；无箱为 0，未登记渠道保留原提示。

`fc_order_fulfillment` 一条订单一行。品牌后台读 `status` 当交付阶段。`design_approved` 以及之后的阶段才给出设计图。状态枚举保持原样，不在这里加新状态。

MOSH QA 订单 150 和 Tuft & Paw QA 订单 156 使用 `order.remark = 'Hommio demo order'` 与 `fc_order_fulfillment.invoice_number` 的 `DEMO-` 前缀标记。后台从 `order` 和 `order_item` 读取模拟汇总和行金额，从履约行和 `fc_order_fulfillment_event` 读取配送及时间线。演示付款使用 `event_type = 'demo_payment'`，金额取演示订单总额，付款时间取该事件。样例箱号和日期分别取对应 `hommio_box.box_code` 与 `created_at`。

### hommio_order_channel

一个订单在一个品牌下只有一个渠道。列表按这个字段切 DTC / Amazon。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| order_id | bigint | 是 | 连同 `customer_id` 指向 `order` |
| customer_id | bigint | 是 | 品牌 |
| channel | text | 是 | `dtc` 或 `amazon` |

主键 `(order_id, customer_id)`。

### hommio_order_design

设计锁定后的正反面图。没到 `design_approved` 时，页面不读这些行。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| order_id | bigint | 是 | 订单 |
| customer_id | bigint | 是 | 品牌 |
| side | text | 是 | `front` 或 `back` |
| image_url | text | 是 | 该面的图 |
| locked_at | timestamptz | 否 | 锁定时间 |

主键 `(order_id, customer_id, side)`。

### hommio_brand_setting

每个品牌一行。Hommio 改默认箱规，品牌只读箱规并可维护 Brand identity 外观。改默认箱规不回溯已经建好的箱子。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| customer_id | bigint | 是 | - | 主键，指向 `customer` |
| default_box_capacity | integer | 是 | 1000 | 新建箱子时抄入 `hommio_box.capacity`。必须大于 0 |
| brand_name | text | 否 | - | Brand identity 的品牌展示名称，去首尾空格，1–60 字符。DTC 和 Amazon 共用。 |

### hommio_box

每行对应订单里的一箱，也是品牌逐箱配置的一个 batch。`box_code` 是给人看的箱号，默认内容通过 `hommio_content_block.owner_id = hommio_box.id` 和 `owner_type = default` 关联。箱规可以和同订单的其他箱子不同。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| id | uuid | 是 | 主键。`hommio_card.box_id`、圈人规则的 `box_id` 指这里 |
| customer_id | bigint | 是 | 品牌。和 `id` 一起唯一，给卡的外键用 |
| order_id | bigint | 是 | 所属订单 |
| box_code | text | 是 | 品牌内唯一的箱子编号，1 到 80 个字符 |
| capacity | integer | 是 | 这箱的容量。2026-12-01 起只要求大于 0，不再限制 500 或 1000 |
| created_at | timestamptz | 是 | 创建时间 |

### hommio_card

箱子里的一张卡。SN 全局唯一。给定箱子列出 `box_id` 下的 SN；给定 SN 反查箱子。编号可以沿用现有 `magnet_sn` 的值，从属关系以这张表为准。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| customer_id | bigint | 是 | 品牌 |
| sn | text | 是 | 卡号。主键的一部分，另外全局唯一。形式是 4 到 80 位大写字母、数字或连字符 |
| box_id | uuid | 是 | 所属箱子 |
| created_at | timestamptz | 是 | 创建时间 |

主键 `(customer_id, sn)`。

### hommio_integration

Toki 的连接状态。只存凭证引用，不存明文。新库及升级后仅允许写入 `toki`。迁移 `20261221151000_hommio_toki_provider_only.sql` 保留已有记录。如有其他历史提供方，约束先检查新增和更新的行，清理旧行前不验证存量。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| customer_id | bigint | 是 | - | 品牌 |
| provider | text | 是 | - | `toki` |
| status | text | 是 | `missing_secret` | `missing_secret`、`ready`、`rejected` |
| secret_ref | text | 否 | - | 凭证引用 |
| checked_at | timestamptz | 否 | - | 最近一次检查 |

主键 `(customer_id, provider)`。`provider = toki` 且 `status = ready` 时，积分走上报，券走 Toki。会员不从这里读等级。

## 维度、事件、指标

维度是一份库。Campaign 和问卷读同一份，不各写名单。停用、新增或改一行的出现条件，所有圈人的地方一起变。出现条件在 `requires`。`20261201193000_hommio_dimension_library.sql` 已于 2026-12-01 应用到 fridgechannel。后台圈人从 `hommio_dimension_def` 读取。

### hommio_dimension_def

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| key | text | 是 | - | 主键。圈人规则和值表都用这个 key |
| label | text | 是 | - | 给人看的名称 |
| channels | text[] | 是 | - | 哪些渠道能用这行。值是 `dtc`、`amazon` |
| grain | text | 是 | - | `sn`、`box` 或 `customer`。Batch 的粒度是 `box` |
| filterable | boolean | 是 | true | false 时不能拿来圈人。没有稳定来源的行先关着 |
| value_type | text | 是 | `text` | 值的类型说明。判断代码不靠这个字段分支 |
| requires | text | 是 | `always` | `always`、`shopify_and_toki`、`klaviyo`。品牌没满足条件时，Campaign 和问卷都不显示这行。2026-12-01 已应用到 fridgechannel |

已写入的 key：`batch`、`shopping_ingredient`、`survey_answer`、`city`、`device`、`visited`、`product_click`、`visit_time`、`hommio_action`、`membership_tier`。`grain = box` 的 `batch` 仍用箱子勾选，不在维度输入框里再出现一次。`device`、`visited`、`product_click`、`visit_time`、`hommio_action`、`survey_answer` 先关着，不参与圈人。`membership_tier` 的条件是 `shopify_and_toki`，只给 DTC。Klaviyo 同步来的事件以后按事件名再插行，条件是 `klaviyo`。

### hommio_dimension_value

一张卡在某个维度上的一个值。购物清单食材、问卷答案写入后，Campaign 才能筛到。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键 |
| customer_id | bigint | 是 | - | 品牌 |
| sn | text | 是 | - | 哪张卡。没有指向 `hommio_card` 的外键 |
| dimension_key | text | 是 | - | 指向 `hommio_dimension_def.key` |
| value | text | 是 | - | 观察到的值 |
| observed_at | timestamptz | 是 | now() | 观察到的时间 |

索引 `(customer_id, sn, dimension_key)`。

### hommio_event

消费者行为的原始行。消费者项目调用埋点接口，由服务端写入。见 `docs/consumer-integration.md`。指标要哪个事件名、哪个 `properties` 字段，见 `docs/dashboard-metrics.md`。`20261201240000_hommio_dashboard_facts.sql` 给 `(customer_id, channel, name, occurred_at)` 加了索引。没有这些事件时，行为指标不显示成 0。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键 |
| customer_id | bigint | 是 | - | 品牌 |
| sn | text | 否 | - | 哪张卡。没有卡的事件可以空 |
| channel | text | 是 | - | `dtc` 或 `amazon` |
| name | text | 是 | - | 事件名。指标按这个名字取行 |
| occurred_at | timestamptz | 是 | - | 发生时间 |
| properties | jsonb | 是 | `{}` | 事件附带数据 |

### hommio_metric_def

指标库。`channels` 里没有的渠道，Dashboard 不提供这个指标。积分发放、积分动作完成、券漏斗只在 `dtc`。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| key | text | 是 | 主键 |
| label | text | 是 | 给人看的名称 |
| board | text | 是 | 分组：`overview`、`conversion`、`quikr`、`utility`、`belonging`、`rewards`、`business` |
| channels | text[] | 是 | `dtc`、`amazon` 或两边 |
| basis | text | 是 | `event`、`estimate` 或 `report`。`20261201240000` 加上。默认 `event` |

已写入的 key 见 `20261201120000_hommio_brand_console.sql` 末尾的 insert。`revenue_household` 和 `repurchase_rate` 是 `estimate`。`cumulative_revenue`、`verified_attributed_sales`、`revenue_report` 是 `report`。其余是 `event`。口径见 `docs/dashboard-metrics.md`。

### hommio_attribution_report

品牌归因平台按周期交来的合计。DTC 来自 Shopify 归因，Amazon 来自 Amazon Attribution。一行是一个品牌、一个渠道、一个来源、一个闭合周期。没有 SN。估算出来的复购家庭不写进这张表。

定时更新按自然月覆盖同一行。唯一键是 `(customer_id, channel, source, period_start, period_end)`。拉取任务还没做。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键 |
| customer_id | bigint | 是 | - | 品牌 |
| channel | text | 是 | - | `dtc` 或 `amazon` |
| source | text | 是 | - | `shopify` 或 `amazon_attribution`。Shopify 只能配 DTC，Amazon Attribution 只能配 Amazon |
| period_start | date | 是 | - | 周期开始，含当天 |
| period_end | date | 是 | - | 周期结束，含当天。不能早于开始 |
| currency | text | 是 | - | 币种 |
| attributed_revenue | numeric(14, 2) | 是 | - | 这一周期归因到 Hommio 的金额。不为负 |
| attributed_orders | integer | 否 | - | 同一周期的订单数。可以空。不为负 |
| imported_at | timestamptz | 是 | now() | 这次写入的时间 |
| sample | boolean | 是 | false | `20261201250000` 加上。样例同步写入 true。真实报告是 false |

### hommio_dashboard_layout

品牌在一个渠道上把指标排成什么顺序。DTC 和 Amazon 各排各的。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| customer_id | bigint | 是 | 品牌 |
| channel | text | 是 | `dtc` 或 `amazon` |
| metric_key | text | 是 | 指向 `hommio_metric_def.key` |
| position | integer | 是 | 从小到大排列 |

主键 `(customer_id, channel, metric_key)`。

## Campaign

活动使用下面的独立表。共享库已应用 `20261202211000_hommio_campaign_delivery.sql`、`20261203031215_hommio_campaign_lifecycle_v11.sql` 和 `20261202220000_hommio_campaign_matching_indexes.sql`。新版列表和预览按登录品牌及所选渠道读；按 SN 的正式 Banner 复用 `hommio_home`，草稿预览根据同卡当前事实计算。 正式首页及 SN 预览从已有的排序结果返回前五张 Banner。完整命中集仍用于问卷、推荐和活动计数。 Review 摘要的商品型 Banner 按已配置的 `productId` 读取同品牌、同渠道且可投放的 `hommio_product.title/url`。活动页型直接展示已保存链接。

### hommio_campaign

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键。内容块和圈人规则的 `owner_id` 指这里 |
| customer_id | bigint | 是 | - | 品牌 |
| channel | text | 是 | - | `dtc` 或 `amazon` |
| name | text | 是 | - | 活动名 |
| starts_at | timestamptz | 是 | - | 开始。区间外的卡看默认内容 |
| ends_at | timestamptz | 是 | - | 结束 |
| status | text | 是 | `draft` | `draft`、`published`、`paused`、`ended`。只有有效期内的 `published` 活动进入 Quikr 和卡面 |
| priority | integer | 是 | 3 | 数据库和编辑器均限 1–5。正式首页和按 SN 预览均依优先级降序 |
| draft_payload | jsonb | 否 | - | 编辑器工作副本。保存副本保留已发布活动，发布后清空 |
| description | text | 否 | - | 发布后的活动说明 |
| revision | integer | 是 | 0 | 拒绝覆盖其他运营同事的保存，写入时递增 |
| updated_at | timestamptz | 否 | - | 新生命周期写入时记录更新时间 |
| creation_key | uuid | 否 | - | 登录品牌及渠道内的新建请求去重标识 |

### hommio_audience_rule

Campaign 和问卷共用。`owner_type` 决定 `owner_id` 指向哪张表。迁移里 `owner_id`、`box_id` 没有外键。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键 |
| customer_id | bigint | 是 | - | 品牌 |
| owner_type | text | 是 | - | `campaign` 或 `survey` |
| owner_id | uuid | 是 | - | 活动或问卷的 id |
| kind | text | 是 | - | `batch` 用箱子，`dimension` 用维度 |
| box_id | uuid | 否 | - | `kind = batch` 时是 `hommio_box.id` |
| dimension_key | text | 否 | - | `kind = dimension` 时指向维度定义 |
| operator | text | 是 | `eq` | 比较方式。现在只用等于 |
| value | text | 否 | - | 维度要等于的值 |

`kind = batch` 时，箱子里的 SN 在活动期内看到活动内容。`kind = dimension` 时，`hommio_dimension_value` 对得上、并且维度定义 `filterable` 且渠道匹配，这张卡才命中。

正式卡的 For You 目前匹配箱子、购物清单食材和 Amazon 的 `amazon_asin`。ASIN 事实写入 `hommio_dimension_value`，按 `customer_id` 与 `sn` 归属，只用于 Amazon 渠道，不区分大小写。活动目标商品的 ASIN 由商品目录提供，受众 ASIN 由卡的事实提供。

### hommio_content_block

活动或默认内容的一块。新版 Campaign 发布一条 `hero`，可再发布一条 `survey_coupon_reward`。For You 的独立产品列表来自 `hommio_product_list_item`。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键 |
| customer_id | bigint | 是 | - | 品牌 |
| owner_type | text | 是 | - | `campaign` 或 `default` |
| owner_id | uuid | 是 | - | 活动 id。默认内容时也用这个 uuid 指默认那一组 |
| block_type | text | 是 | - | 块类型 |
| payload | jsonb | 是 | - | 块的内容 |
| sort | integer | 是 | 0 | 同一主人下的顺序 |

- `banner.payload` 保存 `productIds`、`imageUrl`、`alt` 和 `targetUrl`。消费者只取匹配卡、渠道和时段的前五条。正式链接由服务端附上现有渠道归因。
- `brand_default_banner` 保存每个品牌的默认 Creative。`owner_type='default'`，`id` 和 `owner_id` 都是同一品牌作用域内派生的稳定 UUID。`payload` 保存共享的 `imageUrl`、`alt`、`background`、`ctaLabel` 与 `updatedAt`。`destinations` 按 `dtc`／`amazon` 分别存商品 ID、HTTPS 活动地址或显式空值。首次保存使用既有主键，后续保存比较已读版本，避免覆盖其他渠道的并发修改。未写入时，读当前品牌既有渠道 `hero`（DTC 优先），没有有效图片时返回应用预置图。上传确认在 `hommio_campaign_banner_asset` 登记素材，Save 才更新默认内容块。
- `survey_coupon_reward.payload` 保存一对 `surveyId`、`couponId`。`hommio_save_campaign` 串行校验同一品牌、同一渠道内的已发布排期。任意时段重叠时，同一份问卷只能发布一个绑定。
- 早期 `offer.payload.kind` 为 `coupon` 或 `store_promotion`。早期活动补齐 Banner 后可进入新版轮播。

### hommio_campaign_banner_asset

上传和生成的图按 `customer_id`、`channel`、`image_url` 登记，保存 `product_ids` 和 `alt`。Creative 自 2026-12-07 起将已确认的上传图保存为 960×1280 的 3:4 竖图。历史 1200×675 横图继续回读。兼容生成入口使用同品牌与渠道的 `hommio_product.title / image_url / quikr_details / vendor / brand` 和已配置的品牌视觉素材。AI 候选只在明确确认后登记。确认的上传与 AI 图的 `product_ids` 为空数组，原商品合图保留登记的商品顺序。发布只接受当前品牌与渠道已登记的图片。图片文件存入既有对象存储。记录启用 RLS，由服务端访问。

`consumer_webp_base64` 是可为空的 DTC 完整移动 WebP，最大 81,920 个 base64 字符。确认图写入时生成移动版本。`hommio_card_home_with_hero` 复用原登记卡首页函数，按首页实际首张活动图的品牌、渠道和原图 URL 精确读取。函数仅授予服务角色执行权限。普通读取、旧图和需要已登录 Toki 会员专属匹配的首页沿用原图。

素材的可空 `editor_thumbnail text` 保存服务端由同一确认图生成、最长边 320 px 的 WebP 数据地址。单活动详情 `hommio_campaign_editor_rows` 只取本品牌和渠道下草稿及正式 hero 对应的缩略图，旧素材回退原图。列表和消费者继续读取原合同。见[后台素材缩略图迁移](../supabase/migrations/20261205065240_hommio_banner_editor_thumbnail.sql)。

Creative 的商品选择读取 Products 共用的 `hommio_product` 目录，按已授权 `customer_id` 和所选 `channel` 隔离，筛除 `status` 为 `draft` 或 `archived` 的记录。DTC 选择器返回内部 `id`、`title` 和 `image_url`，选品、Review 和发布使用商品 ID。Amazon 选择器同时返回由 `url` 判断的购买去向状态。

正式磁贴使用每个活动的一张 `hero`，唯一索引校验其数量。新版编辑器保存的 `banner` 在发布事务内同时保存为正式卡的 `hero`。品牌在编辑器配置图片、描述、背景色和按钮文字。商品型 `hero` 的 `payload.destinationType` 为 `product`，`productId` 指本品牌同渠道 `hommio_product.id`，读取时取当前商品链接。DTC 发布及首页排位允许有效目录商品的 `url` 为空，详情读取再按 `external_id`、`handle`、`quikr_source` 与当前 `customer_shopify_config.shop_domain` 查询可公开的店面商品页。商品失效则跳过该 Banner。活动页型使用 `destinationType: "activity"` 和 `payload.url`。原有单 Banner 记录继续按保存的链接展示。下方商品列表由 `hommio_product_list_item` 单独读取。

2026-12-07 · Creative 的 `creative-upload` 确认接口从最终裁切图读取可识别的边缘背景，返回 `background`（`#RRGGBB` 或 `null`）。Save draft 写入既有 `hommio_campaign.draft_payload.banner.background`，发布事务写入 `hommio_content_block` 的 `hero.payload.background`，分组目的地继续继承同一张图片的背景。更换图片时更新该值。自 2026-12-09 起，多色边缘采用提取排序首项，无可识别颜色或移除图片时省略该值。素材登记表沿用现有列。正式和画像 For You 读取各 Banner 的 `background`，缺值使用消费者默认样式。

2026-12-09 · Banner Review 的组件预览只读当前品牌外观、渠道商品和出站配置。已移除预览会话的日志写入及未执行的 `20261209062000_hommio_preview_log.sql` 建表提案。正式实卡事件继续按现有路径写入 `hommio_event`。

`hommio_shopping_recommendations` 在 DTC 复用 `hommio_campaign.sn_groups` 中实际匹配卡的商品体验和正向 `shopping_list_interest` 分支，以及旧 `hommio_audience_rule` 的食材条件。通过登记 SN 限定品牌与渠道，再从 `hommio_product` 读取商品并按优先级去重。沿用已发布 `hero`，仅服务角色可读取，服务端继续校验购买地址。

`offer` 的 payload 是 `{ "kind": "coupon" }` 或 `{ "kind": "store_promotion" }`。`recommended_products` 指向商品。Coupons 页的券见下方「优惠券」，不写进这个 payload。

### hommio_store_promotion

店铺活动。可以被 Campaign 的 offer 选中。它不是 Coupons 页的 Shopify / Toki / Amazon 券。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键 |
| customer_id | bigint | 是 | - | 品牌 |
| channel | text | 是 | - | `dtc` 或 `amazon` |
| title | text | 是 | - | 名称 |
| url | text | 是 | - | 跳转地址 |
| enabled | boolean | 是 | true | 是否还能被选中 |

## 商品与追踪

### hommio_product

一个品牌、一个渠道、一个外部编号一行。DTC 的外部编号是 Shopify 商品 id 或 handle。Amazon 的外部编号是 ASIN。社区只在对上恰好这一行时写入 `product_id`。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键。社区 `product_id` 指向这里 |
| customer_id | bigint | 是 | - | 品牌 |
| channel | text | 是 | - | `dtc` 或 `amazon` |
| external_id | text | 是 | - | 渠道里的商品编号 |
| title | text | 是 | - | 商品名。帖子和评价用它做整词匹配 |
| tags | text[] | 是 | `{}` | DTC 商品标签。社区自选模式要求命中其中的标签 |
| url | text | 否 | - | 商品自己的地址。社区链接用它，不用原文地址 |
| handle | text | 否 | - | DTC 的 Shopify handle |
| product_type | text | 否 | - | DTC 的 productType。Quikr 匹配词用它 |
| vendor | text | 否 | - | DTC 的 vendor |
| status | text | 否 | - | DTC 的 active、draft 或 archived。刷新只保留 active |
| image_url | text | 否 | - | 图片 |
| price | text | 否 | - | DTC 价格原文 |
| asin | text | 否 | - | Amazon ASIN。外部编号也用它 |
| brand | text | 否 | - | Amazon brand |
| product_types | text[] | 是 | `{}` | Amazon productTypes |
| classifications | text[] | 是 | `{}` | Amazon classifications |

唯一 `(customer_id, channel, external_id)`。后台目录把 `external_id` 当作外部商品编号，发布与消费者关联使用 `hommio_product.id`。Amazon SP-API 商品的 `external_id` 为 `sp-api:{marketplace_id}:{seller_id}:{asin}`；单独的 `asin` 列供 Amazon 查询和展示。

`20261203100259_hommio_amazon_catalog.sql` 已于 2026-12-03 应用到线上 fridgechannel。迁移为 Amazon 同步行加入 `amazon_selling_account_id`、`amazon_marketplace_id`、`amazon_marketplace`（站点代码）和 `amazon_seller_id`。卖家配置以 `(id,customer_id)` 关联。LWA 凭据和 Amazon Catalog 品牌名通过现有服务端密钥存储保存，按品牌、账号、卖家和站点构造引用。普通产品记录不含密钥或引用。

`hommio_amazon_catalog_sync` 按品牌、账号、站点和卖家记录最近成功的同步开始时间。仅服务端可读写。RPC `hommio_save_amazon_catalog` 复查活跃账号，在事务内按唯一键更新商品与同步时间。同一范围中本次不再返回的商品改为 `archived`，保留商品主键。外部读取未完成时不调用发布 RPC。RPC `hommio_amazon_catalog_offers` 为当前品牌返回该同步来源中仍允许打开的卖家链接及已停用的链接。

### hommio_tracking

每个品牌每个渠道一个追踪串。品牌角色不能改。商品跳转和社区的 `product_url` 附上这个串。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| customer_id | bigint | 是 | 品牌 |
| channel | text | 是 | `dtc` 或 `amazon` |
| tag | text | 是 | DTC 是 UTM 查询串。Amazon 是 Attribution tag |

主键 `(customer_id, channel)`。

## 优惠券

`20261201200000_hommio_coupon.sql` 已应用到 fridgechannel。V1.1 按登录品牌及选择的渠道读 `hommio_coupon`，跳过历史来源样例。Shopify 扣减实际码池时依赖 `fc_coupon_campaign`、`fc_coupon_code` 和 `fc_coupon_assignment`。领取总上限是 `hommio_coupon.claim_limit`，与可用码数独立。正式 DTC Coupons 表格只读，Points 页面负责 `hommio_coupon_unlock` 的门槛。已授权店铺的折扣候选需由运营确认后加入目录。Shopify Admin 凭据不可用时回读现有库记录。

Shopify 导入候选表从 `fc_coupon_campaign` 读取折扣属性。已导入行优先读当前品牌 `hommio_coupon` 保存的实际起止时间和 Shopify 状态（含空截止日期），结合 `hommio_shopify_coupon_display` 显示权益。未导入行沿用关联活动的可用信息。`hommio_import_shopify_coupons` 在同一事务保存所选折扣的品牌目录和展示资料。品牌后台的正式 Coupons 在表内查看这些字段与已保存的解锁条件。历史已关联折扣优先显示 Shopify 已同步到 `fc_coupon_code` 且有 `shopify_redeem_code_id` 的真实码，未关联的历史券显示自身已存的本地码。展示用码不加入 `fc_coupon_code`，也不改变已分配记录。

清单只显示当前来源。DTC 没接 Toki 时是 `shopify`。接上 Toki 后是 `toki`，已经同步过的 Shopify 行留着，不出现在清单上。Amazon 只显示 `amazon`。

### hommio_coupon

一张已同步的券。同一个外部编号只留一行。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| id | uuid | 是 | 主键 |
| customer_id | bigint | 是 | 品牌 |
| channel | text | 是 | `dtc` 或 `amazon` |
| source | text | 是 | `shopify`、`toki`、`amazon` |
| external_id | text | 是 | Shopify discount node id、Toki 的券 id，或 Amazon `promotionId` |
| title | text | 是 | 清单上的名称 |
| status | text | 否 | 来源给的状态。Shopify 的可用与否看 `enabled`，不把来源状态当成可用开关 |
| starts_at | timestamptz | 否 | Shopify 的开始时间 |
| ends_at | timestamptz | 否 | Shopify 的结束时间 |
| schedule | text | 否 | Amazon 的档期原文 |
| enabled | boolean | 否 | 只有 Shopify 由品牌写入。Toki 和 Amazon 为空 |
| claim_mode | text | 否 | DTC Shopify 可设置 `direct` 或 `points`。历史 `campaign` 保留原受众限制，NULL 继续沿用原活动与积分资格 |
| archived_at | timestamptz | 否 | 归档时间。非空时 enabled 必须为 false，恢复时仍暂停新领取 |
| published_once | boolean | 是 | 默认 false。首次开放领取后保留 true，区分暂停和未发布 |
| claim_limit | integer | 否 | 只有 Shopify。这张券在 Hommio 上最多可兑的次数。空表示还没设置 |
| campaign_id | uuid | 否 | 对上的 `fc_coupon_campaign`。只有 Shopify 可能有。发码仍走那套码表 |
| synced_at | timestamptz | 是 | 最近一次同步。同步只改来源字段，不改 `enabled`、`claim_limit` 和解锁行 |

唯一约束 `(customer_id, source, external_id)`。`channel` 必须和来源一致：`amazon` 来源只能是 Amazon 渠道，另外两个来源只能是 DTC。

2026-12-22 · F09/F10 仓库迁移 `20261222210000_hommio_coupon_operations.sql`，生产已应用为 `20261222124555`。Shopify 的 status 独立显示。published_once 按 enabled、points/campaign 规则或已有 fc_coupon_assignment 回填，历史上关停且没有发放记录的直接券可能显示未发布。hommio_coupon_publication 防止旧编辑器重开归档券。管理员调用 POST /api/admin/coupons/archive 后由 hommio_archive_coupon 按品牌更新可写 DTC Shopify 券，保留 Shopify 折扣、码池和历史领取。当时 hommio_active_coupon_campaigns 按已发布、当前有效的 hommio_campaign.sn_groups 中 experience.couponId 统计去重活动数。2026-12-23 的 F14 迁移已取消这项关联。

2026-12-22 · F09/F10 仓库迁移 `20261222220000_hommio_retire_campaign_claim_rule.sql`，生产已应用为 `20261222124557`。取代 20261222113000 的三种写入选项。POST /api/admin/coupons/claim-rule 和 hommio_set_coupon_claim_rule 只允许写入 direct 或 points。expected.mode 仍可为 campaign 或 NULL，便于并发检查。原数据、问卷奖励关联、消费者可领资格及已发码记录均不回填或删除。

### 手动刷新 Shopify 优惠券

`20261218043234_hommio_refresh_shopify_coupons.sql` 新增只允许服务端调用的 `hommio_refresh_shopify_coupons(bigint,jsonb)`。管理员点击 Sync coupons，读完 Shopify 所有折扣码分页后，按当前品牌、DTC、Shopify 来源、券 ID 和折扣节点 ID 交叉核对。已导入券在同一事务内更新以下内容，任一步失败全部回滚。未返回的折扣、Excel 券和未导入的候选不改动。

- `hommio_coupon.starts_at / ends_at / status` 保存 Shopify 起止时间和小写外部状态，取消截止日期写 NULL。时间或状态变化时更新 `synced_at`。确认首次导入也保存外部状态。
- 同品牌同节点的 `fc_coupon_campaign` 以相同起止时间更新，已具备关联 ID 时还须匹配活动 ID。发券活动沿用仅 active 启用、其余 paused 的规则，变更时更新 `updated_at`。不更改领取开关、限领次数、积分门槛、Toki 来源、码池、已发券或核销记录。
- `hommio_shopify_coupon_display.display` 更新同一批返回的券码与规则。重复同步相同内容不重写。页面的 Shopify 状态与本地停止新领提示分别呈现。

### hommio_shopify_coupon_display

`20261204063000_hommio_shopify_coupon_display.sql` 新增服务端专用表。`coupon_id` 为主键并引用 `hommio_coupon.id`，`customer_id` 用于按当前品牌查询，`display` 是包括 `codes`（至多两个预览兑换码）、`hasMoreCodes`、`type`、`classes`、`details` 的 JSON 对象。历史记录为空时，后台用已保存的活动规则显示可读部分。

DTC Shopify Coupons 首次读取已保存的展示字段。旧券没有快照和已同步的真实码时，`GET /api/admin/coupons/shopify-codes` 按已登录品牌和 DTC 清单筛选目标 `hommio_coupon` 行，使用已连接店铺从 Shopify `codeDiscount.codes.nodes[].code` 读取并填入缺失快照。并发存在展示记录时保留已写入的快照。同步数据仅供品牌清单展示，发券仍读原码池。

### hommio_coupon_asin

Amazon 券上的 ASIN。一张券可以有多个。Shopify 和 Toki 不写。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| coupon_id | uuid | 是 | 指向 `hommio_coupon` |
| asin | text | 是 | 跳转用 `https://www.amazon.com/dp/{asin}` |

主键 `(coupon_id, asin)`。

### hommio_coupon_unlock

一行是一个解锁条件。不在 `hommio_coupon` 上放积分列。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| coupon_id | uuid | 是 | 指向 `hommio_coupon` |
| condition_key | text | 是 | 这一版只有 `points`。以后另一种条件是另一行，不改这张表 |
| audience | text | 是 | 这一版只有 `everyone`。以后某一会员档是另一行，audience 写成档名 |
| points | integer | 是 | `condition_key = points` 时，这一行人要多少分。0 或正整数 |
| writable | boolean | 是 | 品牌在页面上写的为 true。以后从 Toki 同步来的只读价格为 false。同步不得覆盖 `writable = true` 的行 |

主键 `(coupon_id, condition_key, audience)`。

这一版只有 Shopify 来源、且 Toki 还没接上时，品牌点开保存才会插入一行：`points` / `everyone` / `writable = true`。Toki 来源和 Amazon 来源不插入。会员档要等 Toki 接上才知道，而接上之后清单不再编辑 Shopify 券的价格，所以这一版不插入档位行。

2026-12-22 · F09 / F10 领取方式更新。迁移 `20261222113000_hommio_coupon_claim_modes.sql` 增加可空 `hommio_coupon.claim_mode`，原有行保留 NULL。新 `hommio_set_coupon_claim_rule` 仅服务角色执行，品牌、渠道、Toki、原始模式／分值／启用状态及可写规则复核后同事务更新：direct 对应全员 0 分，points 对应正积分门槛，campaign 移除全员门槛且仅当前匹配活动消费者可领。`enabled` 控制新领取；历史码和其他受众规则保留。旧 Points 发布函数沿用历史编辑接口，明确的新 direct／campaign 模式拒绝旧积分更新。`hommio_import_shopify_coupons` 新页面明确传入 publish，新增券保存 direct 和 0 分，publish 决定 enabled，重复导入不修改既有规则；旧入口缺 publish 保留历史未配置行为。`hommio_card_coupon_offers` 复用旧码池、限制、有效期、领取前资格与历史模式，明确的新 points 不受 Campaign 命中绕过门槛，campaign 按同卡当前活动匹配返回 0。`hommio_claim_card_coupon` 继续在锁定券与码池后使用该读取。Coupons 首读含 `claimMode` 与已存门槛，旧库可兼容读取历史字段。

零门槛领取在同一事务中跳过积分余额查询，正积分门槛继续核对账本，不扣积分。原分配原因、限领统计、库存及事件幂等合同沿用。

## 问卷

`points` 和 `max_points` 已由 `20261201210000_hommio_survey_points.sql` 于 2026-12-01 加到 fridgechannel 的 `hommio_survey`。DTC 在可编辑的单份问卷设置每次分值及每卡上限，留空保存为 null。Amazon 这两列必须为空。问卷页保存时写入 `hommio_survey`、`hommio_survey_question` 和 `hommio_audience_rule`。交卷写入 `hommio_survey_response`。

2026-12-09 · D07／F09 逐卷积分编辑移到 Points。`hommio_points_survey_rewards` 仅读取当前品牌的 DTC 问卷 ID、名称、奖励、修订、状态、是否可编辑，以及匹配当前已连接店铺的 `hommio_toki_activity_rule` 状态。`hommio_save_points_survey_rewards` 复用问卷提交锁，核对排期、修订、普通与 Campaign 历史答卷，再写 `hommio_survey.points` 和 `max_points`。现有触发器更新修订和 Toki 同步规则。选 No reward 将两字段设为 NULL。普通积分动作变更可在同一事务通过原发布函数写入。问卷编辑页回显和携带已存奖励，继续写入原问卷配置和题目。新 RPC 仅服务角色可执行。

圈人用 `hommio_audience_rule`，`owner_type = survey`，和 Campaign 读同一份维度库。

4178 原型的问卷启停保存在当前渠道的浏览器资源 `resource-surveys`。配置保留原问卷 ID，以 `status` 记录 Draft、采用排期的 Active 或手动 Paused，结合 `startsAt`、`endsAt` 得到列表生效状态。原型从独立的 `survey-response-history-<问卷 ID>` 读取样例答卷汇总（`at`、`cards`、`questions`），内置 SUR-001 样例为 64 张卡。编辑权限检查该 ID 是否有历史答卷，本期展示再看汇总对应时间。副本使用新 ID。此结构只用于原型，本轮无数据库迁移。

同一张卡不是永远只能填一次。品牌在问卷上设定 `repeat_days`：这么多天内这张卡只能交一次，过了天数且问卷仍在进行中可以再交。`repeat_days` 为 0 时一张卡只交一次。`20261201260000_hommio_feature_fields.sql` 已把 `repeat_days`、题目 `options`、一次提交的 `submission_id` 应用到 fridgechannel。

### hommio_survey

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| id | uuid | 是 | 主键 |
| customer_id | bigint | 是 | 品牌 |
| channel | text | 是 | `dtc` 或 `amazon` |
| title | text | 是 | 问卷标题 |
| starts_at | timestamptz | 否 | 有效期开始 |
| ends_at | timestamptz | 否 | 有效期结束。和 `starts_at` 一起算出未开始、进行中、已结束 |
| repeat_days | integer | 是 | 0 | 同一张卡两次提交至少间隔这么多天。0 表示只能交一次 |
| points | integer | 否 | - | 这一份问卷交一次得到的分。Amazon 必须为空 |
| max_points | integer | 否 | - | 同一张卡从这一份问卷最多拿到的分。Amazon 必须为空 |
| reward_coupon_id | uuid | 否 | NULL | 引用 hommio_coupon.id。DTC 自管问卷的可选奖励，可与 points 并存 |
| lifecycle_state | text | 否 | `draft`、`paused` 或 `scheduled`；旧行为空继续按排期生效 |
| revision | integer | 是 | 每次数据库修改递增，阻止旧页面覆盖新状态 |
| updated_at | timestamptz | 否 | 保存配置或状态时更新 |
| purpose / internal_notes | text | 否 | 品牌侧用途和内部备注 |
| creation_key | uuid | 否 | 同一品牌和渠道内幂等，重复的新建或复制返回原记录 |

正式 DTC Survey 编辑器把每次积分和每卡总积分上限作为 `points` 与 `maxPoints` 交给现有问卷保存接口。未填写仍保存 `null`，明确填写的 0 保持为 0。已发布及有正式答卷的记录继续由生命周期和修订检查保护。

2026-12-22 · D07 仓库迁移 `20261222210000_hommio_coupon_operations.sql`，生产已应用为 `20261222124555`。hommio_change_reward_survey 沿用原创建键、修订和问卷编辑约束，复制保留券。保存遗漏 rewardCouponId 时保留原值，显式 null 清除。校验当前品牌、DTC、非 Toki、券及码池可用性。按 customer_id、reward_coupon_id 建部分索引。

正式 complete_survey 事件写入后，hommio_issue_survey_reward 核对同卡、同卷、同 submission_id 的答卷。hommio_coupon_candidates 对本卡待答的奖励券屏蔽普通领取。答卷触发的 hommio_issue_coupon 可使用活动专属券，保留门槛、库存、限额和锁，按 magnet_id 与品牌券活动去重。已有分配不再发码。首次应发未发时抛 HC001，答卷、积分、事件和分配一起回滚。归档正在使用的奖励券会阻止尚未领奖的卡交卷，须先更换奖励或恢复并重新开放领取。新内部 RPC 仅服务角色执行，消费者端原可领清单与领取 RPC 签名不变。

### hommio_survey_question

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键 |
| survey_id | uuid | 是 | - | 所属问卷，问卷删除时级联 |
| prompt | text | 是 | - | 题干 |
| required | boolean | 是 | false | 是否必答 |
| position | integer | 是 | 0 | 题目顺序 |
| options | text[] | 是 | `{}` | 单选和多选保存至少两个互异选项。文本和评分使用空数组 |
| question_type | text | 是 | `single_choice` | 正式题型，可为 `single_choice`、`multiple_choice`、`text_input`、`rating`。旧题沿用默认值 |
| rating_scale | integer | 否 | - | 只在评分题设置，值为 3、4、5、7 或 10，最低分为 1 |

### hommio_survey_response

品牌页面按当前周期汇总人数。普通问卷沿用 `repeat_days`。Campaign 奖励问卷按 SN 和 Survey ID 只交一次，既有正式答卷也计入。一次提交用同一个 `submission_id` 把各题答卷收在一起。旧行可以没有这个编号。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键 |
| survey_id | uuid | 是 | - | 问卷 |
| question_id | uuid | 是 | - | 题目 |
| sn | text | 是 | - | 哪张卡提交的 |
| answer | text | 否 | - | 单选的选项、去掉前后空白的文本答案或评分数字的文本存储 |
| selected_options | text[] | 否 | - | 多选的非空互异选项数组。每道题仍为一条响应行，与 `answer` 互斥 |
| created_at | timestamptz | 是 | now() | 提交时间 |
| submission_id | uuid | 否 | - | 同一次交卷的各题共用。新交卷必写。旧行可以空 |

`20261207120000_hommio_survey_question_types.sql` 增加题型和答卷字段，已于 2026-12-07 应用到 `fridgechannel`。服务角色通过 `hommio_change_typed_survey` 原子保存含非单选题的问卷，旧单选写入保持兼容。复制带出题型及评分范围，发布沿用修订、排期和正式答卷保护。标准人群维度保留原单选映射。Earn points、Toki 和 Campaign 交卷复用题型校验，按已有约束写入答卷和奖励。品牌 View results 以本期各卡最后一次提交为准，为多选按题计作答人数和占比，文本按回答归并计数，评分计算分布及平均值。

新建发布沿用同一个保存事务提交 `state: scheduled`，沿用 `creation_key` 防重复。事务检查排期与受众，成功后更新原 `lifecycle_state` 并唤起 DTC 已有 TOKI 规则同步。清单根据 `starts_at` 和 `ends_at` 显示 Active 或 Upcoming。

`20261209043439_hommio_edit_upcoming_survey.sql` 已于 2026-12-09 应用到 4180 使用的 `fridgechannel` 数据库。按数据库当前时间仍处于 Upcoming 且历来零份正式答卷的原卷可通过 `hommio_change_survey` 按相同 ID 保存，`lifecycle_state` 使用 `scheduled`。原事务继续校验品牌、渠道、修订、排期、受众和历史答卷，并接受无结束时间的排期。普通、分组及其他题型的保存入口共用该事务。

### hommio_campaign_survey_completion

主键是 `customer_id`、`channel`、`sn`、`survey_id`。`campaign_id`、`coupon_id`、`fc_user_id` 固定为首次提交的活动、券和已验证身份。唯一的 `submission_id` 关联答卷，`submitted_at` 留下首次提交时间。`issue_state` 为 `pending`、`issued` 或 `failed`。发券成功后 `assignment_id` 指向 `fc_coupon_assignment`。

`hommio_submit_campaign_survey` 在同一事务记录答卷和待发奖励，复用共享或独享码的发券函数。库存不足保留已提交答卷，重试继续发这笔奖励。旧答卷写入入口受触发器约束，以免绕过已开始的绑定或正式提交记录。这条路径只写答卷、发放记录和现有券码分配。积分与兑换仍走各自流程。表启用 RLS，由服务端访问。

## 购物清单

清单没有品牌开关。默认菜谱和品牌菜谱用 `owner` 区分。

### hommio_recipe

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| id | uuid | 是 | 主键 |
| customer_id | bigint | 否 | 品牌。Hommio 默认菜谱可以不绑品牌 |
| owner | text | 是 | `hommio` 或 `brand` |
| title | text | 是 | 菜谱名 |
| body | text | 是 | 做法 |

### hommio_pairing

一道菜谱上的一个搭配。品牌页面把自己产品的搭配写成 `owner = brand`。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| id | uuid | 是 | 主键 |
| customer_id | bigint | 否 | 品牌 |
| owner | text | 是 | `hommio` 或 `brand` |
| ingredient_name | text | 是 | 食材或搭配名 |
| recipe_id | uuid | 是 | 所属菜谱，菜谱删除时级联 |

### hommio_list_item

持卡人写在自己卡上的一项。另一张卡读不到。写入后，同一 SN 在 `hommio_dimension_value` 增加 `dimension_key = shopping_ingredient` 的行，Campaign 才能拿食材圈人。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键 |
| customer_id | bigint | 是 | - | 品牌 |
| sn | text | 是 | - | 哪张卡 |
| label | text | 是 | - | 持卡人写的内容 |
| purchased | boolean | 是 | false | 当前是否已购 |
| revision | integer | 是 | 1 | 同卡并发保护 |
| kitchen | jsonb | 否 | - | 手写量、菜谱份量来源数组与待购顺序 |
| created_at | timestamptz | 是 | now() | 写入时间 |

`hommio_edit_kitchen_batch` 锁定同一张卡，核对清单修订快照，在一个事务复用现有购物条目和积分操作，写入 `kitchen` 并记录批量操作号。旧客户改名时清除原数量来源。卡的轻量读取返回 `kitchenVersion`，作为消费者启用批量操作的标记。

## 社区

邮件不入库，没有授权表。

### hommio_community_setting

一个品牌一个渠道一行。`enabled` 是品牌级开关：Hommio 打开时，DTC 和 Amazon 两行写成同一个值。品牌不能自己把 `enabled` 改成 true。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| customer_id | bigint | 是 | - | 品牌 |
| channel | text | 是 | - | `dtc` 或 `amazon` |
| enabled | boolean | 是 | false | Hommio 打开后才允许品牌改下面的列，才允许写入内容 |
| sync_enabled | boolean | 是 | false | 该渠道是否继续收集。关掉后已写入的帖子仍留在列表 |
| mode | text | 是 | `default` | `default` 是 Hommio 找好评。`custom` 只用 DTC |
| sources | text[] | 是 | `{}` | 自选渠道：`instagram`、`x`、`product_review`。默认模式忽略它 |
| tags | text[] | 是 | `{}` | 自选的商品标签。默认模式忽略它。Amazon 不能改成 custom |

`default`：DTC 只收 `product_review`，Amazon 只收 `amazon_review`。`custom`：来源或标签为空则不收集。评价仍要 4 到 5 星和正文，并且对上恰好一款商品。

### hommio_community_post

已经对上唯一商品的一条帖子或评价。同一品牌、同一渠道、同一个 `source_url` 只留一行。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键 |
| customer_id | bigint | 是 | - | 品牌 |
| channel | text | 是 | - | `dtc` 或 `amazon`。页面只读当前渠道 |
| origin | text | 是 | - | 旧约束：`official` 或 `unofficial`。现行展示不再用它区分卡片 |
| source | text | 否 | - | `instagram`、`x`、`product_review`、`amazon_review`。空值仍被允许 |
| kind | text | 是 | `post` | `post` 或 `review` |
| rating | smallint | 否 | - | 帖子必须为空。评价必须是 4 或 5 |
| author | text | 否 | - | 作者账号或历史署名。Discovery 用于按账号匹配 |
| author_display_name | text | 否 | - | 可核验的公开作者显示名，最长 160 字符 |
| author_avatar_url | text | 否 | - | 可核验的平台公开 HTTPS 头像，最长 2048 字符。按平台允许域校验 |
| body | text | 否 | - | 正文。评价没有正文则不写入 |
| image_url | text | 否 | - | 图片。空则页面不画图片 |
| commentary | text | 否 | - | 旧的点评字段。现行卡片不用它 |
| source_url | text | 否 | - | 原文链接 |
| preview_url | text | 否 | - | 旧的预览图。现行卡片用 `image_url` |
| product_id | uuid | 否 | - | 对上的 `hommio_product.id`。对上零款或多款则不插入 |
| product_url | text | 否 | - | 商品自己的 `url`，附上该渠道的 `hommio_tracking.tag` |
| published_at | timestamptz | 否 | - | 旧的时间列 |
| posted_at | timestamptz | 否 | - | 现行排序用的发布时间，新的在前 |

`instagram` 和 `x` 只进 DTC，`kind = post`。`amazon_review` 只进 Amazon。`20261203021003_hommio_community_review_visibility.sql` 把 Amazon 可见条目限定为 `kind = review`、4–5 星、正文非空且商品与帖子的品牌和渠道一致，并从两个渠道排除报表样例来源 `https://sample.hommio/`。该视图同时约束消费者收藏。当前迁移在本地隔离库验证，共享库待应用。

## 积分

### 2026-12-07 · 消费者有奖任务与已付款结算

`hommio_card_earn_actions` 以 `hommio_points_provider` 确定持久化的积分来源，从 `hommio_brand_action` 读启用且已发布的正分规则。Hommio 的状态使用卡的 `hommio_point_ledger`；Toki 使用同店 `hommio_toki_activity_rule` 的发布版本和 `hommio_toki_activity_event` 中签名会话对应会员的回执。开卡进度统一读 `hommio_event`，按卡或当前会员隔离，2027-01-01 UTC 起每个 UTC 日期最多贡献一次月度进度。`hommio_action_def.active=false` 收起推荐点击、购买点击、领券返分，历史事件和账本仍可查询。购物清单奖励默认每日一次，同日归一化条目只得一次，增删操作仍照常持久化。

`hommio_purchase_delivery` 按品牌和店铺记录是否收到字段齐全且已验签的付款和订单更新通知。两者均收到才开放 Hommio 已付款规则。`hommio_purchase_intent` 保存随机 `id`、品牌 `customer_id`、收分卡 `sn`、验证店铺 `shop_domain`、同店顾客 `shopper`、Shopify 商品 `product`、签发及过期时间。验签通知以 `order_id`、`updated_at`、原发 `points`、`reversed` 幂等处理一次合资格支付和一次逆向。`(customer_id, shop_domain, order_id)` 唯一。奖励及冲销以 intent UUID 作账本操作引用，动作 `purchase_completed` 仅用于 Hommio。服务端角色独占两张表及函数。

动作库由 Hommio 维护。品牌不能自己加动作，只能把库里的动作打开并设置分值。Amazon 没有 Actions 页。事实表仍按 SN 记，不按渠道分表。Actions 页读写 `hommio_brand_action` 和 `hommio_action_tier_reward`。`20261201190000_hommio_action_rewards.sql` 已于 2026-12-01 应用到 fridgechannel。

### hommio_action_def

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| key | text | 是 | - | 主键 |
| label | text | 是 | - | 给人看的名称 |
| active | boolean | 是 | true | false 后所有品牌都不再看到这个动作 |

共享库当前已有 `open_card`、`complete_survey`、`add_shopping_item`、`click_recommended_product`、`claim_coupon`。新版 Points 从同一动作库读回启用的定义。品牌可配置已绑定事件与积分结算的动作，配置存入 `hommio_brand_action`。启用一个尚无结算的定义后，可在 General Actions 查看。正式 Points 暂缓 Subscription。

### hommio_brand_action

品牌对一个动作的设置。默认 `enabled = false`，页面上这一行是关的。打开后填写所有人的每次得分和最多得分。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| customer_id | bigint | 是 | 品牌 |
| action_key | text | 是 | 指向动作库 |
| points | integer | 否 | 所有人每次完成得到的分。接了 Toki 后页面仍可改，账本以 Toki 为准 |
| cap | integer | 否 | 问卷仍用的完成次数。Actions 页不用它当上限 |
| enabled | boolean | 是 | 品牌是否打开这个动作。默认 false |
| max_points | integer | 否 | 没有会员档的人，同一张卡从这个动作最多拿到的分 |
| max_completions_per_day | integer | 否 | 每张卡的 UTC 每日动作次数上限，可空。打开卡每天最多一次 |
| shopping_points_published_at | timestamptz | 否 | 新版成功发布购物清单动作的时间；旧动作未激活为空 |
| earning_points_published_at | timestamptz | 否 | 新版发布打开实卡、推荐点击或领券规则的时间。空值表示旧配置尚未发布 |

主键 `(customer_id, action_key)`。没有奖励券列。

Point 规则发布可同一事务更新 `hommio_coupon_unlock` 现有全员门槛。清单事务插入 `hommio_list_operation` 后，对同品牌 DTC 已发布规则中的成功新增结算。新增高于每日限制时写 0 分事件；Toki 已接时只报告动作及 0 分事件。所有正分写入 `hommio_point_ledger.operation_id` 并与 `hommio_event.properties.operation_id` 关联。钱包读取品牌及 SN 的账本累计，Rewards 按本月正式清单和问卷结算事件的 `points_awarded` 统计。

同一发布还可写入三项 DTC 活动规则。`hommio_event` 成功插入后，按已发布规则核验真实卡、同渠道的首页推荐或领券分配，写 `properties.earning_action`、`earning_subject`、`points_awarded`、`operation_id`。正分在同事务写账本，账本操作 ID 等于事件主键。推荐商品日内去重以商品 ID 为准，领券以 `fc_coupon_assignment.assignment_id` 去重。品牌 Rewards 汇总这些结算的正分。

### hommio_action_tier_reward

Shopify 已绑定且 Toki 已接上时，某一档可以有自己的每次得分和最多得分。没有这一档的人用 `hommio_brand_action` 上的所有人那一行。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| customer_id | bigint | 是 | 品牌 |
| action_key | text | 是 | 和品牌动作同一行 |
| tier | text | 是 | 会员档名称 |
| points | integer | 是 | 这一档每次完成得到的分 |
| max_points | integer | 是 | 这一档同一张卡从这个动作最多拿到的分 |

主键 `(customer_id, action_key, tier)`。外键指向 `hommio_brand_action`。

### hommio_point_ledger

没接 Toki 时，积分以这里为准。同一张卡同一动作累计达到 `max_points`（或该档自己的 `max_points`）后不再插入。问卷次数仍看 `cap`。余额是该 SN 的 `points` 合计，没有单独余额表。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键 |
| customer_id | bigint | 是 | - | 品牌 |
| sn | text | 是 | - | 哪张卡 |
| action_key | text | 是 | - | 哪个动作 |
| points | integer | 是 | - | 这一次记入的分 |
| created_at | timestamptz | 是 | now() | 记入时间 |

### hommio_action_report

接了 Toki 时只插入这里，不插入 `hommio_point_ledger`。Hommio 里的余额不变。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| id | uuid | 是 | 随机 | 主键 |
| customer_id | bigint | 是 | - | 品牌 |
| sn | text | 是 | - | 哪张卡 |
| action_key | text | 是 | - | 上报的动作 |
| reported_at | timestamptz | 是 | now() | 上报时间 |

## Quikr

品牌进入 Quikr 只维护这一渠道的链接。说明本身不能改。打开页面时，服务端同时读取该渠道已保存的说明和用于生成说明的目录，只在说明或条目发生变化时写入。材料是 `hommio_product` 里这一渠道的商品、`hommio_coupon` 里当前来源可用的券、`hommio_campaign` 里已发布的活动、`hommio_quikr_link` 里这一渠道的链接。问卷不进入。活动保存、券变化、商品刷新和链接保存都会重写这一渠道的说明。

匹配只读这一行已经存好的 `entries`。有 `GROQ_API_KEY` 时，Groq 上的 `openai/gpt-oss-20b` 用严格枚举回答其中一个编号或 `none`。没有密钥时不调用模型。编号不在 `entries` 里就回答 `Not found`。服务端只用存好的地址，不采用模型写出的地址、券码或折扣。

### hommio_quikr_document

一个品牌、一个渠道一份生成说明。2026-12-01 已按 `20261201220000` 应用到 fridgechannel。主键是 `(customer_id, channel)`。

| 字段 | 类型 | 必填 | 默认 | 用法 |
| --- | --- | --- | --- | --- |
| customer_id | bigint | 是 | - | 品牌。和 `channel` 一起做主键 |
| channel | text | 是 | - | `dtc` 或 `amazon` |
| body | text | 是 | - | 这一渠道的说明正文。只写标题，不写地址 |
| entries | jsonb | 是 | `[]` | 匹配可用的条目。每条有 `id`、`source`、`title`、`url`。2026-12-01 由 `20261201230000` 加上 |
| updated_at | timestamptz | 是 | now() | 最近一次重写 |

### hommio_quikr_link

品牌自己维护的链接。订阅、退订、购物车，以及品牌再加的用途，都是这张表的一行。

| 字段 | 类型 | 必填 | 用法 |
| --- | --- | --- | --- |
| id | uuid | 是 | 主键 |
| customer_id | bigint | 是 | 品牌 |
| channel | text | 是 | `dtc` 或 `amazon` |
| purpose | text | 是 | 用途，例如 `subscribe`、`unsubscribe`。不限制枚举，品牌可以再加 |
| title | text | 是 | 给人看的名称 |
| url | text | 是 | 候选地址 |

订阅、退订、跳过用 `hommio_quikr_link` 里品牌填写的地址。Toki 的凭证引用仍放在这张表，`provider = toki`。

2026-12-03 Quikr 请求路由配置页并行读取当前品牌、渠道的 `hommio_product` 目录和 `hommio_quikr_link` 快捷入口。订阅、物流、售后继续用 `(customer_id, channel, shortcut)` 更新现有链接行的 `purpose`、`title` 和 `url`，其中 `title` 沿用原按钮文案，清除链接时 `url` 为 NULL。独立样例的配置和正式页尚未发布的草稿使用浏览器存储。

## 会员与外观

会员不建等级表。前提是品牌的 Shopify 已绑定，并且持卡人在该卡连接了自己的 Shopify 账号，品牌也已接 Toki。当前等级再写成 `hommio_dimension_value` 的 `membership_tier`。某一档自己的分值在 `hommio_action_tier_reward`。查询字段到来之前不写向 Toki 取等级的实现。对接见 `docs/membership-consumer.md`。

品牌的 Logo、颜色、字体、官网仍在 `magnet_brand_param`。Campaign 的首屏、推荐商品和优惠不写进那张表。

### DATA01 · Trailform 蛋白棒系列

预览账号的两渠道系列写入原业务表。商品用 `hommio_product.external_id` 的 TFPB- 系列编号，价格录为美元。Amazon 行是预览目录中待上架的本地货号，ASIN 为空。订单使用数据库序列和独立的 `order_no`，`order_item` 记录磁卡购买数量和金额；沿订单渠道、箱、卡外键追到 SN。活动、批次受众和内容块写入已有活动表；券保留为草稿；问卷带起止日与单选题，不制造消费者答卷。新建数据不产生支付或第三方同步。

4178 的蛋白棒系列按会话中的用户和所选渠道读取，页面展示已存的商品、订单、箱卡、活动、券及问卷题目。商品、订单及券按 TFPB- 编号归集，活动和问卷按 Trailform · 标题前缀归集。共用账号已有的其他记录保留。数据脚本及只读核对分别见 `supabase/scripts/seed_trailform_preview.sql`、`supabase/scripts/verify_trailform_preview.sql`。


## D22 · 4178 体验当前配置（2026-12-02）

以下是原型浏览器存储结构，不新增数据库表。`mx.batch.<batchId>` 使用 `published: boolean`、`values` 和 `updated`；`mx.batchdraft.<batchId>` 独立保存待发布字段。发布替换当前 values，设置 published=true，不累计历史记录。旧记录读取时从 v>0 推导 published，剔除 v/history；下次保存写入新结构。

`mx.campaigns` 及 `mx.draft.<campaignId>` 沿用活动 status、受众、排期和 overrides，读取和保存均剔除旧 v/history。Setup Status 根据 Scheduled/Active/Paused 判断存在已发布活动。渠道沿用当前 Hub 存储隔离。D22 不迁移旧 Reorder 的发布表。

## Points V2 · 4178 浏览器存储（2026-12-02）

Points 在 DTC 原型中原子保存 `points-settings`。动作继续保存到该记录的 `resource-points`，新增可空的 `maxCompletionsPerDay`。旧 `limit` 仍是每日得分上限，`action-caps` 继续保存每卡上限和会员等级覆盖。`points-mode` 复用现有 Hommio／Loyalty 值。旧分项键仍可读。

`survey-earning` 保存 `scope`、`surveyIds` 和按 Survey ID 保存的 `overrides`。首次读取时从旧 Survey 行的独立 `points` 建立覆盖。Points 读取问卷是否启用、提交间隔和旧 `maxPoints`，Survey 内容保存继续保留旧字段。

`coupon-unlocks` 保存以 Coupon ID 唯一的 `couponId`、`requiredPoints` 和 `enabled`。首次读取保留旧 `points`、全员积分条件或数字门槛说明，并读取先前的 `points-reward` 引用。与优惠券清单按 ID 关联。库存、有效期、券可领取状态和码池留在既有资源记录中。Coupons 读取 Points 门槛和启停状态。

这些是原型浏览器字段。生产 `hommio_action`、`hommio_survey`、`hommio_coupon_unlock` 和积分账本仍按上文定义。

### 消费者出站与清单推荐（2026-12-02）

消费者出站读取 `hommio_tracking` 中该 SN 所属品牌的 DTC/Amazon 配置，不再自动补追踪示例行。DTC 验证域读取 `hommio_channel_content.storefront_origin/storefront_shop_domain` 与有效 `customer_shopify_config.shop_domain`。追踪参数保留在服务器，消费者接口仅返回已处理的 URL 或 null。Amazon 列仍使用原有 `tag` 文本列，值为 Amazon Ads 导出的静态归因 URL。无需新列。

Quikr DTC 后台使用同品牌的这组域名及追踪配置校验已有地址、预校验和写入 `hommio_quikr_link`。列表的失败原因由当前配置计算。Shopify 设置读取同一组域名，重新验证时从当前有效 Shopify 连接取得报备主域名，再更新现有 `hommio_channel_content` DTC 行的两列。撤下固定目的地址仍允许置空。

DTC 的 Campaign Review 商品摘要以登录品牌及 DTC 渠道读取 `hommio_product.title/url`，使用同一套已验证店铺与追踪配置返回实际购买 URL 或 null。只读现有字段，无迁移。

`hommio_shopping_recommendations(p_sn)` 仅服务端可执行。读取现有的正式卡、清单未购买行、已匹配活动、食材圈选规则、已发布商品 Banner 及同品牌同渠道商品。该 RPC 不写表。历史搭配仍无商品 ID。

### 正式卡的当前事实与首页候选（2026-12-02）

`hommio_edit_list` 在同一事务写 `hommio_list_item`、`hommio_list_operation` 和按 `customer_id,sn,dimension_key` 归属的 `hommio_dimension_value`。对 `shopping_ingredient`，保留仍在清单中且未购买的标准化标签。`hommio_home` 按卡的品牌、渠道、发布状态与起止时间缩小 `hommio_campaign` 范围，再按 `hommio_audience_rule.owner_type,owner_id` 关联活动规则，按受众和目标有效性返回 Banner；不会把命中名单固化在发卡记录里。

本地待应用迁移 `20261202220000_hommio_campaign_matching_indexes.sql` 为已发布活动增加 `(customer_id,channel,ends_at,starts_at)` 条件索引，为 Campaign 规则增加 `(customer_id,owner_id,kind)` 条件索引。此次共享库只读核对，仍以库内现有索引为准。问卷原题的级联删除风险及正式接入条件见[逐菜单合同](brand-hub-menu-contract.md)。

### 2026-12-02 · 正式购物清单菜谱发布

Brand Hub **Resources → Shopping List** 保存时调用 `hommio_save_recipe_publication`，以同一事务写入菜谱、渠道发布、用量及商品关系。正式卡 `GET/POST /shopping` 按已登记卡的品牌和渠道读取 `hommio_recipe_library`，数据与清单项目并行读取。表和函数只授权服务端角色。

- `hommio_recipe.image_url` 存封面，原 `title/body` 存标题及做法。已有文字菜谱与 `hommio_pairing` 保留原记录，没有发布关系的内容继续留在旧数据路径。
- `hommio_recipe_channel(customer_id,channel,recipe_id,enabled)` 保存品牌渠道发布状态。品牌读取草稿，消费者只读取启用行。可引用本品牌的菜谱与公开 Hommio 菜谱；编辑共享记录时在当前渠道另存品牌版本。
- `hommio_recipe_ingredient(id,recipe_id,name,amount,aliases,position)` 记录菜谱内食材、用量、匹配别名与顺序。名称去除首尾空白、合并内部空白并按大小写不敏感匹配。
- `hommio_recipe_product_pairing(customer_id,channel,recipe_id,ingredient_id,product_id,hint)` 约束到同一发布、所属食材、同品牌同渠道的目录商品。读时跳过草稿和撤架商品；购买 URL 经现有正式出站规则处理。
- 添加菜谱食材、搭配商品、标为已购与移除仍写 `hommio_list_item` 和 `hommio_list_operation`，维护 `hommio_dimension_value`。推荐牌和食材行链接随当前待购项计算。

### V1.1 Products 真实同步补充

`hommio_product.shopify_sku` 保存 Shopify 商品首个变体的 SKU，可空。`catalog_saved_at` 记录最后一次确认导入或编辑保存时间，可空。已授权的 `customer_shopify_config` 提供商户域名、API 版本和凭据引用。Review import 只读源目录，Confirm import 核对目录版本后按 `(customer_id,channel,external_id)` 保存。消费者仍通过按卡读取目录商品、独立首页选品和菜谱搭配获得内容。

2026-12-03 V1.1 Tracking 的 `/api/admin/tracking?view=configuration` 按已登录品牌和所选渠道只读 `hommio_tracking.tag`，通过既有正式卡归因校验后显示。历史默认样例值及无有效配置显示未配置，读取不补行。

2026-12-03 Survey 保存迁移增加 `hommio_save_survey`。在同一事务内按品牌和渠道保护原问卷，检查历史回答再写 `hommio_survey`、`hommio_audience_rule` 的 survey 行及 `hommio_survey_question`。已有答卷时拒绝改写原卷。应用迁移和历史路径的并发验收分别记录。
Survey 保护迁移兼容未安装 Campaign 交付表的数据库。有 `hommio_campaign_survey_completion` 时，保存还检查该表并和 Campaign 交卷共用品牌事务锁。旧答卷通过问卷行锁及原有外键保护。

2026-12-03 V1.1 Integrations 用 `/api/admin/integration-status`，按已登录品牌读取 `customer_shopify_config`、`customer_klaviyo_config`、`hommio_integration`、`reorder_selling_account` 及既有凭据存在状态。卖家身份与授权分开；同步时间没有来源时留空。

2026-12-07 Membership 使用 `GET /api/admin/integration-status?view=membership&channel=dtc`。按已登录品牌读取 Shopify 的 `shop_domain`、`status` 和 `access_token_ref`，以及 Toki 的连接状态与店铺域名。确认 Vault 中 Shopify 凭据存在的同时，按品牌与同店域名查询 `hommio_toki_membership` 的有效等级名称和权益。只有两个提供方均已确认连接才返回目录，凭据引用留在服务端。

### 2026-12-03 · 正式 DTC 卡问卷任务

`20261203023000_hommio_earn_surveys.sql` 增加仅服务角色可执行的问卷读取和交卷函数。经 `hommio_card_context` 解析品牌和渠道后，读 `hommio_survey` 排期、积分及重填间隔，`hommio_survey_question` 的正式题目，`hommio_audience_rule` 的 survey 规则及当前卡 `hommio_dimension_value`。活动发券配置由 `hommio_content_block` 和 `hommio_campaign` 区分。

提交与问卷历史保护沿用同一品牌锁与每卡每问卷的提交锁。成功后同一事务写 `hommio_survey_response`，服务端生成共同的 `submission_id`；有分值时写 `hommio_point_ledger`。完成事件为 `hommio_event.name=complete_survey`，在 `properties` 存 `survey_id`、`submission_id`、用于同卡重试的 `operation_id` 和用于累计上限的 `points_awarded`。已连接 Toki 的品牌仍可答卷，本地积分不增加。新增答卷按问卷与卡读取和完成事件按品牌、卡与问卷读取的索引。应先应用问卷原卷保护迁移 `20261203013756_hommio_survey_history_guard.sql`。

### 2026-12-03 · Shopping List 品牌维护

新版后台读取当前登录品牌和页面所选渠道的菜谱与目录。新增菜谱默认草稿；后台支持搜索标题、食材及商品，按草稿/已发布筛选，并按编辑器中的食材顺序写入 `hommio_recipe_ingredient.position`。食材商品选择读取 `hommio_product.id/title/asin/image_url`，目录搭配按 `id/customer_id/channel/status` 校验，筛除草稿和归档商品。商品缺购买 URL 时可保存搭配。正式卡购买链接仍经现有品牌归因和出站校验。

保存用现有发布 RPC；新版后台收到保存 ID 后独立刷新菜谱列表。单独下架按 `customer_id/channel/recipe_id` 更新 `hommio_recipe_channel.enabled=false`，之后可重新发布。购物项和清单推荐继续走各自现有接口。目标库需要先应用现有 `20261202230000_hommio_recipe_publication.sql`；后台会提示未部署的发布能力。

Settings → Preview 的食谱模式使用品牌阅读权限，从 `hommio_recipe_library` 按当前品牌和渠道读取已保存食谱，支持草稿。临时预览响应让消费者模板渲染该食谱，渠道表继续保留该食谱实际的发布状态。

Recipes 列表的 Publish 按钮读取同品牌、同渠道的已保存草稿，使用和编辑器相同的发布校验与 `hommio_save_recipe_publication` 事务。缺少必填内容的草稿转到编辑器补齐。

`20261203105000_hommio_card_earn_page.sql` 已应用到共享库，新增仅服务角色可执行的只读函数 `hommio_card_earn_page`。在一次数据库请求内验证登记 DTC 磁贴并调用原 `hommio_earn_surveys`。无符合渠道的卡返回 null，已登记 DTC 且暂无问卷返回空数组。未新增表字段或写路径。

#### Recipes 单页编辑

V1.0 沿用 `hommio_save_recipe_publication`。新版在原 `hommio_recipe.body` 使用版本标记与 JSON 保存描述、原始份数、分钟、步骤、保存时间、封面缩略图和带准备备注的食材编辑值。封面仍写入 `image_url`，原始列表用量的显示文本和别名仍写入食材表，商品继续使用原渠道关系。未发布菜谱的空食材行使用内部占位名称，没有食材时写入一个内部占位行，读取草稿恢复原表单输入。已发布菜谱向消费者返回兼容的正文和用量，以及附加的结构化字段。旧正文保持原格式。该实现无数据库变更。

每个食材的选图地址写入 `hommio_recipe.body` 的 `ingredients[].imageUrl`。上传接口沿用品牌鉴权和渠道校验，将图片转为 480 × 480 WebP 并返回已有媒体存储的 URL。上传不写菜谱，点击保存或发布时通过 `hommio_save_recipe_publication` 一起提交。重新读取、预览和消费者食谱优先展示食材自己的图，无图时沿用商品图片或内置素材。

Recipes 的消费者弹窗预览仅复用当前品牌和渠道已经授权的菜谱读取或编辑校验。预览快照在服务进程内短期保留，无真实卡、清单、事件或菜谱表的写入。

### 2026-12-03 · Quikr 已登记卡品牌知识文档
hommio_product.quikr_details 为商品公开详情和规格行，quikr_source 保存来源。Shopify 预览后的导入写入这两个字段。hommio_quikr_guide 按品牌与渠道读取商品、有效期内已发布活动的公开 hero 字段和品牌链接；活动内部备注、草稿及顾客记录不进入文档。Amazon 补充规格只读取同品牌、已确认且生效的卖家记录，核对 ASIN 与卖家商品链接。品牌文档保存于 hommio_quikr_document，实卡查询按当前发布数据生成，随后按该卡商品与活动可见性过滤。hommio_card_quikr_menu 只向服务端返回登记渠道、品牌及快捷名称。

### DTC Community Discovery 历史迁移（20261203075225）

2026-12-03 已应用至线上 Supabase，并登记仓库版本。MOSH QA 824 DTC 配置保存与恢复通过，内容库、消费者预览和登记卡接口均读回同三条已有帖子。

当时 `hommio_community_setting.enabled` 由 Hommio 管理书面授权，新流程见 F04。已有 `sync_enabled`、`mode`、`sources`、`tags` 继续存留，Discovery 的账号和话题独立保存在 `discovery_criteria`，不会把旧商品标签转换为社交条件。任务表保存 `criteria_revision`、`criteria`、`prompt_version`、`status`、`attempts`、`lease_token`、`lease_until`、`created_at`、`finished_at`、`inserted_count`。设置表、帖子表和任务表启用行级安全，应用经同品牌渠道的后端接口读写。只向服务端角色授权任务读写和三个 RPC。帖子来源扩展到 Instagram、TikTok、YouTube、X、Facebook、Reddit，原有商品评价与收藏照常读写。

Start Discovery 只写队列。成功回传写入 `discovery_run_id` 并以 `inserted_count` 记录实际新增量。平台无法完成时只结束任务，不写帖子。

`20261204121127_hommio_community_discovery_worker_rpc.sql` 已应用共享库。Codex 直接调用 `hommio_worker_claim_community_discovery` 与 `hommio_worker_finish_community_discovery`。公开函数只有调用权限，有效专用令牌才可进入队列操作；摘要保存在未暴露的 `hommio_discovery_worker_private.credential`。该身份不能直接查询任务、品牌规则或令牌摘要，也不能直接写帖子。领取保留现有租约和规则版本，支持仅领取指定任务。回传验证规范原帖 URL、作者、时间、内容和标签后，复用既有规则校验与发布去重。

`20261205055300_hommio_dtc_community_publication_visibility.sql` 更新同一可见帖视图。带 `discovery_run_id` 的 DTC 帖必须有 `published_at`，已关联商品的 Instagram 或 X 采集帖也按此判定。没有采集任务的历史导入帖继续沿用原商品关联规则。登记卡、收藏、内容库、预览和报表共用这个视图。

### F14 · Audience Builder V1（待应用迁移）

`20261203130000_hommio_audience_builder.sql` 定义下列正式配置与快照。品牌通过已登录的 Campaign API 读取可用维度、规则和聚合数量。配置写入使用既有品牌权限，所有新表启用 RLS，仅由服务角色访问。

| 表或字段 | 用途 |
| --- | --- |
| `hommio_audience_household` | 一张真实登记卡对应一条随机 UUID。按品牌、渠道维护生产、演示、旧活动分类及 `eligible_since`、`revoked_at`。需由平台核实并登记资格，迁移不回填历史卡。 |
| `hommio_audience_filter`、`hommio_audience_setting` | 20 个标准维度的标签类型、运算符、可用值及缺数据状态。平台统一设置 14 天意向、30 天行为／沉睡、7 天新访客以及每组最低 10 户发布门槛。 |
| `hommio_audience_evidence` | 由受信任的来源写入去标识化标签及证据类型、可信度、次数、首末观察、有效期、环境及撤回状态。匹配只接收当前有效、可信度至少 0.7、生产资格生效后且已授权的证据。 |
| `hommio_event.properties` | 正式卡事件记录 `source=registered_card`，入库时按已登记资格附环境。消费者券包的领取事件沿用券 ID 并按同一资格附环境。画像只读取显式生产且非样例的事件。 |
| `hommio_list_item`、`hommio_list_operation` | 生效后未购条目只通过渠道正式商品匹配公开目录名称作为清单标签。至少相隔 7 天的同项添加记录可生成补货预测。原始清单文字留在已有应用内。 |
| `hommio_product.product_type/product_types`、`hommio_community_save` | 商品类别从有效商品互动和清单获得。已收藏且当前可见的帖子按平台标准分类提供内容兴趣。实卡打开产生 UTC 活跃时间、活跃度和首末访问时间。 |
| `hommio_saved_audience` | 按品牌和渠道维护规则和排除、名称、描述、创建及更新时间。旧模板接口按原规则读写。Banner 的 SN 版本在 `rules` 保存 `cardScope`、`batchIds`、`filters` 和 `exclusions`。另存按请求 ID 防重复写入，选用时复制规则到当前 Banner 并重新估算。 |

`20261214000200_hommio_banner_saved_audiences.sql` 增加 Banner 的模板保存和读取函数。读取按品牌与渠道合并显式保存的模板及既有 Banner 受众。复用来源是草稿受众组上的 `sourceAudience`，用于显示来源名称，不参与匹配。模板只存受众规则；商品、链接、排期和实时匹配数仍来自各 Banner。
| `hommio_campaign.audience_groups/audience_summary`、`hommio_audience_assignment` | 分组草稿写 `draft_payload`。发布事务重新求值，写分组规则及 Group ID 对应的产品／内容／服务／券配置、统计和去标识化归属。主键 `(campaign_id,household_id)` 保证一次分配。组按数组顺序优先，剩余组始终最后。快照随此活动重新发布原子替换。 |

`hommio_home` 按活动期和当前资格读归属快照。各组共用已验证 Banner 素材，读取对应的体验目的地及文案。旧活动沿用当前动态匹配。自 2026-12-23 的 F14 迁移起，分组 Banner 不再附券，DTC 和 Amazon 商品跳转独立生效。Preview 的重叠只统计排除后的候选，Excluded 统计任一组明确排除过的去重家庭。响应只回品牌汇总和 Group ID。资格撤回屏蔽对应的正式卡投放，行为变化保留已发布归属。

Engagement → Preview 从同品牌、同渠道的 `hommio_campaign` 读取当前已发布分组、活动期和 `audience_summary.previewedAt`。按 `hommio_audience_assignment.group_id` 与 `hommio_audience_household` 选择仍具备生产资格的登记卡，经登记卡上下文复核卡的品牌与渠道，再用 `hommio_home` 读取排序后的内容。批次预览从同品牌 `hommio_card.box_id` 找登记卡。社区内容读取同品牌、同渠道的 `hommio_visible_community_post`。五分钟预览会话保存在品牌后台进程内。

### DTC 积分 · Buy now、菜谱阅读和 Shopify 顾客绑定

`20261203165900_hommio_confirmed_earning_actions.sql` 将 `purchase_cta_click`、`complete_recipe`、`connect_shopify`、`first_nfc_tap` 和 `monthly_nfc_goal` 登记为 Hommio Points 可用动作（`hommio_action_def.toki_only=false`），品牌无需绑定 Toki。品牌通过原发布入口写 `hommio_brand_action.enabled/points/max_completions_per_day/earning_points_published_at`。购买按钮写入已登记 DTC 卡的 `hommio_event`，数据库按所属品牌与 DTC 商品核查。已发布菜谱用 `hommio_recipe_read_attempt(customer_id,sn,recipe_id,token,started_at)` 保存当前阅读计时。服务端等待至少 5 秒并验证该次 ID 后写 `complete_recipe`。成功绑定顾客并写入 `hommio_device_session` 后触发 `connect_shopify`，事件与账本不含顾客邮箱或 Shopify 顾客 ID。有效动作在同事务写 `hommio_point_ledger` 并记录事件积分和操作 ID，供钱包与 Analytics 对账。设置、行为和账本通过服务端账号读写。

### DTC 积分 · 首次与月度 Tap

真实 `hommio_event.open_card` 按品牌、SN、渠道及 UTC 时间读取首次与月度进度，重试由事件主键去重。符合条件时同一事务生成独立积分事件，`properties.tap_event_id` 指向原始打开。月度成功事件用 UTC `YYYY-MM` 作为 `earning_subject`，一张卡同月限一次。同一事件和账本的 `operation_id` 用于 Analytics 对账。

`20261204050310_hommio_tap_priority.sql` 将首开结算排在普通打开之前，普通结算只在同一原始事件没有由 `tap_event_id` 关联的首开结算时写账本。接入 Toki 时，既有会员事件入口为获首开资格的事件只保留首开待发项。月度待发项仍可叠加。普通打开保留每日上限，月度完成凭证及历史账本无需重写。

### F09/F10 · Toki 个人积分与受众（2026-12-03）

共享库原子发布使用 `20261203125656_hommio_toki_activation_release.sql`。依赖此前的卡片、问卷生命周期、Campaign、动作发布迁移和 Supabase Vault。以下说明更新此前“接入 Toki 的问卷一律零分”的处理。

| 数据 | 谁写入、谁使用 |
| --- | --- |
| `hommio_points_provider(customer_id,provider)` | 品牌首次启用积分时记录 Hommio 或 Toki。从 `20261208031706_hommio_toki_legacy_shopify_coupons.sql` 起，已核验的 Toki 绑定可在事务内由 Hommio 切换到 Toki。20261218050017 起，主动解绑可切回 Hommio。历史积分、已发布动作、积分券门槛和有分问卷用于识别原有品牌。并发绑定、新发券、发积分和发布规则共用品牌锁。 |
| `hommio_integration.toki_shop_domain,toki_activity_ids,secret_ref` | 品牌后台核验商家 REST 权限、Manage GraphQL 返回的同一 Shopify 店铺及含价目录。`hommio_activate_toki_catalog` 原子保存 Vault 引用、本品牌来源、Toki 官方店铺 ID、`ready` 状态及兑换目录。更换 Key 时核对保存的 Toki 店铺 ID。连接检查通过服务端读取保存的 Key。 |
| `hommio_device_session` | 使用服务端会话摘要、品牌、SN、授权店铺、有效期及 Shopify 顾客编号识别当前设备的会员。余额、当前等级每次从 Toki 读取。 |
| `hommio_brand_action`、`hommio_toki_action_once` | 前者保存品牌发布的分值和频次。后者以品牌、动作、业务操作 UUID 做幂等，另存顾客编号、动作对象和时间来执行个人频次限制。服务端仅对首次合资格动作调用供应商交易接口。 |
| `hommio_toki_recipe_attempt` | 阅读起始时间和一次性凭证按品牌、SN、顾客、菜谱隔离，同时阅读的顾客互不覆盖。 |
| `hommio_survey_response.toki_shopper`、`hommio_event.properties` | 有奖问卷按会员控制重复提交，免费问卷保留按卡约束。完成事件记 `survey_id, submission_id, operation_id, toki_shopper, points_requested`，供问卷上限和重复提交校验。该数值代表提交给供应商的分值。余额和实际入账以供应商返回为准。 |
| `hommio_toki_tier(customer_id,name)`、`hommio_audience_rule` | 品牌级去重保存已观察到的等级名称，供 Campaign、Survey 选择。投放时将当前顾客经 Toki 返回的等级与规则匹配。按 SN 预估不会计入个人等级的受众数。 |
| `hommio_coupon`、`hommio_coupon_unlock` | 普通 DTC 与 Amazon 保留原来源。Toki DTC 禁止写入本地兑换门槛、领取或发布 Shopify 券奖励。完整 Toki 券和积分价目录尚待确认接口，本轮没有写入虚构目录。 |

个人积分不写入 `hommio_point_ledger`。运营检查返回可用、Key 缺失、Key 被拒或暂时不可用；检查和换 Key 均不会重放交易。新业务表和 RPC 仅供后端服务角色使用。

Shopify 商家授权继续使用 `customer_shopify_config.access_token_ref` 指向 Vault。新的授权在同一条密文里保存商店域名、应用 ID、离线访问令牌、续期令牌和对应到期时间，续期整条更新。现存只含访问令牌的密文仍可读取。新授权核实 Shopify Shop ID 和域名后写回商家配置，顾客登录凭据仍独立。

Shopify 发起的公开安装仅在 Brand Hub 已登录运营确认店铺及工作区后写入 `customer_shopify_config`。读取当前 `customer` 的会话、权限与业务线，并按 `customer_shopify_config.customer_id` 和 `shop_domain` 查询归属。记下 `shopify_shop_id`、`shop_name`、`auth_type`、`shopify_app_client_id`、`access_token_ref`、`webhook_tenant_key`、实际 `scopes`、`api_version`、`status`、`installed_at` 和 `updated_at`。Vault 服务端先写一次性的新令牌引用，数据库现有品牌主键和店铺域名唯一约束拒绝竞争绑定。只有同品牌、同店、同应用的原连接可更新，并核对旧令牌引用和更新时间；保留原店顾客登录配置。

显式开启 `SHOPIFY_PUBLIC_INSTALL_REVIEW_AUTH_ONLY` 时，未登记店铺经过 Shopify 签名、同一浏览器的状态和实际只读范围验证后，可到达待开通页面。未登记分支不读取 `customer`、`customer_shopify_config`、商品或券，也不写工作区或 Vault。临时 OAuth 状态只保存在内存，十分钟到期，使用过的回调不能重放。

### F09/F10 · Toki 商家兑换目录

`hommio_toki_catalog` 以 `(customer_id, shop_domain)` 为主键，保存完整 `entries` 快照、`started_at`、`synced_at`、供应商确认的 `storefront_url` 和钱包设计发布标志 `wallet_published`。条目存规则 ID、名称、类型、积分价、分群、渠道、市场和起止时间。`hommio_refresh_toki_catalog` 核对 Toki 店铺 ID、有效 Shopify 授权和凭据验证时间，较早开始的同步无法覆盖较新的目录。所有读取和写入均由服务端角色完成。已发布的官方钱包随已匹配顾客会话提供入口。独立 Hommio 域名内的当期可兑换项、余额和券码由已匹配的 Wallet SDK 会话提供。只对 Toki 提供的动作标 `hommio_action_def.toki_only`。Hommio 本地动作库后续发布相同动作时清除此标记。

Toki 设置和券导入页共用绑定表单。`GET /api/admin/connections` 查询当前品牌 `hommio_integration` 的 Toki 状态，`ready` 显示为已连接。绑定继续通过 `POST /api/admin/connections` 校验凭证和店铺，验证通过后执行现有激活事务。

样例测试在本机 Brand Hub 进程以独立会话保存模拟目录、会员余额和已发码。两个本机应用通过同一个 HTTP-only 浏览器会话读写样例；正式数据源和数据库均不参与。

DTC 测试订单核销沿用 `fc_coupon_redemption`，以 `(customer_id, code, shopify_order_id)` 去重，并关联 `fc_coupon_assignment`。消费者券包读取已发券所属品牌和店铺。当 `fc_coupon_campaign.shopify_discount_node_id` 已登记、券码可用且 `customer_shopify_config` 是已验证店铺时，按绑店生成本张券的跳转链接，再统一读取该品牌的 `hommio_tracking`。

### Brand Hub Setup Checklist（2026-12-04）

Checklist 继续读取 `customer_shopify_config.status/shop_domain/access_token_ref` 及凭证存在性、`hommio_integration.status/toki_shop_domain/secret_ref`、正式 `hommio_product`／`hommio_coupon`、`hommio_toki_catalog.entries`、`hommio_quikr_link.shortcut/url`、指定渠道的 `hommio_box` 与 `hommio_card`、以及 `hommio_campaign.status/draft_payload/ends_at`。Amazon 工作簿沿用 `reorder_discount.source_import_id` 作为导入证据。发布前检查仅用活动实际选择的资源。首页不写业务数据。

发布成功反馈按 `brand_setup_return.payload.subject` 查询同品牌、同渠道已发布 `hommio_campaign.starts_at`。反馈读取时开始日期仍在未来则返回 `feedbackScheduled: true`，供后台准确显示 Banner scheduled。

DTC Integrations 的四张卡片复用 `scope=preferences`。适用性读同一品牌的 `brand_setup_applicability`，订阅读已保存的 Quikr 订阅 HTTPS 地址，会员读同店 Shopify 及 Toki 授权。Shopify 状态共用同一次授权查询，Klaviyo 读取原账户及凭据状态。返回实际配置状态与独立的 Checklist 跳过选择，状态读取不查询商品、券、批次或活动。

复用 `hommio_content_block`。五个独立的 `block_type` 为 `brand_setup_applicability`、`brand_setup_attempt`、`brand_setup_return`、`brand_setup_distribution` 和 `brand_setup_oauth`。以 `owner_type='default'`、独立的品牌／渠道 UUID 归属写入，分别保存适用性布尔值、尝试状态与请求 ID、一次引导上下文、已核对的分发批次引用和 Shopify OAuth state 关联。上下文增加登录用户和到期时间绑定。OAuth state 以摘要索引，回调原子消费后校验 Shopify HMAC，记录中无授权码或凭证。消费者 Banner 查询仍按各自 owner 和 hero 筛选。

Excel 券复用 `fc_coupon_campaign`、`fc_coupon_code` 和 `hommio_coupon`。以 `excel:` 开头的稳定标识识别工作簿来源，DTC 发行仍走现有库的来源枚举和卡端库存。管理员界面展示 Excel；不会建立 Shopify 折扣关联。导入保留发行方为草稿且新券禁用，品牌从原券编辑入口启用时同步激活该发行方。批量码的限领值来自工作簿库存。重复导入不回滚已领／已核销状态。无新增表、字段、约束或迁移。

2026-12-04 Shopify 与 Klaviyo 详情展示复用 `customer_shopify_config.shop_name`、`shop_email`，以及 `customer_klaviyo_config.account_name`、`account_email`、`token_expires_at` 和既有授权状态。详情使用 `GET /api/brand-config?view=brand-hub-integrations` 的只读投影，返回已掩码邮箱，跳过供应商资料刷新。复制回调、保存顾客凭据、连接与断开继续走各自原路径。只读账号仍由集成状态接口提供可见状态。

### F06 · Shopify 公开应用隐私请求

`POST /webhooks/shopify/privacy` 使用专为 Hommio 应用配置的 `SHOPIFY_PRIVACY_CLIENT_ID` 和 `SHOPIFY_PRIVACY_CLIENT_SECRET`。在原始正文上验签，并核对签名正文与 Shopify HTTP 头的店铺域名。`hommio_shopify_privacy_request` 由服务端专用账号写入，以 `(app_client_id, shop_id, topic, event_id)` 去重。`topic` 支持 `customers/data_request`、`customers/redact`、`shop/redact`。`event_id` 优先用事件 ID，其次用投递 ID。数据库成功保存才返回 200，重复投递保留原状态。

接收时保存 `shop_domain`、`received_at`、`shopify_request_id`、`subject_customer_id` 或仅有的 `subject_email`、`order_ids`。不存原始正文、电话、令牌或其他顾客字段。新请求为 `pending`，接收接口不写品牌业务表。核实来源后可登记品牌 `customer_id`、可核验的 `installation_reference` 和 `ownership_verified_at`。没有可靠归属的请求标为 `needs_review`。需法定留存时记录工单引用并标为 `retention_hold`。办结置为 `fulfilled` 或经核对无该应用数据后置为 `no_app_data`，记录 `resolution_reference` 和 `resolved_at`，同时清除顾客定位字段和订单 ID。表启用 RLS，品牌网页及消费者接口没有读取权限。

#### 请求处理

1. 运营负责人在受限数据库控制台查询 `pending`、`needs_review` 和 `retention_hold` 请求，按 `received_at` 优先处理最早的。查看候选请求时只选应用、店铺、事件、接收时间和状态。核对单一请求归属后再读取定位字段。顾客请求须在 Shopify 规定期限内处理。店铺擦除按实际卸载时间计时。 [Shopify 隐私回调](https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance)
2. 用应用 ID、签名正文店铺 ID 和已核实的安装记录确认归属。历史绑定、单一域名匹配及在通知送达前重装的情形，先核对安装记录和数据来源。确认同店同应用及对应安装前，不运行删除。引用中不要记录个人数据。
3. 顾客数据请求通过已核验的店主渠道送达，不在回调响应中提供数据。删除或导出前核对本次安装涉及的产品 `hommio_product`、券 `hommio_coupon` 与 `fc_coupon_campaign`、券码 `fc_coupon_code`、商户配置和 Vault 凭据。启用了额外顾客或订单权限时，另核对 `fc_coupon_redemption.raw_order`、`fc_coupon_assignment`、`fc_user_identity`、`hommio_device_session`、日志和供应商中的数据。保留与此应用无关的品牌记录。
4. 核对实际交付或删除结果后再处置请求。受限工单只留必要的审计依据。共享库迁移、负责人、真实回调及分店清除都需在送审前验证。

### 登记卡的 13 项受众维度（2026-12-04）

迁移 [20261204063654_hommio_sn_audience.sql](../supabase/migrations/20261204063654_hommio_sn_audience.sql) 定义共用键、单值／多值、固定选项和来源。服务端通过 `hommio_sn_registered` 按品牌、订单渠道、箱号核对已绑定磁贴且列入该箱导入清单的 SN。`hommio_sn_facts` 从当前清单、渠道商品、领券／商品交互／开卡事件、收藏、菜谱完成阅读和明示问卷答案按需计算。不会向品牌的选值接口列出家庭清单中任意输入的文本；提供品牌菜谱的标准食材与商品目录。商品按同渠道唯一标准化标题关联，重名保留食材文本，不推断 SKU。

`hommio_sn_dimension` 对应 `hommio_dimension_def.key`。`hommio_survey_question.audience_key` 标明题目映射的维度；只有该题选项中有效的标准答案才能作为证据。同一卡同一自报维度取最后一个有效答案。`hommio_recipe_channel.audience_meals` 维护渠道菜谱餐别，默认空。`hommio_audience_rule.sn_filter` 保存问卷运算符和选值，兼容原先的批次、单值和会员资格。证据缺失时正向及否定判断均不匹配。订单和订阅状态值在目录中可见，当前没有输入已核验个人商家事实的适配器。

`hommio_campaign.sn_groups` 保存发布条件与各组体验，`sn_publish_summary` 保存发布时的覆盖数。消费者主页、组券和管理端实时预览按当前证据匹配。有多个命中组时按组顺序返回体验；覆盖卡数及活动 ID 去重。上架时沿用原有素材、资源和渠道检查。旧读取路径使用 `sn_group_gate` 限制访问。已发布问卷在列表和提交时统一走 `hommio_sn_survey_rules`，还要通过对应的排期、重复作答、登录与奖励资格检查。当前通用 Earn 入口属于 DTC 渠道。

直接运行 [sn-audience.sql](../tests/hommio/sn-audience.sql) 会在事务内测试登记的 824 QA 卡并回滚，包括家庭人数自报、资格撤回、重复提交和交叉归属。

[20261204064902_hommio_sn_banner_owners.sql](../supabase/migrations/20261204064902_hommio_sn_banner_owners.sql) 在有分组活动的首页结果中为每个 Banner 返回对应活动 ID，保留去重的活动列表。显式用全卡或批次重新发布后清除旧分组，编辑草稿时仍沿用已发布的条件。

### Campaign 的 Audience 卡范围（2026-12-04）

每个命名组的 UUID、名称、标签和 Experience 随草稿写入 `hommio_campaign.draft_payload.audienceGroups`；发布后的定义保存在 `sn_groups`，覆盖快照保存在 `sn_publish_summary`。同一组的 `cardScope=all` 搭配空 `batchIds`，或 `cardScope=batches` 搭配一个或多个当前品牌及渠道的 `hommio_box.id`。空选箱可暂存草稿，预览和发布要求选齐。旧无范围组沿用其标签条件。

`hommio_sn_group_editor` 按登录品牌和当前渠道返回批次编号和 13 项标签。登记视图 `hommio_sn_registered.box_id` 提供每张卡所属箱。组范围先取所选箱的并集，再应用包含和排除条件。受众计数、按 SN 预览和消费者 `hommio_sn_memberships` 使用同一匹配函数，单组无标签时按范围命中。见[批次范围迁移](../supabase/migrations/20261204103352_hommio_audience_batch_scope.sql)。

编辑器直达 Audience 时，`hommio_campaign_v11_rows(p_customer,p_channel,p_id)` 在当前品牌和渠道中按单个活动 ID 读取组名、范围、草稿与已发布字段。Campaign 列表共用此查询，使用空 ID 读取当前渠道。参见[详情读取迁移](../supabase/migrations/20261204104652_hommio_campaign_audience_detail.sql)。

2026-12-04 · Quikr 自动目录和直达链接。正式表格沿用 `hommio_quikr_link`。自定义链接必须有 HTTPS 地址，`shortcut` 为空，`purpose` 保存用途说明。服务行仍按 `customer_id, channel, shortcut` 更新，`purpose` 存该条路由的换行分隔搜索词，旧用途键及空列表继续兼容。DTC 文档从现有 `hommio_coupon` 读取启用、有效并关联正式活动的 Shopify 券名称，登记卡以 `hommio_card_coupon_offers` 现有资格和库存为准。文档重新生成后按品牌及渠道保存至原表，消费者先按当前可见事实过滤。活跃查询后台间隔检查存档，无需任何新表或迁移。

2026-12-05 · DTC Quikr 搜索与打开关联。复用 `hommio_event.id` 和 `properties`。新搜索事件保存 `result_ids` 数组并回传主键。打开事件的 `properties.search_id` 经同品牌、同渠道、同卡、原搜索及候选核验后保存。查询词从隐私过滤后的原事件取值。Analytics 按请求范围中的搜索主键去重并汇总，旧事件保持可读。此项取代上方 V1.1 Analytics 记录中按单次搜索去重的跳转率仍待可用数据的状态。

2026-12-04 · 迁移 `20261204115955_hommio_quikr_link_keywords.sql` 给 `hommio_quikr_link` 增加 `keywords text[] not null default '{}'`，保留自定义链接原有 `purpose` 说明和服务行原搜索词存法。自定义链接通过 `save-link` 写入可选关键词，省略保持原值，传空数组清空。`hommio_quikr_guide` 在同一品牌及渠道响应输出关键词并写入原 Markdown，不新增表、权限或轮询。

2026-12-22 · Quikr 动作前置匹配读取 `hommio_quikr_link` 当前 `customer_id`、`channel` 且 `shortcut IS NULL` 的记录，通过 `id`、`title`、`keywords` 和 `url` 按已发布配置和出站规则确认动作。命中用既有 `hommio_event` 搜索事件保存查询和 DTC `result_ids`，未命中不增加搜索记录。未改列、表、权限或迁移。

2026-12-05 · Quikr 使用同一公开地址校验处理固定入口、自定义动作和历史回读。品牌编辑仍可替换已存 `url`。需要顾客专属凭据的旧地址不出现在消费卡链接或导出的搜索资料中，Setup Status 要求重新配置订阅入口。字段及表结构沿用原合同。

2026-12-08 · DTC Quikr 的未配置订阅意图由后台界面生成，不写表。已存同名链接沿用原 `id`。从预设行首次保存时，按品牌、渠道和意图生成稳定的 UUID 作为 `id`，复用 `save-link` 和原字段。该 UUID 使同一意图的创建重试和多窗口提交共用同一记录。自定义意图继续使用随机 UUID。

### 按画像读取 For You（2026-12-04）

迁移 `20261204113017_hommio_profile_for_you.sql` 将实卡和画像的候选、排期、旧规则和 `sn_groups`、商品校验、排序及渠道回退统一到只读函数 `hommio_for_you_scene`。实卡从 `hommio_card_context`、`hommio_sn_registered`、`hommio_sn_facts` 取得输入；`hommio_profile_preview` 改从品牌会话范围内的渠道、单个箱和 `hommio_sn_catalog` 的可用值取得输入。草稿读取同品牌同渠道的 `hommio_campaign.draft_payload`，或以编辑快照替换同一活动。返回的 placements 保留全部符合资格的顺位及未展示原因，消费者首页截取前五。

迁移 `20261204114745_hommio_for_you_presentation.sql` 按 Brand identity 的现有读取范围解析 `magnet_brand_param.brand_name/primary_color/secondary_color`，与 `hommio_channel_content` 的 storefront、激活店铺、渠道追踪和 Amazon 商品链接策略一起供正式 For You 和画像使用。`hommio_profile_for_you_read` 一次查询返回同一数据快照。上述新增函数仅允许 service_role 执行，预览身份、券、活动和画像均不落表。草稿选项中的活动、组、规则和箱按当前品牌与渠道读取。

2026-12-08 起 Settings → Preview 用 `hommio_campaign.sn_groups` 中的命名组和 `name` 提供发布 Audience 选项和重名提示。草稿使用 `draft_payload.audienceGroups`，历史草稿使用 `draft_payload.audience` 提供已存批次和条件。选项只读，匹配仍使用共用的模拟函数。

2026-12-09 起，Banner 保存和发布比对相同 `customer_id`、`channel` 中其他 Banner 的 `draft_payload.audienceGroups`、`sn_groups` 和数据库存在时的历史 `audience_groups`。名称忽略大小写与首尾空白，同一份 Banner 设置内也须唯一。已发布的受众 ID 保留原名时可编辑 Banner，新增、改名与尚未发布的历史草稿继续查重。迁移 [20261209155600_hommio_banner_audience_names.sql](../supabase/migrations/20261209155600_hommio_banner_audience_names.sql) 在已有活动写入事务中用同一把锁进行校验，不改写存量记录。

手机框切入 Shopping List 时，按品牌和渠道通过 `hommio_recipe_library` 的消费者范围读取已发布食谱及食材。Community 共用 `hommio_visible_community_post` 的只读查询。Quikr 使用 `hommio_quikr_link` 的快捷入口及 `hommio_quikr_guide` 的已发布指南，仅模拟卡可见的商品和活动可进入匹配。Earn points 使用预览函数已匹配的问卷 ID，以同品牌、同渠道从 `hommio_survey` 及 `hommio_survey_question` 读取题目、选项、评分和积分配置。临时会话、清单、收藏、试答及示例券均不落库。

### Shopify 商品库每日同步

`20261204062000_hommio_shopify_catalog_sync.sql` 新增 `hommio_shopify_catalog_sync`，以 `customer_id, shop_domain` 保存锁定的店铺、`run_id`、`lease_until`、成功 UTC 日 `synced_on`、`finished_at` 及 `added/updated/removed` 实际计数。仅服务端可执行 claim/apply/read；读取校验该品牌当前仍绑定此店。租约定为一小时，同时作为失败重试的最早时间；生产服务每五分钟检查到期品牌并在启动时补查。

`hommio_product.shopify_source_fields` 保存最近一次日同步的源 title、tags、url，用于区分品牌已改的值与 Shopify 新变化。已有行首次以保存值保守接管；原购买链接缺值时可从源补齐。Draft 退出消费者可用范围，恢复 Active 时保留原 `id` 与引用。仅当前店铺真实返回的 Active 和 Draft 参与事务。续期、分页和授权配置校验完成后在同一事务写商品与通知；当日零变更也记录完成并清除旧提醒。DTC 后台主目录排除 Draft。Review import 继续读取 Shopify 的 Draft 状态，以禁用勾选和状态徽标展示。手工导入和授权后初始同步只写可导入的商品。商品绘制后用 `GET /api/admin/products?view=daily-sync&channel=dtc` 读当前品牌和店铺的变更提醒。

`20261208032000_hommio_shopify_catalog_availability.sql` 更新商品状态。`customer_shopify_config.shop_domain` 改变时，在同一事务将归属不同店铺或无来源的旧 DTC Shopify 商品设为 `hommio_product.status = 'archived'`。迁移同时归档可由 `quikr_source` 确认的旧店数据及已存 Unlisted 数据。导入的 Shopify GID 与 `quikr_source` 取当前店铺，写入按同一绑定行加锁。每日完整 Active／Draft 快照归档当前店铺已消失的 Shopify ID，包括同步来源字段为空的历史 ID。已有 ID、商品内容和引用保留，归档时记录 `catalog_saved_at`，下次成功同步按来源状态恢复。归档行继续在后台显示状态。

手工确认导入和复用同一写入逻辑的旧刷新及授权后初始同步，在 `hommio_product.title` 写入 Shopify 当前商品名，已存标签和购买地址沿用原有优先规则。手工导入在 `shopify_source_fields.url` 记录 Shopify 实际返回的 Online Store URL。曾有源地址而后返回 null 代表撤下，手工导入及日同步归档该行并保留最后已验证的源地址作为判定依据。始终没有源地址的 Active 商品继续可展示详情。`hommio_product.url` 的商家保存值不参与判定。Shopify Unlisted 在手工导入时映射到 archived。非 Shopify 来源及 Amazon 沿用原逻辑。

### hommio_brand_readonly_member

此表由服务端读取和由授权管理员维护。 `member_customer_id` 是经 Auth 登录的独立客户记录，`brand_customer_id` 是可运营品牌的客户记录。两个字段引用 `customer.id`，每个成员只能绑定一个工作区，成员和品牌必须是不同记录。迁移保留 `customer.status=4` 给只读成员，已有同值记录时停止迁移以便核对归属。

开通时在同一事务登记关联并设置成员账户状态 4。撤销时移除关联，保留状态 4，下一次请求会检查关联。只读会话沿用现有 Auth 和品牌查询，使用目标品牌编号以及登录者自己的账号邮箱。旧 2／3 状态仍按既有演示配置处理。注册关联表启用 RLS，浏览器角色没有表权限，服务角色可以读取和维护。

2026-12-05 · F14 Banner。品牌在 Creative 确认上传后，现有图片存储返回 URL，并在 `hommio_campaign_banner_asset` 登记 `customer_id/channel/image_url/alt`。Save draft 将已确认图片与目标保存到 `hommio_campaign.draft_payload.banner`。活动页保存 `destinationType=activity` 和 HTTPS `url`，商品保存 `destinationType=product` 和当前渠道的 `productId`。更换分组投放目标时同一草稿的 `audienceGroups[].experience` 同步更新。发布事务校验素材归属并写入 `hommio_content_block` 的 `hero.payload`，登记卡活动同时写 `hommio_campaign.sn_groups`。编辑器按活动 ID、品牌及渠道从 `hommio_campaign_editor_rows` 读回，消费者继续使用 For You 合同。

2026-12-05 · Banner 直达 Creative／Review 时，若会话需要重新查账户资料，在验证登录 subject 后调用 `hommio_banner_editor_first_read`，一次返回该账户及同品牌、同渠道的单活动详情。函数仅授予 service_role 执行权限。已有有效身份缓存时复用原详情接口。[首屏合并查询](../supabase/migrations/20261205065644_hommio_banner_editor_first_read.sql)

2026-12-07 · Banner Audience 直达复用上述首屏读取。编辑、预览及保存沿用现有规则与报告，界面以报告的去重数作为 Matched cards。

### 2026-12-05 · 品牌级消费者外观

迁移 `20261205074107_hommio_brand_identity.sql` 为 `hommio_brand_setting` 增加 `brand_name`、`brand_logo_url`、`brand_wordmark_url`、`primary_color`、`secondary_color`、`website_url`。Settings → Brand 在 `/api/brand/identity` 校验当前品牌权限与输入，按 `customer_id` 一次 upsert 前五项。首写无需磁贴参数行，保存的 `brand_name` 标识此品牌已使用新默认值，清空的品牌图片以 NULL 保存。迁移 `20261208070000_hommio_brand_identity_shopify_url.sql` 让 `hommio_brand_appearance` 的 `websiteUrl` 只读该品牌 `status='active'` 的 `customer_shopify_config.shop_domain`，转换成 HTTPS 根地址。缺少有效绑定时省略该字段。旧 `hommio_brand_setting.website_url` 保留为历史数据，品牌身份停止读写，旧 `magnet_brand_param.website` 不再作为该 RPC 的回退。

服务角色 RPC `hommio_brand_appearance(bigint)` 首选已保存的品牌记录；从未保存时，沿用状态 3 的品牌行、状态 1 的两个既有 SN 及其磁贴所有权限制，依旧表主键顺序取一条。DTC/Amazon 共用默认值。`hommio_for_you_presentation` 为实卡与画像预览解析同一外观，Quikr 首屏也按同品牌、同卡读取。`hommio_wallet_brand_settings` 在一个读取中返回外观和 DTC 钱包专用覆盖，横向字标回退到品牌 Logo 和名称；积分卡专用图优先于字标。网站仅作用于公开品牌官网入口。权限、五个可编辑外观字段、Shopify URL 读回、清空、渠道与品牌隔离在 `tests/hommio/brand-identity.sql` 验证。

Brand Hub 共用侧栏和主题通过已鉴权的 `GET /api/brand/identity` 读取当前品牌的 Logo、主色和副色，沿用 `hommio_brand_appearance` 对 `hommio_brand_setting.brand_logo_url / primary_color / secondary_color` 及历史配置的解析规则。DTC 和 Amazon 共用品牌资料。侧栏、主题与 Brand identity 共用同一个页面会话的读取，成功保存后重新读取。已绑定的只读成员取得目标品牌名称、Logo 和主副色，写入仍拒绝。

Brand identity 的 Logo 推荐色只在页面上计算，确认后的主副色沿用原保存字段。直接取样失败时，编辑会话可通过 `GET /api/brand/identity?view=logo-sample` 获取当前品牌已保存的受管 Logo 小图。该读取用同一品牌身份和 `hommio_brand_appearance` 解析品牌 Logo，只接受配置的上传存储路径并限制原图大小和像素数。

### 2026-12-05 · DTC 登录顾客与 Klaviyo 分群

迁移 `20261205074227_hommio_klaviyo_audience.sql`。商家 OAuth 凭据每次重新授权使用独立 Vault 引用。现有 `customer_klaviyo_config` 增加 `segment_account_id`、`segment_shop_domain`、`segment_synced_at`、`segment_next_at`、`segment_run_id`、`segment_sync_status` 和 `segment_count`。后台每次取租约同步一家品牌；校验 Klaviyo 账户官网属于已绑 Shopify 域名或 Shopify 返回的主域名。全部分页成功才按 `customer_id,segment_id` 原子更新 `klaviyo_segment`，保留消失项为停用，保留 `fc:all`。授权更换使旧目录及个人缓存失效。失败状态与最近同步时间独立展示。

`hommio_klaviyo_member_cache` 以品牌、令牌引用、Klaviyo 账号、Shopify 店铺与顾客键隔离，记录 Shopify 登录邮箱摘要、Profile ID、分群 ID 数组及读取时间。服务角色读取有效磁贴会话后按需刷新；已核验空数组代表未加入任何组，超出 5 分钟或来源不可核验时返回未知。后台目录入口为 `hommio_klaviyo_audience_catalog`，顾客入口为 `hommio_klaviyo_card_identity` 与 `hommio_save_klaviyo_membership`。

### 2026-12-05 · TOKI 商家授权与等级权益（迁移 20261205074112）

- 2026-12-17，Resources → Quikr 与 Integrations → Toki 通过 `/api/toki/settings` 共用 `hommio_integration.toki_redemption_url`。仅有配置权限的当前品牌可读写，Quikr 限 DTC 已连接的当前店铺。更新同时匹配品牌、Toki、当前 Shopify 域名、`status=ready` 和 `toki_reauthorization_required=false`。清空写入 NULL。Quikr 意图和品牌链接表不存副本。
- `hommio_toki_oauth(customer_id,shop_domain,state_hash,consumed,valid_until,started_at,proposed_url,refresh_owner,refresh_until)` 每品牌一行。服务端发起授权时替换一次性 state 的哈希，回调同时验浏览器 Cookie、写配置权限、品牌及有效期，事务原子消费 state。启动期间的 Client Secret 在 Vault，消费时清除。授权完成事务复核活动店铺、原 TOKI 店铺及永久积分来源，保存 Vault 令牌并同步完整目录。刷新用数据库租约与所有者核对，旧请求不能覆盖新的授权。
- 2026-12-23，迁移 `20261223103000_hommio_toki_rewards.sql`。OAuth 重连沿用同店已保存地址，空值才采用授权票据中的地址。OAuth 和商家密钥激活成功后，服务端读取当前品牌 Toki 的 status、toki_shop_domain、toki_reauthorization_required、toki_redemption_url 和 checked_at。未填写时从 Shopify 公开页面目录、站点地图或常用路径查找同源奖励页，确认唯一合格页面后调用仅 service_role 可执行的 `hommio_fill_toki_rewards`。事务中锁定同品牌 active 的 customer_shopify_config，复核同店、ready、无需重授权、checked_at 未变且原字段为 NULL 才写入。结果与手填共用原字段，不存网页、访问凭证或 Quikr 副本。未找到或失败留空，普通读取不触发补填。
- `hommio_integration.toki_redemption_url` 是商家填写或连接时自动核验的完整 HTTPS 顾客兑换页，可清空。`toki_memberships_synced_at` 记录等级目录同步开始时间以拒绝倒序刷新。`secret_ref` 指向服务器 Vault；使用 OAuth 的连接可自动更新访问及刷新令牌，商家密钥的原有引用仍可读取。
- `hommio_toki_membership(customer_id,shop_domain,tier_id,name,is_active,sort_order,benefits)` 的主键是品牌、店铺及供应商等级 ID。权益为供应商配置的说明文字数组。一次完整同步才停用已消失等级。Membership 和 Audience 读取同一 DTC 品牌当前店铺的有效目录。已验证顾客的主等级与可用权益来自 Manage `user.activeMembership` 和 `userMembershipPerks`；未验证的个人状态不写成卡画像。新表、Vault 引用及写入函数仅对服务角色开放。

同一次品牌迁移在既有 `hommio_brand_setting` 启用 RLS，收回 public、anon、authenticated 的直接访问，服务角色通过当前品牌的授权 API 读写。所影响的旧功能（箱容量和钱包专用设置）均由服务端按租户调用。旧表的其它字段及其记录保留。

### 2026-12-05 · Survey、Banner 与登录顾客的受众

| 表或函数 | 写入、读取与作用范围 |
| --- | --- |
| `hommio_survey.sn_groups jsonb` | 按品牌、渠道、问卷保存最多 20 个命名受众。每组沿用 Banner 的 `cardScope/batchIds/filters/exclusions`，任一组命中可显示一份问卷。旧问卷值为 NULL 时按既有 `hommio_audience_rule` 回读。编辑器将可转换的旧调查条件移入一组，保留其余条件共同判断。复制、排期、历史保护及版本检查复用原事务。新编辑器调用 `hommio_change_grouped_survey`，迁移未安装时返回待更新。 |
| `hommio_survey_response(survey_id,sn,created_at)` | 有奖和无奖 Earn 问卷统一按同卡最新作答决定重填；使用原有时间索引。相同品牌、SN、问卷的事务锁与普通／活动问卷一致。每条答卷的 `toki_shopper` 保留提交者。TOKI 品牌问卷返回配置的赚分活动分值；供应商处理会员限次，个人余额来自其会员服务。 |
| `hommio_dimension_def`、`hommio_sn_dimension` | DTC 新增 `toki_tier`（个人主等级 ID）及 `klaviyo_segment`（个人 Segment ID 集合），均为 customer 粒度。目录仅显示当前店铺有效的供应商配置。按 SN 的覆盖统计对个人条件返回未知。 |
| `hommio_card_personal_action`、`hommio_sn_facts` | 业务 RPC 仅供服务端调用。当前请求先核验品牌、SN、Shopify 店铺、token hash 和有效期；同一事务内把两种供应商事实合入当前 SN 的判断。个人事实在 RPC 结束时清除。未登录／不唯一／失效为未知，已核实的空集合可命中“未加入”；规则引用已退役 ID 时不能据此做反向投放。 |
| `hommio_profile_for_you_read`、`hommio_profile_for_you_history` | 受品牌会话保护的只读模拟使用同一分组、箱及活动状态。DTC 返回调查列表与未显示原因；可模拟一张卡对其中一份调查的上次交卷时间。该输入只用于当次预览。 |

字段与函数分别由迁移 `20261205074117`、`20261205074233`、`20261205074243` 定义。最后一份依赖本版的 TOKI 会员目录及 Klaviyo 分群目录函数。

上线依赖迁移 `20261205071053_vault_server_roles.sql` 收回 Supabase 单独赋予普通客户端角色的 Vault 函数 EXECUTE，保留 service_role。TOKI 迁移另为 `hommio_integration` 启用 RLS，普通客户端只经服务端 API 访问。隔离权限测试只看数据库授权元数据。

权限迁移 `20261205072437` 在卡、箱、订单渠道、活动、内容块、问卷、题目、答卷、受众规则以及维度定义／取值共 11 张业务表启用 RLS，收回 PUBLIC、anon、authenticated 直接表权限。品牌按已鉴权的租户访问后台，消费者通过已登记卡和当前请求会话调用服务端 API。服务角色保留原读写能力。2026-12-05 在共享库检查现有公开角色，没有可执行且直接引用这些表的 SECURITY DEFINER 函数，也没有依赖这些表且可匿名读取的公开视图。

Klaviyo 新投放目录单独保存到 `hommio_klaviyo_directory_snapshot(customer_id,token_ref,account_id,shop_domain,synced_at,entries)`。服务端取得完整分页响应后，在同一事务内更新快照、原有 FC 目录镜像和当前授权同步状态。只有快照与当前品牌授权、Klaviyo 账号、有效 Shopify 店铺和成功同步时间都一致，Audience 才读取其中有效分群。授权引用变更会清理旧快照。原 `klaviyo_segment`、`klaviyo_profile_segment` 继续服务原 FC 流程。两张敏感表 `customer_klaviyo_config`、`hommio_klaviyo_directory_snapshot` 均启用 RLS 并收回公共角色的直接访问。
- 对购物清单及商品来源的补充核对：`hommio_list_item` 与 `hommio_product` 参与登记卡受众事实计算，迁移 20261205072437 将它们与上述 11 表一起收紧为服务端访问，共 13 表。`hommio_card_personal_action` 在非 TOKI 店铺将同一已登录顾客的 Klaviyo 条件用于关联 Banner、原生优惠券列表及实际领取。TOKI 店铺在该 RPC 返回空优惠列表并拒绝原生领取。

- 2026-12-05，迁移 `20261205074112` 的 `hommio_integration.toki_reauthorization_required` 记录同一品牌当前刷新租约收到的不可恢复授权拒绝。OAuth 兑换返回明确的 invalid_grant 或 invalid_client 时，服务端调用 `hommio_toki_reject_refresh`，后续个人读取和规则同步停止取令牌，Settings 和 Membership 提示重新授权。同店重新授权成功后清除标记；保留原 TOKI 积分归属和兑换地址。过时租约不会影响新授权，临时网络错误可重试。

### 2026-12-05 · TOKI 赚分规则、顾客动作与回执

迁移 `20261205074237_hommio_toki_activity_events.sql` 为已验证的 DTC Shopify 店铺保存以下服务器数据。匿名与普通登录数据库角色均不能读写或执行相关 RPC。

| 表 | 字段与用途 |
| --- | --- |
| `hommio_toki_activity_rule` | `customer_id,shop_domain,rule_key` 唯一。普通动作按动作键，问卷按 `survey:<survey UUID>`。已发布的 `hommio_brand_action`、问卷状态／分值和 TOKI 初次连店触发 `desired,version` 更新。`external_id,synced_version` 记录在供应商已读回的规则，`attempted_version,attempted_desired` 保留未知结果供只读复核。`lease,next_at,sync_status` 管理并发、重试和商家提示。 |
| `hommio_toki_activity_event` | `rule_id,operation_id` 唯一。`rule_version,rule_snapshot,shopper,subject,occurred_at` 固定动作发生时的配置、Shopify 顾客、对象与服务器时间。`activity_id,receipt,state,lease,next_at` 跟踪 TOKI 执行与对账。已核验回执状态包括 `confirmed,pending_provider,denied`。规则上限无法应用时，留存需要处理的 `rule_changed` 记录。 |

新版登记卡写入使用 `hommio_toki_native_card_action` 和 `hommio_submit_native_toki_survey`，个人定向交卷也在事务内标记 native。正确完成的动作证据与待上报事件一并提交。旧运行进程保留既有发送路径，不同时加入该事件队列。首次连接只加入已发布配置。未登录、未匹配或连接前动作不会补发。顾客已发生的动作按旧规则版本送达，之后才能将同一 TOKI 活动改为新分值。

商家 Points 状态由 `hommio_toki_activity_status` 汇总，本店问卷在 Complete a survey 行显示同步或校正状态。TOKI 以完成次数表达问卷奖励上限，固定每次金额不能整除总上限时需商家调整。完成接口发送顾客邮箱、动作 ID、对象和原发生时间；未知结果仅查询同店、同顾客、同活动、同事件的实际回执。消费者端以 TOKI 的余额与实际批准值为准。

活动读回同时识别规则 UUID 的原别名和 TOKI 保存后的无连字符别名。显式返回的 `storeCreditId` 只有与同店 TOKI 设置和币种目录确认的唯一默认币种一致时，才会写入 `external_id` 和 `synced_version`。两个别名分别属于不同活动时保持待确认。

发送自定义活动前从同店目录读取唯一默认积分币种。活动写入携带明确的 `storeCreditId`、TOKI 自定义活动结构和默认展示设置。若币种无法唯一确认，仍保留该品牌的待同步配置。

Klaviyo 资格查询 `hommio_klaviyo_card_identity` 对已核验集合另返回 `expiresAt`，单位为 Unix 毫秒，取 `hommio_klaviyo_member_cache.fetched_at + 5 minutes`。同一缓存再次命中沿用原到期时间，消费者页面可在到期时重新核验。

### 2026-12-05 共享库凭据访问权限（已发布）

共享库四份权限迁移均已按登记的版本核对。应用服务先验证品牌或卡当前会话，再以服务角色访问相应记录。

| 迁移号 | 对象和已复核的结果 |
| --- | --- |
| `20261205071053`、`20261205072600` | 现行四个 Vault 接口、共享库旧版读取接口，共五个。匿名及普通登录角色执行数均为 0，服务角色为 5。Vault 密文表及解密视图对这两个客户端角色均无 schema 使用和读表权限。 |
| `20261205072411` | `fc_user_identity`（顾客令牌）、`graph_apps`（应用密钥）、`customer_shopify_config`、`customer_klaviyo_config`、`hommio_integration`（商家授权引用）、`hommio_brand_setting`（品牌与钱包设置）。六张表均启用 RLS，普通客户端没有直接表或列权限，服务端保有读写。原 Shopify 配置的公开读取策略已移除。 |
| `20261205072437` | 十三张受众、问卷、卡及商品业务表。共享库逐表复核角色与 RLS，13/13 符合。 |

旧 FC 券函数仍以调用者身份读取身份记录，两仓的正式调用经服务端。仓外直接使用普通客户端访问这些表的旧程序会被拒绝，原有外键与业务行保留。

2026-12-05 · TOKI PKCE（迁移 `20261205075420`）。新增服务端 RPC `hommio_toki_begin_pkce_auth`。每次授权随机生成 verifier，存入原有 `HOMMIO_TOKI_PENDING_<customer_id>` Vault 项，与原有授权票据同事务写入。浏览器只获得 S256 challenge。原 `hommio_toki_take_auth` 只在品牌、state 和有效期匹配时读取并擦除 pending 项。旧票据缺少 verifier 时重新发起授权。令牌交换携带原 verifier，刷新不使用 verifier。

2026-12-05 · TOKI 授权结果（迁移 `20261205080528`）。`hommio_toki_oauth.last_result` 仅保存受控失败类别。服务端按品牌和 state 哈希更新已消耗的票据；新请求在创建票据的事务中清空结果，旧回调无法覆盖。设置接口只读出与当前 Shopify 店匹配的类别，成功以已核验的 `hommio_integration` 行为准。旧记录没有失败阶段，品牌界面显示前次授权未完成。该字段不含代码、Secret 或令牌。

### Brand Hub 的账号渠道入口

工作区用已登录品牌的 `customer.product_line` 确定可见渠道。`dtc` 对应 DTC，`asin_plus` 对应 Amazon，`both` 对应两者。该列默认 `dtc`，历史空值按 DTC 兼容处理。`hommio_channel` 是浏览器偏好，超过账号可用范围时由工作区入口纠正。

### DTC Community 每日采集迁移（20261207105633）

`hommio_community_discovery_run.scheduled_on` 创建时记录上海日期，20261209040000 后新批次用美东日期，旧日期键不重写，早期未排期记录为空。新任务按品牌、渠道、日期唯一；采集器写回完成或失败，重试复用当日失败记录。迁移将存量 queued/running 标为 superseded。设置 RPC 继续按当前修订保存，历史手动启动参数只接受 false。

`hommio_worker_daily_community_settings` 读取经授权且条件完整的 DTC 设置。`hommio_worker_finish_daily_community` 同一事务写运行记录与帖子，复用原帖校验和可见性，回写前锁定品牌设置并复核修订。每日入口只授予已有 Supabase 管理连接及 Hommio 服务角色。旧队列接口继续验证私有 schema 中的令牌摘要。直接表读写权限沿用现有角色。重复原帖可以补空的同账号作者资料，保留原帖 ID、发布状态和收藏。`hommio_visible_community_post` 暴露两个新作者字段，实卡现有 RPC 随视图一并返回。迁移已在隔离库验证并应用到 fridgechannel 共享库。

2026-12-08 · DTC Products 手工同步的来源弹窗沿用 `POST /api/admin/products?view=catalog&channel=dtc` 的 `action: source`。已鉴权的品牌从同一条已验证的 `customer_shopify_config` 读取 `shop_name` 和 `shop_domain`，用于来源卡片。名称缺失时以域名作为店铺名称，未连接返回空值。

2026-12-08 · DTC 手工确认商品导入 `action: import` 成功时返回 `count`、`added` 和 `updated`。以按品牌和渠道分页读出的保存前 `hommio_product.external_id/status` 为准，首次入库和 Draft 恢复可见计入 `added`，现有记录更新计入 `updated`。只统计已确认选择，继续复用原有商品保存和推荐名单刷新。

2026-12-08 · DTC Coupons 以 `hommio_integration` 的 Toki `status`、`toki_shop_domain`、`toki_provider_shop_id`、`secret_ref` 是否存在和 `toki_reauthorization_required`，加当前已绑定的 Shopify 店确定 `canSync` 与 `needsTokiSetup`。只返回状态布尔值及同店已存目录，凭据引用仅在服务端读取。手工同步复用同一连接判断。

### F09／F10 · Toki 绑定后的 Shopify 券历史（2026-12-08）

`20261208031706_hommio_toki_legacy_shopify_coupons.sql` 更新 `hommio_select_points_provider`。仅服务端可调用受限的来源切换函数，Toki OAuth 和已有商家 Key 事务均复用该函数。现有同店校验、已绑定后的重授权规则、历史账本及折扣仍沿用原数据。

`fc_coupon_assignment` 的插入触发器按 `customer_id` 核对 `fc_coupon_campaign` 及 DTC Shopify 来源的 `hommio_coupon`。优先按 `campaign_id` 关联，缺失时用 `external_id` 与 `shopify_discount_node_id` 关联。品牌锁串行化绑定和发券。Toki 达到 `hommio_integration.status=ready` 后拒绝新增匹配的分配，曾分配的券继续用原活动、发码、到期和核销规则。

`hommio_shopify_coupon_usage(p_customer)` 给服务端返回可唯一关联券的 `coupon_id, issued, used`。Issued 计本品牌活动的 `fc_coupon_assignment.assignment_id`。Used 计同品牌至少有一条 `fc_coupon_redemption.assignment_id` 匹配的分配，同一分配多条核销只计一次。没有分配的订单用码不计入此指标。唯一关联后零条显示 0，关联不明或无法查询显示 —。管理端先展示已有优惠券，再从 `GET /api/admin/coupons/usage?view=live&channel=dtc` 读取计数。API 使用已认证的品牌 ID。数据库迁移应先于新的绑定流程发布。

### DTC Community 商品匹配迁移（20261207120416）

`hommio_dtc_discovery_product` 从当前品牌 DTC 的可用 `hommio_product` 查找在 `hommio_community_post.title` 或 `body` 中完整出现的唯一商品名，排除草稿和归档。每日 `hommio_finish_community_discovery` 用结果填充 `hommio_community_post.product_id`，重复原帖回传时只补齐空值。可见帖视图和消费者接口继续读取同一关联。迁移已应用到 fridgechannel。

### DTC Community YouTube 缩略图迁移（20261207121339）

`hommio_visible_community_post.image_url` 优先返回已存图片。对于缺少图片的 DTC YouTube 采集帖，视图只接受规范 `https://www.youtube.com/watch?v=视频ID`，提取 11 字符视频 ID 后返回 YouTube 官方 `mqdefault.jpg`，同时覆盖已有帖和新增帖。分发沿用 Library 与消费者接口的现有图片字段，无需修改帖子或回传载荷。迁移已应用到 fridgechannel。

### DTC RealVoice 每日抓取状态（20261208050000）

`hommio_community_discovery_run.started_at` 保存新每日尝试的实际开始时间，重试覆盖同日尝试的时间和租约。旧记录此字段为空。服务角色调用 `hommio_worker_begin_daily_community` 锁定品牌设置、核对 DTC 授权和修订、记录开始并返回 15 分钟租约。`hommio_worker_complete_daily_community` 按同一运行记录与租约回传，复用现有来源检查、发布、去重和旧修订防护。过期或已被替代的运行显示中断，已完成的当天任务不重复启动。

`GET /api/admin/community?view=discovery-status&channel=dtc` 以登录品牌调用服务端的 `hommio_community_daily_status`，返回最新每日状态、开始和结束时间、新增数和最近一次成功时间，不返回条件和租约。Discovery 和 Content Library 分别使用 `scope=discovery` 与 `scope=library`。前者读配置，后者查渠道授权与现有可见帖子视图的 15 个字段。

状态读取失败返回 HTTP 503 和固定 `reason`。缺少状态函数是 `status_setup_required`，数据库服务角色权限不足是 `status_access_denied`，其余读取错误是 `status_read_failed`。页面另处理登录、账号权限和客户端网络故障。

DTC 的 `save-discovery` 在写入 `discovery_criteria` 前要求 `platforms` 至少有一项，且 `keywords`、`hashtags`、`accounts` 合计至少有一项，与每日任务读取有效配置的条件一致。旧的空配置仍可读取并补齐。

### DTC RealVoice 明日规则（20261208060000）

`hommio_community_setting.discovery_next` 单独保存已安排的规则、修订和生效日期（20261209040000 后为美东）。普通保存与每日开始共用品牌锁，存在有效运行或待生效规则时分别返回 running 或 scheduled。`hommio_save_next_community_discovery` 核对当前和待生效修订，写入未来规则，不更新运行记录。当天回传及重试继续使用原修订。日期到达后，每日设置读取给采集方返回新规则和修订，下一任务开始时同一事务把它提升为生效规则并清空待生效值。只有已授权服务端可执行，旧单次回传入口复用同一切换规则。

正式 Discovery 在 GET 的 `discovery.nextRules` 读取待生效内容，使用 `save-next-discovery` 提交。状态摘要可返回 `rulesRevision`，已经打开的页面在检测到生效后重新读取规则。

迁移 `20261208071913` 让保存函数也认可当日（20261209040000 后按美东）状态为 `completed` 且有 `finished_at` 的旧每日运行记录。旧记录的 `started_at` 仍可为空，保存只写入品牌设置的 `discovery_next`。

### DTC RealVoice 内容库日期统计（2026-12-08）

`GET /api/admin/community?view=live&channel=dtc&scope=library` 按品牌及渠道分页读可见帖子的 ID、来源及发布时间。通过 `hommio_community_post.discovery_run_id` 对应运行记录的 `scheduled_on`，旧的完成任务没有该值时按 `finished_at` 换算为美东日期。仅在可见帖子视图内计数，零条运行和没有运行记录的选中日期仍可打开。缺少任务日期的帖子使用独立分组。从选中日的 `hommio_community_discovery_run.criteria` 快照确定筛选项，再读取当页帖子详情。`library.runs` 返回运行状态、结束时间及实际平台、关键词、标签和账号。`lease_until` 仅用于在服务端识别过期运行，不返回租约或其他日期的规则。

### DTC RealVoice 按选中日期读取（2026-12-08）

内容库用服务端美东日历的今天作为默认日期，将未来日期归到今天。并行读取选中日期的规则快照、可见帖索引及任务关联。可选平台取自该日快照，未记录日期的旧帖仍使用独立分组。每日帖子优先按 `hommio_community_post.published_at` 倒序，同一回传时间用帖子 ID 稳定排序，原帖时间仍从可见视图的 `posted_at` 展示。

缺少专用每日状态函数时，核对 DTC enabled 开通状态，并从 `hommio_community_discovery_run` 读取该品牌最近的 `scheduled_on`、`status`、`started_at`、`finished_at`、`lease_until`、`criteria_revision` 和 `inserted_count`。状态摘要的 `startedAt` 是实际开始时间，旧表未部署 `started_at` 时重读现有列并返回空值。`finishedAt` 为记录的结束时间，租约到期用于标识中断。`insertedCount` 记录本轮新增帖数，含零。已开通且成功读取空结果时返回 syncStatus=null，实际读取失败保留原状态错误码。

服务端短期记住当前数据库客户端缺少的函数与列，避免每次轮询重复探测。每次请求仍按会话品牌读取授权和真实运行记录。

2026-12-08 · Banner Creative 的 Click to action 写入既有 `hommio_campaign.draft_payload.banner.ctaLabel`，发布事务把同一字段写入 `hommio_content_block` 的 `hero.payload.ctaLabel`。分组目的地继承 Banner 级文案。设置项去首尾空白，最多 80 字符，空白保存为 Shop now。已有 Banner 图片由确认替换后更新，取消替换保留图片及关联背景色。

### F09 · 未连接 Toki 的积分设置直接保存（2026-12-08）

Points 继续按品牌读取 `hommio_brand_action` 和 DTC Shopify 目录 `hommio_coupon`。兑换页读取已有 `hommio_shopify_coupon_display.display` 的原始权益和预览码。兑换门槛来自 `hommio_coupon_unlock` 的 `condition_key='points'`、`audience='everyone'`。无对应行时按未配置展示。

`20261208101500_hommio_first_point_threshold.sql` 更新 `hommio_publish_point_thresholds`。显式 `expected:null` 仅在当前无门槛时写入首条规则，同时将导入时为 false 的 `hommio_coupon.enabled` 设为 true，使已有消费者有效性过滤可以纳入该券。Coupon 和门槛按品牌及渠道校验并加锁，同一请求重试允许已保存的相同值。旧值冲突、第三方管理模式、不可写或已配置后关闭的券拒绝整批。沿用原始券条款、有效期、库存、券码及交易历史。获取规则继续调用 `hommio_publish_points`。

2026-12-08 · F14 Creative 的 Button text 随草稿保存至 `hommio_campaign.draft_payload.banner.ctaLabel`，发布后由 `hommio_content_block` 的 `hero.payload.ctaLabel` 提供。分组投放沿用同一 Banner 文案。最多 80 字符，空白保存为 Explore。沿用现有 JSON 字段和发布事务。
已有 `banner.detail` 和 `banner.detailCaption` 随同一目标保留。更换目标的草稿不复制原目标的这两个值。

2026-12-08 · F07 `hommio_product.shopify_pack_size` 是可空正整数，只能用于 DTC 的 Shopify 商品。手工导入随同一商品 upsert，日同步在原店铺绑定和租约事务内更新，最新有效同步返回空值时清除。旧工作进程未传此字段时保留原值。正式和画像 For You 在现有同品牌、同渠道的商品连接中核实来源店铺与当前有效 Shopify 绑定，在商品 Banner 返回对应的 detailCaption。

2026-12-08 · 同一 F07 迁移在 `hommio_for_you_scene` 的精选商品聚合复用 `hommio_product.shopify_pack_size`。关联核对商品 ID、品牌及渠道，并按当前店铺限制箱规来源。复用现有索引与响应，无新增列。

### DTC Community AI 商品识别迁移（20261209015407）

`hommio_worker_daily_community_catalog` 通过现有品牌授权和 DTC 渠道筛选 `hommio_product.id/title/url/shopify_sku/status`，最多返回 100 件并以 UUID 分页。每日回传使用 AI 随帖子提交的 `product_id`，写入时校验归属和商品状态，保留旧绑定。无有效选择时仍保存合格帖子。旧队列接口沿用原校验。已应用到 fridgechannel。

2026-12-09 · F01 演示卡登记。扩容订单 156 时，`order.quantity`、`order_item.quantity` 与三个 `hommio_box.capacity` 同步。新卡使用同账户已验证的 `magnet.magnet_config_cta_id`、`magnet_config_id` 和唯一 `sn`，配对写入 `hommio_card.customer_id/sn/box_id/magnet_id`。消费者以卡、箱、`hommio_order_channel` 和同归属 `magnet` 解析 DTC。只操作既有字段，无迁移。

2026-12-09 · F01 VOLTERRA 名单更正。订单 156 的三个批次各含 1,000 个随机编号。删除已确认的 6 条旧 `hommio_card` 登记及其关联授权、设备会话和购物清单数据，保留旧 `magnet` 与历史事件。Batches 从同品牌 `hommio_card.sn/box_id` 按唯一 SN 分页，避免 Data API 行数上限截断批次实际数量。既有表结构不变。

2026-12-09 · F14 大批量受众。VOLTERRA 的三个演示批次通过既有 `hommio_register_box` 补写 `hommio_card_import` 的新号清单。消费者识卡通过 `hommio_card_context`；正式受众候选另外要求登记清单中存在该 SN。迁移 `20261209025005_hommio_unfiltered_audience_count.sql` 只在所有受众组的筛选与排除均为空时省去画像查询，沿用登记视图及范围去重口径。

2026-12-09 · F07／F14 For You 商品型 Banner 默认及活动投放读取同品牌同渠道的 `hommio_product.price` 与 `shopify_pack_size`。已验证为当前 Shopify 店铺的旧目录行可从 `quikr_details` 中已同步且无歧义的商品选项恢复箱规。同步识别 6 Pack — 容量 这类带后缀的规格。沿用现有字段。

2026-12-09 · F14 Banner 受众估算。迁移 `20261209033859_hommio_banner_audience_estimates.sql` 新增演示与正式品牌共用的估算读模型。 `hommio_banner_audience_request` 按品牌渠道记录最近的编辑查询。 `hommio_banner_audience_snapshot` 记录数据截至时间、去重登记数量与可选标签。 `hommio_banner_audience_set` 以快照、维度、值及 1,024 位分块为主键，保存已登记卡、各箱、维度有值及标签值集合。后台从 `hommio_bulk_audience_cards` 按品牌渠道批量提取标签，完整版本在同一事务发布。15 秒轮询一次、每轮最多刷新一个最近 30 分钟使用且版本超过两分钟的范围，保留上一批可读快照约 15 分钟。授权后的编辑器单独读取当前渠道箱号；估算按固定版本运算并去重，个人条件继续提示需要登录。原报表、Survey 和消费者正式投放使用原读写。

2026-12-09 · F14 TOKI 零值估算。迁移 `20261209035805_hommio_banner_toki_zero_estimate.sql` 复用 Banner 快照，在每个 OR 分支都要求 TOKI 且当前品牌渠道及所选批次无有效设备会话时返回零。有效会话存在时保留等级覆盖未知，其他分组的去重按同一快照计算。通过 `hommio_device_session(customer_id,expires_at)` 含 `sn` 的索引核对已登记卡，无新增个人资料字段。

2026-12-09 · F14 Banner 个人标签估算。迁移 `20261209043011_hommio_verified_banner_personal_labels.sql` 新增服务端 `hommio_toki_tier_observation`，存品牌／店铺／顾客和已核验的有效主等级 ID、授权校验时间及观测时间。已有钱包及个人定向读取成功才记录，写入时复核有效会话、同店授权和等级目录。Banner 快照纳入一天内 TOKI 观测及现有五分钟有效的 Klaviyo 分群缓存，当前卡有两个不同有效身份时排除个人证据。 `hommio_banner_audience_snapshot.personal_ready` 用于区分迁移前快照，仍沿用位集合估算。旧无标签规则、消费者正式匹配和权益继续沿用原路径。

### 2026-12-09 · DTC Shopify Collections

`hommio_dtc_collection_settings` 每品牌一行，用 `shop_domain` 绑定当时的 Shopify 店铺。保存 `enabled`、`revision` 和按界面顺序排列的 `groups`。每组保存 Shopify Collection GID、开关、可选显示名、Shopify 标题和按集合默认顺序取得的 Product GID 数组。被 Shopify 删除的集合保留商家设置，实时快照标题为空，消费者跳过该组。切回规则只关闭集合来源，保留已选组。并发保存及目录同步通过当前有效店铺、连接版本与配置修订号校验。

`hommio_read_for_you_collection_groups` 仅允许 service_role 调用，按当前绑定店铺和 DTC 渠道匹配 `hommio_product.external_id`、`quikr_source` 和有效状态。组内价格、图片、商品链接和规格继续从产品目录读取。消费者和预览的 `hommio_for_you_scene` 同一请求内读取分组。日同步在已验证租约的目录写入事务内刷新已选组的标题、成员和顺序。上游集合读取失败时沿用上次完整快照。规则列表仍存 `hommio_product_list` 与 `hommio_product_list_item`，作为来源切换及无可用分组的路径。

### 2026-12-09 · F14 Klaviyo 已绑定卡覆盖

迁移 `20261209053529_hommio_card_binding_klaviyo_sync.sql` 新增服务端 `hommio_klaviyo_card_binding`。每品牌及 SN 一行，按 `shop_domain` 隔离店铺。`shopper_hash` 与 `email_hash` 分别保存 Shopify 顾客 ID 与规范化邮箱的 SHA-256。`session_expires_at` 用于比较登录先后。`hommio_card` 删除时级联删除绑定。迁移只回填当前关联明确且仍有有效会话的卡。

Shopify 登录成功后，`hommio_capture_klaviyo_card_binding` 校验卡的有效会话和当前同店授权，再记录绑定。已验证的 Klaviyo 分群继续写入 `hommio_klaviyo_member_cache`。会话自然到期保留绑定。换绑用新顾客身份替换。`hommio_disconnect_card_session` 删除本次会话，当前绑定顾客在该卡上没有其他有效会话时同时删除绑定。补充迁移 `20261209053950_hommio_serialize_klaviyo_card_binding.sql` 让记录和显式断开在同一品牌及卡号上串行。

`hommio_banner_personal_facts` 用有效卡绑定、当前同店 Klaviyo 授权、已同步分群目录和一天内的本地成员关系生成 Klaviyo 估算标签。编辑时依然读已有 Banner 快照。消费者实际匹配继续校验当前登录会话并使用原有五分钟缓存。TOKI 估算继续沿用原有证据规则。

2026-12-09 · 单选商品集。取代上一条的多组展示。复用店铺快照，`hommio_choose_dtc_collection` 锁定当前绑定并按修订号保存一次选择；同店铺其他已同步集合继续作为可选快照。旧数据按原顺序读取首个启用项，使用 Shopify 原标题。预览和实卡的 `hommio_for_you_scene` 在原有 `products` 字段返回有效成员，缺少有效成员时使用规则列表。新选择 RPC 只对 service_role 开放。

2026-12-09 · 仅 Shopify 集合选择。设置读取 `hommio_read_dtc_collection_picker`，保存沿用 `hommio_choose_dtc_collection`。设置的实时发现和快照使用 `hommio_for_you_selectable_collections` 验证当前绑定、有效 DTC 成员及测试标题。已有集合启用后，若绑定或成员失效，实卡与预览用空商品栏。历史规则的持久化表仍支持既有内部消费者。新表 `hommio_dtc_collection_exclusion` 以 `customer_id, shop_domain, collection_id` 为主键，RLS 启用，service_role 只读，用于持久排除当前品牌指定店铺的集合。写入仅在授权的数据维护操作中执行。VOLTERRA 排除 Home page 与 Kitchen & Desk Magnets (Mock) 两个 GID。

### 2026-12-09 · 美东业务日

排期、事件和同步时间戳继续表示实际时刻。现有日期字段如 `scheduled_on` 和 `synced_on` 保留已写入的日期。新业务日、积分日／月周期及受众开卡时段按 `America/New_York` 计算。夏令时跨日取下一个当地午夜，可为 23 或 25 小时。迁移保留相关函数签名及权限。

2026-12-09 · D07 问卷无结束日期。`hommio_survey.ends_at` 为 NULL 表示无截止时间，已发布问卷仍须有 `starts_at`。迁移 `20261209044919_hommio_survey_open_end.sql` 更新原发布、受众及答题函数，兼容历史有截止日期的问卷。Hommio 和 Toki Earn、Campaign 答题、消费者预览和本期结果均按此口径。Banner 自身的投放日期继续限制活动内答题。

2026-12-09 · Analytics Rewards。DTC 完整报表通过 `hommio_toki_program` 确定积分来源；Toki 店铺读取 `hommio_integration.toki_shop_domain`，按同品牌、同店、报告时段和 `state=confirmed` 查询 `hommio_toki_activity_event.occurred_at` 及 `hommio_toki_activity_rule.rule_key`。问卷规则汇总为 Complete survey。积分总额等待 Toki 账本，运营报表不读取顾客或回执内容。Hommio 的积分仍取消费端确认的 `points_awarded`。没有结构变更。

2026-12-09 · Toki 实发积分。`20261209155602_hommio_toki_confirmed_reward_amount.sql` 将供应商确认的实发分值保存到 `hommio_toki_activity_event.reward_amount`。四参数结算 RPC 保留供旧部署使用；新结算在原租约和回执校验下同时保存金额。历史回查仅领取已有确认回执且金额为空的记录，以只读方式核对同店、活动、顾客及原事件，留在 confirmed 状态。Analytics 只有在期间内确认回执均有金额时才展示合计。

### 2026-12-14 · F14 AI Banner（F04-A / B）

品牌在 Banner 列表点击 Discard 时，现有推荐行的 `result.discardedAt` 记录首次忽略时间。此标记从推荐区移除关联 Banner，草稿内容和 `state` 保留，继续使用原有采用与发布校验。重试同一操作复用首次忽略时间。

迁移 20261214000100_hommio_banner_ai.sql。hommio_banner_ai 按 customer_id 和 channel 隔离，RLS 关闭客户端直读写，服务角色处理。id 是幂等请求键，亦是 hommio_campaign.creation_key。opportunity 对确认节点目标、上线时间、人群和排序后的商品取摘要，品牌渠道内唯一。brief 保存目标、素材偏好、商品候选、人群和时间，phase、step、result、problem 保存生成状态、步骤、候选结果和异常。version 为并发交换令牌，due_at 表示领取时间、执行租约到期或再次提醒时间。created_at、recommended_at、sent_at、opened_at、valid_until 分别为请求、推荐、站内通知、首次查看和有效截止。state 独立记录推荐处理。campaign_id 一对一关联正式活动，删除活动级联移除记录。站内通知从同一行读取，sent_at 不代表送达或已读。

读取 hommio_product 当前渠道在售目录和 hommio_campaign.sn_groups 既有条件，重建新组 ID 与名称，保留筛选和排除，替换目的地。hommio_sn_preview 估算磁贴数，图片沿用 hommio_campaign_banner_asset。调用 hommio_change_sn_campaign 的 draft 动作，draft_payload.ai 保存来源、请求 ID、目标、候选、文案和字段修改标记。发布前按修订号及触发器检查采用和有效期；正式内容走原 F14，无独立 AI 发布接口。

AI 草稿在模型调用前用 creation_key 预留，result.reserved 保存首次 draft 的 id 和 revision，结果回写仍需该版本。如断线，按原记录检查，禁止覆盖新版。初始 draft_payload.ai.generating 标明尚未完成。draft_payload.banner.includeDefault 和正式 hommio_content_block 的 hero payload.includeDefault 随原有 SN 投放返回，代表启用 AI 组合规则。少于五张时在末尾追加一次品牌默认图，商品描述保留已审核文案。

### 2026-12-18 · F09 / F10 · DTC 券同步与 Toki 绑定

侧栏使用的 integration-status、Points 和 Coupons 在同次读取中按当前 customer_id、provider = toki 检查 `hommio_integration.status` 与 `secret_ref`。ready 且有非空引用时保留绑定，即使 `toki_reauthorization_required` 为真。引用解除后允许从 Coupons 进入 Shopify 券目录同步。接口只返回状态，授权引用留在服务端。保留 ready 的记录仍按 20261208031706 的触发器限制新领，`hommio_points_provider` 与历史 `fc_coupon_assignment` 不变。同步和选择导入沿用原目录读写；没有新增表、字段或迁移。

### 2026-12-18 · F09 / F10 · 主动断开 Toki 后恢复 Hommio

`20261218050017_hommio_disconnect_toki.sql` 取代上条中主动解绑后继续锁定来源的处理。仅服务端调用 `hommio_disconnect_toki(p_customer)`。管理员身份与品牌由 /api/admin/connections 确认，显式操作通过私有函数和与绑定、发券共用的品牌锁完成。保留缺凭据、临时异常及待续期不自动换来源的保护。

- 在同一事务中将该品牌 `hommio_points_provider.provider` 恢复为 hommio。集成触发器 `hommio_program_integration` 改用 `hommio_guard_toki_binding`，仅在来源已切回时允许 ready → missing_secret 并清空引用，保留同店校验及绑定时选用 Toki。原有账本、规则和门槛触发器不变。
- `hommio_integration` 刷新 checked_at，清空 secret_ref、toki_memberships_synced_at、toki_redemption_url，重置 toki_reauthorization_required。保留店铺标识以防错店重连。`hommio_toki_oauth` 取消待处理授权、结果和刷新租约，清除相应本地授权凭据。旧回调不能激活。无活动绑定时重复调用不改数据。
- 恢复读取 `hommio_point_ledger`、已发布任务、可用且达到条件的 Shopify 券。未配置券仍需发布首个门槛。保留 Toki 历史、Hommio 余额及已领券，无换算、补发或批量启用。

2026-12-18 · F09 兑换规则列表。Points 直达或切入兑换页签均用 scope=redemption。按当前品牌 hommio_integration 中 Toki 的 ready 状态识别仍由 Toki 管理的积分来源，缺少凭据时也保留锁定。Hommio 自管沿用 hommio_coupon.status、starts_at、ends_at、claim_limit、enabled 和 hommio_coupon_unlock 的 points/everyone 规则限定列表。新导入且未设门槛的有效券允许首次配置。沿用原发布事务和消费者库存校验，未改表结构或发券限制。

2026-12-18 · S06 DTC 商家指引。可编辑的 Shopify 券目录在展示后按需读现有 /api/admin/coupons/inventory。按当前品牌和渠道关联 hommio_coupon 与 fc_coupon_campaign，按发放方式统计 fc_coupon_code 中可分配、未过期的券码。仅明确返回 0 的有效券提示缺码。没有读到数量时不推断缺码，展示用的折扣码不计作库存。待配置数量与上文 F09 共用范围。指引仅在页面呈现，不写业务表或增加迁移。

2026-12-18 · D07／F09 问卷奖励行内设置。hommio_survey_reward_state 允许 Active 状态的未答问卷与其他原可编辑状态一起保存。仍检查 hommio_survey_response 和 hommio_campaign_survey_completion。hommio_save_points_survey_rewards 按品牌锁、行锁和修订保存 hommio_survey.points、max_points，前端空分值写 NULL、清除上限，未填上限写 NULL。状态、排期、提交及历史账本不受影响，沿用 Toki 同步触发器。迁移 20261218054803_hommio_edit_unanswered_active_survey_rewards.sql。

2026-12-18 · F09 / S06 优惠券发放提示。登录品牌的 /api/admin/coupons/inventory 由 hommio_coupon.campaign_id 关联同品牌 fc_coupon_campaign 的 distribution_mode、status、starts_at、ends_at，分页只取 fc_coupon_code 的 campaign_id、usage_mode、status、expires_at。counts 仍表示可分配券码数。issues 按 hommio_coupon.id 返回已核实的发放障碍，区分未关联、发放未开启、无记录、已过期、已使用或分配、停用、模式不符及混合不可用。非空池且有正数 claim_limit 时仅统计对应 fc_coupon_assignment 中 assignment_reason 为 hommio_points_unlock 的记录，达到上限时显示限制。读取不完整不报库存为零。不返回原始券码、顾客或分配记录，不新增写入或迁移。

2026-12-18 · F09 券码入库。迁移 20261218060944_hommio_shopify_coupon_inventory。服务端的 hommio_import_shopify_coupons 为明确选择的新折扣插入未启用的 hommio_coupon，并在同一事务调用 hommio_refresh_shopify_coupons。刷新按品牌、渠道、券 ID、Shopify 折扣 ID 及 campaign_id 对齐 hommio_coupon、hommio_shopify_coupon_display、fc_coupon_campaign。只有完整的真实券码响应才更新 fc_coupon_campaign.shopify_usage_limit、once_per_customer、distribution_mode 以及 fc_coupon_code 的 code、shopify_discount_node_id、shopify_redeem_code_id、usage_mode、status、expires_at 和新增的可空 shopify_sync_block。该字段仅在 Shopify 自动停发时记录 removed（当前码清单缺失）或 spent（已达上限或单次码已使用），使后续恢复可与手动停用区分。共享码的发放上限独立统计 fc_coupon_assignment 全部发放，积分领取上限仍只计 hommio_points_unlock。已发放、核销和积分记录不在写入范围。SQL 调用仍限 service_role。旧客户端不含 inventory 时只刷新展示和状态。
### 2026-12-16 · Shopify 新店工作区和商品来源

生产启用 `SHOPIFY_PUBLIC_INSTALL_WORKSPACES=1` 后，预设映射之外的 Shopify 发起安装经签名、同浏览器回调及只读授权验证。店铺未绑定且商家确认建立独立工作区时，服务端按应用编号和 Shopify Shop GID 派生专属内部标识，将应用、店铺域名和 GID 保存到 Supabase Auth 受管 `app_metadata.hommio_shopify`。沿用 `customer.auth_user_id` 关联该身份，保存 DTC 品牌的 `nickname/status/product_line`。已有普通账号不能通过店铺联系人邮箱取得工作区。复访核对受管身份和新授权的 Shop GID。原有人工账号继续登录确认。

`customer_shopify_config` 和 Vault 沿用上文的归属和条件写入。撤销后应用编号、Shop GID 均为空的同店重连按旧空值校验。首次绑定或重连后按当前品牌与店铺启动商品同步。后台 Products 对照本品牌有效 `shop_domain` 与 `hommio_product.quikr_source`，已知外店来源和已撤销店铺的 Shopify 行从列表中剔除，同店归档商品仍可见。保留数据库历史记录。

**2026-12-17 · Intelligence 候选与现有清单的边界。** 正式购物清单继续以 `hommio_list_item` 持有当前条目，`hommio_list_operation` 持有已提交操作，`hommio_dimension_value` 的 `shopping_ingredient` 保存待购名称集合。候选 `hi.list_delta` 提供逐项历史，`hi.feature` 提供可解释的卡级待购条数。本轮只更新文档候选，公共表和现有业务合同沿用现行迁移。[同卡双设备的逐步写表、读回及验收](intelligence/2026-12-17/shared-list-acceptance.md)。

**2026-12-17 · 手填收件。** 文档候选 `hi.receipt` 增补手填来源，`hi.list_delta` 对该来源只接受有真实操作号的 add/edit。原件以提交号追溯，品牌计数只用生效变化。现有公共购物操作的请求绑定信息仍是后续适配需求。[回执与兼容条件](intelligence/2026-12-17/list-submission.md)。

**2026-12-17 · 清单事务设计与实库核对。** 现库卡解析、清单读取、单项和批次写入函数体已与迁移比对；现有批次父记录只保存 expected/changes，受控新版的请求绑定与子号映射属 P0-A 适配。目标库尚无 `hi`。[事务定案、目录及验收](intelligence/2026-12-17/list-server-transaction.md)。

**2026-12-17 · 清单取证。** 已记录现库角色目录。候选 V2 父 JSON 明确记录指纹版本、范围和真实子项序号，私有服务终态固定 result。品牌统计发布前核对应捕获的公共子操作，原业务库表未改。[字段与验收查询](intelligence/2026-12-17/list-drill.md)。

- 2026-12-17 · H02-S 的 sync_batch、membership_batch、membership、member_change 与来源活动引用沿用候选物理设计。以批次证明和个人证据区分缺席、否定与未知，现有成员缓存保留原用途。 [小陈的受众判定与证据](intelligence/2026-12-17/campaign-audience-eligibility.md)。

- 2026-12-17 · H02-S 物理设计差额。external_campaign_version 需将 source_archived 与 source_state 独立记录；候选 content_publication 将批准时的来源活动、受众、消息与本地 object_revision 绑定。收紧和曾归档可从该基线后的来源历史重建。两项为待整合候选，公共业务表与目标库未变。[来源改版、审批与停显验收](intelligence/2026-12-17/campaign-banner-revisions.md)

- 2026-12-17 · H02-S 已合入 hi.external_campaign_version.source_archived 与 hi.content_publication。本站市场、来源店、三个来源版本以及公共活动/本地快照通过复合外键关联；目标库缺活动三列唯一键，候选公共前置已补。实库结构未改。 [候选物理 SQL 与两种提交顺序](intelligence/2026-12-17/publication-race.md)

- 2026-12-17 · H02-S 候选 sync_batch 的任务代次及完整进度读取按连接、流和固定过滤范围隔离。完整点查可没有水位，源证据与全批覆盖分别采用。[水位、迟到与过期](intelligence/2026-12-17/klaviyo-sync-progress.md)

- 2026-12-17 · H02-S 点击以 hi.receipt / receipt_use / fact 留证；hi.delivery 的稳定账号幂等、审批映射、逐尝试历史、受理时间和独立查证时间列入 P1 候选物理差额，55 表候选稿未变。 [小陈点击的入库、回传与证据](intelligence/2026-12-17/klaviyo-banner-click.md)

- 2026-12-17　H02a/G/S 候选补充。既有 55 张 hi 基表另有 P1 映射、投递与尝试三表；商品来源单列无法限制范围类型，补[后置店类型复合外键](intelligence/2026-12-17/candidate-product-scope-post.sql)。子分区按批准月份预建。[逐表权限及恢复](intelligence/2026-12-17/exit-object-matrix.csv) · [退出评审](intelligence/2026-12-17/phase0-exit.md)。上述候选尚未安装。

- 2026-12-17　H02-G/T 本机 PostgreSQL 17.6 与 vector 0.8.0 已运行。40 项实库检查通过，真实旧清单 RPC 已覆盖。REST 冲突超时，专用 API 已停止；完整 Supabase 行为仍待验证。[设计总册](intelligence/2026-12-17/schema-handbook.md) · [本机验收](intelligence/2026-12-17/local-parity.md)。

- 2026-12-17　本机购物逐项与批次函数采用 PT409 表示永久业务冲突。表字段及索引未变。购物条目与操作流水按真实提交增加；受众快照按卡去重，五次已提交行为对应 5 父、5 子。 [购物冲突与品牌读回](intelligence/2026-12-17/local-list-readback.md)。

## 2026-12-17 · 本机登记卡的 Quikr 轮次

H02-T 在原 public.hommio_event.properties 中增加本机隔离合同，沿用 id 主键和服务端核定的 customer_id、channel、sn。新增的 quikr_turn_input 和 quikr_turn_reply 记录客户端事实。服务端实际处理时给原 quikr_search 增加 turn_id 和 intent_trace，quikr_open 支持 turn_id。读取时先限定品牌、渠道、卡与窗口，再关联 turn_id。旧事件继续用原字段解释。客户端来源、模型来源及规则版本不能相互替代。这一轮无数据库迁移。[字段、更新时机与用途](intelligence/2026-12-17/quikr-trial-intent.md#负责人追加授权后的本机实现)

- 2026-12-17　P0-A H06a 同一香草商品双位置采集已在本机实现和验收。10 个真实动作 ID 与库逐一相符，同 ID 重投无重复。源表可复算卡群；品牌页面已读回汇总，动态成员、可靠离线重送和生产部署仍待实施。 public.hommio_event 复用 id、customer_id、sn、channel、name、occurred_at、properties。位置写入 placement、view_id、position、content_version；购物车写入 cart_id、variant_id、sequence、quantity_before/after。[合同与验收](intelligence/2026-12-17/p0a-commerce.md)

- H06a 本机。购物车链接实际触发后提交 checkout_started，public.hommio_event 使用事件 ID、卡 SN 及 properties.entry、line_count、unit_count。付款归因复用签名通知和 hommio_purchase_intent（仅满足积分条件的订单）。嵌入式测试已验，持久隔离库待对账。Quikr 原件按品牌保留，外部同步与身份匹配按无联系方式边界实施。[验收与证据](intelligence/2026-12-17/checkout-payment.md)

- P0-A 2026-12-18 本地。月报以 public.hommio_event 的 customer_id、channel、occurred_at、sn、name 和 properties.source/entry 核对结账发起。fc_coupon_assignment 的共享券分配只按品牌、券码、店内 Customer ID 查唯一结果；fc_coupon_redemption 新的订单核销请求省略 customer_email 与 raw_order。既有列保留。[工程实证](intelligence/2026-12-17/p0a-production-parity.md)

- 2026-12-18 P0-A H04。两浏览器同卡勾选、反选、删除已对账，序号 22–24，Vanilla 匹配 1 张卡，付款及已关联订单数均为 0。首批 12 个已有条目（11 项待购）与后续真实操作分开；预留 25–36 后双端可继续改，完成基线无重复。特征发布及生产仍待验。 [业务与验收证据](intelligence/2026-12-17/p0a-list-batch.md)

- H04 本机冷萃五步的业务条数为 1、2、1、0、1，品牌目录有冷萃后受众实读为 1、1、1、0、1 张卡。序号 81–86 由用途与增量独立复算；勾选、反选和删除的规范子事件另已逐号验收。 [双设备、品牌目录与回放](intelligence/2026-12-17/p0a-list-batch.md#冷萃五步与品牌目录)

- H07 已在本机落下首条卡级历史特征 open_item_count=11，关联 1 份完整清单及 12 份条目依据；重复计算、空清单、过期条目、撤权与跨品牌均经验收。当前值及品牌画像入口待验。 [计算与独立读回](intelligence/2026-12-17/p0a-list-batch.md#首条卡级历史特征)

- P0-A H07 本机工程卡待购总数已自动发布。真实提交从 15 到 16，序号 89，未追平及来源缺失返回未知，独立授权管理员能在 Analytics 按卡读到来源与时间。仍待商品级映射、其他画像与规模恢复验收。 [当前值、故障与品牌实读](intelligence/2026-12-17/p0a-card-evidence.md)

- H05 两件工程商品已绑定已知测试店并生成首个画像修订，消费者与品牌目录实读名称和标价一致。旧唯一键仍限制同品牌跨店同号；投影前可硬删的独立商品，投影后实得 23503。生产放行前待解决，库存、币种、人工复核与规格仍待验。 [两端读回与删除影响](intelligence/2026-12-17/p0a-product-observation.md)

- H05 本机修复商品硬删除。原品牌目录 1→0→1，卡详情 200→404→200，同 UUID 与外部号重建生成新对象；旧规格历史保留。八张关联表空库恢复并通过回归。还原库内四列键可隔离两店同号，旧三列写法实得 42P10。活动试卡库未切换多店唯一键。 [本机现行设计与证据](intelligence/2026-12-17/p0a-product-lifecycle.md)

- H05 候选日更以已锁定店铺绑定、hi.scope 和 hommio_product.source_scope_id 限定商品读写、同步计数和缺席归档；旧单店兼容路径及换店处理已在恢复库验证。活动试卡库现行唯一键仍为品牌、渠道、外部商品号。[范围与结果](intelligence/2026-12-17/p0a-shopify-stores.md)

- H05 本机手动商品导入。hommio_import_shopify_catalog 校验并锁定 customer_shopify_config.updated_at，通过 hi.scope 确认 hommio_product.source_scope_id，并在同一事务刷新 hommio_product_list 与 hommio_product_list_item。服务角色可调用，试卡库旧三列约束仍在。[真实 HTTP 与还原库双店验收](intelligence/2026-12-17/p0a-shopify-manual.md)

- H05 已安装本地候选。hommio_dtc_catalog_editor 读取绑定及行版本，hommio_edit_dtc_catalog_product 同事务编辑并刷新精选；原 hommio_save_amazon_catalog 继续核验卖家账号、市场与快照时间，以店铺范围和原商品外部号保存与归档。[实体关系与实证](intelligence/2026-12-17/p0a-catalog-edit-and-amazon.md)

- H06a 本机 commerce.catalog 复用 hi.route；hommio_card_catalog_products 按登记卡核对店与商品，hommio_record_card_catalog_event 在确认来源时向 public.hommio_event 写入 properties.store 及 external_product_id。当前或历史路由不能明确归属时按规则停止商品交付。[依据、兼容与重试](intelligence/2026-12-17/p0a-card-commerce-store.md)

### P0-A 共享卡商品行为（隔离库）

H06a/H06-H/H07 本机共享卡商品动作已从正常页面验到品牌后台。香草 10 笔、可可曝光 2 笔，共 12 个收据、24 条用途及 12 条分析事实。旧卡缺适用依据显示未知。 [本机验收](intelligence/2026-12-17/p0a-commerce-purpose.md) 原事件通过登记卡路由和来源定义核实店铺。hi.receipt 按源动作收件，hi.receipt_use 逐用途留证，hi.fact 引用动作时可知的 hi.object_revision。hi.usable_commerce_fact 随读随核许可。品牌通过受限的 hommio_commerce_evidence_by_sn 读取共享卡过去 720 小时的正次数。工程卡、后台函数及合成依据仅在本机装入。

- 2026-12-18 H06a 两笔独立演示订单经 4180 验签与隔离库入账。品牌实读已付款 1、全额退款 1，重投新增 0；撤权返回未知，未关联购买积分或试卡。 hi.connection、hi.capability 和 hi.definition 控制订单级收件；hi.receipt、hi.fact 分别保留获知时间和最小化的来源快照。个人用途、金额、跨期和恢复待验。[两单端到端与回归](intelligence/2026-12-17/p0a-order-report.md)

- 2026-12-18 H03b/H06-H/H07 同店两笔订单中，已核验的工程画像只读到已付款 1 笔，访客退款留在店铺报表。连续续期、断档、撤权、重复归属、访客更正和旧状态回退已在本机复验。 品牌订单接口支持可选 subjectRef，使用店铺与个人分开的用途依据和原始订单版本，按需读取。 [逐项验收](intelligence/2026-12-17/p0a-person-orders.md)

- 2026-12-18 H06a/H09 本机演示订单 74001709 总额 USD 35.50，成功退款 USD 7.25，退款行 5092 对应商品 90172 数量 1。订单域 11 表恢复及四组回归通过。 hi.shop_order_amount 按收据增加金额依据和获知时间，按币种及成功交易计数。品牌订单 GET 支持 orderRef，指定 subjectRef 时另核个人用途。全系统恢复与生产仍待验。 [逐项证据](intelligence/2026-12-17/p0a-order-amounts.md)

- P0-A 本机清单商品需求。`hi.list_product_label` 以品牌、渠道、店、商品修订、含义、名称摘要和审核版本定位；多条别名可并存。`hi.list_label_review` 选最新审核，`public.hommio_list_product_demand` 只计当前唯一店路由及已获准完整清单。 [字段、外键、索引与权限](intelligence/2026-12-17/p0a-list-product.sql) · [证据](intelligence/2026-12-17/p0a-list-product.md)

- 2026-12-18 H05/H06-H/H07 清单商品审核历史已按真实时间边界核验。工程卡三条试验条目在 11 个时点重算通过，序号 91 有原动作、没有单独发布的画像。重复并发批准只留一个有效版本，含并发试验在内的 10 行审核历史已恢复。其他拼写与多商品竞争的通用历史读回待验。 内部读取函数 hi.list_label_reviews_at 以店、可用与审核时间核对当时可知的最近版本。 [验收](intelligence/2026-12-17/p0a-list-product.md)

- 2026-12-18 H05/H06-H/H07 卡级商品历史已在本机按 9 次品牌页面读回验证。清单 96 的 18 条旧待购缺名称摘要；新基线 116、真实动作 117–118 可区分大小写／空格、同名歧义与撤下。撤权、旧预留和预留后改名通过回滚测试；五种桌面配置历史查询 46–47 ms。 字段 hi.list_delta.after_label_key_v1；品牌 GET list-demand 的 cardSn 与 asOf 成对传入。 [本机证据](intelligence/2026-12-17/p0a-list-name-history.md)

- 2026-12-18 H03a 本机 3 张可比登记卡的单卡与批量活跃时段全部不同。统一按美东分时后回滚对照差异为 0，16 个边界通过。130 条旧口径合格开卡均缺环境标识，其中演示品牌 109 条。限定对照已验，正式来源、去重及分母仍待验。 [本机影响](intelligence/2026-12-17/p0a-open-period.md)

- 2026-12-18 H03a 普通登记卡开卡，本机两次真实打开、2 张来源收据、4 项用途、1 张夜间卡。重投及客户端自报正式均未加数；旧来源、零分母、收据写入失败、撤权及正式模式回滚通过。原 Banner 夜间 2 张与获准演示夜间 1 张已对账。 复用 public.hommio_event、hi.receipt、hi.receipt_use 与既有授权／路由；本机品牌 GET evidence 的 view=opens 支持按卡或汇总。 [逐项验收](intelligence/2026-12-17/p0a-open-origin.md)

- 2026-12-18 H03a/H06b 本机同张工程卡从搜索和菜单分别打开券包，再从目录打开香草商品。五条事件逐 ID 对账；只有直接打开已返回结果计入搜索跳转。品牌本月演示读数 3/6，五种桌面设置冷开 151–413 ms、切换 79–96 ms。 复用 public.hommio_event.properties；quikr_open.entry 区分 search_result、shortcut、expanded_catalog、unlinked_result；直接结果带 search_id，展开商品只带 parent_search_id，两者互斥。旧无 entry 记录保留。 [本机逐笔证据](intelligence/2026-12-17/p0a-quikr-jump.md)

- 2026-12-18 H06b 普通 DTC 积分问卷。新工程卡实答 Vanilla 获 4 分，品牌提交卡数 2→3，答卷与当时两个选项逐事件核对。改题、重投、题版表被锁及两表空库恢复已验。 新增候选 hi.survey_form_version（品牌题版）、hi.survey_submission_form（完成事件到题版）；复用原答卷、完成事件、积分事务。生产未部署。 [实证](intelligence/2026-12-17/p0a-survey-form.md)

- 2026-12-18 H06b 普通 DTC 问卷已在本机从卡级答卷验到审核声明。逐 ID 验证 1 份来源、2 项用途；品牌页面五个时点读回未知→vanilla→未知→vanilla_flavor→vanilla_flavor。另一品牌 404，登出 401，撤权后历史隐藏。六表空库恢复通过。 新增候选 hi.survey_answer_source；沿 hi.receipt/use、hi.question_map（保留修订与审核人）、hi.job/run、hi.evidence、hi.survey_proof 关联。旧映射唯一键在本机替换为当前版本唯一。原答卷、事件和积分结构保留。 [本机验收](intelligence/2026-12-17/p0a-survey-declarations.md)

- 2026-12-19 H06b 工程卡实际提交两种口味和 4/5，一次获 2 积分，1 个事件、1 份收据、2 道答复。品牌页面先读到部分审核的可可，再读到同题的香草和可可；评分保留整数及量程。13 项授权续期与历史边界回归通过。 hi.survey_choice_inputs 合并问卷题型验证，hi.evidence.value_json 对评分存整数，hi.survey_proof 保留每个获准选项。hi.survey_analysis_permission 对收据原授权逐版核对当前使用资格。 [逐笔验收](intelligence/2026-12-17/p0a-survey-typed-renewal.md)

- 2026-12-19 H06b 社区收藏在两设备同卡实测。收藏和取消各 1 笔事件，两份收据各含服务及分析用途。品牌实读曾收藏 1 张、当前收藏 0 张、收藏后取消 1 张；迟到重投保持取消，原关系 0 行。 public.hommio_community_save 是当前关系；hi.community_save_operation 是隔离操作台账；真实翻转写 public.hommio_event、hi.receipt 和 hi.receipt_use。当前状态与已核验最后动作不符时返回未知。 [实证](intelligence/2026-12-17/p0a-community-save.md)

- 2026-12-19 H06b 普通食谱目录和积分沿用原表。隔离工程卡的两个阅读事件进入 hommio_event；hi.receipt 按 store、environment、source_kind、view_id、revision 去重，通过 origin_action_ref 对账，hi.receipt_use 保存获准用途。品牌按卡和授权连续区间读取。没有新增业务表。 [食谱逐事件及授权证据](intelligence/2026-12-17/p0a-recipe-read.md)

- 2026-12-19 工程候选 hi.list_delta.recipe_additions_v1 为可空 JSONB，依原收据、用途和变化授权读回。按批次保留新加入的来源食谱、已识别食材、份数与明确用量。旧行 NULL。public.hommio_list_item 与 public.hommio_list_operation 保留原表定义。 [食材来源实证](intelligence/2026-12-17/p0a-recipe-list.md)


### 2026-12-19　同卡清单与食谱的用途依据

本机候选 hi.permission 增加可空 JSONB source_bases，旧单来源保留原政策，source-set-v1 用来源政策键对应每一用途的依据 UUID；按历史时点及连续性校验。该字段仅在隔离环境安装，公开接口不变。 [工程记录与证据](intelligence/2026-12-17/p0a-purpose-set.md)


2026-12-19 H07 本机 H07 候选保留 hi.feature 的发布授权。hi.evidence、hi.list_delta 和 hi.receipt_use 的来源授权按其实际版本校验，读回逐条检查连续性，历史按发布可见时点。清单快照不能覆盖食材明细的最后一次消费者操作。 [验收记录](intelligence/2026-12-17/p0a-list-renewal.md)

2026-12-19 H07 hi.definition 的 household_stock 属性以 schema_spec.objectId 限定同店商品，复用 hi.question_map、hi.survey_answer_source、hi.evidence、hi.survey_proof。hommio_survey_declarations_by_sn 增加 stock 数组，核对最新正式提交及其证据，最多 336 小时，相互矛盾的映射保留未知。 [验收与证据](intelligence/2026-12-17/p0a-demand-states.md)

2026-12-19 H07 复用 hi.subject 的 session 行、hi.receipt.session_id、hi.receipt_use、hi.utterance_source、hi.definition、hi.job、hi.run 和 hi.interpretation。来源主体为卡，解释的业务单位为会话，由收件外键约束。一次操作一份收件，每用途独立依据。当下有效期与历史收件保留期分开。 [工程实证](intelligence/2026-12-17/p0a-quikr-session.md)

### 2026-12-19 · P0-A H08 隔离库的语义检索对照

|物理对象|当前调用与数据责任|
|---|---|
|`hi.document`|一店、一对象修订、一语言和片段的一份审核文本，外键指向 `hi.object_revision`。保存生成规则、审核人、生效和失效时间、文本摘要及关键词。此次审核四个英文标题及一个食谱步骤。|
|`hi.edge`、`hi.shadow_guidance`|审核某一版商品与某一版内容的明确关系，保留批准、来源、版本、到期和撤回。当前工程店没有把香草食谱确认为该商品的使用说明。|
|`hi.shadow_product_document`、`hi.shadow_editorial_source`、`hi.shadow_document`|取数时复查活跃店、商品目录修订、品牌食谱发布渠道／内容摘要、分类修订及审核有效期。跨店展示和可售库存还需要各自的事实。|
|`hi.model`|每店的离线模型登记，含提供方、系统及模型版本、编码规则、维数、距离、探针摘要和启停。探针摘要仅用于检出已知输出变化。|
|`hi.embedding`、`hi.shadow_embedding`|永久输入仅为审核过的公共语料，按文档、内容摘要、模型复用；存储维数必须和模型一致。读取重新连接有效来源。当前工程模型使用 300 维。|
|`hi.shadow_need_snapshot`、`hi.record_shadow_retrieval`、`hi.retrieval`|独立本机 worker 只读取当前会话获准且未解决的解释、实体及候选。落库时重验收件、模型、语料摘要和候选对象。唯一键为店铺范围、解释 ID、模型、策略和快照。保存对象排名、候选数、耗时和有效期。需求向量仅驻留在该次计算的内存中。|

以上对象仅供隔离工程任务使用，业务角色没有直接读写授权。检索没有接入 For You、Quikr 消费者排序或购买资格判断。暂停本机 worker 即可停止生成结果；审核失效或模型退役后，当前有效语料视图自动隐藏有关记录。参见[实现与实证](intelligence/2026-12-17/p0a-h08-report.md)。

2026-12-19 H06b 在同一工程卡会话先键入再购再提交原音，经私有文件确认后，品牌读到两轮、当前需求未知；待确认文件不计正式提交。重试、他设备、未转写及旧收据已逐笔核对。 新录音在同一 hi.receipt 上关联 session_id、archive 和 analysis 各自的 hi.receipt_use；本机私有 Storage 确认才写 hommio_event.quikr_voice_submitted，properties.transcription_state 记录 unavailable。档案、会话与音频解读分开核验。 [录音及会话证据](intelligence/2026-12-17/p0a-quikr-audio-session.md)

2026-12-19 H06b/H09 单份原音二进制独立恢复完成。空卷有索引时授权下载 500；恢复原版本文件及两个存储属性后返回 200，9,703 字节逐字节相同，可解码；匿名读取 400。原实例保留。 [实证](intelligence/2026-12-17/p0a-audio-file-restore.md)

2026-12-19 · H05/H06b/R1/B-RULE/B-CHANGE/B-INSIGHT 本机功能。原音复用 hi.receipt、utterance_source、receipt_use，单轮独立转写写 hi.job、run、utterance_transcript。按店卡群写 hi.card_group_version 与 hi.card_group_observation，读取有效清单和购物来源。商品画像读 hi.variant、attribute、offer。旧受众模板补齐。各入口、隔离实证与缺口见[本机功能评审](intelligence/2026-12-17/functional-review.md)。

### P0-A 统一画像及注册卡试点增量

安装顺序与相对路径固定于 [install.psql](../supabase/intelligence/p0a-v1/install.psql)。本增量复用现成基础表。hi.control、scope、route、subject 解析店、卡与开关；hi.permission 和 definition 约束授权来源及事件版本。hommio_p0a_observe 把动作 UUID、发生时间、visit、对象引用、operation、placement、quantity、turn、branch 和 intent 等允许字段写入 hi.receipt、receipt_use、fact。hi.p0a_readable_action 重核连续分析依据。hommio_p0a_original 另按 archive 写入加密原文或经核验的私有音频引用。hommio_first_profile 聚合滚动 720 小时行为并按时间与事件 ID 翻页；共享卡归人需要 receipt_attribution、binding、证明收据及个人用途，单个 Shopify 登录不能认领此前所有历史。商品复用规格、属性与报价合同。[P0-A 首版试用与逐项实证](intelligence/2026-12-19/p0a-first-release.md)。

2026-12-20 P0-A 本机。沿用 hi.receipt、receipt_use、utterance_source、utterance_transcript、definition、job、run、interpretation。hi.fact 的 handler 与 intentDetail 描述前台路径，interpretation.payload 才是 HOMMIO 针对这句话的判断。离线转写完成或复取后按独立分析依据派发；重复收件不重复发布。v1 解释继续保留。[Quikr 逐轮独立分析与实证](intelligence/2026-12-20/quikr-integration.md)

2026-12-20 · 首店包增加公共商品来源列和同品牌/渠道/店铺组合外键；每月 UTC 事实分区由 hi.ensure_first_store_partitions 维护。hi.receipt、receipt_use 和 fact 保存卡动作及用途，utterance_source 和 utterance_transcript 分别保存原件引用及最终转写，job/run/interpretation 保存独立分析。品牌画像再核店铺、卡代次、会话、用途、有效期，只显示最新一轮可服务的解释。卡群规则版本及变化写 hi.card_group_version 与 hi.card_group_observation。 [首店范围与验收](intelligence/2026-12-20/first-store-release.md)

2026-12-20 · 首店结构已安装至 fridgechannel / PG 17.6，hi 目录共有 59 张表（含分区）；公共关联键 3 项、商品来源外键及私有原音桶已核准。 [生产实证](intelligence/2026-12-20/first-store-release.md)

2026-12-20 · P0-A 普通动作沿用 hi.receipt、hi.receipt_use、hi.fact。候选采集函数仅向已启用卡返回按卡主体及绑定代次限定的 browserScope；浏览器随机标识、访问、商品列表横滑、赚券列表和单券可见、已保存食谱份数、购物车会话通过受限属性传递。线上仍执行上一版函数。 [首卡发布实证](intelligence/2026-12-20/first-store-release.md)

2026-12-20 10:45 UTC · P0-A 首卡增量。设计、开发、限定测试、生产部署已完成。首卡同浏览器刷新及第二浏览器共 3 个访问、2 个浏览器，商品栏横滑 1 次、赚券列表打开 1 次、两张券分别曝光。七个 ID 在生产品牌读取路径核准。其余卡范围与原件授权保持原设定。食谱及购物车实卡逐笔验收、品牌登录页待验。 [发布与证据](intelligence/2026-12-20/first-store-release.md)

P1-SYNC：首店 Klaviyo 个人属性及行为事件优先，Shopify 写标签待品牌决定。已核正规格、请求与实际授予分离：首店设置与安装入口追加 profiles:write / events:write，其他工作区保留三项读取。新增断言先失败，四文件 21 项本地测试及类型检查通过。未部署、未改生产 customer_klaviyo_config.scopes，真实重新授权和外部读回待验。[候选属性与阶段状态](intelligence/2026-12-17/klaviyo-campaign-content.md#首店-klaviyo-profile-属性评审)

### 首店 Klaviyo 来源 Banner（本地候选迁移）

`public.hommio_klaviyo_banner_source` 用本地 Campaign 主键标识 Banner，唯一约束覆盖品牌、DTC、店铺、Klaviyo 账号和外部活动。保存消息、变体、模板 ID、可显示文案和链接、双向受众条件以及试卡 SN。内部服务事务验证同店目录和登记卡，再调用既有草稿保存函数。重复导入读回第一次创建的 Banner。正式发布必须保留该来源受众及卡限制。

`public.hommio_klaviyo_banner_version` 为来源 Banner 的每次 hero 写入分配 UUID，记录活动和时间。可见曝光、点击沿现有 hi.receipt / hi.fact 记录，活动型来源 Banner 用 campaign 标记本地活动、ref 标记画面版本。品牌读取函数按本品牌、DTC、试卡、环境和版本汇总已获准读取且未撤回的事件。本站表无需消费者邮箱。见[候选迁移](../supabase/migrations/20261220144521_hommio_klaviyo_banner_pilot.sql)和[隔离验收](../tests/hommio/klaviyo-banner-pilot.sql)。

- 2026-12-21 · 模拟专库 hommio_simulation 的 sim.visit 保存 SN、设备、批次、私有访问凭证与两个起点；sim.action 保存请求关联、原始耗时、实际执行/收到/处理时间及尝试次数。sim.timeline 只在按店、卡与业务 ID 匹配 hommio_event、hommio_list_operation 或 hi.receipt 后给出来源。[专库 SQL](../deploy/simulation/store.sql)。

### 2026-12-21 · Klaviyo 通用来源和身份
迁移 20261221030124。hommio_klaviyo_banner_source.test_sn 可空。新来源按 customer_id、channel、shop_domain、account_id、source_campaign_id 去重，历史非空值和 requiredGroup 不动。按已绑定账户和店铺隔离，分群必须在当前有效目录内，发布仍须品牌确认。hommio_klaviyo_banner_version.id 关联 hi.p0a_readable_action.properties.ref，campaign 对应本地 Banner UUID，按环境、品牌及限卡规则分别去重统计 banner_visible 和 banner_click。
hommio_attest_klaviyo_pair 仅供可信服务核验同店登录、双 ID 证明及独立用途授权后调用。写 hi.scope、subject、connection、external_identity、permission。冲突拒绝，重复凭据不延长权限。hommio_verified_klaviyo_identity 先查当前会话、两方连接、身份和授权期限。hommio_save_verified_klaviyo_membership 再次核对依据并写 hommio_klaviyo_member_cache.identity_basis，旧 email_hash 允许为空且不能用来匹配。旧记录保留。未提供 ID 证据时回默认。三个入口只授权 service_role。

### 同库模拟访问（2026-12-21）

`public.hommio_card` 提供全局唯一 SN 及归属。物理库复用，模拟写入集中在非公开的 `sim_access`。单行 `control.enabled` 控制开关，切换时轮换 generation；`visit` 保留卡、品牌、设备、幂等请求号和双时间，`action` 按访次、动作号、来源名去重，`shopping` 按品牌和 SN 保存模拟清单，`timeline` 按访次关联动作。网关的专用凭据在 `gateway_access` 仅存摘要，服务运行时只取得公开项目密钥和模拟凭据。服务不持有生产 service-role 密钥。正式钱包、订单、积分及营销同步没有模拟写入路径。见[规格及证据](intelligence/household-year-simulation.md)。

### 2026-12-21 · Shopify 商品来源、个人关联及投放复核

- 20261221033304。服务端 hommio_apply_product_profiles 校验 Shopify 店与 hi.scope，将来源明确的 public.hommio_product.source_scope_id 关联到当前店，刷新 hi.object、hi.object_revision、hi.variant。hi.catalog_profile_cursor 主键为客户、渠道、范围和商品，observed_at 限制旧快照。hommio_product_profile 增加当前目录修订的 catalog。规格缺席仅在完整来源快照中撤下，市场报价仍取 hi.offer。
- 20261221033955。hommio_import_klaviyo_pairs 与原登录证明入口共用私有 hi.accept_klaviyo_pair。凭据落 hi.external_identity，身份落 hi.subject，用途 klaviyo_membership 落 hi.permission，显式新依据通过 supersedes 追加版本。无消费者写权限。
- 20261221034152。hi.catalog_worker 单行 last_seen，新旧领取函数共用 hi.claim_catalog_job 和 public.hommio_shopify_catalog_sync 的店铺租约。未启用画像店走原路径。
- 20261221034747。hi.banner_check 复合主键 banner、rev，按检查开始时刻 checked_at 拒绝旧响应。state 取 confirmed、changed、archived、unknown。hommio_check_banner_sources 读取待查发布，hommio_record_banner_check 按店及修订保存。hommio_sn_group_match 在现有账户和试卡约束内增加 hommio_banner_source_current。版本有效并且来源 15 分钟内确认才可投放。hi 新表均开启 RLS，服务角色通过限定 RPC 调用。[证据](intelligence/product-profile-and-identity.md)

### 2026-12-21 · 同卡双入口和分析口径

增量 `20261221035652_hommio_simulation_parity.sql`，只扩展现有库内的模拟区和受限网关。普通卡旧事件仍在 `public.hommio_event`，获准的观测仍从 `hi.p0a_readable_action` 按卡主体取得。普通访次不得从模拟设备码推断真实消费者。

- `sim_access.household` 主键为品牌 customer_id 与卡 sn，saved、surveys 和 tickets 存按对象 ID 索引的模拟状态，points 为非负整数。提交事务按家庭加行锁并留原回执。清单与版本继续用 shopping，食材来源带 selectedServings 及 amountKnown。操作写入时校验当前 generation、卡归属、访次，以及请求中的对象和允许字段。
- `sim_access.consumer_event` 为仅数据库运维可读的 security_invoker 视图。提供 mode、customer_id、sn、device_id、visit_id、id、name、occurred_at、received_at 和 properties。单次事件跨两通道使用相同 ID 时，按来源模式、品牌、SN、事件 ID 和名称取一行，优先保留观测。旧通道缺少的设备和接收时间保留空值。无关事件不得按时间近似合并。逐动作重放及原业务回执查 timeline，不能对 timeline 原始行直接求曝光或点击次数。
- 模拟操作的原始名包含 events. 或 observation. 前缀，业务时间为 visit.simulated_at 加经过毫秒数，client_executed_at 与 received_at 保留实际时间。模拟观测 browser 与 visit 由服务端覆盖。shopping.batch、community.save、recipe.read、survey.submit 和 coupon.claim 是独立业务回执，不会再作为一笔观测进入统一统计。模拟问卷和领取只影响模拟家庭。正常报表维持现有来源。

- 2026-12-21 · 增量 20261221041506 在 sim_access.record_action 内核对 Quikr 结果。候选直接打开按 search_id 验证 result_ids，展开目录按 parent_search_id 核对已返回的商品入口。只读同一开关代次、品牌、卡和设备的模拟搜索，使用已脱敏的查询字段，不向正式事件表查询或写入。拒绝伪造或不一致的结果来源。

### 2026-12-21 · H06b 按店登记和普通明细期限

- 迁移 20261221054905 对应 supabase/intelligence/p0a-v1/observations.sql。hi.control 的 registered_card / p0a / observe 新修订通过 limits 指定 environment=live、enrollment=registered_store_v1、action_days=365，无统一截止日。只有实际启用的店铺生效。只有一个明确的活跃店铺范围才可自动登记，多店歧义须先提供可靠映射。
- public.hommio_p0a_observe 验证登记、DTC、环境；首次检查或上报时私有 hi.p0a_register_card 原子建立 hi.subject(card)、hi.route(p0a.collect)、hi.permission(analysis / p0a-actions-analysis-v1)。basis_ref 引用店铺控制版本 ID，起点不早于启用及登记。已有主体、历史路由、拒绝、撤销不自动重建。原有效首卡保留主体并续接普通用途修订。无原件、外部同步或实名认证授权。
- 每条新明细由 hi.receipt、hi.receipt_use 和 hi.fact 组成，相同动作 ID 及内容去重。expires_at 为发生后 8,760 小时与更早权限到期的最小值。hi.p0a_readable_action 和品牌读取路径即时过滤。私有 hi.expire_store_actions 每 15 分钟清理最多 5,000 条符合该店配置的过期 hi.fact 明细，收件和用途凭证独立保留，不改已生成的旧期限。hi.ensure_first_store_partitions 每日检查本月与次月。详见[验证记录](intelligence/2026-12-21/registered-card-rollout.md)。

2026-12-21 · F14 Ended Banner。迁移 `hommio_edit_ended_banner` 仅解除 `hommio_change_campaign_config` 针对手动结束活动的 draft/publish 限制。到期的 published/paused 和手动 ended 均沿用原 ID 和 revision。保存草稿更新 draft_payload、revision、updated_at，不改已发布配置和状态。重新发布需通过原有时间、素材、渠道与受众校验，原子更新发布配置并清空草稿。ended 不允许直接 resume，不新增表或字段。
共享库版本 `20261221051750`。手动结束的记录仅允许显式提交 `editEnded: true` 的 draft / publish 进入原校验流程，调用方的控制字段在保存前移除，未携带标志仍返回 55000。
迁移 `20261221052012_hommio_ended_banner_existing_audience` 将显式编辑的 ended 记录纳入 `hommio_validate_banner_audience_names` 的历史组名核对。仅原组 ID 和原名称匹配时允许沿用，作用域仍为同品牌、渠道与活动。API 的 conflictingAudienceName 使用相同条件。

2026-12-21 · P1-OPS 活动选择器。GET /api/admin/campaigns/klaviyo 的候选名称和 updated_at 来自 Klaviyo campaign，主题来自 email variation 的 definition.details.subject，状态来自 message 的 definition.status。纳入和排除分别读 campaign-audience 的 included / excluded，调用现有 hommio_klaviyo_audience_catalog(p_customer) 按当前连接和店铺将 segment_id 映射为 name。未解析名称时显示 ID，缺失集合显示 Unknown，空集合显示 None。只读预览不写入来源表。选择后的 POST 仍独立核验原始数据。

### 2026-12-21 · H06b 模拟访次、登录与积分（本机候选，未发布）

[20261221082000_hommio_simulation_features.sql](../supabase/migrations/20261221082000_hommio_simulation_features.sql) 接在 041506 后。只在本机事务内执行并回滚。复用当前同店配置和登记关系，无普通消费者数据回填。

|对象|键及字段|读写、边界与时钟|
|---|---|---|
|sim_access.consumer_event|原有 mode、customer_id、sn、device_id、visit_id、id、name、occurred_at、received_at、properties，末列 simulation boolean|基于 mode 派生，模拟为 true，普通为 false。服务端决定来源，同一来源按店、卡、动作 ID 和名字去重，优先明细。普通旧事件可能无 received_at。分析必须显式选来源。|
|sim_access.login_attempt|state_hash text PK，browser_hash、verifier、shop_domain text，visit_id uuid FK → visit ON DELETE CASCADE，expires_at timestamptz|一次性 OAuth 请求，校验浏览器证明后原子消费。按真实时间 10 分钟有效，发起时清过期请求。|
|sim_access.login|token_hash text PK，customer_id bigint，sn、device_id、shop_domain、shopify_customer_id text，generation uuid，expires_at timestamptz|唯一 (customer_id,sn,device_id,generation)。同卡不同设备不继承登录。校验店铺、开关世代、真实 7 天有效期和浏览器凭证。注销只移除当前登录。用户 ID 不写进可见 Cookie。|
|sim_access.reward|PK (customer_id bigint,sn text,action_key text,event_id uuid)，subject text、earned_at timestamptz、points int > 0|按卡加行锁，按动作及业务对象去重。按店、卡、动作和时间索引，保留独立积分事实。删除日志不会自动撤销已确认积分。|
|sim_access.action / household|复用 visit_id、id、name、attributes、simulated_at、received_at 及家庭 points、tickets、surveys|新触发器 sim_settle 处理开卡、清单新增、食谱完成、登录，积分只进模拟家庭。问卷和领券沿用原子写入。read_state 增加 asOf，apply_action 核对到期及余额，防止食谱写回覆盖新积分。|
|public.hommio_sim_features(operation text,args jsonb)|returns jsonb，安全定义者，空搜索路径，执行仅 service_role 和对象所有者|context、start、consume、bind、me、disconnect、earn-actions。业务身份由 active_visit 和当前店铺解析。新增三表启用 RLS，无浏览器角色读写权限。|

任务按当前已发布的 HOMMIO 设置计算。规则见 sim_access.rules_for / tasks / settle / open_progress。开卡按现有 hommio_monthly_open_unit 分次数或不同日期，分月、每日上限按美东时间。模型、第三方积分、支付、购买确认均不由此触发器调用。登录回执用 account.connected / account.disconnected，在 sim_access.action 查，不是第二份普通登录数据。

演练失败直接回滚事务。以后若发布，先用旧入口停用新增调用，保留模拟数据，回退前核对视图依赖并恢复原 read_state、apply_action、consumer_event 和触发器状态。禁止用清空普通访问表作为回退。

### 2026-12-21 · H06b 家庭操作明细（本机候选）
未新增业务表或列。普通 public.hommio_p0a_observe 复用 hi.receipt、hi.receipt_use、hi.fact.properties、turn_id 和 hi.p0a_readable_action。模拟 sim_access.validate_observation 校验后由 record_action 写 sim_access.action.attributes，visit 提供模拟时间基准和设备，sim_access.consumer_event 按来源区分。两路白名单见 supabase/intelligence/p0a-v1/observations.sql 及 supabase/migrations/20261221083000_hommio_journey_events.sql。JSON 扩展 viewId、price、packSize、amount、currency、available、notForSale、reason、durationMs、inputMode、resultCount、answerState，沿用 ref、turn、variant、placement 等。[事件与字段口径](intelligence/2026-12-21/journey-events.md)。无历史回填、无新增授权。

### 2026-12-21 · Shopify 主动断开与重新授权

迁移 `20261221121849_hommio_shopify_release.sql`。仅服务角色调用 `hommio_disconnect_shopify`，按当前管理员所属品牌、域名、授权引用、更新时间和 active 状态比对。一次事务移除对应的 `customer_shopify_config` 行并清理 Vault Admin 授权，释放唯一域名。失败回滚，其他品牌的记录不动。被动撤权和旧 revoked 行不批量变更。订单、卡、券、活动、目录和消费者记录不删除。
`hommio_shopify_signin_settings` 以 customer_id、shop_id、shop_domain 为联合主键，仅保存独立顾客登录 client_id 和 secret_ref。新授权插入的品牌、Shopify ID 和域名全部相同且没有新顾客凭据时由触发器恢复。此表开启 RLS，普通用户不可访问，不含 Admin 令牌。另一品牌连接该店时独立配置，不继承原品牌的登录设置。

### 2026-12-21 · F06/D19 Shopify 店面域名

- customer_shopify_config 的 active 授权以 customer_id、shop_domain、shopify_shop_id、installed_at 确定。hommio_storefront_binding 跟随插入、授权变化、撤销、删除，同事务更新 hommio_channel_content 的 DTC 行。保持 customer_id + channel 唯一键和内容 id。既有连接不批量排队。
- storefront_grant_at timestamptz 记录授权时间，storefront_refresh_at timestamptz 为空时不排队。部分索引 hommio_storefront_due。品牌服务单实例预加载 dist/workers/storefront-sync.js，每 15 秒读最多 8 条到期记录，查询 Shopify Admin shop.primaryDomain.url，按品牌、渠道、授权和原到期时间更新。成功 24 小时复查，失败保留同店结果，10 分钟重试。管理员手动 POST reverify 可立即验证。普通 GET 仅读取。
- storefront_shop_domain 和 storefront_origin 是生效域名对。hommio_validate_storefront_grant 锁定并校验当前授权，拦截旧授权写回。换店和解绑时把最近一对及隔离时间存入 storefront_previous jsonb，仅用于追溯，不参与可用域名或链接校验。迁移只隔离有同品牌同域名解绑快照且未连接的遗留域名。保持原权限和 RLS，未开放额外读取接口。
- 应用回退时恢复旧网关并停止新轮询，保留数据库隔离约束和快照。旧版手动刷新缺少授权时间会被拒绝，需先恢复兼容版本，不能直接恢复旧域名白名单。

### 2026-12-21 · S06 / D05 / F14 / F10 · 已购磁贴复购检查

沿用现有表和授权，不新增表或列。领券和投放均为可选。

- 复用现有店铺域名校验和卡片出站规则。购买目的地生效前按品牌检查 customer_shopify_config 的有效 shop_domain 和商品所属店铺。复购检查不会写入 hommio_tracking。
- Setup、Analytics、Batches 用 view=checklist 加 readiness=1。使用登录品牌及渠道读取绑定和正式目录、hommio_profile_for_you_read 的 published 与 presentation、默认 Banner、hommio_quikr_link.url、order → hommio_order_channel、hommio_box.id → hommio_card。无草稿、无指定画像。按消费者域名及归因策略判断商品、带目的地的 Banner 和已填服务链接。Amazon 使用对应销售账户、商品报价与归因规则。清单可先显示同次读取的品牌，完整结果返回前不确认就绪。批次仅请求公共体验检查，单箱登记量来自原始 SN，单箱订单可比购买量，多箱无分配数只展示已登记数，capacity 不充当应登记数。
- 管理员确认 preview、sample 时重读配置和登记状态并比对版本，按品牌、渠道、任务派生主键，写 hommio_content_block，owner_type=default，owner_id 沿用该渠道 setup，block_type=brand_setup_verification。payload 含 task、revision、actor、confirmedAt。仅当前体验版本可复用，实卡确认必须已有登记和预览确认。记录只表达品牌人工确认，不生成任何实际触卡事件。
- 默认 Banner 草稿另存于 hommio_content_block，owner_type=default，block_type=brand_default_banner_draft，id 和 owner_id 由品牌及渠道确定。payload 保存基于线上版本的 updatedAt、已确认图片、按钮、目的地类型及待补链接或商品。仅同版本编辑器读取，消费者不读取。正式保存继续使用 brand_default_banner 的版本检查。投放和恢复前读取 hommio_product 的当前店来源、状态和 URL，恢复读取暂停活动的 sn_groups 和 hero。DTC More 生效前核对 hommio_dtc_collection_settings 的店铺、revision、groups 或 Shopify 最新快照，验证同店上架成员的链接后才调用 hommio_choose_dtc_collection。

2026-12-21 · F09 导入候选和购物清单频次。导入沿用本店活动与品牌目录的状态、起止时间、外部折扣标识。同步预览从 Shopify 已返回的次数上限、使用量和首批码识别明确耗尽或无券码，noAvailableCodes 仅用于本次响应。确认时按当前店铺重读所选折扣，整批检查 active、已开始、未到截止时间和已知库存，再建立发放活动并调用原导入事务。历史状态同步不受新导入筛选限制。Hommio 的 add_shopping_item 使用 hommio_brand_action.max_completions_per_day，空值在结算时等效于 1，读回与保存仍保留空值。按品牌、磁贴 SN、纽约自然日核算 hommio_point_ledger，结合 hommio_list_operation 的已奖励名称去重。Toki 原生规则按会员计算。不改表结构或结算逻辑。

导入候选专用读取沿用 customer_id，限定 hommio_coupon 的 DTC 和 Shopify 来源，只关联 fc_coupon_campaign 中具备 Shopify 标识的活动与同步码。跳过该视图未用的 hommio_coupon_asin、hommio_coupon_unlock 和本地券码。其余券目录及兑换规则仍读完整数据。Points 获取规则页在 scope=earning&visible=1 时只请求可见动作，不读取已隐藏的 purchase_completed 对应的 hommio_purchase_ready。原完整读取和保存接口不变。

### F14/R1 · SN 受众库补齐（20261221150154，生产已执行）

- [迁移](../supabase/migrations/20261221150154_hommio_banner_saved_repair.sql) 只补 SN 校验函数已存在而模板表和三项函数均缺失的部署。全套已存在则跳过，部分安装则停止。未重放旧版受众引擎。
- `hommio_saved_audience` 按 UUID 主键、customer_id 外键、channel、name、description、rules JSONB、created_at、updated_at 存储。索引按品牌、渠道和更新时间倒序。RLS 开启，服务角色仅 select/insert。函数仅供服务角色执行。
- `hommio_banner_saved_audiences` 合并本渠道保存模板和 Banner 受众，按 Banner 和组优先用完整草稿，回退到有效发布规则。选择器排除当前 Banner。`hommio_banner_save_audience` 再校验 SN 规则和范围，按请求 ID 防重。`hommio_audience_templates` 供原模板读取兼容使用。不会把成员名单或外部授权复制给另一个品牌。回退应用时保留真实模板。

### F04 · Community Agreement v1.0（20261221150208，生产已执行，真实首签待品牌操作）

- 新增 [迁移](../supabase/migrations/20261221150208_hommio_community_agreement.sql)。`public.hommio_community_agreement` 每品牌首开一行。`id uuid` 主键，`customer_id bigint` 唯一外键指向 customer.id，`brand_name text` 为签署时显示名，`auth_user_id uuid` 为已认证账户快照，`channel text` 只记签署入口 dtc/amazon，`accepted_at timestamptz` 取数据库时钟，`accepted boolean` 必须为 true。`version text`、`agreement_text text` 包含版本、英文原文、按钮名和勾选声明，`sha256 text` 由数据库复算 UTF-8 内容校验。没有收集浏览器 IP 或邮箱。
- GET /api/admin/community?view=agreement&channel=dtc 或 amazon。必须为本品牌可写账户。仅按当前 customer_id 读取历史凭证，另返当前协议。POST 同源 JSON，明确同意，核对回显的账号、品牌、版本和摘要，服务端给出实际身份和原文。无效签署 400，权限 401/403，身份、摘要或状态冲突 409，无法确认写入 503。浏览器不直接读写凭证。
- `hommio_accept_community_agreement` 为限定 search_path 的 SECURITY DEFINER 函数，只向服务角色授予执行。锁 customer 和设置行，再查账号归属与 status=1，写凭证并 upsert 两条 setting，仅更新 enabled。无设置时沿用现有默认规则。任意一处失败整笔回滚。相同有效签署返回原件，已启用但无电子凭证、部分启用或原凭证对应的服务已关闭均不覆盖。无自动任务、订阅或第三方授权写入。
- 表启用 RLS。匿名、前端登录角色无权限。服务角色只读，表所有者和数据库管理权限依然需要独立管控。v1 只覆盖首次开通，若增加重新签署需另做历史版本与停用记录，禁止覆写首份。回退时先停用签署入口，保留历史表和已生效状态，不能删除事实或批量关闭旧品牌。

- 2026-12-23 · v1.0 文案调整。当前待接受正文由代码返回，GET 自动产生 SHA-256，无需环境变量。新签署凭证使用现行文本和摘要；已存 agreement_text、sha256、version 继续原样保留。自助恢复时服务端从本品牌历史凭证读取 sha256 传给现有开关函数，数据库仍须核对原摘要及自行停用状态。无库表、字段或函数迁移。
- 2026-12-23 · 一次功能授权取代独立条款：新凭证 agreement_text 为 Enable Community 标题、现行三项授权说明、自动展示／停用提示和勾选声明组成的精确原文。服务端数据与弹窗实际显示一致，前端按钮仍为 Agree & enable。version 继续为 1.0，sha256 仍由服务端和数据库按原文校验。已有凭证的实际原文、版本、身份、时间及摘要保留。无结构迁移。

### 2026-12-22 · S06 DTC Setup Checklist 的 Klaviyo 必填状态

Setup 和 Analytics 的清单沿用 readKlaviyoConnection，按已登录品牌读取 customer_klaviyo_config 的现有授权引用、到期时间和凭据是否存在。仅 connected 计入完成，未连接、需刷新及无法验证均待处理。状态动态计算，不新增完成记录，不以此判断写权限或事件投递结果。连接变更不改变已有 preview、sample 确认的版本。Amazon 及仅检查批次体验时不读此项。无表结构变化。

### 2026-12-22 · S06 停用人工确认记录

取代前文 Setup 预览和样卡的人工确认规则。DTC 和 Amazon 清单、Analytics 不再读写 hommio_content_block 中 block_type=brand_setup_verification 的记录，保留历史数据，旧 confirm-check 请求不再支持。当前配置和已登记卡片自动决定清单进度，其他配置及渠道数据的读写不变。无表结构改动。

### 2026-12-22 · F14 / D07 / S06 · DTC Campaign 发布与 Klaviyo 授权

- 清单仍按已保存的连接计数，消费者复购检查不读 Klaviyo。发布、定时、恢复及开始前复核按当前品牌读取 customer_klaviyo_config 的 oauth_token_ref、token_expires_at 和 scopes。临近过期复用已有刷新流程。授权需含 profiles:write 和 events:write。接口仅返回状态或排期数量，不返回凭据，不写画像或行为事件。
- Banner 的排期取 hommio_campaign.status 为 published、Survey 取 hommio_survey.lifecycle_state 为 scheduled，均限 channel 为 dtc 且 starts_at 在未来。编辑 Survey 时原有 upcoming 记录会保留 scheduled 状态，即使输入是 draft 也需复核。发布仍走原有事务。
- 生产进程每 15 秒复核未来 60 秒的排期。主动断开时立即复核当前品牌的临近排期。失去授权时按 customer_id、channel、id、revision、原状态、原 starts_at 和仍未开始的条件更新为 paused，保留原有版本触发器。无法验证时留出重试时间，最后 25 秒内仍不可验证则暂停。已运行的项目不改。无新增表、列或迁移。
- 当前标签页的 sessionStorage 暂存登录人、品牌、渠道、活动类型、草稿或列表位置、必要的操作与版本，10 分钟后失效。授权返回时取出并移除，校验身份和工作区后只恢复视图，不自动提交发布。
### BH-03 · hommio_brand_member（2026-12-21）

迁移 `20261221152000_hommio_brand_member.sql`。原 `customer.status=1` 账号管理自己的工作区。每条成员记录只有一个固定的 Member 权限。UUID 主键 `id` 标识本次授权，`brand_customer_id` 和 `member_customer_id` 分别引用品牌和成员的 `customer.id`，两者不能相同，组合唯一，删除任一账号时级联删除绑定。按成员索引支持查询可进入的店铺。表启用 RLS，普通客户端无表和函数权限。

服务端从已验证登录身份取得 `p_actor`，调用 `hommio_brand_team(p_actor, p_action, p_email, p_membership)`。list 返回本品牌成员邮箱与登录人可进入的工作区。add 从 auth.users 的已验证邮箱核对已有正常账号，通过 auth_user_id 关联 customer，重复加入同一品牌不重复写入。remove 同时核对授权 ID 与品牌。open 每次按授权 ID、本人账号和品牌状态核对，返回目标品牌 ID、名称、头像与渠道。删除再加入生成新授权 ID。

Account 选择的授权 ID 由 HttpOnly 会话 Cookie 传递。服务端保留操作人的登录身份，将本次请求的品牌和渠道指向获授权工作区。5 仅表示运行时 Member，不写 customer.status。原只读成员表及状态 4 继续使用原逻辑。新成员不获得品牌资料、店铺连接、授权及成员维护权限。

### BH-03 · 品牌邀请及密码找回（2026-12-22）
迁移 `20261222011745_hommio_brand_invitation.sql` 依赖 `20261221152000_hommio_brand_member.sql`，取代上一节的直接 add。成员表与历史授权保留。旧函数改名为 hommio_brand_team_legacy 并撤去服务端直接执行权。新 hommio_brand_team 在原 list、remove 结果里加入 invitations，open 按当前身份核对有效授权。纯成员只返回获授权工作区。新表启用 RLS，匿名与浏览器角色无表和函数权限。业务操作仅由后端执行。
- hommio_brand_invitation.id 标识邀请。brand_customer_id 引用 customer.id，invited_by 引用 auth.users.id。两者删除时级联删除邀请。email 去空白转小写，同店同邮箱一条。token_hash 为 32 字节随机凭证的 SHA-256 摘要。created_at、expires_at、accepted_at 表示创建、失效、接受时间。status 保存 pending、accepted 或 cancelled。过期由 pending 和 expires_at 派生。重发更换摘要并重算 24 小时，取消、发送失败及接受后清空摘要。重新邀请用新 id。
- hommio_invitation 读取 hommio_brand_setting.brand_name、customer.nickname 生成邀请说明。根据 auth.users 的 id、email、email_confirmed_at、deleted_at、banned_until、raw_app_meta_data 与 customer.auth_user_id、status 核对身份，排除 Shopify 专有账号。inspect 不消费凭证，accept 在事务中锁定未过期邀请，复核邮箱、品牌、授权与身份后写入 hommio_brand_member。取消和重发限原品牌管理账号。发送失败仅作废对应摘要。
- 新邮箱凭邀请创建已验证 Auth 身份，服务端 app_metadata.hommio_member_only 为 true。仅为该身份初始化 customer.status=6，已有注册触发器生成的普通初始状态由 ensureCurrentCustomer 归一。6 为无独立店铺的账号状态，不能直接经营。每次进入授权店铺后仍使用请求态 5（Member）。已有管理员、旧只读账号和既有工作区保持不变。
- recover 只检查可找回身份。凭证、密码和会话由 Supabase Auth 管理，找回不修改成员资格。邮件发送不写入密码、明文邀请或重置链接。

BH-03（2026-12-22）：服务端调用 hommio_accept_email_invitation(p_hash)，按有效邀请的收件邮箱关联 auth.users，复用 hommio_invitation 的 accept 事务与成员校验。仅添加受邀工作区成员，消费后清空摘要，无账号密码和登录会话写入。

BH-03 首次设密。仅服务端可执行 hommio_first_password_member(email)，返回是否为已验证、可用、有有效成员授权且尚无密码的 Brand Hub 账号。函数只返回布尔值；密码仍由 Supabase Auth 在验证一次性邮件凭证后设置。

BH-03 单封邀请（20261222025009）。邀请签发或重发时绑定符合条件的现有无密码账号至 hommio_brand_invitation.first_password_user_id。服务端以邀请摘要调用 hommio_invitation_first_password，先判定表单，再将成员授权、消费凭证、仅首次写入 auth.users.encrypted_password 与清理旧恢复凭证放在同一事务。浏览器通过 Supabase Auth 正常密码登录，服务端按返回的 membership id 选中受邀工作区。已消费邀请、旧设密邮件继续走各自的兼容路径。

2026-12-22 默认 Quikr 测试卡。hommio_card.preview_channel 非空时 box_id、magnet_id 为空；每个 customer_id、preview_channel 只登记一个随机 SN。hommio_default_quikr_card 幂等返回该 SN，hommio_card_context 从卡本身解析渠道。登记过程只写卡表，订单、箱和装箱清单无新增记录。普通卡仍须有 box_id。

2026-12-22 · F04 Community 消费者可用状态。迁移 `20261222112000_hommio_card_community_availability.sql` 增加仅服务角色可执行的 `hommio_community_available(bigint,text)`，按卡归属 `customer_id,channel` 对 `hommio_visible_community_post` 做存在性判断，复用视图的授权、发布与有效内容规则。`hommio_card_home_read`（含 hero）、`hommio_card_wallet_read`、DTC `hommio_card_shopping_list`、`hommio_card_quikr_menu` 在原首读返回 `communityAvailable`；社区 feed 由返回的真实帖子计算同值。旧库、Amazon 完整清单及后台画像预览以同一视图的限一存在性读取兼容，失败返回未知 `null`。无表或字段迁移，暂停采集的 `sync_enabled` 不参与已发布内容是否可见的判断。

2026-12-22 · F13 Klaviyo 双端解绑。服务端在供应商接受撤销后调用迁移 20261222033737 的 hommio_disconnect_klaviyo。按 customer_id 与原 oauth_token_ref、oauth_refresh_ref 条件匹配，在同一事务删除这次授权的 Vault 凭据并清空授权引用、到期时间、scopes、账号名及邮箱。既有触发器在授权引用变化时清理分群目录快照；旧版确定性凭据引用继续兼容。

2026-12-22 · DTC Analytics 的清单摘要。GET /api/admin/setup-status 的 readiness=1、scope=dashboard 响应增加 shopifyState，沿用清单本次读取的 customer_shopify_config 和凭据可用状态。connected、disconnected、attention、unknown 分别对应已连接、首次连接、需重新连接、无法核验。清单计数及 Klaviyo 判定不变。不增加库表、字段、凭据读取或写入。
- 同一看板请求指定 progressive=1 后，先发出 shopifyState、klaviyo 状态及 canWrite，再发最终清单。复用同一店铺与 Klaviyo 读取，不增加消费者数据读取或持久化。

2026-12-22 · For You 的 More 标题复用品牌官网 `hommio_brand_setting.website_url`（旧品牌沿用 `magnet_brand_param.website`）及 `hommio_channel_content` DTC 行的 `storefront_shop_domain`、`storefront_origin`。同店系统域名在公开响应中替换为已核实主域，保留原路径及参数。此读取转换不回写表，独立官网及 Amazon 沿用保存值。

2026-12-22 · Round 3 非 Klaviyo 运营体验。Survey 编辑器的可选 points / maxPoints 继续通过 hommio_change_survey 及分组、题型兼容事务写同一 hommio_survey.points / max_points；空奖励为 NULL，原 Points 读写、既有响应保护和 Toki 规则校验继续适用。当时增加的 Banner 选券由下方 2026-12-23 F14 迁移取消。Analytics 初始请求 scope=active-households 同次读取 hommio_event.id、sn，返回 activeHouseholds（唯一 SN）、totalCardOpens（唯一事件 ID），限定当前品牌、渠道、月区间并排除样例。完整报表使用相同口径。不新增表、字段或迁移。

### 2026-12-22 · F09/F10/F13 会员同步、规则核验和集成健康

- 无新表或迁移。设置页和集成总览按 customer_id 和当前 Shopify 店域匹配 hommio_integration。Toki 最近会员同步取 toki_memberships_synced_at，OAuth 首次授权会与目录一起写入 checked_at，故同店 OAuth 取二者较新值。旧商家 API key 的凭证检查时间不代表目录已更新。toki_reauthorization_required 单列重连提示，保留绑定。手动刷新继续经 hommio_toki_refresh_memberships 原子写入并在成功后显示 p_started。
- Klaviyo 从 customer_klaviyo_config 同读 segment_sync_status 和 segment_synced_at。authorization 指示重连，retry 指示自动重试，shop_mismatch 指示检查店铺。读取状态不触发同步或撤销授权。
- Points 的本地配置依据 hommio_brand_action 是否存在，实际状态依据 enabled。首屏沿用 hommio_toki_activity_status。按需核验用同品牌、当前有效 Shopify 店域的 hommio_toki_activity_rule，通过 external_id 查询同版本 ready 活动，对照 id 生成的别名和 desired。缺映射、旧版本和核验失败分开处理。核验不写回规则或积分。仅有写权限时可将 sync_status=retry、lease 和 attempted_version 均为空的指定规则更新为 pending 并提前 next_at，随后由既有队列消费。问卷继续独立配置。
- 登记卡首页复用已有卡上下文的 toki 状态。DTC 深链接只需 hommio_card_program_context 的同卡结果，不加载个人钱包。导航不改变积分来源或领券资格。

2026-12-22 · F09 迁移 `20261222080539_hommio_shopify_import_snapshot.sql` 新增 `hommio_shopify_import_snapshot(p_customer bigint)` 为 service_role 专用的只读候选函数，使用同一数据库快照读取 `customer_shopify_config` 的有效连接、`hommio_integration` 的 Toki 绑定状态、`fc_coupon_campaign` Shopify 活动、`hommio_coupon` DTC 导入记录及 `hommio_shopify_coupon_display.display`。外部 ID 优先、旧 campaign_id 其次。仅缺展示快照时从 `fc_coupon_code` 按 customer_id、campaign_id 和 coupon_code_id 预览最多三条带 Shopify 兑换码 ID 的记录；Toki 绑定或空店无券码扫描。`idx_fc_coupon_code_shopify_preview` 为带 Shopify 兑换码 ID 的局部组合索引，`idx_hommio_coupon_shopify_campaign` 支撑 DTC 旧关联查找。`admin-coupons-live.ts` 只向当前已鉴权品牌返回既有候选字段，旧库分阶段读元数据及必要历史码。函数不变更业务数据或权限策略，凭据引用不返回。

2026-12-22 生产迁移记录：仓库 `20261222112000_hommio_card_community_availability.sql` 和 `20261222113000_hommio_coupon_claim_modes.sql` 分别通过 Supabase 发布为 `20261222080406`、`20261222080417`。上线时 24 条已有 coupon 的 claim_mode 仍全部为空；保留历史领取门槛与活动规则。824/833 DTC 社区可见性实读分别 true/false，新增 RPC 的 service_role 边界已核验。

2026-12-22 · 正式站反馈复验。当前品牌和已校验 Shopify 店铺下的 hommio_toki_activity_rule.external_id 仅用于排除已有映射。Toki 店铺未关联活动的对照结果不落库、不写积分。DTC 游客复用 hommio_card_wallet_read 的 shop 与 tokiReady，按 customer_id、shop_domain、is_active 取 hommio_toki_membership.name、benefits 和 sort_order，不返回身份、余额或 tier_id。customer_klaviyo_config.scopes 显示已授范围；Admin 仅可提前 ready 状态、无 segment_run_id 且有凭证的本品牌 segment_next_at，原 hommio_claim_klaviyo_segments 和 hommio_finish_klaviyo_segments 保留授权、租约、目录原子替换及错误退避。默认商品图从同渠道 hommio_product.image_url/title 读取，保留原 content block。卡家庭沿用登记 SN。无新迁移。

### 2026-12-22 · DTC Shopify 消费者登录验证

迁移 `20261222190000_hommio_customer_signin.sql` 依赖现有 Shopify 授权、重连恢复、测试卡和设备 OAuth 表。先应用迁移再启用后台和卡 API。

- `customer_shopify_config` 按 `customer_id` 隔离。`customer_account_type` 为 public 或 confidential。老记录允许为空，兼容旧 Vault 引用。Public 忽略历史密钥，Confidential 的新密钥使用独立 Vault 引用，明文不落表。管理员保存使用当前品牌、active、店域名和 `customer_account_revision`（UUID）条件更新，不重写店铺授权。
- 变更店域名、店铺 ID、授权状态、类型、Client ID 或密钥引用会生成新版本并清空 `customer_account_verified_at`、`customer_account_verified_callback`、`customer_account_failed_at`。断开时继续沿用 `hommio_shopify_signin_settings` 只保留同品牌同店登录配置，恢复插入重新判定类型，不恢复验证。
- `hommio_device_oauth` 新增可空成对字段 `setup_revision`、`setup_callback_url`。管理员测试使用 `hommio_default_quikr_card(customer_id,'dtc')`。两分钟单次入口只存带用途前缀的散列，消费后使用十分钟 OAuth 状态和浏览器证明。普通卡两列为空。成功仅写匹配店铺和版本的验证时间、回调地址并清除错误。失败记录时间，取消不改变验证结果。测试不写客户身份、设备会话或奖励。
- Setup 及 Analytics 只读取连接可用性和验证结果。DTC 总数 10，Amazon 7，回调来源不匹配须重验。登录不计入游客购买条件。

2026-12-22 生产登记。Supabase 的 hommio_customer_signin 版本为 20261222110117，对应本仓库 20261222190000_hommio_customer_signin.sql，已执行一次。7 行存量配置已初始化 revision，验证时间均为空。双表 RLS 已启用，anon 与 authenticated 无直接更新权限。

### 2026-12-22 · F04 平台采集时间与内容互动

- DTC 的 discovery-status 返回最近运行及独立的 nextWindowAt（预计 UTC）、skippedCompletedDay。内容库读取 hommio_community_setting.enabled 和 discovery_criteria，返回 configured；已配置时返回同口径窗口。估计使用每天 01:00 UTC 及美东已完成日，优先使用 scheduled_on，摘要缺日期时用 startedAt 或 finishedAt。签署时间只转换显示，hommio_community_agreement.accepted_at 及下载文件不变。
- 登记卡事件按 sn 解析 customer_id 和 channel，用 hommio_visible_community_post 的同品牌、渠道、id 核验帖子。hommio_event.name 新增 community_impression、community_content_click 两个使用值，properties 仅含 source=registered_card 和 post_id，使用原事件 UUID 去重和服务端 occurred_at。排除 QTEST、预览及样例。按品牌渠道当月汇总，曝光按每次浏览每帖一次，内容点击为打开原帖。当前可见帖明细按 post_id 汇总，零曝光时 CTR 无值。旧商品点击独立。未新增表、列或索引。

### 2026-12-22 · Shopify 商品同步结果
迁移 20261222232000 在 hommio_shopify_catalog_sync 的 (customer_id, shop_domain) 行增加 imported_at、import_added、import_updated。确认导入及授权首次导入成功后，服务端用拉取目录时的店铺和绑定 updated_at 调用 hommio_record_shopify_catalog_import，在 active 同店校验通过后写数据库完成时间和新增、更新数。保留每日任务 run_id、lease_until、synced_on 和 finished_at 等独立字段。hommio_read_shopify_catalog_sync 在当前品牌有效店铺取日同步与导入中时间较晚的一整条，日同步零变化也返回，手动 removed 为 0。仅 service_role 可执行。Products 及 Integrations 使用同一 daily-sync 读取。预览、失败和商品编辑不推进成功时间。导入已保存但记录失败时返回 syncRecordFailed，避免误导重复提交。

2026-12-22 · Analytics 05 只读区间。live-overview 的 range 以 America/New_York 日期为准，hommio_event.occurred_at 和同店已确认 hommio_toki_activity_event.occurred_at 按起止日筛选，今天截至请求时间。hommio_attribution_report.period_start / period_end 完整落入区间才进入明细及合计，跨界只返回 partialReports 数量。产品与社区库存维持当前可见口径，互动按所选日期。CSV 在浏览器使用同一响应，无新增表或写入。原 days 简报沿用原口径。

### 2026-12-22 · Banner／Survey 共用的只读受众目录（共享库已发布）

目录读取当前 customer_id、channel 的 hommio_saved_audience，rules.cardScope 为 all 或 batches，规则包含 batchIds、filters、exclusions。选择保存的受众后，活动的组保留自己的 id、体验、排序和规则快照，audienceId 指向不可原地改写的受众 UUID。Banner 在草稿的 draft_payload.audienceGroups 和发布的 sn_groups 中保存关联，Survey 在 sn_groups 中保存。Save audience 复用 hommio_banner_save_audience 的请求 ID 防重；Duplicate audience 在确认保存时新增独立记录。Preview 按受众 UUID 去重，保留渠道 All、已有发布组兼容及编辑器草稿入口。

**操作流程**

```mermaid
flowchart LR
    E["Banner 或 Survey"] -->|选用已有受众| A["A · 只读"]
    E -->|创建并保存受众| A
    A -->|Duplicate audience| D["编辑副本的名称、范围和条件"]
    D -->|取消| A
    D -->|Save as new audience| B["B · 独立 ID，当前分组选用 B"]
    A -->|保存活动| CA["活动引用 A"]
    B -->|Save draft| CB["活动草稿引用 B"]
```

**数据流转**

```mermaid
flowchart TD
    S["Banner 或 Survey 显式保存受众"] --> L["hommio_saved_audience · 每个定义一个 ID"]
    H["发布迁移后：合格历史分组及草稿中新建的完整分组"] --> L
    L -->|按品牌和渠道读取| P["Preview · All 与按 ID 去重的受众"]
    L -->|选用后保存 ID 和规则快照| C["hommio_campaign · 草稿 audienceGroups / 发布 sn_groups"]
    L -->|选用后保存 ID 和规则快照| Q["hommio_survey · sn_groups"]
    C --> X["消费者端按活动快照匹配"]
    Q --> X
```

[共享受众迁移](../supabase/migrations/20261222150215_hommio_shared_audiences.sql) 在活动保存事务中登记标有 libraryCandidate 的完整自定义组，校验已绑定组的名称、范围、规则与品牌渠道；未完成的草稿继续使用原校验。迁移按活动、组及版本处理已有完整分组，相同活动组的相同草稿／发布定义共用身份，规则有差异时分别保留。Klaviyo 来源活动和带额外旧规则的问卷跳过历史补录。已有记录补入关联会经过原表更新触发器，发布时须考虑修订号和更新时间变化。共享库以 20261222150215 发布。迁移前后 8 个 Banner 草稿分组、20 个 Banner 投放分组和 14 个 Survey 分组的规则内容一致，36 个已绑定分组均能读回同品牌同渠道的完整定义。

2026-12-23 · 生产迁移 20261223013406 hommio_shopify_import_receipt 对应本机 20261222232000_hommio_shopify_import_receipt.sql，已执行，无需重复应用。两个函数 service_role 可执行，anon 和 authenticated 不可执行。保留旧 finished_at 及租约字段，手动记录仅自本次上线后的成功导入产生，未回填。

### 2026-12-23 · F04 品牌自行停用 Community（本机，生产未执行）

- [20261223022000_hommio_community_switch.sql](../supabase/migrations/20261223022000_hommio_community_switch.sql) 给 hommio_community_setting 增加 brand_disabled boolean not null default false。enabled 仍决定是否启用。brand_disabled 仅标识有签署凭证且由品牌主动从双渠道开启转为停用的可恢复状态，历史关闭记录不自动变成可恢复。平台限制须同时清除 brand_disabled。
- 管理员同源 POST /api/admin/community?view=agreement&channel=dtc 或 amazon，action 为 turn-off 或 turn-on，confirmed 必须为 true。校验会话与回显品牌、操作者，服务角色调用 hommio_switch_community(bigint,uuid,boolean,text)。按首次签署时的顺序锁定品牌与两渠道行并复核 owner 和状态，单事务更新 enabled、brand_disabled。重复关闭不修改凭证。恢复需两行均为品牌主动关闭、协议原件摘要与服务端当前准许版本一致。原签署流程仍拒绝重放已关闭协议。
- 常规配置保存不写 enabled。view=live 的 Discovery、内容库、Amazon 返回 brandDisabled。关闭后 hommio_visible_community_post 对该品牌两渠道均为空，hommio_community_available 返回 false，后续发现任务按原 enabled 条件跳过。保留 sync_enabled、规则、原帖和签署快照，不更改其他品牌。


### 2026-12-23 · F14 解除 Banner 与优惠券的关联

- `20261223040000_hommio_detach_banner_config.sql` 在现有受众名称校验之后，通过 `hommio_banner_without_coupons` 去掉各组 experience 的 couponId、couponTitle、couponCaption。草稿写入 `hommio_campaign.draft_payload.audienceGroups`，发布写入 `sn_groups`（旧版为 `audience_groups`）。不再查询或校验候选券，撤销 hommio_sn_coupons 与 hommio_audience_coupons。历史 JSON 保留，编辑接口忽略旧字段，重新保存时去除。
- `20261223040100_hommio_detach_banner_offers.sql` 让 `hommio_coupon_candidates` 仅依据原有独立规则和指定的问卷奖励筛选，不再按 Banner 受众授予资格或免除积分。旧 campaign 类型不会自动转为公开直领。为兼容旧版 Coupons，`hommio_active_coupon_campaigns` 返回空计数映射。保留问卷奖励、库存、已发码、Toki 和原领取事务，不改写 `hommio_coupon`、`hommio_coupon_unlock`、`fc_coupon_code` 或 `fc_coupon_assignment` 的既有数据。

2026-12-23 · D07。hommio_toki_identity 依 SN 与会话核本店身份，hommio_toki_recipe_attempt 同会员同篇校验 token/started_at。hommio_edit_kitchen_batch 与 hommio_toki_native_card_action 保持既有事务。按 rule_id 关联 hommio_toki_activity_rule 当前店铺、customer_id、rule_key，hommio_toki_activity_event 的 shopper、operation_id 限定本人本次回查；confirmed 且 reward_amount 有效才入实发小计。缺金额保留待核，历史只读回查。

### 2026-12-23 · Survey 原卷纠错和结果导出（共享库已发布）

[20261223035742_hommio_survey_operations.sql](../supabase/migrations/20261223035742_hommio_survey_operations.sql) 扩展原问卷生命周期写入。没有答卷的 Active 允许原事务完整编辑，保持 scheduled，开始时间不能改到未来。首份提交先落库时，原历史保护会拒绝旧的完整保存。已答 Active、Paused 由 hommio_manage_survey 在品牌事务锁下核对品牌、渠道、问卷、修订及题目顺序，原位更新文案、受众和结束时间。题目 ID、完成规则、绑定磁贴定向的标准答案、奖励与重填间隔保持不变。保留原积分、Toki 及券发放流程。

- hommio_survey.wording_history 为 JSONB 数组。每次已答修订前保存原 revision、标题和按序题目 ID、题干、选项。hommio_stamp_survey_response 在新答卷写入时把当时的问卷修订号记入 hommio_survey_response.survey_revision。历史行保留 NULL，以首个快照或尚未修订时的当前文案解释。
- 本期结果仍按每磁贴最后一次提交统计。按历史选项位置映射到当前名称。hommio_survey_export 返回指定品牌渠道单卷的非样例回答及快照，按磁贴和提交 ID 合并各题，旧记录缺提交 ID 时按提交时间合并。Excel 保留历次提交，按修订分别汇总，不查询会员身份。两个新 RPC 仅授权 service_role。
- End 将 ends_at 设为数据库当前时间并暂停投放。Ended 优先于 Paused，不能再恢复。Delete 仅清除无历史且无引用的 Draft、Upcoming、Paused、Ended 问卷和所属受众规则，题目按既有外键级联清理。普通答卷、活动完成记录、活动内容或草稿引用、Toki 奖励规则、完成事件任一存在都阻止删除。保留共享受众及独立奖励数据。

### 2026-12-23 · D07 / H06b 实卡阅读、清单反馈与 Analytics
- 迁移 20261223061000_hommio_recipe_engagement.sql 新增只读 public.hommio_recipe_engagement(p_customer bigint, p_from timestamptz, p_to timestamptz)，以 service_role 执行。只返回 toki、tracking 和按篇 rows，不传卡或会员标识。hommio_recipe_channel 与 hommio_recipe 限定本品牌 DTC 可用和有历史的食谱。
- hi.scope 与 hi.p0a_store_on 给出采集状态。hi.p0a_readable_action 仅用本品牌同期间 live 的授权行，以 scope_id、primary_subject、properties.ref、起读 action_id 与完成 properties.turn 配对，occurred_at 间隔至少五秒。按起读去重得 views、reads。关闭采集时界面隐藏浏览、阅读和阅读率。
- hommio_list_operation.request.changes 中 add 的 kitchen.sources.recipe 按真实 DTC 卡及 operation_id 每篇每批一次记 adds。Toki 按当前店铺 hommio_integration、hommio_toki_activity_rule.complete_recipe、hommio_toki_activity_event 的 subject、state、reward_amount 汇总 rewards、points、missing。普通计划读取 hommio_event.complete_recipe 的 properties.recipe_id 与 points_awarded。清单积分不算阅读积分。
- 卡端复用 hommio_toki_identity、hommio_toki_native_card_action 与 hommio_toki_recipe_attempt 的 started_at、token、sn、shopper、recipe_id、customer_id 补时。reward-status 依店铺、会员、规则、operation_id 查询回执，不补发。Points issued 仅合计已知确认金额，缺失数量另计。

### 2026-12-23 · F14 Banner 复核、复制和 Priority
- 20261223080100。hommio_campaign_v11_list 关联同 customer_id、channel、campaign_id 的 hommio_klaviyo_banner_source 标注 sourceRestricted。受限来源不提供独立复制。普通副本保存沿用新建 creation_key，重新生成组 id，保留已绑定 audienceId。hommio_sn_check_draft_scope 在存稿时校验批次，允许暂存失效会员条件。正式预览估算和发布仍用 hommio_sn_validate_scope 校验当前目录。名称只读目录 label，条件仍存原值。
- 20261223080000。hommio_set_banner_priorities(p_customer,p_channel,p_changes) 仅供 service_role 调用。按品牌事务锁、活动 revision、实际状态及渠道校验整批。纯草稿只写 hommio_campaign.draft_payload.priority；无未发布修改的正式配置只改 priority。hommio_touch_campaign 自动递增 revision 和 updated_at。排期、受众、内容块和状态不随调档发布。保留优先级降序、同档按活动 ID 和组序、每卡前五。
- 直达调档页的 scope=priority 从本品牌渠道 hommio_campaign 读取 id、name、status、revision、priority、starts_at、ends_at 和 draft_payload 下的 audienceMode、priority、name、ai.generating。历史空字符串 audienceMode 仍属草稿。scope=basic 复用 hommio_campaign_v11_rows 按 ID 取编辑数据，跳过缩略图。

### 2026-12-23 · F14 预览卡首页
[20261223081000_hommio_preview_card_home.sql](../supabase/migrations/20261223081000_hommio_preview_card_home.sql) 仅替换 hommio_member_home。hommio_card_context 已确认的无箱卡由 hommio_card.preview_channel 指定渠道，允许进入分组评估。实体卡仍需命中 hommio_sn_registered。预览卡没有实体家庭事实，hommio_sn_facts 允许叠加同店同卡已验证会话的个人条件。hommio_for_you_scene 继续以空 box_id 排除限定批次。登记视图、统计、订单、箱及权限不变。未配置默认内容时，DTC 使用 hommio_for_you_presentation 已有 shopOrigins 顺序（公开域、对应 Shopify 店铺、当前活动店铺）与 dtcTag 校验首页目的地，不写入内容块。

### 2026-12-23 · F14 Banner 历史优先级
- 20261223042007_hommio_normalize_banner_priorities.sql 已在共享库执行。hommio_campaign.priority 默认 3，非空且只接受 1–5，draft_payload.priority 存在时同样只接受这五个数字。草稿字段可以缺省，投放仍读取主字段。
- 一次性修正按 customer_id 和 channel 校验未到期 published、paused 的优先级分组及组内 ID 顺序。历史单档取 3，MOSH DTC 在投的五档从高到低为 5 至 1。已失效记录和独立草稿越界值收至相应边界。变更行 revision 加一，保留 updated_at。常规编辑沿用原触发器。

### 2026-12-23 · Toki 历史规则创建核验恢复

`20261223033940_hommio_toki_rule_recovery` 为 `hommio_toki_activity_rule` 添加 `verification_missing_at`（第一次完整同店目录未发现精确别名的时间）与 `last_sync_error`（有限供应商错误代码或内部核验原因）。已有映射、已同步版本或已投递事件禁止按缺失结果解除历史尝试。`hommio_finish_toki_rule_reconciled` 由 service_role 在现有租约保护下处理两次间隔至少两分钟的完整目录缺失证据，清除未证实活动的创建尝试后交回原规则队列，保留历史待投递快照。新写入前仍由 `hommio_toki_rule_mark_write` 核实版本、同店连接、租约并清空前次核验记录；`hommio_finish_toki_rule` 原接口供旧部署继续使用。事件的状态、唯一操作号及积分回执规则沿用原合同。

`20261223034703_hommio_toki_open_daily_guard` 更新 `hommio_toki_reserve`，在既有品牌、会员、动作事务锁中使用 `hommio_toki_action_once.created_at` 的美东日边界，普通 open_card 每会员每天只登记一次，首开、购物清单及其他动作保持原有规则。两份迁移已登记共享库。

`20261223035142_hommio_toki_reconciliation_worker` 复用原规则领取查询和两分钟租约。原 `hommio_claim_toki_rule` 供旧应用领取无尝试记录的待发布规则；新 `hommio_claim_toki_rule_reconciled` 供新版进程领取包括历史未知写入的任务。两者共享 `hommio_claim_toki_rule_internal`，并校验同店授权、旧待发事件和行锁，均限 service_role。事件领取及消费者公开接口不变。

2026-12-23 · Analytics 读取同品牌 hommio_card.preview_channel 非空的 SN，在汇总卡事件、积分、动作和问卷答案时排除。confirmed Toki 回执用 operation_id 对照可追溯的事件 ID 或 properties.operation_id。第三方已汇总的销售金额与订单数没有卡级明细。原始表和预览写入路径未改。

2026-12-23 · D07/F09 Survey 轻量列表与 Toki 暂停状态。迁移 20261223043631_hommio_survey_admin_read 增加 service_role 只读 hommio_admin_survey_headers，按品牌、渠道、可选问卷 ID 从 hommio_survey、hommio_survey_question、hommio_survey_response、hommio_campaign_survey_completion 和 hommio_audience_rule 读取标题、排期、题数、历史保护、本期去重卡数和受众摘要，排除纯样例问卷。不传输答案或题干。详情按相同品牌渠道及单个问卷 ID 读答案及问题并保持原统计合同。hommio_points_survey_rewards 增加当前同店 Toki desired.enabled、external_id 是否映射，在 ready 时校验版本一致；积分、历史记录及投递函数不变。共享库已登记该迁移。

### 2026-12-23 · More 预览、商品监测和食谱状态

- More 候选预览只读 hommio_dtc_collection_settings 的 shop_domain、groups、revision 和 hommio_dtc_collection_exclusion 的同店 collection_id。按当前店铺、customer_id、dtc 及成员顺序读取 hommio_product，过滤下架商品。明确保存才调用 hommio_choose_dtc_collection。
- hommio_event.name 新增 product_tracking_ready 作为登记 DTC 卡启动可见性监测的信号，不计曝光。普通 product_impression 与 recommendation_click 可附 properties.placement。新点击可附布尔 quick_click，缺失表示未知。20261223093000_hommio_click_timing.sql 在 hommio_toki_card_action 原写入中保留快速点击标记，沿用事件 ID 去重和原奖励逻辑，无历史回填。函数版本不匹配时迁移中止。
- 按品牌、DTC 和期间读 hommio_event 的 sn、name、properties，结合就绪与曝光判断覆盖。Tracking 用 hommio_recipe_engagement 同时间起止读 tracking 并核对服务状态，不写授权。食谱描述保存前按 Unicode 码点校验 250 上限，无列变更。

生产于 2026-12-23 应用 20261223061342 hommio_click_timing，对应本地 20261223093000。函数调用权限未变，勿重复执行。

2026-12-23 · D02 / F05 品牌名称。迁移 `20261223081100`–`20261223081400` 将 `hommio_brand_setting.brand_name` 定为唯一已配置品牌展示名称。该字段原有约束和保存 RPC/接口继续使用；新增服务角色可调用的 `hommio_brand_display_name(bigint)` 返回已存名称或通用 `Brand`，保留无名称时的旧外观资产读取。卡上下文、画像预览、共享工作区、邀请品牌名称与 Community 首签复用该来源。`customer.nickname` 仅账号昵称及邀请人姓名。已有 `hommio_community_agreement.brand_name` 是签署时快照；已存凭证原样保留。`reorder_brand_settings.brand_display_name` 为兼容保存字段，Amazon 设置读取和消费者实际返回名称由 Brand identity 派生。历史 `magnet_brand_param.brand_name` 及发布快照原值保留；显示时读取当前品牌设置。

2026-12-23 · D02 / F05 品牌名称生产迁移已完成。数据库实际记录 20261223080935、20261223080946、20261223080949、20261223080952，按序对应仓库文件 20261223081100–20261223081400；八个函数定义、服务角色权限及实际卡名读回已核对。既有工作区 open 回应保留账号昵称属性以兼容已发布客户端。

### 2026-12-23 · F09/F10 会员共享积分与 Toki 历史迁移

`20261223100000_hommio_member_points_wallet.sql` 新增 `hommio_point_card_claim`，主键 `(customer_id,sn)` 唯一认领，`shop_domain,shopper` 标识同店已验证 Shopify 会员，`claimed_at` 记首次认领时间，原 `hommio_point_ledger` SN 和历史行保持不变。未认领卡的余额以 SN 汇总，认领后通过服务端发送的验证过的设备会话摘要 `x-hommio-points-session` 在数据库匹配当前店铺、卡和账号，再聚合同会员认领的卡。其他账号及游客不可读到该会员的积分。认领及积分结算使用卡及会员事务锁。积分正例、历史来源和既有发券在原账本中留存。

`hommio_toki_point_transfer` 为已有 Hommio 积分的会员迁移批次，`id` 对应唯一 Toki 活动事件，保存品牌、店铺、会员、金额和创建时间。`hommio_toki_point_transfer_entry.ledger_id` 唯一关联原账本行，一行最多进入一个批次，因此迁移事件重试和重复绑定不会增加应领金额。正额批次使用 `legacy_points:<batch UUID>` 一次性活动，采用正常 Toki 规则/事件租约、原操作及回执核验；确认金额匹配后停用该迁移活动。已经预留给 Toki 的历史行不计入 Hommio 可用余额，迁移状态和金额由实际回执或明确错误决定。旧积分来源继续供资格与分析对账。

`hommio_toki_activity_event` 新增 `last_delivery_error`、`delivery_attempts`、`last_delivery_at`。`hommio_finish_toki_event_diagnosed` 共用原租约与回执结算。明确拒绝、限流、供应商审批、未知写入及确认状态分别保存；仅明确授权拒绝且无回执的事件在同店重新授权后原操作可重新入队。`hommio_member_wallet_read` 与 `hommio_member_earn_actions` 合并身份、认领和实际钱包/任务读回，旧入口兼容匿名卡；新增函数和表仅 service_role 可访问，RLS 开启。

### 2026-12-23｜Community 品牌名称及 Survey 立即发布（本机，迁移未上线）

- [Community 签署迁移](../supabase/migrations/20261223100200_hommio_community_identity.sql) 不变更列。首次签署读取同一 customer_id 的 hommio_brand_setting.brand_name，缺失时按统一函数使用 Brand。hommio_accept_community_agreement 增加带末参数 p_brand_name 的重载，服务端提交审阅名称，签署事务锁行后比对，不同则 P0001 回滚。保留原七参调用。只写新签署的 hommio_community_agreement.brand_name，历史凭证及重新启用使用签署快照。
- [Survey 草稿发布迁移](../supabase/migrations/20261223100100_hommio_survey_publish_now.sql) 不变更列。新问卷选立即时，存草稿的 hommio_survey.starts_at 为 NULL。编辑器确认后 save + scheduled 由 API 使用服务端当前时间。列表确认发布经 publish 传入 p_data.startImmediately=true，仅当锁定行是 draft 且 starts_at 为 NULL，才在同一事务填 checked_at。保留 revision、结束时间、渠道、受众、题目及奖励校验，已有排期不覆盖。

### 2026-12-23 · Shopify 授权后补齐 Quikr 服务入口（本地，未上线）

[迁移 20261223090728](../supabase/migrations/20261223090728_hommio_fill_shopify_quikr.sql) 新增仅 service_role 可调用的 hommio_fill_shopify_quikr(bigint,text,timestamptz,text,text,jsonb)，不新增表和列。授权成功后服务端核对 Shopify 公开主域、页面正文、操作和 DTC 出站规则，传入品牌、店铺、授权时间、主域、追踪参数及通过验证的地址。函数按 customer_id 锁定并复核 customer_shopify_config 的 active、shop_domain、installed_at，hommio_tracking 的 dtc 和 tag，hommio_channel_content 的 dtc、storefront_grant_at 及已有主域。过期、跨店或参数不一致返回 0。

只写 hommio_quikr_link 的 dtc 渠道和 subscription、tracking、support 三个 shortcut。新行写默认 title，purpose 为 shortcut。冲突只更新 NULL 的 url，保留名称、意图关键词及商家已有地址。限该主域的 /pages/ 或 /apps/ 公开单段路径。返回实际写入行数。成功写入且该授权尚无主域时，同事务填 storefront_origin 和 storefront_shop_domain，沿用授权触发器校验及 24 小时刷新。服务端失效并重建当前品牌 DTC 的 Quikr 搜索快照。无历史扫描，不写授权、归因、Toki 或其他渠道。

2026-12-22 · F13 多品牌 OAuth。customer_klaviyo_config.scopes 继续记录供应商返回的实际授权。申请范围新增 profiles:write、events:write 和 events:read；旧五项授权须经品牌重新同意并回调才更新。

### 2026-12-23 · Shopify 服务入口生产迁移
仓库 20261223090728_hommio_fill_shopify_quikr.sql 已在生产登记为 20261223092252，函数体和角色权限回读通过。无需重复执行。

2026-12-23 · F09/F10 食谱奖励与积分核对。食谱发奖沿用现有操作、会员领取范围和账本。原生完读过早时返回 retryAfterMs 并保留票据，成功时按本次 operation_id 读取实际正额账本行。Toki 使用请求的 recipeId 匹配历史主题；同会员同食谱重放不新增奖励事件。报表在所选期间合计原生实发与同店 Toki 的已确认奖励，历史转入不重复计为新增积分。Open card 更新只读核验若两次相隔至少两分钟均读到同一已映射活动配置不符，记录 MAPPED_SETTINGS_MISMATCH 并允许 worker 在原活动上重新同步；事件发放继续使用独立的原操作与租约。

2026-12-23 · 正式 DTC 食谱默认统计。public.hommio_brand_setting.dtc_recipe_tracking 缺行或默认值为 true，显式 false 停用。普通 DTC 的正式登记卡经 hommio_dtc_recipe_observe 校验登记、渠道及品牌食谱发布后，按品牌和 view_id 写 hommio_recipe_view，opened_at、qualified_at 取服务端时间。已纳入 P0-A 的店或卡沿用原收据和权限。hommio_recipe_engagement 合并两路聚合。只向品牌返回食谱聚合值。

### 2026-12-28 · F09 独立码库存修复（本机，未应用共享库）
迁移 `20261228082500_hommio_shopify_unique_code_stock.sql` 调整 `hommio_refresh_shopify_coupons(bigint,jsonb)`，导入和刷新共用。独立码按各自的 `inventory.codes[].asyncUsageCount` 标记已用，共享码仍沿用整组上限检查。未新增字段。迁移本身不重写库存，后续完整同步才会按现有规则恢复由同步误停用且未用过的码，保留已领取、已核销和人工禁用状态。

### AM01 · 2026-12-29 Amazon 运营

沿用 customer.product_line 与渠道 Cookie。Amazon For You 按登录品牌和 amazon 读取 hommio_product 及 hommio_product_list_item，选择商品顺序经 hommio_publish_products 写回 position，不变更 DTC 集合。正式 Setup 不再查询 hommio_coupon 和 reorder_discount。历史券和促销数据不删除。hommio_event 在品牌、渠道及时间范围内按非空 sn 去重统计 outbound_jump 及跳转两次以上的卡。归因仅用 hommio_attribution_report 内完整、不重叠的报告，销售额和订单不映射个人。Quikr 沿用 hommio_quikr_link，公共服务入口不携带个人参数。无迁移。

### AM03 · 2026-12-29
Amazon 实卡按 customer_id、channel、box_id、sn 核对，读取 hommio_survey、hommio_survey_question 和该卡最近一份 hommio_survey_response，调用 hommio_sn_reward_surveys 校验受众。无个人账号、券或积分写入。每次匿名提交用同一 submission_id 一次插入多题，首行 id 由 SN、问卷和上一回提交标识稳定生成，主键冲突拦截并发重交，题版由现有触发器写入 survey_revision。Survey results 直接汇总答卷。商品曝光校验 hommio_storefront_home 后按 UUID 去重写 hommio_event（amazon、product_impression、properties.product_id 和 placement）。未改表结构。

### 2026-12-29 · AM04
Amazon Analytics 在同品牌同渠道下关联 hommio_survey_response、hommio_survey、hommio_survey_question，按 created_at 及统计窗口读取，排除 hommio_card.preview_channel 对应卡号。hommio_event 追加使用 tool_use 的 properties.tool，quikr_search 的 query、outcome、result_ids 和 quikr_open 的 search_id、candidate_id。hommio_visible_community_post 有行时已通过 enabled 条件，空时另查开启状态。不改表结构。836 的 QA-AMZ836-P0 社区展示测试条目为非官方测试夹具，评级字段仅测试显示，未获取或发布真实 Amazon 评论。

### AM06 本机 Amazon 沙盒
开发进程在仓库根目录的 .amazon-sandbox.sqlite 使用独立 sandbox_catalog 表。scope 为已登录品牌 ID 和用户 ID 拼接的主键，每人每品牌一件官方美国样品。product 是 ASIN、title、brand、image_url、product_types、classifications 的 JSON，synced_at 为 UTC 时间。banner、quikr 为本机预览选择标志，重复导入保留。无生产外键，不流向 hommio_product、投放或消费者数据。凭证不入库。

### AM07 模拟卖家批次
同一私有 SQLite 库新增 sandbox_batch(scope 主键, snapshot JSON 文本)。scope 沿用 AM06，snapshot.rows 为完整的隔离 hommio_product 快照，另有 stats（来源页数、详情批数、同步时间、场景和计数）、banner 与 quikr（可售商品 UUID 或 null）。模拟数据使用固定虚拟卖家 SBTEST01，身份来自登录作用域。每次写入只在本机 PGlite 事务内还原该快照、运行 20261203100259 原始 hommio_save_amazon_catalog 并读回。成功后才替换 SQLite 快照，下架清除相应选择，重置只清本作用域批次。正式 Supabase 库无新表、无测试写入。

AM09 沿用 AM06/07 私有 SQLite 数据，无正式表变更。Amazon 环境与商品源按品牌及用户保存在本浏览器 localStorage，默认生产。新建沙盒 Banner 改用按来源隔离的 sessionStorage 草稿，旧 SQLite banner 选择不再作为编辑入口。Quikr 继续使用本机 quikr 字段。

### 2026-12-29 AM11 卖家报价与自动刷新

迁移 20261229180000_amazon_stock.sql 在现有目录 RPC 内同时更新 hommio_product.amazon_offers。每个 ASIN 的 JSONB 数组按可售 SKU 和配送渠道记录 sku、channel、本站 B2C price（十进制字符串）、currency 和 quantity。缺值为 null，零保留，归档清空数组。时间沿用 catalog_saved_at。品牌后台 Amazon Products 读取 offers，旧行未同步前为空。AM07 隔离库追加执行此迁移。FBA 可配送量仅补全 Amazon 渠道缺值，无权限则未知。

hommio_amazon_poll(customer_id, account_id, claimed_at) 按品牌和卖家账号记录最近调度领取时间。仅 service_role 调用 hommio_claim_amazon_poll，14 分钟内抑制重复领取，为 15 分钟定时器留出调度偏差。失败不修改成功版本 hommio_amazon_catalog_sync。先迁移再启动生产常驻进程，AMAZON_AUTO_SYNC=false 可停用自动任务，手动同步独立。

### 2026-12-30 AM12 Amazon Attribution

迁移 `20261229183000_amazon_attribution.sql`。仅服务角色可访问新增表与 RPC，品牌管理员经 Amazon 渠道鉴权，客户编号由会话提供。

- `hommio_amazon_ads_source` 按 customer_id、market、campaign 唯一。profile 指 Amazon Ads profile ID，secret_ref 引用独立 LWA 授权，生产须启用 Supabase Vault。next_poll 是下一次领取时间，多实例按原值条件更新，last_success 和 last_error 记录检查结果。断开清除调度及密钥，保留报告。
- `hommio_amazon_attribution_daily` 按 customer_id、market、campaign、day、ad_group 唯一。currency、sales 和 purchases 表示推广商品当地币种销售额和购买次数。origin 记录 csv、xlsx 或 api，started_at 用于拒绝延迟旧结果。无 SN、买家或订单标识。
- `hommio_import_amazon_attribution` 在一个事务中锁定品牌，复核 API 来源，按报告中实际出现的活动日替换该站点完整广告组集合。同日混币、旧报告重叠或冲突则回滚。按品牌日汇总到 `hommio_attribution_report`，channel=amazon、source=amazon_attribution、sample=false、period_start=period_end。attributed_revenue 和 attributed_orders 供原 Analytics 查询。缺失日期保持原状，零值覆盖。跨天混币沿用 Analytics 不合计销售额的规则。
- 手动文件为单工作表 XLSX 或 UTF-8 CSV，2 MB 内。使用 Date、Campaign ID、Ad Group ID、Currency、14-Day Product Sales、14-Day Purchases。每次一个市场及一个活动，按日给全量广告组，无汇总行。日期 YYYY-MM-DD，金额无符号且小数点分隔。手工和 API 请使用一致的活动 ID。当前只导入这两项指标。参考 [Amazon 列定义](https://advertising.amazon.com/help/GCJNVSR57T9BHPVJ)。
- 生产常驻进程 NODE_ENV=production 按分钟扫描，每个已连接来源 6 小时一次，AMAZON_ATTRIBUTION_SYNC=false 可停用。取 [Amazon Attribution](https://advertising.amazon.com/API/docs/en-us/guides/amazon-attribution/how-to) PERFORMANCE / ADGROUP 最近 30 个工作区自然日。无返回行时不冲销历史。报表存在延迟及隐私遮蔽。需先应用迁移并取得有 Attribution 权限的 Ads profile 和 LWA 刷新凭据。
- 本机沙盒入口 /dev/amazon-sandbox/attribution 使用按品牌和管理员划分的进程内 PGlite，运行同一迁移，不连接线上库。重启清空。Sandbox 的 Analytics 仅替换归因相关显示，其他业务指标沿用原工作区。

### 2026-12-30 AM13 Amazon Ads 管理员授权

在 AM12 后应用 20261230094500_amazon_ads_consent.sql，依赖现有 fc_vault_store_secret、fc_vault_resolve_secret、fc_vault_delete_secret。新表 hommio_ads_consent 仅有 ticket（品牌、管理员、随机浏览器凭证以及授权阶段或 state 的 SHA-256 摘要）和 expires_at（10 分钟）。仅服务角色调用 hommio_ads_consent_ticket 的 save、read、take 和 purge。授权验证参数及待选择的凭据以 HOMMIO_ADS_PENDING_ 前缀暂存 Vault。take 在事务里消费并删除，生产进程每 5 分钟清理过期项。浏览器短期凭证使用 HttpOnly、Secure、SameSite=Lax。

平台完成 Amazon Ads API 和 Attribution 准入后，在服务端配置 AMAZON_ADS_CLIENT_ID、AMAZON_ADS_CLIENT_SECRET 和 AMAZON_ADS_REDIRECT_URI。第三项为与 Brand Hub 同源的 HTTPS 地址，路径 /api/admin/amazon-attribution/callback，必须与 Login with Amazon Allowed Return URLs 完全一致。使用 advertising::campaign_management 及 PKCE，调用范围为账户和报告读取。未配置平台应用时可使用品牌自己的 Ads 应用凭据，或手动上传报告。正式使用须配置 SECRETS_PROVIDER=supabase_vault。禁止在前端构建、日志和仓库中放置密钥。

授权后按区域列出支持的 Ads profile，选择账户后从最近 30 日 Attribution PERFORMANCE 报告提取活动标识，用户确认后才调用 AM12 授权校验和首次同步。账户仅一个时自动选择，活动未出现时允许手填。仅回传候选账户和活动 ID。连接成功后沿用 hommio_amazon_ads_source 的授权引用与调度规则，断开移除本地凭据及调度，历史报告保留。详情见 [Amazon Ads 授权说明](https://advertising.amazon.com/API/docs/en-us/guides/account-management/authorization/authorization-grants)。

### 2026-12-30 AM14 自动 Attribution Tag

AM12、AM13 后执行 `20261230095500_amazon_auto_tags.sql`。授权确认未指定活动时按 Ads profile 的站点、seller 及品牌生成稳定 campaign。服务端读取 [Amazon Attribution 发布方与非宏模板](https://advertising.amazon.com/API/docs/en-us/guides/amazon-attribution/how-to)。默认只接受唯一名为 HOMMIO 的非宏发布方。平台可用 AMAZON_ATTRIBUTION_PUBLISHER_ID 指定 Amazon 为本平台确认的 ID，仍校验发布方列表及模板。缺少资格或模板不明确时不创建自动来源。指定已有活动仍可按 AM13 只读报告。

- hommio_amazon_ads_source 新增可空 text 字段 seller_id、publisher_id、tag_template，自动来源三项同时写入。每品牌、站点、卖家至多一条启用的自动来源。凭据继续存 Vault，模板不包含凭据。
- hommio_amazon_auto_tags(bigint) 只授权 service_role。按同品牌、卖家、站点关联 active 的 reorder_selling_account，GB 映射 UK。读取 storefront_url，仅返回有 secret_ref、next_poll 的模板。hommio_for_you_presentation 在 Amazon 请求中增加 amazonAutoTags，由服务器生成出站链接。断开清空授权引用与调度，后续请求不再应用该模板，既有报告保留。
- 继续由 AM12 报告导入函数归并销售额和购买次数。模拟数据存于隔离 PGlite，不接入线上报表。实网验收需确认 Amazon 已开通平台发布方及品牌权限，并在报告可见后按活动核对后台金额和购买次数。

AM15 重测沿用本地 sandbox_batch，模拟目录请求带 X-Sandbox-Session 为 replay 时的 scope 追加 :replay，按品牌和登录人共用一份练习目录。重新开始只清空练习目录。授权状态和演练开关在本标签页 sessionStorage 中，End test 恢复原目录。生产表与官方样例不参与。

### 2026-12-30 AM16 Amazon 卖家状态与商品目录

GET /api/admin/products?channel=amazon&view=amazon-sources 的每个有效卖家来源新增 count 和 syncedAt。listAmazonCatalogSources 将凭据状态与 hommio_product 统计并行读取。按登录品牌 customer_id、channel = amazon、status = active、amazon_selling_account_id、amazon_seller_id 和 amazon_marketplace_id 过滤，返回精确行数和这些行中最新的非空 catalog_saved_at。这个时间代表当前有效目录最近保存时间，空目录无时间，不代表独立的同步任务历史。统计不可用时不显示未知数量。无迁移。授权与同步继续分两次请求，仅在明确提交 Connect and sync 且验证成功后启动首次同步，重试同步无需再交凭据。

模拟连接、商品和预览沿用 AM06、AM07、AM09、AM15。卖家数量来自本地有效行，时间来自本地批次或官方样例的同步记录。模拟 Ads 连接清单按品牌与登录人保存在开发服务内存，报表写入隔离 PGlite。模拟授权、同步、停用只走本地开发接口，不读写正式凭据或正式归因表。Analytics 仅在模拟归因的购买次数与销售额旁标识 Sandbox。

### 2026-12-30 AM17 授权与首次商品同步分开

取代 AM16 中授权后立即导入商品的行为。Amazon 设置提交 amazon-connect，只验证访问权限、保存凭据并重新读取卖家状态。前往 Products 只读取现有目录，用户点击 Sync products 后才提交 amazon-sync。模拟授权不再紧接 batch 或 sync 请求。

正式后台周期刷新在领取 hommio_claim_amazon_poll 前按 customer_id、selling_account_id、marketplace_id 和 seller_id 查询 hommio_amazon_catalog_sync.started_at。没有匹配的成功记录或读取失败时跳过，不会因授权就自动开始首次导入。原 hommio_save_amazon_catalog 事务成功后即有对应记录，即使首次导入为零件也保留后续刷新。既有同步目录沿用原周期与互斥控制，无迁移或回填。此规则不涉及 Amazon Ads 或 DTC。

### 2026-12-30 AM19 Amazon Ads 来源与最近同步状态

继续按 AM12–14 读取 `hommio_amazon_ads_source`。以 id 选择单条来源，按 market、profile 和 seller_id 或 campaign 显示身份。next_poll 为空代表已断开，last_success 是最近一次成功检查时间。刷新令牌明确返回 invalid_grant 时，last_error 记录固定的授权失效提示，界面提供重连。通用请求错误保留重试入口。错误提示不保存 Amazon 原始响应。断开操作沿用既有行为，保留历史报表。合并后的导入入口仍按文件分别提交 csv 或 xlsx，数据库归并规则、调度、权限和结构不变。

### 2026-12-30 · AM23 · Amazon Community 评价可见性

迁移 [20261230133000_amazon_community_visibility.sql](../supabase/migrations/20261230133000_amazon_community_visibility.sql) 仅在隔离 PostgreSQL 验证，本次未对共享库执行。新增 `hommio_community_post.amazon_hidden boolean not null default false`。历史评价默认保持原来的可见性，隐藏不删除原文、商品引用、历史互动或收藏。

- 管理库视图 `hommio_amazon_review_library` 使用同一品牌和 Amazon 渠道下已启用的 `hommio_community_setting`、评价及匹配的 `hommio_product`。限定来源 amazon_review、类型 review、4 或 5 星、非空正文，排除原有演示地址。包含可见和已隐藏两组，以及商品标题、地址、图片、价格、标签。只向服务角色授权。
- GET /api/admin/community?view=live&channel=amazon 按登录品牌分批读取管理库，返回 reviewVisibility 和每条 amazon_hidden。旧库缺少视图时回退到原有可见清单并关闭隐藏操作。配置编辑者在同一路径 POST 动作 set-review-hidden、评价 UUID 和布尔 hidden，服务端从会话取品牌，调用仅服务角色可用的 `hommio_set_amazon_review_hidden(bigint,uuid,boolean)`，在同一事务核实品牌授权和合格评价。失效返回 409。
- `hommio_visible_community_post` 仅 Amazon 分支排除隐藏评价。实卡有无社区入口、信息流、收藏资格、消费者预览及 Analytics 的当前可见库存随之更新。历史曝光与点击按发生时间保留，DTC 分支条件不变。
- 4180 开发环境的 Sandbox 仅读取原隔离商品目录，按 ASIN 派生模拟评价，操作状态、收藏和带时间的互动只保存在当前浏览器，键按品牌、登录人、来源区分，练习使用标签页 sessionStorage。没有新增正式商品、评价或事件写入。重置模拟批次或重新开始练习时清除对应作用域的 Community 状态。

### 2026-12-31 AM24 Amazon 第三方 Affiliate 合作

[20261231090000_affiliate.sql](../supabase/migrations/20261231090000_affiliate.sql) 在隔离 PostgreSQL 验证，未应用到共享库。依赖既有 customer、hommio_product 及 20261203100259 的 Amazon 目录字段。AM11 商品和 AM23 社区迁移仍独立。AM24 无需 AM12–14 的 Ads 表。历史迁移及报表保留，按目录全量执行仍会包含旧迁移。先应用 AM24 再部署依赖接口，正式环境切换前确认旧连接已妥善断开及临时凭证清理。

| 表 | 字段及约束 | 用途 |
|---|---|---|
| hommio_affiliate_partnership | id uuid PK，customer_id → customer.id，market 两位站点，platform，status (pending/active/paused/ended)，partner_id，dashboard_url，link_host，created_at，verified_at | 每品牌站点最多一条未结束记录。仅运营确认后可用。结束后保留原平台报表地址。 |
| hommio_affiliate_link | (partnership_id → hommio_affiliate_partnership.id, product_id → hommio_product.id) 联合主键，affiliate_url，verified_at | 保存完整推广链接。商品删除级联删除映射。原始商品 URL 不变。 |

两表启用 RLS，表与下述函数仅授予 service_role 业务权限。AM25（2026-12-31）取代 AM24 的品牌申请。GET /api/admin/affiliate 只读当前会话品牌，隐藏内部 pending。平台邀请及条款在签约前通过邮件和第三方平台确认。运营用 create 创建内部记录，publish 后品牌在 Analytics 打开已配置的报表。AM26 取消 Settings 展示，内部启用状态不能证明第三方平台状态。

1. 运营按品牌、站点、卖家导入完整 CSV。hommio_affiliate_publish 锁定相应合作，在同一事务内替换该卖家映射，按 Amazon 在售 ASIN 匹配。缺少匹配或域名不符则回滚。平台或身份变更先结束旧合作。
2. hommio_affiliate_links 按品牌和市场关联当前 active 合作与在售商品。服务端结合 hommio_amazon_catalog_offers 的卖家和状态核验，向商品、Banner 和 Community 购买入口仅下发匹配的最终地址，不叠加 Tag。暂停、撤掉映射或读取失败时，有效商品返回原地址。Quikr 不附加推广。URL 的远端失效需人工发现和停用。
3. Amazon Analytics 的 sales=external 不读取 hommio_attribution_report，历史读取能力保留。设置保存不再写入未提供的 reorder_brand_settings.attribution_ready、brb_ready。没有新增销售额、佣金或 BRB 字段。

#### 运营操作

使用已配置服务端环境的 [scripts/affiliate.mjs](../scripts/affiliate.mjs)。不得将服务角色密钥放入 CSV。示例使用虚构域名和卖家。先在平台人工核对合作方、磁贴导流许可、站点、每条链接最终到达的 ASIN 和卖家。报表入口应是稳定的 HTTPS 页面，不带会话、查询参数或凭据。一个合作使用一个核验过的推广域名。

```csv
asin,url
B000000001,https://partner.example/offer1
```

```sh
node --import tsx scripts/affiliate.mjs list --brand 41
node --import tsx scripts/affiliate.mjs create --brand 41 --market US --platform Levanta
node --import tsx scripts/affiliate.mjs publish --brand 41 --market US --platform Levanta --seller S1 --partner HOMMIO --dashboard https://app.levanta.io/ --host partner.example --file links.csv
node --import tsx scripts/affiliate.mjs review --brand 41 --market US --platform Levanta --seller S1
node --import tsx scripts/affiliate.mjs disable --brand 41 --market US --platform Levanta --seller S1 --asin B000000001
node --import tsx scripts/affiliate.mjs pause --brand 41 --market US --platform Levanta
node --import tsx scripts/affiliate.mjs end --brand 41 --market US --platform Levanta
```

写操作默认预演，加 --apply 才执行。publish 会替换指定合作和卖家的整批映射，文件中省略的旧商品会失去推广链接。首次发布或暂停后重新发布会将整个站点合作启用，包括其他卖家的已有映射。review 列出缺少有效映射的在售 ASIN。disable 只移除指定商品的映射。pause 暂停该站点合作，end 结束合作并允许运营创建新平台记录。所有变更在消费者下次请求时生效。工具不会主动访问外部推广链接。
