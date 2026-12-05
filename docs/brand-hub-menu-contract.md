# Brand Hub 菜单与正式磁贴的数据合同

2026-12-02 · 品牌运营、履约、后端和消费者端共同使用。本文记录已确认的产品规则，并区分今天的实现和下一步的改动。文中的“建议”需要产品选择或工程评审后才成为实施规格。

## 本次依据

- 原品牌项目已快进至 [GitHub main 提交 36d1386](https://github.com/FridgeChannels/Hommio-brand-hub/commit/36d13864a239c48c4b18eebdb146d70e0358373e)。新增的 V1.1 在 [docs/design/brand-hub-v1.1](design/brand-hub-v1.1/README.md)；线上服务对应的 Admin 仍在 src/dashboard。两套界面的操作不能混为一谈。四份双方都改过的文档保留双方内容，其他 65 个本地改动或新增文件通过内容校验。下文“工作区”指含之前消费者对接的实际开发目录。
- [侧栏与实际地址](../src/dashboard/lib/brand-admin-nav.js) · [页面分派及设置子页](../src/dashboard/components/admin.jsx) · [品牌接口入口](../src/index.ts) · [正式磁贴接口](../src/api/consumer-cards.ts) · [两个端的 HTTP 合同](consumer-integration.md) · [线上逐字段字典](brand-hub-field-dictionary.md)。
- 数据库为 fridgechannel 的 public schema。核对了 44 张 hommio 业务表、1 个 hommio 视图和 31 张复用或供辨别的既有表，共 764 个字段。另只读调用首页查询：MOSH 824 测试卡返回 5 个不同的 Campaign ID、5 张 Banner、5 个独立商品。824 的已登记 Amazon 卡为 0。本次没有对营业品牌执行打开即补样例的后台请求；独立 Chrome 离线打开 V1.1 的 21 条入口，检查实际页面标题，包含订单详情、发布、消费者预览、资源、分析及设置。此次浏览器检查覆盖路由渲染，逐个按钮的持久化依据为代码与表结构。

## 一张卡从哪里来，用户使用后数据到哪里去

1. **品牌和渠道。** 后台登录以 `customer.auth_user_id` 解析 Hommio 品牌 `customer.id`。品牌采购一笔 `order`，明细在 `order_item`，交付在 `fc_order_fulfillment`。订单以 `hommio_order_channel(order_id,customer_id,channel)` 明确 DTC 或 Amazon。零售顾客、Shopify 订单、品牌采购订单是三种不同对象。
2. **履约和实物。** 一笔采购订单下有多行 `hommio_box`，一个箱子下有多行 `hommio_card`。箱规一般为 1000，可由履约方配置。生产主档 `magnet` 记录实物，登记表经 `(magnet_id,customer_id,sn)` 校验同一实物、品牌和 SN，并记录 `box_id`。导入以 `hommio_register_box` 预检再确认，保留 `hommio_card_import.source_ref/serials`。已登记 SN 全局唯一。**DTC 和 Amazon 都无需在装箱时给 SN 指定 ASIN。**
3. **品牌配置。** 箱子只参与圈选；品牌可按当前渠道投放全部登记卡，含仓内和已发出的卡，也可选箱或按真实行为过滤。 目录商品、活动、资源和运营设置属于品牌，渠道相关资源再加 `channel`。Amazon ASIN 表示目录中的商品，可用于商品/评价等关联；在将来有真实行为证据时才可能成为行为筛选条件。当前的 `amazon_asin` 维度缺少经过确认的行为语义和生产来源，先从可交付的受众条件中排除。不能把“收到磁贴”“查看某商品”“购买某商品”合并成一个事实。
4. **打开和展示。** `/p/:sn` → `hommio_card_context` → 品牌、箱子、订单渠道 → 对应菜单和内容。DTC 为 For You、Shopping List、Quikr、Community、Coupons。Amazon 为前四项。品牌配置筛选范围，后端按每张卡上实际拥有的维度决定是否展示。已发布、在有效期内且可展示的一条 Campaign 对应一张 Banner；匹配 5 条展示 5 条，3 条展示 3 条。无可展示活动时才使用已配置的渠道默认 Banner。
5. **家庭记录和个人登录。** 清单、收藏、卡积分、卡券都按品牌和 SN 归属。DTC 顾客登录只为当前浏览器和这张卡增加 Shopify 身份。同一张卡换手机，家庭记录共享，另一部手机不会继承个人会话。Shopify 商家授权、顾客登录、Klaviyo 授权与顾客同步各自验收。
6. **行为、画像与分析。** 服务端确定品牌、SN、渠道，写 `hommio_event(name,occurred_at,properties)`。可复现的规则才从事实得到 `hommio_dimension_value(customer_id,sn,dimension_key,value,observed_at)`。维度名和可筛选渠道来自 `hommio_dimension_def`。清单增删已维护当前食材维度；点击商品、购买、会员等级等分别需要事件、来源和有效期，不能从页面访问或设备型号推断顾客身份。iPhone 与其他设备适用同一套规则。分析读事件/归因报表，提取画像的过程不反向改写原行为。

## 以消费者体验为准的 Brand Hub 菜单验收清单

按 V1.1 品牌后台菜单顺序核对。先在登记卡 `/p/:sn` 确认可见、可用的业务结果，再倒查应由哪个菜单配置、哪些字段负责保存、消费者操作怎样回写、品牌在哪里读回。采购、履约和账号类菜单直接验证它们给消费者流程提供的前置条件。下面的勾选框表示整项真实验收。括号注明仅已取得的证据。正式接口和字段详情见本文后面的对照及[字段字典](brand-hub-field-dictionary.md)。

每个菜单记录运营账号和渠道、保存前后主键与字段、刷新读回、实卡 SN 和手机端操作、跨品牌或渠道负例，以及回写的表和品牌读取位置。读页面只查询已有记录。没有可用外部来源时保留待验，并标明原因。页面直达和点击切换分别计时到对应非空业务字段可见；本版目标各 1 秒。

### 品牌后台首页与 Orders

- [ ] **Dashboard / Setup Status。** 新品牌的实卡能解析到正确渠道并打开可用功能。品牌只读检查订单、已登记卡、目录、活动及连接，分别取 `order`、`hommio_box`、`hommio_card`、`hommio_product`、`hommio_campaign` 与实际连接配置。验证未连接、空目录、读取失败和真实可用四种状态，检查刷新及页面访问未新增业务行。
- [ ] **Orders → Order list / details。** 消费者入口要能把登记磁贴归到正确渠道。品牌在 `/brand/orders` 查看真实购买数量、签样与交付；正式读 `order.quantity`、`order_item`、`hommio_order_channel.channel`、`hommio_order_design` 与 `fc_order_fulfillment.status`。品牌在此只读，履约维护另有权限。拿订单、箱、卡实际关系核对，另测缺渠道的兼容订单与跨品牌订单。

### 运营配置

- [ ] **Batches / Show SN。** 手机凭 SN 确定归属与功能；选中一个或多个箱可作为 Campaign 条件。品牌在 `/brand/magnets/batches` 看箱号、容量及 SN，履约按权限登记，写 `hommio_box.capacity`、`hommio_card.box_id/magnet_id/sn` 和 `hommio_card_import`。运营圈箱写活动的 `hommio_audience_rule.box_id`。验同箱命中、同渠道其他箱未命中、跨品牌或渠道登记被拒、无 ASIN 的 Amazon 卡可识别。
- [ ] **Campaigns。** For You 根据当前渠道、有效期和这张卡的事实展示全部命中活动，每条一张图、一个商品或 HTTPS 活动页。品牌在 `/brand/magnets/campaigns` 创建并发布，写 `hommio_campaign.channel/starts_at/ends_at/status/priority`、`hommio_audience_rule`、`hommio_content_block.payload`；购物项变化由消费者写 `hommio_list_item` 并维护 `hommio_dimension_value`。核对条件圈选、整个渠道、首页独立选品、跳转、边界和读回。（QA 824 已验 DTC coffee 条件发布、已购及移除后变化；全渠道配置入口、跨品牌/渠道真卡与 1 秒仍待验。）
- [ ] **Preview & publish / Consumer preview。** 品牌指定 SN 后，应预览到该卡按同一规则会显示的活动、商品和导航。查看读取与正式卡相同的活动、规则、内容块、商品和渠道默认配置；确认发布才写活动事务。验预览前后 `hommio_event`、领券分配和购物清单均无新增；对照实卡截图和目标链接，并验证未授权 SN。（现有正式页能复核已存配置，按 SN 的预览和草稿隔离待验。）

### Resources

- [ ] **Products。** 手机显示同品牌同渠道的实际商品、图片、价格和可用购买去向。品牌同步目录写 `hommio_product.external_id/title/image_url/price` 等；保存首页选品与顺序写 `hommio_product_list`、`hommio_product_list_item.product_id/position`；默认图与公开 Shopify 店铺设置写 `hommio_channel_content` 及渠道默认内容。验授权同步、重试无重复、撤架、人工排序保留、另一渠道不串商品。（QA 卡已读到独立商品列表；真实同步、失败保留和 Amazon 目录未验。）
- [ ] **Quikr。** 持卡人看到当前渠道的快捷入口，搜索结果可确认再跳；Amazon 无券入口。品牌在 `/brand/resources/quikr` 保存 `hommio_quikr_link.shortcut/purpose/title/url`，索引读取或更新 `hommio_quikr_document.entries`。实际搜索与跳出分别核对 `hommio_event.name/properties`。验改链接后同卡读回、无目标状态、品牌预览与实卡一致。
- [ ] **Survey。** 符合受众的手机可答有效问卷，重复提交按规则处理。品牌在 `/brand/resources/surveys` 保存 `hommio_survey`、`hommio_survey_question`、`hommio_audience_rule`；消费者回答写 `hommio_survey_response.submission_id/question_id/sn/answer`，Results 回读原题和原答。先验已答原卷保护、复制和并发，再验正式消费者入口及 DTC 奖励。（已在隔离库复现旧编辑会删除答案。）
- [ ] **Community。** 手机读取本渠道帖子并可按卡收藏；Amazon 只展示本品牌 Amazon 商品的合规好评。DTC Discovery 写 `hommio_community_setting.discovery_criteria/discovery_revision` 并生成 `hommio_community_discovery_run`，Hommio 管理 `enabled`。回传写 `hommio_community_post`，收藏写 `hommio_community_save.sn/post_id`。验保存回显、内容回传、重复与跨品牌渠道隔离、同卡收藏及错误商品不关联。
- [ ] **Points（DTC）。** 手机完成合格动作后能看到账本余额变化。品牌在 `/brand/resources/points` 保存 `hommio_brand_action` 的开关、分值与上限，适用档位读 `hommio_action_tier_reward`；实际结算写 `hommio_point_ledger` 或有合同的外部动作报告。以同一个操作 ID 对回事件、积分和券包，验重试、封顶、Amazon 无积分入口。
- [ ] **Coupons / Segment coupons。** DTC 访客同卡查看券和门槛；符合条件时领取，另一张卡不能继承。同渠道维护 `hommio_coupon`、`hommio_coupon_unlock.points` 与钱包设置；真实码和状态读写 `fc_coupon_campaign/code/assignment/redemption` 四张表。逐项验库存、门槛、幂等领取和真实核销。个人分群另验证 Klaviyo 和本机授权。Amazon 后台若保留旧运营入口，仍需验正式 Amazon 卡四项导航及券深链回退。
- [ ] **Membership（DTC）。** 访客能使用卡记录，可选 Shopify 登录只给本手机、本卡增加本人身份。品牌在 Integrations 配店铺及顾客客户端，读写 `customer_shopify_config`，登录写 `hommio_device_oauth/session`；Toki 状态另读 `hommio_integration`。双手机验同卡记录共享、身份隔离、取消、退出和换卡。会员等级与挂载等外部合同确认后再验。
- [ ] **Shopping list。** 手机可读写本卡真实清单；菜谱可共用，商品搭配按品牌和渠道。品牌菜单写 `hommio_recipe`、`hommio_recipe_ingredient`、`hommio_recipe_channel` 和 `hommio_recipe_product_pairing`。搭配引用同品牌同渠道的真实目录商品。消费者添加、勾选和移除写 `hommio_list_item`、`hommio_list_operation` 并更新当前食材维度。验双手机、修订冲突、同名商品、跨渠道隔离及从清单返回 For You。（已在隔离 PostgreSQL 用正式页面验证发布、别名匹配、按钮和回写；共享库迁移及真实 QA 824 菜谱待验。）

### Analytics

- [ ] **Overview / Conversion / Quikr / Utility / Belonging / Rewards / Business。** 品牌用实际消费者操作回查指标。按同一批 QA 操作核对 `hommio_event` 的 SN、渠道、时间和操作 ID，再与问卷提交、收藏、积分、发券和来源归因分别对账。检查同卡多设备合并、一次操作重试去重、无报告与零值的区分、不同渠道不串数据。只有外部报告中的订单及金额进入可核实收入，布局归属确定后再验保存。

### Settings

- [ ] **Brand identity。** 手机实际展示的品牌名、标志和颜色应有清楚的后台写入来源。当前品牌资料维护 `magnet_brand_param`，正式卡品牌名读取 `customer.nickname`；券包专用图与商店入口另写 `hommio_brand_setting.wallet_logo_url/wallet_shop_url`。确认公开品牌名维护位置，验存值、清空回退、另一渠道/品牌以及卡端显示。
- [ ] **Integrations → Shopify / Klaviyo / Toki / Amazon。** 商家授权决定商品和渠道功能是否可用，顾客登录另验同卡回跳。检查 `customer_shopify_config`、`customer_klaviyo_config`、`hommio_integration` 与 Amazon 卖家配置。用指定 Shopify 测试店和独立 QA 顾客验证商户授权、顾客登录、Klaviyo 实际同步三个结果。未配置的能力显示实际状态。
- [ ] **Account。** 品牌登录、角色和退出控制后台配置权限。按认证用户解析 `customer.auth_user_id`，核对只读账号和另一品牌均无法写入，后台退出后消费者卡记录及本机关联独立。
- [ ] **Tracking（Amazon；DTC 在 Shopify settings）。** 手机实际购买跳转使用本品牌本渠道的追踪配置。核对 `hommio_tracking.customer_id/channel/tag` 和最终 URL，保留必要的变体和折扣信息，并验缺配置、错品牌、错站点及安全限制。退出点击事件和外部归因订单分别查回。

### 独立入口

- [ ] **Protein bars / 历史深链接。** 专用入口以已授权的专用商品系列验只读隔离，普通品牌菜单与正式磁贴按本卡解析数据。核查该入口能否访问、是否写库，以及退出后普通菜单仍能读取自身配置。独立演示数据不计入上述业务链路的验收。

## V1.1 菜单逐项对照

以下按实际 4178 菜单排列，是后续去掉 mock 的开发目录。页面通用存储由 hub.js 管理，键带 `hommio.brand.v11.` 前缀。多数操作改浏览器记录。正式的后台接口与两端共享的数据合同列于下文。路径相对 `/brand`。以下“补”表示还需要设计或实现；表名出现在目标栏不表示该页面已接库。

| 新菜单 / 实际操作 | 真实读取来源 → 确认或保存时的去向 | 接入前必须变更或验收 |
| --- | --- | --- |
| Dashboard，`dashboard`。查看首次配置、导入任务、日常订单及家庭指标 | 首次配置从下属资源的真实连接和可用行派生；日常读 order、hommio_box/campaign、hommio_event 和 hommio_attribution_report | 移除浏览器 setup 标志作为完成依据；导入成功后重新读取。无授权、空目录、读取失败分别展示 |
| Orders → Order list / details，`orders[/:id]`。查数量、单价、金额、9:16 正反签样、发票、付款、进度和物流，点击箱号 | order、order_item、hommio_order_design、hommio_order_channel、fc_order_fulfillment、hommio_box/card；有权限的已记录财务与物流明细另读 payment、finance_handoff、shipping_address、fc_order_fulfillment_event 等。品牌在本页只读 | 使用同一订单及租户；按实存的正反面分别展示，缺发票/付款/签收信息留空。Hommio 采购与消费者购买分别统计 |
| 运营配置 → Batches / 单箱 / 多箱 Configure / Show SN，`magnets/batches` | order → hommio_box → hommio_card → magnet，读数量、箱号和 SN 归属。选一箱或多箱后进入 Campaign，在 hommio_audience_rule 写 batch 条件；履约写入仍走登记事务 | **已定：箱子只用于圈人。** 原型 `mx.batch.*`、`mx.batchdraft.*` 的六模块及“发布箱体验”不得迁移成一套内容主档。建议保留多选和查看 SN，把配置入口改为“为所选箱创建 Campaign” |
| 运营配置 → Campaigns / Workspace，`magnets/campaigns`。创建、受众、设计、预览、排期、暂停 | hommio_campaign 保存品牌、渠道、档期、状态、优先级；hommio_audience_rule 保存受众；hommio_content_block 的一条 hero 保存设计及单一目标。草稿与线上内容需隔离，现发布事务可复用 | **已定：列出所有命中活动。** 移除“唯一胜者/重叠阻断”、多商品与六模块覆盖。接受“本渠道全部卡”。现编辑器拒绝空规则，需增加明确全量选项；优先级只排序。预览的较小数字优先与现合同较大数字优先相反，统一后再迁移 |
| 运营配置 → Preview & publish / Consumer preview，`magnets/publications`、`magnets/preview` | 已发布预览用同一 hommio_home；草稿预览在授权服务端叠加草稿后按同一算法计算，只读。展示 SN、归属、有效 Campaign 列表、每张图的来源与独立商品列表 | 预览脚本目前指向固定局域网消费者首页，只通信外观。实际验收须定位目标 SN，模拟严禁写 open_card/领券等正式事实。遵循 D22 只保留草稿和当前发布态，无需历史版本 UI |
| Resources → Products，`resources/products`。DTC 同步、检查、确认导入；Amazon 按账户、站点查 ASIN | 正式目录 hommio_product；店铺授权或经核对的 Amazon 目录可作为生产来源。按稳定来源 ID 幂等更新。一项可售商品与一张实物 SN 各自独立 | 原型的导入确认只更新浏览器。DTC 直接列表和深链详情按 D19；批量同步保留人工推荐排序。Amazon 多卖家/站点同 ASIN 的归属在现 (品牌,渠道,external_id) 键下不够，需补卖家站点映射或确认单账户范围。首页选品保留旧工作区独立编辑入口 |
| Resources → Quikr，`resources/quikr`。找商品、找券、订阅、查物流、售后；维护关键词与覆盖值，恢复自动结果 | hommio_quikr_link 保存品牌渠道链接，hommio_quikr_document 存可检索条目；商品、券分别回读当前卡可见数据 | 原型对单目标区分自动发现值、人工覆盖、关键词；实表只有 title/url/purpose/shortcut。补目标键、来源、人工关键词、可选覆盖、验证与发现时间；清空覆盖只回退该目标。原型售后允许邮件草稿，现正式服务链接只收 HTTPS，邮箱渠道待选。Amazon 去掉找券 |
| Resources → Survey（列表、编辑、预览、Results），`resources/surveys[/…]` | hommio_survey + question + audience_rule，正式回答写 response；以 submission_id 区分提交，以 SN 统计填写卡。DTC 奖励读该问卷的策略，Amazon 无积分 | 预览存本地草稿、用途/内部备注、五态、完成条件；现表欠明确生命周期/完成条件等。Active 只读，有答卷的问卷复制成新 ID 后编辑；生产需原子保存，保护原题及答卷。试答不计入统计 |
| Resources → Community，`resources/community`。Discovery、Content Library、Consumer Preview | `hommio_community_setting` 管授权和 DTC 规则，`hommio_community_discovery_run` 保存任务，`hommio_community_post` 存来源和可选商品，`hommio_visible_community_post` 投影至消费者，`hommio_community_save` 由持卡人写 | 正式 DTC 按规则接口回传；品牌手工审核、隐藏和变更关联商品另需正式写入规格。Amazon 只显示本品牌 Amazon 商品、有正文的真实高星评价 |
| Resources → Points（DTC），`resources/points`。编辑计分方式、动作规则、问卷得分范围和券积分门槛，统一发布 | hommio_action_def → hommio_brand_action / hommio_action_tier_reward；问卷积分归 hommio_survey；券门槛归 hommio_coupon_unlock；实际发分用 ledger 或外部动作报告 | 保留最新三块布局。单日完成次数、单日积分、每卡总积分为三个口径，现字段无法全表达。补日限字段、时区与一次结算键；一键发布须原子保存。Coupons/Survey 的入口应读取同一份策略，避免双写覆盖 |
| Resources → Coupons（前台 DTC），`resources/rewards`。Shopify/Excel 导入、码池同步、撤回、生成、设置额度 | hommio_coupon 是来源目录；fc_coupon_campaign/code/assignment/redemption 管真实码、分配和核销；门槛读写 hommio_coupon_unlock；额度与真实码库存分别核算 | 正式 source 枚举尚无 Excel。明确 Excel 是来源券码导入还是新建券；不得把导入行自动等同店铺可核销折扣。分配过的码是否可撤回要保护在用户钱包中已可用的权益；已核销绝不覆盖 |
| Coupons → Segment coupons，`resources/segments`；Amazon 后台 Import / Manage promotions | DTC 全店/分群配置沿用 customer_packages、klaviyo_segment、fc_segment_coupon_config、fc_coupon_campaign_segments 与 FC 活动。Amazon 旧运营的账号、目录版本、优惠导入及码池在 reorder_selling_account/product_version、reorder_discount/import/product、reorder_claim_code（完整表名见字典） | 全店券可按 SN 解锁；个人分群适用条件需绑定本机身份核验。Amazon 后台运营是否保留可与消费者分开，任何 Show on FC 控件本版均不得向 Amazon 正式磁贴发布券 |
| Resources → Membership（DTC），`resources/membership`。查看来源、同步等级、映射名称和权益、钱包挂载 | Shopify 与 Toki 连接读取品牌配置；预览的 membership-tiers 及展示权益属于本地样例；现正式挂载实现只保存在进程中 | 本机 Shopify 登录可选。未经明确 Toki 数据合同不得生成会员档案。若保留真实等级映射，补按品牌/供应商/外部 tier_id 的表和同步时间。个人身份不得提升为全卡共享身份 |
| Resources → Shopping list，`resources/recipes`。平台默认食谱 / Your recipes / Add recipe | 已有 hommio_recipe 与 hommio_pairing；本轮确认的食材、菜谱渠道发布及商品关联模型见下文。消费者编辑家庭项写 hommio_list_item，与品牌发布分开 | 新版已有入口，其 Mate product 最终仍保存名称。选同名产品、更换渠道或商品改名均不能导致串货；前台由本卡解析品牌渠道 |
| Analytics，`analytics`。当前月看板、指标库、多选/全选、保存 | 统一入口含七类指标；读 hommio_event、归因记录、积分/问卷/社区事实。若布局属于品牌，则保存到 hommio_dashboard_layout；指标定义参照 hommio_metric_def | 见下方七组指标口径。正式界面取消写样例的操作，区分来源缺失、观察值为零与估计值 |
| Settings → Brand identity，`settings/identity`。品牌名称、官网、Logo、主辅色、消费者预览 | 现有形象接口维护 magnet_brand_param；正式卡的品牌名另取 customer.nickname；积分卡专用 Logo 与购物地址写 hommio_brand_setting | 新版选色及 iframe 提示只代表预览。需选定公开名称唯一编辑位置，保存对指定卡读回；钱包专用图优先级不被预览色或普通 Logo 覆盖 |
| Settings → Integrations 及服务子页，`settings/integrations[/…]`。查看、连接或断开，DTC Shopify 设置内显示 UTM | OAuth 回调写 customer_shopify_config 或 customer_klaviyo_config 的租户引用；消费者端用 device_oauth/session 两张表；Toki 状态为 hommio_integration。Amazon 读卖家账户。追踪取 hommio_tracking | 把浏览器 integration-* 布尔值换成服务端凭证和能力检查，分别展示商家授权/顾客登录/同步结果。未获得授权时不显示真 Connected。其他原型供应商依来源状态处理 |
| Settings → Account / Amazon Tracking，`settings/account`、`settings/tracking` | 已登录用户来自 Auth/customer；Log out 走现有后台会话。Amazon Tracking 按品牌、渠道读 hommio_tracking；DTC 兼容地址回 Shopify settings | 去掉示例联系人、示例归因链接。商户退出不会清除家庭卡数据或代替消费者退出 |
| Setup Status 与独立页，`setup-status`、`protein-bars` | Setup 用真实授权、目录、活动和箱子派生。蛋白棒系列按已认证品牌查询商品、订单、箱卡、活动、券和问卷，只读限定的 Trailform/TFPB 测试集 | 普通菜单保持独立于该专用样例。源码的真实数据库查询无法证明普通菜单已接库；不开启全品牌种子，不执行预览数据脚本 |

### 受众与时间的合同

- 发布方式增加显式选择 `全部卡` / `按条件`。前者范围限定品牌和本次渠道，包含仓内、已发和已在使用的所有登记卡；后者要求至少一条可执行规则。建议主表增 `audience_mode`，旧有规则回填条件模式，历史空条件先核实。意外丢失规则不得变成全量投放。
- 箱子就是一种维度。仓内、已发、首次使用是三类不同证据。一箱可以只部分发出；订单送抵品牌不等于某张卡送达家庭，首次打开只证明使用。需要真实履约事件才提供“已发/仓内”过滤；没有证据时为未知，仍属于全部卡范围。可用的行为维度来自实际记录而不是 Fieldwork 的 Coffee ritual 等演示标签。
- 已确认按当前事实动态匹配。以七天活动为例，卡第三天加入 coffee，在活动期内下次进入 For You 即可命中；清单里最后一项 coffee 已购或移除后退出。多个命中各展示一张图，箱子仅是可选受众条件。当前支持的条件组合见消费者合同；原型任意 OR、排除值尚无正式表达。
- 设计稿允许 Draft/Scheduled/Active/Paused/Ended 等展示状态，当前活动实体状态仅 draft/published。排期和结束可由时间推导，暂停/恢复、草稿发布隔离需要显式持久化。建议使用暂停字段及单独待发布草稿，按最近发布的有效快照服务；无需做历史版本库。

实现定位使用 [V1.1 代码目录](https://github.com/FridgeChannels/Hommio-brand-hub/tree/36d13864a239c48c4b18eebdb146d70e0358373e/docs/design/brand-hub-v1.1)。hub.js 管导航/存储，magnets.js 管订单、箱、圈人和投放，operations.js 管状态与发布入口，resources.js/resource-operations.js 管资源，coupon-parity.js/segments.js 管导入与分群，points.js 管积分，quikr-destinations.js 管入口覆盖，insights.js 管分析及设置，consumer-preview.js 管预览通信。正式服务和数据库的映射见下文。

## 附录 · 可复用的工作区 Admin 接口及原有入口

“已接库”指代码读写指定表。“来源缺口”指即使能保存或读回，内容仍可能来自样例或未完成的导入。下列路径为已有服务端 Admin 的菜单或子项，用于给上方 V1.1 页面定位可复用接口。表名均为 public schema。

| 菜单及代码 | 品牌在页面做什么 | 读哪些数据，保存到哪里 | 消费者结果、当前差距 |
| --- | --- | --- | --- |
| Orders → Orders，`/orders-delivery`，[读取代码](../src/api/brand-orders-read.ts) | 切渠道，查看购买数量、交付阶段、已批准正反面图 | 读 order.quantity/amount、order_item、fc_order_fulfillment.status、hommio_order_channel、hommio_order_design。品牌只读，履约维护权分开 | 无渠道记录的历史订单保留 DTC 查看入口，订单和批次直达显示 Channel not registered。正式批次、SN 查询及实卡归属均依赖明确登记的订单渠道 |
| Magnets → Batches，`/batches`，[处理代码](../src/api/admin-inserts.ts) | 查箱子、容量、箱内 SN，按 SN 查归属 | 读 order、hommio_order_channel、hommio_box、hommio_card、hommio_brand_setting。履约通过服务角色执行 DTC 箱规、加箱和现有实物登记事务 | 同一 SN 只会解析出本品牌的一箱和一种渠道。装箱清单显示实际箱号。品牌会话的写入返回 403 |
| Resources → Products，`/product-add`，[目录接口](../src/api/admin-products.ts) | 查 DTC 商品或 Amazon 商品，刷新目录 | 授权同步按 (customer_id,channel,external_id) 更新 hommio_product 的名称、图片、状态、链接、来源标签等。读 hommio_tracking。Amazon 的 ASIN 在商品目录 | 商品供 Banner、列表、搭配和社区共用。DTC 的后台及兼容读取显示实际目录。空库显示空目录。确认导入时写入已选 Shopify 商品 |
| Products 内 For You，[工作区接口](../src/api/admin-for-you.ts) | 选择展示商品及顺序，配置默认 Banner | hommio_product_list 每品牌渠道一行，hommio_product_list_item(list_id,product_id,position) 存顺序；渠道默认 hero 属于 hommio_channel_content.id。一次调用 hommio_publish_home_config 保存 | 下方只读单独列表，活动不会覆盖它。目前支持人工排序。真实销量须补来源、退货口径、时间窗和数量；Home Intelligence 本版跳过 |
| Products 内 Shopify product embed，[工作区接口](../src/api/admin-storefront.ts) | DTC 配置公开店铺域和实际 storefront | 验证后写 hommio_channel_content.storefront_shop_domain/storefront_origin | 适用的独立商品走 Shopify 商品组件；Campaign 商品 CTA 直接开商品地址。公开配置独立于商家访问凭证 |
| Magnets → Campaign 及编辑器，`/campaigns`、`/campaign-editor`，[发布代码](../src/api/admin-campaigns.ts) | 选渠道、投放范围、档期、优先级，设计一张图，选择一个目标并发布 | 主表 hommio_campaign；受众写 hommio_audience_rule(owner_type=campaign,owner_id)；素材写 hommio_content_block(owner_type=campaign,owner_id,block_type=hero)。工作区用 hommio_publish_campaign 同事务提交。商品校验品牌及渠道 | main 编辑器仍带多商品文本框及必选 offer。保留工作区单 Banner 合同；旧 recommended_products 不接管新商品列表。圈选器还可能展示无法实际匹配的维度 |
| Magnets → Preview & Publish，`/preview-publish`，[页面](../src/dashboard/components/brand-campaigns.jsx) | 查看发布内容、时间和范围，进入编辑器 | 读与 Campaign 相同的主表/规则/内容块；从编辑器发布才写上述事务 | 当前是配置复核。真正“输入 SN 看此时看到几张”应复用首页查询；V1.1 已取消历史版本管理。读取草稿不能改变线上投放 |
| Resources → Quikr，`/quikr`，[候选生成](../src/api/quikr-library.ts) | 维护渠道服务链接、快捷入口文案，预览匹配 | hommio_quikr_link(purpose,title,url,shortcut) → 结合商品、已发布活动和券目录生成 hommio_quikr_document(body,entries,updated_at)。工作区快捷入口直接按渠道读取链接 | DTC 商品、券入口读本卡，订阅/物流/帮助用品牌地址；文本/可编辑语音搜索需用户点击才跳。真实卡按 campaignIds 再筛活动。卡端文本排除券候选，活动结果目前回首页；需与品牌预览明确差别。Amazon 须同时移除找券入口 |
| Resources → Survey Content，`/survey-campaigns`，[问卷接口](../src/api/admin-surveys.ts) | 配题目、可选项、必答、投放和复填周期，DTC 配奖励 | hommio_survey + hommio_survey_question + hommio_audience_rule(owner_type=survey)。一次提交的各题共用 hommio_survey_response.submission_id。积分策略与实际发分分别追踪 | 当前有后台表单及管理员提交路径；正式卡 API 尚无问卷列表或交卷路由。修改问卷时实现删除重建题目，而线上答卷对题为 ON DELETE CASCADE，须先保护历史答卷 |
| Resources → Community，`/community`，[配置](../src/api/admin-community.ts) | Hommio 开通后，DTC 运营可保存平台、关键词、标签、账号，启动 Discovery，并在 Library 和 Consumer Preview 读回内容 | `hommio_community_setting(enabled,discovery_criteria,discovery_revision)`；授权采集任务写 `hommio_community_discovery_run`，结果导入 `hommio_community_post`，按当前品牌渠道核对可选商品。消费者收藏写 `hommio_community_save(customer_id,sn,post_id)` | 正式卡按渠道读视图，按主题或收藏筛。Amazon 只显示同品牌 Amazon 商品的 4–5 星、带正文的评价。平台采集由指定 AI 接入，[交接约定](community-discovery-worker.md) |
| Resources → Points（仅 DTC），`/points`，[配置](../src/api/admin-points.ts) | 在动作库内启用项目、设置分值、上限及可用档位 | 读 hommio_action_def；写 hommio_brand_action(enabled,points,max_points) 与 hommio_action_tier_reward。卡余额按 hommio_point_ledger.points 求和，外部模式走 hommio_action_report | 可读到余额。通用事件写入与每项自动计分之间未形成完整闭环；应按动作防重、封顶、可追溯。仅有账本行不能证明完成任务就会加分 |
| Resources → Rewards，`/discounts`，[目录及保存](../src/api/admin-coupons.ts) | 查看来源券，设置 DTC 券是否启用、Hommio 领取上限、积分门槛；配置钱包标志和 Shop Now | hommio_coupon + hommio_coupon_unlock；DTC 发码经 hommio_coupon.campaign_id → fc_coupon_campaign → fc_coupon_code/assignment；核销读 fc_coupon_redemption。钱包设置写 hommio_brand_setting.wallet_logo_url/wallet_shop_url | DTC 访客可见，门槛达标领券，当前领取保留积分。来源同步仍会补样例。Amazon 后台有 hommio_coupon_asin 结构，本版消费者没有券入口，无需向 Amazon 卡发券 |
| Resources → Membership（仅 DTC），`/membership`，[挂载设置](../src/api/brand-console.ts) | 查看连接前提，配置外部钱包店域和 design ID | Toki 状态读 hommio_integration；挂载值当前在进程内的 walletMounts。若本版开放该按钮，建议独立设置表，以品牌+渠道+供应商为键，存已校验的标识和更新时间 | 服务重启会丢挂载；未取得真实等级合同。当前手机登录使用 Shopify 设备会话，钱包积分与领券可匿名使用 |
| Resources → Shopping List，`/recipes`，[保存入口](../src/api/admin-recipes.ts) | 以当前渠道编辑菜谱、封面、食材、用量和目录搭配，选择草稿或发布 | `hommio_recipe`、`hommio_recipe_ingredient`、`hommio_recipe_channel`、`hommio_recipe_product_pairing` | 实卡 Recipes、食材旁菜谱、待购项搭配卡。历史文字搭配保留，当前菜单不按名称推断商品或渠道 |
| Settings → Brand Identity，`/brand-collect`，[品牌保存](../src/brand-collect/lib/saveBrandInfo.js) | 编辑品牌名、官网、标志、颜色；工作区也可配置钱包专用图 | 旧品牌形象写 magnet_brand_param；钱包专用字段与 Rewards 共写同一品牌设置；现行正式卡品牌显示名由 customer.nickname 提供 | 后台更新名称与正式首页显示名存在双来源；需统一对外展示名。若历史形象页同时采集商品，旧 shopify_products 不进入新版目录 |
| Settings → Integrations，Shopify、Klaviyo、Toki、Amazon 子页，[设置](../src/dashboard/components/brand-connections.jsx) | 授权/查看连接或前往对应配置 | Shopify 商家域/授权引用和顾客客户端分别在 customer_shopify_config；顾客授权临时态和会话用 hommio_device_oauth/session。Klaviyo 引用、账号信息在 customer_klaviyo_config；Toki 状态在 hommio_integration；Amazon 设置读取既有 reorder_selling_account，并有旧 reorder_brand_settings | Shopify 顾客成功登录不证明商家商品同步。Klaviyo 授权不等于指定顾客已同步。Amazon seller_id 不足以证明 SP-API 已能拉商品；Toki 等待已定义字段。订阅使用手工网址 |
| Settings → Account / Tracking，[账号与渠道设置](../src/dashboard/components/admin.jsx) | 查账号或退出；查 DTC UTM 或 Amazon 参数 | 账号读认证主体和 customer，退出终止后台会话；Tracking 读 hommio_tracking(customer_id,channel,tag)。当前渠道设置缺行时会写默认串，品牌界面只读 | 仅对允许的外跳参数生效。Amazon 正式归因要有该品牌实际追踪配置；默认示例 tag 不可作正式归因 |
| Brand Hub Setup，`/brand/setup-status`，[状态接口](../src/api/admin-setup-status.ts) | 原 Setup Status 入口提供七项 DTC 任务、适用性选择、下一步、失败重试和完成后的健康检查 | 读取真实连接、目录、已登记批次及活动状态。返回上下文、适用性和进行中状态沿用已有配置块；OAuth 回调在后端确认授权并启动独立产品同步 | Campaign 创建独立于 Batch，实际选定批次才核对已登记卡。Analytics 保留入口，旧书签仍进入当前工作台 |
| 历史直达页 `/segment-config`、`/dashboard-pre`、`/hommio-intelligence` | 兼容旧客户入口/演示 | Segment Coupons 用 customer_packages、klaviyo_segment、fc_segment_coupon_config、fc_coupon_campaign_segments、fc_coupon_campaign。dashboard-pre 是演示；Intelligence 为预留页 | 保持旧业务边界；避免将旧分群发券或演示指标作为新磁贴的投放与分析源 |

### Analytics 的七个子菜单

每页共用 [事实查询](../src/repositories/hommio-dashboard-facts.repo.ts) 和 [指标口径](../src/hommio/dashboard-facts.ts)。正常查看是只读操作。当前“同步样例”可写入正式事实表，指标布局落在浏览器 localStorage。品牌级布局已有 hommio_dashboard_layout(customer_id,channel,metric_key,position)，指标定义已有 hommio_metric_def；是否允许个人布局需另行决定。

| 菜单 | 指标与关系 | 替换样例时的验收 |
| --- | --- | --- |
| Overview | 活跃家庭按 open_card 的不同 SN；收入家庭为行为估算，总归因收入读来源报表 | 同卡多手机不增加家庭数；界面区分估算、真实报告、无来源 |
| Conversion | hommio_event 的曝光、推荐点击、outbound_jump，带 product_id 和渠道 | 正式卡已上报推荐点击；当前通用事件白名单未包含 product_impression，缺曝光时不能计算完整转化漏斗 |
| Quikr | 服务端记录 quikr_search 的 query/outcome，点击候选需 quikr_open/candidate_id | 命中、无结果及实际跳出分别核实，搜索不等于购买 |
| Utility | 工具事件、问卷提交和 hommio_survey_response | 问卷用 submission_id 合并同次多题；补正式卡提交及工具事件后再验收 |
| Belonging | hommio_community_post 来源数量，community_product_click 对应 post_id/product_id | DTC 与 Amazon 分别统计，两渠道不混用来源 |
| Rewards（仅 DTC） | hommio_point_ledger、hommio_action_report、领券及跳转事件；可核实核销另取 FC 记录 | 同卡重试计一次。门槛、已发券、跳出、真实核销四个状态分别展示 |
| Business | hommio_attribution_report 的来源、周期、币种、金额、订单数；另有复购估算 | 缺外部报表显示缺失；不将流量或演示订单计入可验证销售 |

### 正式磁贴的读写入口

以下路径相对 `/api/consumer/cards/:sn`。工作区已实现并有线上结构。快照不代表所有手机、渠道和外部店都完成端到端验收。

| 接口 | 权威读写 | 核对要点 |
| --- | --- | --- |
| GET 根路径 | hommio_storefront_home → hommio_home → 活动规则、内容块、商品及列表 | 品牌由 SN 解析；批次多选取并集，所选维度同时满足；商品型 hero 取当前商品有效 HTTPS 链接，活动型取品牌网址。按优先级降序 |
| GET/POST shopping | hommio_list_item + hommio_list_operation；写操作同时刷新该卡的 shopping_ingredient 值 | 手机 A 添加、手机 B 读取/勾选；使用 operationId 防重及 revision 检测过期修改。推荐内容不写进用户清单，只有消费者确认添加才写 |
| GET/POST quikr | hommio_quikr_link/document、当前首页候选，POST 查询写 quikr_search | 快捷入口无需模型；缺配置的外链保持不可用。Amazon 的找券入口需按本版约束收起 |
| GET/POST community | hommio_card_community 和 hommio_set_community_save，复用帖子及商品投影视图 | 标签按帖子 topics 或关联商品 tags；同卡收藏跨手机；另一张卡不继承 |
| GET records、POST coupons/:couponId/claim | DTC 余额、目录门槛、FC 码池和分配；领券事务同时记事件 | 已领券按本卡实物关联；Amazon 当前 records 返回空数组，界面仍需隐藏整个功能 |
| GET me/connect、POST disconnect、顾客回调 | customer_shopify_config、hommio_device_oauth/session | 访客可用；授权回同一张卡。撤销仅限当前浏览器、当前卡。商家令牌与顾客身份分别管理 |
| POST events | hommio_event，按操作 UUID 去重 | 当前通用入口接受 open_card、recommendation_click、community_product_click、outbound_jump、quikr_open；其他已设计事件需对应可信生产路径 |

## 存储细则和需要补的结构

**Campaign。** 活动编号保存在 hommio_campaign.id。圈人规则与素材都带 customer_id、owner_type 和 owner_id。新 hero.payload 包括 title、imageUrl、alt、background、ctaLabel，可选 detail、detailCaption。destinationType 为 product 时只写 productId；activity 时只写 HTTPS url。发布事务校验一个 hero 及同品牌同渠道商品。活动链接和产品推荐各自有入口。渠道默认图另有 owner_type=default；旧未标明目标类型的记录需按实际资料逐条清理。

**Shopping List 菜谱发布。** 现行工作区结构与读写见[库表说明](hommio-schema.md#2026-12-02--正式购物清单菜谱发布)。品牌菜单按当前渠道保存，原文字搭配可追溯，正式购物项由持卡人主动加入。

**事件到受众。** 对每个可选维度要明确生产者、归属（卡/设备/账号）、更新方式和撤销/过期条件。清单食材已有事务；箱子直接匹配。城市、访问、点击、等级及 Klaviyo 分群须分别核对来源。若推出“看过某款 Amazon 商品”，建议用明确的行为名和时间窗，从该卡真实点击同渠道 product_id 派生。订单/购买只能由真实来源证明。任何依赖个人登录的属性都要规定同卡多人的取值策略；在此之前，不向持卡人返回另一台手机的账号信息。

**去样例化的写入约定。** 普通打开页面应只读，空品牌返回空或未连接。目录同步与配置保存各自独立：来自来源系统的字段按外部键更新，品牌设置的顺序、解锁门槛及开关保留。任何批量清理先生成只读候选清单；已被活动、帖子或领券历史引用的样例需要人工判断。运营规则多表写入须原子化；重试、并发、跨品牌、跨渠道和未授权写请求均应覆盖。Hommio 的履约权限应由服务器解析。不得依赖浏览器传入的 actor 或仅禁用按钮。

## 冲突与处置清单

| 优先级 | 已发现的差异及影响 | 本轮结论或决策点 |
| --- | --- | --- |
| 先决 | main 中缺注册卡 API、单 Banner 发布、独立商品列表、钱包专用设置、快捷入口等工作区改动，重做 main 上的旧流程会回退正式合同 | 以 36d1386 的 V1.1 菜单为基线，按功能逐批移入已验证实现和迁移，比对共享数据库已应用记录，避免重复执行 |
| 先决 | Products、Coupons、Recipes、店铺活动可在读取时造行；Tracking 会造默认串；看板可将样例写入事件、报告等表；Quikr 读依赖可能间接触发造行 | 正式品牌的读接口去副作用；同步改为真实来源；独立 QA 显式准备数据，不批量删除历史数据 |
| 先决 | 配置只读账号在部分旧设置读 customer=5；部分管理写路径仅解析已登录客户，或从请求里取 actor | 前端、服务端、持久化层按品牌/角色对齐。商业账号中不可展示演示租户为其本人的设置。优先加隔离/只读回归测试 |
| 已确认 | V1.1 按箱发布六模块且活动只选一个胜者；后台保存活动还要求至少选一个箱或维度 | 箱是条件，取消按箱独立发布。显式“全部卡”涵盖所选品牌渠道的仓内与已发卡；每个有效活动贡献一张 Banner，多活动共存。 |
| 已确认 | 现有规则提供 amazon_asin，尚无明确定义的行为写入；后台维度库还允许 city 和有条件的 membership_tier，但首页 SQL 只实际实现箱子、shopping_ingredient、amazon_asin | SN 不需要对应某个 ASIN。去掉未具备事实来源的选项，并先盘点已有活动的旧条件，不能删条件后扩大投放。双方统一“能选、能存、能命中” |
| 已确认 | Amazon 磁贴虽然不返回券，仍生成底栏 Coupons、首页账号入口、Quikr 找券及钱包深链 | 本版 Amazon 消费者仅四项。按卡渠道过滤所有入口，旧 /coupons、/me 安全回到同卡合法页面；DTC 访客券包保留 |
| 已确认 | Amazon Community 有按品牌/渠道商品和 amazon_review 的读视图，但还缺真实、获准的 Amazon 商品评价来源 | 只用该品牌 Amazon 商品的实际好评，匹配商品、评价类型、4/5 星和原文；无可用来源就展示空结果。不得跨平台采集/AI 拼评价 |
| 已确认 | Recipes 的 Mate 是文字，菜谱保存不区分渠道，正式卡缺内容读取 | 素菜谱/食材可复用，商品搭配和消费者展示必须按品牌、渠道隔离。补稳定商品关联、发布关系与正式卡接口 |
| 高 | Survey 保存先删除旧题，线上题目到答卷为级联删除；券开关/门槛、积分档位等亦有分步保存 | 已收答卷的问卷应保留题目版本与历史。发布与奖励结算加入一致性/重试保护，先通过历史答卷保留测试 |
| 高 | 积分设置与券门槛可落库，但消费行为到积分未完整贯通。Klaviyo/会员字段和真实归因亦有来源缺口 | 从一个可证明、可去重的动作先贯通配置→事件→积分→券包。Klaviyo 用同一测试顾客验来源与时间；Toki 未有字段时挂起 |
| 待决定 | 首页显示名来自 customer.nickname，Brand Identity 修改 magnet_brand_param；改品牌资料可能不影响正式卡 | 建议正式品牌公开名独立于后台账号昵称，后台品牌资料为维护入口。需确认是否允许渠道级覆盖 |
| 待决定 | 菜单提供 Toki 钱包挂载且保存至内存，Dashboard Layout 是浏览器本地偏好 | 建议会员挂载等外部合同确认后开放；指标布局若是品牌公用配置，则用已有品牌渠道布局表。若为个人偏好另行按用户隔离 |
| 待决定 | 商品列表人工排序已通，真实销量来源和排序规则尚未落地 | 是否先只交付人工编排，再按指定周期净销量支持畅销榜？需确认周期、退货处理和并列排序 |
| 待决定 | Survey Content 能在后台配置，消费者侧没有正式交卷入口 | 需确认从哪个现有页面进入问卷，奖励和复填按正式 SN 合同执行。无需增加底部主菜单 |
| 待决定 | 控制台和卡端对 Quikr 券候选、Campaign 搜索结果目的地有差异 | 建议 DTC 找券直接进本卡钱包，活动搜索命中沿用活动实际单目标；Amazon 不提供券入口。文本搜索与按钮预览按同卡规则验证 |

## 替换顺序与按菜单验收

1. **从 Orders / Batches 建立两渠道验收基线。** 从单箱或多箱进入 Campaign，记录所选范围。 MOSH 824 的 DTC 卡可复用；另准备授权的 Amazon QA 订单、箱子、实物和登记卡，ASIN 留空亦可打开。两台手机读同卡、两张卡互不串数据。无需改历史实物或营业品牌。
2. **第一个迁移的资源菜单选 Products。** 空品牌打开前后目录行数应一致；真实同步同一来源两次无重复，断开后显示原因；一次同步失败应保留原目录。品牌选一件商品，保存后在对应卡看到，另一品牌和另一渠道均看不到。保持活动图、手选列表、渠道默认图彼此独立。
3. **随即迁移 Campaign / Preview。** 先支持显式全部卡、按箱圈选和多命中，再替换活动的编辑与发布。 演练发布、未开始、过期、受众未中、商品撤架、无默认图和无匹配。用同一张卡分别命中 5、3、0 个活动，复核 CTA 的最终网址。编辑过程中失败不影响已发布内容。
4. **Shopping List / Community / Quikr。** 两渠道都测。即使菜谱和商品同名，DTC 搭配不能出现在 Amazon。Amazon 没有券入口，社区只读本品牌 Amazon 商品好评。社区同步关闭后已授权的旧帖和持卡收藏按产品规则保留。
5. **DTC Rewards / Points / 可选身份，随后 Survey。** 验未绑定可领、积分门槛、库存、防重、核销与两手机会话隔离，再验稳定的动作计分及真实顾客同步。问卷先验证编辑后历史答卷仍可查，再接正式磁贴。
6. **Analytics / Setup Status 最后核数。** 用以上流程产出的真实事件对账，一次动作、一条事实；外部归因缺失单独显示。每个菜单记录“保存的主键、实际可见的卡/渠道、一次负例”，并沿用首次打开和切换业务字段可见的 1 秒验收目标。

本轮完成的是可供改造使用的逐菜单合同和数据库核对。建议新增的表、来源同步、Amazon 四项导航以及上述去样例改造，在对应实现和真实验收通过后再标记为完成。

### 从消费者数据反向验收每个菜单（2026-12-02）

每个菜单交付前记录一条可重做的操作：哪位品牌操作者在哪个渠道保存什么字段，数据以哪些主键、外键关联，哪张卡会看见什么，另一品牌或渠道为何看不见，消费者动作又产生哪条事实，品牌从哪里读回。纯设置或只读报表分别验证生效范围或事件来源。配置持久化、消费者端可见、行为回写和后台读回分别记录证据。没有来源的维度不开放给品牌选择。

| 本次验证 | 结果及后续条件 |
| --- | --- |
| 当前食材与活动期 | 隔离 PostgreSQL 执行现有清单写入及首页函数：活动已开始两天，加入 coffee 当次命中，勾选已购后退出，取消勾选后恢复，删除后退出。其他 SN、品牌、渠道和无效排期均未命中。 |
| For You 首图 | MOSH 824，真实卡，390×844 Chrome，5173 本地开发服务访问共享数据库及公开图片。三次新浏览器会话，直接打开至 Chocolate Sea Salt 活动图片可见为 3271、3463、2983 ms；从 Shopping List 点击返回为 1648、2165、1397 ms。每次返回均新读一次。首开首页接口 700–983 ms，图请求 2185–2697 ms。浏览器回归通过，1 秒目标仍待验收。先合并后台身份、首页与出站配置的重复数据库往返，再验证首图交付大小、缓存和分发位置。 |
| 问卷原题与答卷 | 当前后台保存会删题再写。隔离数据库在删题前后从 1 条历史回答降至 0。问卷接正式卡前，须先验证已答原卷不可覆盖、复制新卷可改、并发交卷与修改不丢数据、历史统计仍能按原题查回。问卷入口与行为奖励仍独立待定。 |

盒子、“全部卡”与行为规则在品牌发布器中的统一入口，以及新增可用维度的来源，仍按前文逐项改造。未验证的菜单不能凭原型可点击就登记为正式可用。

### 本次接手复验（2026-12-02）

- Campaign / Shopping List / For You：以 MOSH QA 824 的品牌运营账号登录本地 8081，调用 DTC 发布及列表接口，读回活动 `7fc3906e-c985-42ba-a97f-56e821dab335`。共享库核对 `hommio_campaign.customer_id/channel/status` 为 824/DTC/published，`hommio_audience_rule.dimension_key/value` 为 shopping_ingredient/coffee，`hommio_content_block.payload.title` 为本次专用活动图标题。品牌 Amazon 活动列表无此活动。只创建了佐证用活动，设置为测试开始后约 20 分钟结束。
- 正例 SN `MOSH-QA-2125139D866E6555`：同一实卡经真实清单接口按未添加、添加、勾选已购、取消勾选、移除顺序验证，首页响应分别为未命中、命中、未命中、命中、未命中。添加后 Chrome 实际看到测试 Banner。最后共享库确认该 QA 卡无剩余 coffee 项。824 仅一张 DTC 登记卡、没有 Amazon 登记卡。其他 SN、品牌、渠道和日期的负例证据仍限既有隔离测试。后台读回的是发布配置，运营按 SN 查看清单操作或 Analytics 对账本轮未验。消费者操作由接口驱动，浏览器验证活动图，不计作逐控件操作验收。
- 同一实卡的非空首图，用 390×844 Chrome 在 5173 本地页面测试，读取共享库、加载实际图片，测试仅拦截了自动埋点。Chocolate Sea Salt 首图三次无业务结果缓存直达 4379、3068、3500 ms，从 Shopping List 点击返回 2397、2013、1531 ms，均未过 1 秒。直达首页请求耗时 693–1689 ms，图请求耗时 2243–2734 ms。共享库尚缺清单推荐函数和本地活动匹配索引，未应用迁移。清单基础读写已在本地恢复，推荐内容待真实源验证。

### 按菜单实际操作复验（2026-12-02）

- **Campaigns → 消费者 Shopping List → For You。** 用 824 品牌账号在正式本地编辑器填入 DTC、`shopping_ingredient=coffee`、一张 Banner 和活动页地址，点击 Publish。活动 `19dac8a1-ec68-4b36-b74f-ac9b2da14180` 在活动清单显示已保存条件，预设约 20 分钟后到期。复用同一活动，在 390×844 Chrome 从消费者页面点添加、勾选已购、取消勾选及移除，每次返回 For You 验证 Banner 随事实变化。两次命中后返回到该测试图解码并绘制，加上浏览器操作等待约 3.43、1.85 秒，均未过 1 秒。用只读查询核对该测试购物项在 `hommio_list_operation` 有四笔操作，依次为 add、edit/true、edit/false、remove，原修订号分别为空、1、2、3；在 `hommio_list_item` 已清零。数据库核对可作行为回写证据，Analytics 的品牌自助读回尚待验。
- **Orders → Batches → 正式磁贴。** 824 品牌账号在本地 8081 打开订单 150，看到真实数量 1000，点击 View boxes 后看到箱 `2a851954-f482-473f-879b-24a9a6a6567d` 及登记卡 `MOSH-QA-2125139D866E6555`。页面 Look up SN 回到同一箱和订单，未登记的 QA 编号无匹配。消费者正式接口解析为 DTC，数据库只读核对 `order.quantity`、`hommio_box.order_id`、`hommio_card.box_id/sn` 和 `hommio_order_channel.channel` 一致。1400×920 Chrome 单次直达／切换至真实数量为 881／61 ms，直达已选订单的 Batches／从订单点击 View boxes 到真实 SN 绘制为 847／807 ms。跨品牌、Amazon 实卡和履约写权限待验。
- **Resources → Shopping List → 正式磁贴。** 本地独立 PostgreSQL 的测试品牌用正式 Brand Hub 页面发布并刷新读回 `Blueberry overnight oats`（`81a3d4d1-eea7-47c7-a3f1-b490f68c2e46`）。配置 Milk、1 cup、Whole milk 别名、封面和 DTC 目录搭配。390×844 Chrome 在测试卡加 Whole milk，点击行内菜谱、查看做法、核对封面与搭配商品图，验证 Buy now 的已归因目标及加入清单。勾选已购后搭配离开，取消后恢复。后台 Amazon 列表无此记录；隔离 PostgreSQL 进一步证实跨品牌／渠道商品写入被拒且不覆盖原发布。直达／切换至后台已保存菜谱标题为 98／90 ms，消费者待购食材名为 177／131 ms，菜谱列表标题为 131／130 ms，菜谱详情标题为 131／132 ms。单次测量，数据来自独立数据库的合成品牌与测试卡。共享库迁移、真实 QA 824 菜谱、生产速度与店铺交易待验。

### 2026-12-02 · 最新 V1.1 Shopping List 和 Products

- GitHub `main` 与工作区均在 `828cd58`，原本地改动保留了 stash 备份。新版 Shopping List 通过正式 API 管理菜谱、多个食材、目录搭配、草稿和发布。原型浏览器样例写入路径已移除。
- 用 V1.1 在隔离库发布 Raspberry chocolate yogurt bowl、Peanut butter banana toast、Blueberry overnight oats。Chrome 刷新读回并用 390×844 界面打开每道菜谱、解码 MOSH 高清图、查看做法并把食材加入同一张卡。验证现有待购项的行内链接与 Greek yogurt 的搭配卡，Amazon 菜谱列表为空。新版后台菜谱标题直达／切换 94／131 ms，消费者菜谱列表标题 174／130 ms，单次隔离测量。真实 QA 824 与共享库发布仍待验。
- 新版 Products 在线菜单按品牌和渠道查 `hommio_product`，隔离 DTC 显示 3 条真实存储的测试商品，Amazon 显示空目录。Chrome 中目标商品名直达／切换 97／132 ms。授权同步及首页独立选品仍待验。离线设计文件保留商品示例用于历史对照。

## V1.1 去样例化的交互保留与阻塞项（2026-12-02）

本节按菜单记录本轮实现范围。沿用该菜单的现有查找、筛选、查看、编辑、审核、确认与返回顺序。缺少数据契约或发生冲突的动作保留现有定义，等取舍确认后接入。

- **Dashboard / Setup Status。** 对应消费者可用性只从正式订单、箱卡、商品目录、发布与授权派生。新版导入完成标记目前是本地状态。Amazon 的「确认目录」缺可复用的持久化确认字段和确认人定义，不能用浏览器值当作品牌完成状态。
- **Orders。** 真实供应链来自 `order`、`order_item`、`hommio_order_design` 及交付／支付表。当前已有接口可读数量、签样、阶段、收件地址及箱卡关联。V1.1 付款凭证、发票、税费与履约时间线仍需逐字段接来源，缺记录的分支保持空。消费者只使用其渠道和登记关系。
- **Batches。** `hommio_box` 和 `hommio_card` 支撑查箱、Show SN 与渠道身份。按箱或多箱独立发布六个体验模块与已确认的「箱只用于圈选」冲突。Configure 后的发布动作先等待确认；查看和搜索可以独立接通。
- **Campaigns / Preview & publish。** `hommio_campaign`、`hommio_audience_rule`、`hommio_content_block` 支撑实卡 For You。新版原型的唯一胜者／相同优先级阻断与消费者所有命中各显示一张冲突；预览与正式读取的优先级方向也不同。需要确定哪一个优先级口径保留。首页独立选品仍属于 `hommio_product_list`。
- **Products。** `hommio_product` 提供目录，Quikr、活动选品、菜谱和社区共用商品身份。新版已恢复原搜索、深链商品编辑及 Shopify 的 Sync products → Review import → Confirm import。检查只读 Shopify 商户目录，确认前重新校验目录版本；确认和编辑只写当前品牌渠道。迁移新增 `shopify_sku` 和 `catalog_saved_at`。QA 824 实测正常读到 Chocolate Sea Salt，Shopify 当前显示待连接。真实导入、编辑保存、Amazon 店铺及站点来源仍待验。
- **Shopping List。** `hommio_recipe`、`hommio_recipe_ingredient`、`hommio_recipe_channel`、`hommio_recipe_product_pairing` 对应手机 Recipes、食材和搭配。旧样例允许自由输入商品名；正式目录关系需要选稳定商品 ID。用户的购买清单写 `hommio_list_item` 和操作表，运营配置不覆盖持卡家庭的真实购物记录。QA 824 共享库仍需应用菜谱迁移。
- **Quikr。** `hommio_quikr_link`、`hommio_quikr_document` 提供快捷及搜索。原型「恢复自动结果」需要自动来源、验证时间和独立覆盖值，当前数据结构只有部分字段；保存现有链接和真实卡查看可独立接通。
- **Community。** `hommio_community_setting`、`hommio_community_post`、`hommio_community_save` 映射信息流、商品和收藏。审核／隐藏缺品牌可写的审核状态。Amazon 需合法同品牌评价来源，其他平台帖子不能替代。
- **Survey。** `hommio_survey`、题目、受众、回答、奖励映射。正式旧保存有删题导致答卷级联风险，复制原卷、已答锁定和并发安全验证是发布门槛。受众、复填和 Shopify 答卷权益仍按原菜单核对。
- **Coupons / Points / Membership。** 券来源、库存分配、领取与核销由 `hommio_coupon`、`hommio_coupon_unlock` 和现有 FC 券表承担。Excel 码池的撤回语义、积分的日限与去重结算、Toki 真实等级及权益字段分别待确认。卡共享券包与手机 Shopify 身份继续区分。

  12 月 3 日更新。Points 已接购物清单新增的正式日限与去重。QA 824 以 `89c30e39-feb5-449b-8d61-1f2e27d0926b` 对照 DTC 购物清单新增、事件与 4 分账本。钱包 45→49，Analytics Rewards 10→14，Amazon 无积分。同日续验打开实卡、推荐点击和首次领券，三笔分别得 2／3／5 分，钱包 49→59、Rewards 14→24。只分配一张 QA 测试券。外部等级及外部积分仍待供应商合同。
- **Analytics。** `hommio_event` 及来源归因报告与消费者动作对账。没有报告时真实收入缺数；配置指标布局须先确认品牌公共与个人布局的归属。
- **Settings。** Brand identity 的公开名当前来自 `customer.nickname`，品牌资料保存使用 `magnet_brand_param`，需确认唯一维护来源。Integrations 需区分商家授权、当前手机顾客账户、顾客同步以及供应商来源；Account 和 Tracking 用已登录客户及已有品牌渠道配置。

### 双服务复验与订单／批次接入

- 只启动 8081 Brand Hub、5173 消费者。8081 能直接打开并刷新 `/brand/resources/products` 和 `/brand/resources/recipes`；同源 API 在未登录时拒绝读取。
- QA 824 在新版 Orders 列表见到订单 150 和真实数量 1,000，进详情点真实箱号，再在 Cards 看登记 SN `MOSH-QA-2125139D866E6555`。关系来自正式订单、箱、登记卡查询。原步骤和详情入口保留。已实测订单编号直达 869 ms，从订单点箱号到批次号可见 32 ms。财务及历史时间线没有正式输入的字段继续缺省，按箱体验发布等待冲突决定。
- QA 824 的 Products 读取实际商品 Chocolate Sea Salt，并验证原产品搜索和 Sync products 入口。商户连接不可用，确认导入未向共享库提交写入。共享库只读核查缺 `hommio_recipe_library`、`hommio_product.shopify_sku` 和 `hommio_product.catalog_saved_at`，需要迁移授权。
- **Account 正式验收。** QA 824 在新版 Settings → Account 看到登录主体实际邮箱及工作区角色。点原 Log out 入口，在正式账号页退出后 `/api/auth/me?view=account` 返回 401；同一 QA 磁贴仍返回 200。该账号页读取不消耗首次登录状态。
- **后续性能。** 最新 QA 浏览器单次 Products 直达到 Chocolate Sea Salt 绘制 2.48 秒，未达到 1 秒；同轮 Orders 订单号 888 ms，从订单详情点箱号到实存箱号绘制 48 ms。需要在相同真实数据环境复测 Products 直达与切换。

### 2026-12-03 · 动作级判定复核

使用[判定标准与单项完成条件](plans/2026-12-02-brand-hub-live-menus.md)，以动作作为接入单位。

- **Quikr → 保存快捷入口。** 已有正式 shortcuts 读取与 `save-shortcut` 保存服务，消费者按同卡品牌渠道读取。可以接到现有编辑入口的常规服务链接。新版编辑器中的商品级关键词、目标覆盖及逐条恢复自动结果独立依赖来源、优先级和覆盖字段。恢复一个目标时必须保留其他目标的新值。
- **Analytics → 保存指标布局。** 现有 `hommio_dashboard_layout` 可表示品牌渠道布局。V1.1 当前保存浏览器偏好，直接转存会改变其他品牌同事看到的布局。先确认布局共享规则；真实事件和归因查询可以独立先接。
- **Integrations → 连接、断开与最后同步。** 商家授权状态、消费者手机会话、最后一次同步分别取实际来源。把同一个模拟开关直接写成三项成功会改变顾客身份与运营判断。读回正式授权状态可先做，实际切换以各供应商流程为准。

现有已验范围包括新版 Orders／Batches 只读、Account、Products 目录读取，以及隔离库的 Shopping List 发布。共享库迁移与第三方授权的待验范围沿用上文。

- **2026-12-03 Quikr 进度。** V1.1 订阅和查件已接正式 shortcuts 读写，沿用 Edit → Save。Chrome 受控接口验证保存、刷新、清空及标签保留。客服、关键词与来源覆盖仍待契约；共享库写入、实卡和性能待验。

- **2026-12-03 Quikr 真实对照。** QA 824 后台 DTC 查件与订阅有保存值，Amazon 无值。现行正式卡外链规则使 DTC 测试卡服务 URL 为空。新版后台查件已显示真实的保存但不可用状态。Chrome 直达 1448／2249 ms，Account 切回 829 ms。共享库未写入，外链来源及直达性能待处理。
- **2026-12-03 Tracking。** V1.1 DTC Shopify 设置和 Amazon Tracking 改为正式只读。同品牌渠道选择与消费者归因校验一致。QA 824 两渠道无有效设置，浏览器桌面／手机直接 413–888 ms、切换 347–398 ms，非空真实值待验。
- **2026-12-03 Setup Status。** 新版独立页只读当前品牌的真实状态。QA 824 的 DTC 目录已存在，Amazon 商品目录为空、券仍带样例属性。真实 DTC 目录状态直达 1944 ms，侧栏 1347 ms，刷新实际重发请求。Amazon seller ID 只代表存在记录，授权未知。
- **2026-12-03 Survey 历史保护。** 隔离 PostgreSQL 已验证答卷和编辑并发、回滚与品牌渠道隔离。正式 API 使用新事务，旧表结构也可用；有 Campaign 完成表时同时保护完成记录。共享库尚未应用，真实 Shopify 发券和新版结果页读回未验。
- **2026-12-03 Dashboard 局部验收。** 最近订单、批次概览读真实 `order`、箱及卡关系。QA 824 直接打开后数量和箱卡数 1055 ms，侧栏切换 113／897 ms；打开了两种详情，Amazon 空。其余首页数据独立验收。
- Dashboard 第二轮同 QA 非空数据直达 449 ms，侧栏订单／箱卡 96／380 ms。两次直达中一次超过 1 秒，仍需优化或扩样。
- **2026-12-03 Integrations。** QA 824 桌面和手机核对真实未连接状态，DTC 列表直达 1095／1109 ms，切换 676／628 ms；Amazon 直达 543／504 ms、切换 329／356 ms。正式链路复用现有授权入口。真实授权成功、同步时间待验。
- Quikr 首屏复测。新版直达提前发起本渠道真实状态读取，页面复用该请求。QA 824 已保存但不可打开的真实查件状态，直达 1402 ms、Account 切回 815 ms，均为单次测量。1 秒直达仍待优化。

### 2026-12-03 · Community 读写验收

- **新版 → Resources → Community。** 品牌运营在原 Collection settings 开关同步、选模式并保存 DTC 来源／商品标签。隔离 PostgreSQL 中，用 Chrome 为品牌 1 的 DTC 保存同步开启、自选、`product_review` 和 `almond`，刷新读回 `hommio_community_setting(customer_id,channel,enabled,sync_enabled,mode,sources,tags)`。品牌 1 Amazon、品牌 2 DTC 的记录未被改变。可选标签由同品牌同渠道的 `hommio_product.tags` 提供；无品牌授权和只读账号不能保存。
- **帖子与消费者。** 后台与消费者读 `hommio_visible_community_post`。共享 QA 824 的 DTC 后台和 `MOSH-QA-2125139D866E6555` 实卡返回相同三条 QA 帖子，Amazon 无帖子，未做共享写入。隔离库 DTC 正例 `QA-DTC-1` 可收藏到 `hommio_community_save`；另一品牌 `QA-DTC-2` 和同品牌另一渠道 `QA-AMZ-1` 均无法收藏该帖。Amazon 仅显示合法测试好评，错误记录类型、历史报表样例和关联错品牌／渠道产品均排除。品牌暂无收藏统计菜单，审核／隐藏和换商品等待持久化契约，Instagram 及 Amazon 合法外部采集待接。
- **绘制时间。** 隔离库桌面 Chrome 在有非空测试帖时直达／侧栏切换 527／79 ms。共享 QA 桌面 Chrome 的 DTC 首条帖子标题直达／侧栏切换 1117／664 ms，直达超过一秒。Amazon 待授权字段直达 365 ms，无真实帖子可测。旧视图收紧只在隔离库验证，未部署共享库。

### 2026-12-03 · Analytics 事件与归因验收

- **Analytics。** 登录品牌使用原 V1.1 菜单和 Metric library。服务器按当前品牌、渠道和本月从 `hommio_event(customer_id,channel,name,sn,occurred_at,properties.sample)` 去重统计活跃卡；收入只读 `hommio_attribution_report(period_start,period_end,currency,attributed_revenue,attributed_orders,sample)`。领券后跳转仍按既有估算定义。指标布局仍由现有浏览器偏好保存。
- **真实对账。** MOSH QA 824 DTC 在 178 条开卡行里排除 2 条样例，其余 176 次开卡归到同一张卡，页面结果 1；Amazon 的一条样例不计入。两渠道均没有正式归因报告。桌面 Chrome DTC 首个真实字段直达／侧栏 748／430 ms；Amazon 旧深链无活动状态 432 ms。其余指标继续核对问卷、积分、采集、Quikr 搜索等正式来源，实际 Shopify／Amazon 归因需有非空已授权报告复验。

### 2026-12-03 · Survey 正式读取验收

- **Resources → Survey。** 查询按登录品牌和当前渠道读取 `hommio_survey(customer_id,channel,title,starts_at,ends_at,repeat_days,points,max_points)`、`hommio_survey_question(position,prompt,required,options)` 以及 `hommio_audience_rule(owner_type,owner_id,kind,box_id,dimension_key,value)`。正式结果从 `hommio_survey_response(survey_id,sn,submission_id,created_at,question_id,answer)` 分页取数，只统计本期每卡的最后一份正式提交。
- QA 824 DTC 后台读到 1 份正式库内问卷，Amazon 为 0。隔离测试的同品牌 DTC 卡重复作答只贡献 1 张，早于排期的卡和历史样例答卷没有进入结果；其它品牌记录与另一渠道隔离。Chrome 验证品牌操作预览未写答卷。共享 QA 冷开 DTC 标题 1202 ms、Amazon 空态 476 ms。隔离数据的首条标题直达／切换 407／62 ms，首题 97／79 ms，结果人数 114／43 ms。
- **未接写入。** 新版原型的草稿、复制、暂停和恢复须有独立于排期的可持久化状态，实卡列表和交卷都要重验。现有写入只能表示题目、受众与有效期，直接复用无法保证草稿／暂停不开放。历史答卷事务保持之前的隔离验收，待共享库迁移及实卡写回复验。

### 2026-12-03 · Survey 发布生命周期验收

- 按原 New survey 向导保存草稿，刷新读回，从 Status 发布、暂停和恢复，用 More 复制独立草稿。数据库合成数据另验未来排期、撤回、重复新建抵抗、旧修订、已答暂停卷编辑拒绝、品牌渠道隔离。状态写入 `hommio_survey.lifecycle_state/revision/updated_at`，继续复用题目、受众和正式答卷表。
- 共享 QA 824 的隔离 DTC 箱复核只包含 `MOSH-QA-2125139D866E6555`。QA 原卷 `217d9417-abae-4fa7-bc68-96825711e47c` 发布后消费者直达 Earn points 726 ms；暂停时已打开的手机表单交卷 409，恢复后原表单交卷 200。品牌结果显示 1，数据库对应 1 份答卷、1 条答案、1 条完成事件；本测零分。验收后原卷暂停，副本 `68e9ba77-1e22-48ad-86f1-cf9f33ea73c5` 保持草稿、零答卷。共享库已安装 Survey 生命周期迁移；前后端代码仅在本机服务运行。

### 2026-12-03 · Points 现有券门槛验收

- 保留 DTC Points 原三块布局和 Edit → Apply → Save Changes → Publish changes。页面从 `hommio_action_def`、`hommio_brand_action`、`hommio_integration` 和同品牌 DTC 券配置读取。既存已启用 Shopify 券的可写 `hommio_coupon_unlock(coupon_id,condition_key=points,audience=everyone,points,writable)` 门槛，经数据库事务保存，不改券启用、库存或其他规则。
- 隔离 Chrome 保存 50→55 刷新读回，同券专用受众门槛 32 保留，另验跨品牌和历史样例拒绝、冲突整批回滚。QA 824 实际首个 25 分门槛直达／侧栏 784／429 ms。共享库 Points 写入和实卡解锁仍待验证。积分来源切换、按日次数、按行为计算和规则启停仍需正式数据及消费者逻辑；新版保留入口并避免假成功。

### 2026-12-03 · Campaigns 与按 SN 预览

- 运营配置 → Campaigns 保留新版列表、状态操作、四步向导与独立预览入口。实际读写 `hommio_campaign`、`hommio_audience_rule`、`hommio_content_block` 和 `hommio_campaign_banner_asset`。圈选读取当前渠道已登记的箱、卡与真实维度；范围为空须由运营明确选择整个渠道。
- For You 和品牌的当前 SN 预览均调用 `hommio_home`，有效活动按优先级降序分别显示 Banner。草稿预览只读同卡当前事实，不向正式卡写访客、领券或其他事件。独立商品区保持按品牌渠道配置。
- 共享库已补 Campaign 交付依赖、生命周期和匹配索引。隔离 PostgreSQL 已验证重复创建、草稿与已发布互不覆盖、全渠道与箱选、事实退出、两个 Banner、商品与活动地址、暂停/恢复/结束、跨品牌/渠道及旧修订写保护。
- Chrome 390×844 使用 QA 824 的 DTC 实卡 `MOSH-QA-2125139D866E6555`。两条测试活动分别写一个活动页和一个目录商品。两条各有一个 Banner，轮播均绘制实际素材，后台同 SN 预览一致。暂停 A 后只退出 A，恢复 A 后重新显示。Amazon QA 实卡 `MOSH-AMZ-QA-20261203-01` 无 DTC 图，DTC 预览拒绝 Amazon 卡及未登记 SN。两条测试活动已暂停。
- 本机浏览器 Brand Hub 活动名称直达／切换 447／86 ms。消费者 For You 首图完成解码和绘制直达／从 Shopping List 切换 3292／1408 ms。QA DTC 的追踪只有系统默认值，现行出站校验未给实卡下发两个 CTA 地址。

### 2026-12-03 · Preview & publish 正式读取

- 本机新版保留两栏及原详情链接。活动取当前品牌渠道实际名称和发布状态；箱子取订单渠道、箱 ID 和已登记 SN 状态。两栏分别显示空记录、读取中和失败。此页只读。批次的登记状态不能作为投放状态。
- 用 MOSH QA 824 开启活动和箱详情，核对 Amazon 有一只登记箱且无 DTC 对象。首条活动名称直达／侧栏 924／87 ms，箱编号直达／侧栏 924／872 ms。没有写入测试数据。

### 2026-12-03 · Shopping List 三道菜谱和 Amazon Products

- 在 MOSH QA 824 品牌端发布 Raspberry chocolate yogurt bowl、Peanut butter banana toast、Blueberry overnight oats。三条 `hommio_recipe_channel` 都已按 DTC 启用。Amazon 实卡未读到 DTC 菜谱。Chrome 逐项打开封面和做法，验证 Milk 的测试别名出现对应菜谱与 Blueberry Almond Crunch 搭配，勾选后数据库读回已购且搭配退出。清理本轮新增清单项，三道菜谱保留可预览。QA 默认 DTC 追踪未形成购买链接。
- Amazon Products 读取已落地的真实目录。Chrome 验证搜索、详情与 DTC 商品隔离，移除误用的样例标签。真实商品名直达／侧栏 905／826 ms。市场和 ASIN 未给出时沿页面空值口径。

### 2026-12-03 · Amazon 实卡导航

- `MOSH-AMZ-QA-20261203-01` 用登记 SN 返回的 `channel` 控制四个底栏入口，首页和 Quikr 不显示券，旧券包网址回到当前卡。Chrome 同场验证 DTC 卡仍有 Coupons，Quikr 接口两渠道返回各自的入口。Amazon 首条真实商品直达／切换 3588／1889 ms，均未过 1 秒。受影响前后端修改仅本机。

### 2026-12-03 · Coupons 与登录品牌名

- 品牌顶栏读取同源只读会话接口，显示 `customer.nickname` 或登录邮箱。QA 824 显示真实昵称，访客显示 Brand Hub。Coupons 只读当前品牌渠道实际目录，忽略历史样例。DTC 的三张 QA 券有两条可用唯一兑换码，Amazon 不读取 DTC 记录。
- 通过新版详情保存 `hommio_coupon.claim_limit` 再刷新读回。停用一张 QA 券后实卡 `/records` 移除该优惠，码池数量一致。验收后恢复 `enabled` 和 `claim_limit`，未领取、撤回或核销任何实际码。
- Shopify 导入使用授权店铺的真实折扣。QA 测试店的管理凭据无法解析，页面提示重新授权。本次未完成真实折扣导入、增加码及核销。Excel 需确定是把已有有效码绑定到折扣，还是在店铺创建新折扣。此项当时由旧工作区提供。12 月 3 日更新后，Amazon 优惠维护统一从新版 Resources → Coupons 进入。
- Segment coupons 按当前账号套餐只读实际分群和绑定。QA 的 All shoppers 与已落库三项候选读回；后台切换实测 850 ms。新保存须先保证原子替换，旧实现先删后插。

### 12 月 3 日 · 单一 Brand Hub 界面

| 业务入口 | 新版内的操作 | 验证范围 |
| --- | --- | --- |
| 首页、Orders、Batches、Campaign、资源、报表及设置 | 所有菜单共用 V1.1；原 Admin 和 Reorder 收藏进入同渠道新版，旧订单业务单号以同品牌、同渠道解析。 | 8081 登录 MOSH QA 824，Chrome 走查 DTC 22、Amazon 17 个页面与渠道组合，各页加载成功，页面内未发现旧管理页链接。订单 150 的数量为 1,000，跨渠道找不到同一订单。 |
| Resources → Coupons、Products（Amazon） | 亚马逊卖家优惠导入、ASIN 匹配、促销、补码以及卖家商品新增和 CSV 导入均使用新版表格与弹窗。卖家目录和实卡商品目录各读自己的记录。 | QA 824 的实卡目录有 2 项，首项 Chocolate Sea Salt 直达 455、切换 862 毫秒并可打开详情。独立的卖家账户、卖家商品和优惠均为空，管理入口显示实际配置条件。非空写入和失败反馈通过受控浏览器回归，尚待有卖家资料的授权账号实测。 |
| Resources → Coupons → Segment coupons（DTC） | 在新版读取当前品牌可用人群及已分配优惠。正式分配维持只读。 | QA 824 实际读到 All shoppers 和 3 张可选券；刷新一致。直达和菜单切换到业务字段分别 604、847 毫秒。 |
| Settings → Integrations、Brand identity、Account | 在新版查看当前商户配置、操作授权、核对资料可写范围及退出。OAuth 结果回到对应提供方的 DTC 页面。登录后回到原页和渠道。 | 已确认实际 QA 品牌会话及同页返回，和隔离条件下的配置、权限与回调反馈。第三方真实授权和核销单独验收。 |

设置实测使用 QA 824。桌面／手机各测首次直达和从 Integrations 切换，单位为毫秒。

| 业务字段 | 桌面直达／切换 | 手机直达／切换 |
| --- | --- | --- |
| Shopify 已保存的测试店域名（每种屏宽 3 个新会话） | 427–599／477–510 | 420–847／346–483 |
| Klaviyo 实际连接状态 | 464／328 | 493／415 |
| Toki 实际连接状态 | 360／414 | 361／812 |
| Amazon 卖家未配置状态 | 427／346 | 414／465 |

手机 Account 的实际登录邮箱直达 61 毫秒，退出后可从新版登录页回到原设置。Brand identity 按原有写入条件读取本品牌磁贴，QA 824 暂无符合条件的磁贴；桌面／手机直达空状态分别为 1470／881 毫秒。此账号无法验收外观的非空品牌字段或真实保存。

Shopify 首轮直达／切换在桌面为 1268／514 毫秒，手机为 707／409 毫秒。合并身份和域名查询后，桌面直达／切换三次为 599／478、451／510、427／477 毫秒，手机为 847／483、443／428、420／346 毫秒。凭据核验在域名绘制后独立完成。

### 12 月 3 日 · Points、Membership、Analytics 与 Dashboard 接库回归

| 菜单 | QA 824 实测 | 待验 |
| --- | --- | --- |
| Points | 行内保存购物清单、打开卡、推荐点击及领券分值，实际手机钱包先 45→49，再 49→59，后台最终 24 分。重试、超日限、Amazon 均未发额外积分。三项新增规则的牌面分值直达 417–1033 毫秒，切换 381–423 毫秒。 | DTC 的部分冷开超过 1 秒，Toki 外部积分待供应商合同。 |
| Membership | 实际 Toki 状态可见，Shopify 授权单独核验，Amazon 无入口。Toki 状态直达／切换多次有高于 1 秒的样本。 | Toki 等级、权益映射及同步。 |
| Analytics → Quikr | DTC 3→4 次，Amazon 0→1 次。两个试验查询各自落库并分别读回，命中率分别 25%、0%。DTC 指标直达／切换 1001／814 毫秒，Amazon 391／830 毫秒。 | 搜索与打开结果缺同一操作 ID，暂不能按搜索对账跳转率。 |
| Dashboard | 维持原日期、设置、Campaign 和履约入口。报告更新为真实范围活动、已登记卡、估算收入家庭及已报告收入。QA DTC 有真实活动，Amazon 空活动样式已走查。提前读后的直达／切换 DTC 1023／456 毫秒，Amazon 444／415 毫秒。 | DTC 冷开仍有超过 1 秒样本。Brand identity 的消费者预览仍使用独立样例页，真实预览需选中同品牌同渠道的实卡。 |

### 2026-12-03 · DTC Community Discovery

Resources → Community 的 DTC 设置入口为 Discovery。品牌运营保存所选平台、关键词、标签与账号，写 `hommio_community_setting.discovery_criteria/discovery_revision`。启动后在 `hommio_community_discovery_run` 留任务快照；受托采集服务完成条目写入 `hommio_community_post`。Content Library、Consumer Preview 和同期登记卡读 `hommio_visible_community_post`。关联商品按同品牌 DTC 验证，可为空。Amazon 仅显示该品牌 Amazon 商品的真实高星评价。旧 DTC Collection settings 验收为历史记录。外部流程见 [采集方交接](community-discovery-worker.md)。
