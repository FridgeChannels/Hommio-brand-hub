# Brand Hub 库表与字段字典

2026-12-02 从 fridgechannel 的 PostgreSQL 系统目录只读核对。下表覆盖新版全部 hommio 对象、两个端点直接复用的主要业务表及对照用的旧表；不收录平台无关业务、认证系统或凭证保管库的内部结构。列出的类型、非空属性、默认值、主外键及独立唯一索引均取自实库。表按业务流程排列。

[逐个菜单的写入责任、消费者读法、冲突与验收](brand-hub-menu-contract.md)

“可空”描述数据库约束。发布、授权和领券的业务校验可以更严格。视图的可空性在系统目录中通常较宽。密钥、优惠码、顾客邮箱等只列字段定义，无样本值。旧表保留原用途，归入字典不代表新增写入授权。

| 业务对象 | 每行存什么 |
| --- | --- |
| [customer](#customer) | 品牌租户及后台账号映射 |
| [order](#order) | 品牌向 Hommio 购买磁贴的订单 |
| [order_item](#order_item) | 采购订单明细 |
| [fc_order_fulfillment](#fc_order_fulfillment) | 采购订单的履约进度 |
| [magnet](#magnet) | 实物生产主档，一件磁贴一行 |
| [hommio_order_channel](#hommio_order_channel) | 订单明确的销售渠道 |
| [hommio_order_design](#hommio_order_design) | 订单锁定的正反面设计 |
| [hommio_box](#hommio_box) | 一只箱子，属于同品牌的一笔订单 |
| [hommio_card](#hommio_card) | 装箱登记，一张卡归属一个箱子 |
| [hommio_card_import](#hommio_card_import) | 一次装箱导入及其来源凭证 |
| [hommio_brand_setting](#hommio_brand_setting) | 品牌级箱规、Brand identity 及券包展示设置 |
| [hommio_channel_content](#hommio_channel_content) | 默认内容归属和渠道店铺配置 |
| [hommio_campaign](#hommio_campaign) | 一项投放活动的有效期、状态和优先级 |
| [hommio_audience_rule](#hommio_audience_rule) | 活动或问卷的一条受众条件 |
| [hommio_content_block](#hommio_content_block) | 活动或渠道默认内容的一个内容块 |
| [hommio_dimension_def](#hommio_dimension_def) | 可选维度定义及适用条件 |
| [hommio_dimension_value](#hommio_dimension_value) | 一张卡的一个维度事实 |
| [hommio_store_promotion](#hommio_store_promotion) | 品牌店铺促销选项；与发券活动分别维护 |
| [hommio_product](#hommio_product) | 品牌与渠道下的来源商品目录 |
| [hommio_product_list](#hommio_product_list) | 品牌渠道的首页商品列表 |
| [hommio_product_list_item](#hommio_product_list_item) | 列表的一款商品及位置 |
| [hommio_tracking](#hommio_tracking) | 渠道外跳追踪参数 |
| [hommio_recipe](#hommio_recipe) | 平台模板或品牌菜谱 |
| [hommio_pairing](#hommio_pairing) | 菜谱的文字搭配 |
| [hommio_list_item](#hommio_list_item) | 按 SN 共享的清单项目 |
| [hommio_list_operation](#hommio_list_operation) | 家庭清单操作防重记录 |
| [hommio_community_setting](#hommio_community_setting) | 品牌社区授权与渠道采集配置 |
| [hommio_community_post](#hommio_community_post) | 来源帖子或评价与关联商品 |
| [hommio_visible_community_post](#hommio_visible_community_post) | 消费者可见社区内容视图，数据来自帖子、商品和渠道规则 |
| [hommio_community_save](#hommio_community_save) | 一张卡对一个帖子的收藏 |
| [hommio_quikr_link](#hommio_quikr_link) | 一个渠道的快捷入口或自定义服务链接 |
| [hommio_quikr_document](#hommio_quikr_document) | 一个渠道生成的一份检索说明 |
| [hommio_coupon](#hommio_coupon) | 外部优惠目录及品牌领取设置 |
| [hommio_coupon_unlock](#hommio_coupon_unlock) | 一张券在一类受众下的解锁门槛 |
| [hommio_coupon_asin](#hommio_coupon_asin) | Amazon 券适用的单个 ASIN |
| [fc_coupon_campaign](#fc_coupon_campaign) | FC 发券活动，负责规则和码池 |
| [fc_coupon_code](#fc_coupon_code) | 单个可分配或共享的优惠码 |
| [fc_coupon_assignment](#fc_coupon_assignment) | 磁贴的一次发券分配 |
| [fc_coupon_redemption](#fc_coupon_redemption) | 一次由订单确认的核销 |
| [hommio_action_def](#hommio_action_def) | 平台提供的积分动作 |
| [hommio_brand_action](#hommio_brand_action) | 一个品牌对一个动作的计分配置 |
| [hommio_action_tier_reward](#hommio_action_tier_reward) | 一个动作在一个会员档的覆盖配置 |
| [hommio_point_ledger](#hommio_point_ledger) | 按 SN 记录的一笔 Hommio 积分 |
| [hommio_action_report](#hommio_action_report) | 发给外部积分服务的动作事实 |
| [hommio_survey](#hommio_survey) | 品牌问卷及时间、复填、奖励规则 |
| [hommio_survey_question](#hommio_survey_question) | 问卷的一道题 |
| [hommio_survey_response](#hommio_survey_response) | 一次提交中的一题答案 |
| [customer_shopify_config](#customer_shopify_config) | 每品牌店铺商家授权与顾客登录配置 |
| [customer_klaviyo_config](#customer_klaviyo_config) | 每品牌 Klaviyo 授权引用与账号资料 |
| [reorder_selling_account](#reorder_selling_account) | Amazon 设置页复用的卖家账号 |
| [reorder_brand_settings](#reorder_brand_settings) | Amazon 设置模块沿用的品牌准备状态 |
| [hommio_integration](#hommio_integration) | 外部服务的状态和凭证引用 |
| [hommio_device_session](#hommio_device_session) | 当前浏览器与该卡的 Shopify 顾客会话 |
| [hommio_device_oauth](#hommio_device_oauth) | 顾客授权过程中的一次性状态 |
| [magnet_brand_param](#magnet_brand_param) | 沿用的品牌形象及旧磁贴体验参数 |
| [hommio_event](#hommio_event) | 磁贴行为事实 |
| [hommio_attribution_report](#hommio_attribution_report) | 来源系统按品牌渠道和期间导入的归因报表 |
| [hommio_metric_def](#hommio_metric_def) | 指标定义及适用渠道；界面仍含内置目录 |
| [hommio_dashboard_layout](#hommio_dashboard_layout) | 已建的品牌渠道指标排序表；当前看板布局另存在浏览器 |
| [customer_packages](#customer_packages) | 旧后台套餐与功能权限 |
| [klaviyo_segment](#klaviyo_segment) | 旧后台缓存的 Klaviyo 分群 |
| [fc_segment_coupon_config](#fc_segment_coupon_config) | 旧 Segment Coupons 的分群发券配置 |
| [fc_coupon_campaign_segments](#fc_coupon_campaign_segments) | 旧 FC 发券活动与 Klaviyo 人群关联 |
| [customer_coupon_settings](#customer_coupon_settings) | 旧 FC 折扣模式，非新版积分门槛 |
| [fc_user_identity](#fc_user_identity) | 旧 FC 持有人身份；不作为新磁贴的浏览器登录依据 |
| [shopify_products](#shopify_products) | 旧采集商品表；不作为新版渠道商品目录 |
| [payment](#payment) | 品牌采购单付款或退款记录 |
| [finance_handoff](#finance_handoff) | 采购单财务交接记录，仅用于有权限的订单详情 |
| [fc_order_fulfillment_event](#fc_order_fulfillment_event) | 订单履约时间线记录 |
| [shipping_address](#shipping_address) | 采购订单收货地址 |
| [magnet_pricing_plan](#magnet_pricing_plan) | 采购历史定价方案 |
| [reorder_discount](#reorder_discount) | 旧 Amazon 优惠或促销记录，保留原运营用途 |
| [reorder_discount_product](#reorder_discount_product) | 旧 Amazon 优惠关联卖家及商品版本 |
| [reorder_discount_import](#reorder_discount_import) | Seller Central 优惠导入记录 |
| [reorder_claim_code](#reorder_claim_code) | 旧 Amazon 促销的码池 |
| [reorder_product_version](#reorder_product_version) | 旧 Amazon 卖家目录商品版本，可作为来源映射 |

### customer

品牌租户及后台账号映射。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `bigint` | 否 | `nextval('user_id_seq'::regclass)` | 本表记录标识 |
| `nickname` | `character varying(64)` | 是 | — | 账号昵称；品牌展示名称使用 hommio_brand_setting.brand_name |
| `avatar_url` | `text` | 是 | — | 后台账号头像地址 |
| `email` | `character varying(128)` | 是 | — | 品牌后台账号邮箱 |
| `phone` | `character varying(32)` | 是 | — | 联系电话 |
| `status` | `smallint` | 是 | `1` | 记录在所属业务中的状态，合法取值见本表约束或来源系统 |
| `created_at` | `timestamp with time zone` | 是 | `CURRENT_TIMESTAMP` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 是 | `CURRENT_TIMESTAMP` | 分别记录创建时间、最近更新时间 |
| `expired` | `date` | 是 | — | 账号到期标记或时间，按列类型解释，沿用原账号逻辑 |
| `credits` | `numeric` | 是 | — | 品牌账户的业务额度，与消费者积分分开 |
| `auth_user_id` | `uuid` | 是 | — | 后台登录主体的 Auth 用户编号，用来解析品牌 |
| `industry_solution_id` | `bigint` | 是 | — | 所属行业解决方案 |
| `logo_url` | `text` | 是 | — | 品牌标志图片地址 |
| `primary_color` | `text` | 是 | — | 品牌主色或辅色 |
| `shop_url` | `text` | 是 | — | 品牌店铺链接 |
| `product_line` | `text` | 否 | `'dtc'::text` | Brand commerce line entitlement: dtc \| asin_plus \| both |

数据库关系与约束

- `FOREIGN KEY (auth_user_id) REFERENCES auth.users(id)`
- `UNIQUE (auth_user_id)`
- `FOREIGN KEY (industry_solution_id) REFERENCES industry_solution(id)`
- `CHECK ((product_line = ANY (ARRAY['dtc'::text, 'asin_plus'::text, 'both'::text])))`
- `PRIMARY KEY (id)`

### order

品牌向 Hommio 购买磁贴的订单。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `bigint` | 否 | `nextval('order_id_seq'::regclass)` | 本表记录标识 |
| `order_no` | `character varying(64)` | 否 | — | 品牌采购订单的业务单号 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `quantity` | `integer` | 否 | `1` | 订单或明细的购买数量 |
| `amount` | `numeric(10,2)` | 否 | `0` | 采购订单金额字段 |
| `shipping_fee` | `numeric(10,2)` | 是 | `0` | 税费或运费，以字段名为准 |
| `tax_fee` | `numeric(10,2)` | 是 | `0` | 税费或运费，以字段名为准 |
| `total_amount` | `numeric(10,2)` | 否 | `0` | 含费用的订单总额 |
| `status` | `smallint` | 是 | `0` | 记录在所属业务中的状态，合法取值见本表约束或来源系统 |
| `payment_method` | `character varying(32)` | 是 | — | 支付方式或支付时间 |
| `payment_time` | `timestamp with time zone` | 是 | — | 支付方式或支付时间 |
| `shipping_address` | `text` | 是 | — | 收货地址 |
| `receiver_name` | `character varying(64)` | 是 | — | 收件人姓名或电话 |
| `receiver_phone` | `character varying(32)` | 是 | — | 收件人姓名或电话 |
| `remark` | `text` | 是 | — | 履约或订单备注 |
| `created_at` | `timestamp with time zone` | 是 | `CURRENT_TIMESTAMP` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 是 | `CURRENT_TIMESTAMP` | 分别记录创建时间、最近更新时间 |
| `shipping_address_id` | `bigint` | 是 | — | 关联 shipping_address.id，新订单使用此字段 |
| `magnet_config_id` | `bigint` | 是 | — | 原实体生产配置的 CTA 编号或配置编号 |
| `pricing_plan_id` | `bigint` | 是 | — | Snapshot: selected pricing plan id |
| `currency` | `text` | 否 | `'USD'::text` | 金额所用币种 |
| `unit_price_cents` | `integer` | 是 | — | Snapshot: unit price in cents for the order product item |
| `credits_per_unit` | `integer` | 是 | — | Snapshot: credits per unit for this order |
| `credits_to_award` | `integer` | 是 | — | Snapshot: credits to award after payment |
| `credits_awarded` | `integer` | 否 | `0` | Actual credits awarded (idempotency) |
| `credits_awarded_at` | `timestamp with time zone` | 是 | — | Timestamp when credits were awarded |
| `industry_solution_id` | `bigint` | 是 | — | 关联 industry_solution.id，创建订单时写入 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE CASCADE`
- `UNIQUE (id, customer_id)`
- `FOREIGN KEY (industry_solution_id) REFERENCES industry_solution(id)`
- `FOREIGN KEY (magnet_config_id) REFERENCES magnet_config(id)`
- `UNIQUE (order_no)`
- `PRIMARY KEY (id)`
- `FOREIGN KEY (pricing_plan_id) REFERENCES magnet_pricing_plan(id)`
- `FOREIGN KEY (shipping_address_id) REFERENCES shipping_address(id) ON DELETE SET NULL`

### order_item

采购订单明细。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `bigint` | 否 | `nextval('order_item_id_seq'::regclass)` | 本表记录标识 |
| `order_id` | `bigint` | 否 | — | 品牌采购订单编号 |
| `magnet_id` | `bigint` | 是 | — | 实体磁贴编号，指 magnet.id |
| `item_name` | `character varying(128)` | 否 | — | 采购订单明细的名称或类型 |
| `item_type` | `character varying(32)` | 是 | — | 采购订单明细的名称或类型 |
| `unit_price` | `numeric(10,2)` | 否 | — | 单位价格 |
| `quantity` | `integer` | 否 | `1` | 订单或明细的购买数量 |
| `subtotal` | `numeric(10,2)` | 否 | — | 此行小计 |
| `created_at` | `timestamp with time zone` | 是 | `CURRENT_TIMESTAMP` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `FOREIGN KEY (magnet_id) REFERENCES magnet_config(id) ON DELETE SET NULL`
- `FOREIGN KEY (order_id) REFERENCES "order"(id) ON DELETE CASCADE`
- `PRIMARY KEY (id)`

### fc_order_fulfillment

采购订单的履约进度。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `bigint` | 否 | — | 本表记录标识 |
| `order_id` | `bigint` | 否 | — | 品牌采购订单编号 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `status` | `text` | 否 | — | 记录在所属业务中的状态，合法取值见本表约束或来源系统 |
| `last_active_status` | `text` | 是 | — | Last non-hold/non-cancelled status, used to preserve progress while an order is on hold |
| `action_required` | `boolean` | 否 | `false` | 是否需要处理下一项履约操作 |
| `next_action_title` | `text` | 是 | — | 下一步履约操作的标题、说明或期限 |
| `next_action_description` | `text` | 是 | — | 下一步履约操作的标题、说明或期限 |
| `next_action_due_at` | `timestamp with time zone` | 是 | — | 下一步履约操作的标题、说明或期限 |
| `carrier` | `text` | 是 | — | 承运商 |
| `tracking_number` | `text` | 是 | — | 物流单号或查询链接 |
| `tracking_url` | `text` | 是 | — | 物流单号或查询链接 |
| `shipped_at` | `timestamp with time zone` | 是 | — | 发货时间或妥投时间 |
| `estimated_delivery_start` | `timestamp with time zone` | 是 | — | 预计交付时间范围的起点或终点 |
| `estimated_delivery_end` | `timestamp with time zone` | 是 | — | 预计交付时间范围的起点或终点 |
| `delivered_at` | `timestamp with time zone` | 是 | — | 发货时间或妥投时间 |
| `distribution_status` | `text` | 是 | — | 分发进度状态或分发方式 |
| `distribution_method` | `text` | 是 | — | 分发进度状态或分发方式 |
| `planned_quantity` | `integer` | 是 | — | 计划分发数量或实际已分发数量 |
| `distributed_quantity` | `integer` | 否 | `0` | 计划分发数量或实际已分发数量 |
| `distribution_start_at` | `timestamp with time zone` | 是 | — | 开始分发时间或分发说明 |
| `distribution_notes` | `text` | 是 | — | 开始分发时间或分发说明 |
| `hold_reason` | `text` | 是 | — | 暂停或取消原因 |
| `cancel_reason` | `text` | 是 | — | 暂停或取消原因 |
| `invoice_number` | `text` | 是 | — | Optional customer-facing invoice identifier; payment_no is not used as an invoice number |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `CHECK (((NOT action_required) OR (length(TRIM(BOTH FROM COALESCE(next_action_title, ''::text))) > 0)))`
- `CHECK (((status <> 'cancelled'::text) OR (length(TRIM(BOTH FROM COALESCE(cancel_reason, ''::text))) > 0)))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE CASCADE`
- `CHECK (((shipped_at IS NULL) OR (delivered_at IS NULL) OR (delivered_at >= shipped_at)))`
- `CHECK ((distributed_quantity >= 0))`
- `CHECK (((planned_quantity IS NULL) OR (distributed_quantity <= planned_quantity)))`
- `CHECK (((distribution_method IS NULL) OR (distribution_method = ANY (ARRAY['brand_warehouse'::text, 'third_party_logistics'::text, 'selected_shopify_orders'::text, 'manual_distribution'::text, 'not_decided'::text]))))`
- `CHECK (((distribution_status IS NULL) OR (distribution_status = ANY (ARRAY['not_planned'::text, 'planning'::text, 'ready'::text, 'distributing'::text, 'completed'::text]))))`
- `CHECK (((estimated_delivery_start IS NULL) OR (estimated_delivery_end IS NULL) OR (estimated_delivery_end >= estimated_delivery_start)))`
- `CHECK (((status <> 'on_hold'::text) OR (length(TRIM(BOTH FROM COALESCE(hold_reason, ''::text))) > 0)))`
- `CHECK (((last_active_status IS NULL) OR (last_active_status = ANY (ARRAY['payment_pending'::text, 'order_confirmed'::text, 'awaiting_brand_inputs'::text, 'design_in_progress'::text, 'awaiting_design_approval'::text, 'design_approved'::text, 'production'::text, 'quality_check'::text, 'ready_to_ship'::text, 'shipped'::text, 'delivered'::text, 'distribution_planning'::text, 'distributing'::text, 'completed'::text]))))`
- `FOREIGN KEY (order_id, customer_id) REFERENCES "order"(id, customer_id) ON DELETE CASCADE`
- `UNIQUE (order_id, customer_id)`
- `UNIQUE (order_id)`
- `PRIMARY KEY (id)`
- `CHECK (((planned_quantity IS NULL) OR (planned_quantity >= 0)))`
- `CHECK ((status = ANY (ARRAY['payment_pending'::text, 'order_confirmed'::text, 'awaiting_brand_inputs'::text, 'design_in_progress'::text, 'awaiting_design_approval'::text, 'design_approved'::text, 'production'::text, 'quality_check'::text, 'ready_to_ship'::text, 'shipped'::text, 'delivered'::text, 'distribution_planning'::text, 'distributing'::text, 'completed'::text, 'on_hold'::text, 'cancelled'::text])))`
- `CHECK (((tracking_url IS NULL) OR (tracking_url ~* '^https://'::text)))`

### magnet

实物生产主档，一件磁贴一行。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `bigint` | 否 | — | 本表记录标识 |
| `magnet_config_cta_id` | `bigint` | 否 | — | 原实体生产配置的 CTA 编号或配置编号 |
| `customer_id` | `bigint` | 是 | — | Hommio 品牌客户编号，关联 customer.id |
| `magnet_config_id` | `bigint` | 是 | — | 原实体生产配置的 CTA 编号或配置编号 |
| `url` | `character varying` | 是 | — | 该记录的公开目的地址；展示前按上下文校验 |
| `role` | `character varying` | 是 | — | 实体生产系统的角色或阶段，沿用生产记录 |
| `stage` | `character varying` | 是 | — | 实体生产系统的角色或阶段，沿用生产记录 |
| `sn` | `character varying` | 是 | — | 磁贴序列号，供登记和反查实体 |
| `zip_code` | `character varying` | 是 | — | 原磁贴记录的邮编 |
| `formatted` | `character varying` | 是 | — | 实体系统的格式化标记，正式装箱以登记表为准 |
| `shop_order_item_id` | `bigint` | 是 | — | 原生产系统关联的商店订单或明细编号 |
| `shop_order_id` | `bigint` | 是 | — | 原生产系统关联的商店订单或明细编号 |
| `validate_code` | `text` | 是 | — | 原实物验证用的编码及其原始值，消费者首页无读取需求 |
| `validate_code_raw` | `text` | 是 | — | 原实物验证用的编码及其原始值，消费者首页无读取需求 |
| `back_image_with_code_url` | `text` | 是 | — | 已渲染编码的磁贴背面图片地址 |
| `back_with_code_render_status` | `text` | 是 | — | 背图生成状态、完成时间或最近错误 |
| `back_with_code_rendered_at` | `timestamp with time zone` | 是 | — | 背图生成状态、完成时间或最近错误 |
| `back_with_code_render_error` | `text` | 是 | — | 背图生成状态、完成时间或最近错误 |

数据库关系与约束

- `UNIQUE (id, customer_id, sn)`
- `CHECK (((back_with_code_render_status IS NULL) OR (back_with_code_render_status = ANY (ARRAY['pending'::text, 'success'::text, 'failed'::text]))))`
- `PRIMARY KEY (id)`
- `UNIQUE (sn)`
- `UNIQUE (validate_code)`
- `UNIQUE (validate_code_raw)`

### hommio_order_channel

订单明确的销售渠道。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `order_id` | `bigint` | 否 | — | 连同 `customer_id` 指向 `order` |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `FOREIGN KEY (order_id, customer_id) REFERENCES "order"(id, customer_id)`
- `PRIMARY KEY (order_id, customer_id)`

### hommio_order_design

订单锁定的正反面设计。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `order_id` | `bigint` | 否 | — | 订单 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `side` | `text` | 否 | — | `front` 或 `back` |
| `image_url` | `text` | 否 | — | 该面的图 |
| `locked_at` | `timestamp with time zone` | 是 | — | 锁定时间 |

数据库关系与约束

- `FOREIGN KEY (order_id, customer_id) REFERENCES "order"(id, customer_id)`
- `PRIMARY KEY (order_id, customer_id, side)`
- `CHECK ((side = ANY (ARRAY['front'::text, 'back'::text])))`

### hommio_box

一只箱子，属于同品牌的一笔订单。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键。`hommio_card.box_id`、圈人规则的 `box_id` 指这里 |
| `customer_id` | `bigint` | 否 | — | 品牌。和 `id` 一起唯一，给卡的外键用 |
| `order_id` | `bigint` | 否 | — | 所属订单 |
| `box_code` | `text` | 否 | — | 品牌内唯一的箱子编号，1 到 80 个字符 |
| `capacity` | `integer` | 否 | — | 这箱的容量。2026-12-01 起只要求大于 0，不再限制 500 或 1000 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 创建时间 |

数据库关系与约束

- `CHECK ((capacity > 0))`
- `CHECK (((char_length(btrim(box_code)) >= 1) AND (char_length(btrim(box_code)) <= 80)))`
- `UNIQUE (customer_id, box_code)`
- `UNIQUE (id, customer_id)`
- `FOREIGN KEY (order_id, customer_id) REFERENCES "order"(id, customer_id)`
- `PRIMARY KEY (id)`

### hommio_card

装箱登记，一张卡归属一个箱子。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `sn` | `text` | 否 | — | 卡号。主键的一部分，另外全局唯一。形式是 4 到 80 位大写字母、数字或连字符 |
| `box_id` | `uuid` | 否 | — | 所属箱子 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 创建时间 |
| `magnet_id` | `bigint` | 是 | — | 对应实物 magnet.id，登记写入；历史空值由上下文查询按 SN 与品牌核验 |

数据库关系与约束

- `FOREIGN KEY (box_id, customer_id) REFERENCES hommio_box(id, customer_id)`
- `UNIQUE (magnet_id)`
- `FOREIGN KEY (magnet_id, customer_id, sn) REFERENCES magnet(id, customer_id, sn)`
- `PRIMARY KEY (customer_id, sn)`
- `CHECK ((sn ~ '^[A-Z0-9-]{4,80}$'::text))`
- `UNIQUE (sn)`

### hommio_card_import

一次装箱导入及其来源凭证。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 本表记录标识 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `box_id` | `uuid` | 否 | — | 本次登记所属的箱子 |
| `source_ref` | `text` | 否 | — | 履约方导入凭证，同一箱的登记可追溯和重试 |
| `serials` | `text[]` | 否 | — | 本次登记的规范化 SN 集合 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `FOREIGN KEY (box_id, customer_id) REFERENCES hommio_box(id, customer_id)`
- `UNIQUE (customer_id, box_id, source_ref)`
- `PRIMARY KEY (id)`

### hommio_brand_setting

品牌级箱规、Brand identity 及券包展示设置。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | 主键，指向 `customer` |
| `default_box_capacity` | `integer` | 否 | `1000` | 新建箱子时抄入 `hommio_box.capacity`。必须大于 0 |
| `brand_name` | `text` | 是 | — | Brand identity 保存的品牌展示名称，DTC 和 Amazon 共用。 |
| `wallet_logo_url` | `text` | 是 | — | 券包积分卡专用图；缺省使用品牌名 |
| `wallet_shop_url` | `text` | 是 | — | 已领取券的 Shop Now 地址；可回退到本品牌有效 Shopify 店铺 |

数据库关系与约束

- `CHECK ((default_box_capacity > 0))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (customer_id)`
- `CHECK (((wallet_logo_url IS NULL) OR (wallet_logo_url ~* '^https://[^[:space:]/@]+([/?#][^[:space:]]*)?$'::text)))`
- `CHECK (((wallet_shop_url IS NULL) OR (wallet_shop_url ~* '^https://[^[:space:]/@]+([/?#][^[:space:]]*)?$'::text)))`

### hommio_channel_content

默认内容归属和渠道店铺配置。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 品牌渠道默认内容所有者编号；默认 Banner 的 content_block.owner_id 指向此值 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `channel` | `text` | 否 | — | 业务渠道；FC 发券行的来源标记遵循 FC 分配合同 |
| `storefront_shop_domain` | `text` | 是 | — | 用于 Shopify 商品展示的验证店域名 |
| `storefront_origin` | `text` | 是 | — | 同店验证后的公开商品站点来源（协议及主机） |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `UNIQUE (customer_id, channel)`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (id)`
- `CHECK ((((storefront_shop_domain IS NULL) AND (storefront_origin IS NULL)) OR ((channel = 'dtc'::text) AND (storefront_shop_domain IS NOT NULL) AND (storefront_origin IS NOT NULL) AND (storefront_shop_domain ~ '^[a-z0-9][a-z0-9-]*[.]myshopify[.]com$'::text) AND (storefront_origin ~ '^https://[a-z0-9][a-z0-9.-]*[a-z0-9]$'::text))))`

### hommio_campaign

一项投放活动的有效期、状态和优先级。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键。内容块和圈人规则的 `owner_id` 指这里 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |
| `name` | `text` | 否 | — | 活动名 |
| `starts_at` | `timestamp with time zone` | 否 | — | 开始。区间外的卡看默认内容 |
| `ends_at` | `timestamp with time zone` | 否 | — | 结束 |
| `status` | `text` | 否 | `'draft'::text` | `draft` 或 `published`。只有已发布的活动进入 Quikr 和卡面 |
| `priority` | `integer` | 否 | `0` | 多条活动同时命中时，数值大的 Banner 在前 |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (id)`
- `CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])))`

### hommio_audience_rule

活动或问卷的一条受众条件。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `owner_type` | `text` | 否 | — | `campaign` 或 `survey` |
| `owner_id` | `uuid` | 否 | — | owner_type=campaign 指活动 id，survey 指问卷 id；应用关联 |
| `kind` | `text` | 否 | — | `batch` 用箱子，`dimension` 用维度 |
| `box_id` | `uuid` | 是 | — | `kind = batch` 时是 `hommio_box.id` |
| `dimension_key` | `text` | 是 | — | `kind = dimension` 时指向维度定义 |
| `operator` | `text` | 否 | `'eq'::text` | 比较方式。现在只用等于 |
| `value` | `text` | 是 | — | 维度要等于的值 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `FOREIGN KEY (dimension_key) REFERENCES hommio_dimension_def(key)`
- `CHECK ((kind = ANY (ARRAY['batch'::text, 'dimension'::text])))`
- `CHECK ((owner_type = ANY (ARRAY['campaign'::text, 'survey'::text])))`
- `PRIMARY KEY (id)`

### hommio_content_block

活动或渠道默认内容的一个内容块。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `owner_type` | `text` | 否 | — | `campaign` 或 `default` |
| `owner_id` | `uuid` | 否 | — | owner_type=campaign 指活动 id，default 指 hommio_channel_content.id；应用关联 |
| `block_type` | `text` | 否 | — | 块类型 |
| `payload` | `jsonb` | 否 | — | 结构由 block_type 决定。hero 的字段、二选一跳转和默认内容见菜单合同 |
| `sort` | `integer` | 否 | `0` | 同一主人下的顺序 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `CHECK ((owner_type = ANY (ARRAY['campaign'::text, 'default'::text])))`
- `PRIMARY KEY (id)`
- `CREATE UNIQUE INDEX hommio_one_campaign_hero ON public.hommio_content_block USING btree (customer_id, owner_id) WHERE ((owner_type = 'campaign'::text) AND (block_type = 'hero'::text))`

### hommio_dimension_def

可选维度定义及适用条件。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `key` | `text` | 否 | — | 主键。圈人规则和值表都用这个 key |
| `label` | `text` | 否 | — | 给人看的名称 |
| `channels` | `text[]` | 否 | — | 哪些渠道能用这行。值是 `dtc`、`amazon` |
| `grain` | `text` | 否 | — | `sn`、`box` 或 `customer`。Batch 的粒度是 `box` |
| `filterable` | `boolean` | 否 | `true` | false 时不能拿来圈人。没有稳定来源的行先关着 |
| `value_type` | `text` | 否 | `'text'::text` | 值的类型说明。判断代码不靠这个字段分支 |
| `requires` | `text` | 否 | `'always'::text` | `always`、`shopify_and_toki`、`klaviyo`。品牌没满足条件时，Campaign 和问卷都不显示这行。2026-12-01 已应用到 fridgechannel |

数据库关系与约束

- `CHECK ((grain = ANY (ARRAY['sn'::text, 'box'::text, 'customer'::text])))`
- `PRIMARY KEY (key)`
- `CHECK ((requires = ANY (ARRAY['always'::text, 'shopify_and_toki'::text, 'klaviyo'::text])))`

### hommio_dimension_value

一张卡的一个维度事实。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `sn` | `text` | 否 | — | 哪张卡。没有指向 `hommio_card` 的外键 |
| `dimension_key` | `text` | 否 | — | 指向 `hommio_dimension_def.key` |
| `value` | `text` | 否 | — | 事实值。shopping_ingredient 取当前清单规范化名称，amazon_asin 存该卡实际 ASIN |
| `observed_at` | `timestamp with time zone` | 否 | `now()` | 观察到的时间 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `FOREIGN KEY (dimension_key) REFERENCES hommio_dimension_def(key)`
- `PRIMARY KEY (id)`

### hommio_store_promotion

品牌店铺促销选项；与发券活动分别维护。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |
| `title` | `text` | 否 | — | 名称 |
| `url` | `text` | 否 | — | 跳转地址 |
| `enabled` | `boolean` | 否 | `true` | 是否还能被选中 |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (id)`

### hommio_product

品牌与渠道下的来源商品目录。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键。社区 `product_id` 指向这里 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |
| `external_id` | `text` | 否 | — | 渠道里的商品编号 |
| `title` | `text` | 否 | — | 商品名。帖子和评价用它做整词匹配 |
| `tags` | `text[]` | 否 | `'{}'::text[]` | DTC 商品标签。社区自选模式要求命中其中的标签 |
| `url` | `text` | 是 | — | 商品自己的地址。社区链接用它，不用原文地址 |
| `handle` | `text` | 是 | — | DTC 的 Shopify handle |
| `product_type` | `text` | 是 | — | DTC 的 productType。Quikr 匹配词用它 |
| `vendor` | `text` | 是 | — | DTC 的 vendor |
| `status` | `text` | 是 | — | DTC 的 active、draft 或 archived。刷新只保留 active |
| `image_url` | `text` | 是 | — | 图片 |
| `price` | `text` | 是 | — | 来源商品的价格文本。真实销量排名另需销量事实 |
| `asin` | `text` | 是 | — | Amazon ASIN。外部编号也用它 |
| `brand` | `text` | 是 | — | Amazon brand |
| `product_types` | `text[]` | 否 | `'{}'::text[]` | Amazon productTypes |
| `classifications` | `text[]` | 否 | `'{}'::text[]` | Amazon classifications |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `UNIQUE (customer_id, channel, external_id)`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `UNIQUE (id, customer_id, channel)`
- `PRIMARY KEY (id)`

### hommio_product_list

品牌渠道的首页商品列表。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 本表记录标识 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `channel` | `text` | 否 | — | 业务渠道；FC 发券行的来源标记遵循 FC 分配合同 |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `UNIQUE (customer_id, channel)`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `UNIQUE (id, customer_id, channel)`
- `PRIMARY KEY (id)`

### hommio_product_list_item

列表的一款商品及位置。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `list_id` | `uuid` | 否 | — | 本品牌本渠道唯一的首页商品列表编号 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `channel` | `text` | 否 | — | 业务渠道；FC 发券行的来源标记遵循 FC 分配合同 |
| `position` | `integer` | 否 | — | 本列表内的人工展示顺序 |
| `product_id` | `uuid` | 否 | — | 指向品牌渠道目录 hommio_product.id |

数据库关系与约束

- `FOREIGN KEY (list_id, customer_id, channel) REFERENCES hommio_product_list(id, customer_id, channel) ON DELETE CASCADE`
- `UNIQUE (list_id, "position")`
- `PRIMARY KEY (list_id, product_id)`
- `CHECK (("position" >= 1))`
- `FOREIGN KEY (product_id, customer_id, channel) REFERENCES hommio_product(id, customer_id, channel)`

### hommio_tracking

渠道外跳追踪参数。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |
| `tag` | `text` | 否 | — | DTC 是 UTM 查询串。Amazon 是 Attribution tag |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (customer_id, channel)`

### hommio_recipe

平台模板或品牌菜谱。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 是 | — | 品牌。Hommio 默认菜谱可以不绑品牌 |
| `owner` | `text` | 否 | — | `hommio` 或 `brand` |
| `title` | `text` | 否 | — | 菜谱名 |
| `body` | `text` | 否 | — | 菜谱做法正文。旧后台新增函数当前仅复制标题，内容编辑待补 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `CHECK ((owner = ANY (ARRAY['hommio'::text, 'brand'::text])))`
- `PRIMARY KEY (id)`

### hommio_pairing

菜谱的文字搭配。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 是 | — | 品牌 |
| `owner` | `text` | 否 | — | `hommio` 或 `brand` |
| `ingredient_name` | `text` | 否 | — | 当前表保存文字，后台 Mate 也写进此列。没有外键能证明它对应哪款商品 |
| `recipe_id` | `uuid` | 否 | — | 所属菜谱，菜谱删除时级联 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `CHECK ((owner = ANY (ARRAY['hommio'::text, 'brand'::text])))`
- `PRIMARY KEY (id)`
- `FOREIGN KEY (recipe_id) REFERENCES hommio_recipe(id) ON DELETE CASCADE`

### hommio_list_item

按 SN 共享的清单项目。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `sn` | `text` | 否 | — | 哪张卡 |
| `label` | `text` | 否 | — | 持卡人写的内容 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 写入时间 |
| `purchased` | `boolean` | 否 | `false` | 该条清单是否已勾选购买 |
| `revision` | `integer` | 否 | `1` | 清单行版本；编辑与删除比对版本防止跨设备覆盖 |

数据库关系与约束

- `FOREIGN KEY (customer_id, sn) REFERENCES hommio_card(customer_id, sn) NOT VALID`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (id)`

### hommio_list_operation

家庭清单操作防重记录。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `sn` | `text` | 否 | — | 磁贴序列号，供登记和反查实体 |
| `operation_id` | `uuid` | 否 | — | 本张卡的一次清单操作键，重试沿用 |
| `request` | `jsonb` | 否 | — | 经校验的操作内容，用于鉴别重复请求和同号不同操作 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `FOREIGN KEY (customer_id, sn) REFERENCES hommio_card(customer_id, sn) ON DELETE CASCADE`
- `PRIMARY KEY (customer_id, sn, operation_id)`

### hommio_community_setting

品牌社区授权与渠道采集配置。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |
| `enabled` | `boolean` | 否 | `false` | Hommio 打开后才允许品牌改下面的列，才允许写入内容 |
| `sync_enabled` | `boolean` | 否 | `false` | 该渠道是否继续收集。关掉后已写入的帖子仍留在列表 |
| `mode` | `text` | 否 | `'default'::text` | `default` 是 Hommio 找好评。`custom` 只用 DTC |
| `sources` | `text[]` | 否 | `'{}'::text[]` | 自选渠道：`instagram`、`x`、`product_review`。默认模式忽略它 |
| `tags` | `text[]` | 否 | `'{}'::text[]` | 自选的商品标签。默认模式忽略它。Amazon 不能改成 custom |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `CHECK ((mode = ANY (ARRAY['default'::text, 'custom'::text])))`
- `PRIMARY KEY (customer_id, channel)`

### hommio_community_post

来源帖子或评价与关联商品。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon`。页面只读当前渠道 |
| `origin` | `text` | 否 | — | 旧约束：`official` 或 `unofficial`。现行展示不再用它区分卡片 |
| `author` | `text` | 是 | — | 作者 |
| `body` | `text` | 是 | — | 正文。评价没有正文则不写入 |
| `image_url` | `text` | 是 | — | 图片。空则页面不画图片 |
| `commentary` | `text` | 是 | — | 旧的点评字段。现行卡片不用它 |
| `source_url` | `text` | 是 | — | 原文链接 |
| `preview_url` | `text` | 是 | — | 旧的预览图。现行卡片用 `image_url` |
| `product_url` | `text` | 是 | — | 商品自己的 `url`，附上该渠道的 `hommio_tracking.tag` |
| `published_at` | `timestamp with time zone` | 是 | — | 旧的时间列 |
| `source` | `text` | 是 | — | `instagram`、`x`、`product_review`、`amazon_review`。空值仍被允许 |
| `kind` | `text` | 否 | `'post'::text` | `post` 或 `review` |
| `rating` | `smallint` | 是 | — | 帖子必须为空。评价必须是 4 或 5 |
| `product_id` | `uuid` | 是 | — | 对上的 `hommio_product.id`。对上零款或多款则不插入 |
| `posted_at` | `timestamp with time zone` | 是 | — | 现行排序用的发布时间，新的在前 |
| `title` | `text` | 是 | — | 本记录的显示名称 |
| `topics` | `text[]` | 否 | `'{}'::text[]` | 帖子主题标签，供社区筛选 |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `CHECK ((kind = ANY (ARRAY['post'::text, 'review'::text])))`
- `CHECK ((origin = ANY (ARRAY['official'::text, 'unofficial'::text])))`
- `PRIMARY KEY (id)`
- `FOREIGN KEY (product_id) REFERENCES hommio_product(id)`
- `CHECK ((((kind = 'post'::text) AND (rating IS NULL)) OR ((kind = 'review'::text) AND ((rating >= 4) AND (rating <= 5)))))`
- `CHECK (((source IS NULL) OR (source = ANY (ARRAY['instagram'::text, 'x'::text, 'product_review'::text, 'amazon_review'::text]))))`
- `UNIQUE (id, customer_id)`
- `CREATE UNIQUE INDEX hommio_community_post_source_url_uidx ON public.hommio_community_post USING btree (customer_id, channel, source_url) WHERE (source_url IS NOT NULL)`

### hommio_visible_community_post

消费者可见社区内容视图，数据来自帖子、商品和渠道规则。此项是只读投影视图。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 是 | — | 本表记录标识 |
| `customer_id` | `bigint` | 是 | — | Hommio 品牌客户编号，关联 customer.id |
| `channel` | `text` | 是 | — | 业务渠道；FC 发券行的来源标记遵循 FC 分配合同 |
| `title` | `text` | 是 | — | 本记录的显示名称 |
| `body` | `text` | 是 | — | 正文 |
| `author` | `text` | 是 | — | 原内容作者 |
| `source` | `text` | 是 | — | 事实的来源系统或内容来源 |
| `source_url` | `text` | 是 | — | 原文链接 |
| `image_url` | `text` | 是 | — | 展示图片链接 |
| `posted_at` | `timestamp with time zone` | 是 | — | 原内容发布时间，供消费者流排序 |
| `rating` | `smallint` | 是 | — | 来源评价星数 |
| `topics` | `text[]` | 是 | — | 帖子主题标签，供社区筛选 |
| `product_id` | `uuid` | 是 | — | 指向品牌渠道目录 hommio_product.id |
| `product_title` | `text` | 是 | — | 关联商品的图片、价格、名称或跳转地址，来自当前可展示商品 |
| `product_url` | `text` | 是 | — | 关联商品的图片、价格、名称或跳转地址，来自当前可展示商品 |
| `product_image` | `text` | 是 | — | 关联商品的图片、价格、名称或跳转地址，来自当前可展示商品 |
| `product_price` | `text` | 是 | — | 关联商品的图片、价格、名称或跳转地址，来自当前可展示商品 |

### hommio_community_save

一张卡对一个帖子的收藏。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `sn` | `text` | 否 | — | 磁贴序列号，供登记和反查实体 |
| `post_id` | `uuid` | 否 | — | 指向被收藏的帖子 |
| `saved_at` | `timestamp with time zone` | 否 | `now()` | 本卡收藏该帖子的时间 |

数据库关系与约束

- `FOREIGN KEY (customer_id, sn) REFERENCES hommio_card(customer_id, sn) ON DELETE CASCADE`
- `PRIMARY KEY (customer_id, sn, post_id)`
- `FOREIGN KEY (post_id, customer_id) REFERENCES hommio_community_post(id, customer_id) ON DELETE CASCADE`

### hommio_quikr_link

一个渠道的快捷入口或自定义服务链接。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |
| `purpose` | `text` | 否 | — | 用途，例如 `subscribe`、`unsubscribe`。不限制枚举，品牌可以再加 |
| `title` | `text` | 否 | — | 给人看的名称 |
| `url` | `text` | 是 | — | 候选地址 |
| `shortcut` | `text` | 是 | — | 快捷入口标识 products、coupons、subscription、tracking、support；普通链接可空 |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (id)`
- `CHECK (
CASE
    WHEN (shortcut IS NULL) THEN (url IS NOT NULL)
    WHEN (shortcut = ANY (ARRAY['products'::text, 'coupons'::text])) THEN (url IS NULL)
    WHEN (shortcut = ANY (ARRAY['subscription'::text, 'tracking'::text, 'support'::text])) THEN ((url IS NULL) OR (url ~ '^https://'::text))
    ELSE false
END)`
- `UNIQUE (customer_id, channel, shortcut)`

### hommio_quikr_document

一个渠道生成的一份检索说明。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | 品牌。和 `channel` 一起做主键 |
| `body` | `text` | 否 | — | 这一渠道的说明正文。只写标题，不写地址 |
| `updated_at` | `timestamp with time zone` | 否 | `now()` | 最近一次重写 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |
| `entries` | `jsonb` | 否 | `'[]'::jsonb` | 匹配可用的条目。每条有 `id`、`source`、`title`、`url`。2026-12-01 由 `20261201230000` 加上 |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (customer_id, channel)`

### hommio_coupon

外部优惠目录及品牌领取设置。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |
| `source` | `text` | 否 | — | `shopify`、`toki`、`amazon` |
| `external_id` | `text` | 否 | — | Shopify discount node id、Toki 的券 id，或 Amazon `promotionId` |
| `title` | `text` | 否 | — | 清单上的名称 |
| `status` | `text` | 是 | — | 来源给的状态。Shopify 的可用与否看 `enabled`，不把来源状态当成可用开关 |
| `starts_at` | `timestamp with time zone` | 是 | — | Shopify 的开始时间 |
| `ends_at` | `timestamp with time zone` | 是 | — | Shopify 的结束时间 |
| `schedule` | `text` | 是 | — | Amazon 的档期原文 |
| `enabled` | `boolean` | 是 | — | 只有 Shopify 由品牌写入。Toki 和 Amazon 为空 |
| `claim_limit` | `integer` | 是 | — | 只有 Shopify。这张券在 Hommio 上最多可兑的次数。空表示还没设置 |
| `campaign_id` | `uuid` | 是 | — | 对上的 `fc_coupon_campaign`。只有 Shopify 可能有。发码仍走那套码表 |
| `synced_at` | `timestamp with time zone` | 否 | `now()` | 最近一次同步。同步只改来源字段，不改 `enabled`、`claim_limit` 和解锁行 |

数据库关系与约束

- `FOREIGN KEY (campaign_id) REFERENCES fc_coupon_campaign(campaign_id)`
- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `CHECK (((claim_limit IS NULL) OR (claim_limit >= 0)))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `UNIQUE (customer_id, source, external_id)`
- `PRIMARY KEY (id)`
- `CHECK (((source = 'shopify'::text) OR ((enabled IS NULL) AND (claim_limit IS NULL))))`
- `CHECK ((((source = 'amazon'::text) AND (channel = 'amazon'::text)) OR ((source = ANY (ARRAY['shopify'::text, 'toki'::text])) AND (channel = 'dtc'::text))))`
- `CHECK ((source = ANY (ARRAY['shopify'::text, 'toki'::text, 'amazon'::text])))`

### hommio_coupon_unlock

一张券在一类受众下的解锁门槛。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `coupon_id` | `uuid` | 否 | — | 指向 `hommio_coupon` |
| `condition_key` | `text` | 否 | — | 这一版只有 `points`。以后另一种条件是另一行，不改这张表 |
| `audience` | `text` | 否 | — | 这一版只有 `everyone`。以后某一会员档是另一行，audience 写成档名 |
| `points` | `integer` | 否 | — | `condition_key = points` 时，这一行人要多少分。0 或正整数 |
| `writable` | `boolean` | 否 | `true` | 品牌在页面上写的为 true。以后从 Toki 同步来的只读价格为 false。同步不得覆盖 `writable = true` 的行 |

数据库关系与约束

- `FOREIGN KEY (coupon_id) REFERENCES hommio_coupon(id) ON DELETE CASCADE`
- `CHECK (((condition_key <> ''::text) AND (audience <> ''::text)))`
- `PRIMARY KEY (coupon_id, condition_key, audience)`
- `CHECK ((points >= 0))`

### hommio_coupon_asin

Amazon 券适用的单个 ASIN。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `coupon_id` | `uuid` | 否 | — | 指向 `hommio_coupon` |
| `asin` | `text` | 否 | — | 跳转用 `https://www.amazon.com/dp/{asin}` |

数据库关系与约束

- `FOREIGN KEY (coupon_id) REFERENCES hommio_coupon(id) ON DELETE CASCADE`
- `PRIMARY KEY (coupon_id, asin)`

### fc_coupon_campaign

FC 发券活动，负责规则和码池。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `campaign_id` | `uuid` | 否 | `gen_random_uuid()` | 此处的 FC 发券活动编号，关联 fc_coupon_campaign.campaign_id |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `name` | `text` | 否 | — | 本记录的显示名称 |
| `campaign_key` | `text` | 否 | — | FC 发券活动的业务键 |
| `discount_type` | `text` | 否 | — | 优惠类型 |
| `value` | `numeric` | 是 | — | 对应类型的优惠值，例如金额或比例 |
| `currency_code` | `text` | 是 | — | 金额所用币种 |
| `min_purchase_amount` | `numeric` | 是 | — | 适用的最低购买金额 |
| `starts_at` | `timestamp with time zone` | 是 | — | 生效起点或截止时间，以字段名为准 |
| `ends_at` | `timestamp with time zone` | 是 | — | 生效起点或截止时间，以字段名为准 |
| `usage_limit` | `integer` | 是 | — | FC 活动配置的使用上限 |
| `once_per_customer` | `boolean` | 是 | `true` | 是否限制每名顾客一次 |
| `shopify_discount_node_id` | `text` | 是 | — | Shopify 折扣节点编号 |
| `shopify_discount_title` | `text` | 是 | — | Shopify 返回的折扣名称 |
| `status` | `text` | 是 | `'draft'::text` | 记录在所属业务中的状态，合法取值见本表约束或来源系统 |
| `created_at` | `timestamp with time zone` | 是 | `now()` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 是 | `now()` | 分别记录创建时间、最近更新时间 |
| `distribution_mode` | `text` | 否 | `'unique_pool'::text` | 发券模式，详见 FC 合同 |
| `shopify_usage_limit` | `integer` | 是 | — | Shopify 来源的可使用次数上限 |
| `discount_target` | `text` | 是 | — | 折扣适用对象 |
| `shopify_combines_with` | `jsonb` | 是 | — | Shopify 折扣可叠加的配置 |
| `min_purchase_quantity` | `integer` | 是 | — | 适用的最低购买数量 |
| `shopify_free_shipping_rules` | `jsonb` | 是 | — | Shopify 免邮适用规则 |

数据库关系与约束

- `UNIQUE (customer_id, campaign_id)`
- `UNIQUE (customer_id, campaign_key)`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `CHECK (((discount_target IS NULL) OR (discount_target = ANY (ARRAY['product'::text, 'order'::text]))))`
- `PRIMARY KEY (campaign_id)`

### fc_coupon_code

单个可分配或共享的优惠码。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `coupon_code_id` | `uuid` | 否 | `gen_random_uuid()` | FC 券码记录主键或关联编号 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `campaign_id` | `uuid` | 否 | — | 此处的 FC 发券活动编号，关联 fc_coupon_campaign.campaign_id |
| `code` | `text` | 否 | — | 发给持卡人的优惠码或核销时匹配的码 |
| `shopify_discount_node_id` | `text` | 是 | — | Shopify 折扣节点编号 |
| `shopify_redeem_code_id` | `text` | 是 | — | Shopify 可兑换码编号 |
| `status` | `text` | 是 | `'available'::text` | 记录在所属业务中的状态，合法取值见本表约束或来源系统 |
| `assigned_at` | `timestamp with time zone` | 是 | — | 实际分配券码的时间 |
| `redeemed_at` | `timestamp with time zone` | 是 | — | 券实际核销的时间 |
| `expires_at` | `timestamp with time zone` | 是 | — | 该码、授权状态或会话的有效截止时间 |
| `created_at` | `timestamp with time zone` | 是 | `now()` | 分别记录创建时间、最近更新时间 |
| `usage_mode` | `text` | 否 | `'unique'::text` | 券码是否允许共享；共享券使用本次分配的核销事实判定状态 |

数据库关系与约束

- `FOREIGN KEY (campaign_id) REFERENCES fc_coupon_campaign(campaign_id) ON DELETE CASCADE`
- `UNIQUE (customer_id, code)`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (coupon_code_id)`

### fc_coupon_assignment

磁贴的一次发券分配。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `assignment_id` | `uuid` | 否 | `gen_random_uuid()` | 本次发券分配编号，供领取和核销关联 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `campaign_id` | `uuid` | 否 | — | 此处的 FC 发券活动编号，关联 fc_coupon_campaign.campaign_id |
| `coupon_code_id` | `uuid` | 否 | — | FC 券码记录主键或关联编号 |
| `fc_user_id` | `text` | 是 | — | 旧 FC 持有人身份编号 |
| `magnet_id` | `bigint` | 是 | — | 实体磁贴编号，指 magnet.id |
| `email` | `text` | 是 | — | 此次领券分配记录的顾客邮箱，允许为空 |
| `klaviyo_profile_id` | `text` | 是 | — | Klaviyo 顾客档案编号 |
| `shopify_customer_id` | `text` | 是 | — | 已经店铺验证的顾客编号，与品牌 customer_id 分开 |
| `channel` | `text` | 是 | — | 业务渠道；FC 发券行的来源标记遵循 FC 分配合同 |
| `assignment_reason` | `text` | 是 | — | 发券原因 |
| `assigned_at` | `timestamp with time zone` | 是 | `now()` | 实际分配券码的时间 |

数据库关系与约束

- `FOREIGN KEY (campaign_id) REFERENCES fc_coupon_campaign(campaign_id) ON DELETE CASCADE`
- `FOREIGN KEY (coupon_code_id) REFERENCES fc_coupon_code(coupon_code_id) ON DELETE CASCADE`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `FOREIGN KEY (fc_user_id) REFERENCES fc_user_identity(fc_user_id)`
- `FOREIGN KEY (magnet_id) REFERENCES magnet(id)`
- `PRIMARY KEY (assignment_id)`

### fc_coupon_redemption

一次由订单确认的核销。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `redemption_id` | `uuid` | 否 | `gen_random_uuid()` | 本次核销的唯一编号 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `coupon_code_id` | `uuid` | 是 | — | FC 券码记录主键或关联编号 |
| `assignment_id` | `uuid` | 是 | — | 本次发券分配编号，供领取和核销关联 |
| `fc_user_id` | `text` | 是 | — | 旧 FC 持有人身份编号 |
| `code` | `text` | 否 | — | 发给持卡人的优惠码或核销时匹配的码 |
| `shopify_order_id` | `text` | 是 | — | Shopify 订单编号或订单显示名，以字段名为准 |
| `shopify_order_name` | `text` | 是 | — | Shopify 订单编号或订单显示名，以字段名为准 |
| `customer_email` | `text` | 是 | — | 该次订单或顾客记录携带的邮箱 |
| `shopify_customer_id` | `text` | 是 | — | 已经店铺验证的顾客编号，与品牌 customer_id 分开 |
| `order_total` | `numeric` | 是 | — | 订单总额或折扣总额，以字段名为准 |
| `total_discounts` | `numeric` | 是 | — | 订单总额或折扣总额，以字段名为准 |
| `currency_code` | `text` | 是 | — | 金额所用币种 |
| `redeemed_at` | `timestamp with time zone` | 是 | — | 券实际核销的时间 |
| `source` | `text` | 是 | — | 事实的来源系统或内容来源 |
| `raw_order` | `jsonb` | 是 | — | 核销链路留存的来源订单载荷，限服务端 |
| `created_at` | `timestamp with time zone` | 是 | `now()` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `FOREIGN KEY (assignment_id) REFERENCES fc_coupon_assignment(assignment_id)`
- `FOREIGN KEY (coupon_code_id) REFERENCES fc_coupon_code(coupon_code_id)`
- `UNIQUE (customer_id, code, shopify_order_id)`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `FOREIGN KEY (fc_user_id) REFERENCES fc_user_identity(fc_user_id)`
- `PRIMARY KEY (redemption_id)`

### hommio_action_def

平台提供的积分动作。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `key` | `text` | 否 | — | 主键 |
| `label` | `text` | 否 | — | 给人看的名称 |
| `active` | `boolean` | 否 | `true` | false 后所有品牌都不再看到这个动作 |

数据库关系与约束

- `PRIMARY KEY (key)`

### hommio_brand_action

一个品牌对一个动作的计分配置。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `action_key` | `text` | 否 | — | 指向动作库 |
| `points` | `integer` | 是 | — | 所有人每次完成得到的分。接了 Toki 后页面仍可改，账本以 Toki 为准 |
| `cap` | `integer` | 是 | — | 问卷仍用的完成次数。Actions 页不用它当上限 |
| `enabled` | `boolean` | 否 | `false` | 品牌是否打开这个动作。默认 false |
| `max_points` | `integer` | 是 | — | 没有会员档的人，同一张卡从这个动作最多拿到的分 |

数据库关系与约束

- `FOREIGN KEY (action_key) REFERENCES hommio_action_def(key)`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (customer_id, action_key)`

### hommio_action_tier_reward

一个动作在一个会员档的覆盖配置。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `action_key` | `text` | 否 | — | 和品牌动作同一行 |
| `tier` | `text` | 否 | — | 会员档名称 |
| `points` | `integer` | 否 | — | 该会员档每次完成动作的配置得分；Toki 真实等级读取未落地 |
| `max_points` | `integer` | 否 | — | 这一档同一张卡从这个动作最多拿到的分 |

数据库关系与约束

- `FOREIGN KEY (customer_id, action_key) REFERENCES hommio_brand_action(customer_id, action_key)`
- `PRIMARY KEY (customer_id, action_key, tier)`

### hommio_point_ledger

按 SN 记录的一笔 Hommio 积分。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `sn` | `text` | 否 | — | 哪张卡 |
| `action_key` | `text` | 否 | — | 哪个动作 |
| `points` | `integer` | 否 | — | 这一次记入的分 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 记入时间 |

数据库关系与约束

- `FOREIGN KEY (action_key) REFERENCES hommio_action_def(key)`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (id)`

### hommio_action_report

发给外部积分服务的动作事实。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `sn` | `text` | 否 | — | 哪张卡 |
| `action_key` | `text` | 否 | — | 上报的动作 |
| `reported_at` | `timestamp with time zone` | 否 | `now()` | 上报时间 |

数据库关系与约束

- `FOREIGN KEY (action_key) REFERENCES hommio_action_def(key)`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (id)`

### hommio_survey

品牌问卷及时间、复填、奖励规则。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |
| `title` | `text` | 否 | — | 问卷标题 |
| `starts_at` | `timestamp with time zone` | 是 | — | 有效期开始 |
| `ends_at` | `timestamp with time zone` | 是 | — | 有效期结束。和 `starts_at` 一起算出未开始、进行中、已结束 |
| `points` | `integer` | 是 | — | 这一份问卷交一次得到的分。Amazon 必须为空 |
| `max_points` | `integer` | 是 | — | 同一张卡从这一份问卷最多拿到的分。Amazon 必须为空 |
| `repeat_days` | `integer` | 否 | `0` | 同一张卡两次提交至少间隔这么多天。0 表示只能交一次 |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (id)`
- `CHECK ((((points IS NULL) OR (points >= 0)) AND ((max_points IS NULL) OR (max_points >= 0)) AND ((channel <> 'amazon'::text) OR ((points IS NULL) AND (max_points IS NULL)))))`
- `CHECK ((repeat_days >= 0))`

### hommio_survey_question

问卷的一道题。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `survey_id` | `uuid` | 否 | — | 所属问卷，问卷删除时级联 |
| `prompt` | `text` | 否 | — | 题干 |
| `required` | `boolean` | 否 | `false` | 是否必答 |
| `position` | `integer` | 否 | `0` | 题目顺序 |
| `options` | `text[]` | 否 | `'{}'::text[]` | 单选的固定选项，至少两个。持卡人每题选其中一个 |

数据库关系与约束

- `PRIMARY KEY (id)`
- `FOREIGN KEY (survey_id) REFERENCES hommio_survey(id) ON DELETE CASCADE`

### hommio_survey_response

一次提交中的一题答案。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `survey_id` | `uuid` | 否 | — | 问卷 |
| `question_id` | `uuid` | 否 | — | 题目 |
| `sn` | `text` | 否 | — | 哪张卡提交的 |
| `answer` | `text` | 否 | — | 选中的答案文本 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 提交时间 |
| `submission_id` | `uuid` | 是 | — | 同一次交卷的各题共用。新交卷必写。旧行可以空 |

数据库关系与约束

- `PRIMARY KEY (id)`
- `FOREIGN KEY (question_id) REFERENCES hommio_survey_question(id) ON DELETE CASCADE`
- `FOREIGN KEY (survey_id) REFERENCES hommio_survey(id) ON DELETE CASCADE`

### customer_shopify_config

每品牌店铺商家授权与顾客登录配置。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `shop_domain` | `text` | 否 | — | Shopify 店域名，按品牌和店铺隔离 |
| `shopify_shop_id` | `text` | 是 | — | Shopify 店铺编号 |
| `auth_type` | `text` | 是 | `'oauth'::text` | 授权方式 |
| `access_token_ref` | `text` | 否 | — | 服务端店铺访问凭证的保管引用 |
| `scopes` | `text[]` | 是 | `'{}'::text[]` | 此店铺或应用已经授予的权限范围 |
| `api_version` | `text` | 是 | `'2025-04'::text` | 店铺 Admin API 版本 |
| `webhook_secret_ref` | `text` | 是 | — | 验证 Shopify 回通知签名的密钥引用 |
| `status` | `text` | 是 | `'active'::text` | 记录在所属业务中的状态，合法取值见本表约束或来源系统 |
| `installed_at` | `timestamp with time zone` | 是 | — | 完成应用安装的时间 |
| `created_at` | `timestamp with time zone` | 是 | `now()` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 是 | `now()` | 分别记录创建时间、最近更新时间 |
| `shopify_app_client_id` | `text` | 是 | — | 商家授权应用客户端编号 |
| `shopify_app_client_secret_ref` | `text` | 是 | — | 商家授权应用客户端密钥的保管引用 |
| `webhook_tenant_key` | `text` | 是 | — | 配送 Shopify 回通知时用于定位品牌的标识 |
| `shopify_customer_account_client_id` | `text` | 是 | — | 顾客登录用 Customer Account 客户端编号 |
| `shopify_customer_account_client_secret_ref` | `text` | 是 | — | 顾客端机密客户端的密钥引用；公开客户端另按登记方式处理 |
| `default_cycle` | `smallint` | 是 | `'0'::smallint` | 品牌平均复购周期天数；expected_next_order 为空时用于计算 reward_cycle.expires_at |
| `shop_name` | `text` | 是 | — | Shopify shop display name from Admin API |
| `shop_email` | `text` | 是 | — | Shopify shop contact email from Admin API |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (customer_id)`
- `UNIQUE (shop_domain)`
- `CREATE UNIQUE INDEX customer_shopify_config_webhook_tenant_key_idx ON public.customer_shopify_config USING btree (webhook_tenant_key) WHERE (webhook_tenant_key IS NOT NULL)`

### customer_klaviyo_config

每品牌 Klaviyo 授权引用与账号资料。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | 品牌/租户（主键，外键 → customer.id，1:1） |
| `oauth_token_ref` | `text` | 是 | — | OAuth access token 引用（OAuth 模式） |
| `oauth_refresh_ref` | `text` | 是 | — | OAuth refresh token 引用（OAuth 模式） |
| `token_expires_at` | `timestamp with time zone` | 是 | — | OAuth token 过期时间 |
| `api_revision` | `text` | 是 | `'2026-04-15'::text` | 绑定的 Klaviyo API 版本（revision header） |
| `scopes` | `text` | 是 | — | 已授予 scope（如 profiles:read segments:read） |
| `created_at` | `timestamp with time zone` | 是 | `now()` | 记录创建时间 |
| `updated_at` | `timestamp with time zone` | 是 | `now()` | 记录更新时间 |
| `account_name` | `text` | 是 | — | Klaviyo organization name from Accounts API |
| `account_email` | `text` | 是 | — | Klaviyo default sender email from Accounts API |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (customer_id)`

### reorder_selling_account

Amazon 设置页复用的卖家账号。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 本表记录标识 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `label` | `text` | 否 | — | 本记录的显示名称 |
| `marketplace_code` | `text` | 否 | — | Amazon 站点代号、站点编号或域名 |
| `marketplace_domain` | `text` | 否 | — | Amazon 站点代号、站点编号或域名 |
| `marketplace_id` | `text` | 是 | — | Amazon 站点代号、站点编号或域名 |
| `seller_id` | `text` | 否 | — | Amazon 卖家编号，配置该值本身无法证明 API 授权 |
| `storefront_url` | `text` | 否 | — | 店铺公共入口 |
| `status` | `text` | 否 | `'active'::text` | 记录在所属业务中的状态，合法取值见本表约束或来源系统 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE CASCADE`
- `UNIQUE (customer_id, marketplace_code, seller_id)`
- `CHECK ((marketplace_domain ~ '^[a-z0-9.-]+$'::text))`
- `UNIQUE (id, customer_id)`
- `CHECK (((char_length(btrim(label)) >= 1) AND (char_length(btrim(label)) <= 120)))`
- `CHECK ((marketplace_code ~ '^[A-Z0-9_-]{2,24}$'::text))`
- `PRIMARY KEY (id)`
- `CHECK ((seller_id ~ '^[A-Z0-9]{5,32}$'::text))`
- `CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))`

### reorder_brand_settings

Amazon 设置模块沿用的品牌准备状态。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `brand_display_name` | `text` | 否 | — | Amazon 历史品牌显示名；当前展示由 Brand identity 派生 |
| `brand_logo_url` | `text` | 是 | — | Amazon 品牌展示名或标志地址 |
| `attribution_ready` | `boolean` | 否 | `false` | 旧 Amazon 运营的归因或品牌引流奖励准备状态 |
| `brb_ready` | `boolean` | 否 | `false` | 旧 Amazon 运营的归因或品牌引流奖励准备状态 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE CASCADE`
- `CHECK (((char_length(btrim(brand_display_name)) >= 1) AND (char_length(btrim(brand_display_name)) <= 120)))`
- `PRIMARY KEY (customer_id)`

### hommio_integration

外部服务的状态和凭证引用。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `provider` | `text` | 否 | — | 集成类型。仅允许 toki |
| `status` | `text` | 否 | `'missing_secret'::text` | `missing_secret`、`ready`、`rejected` |
| `secret_ref` | `text` | 是 | — | 凭证引用 |
| `checked_at` | `timestamp with time zone` | 是 | — | 最近一次检查 |

数据库关系与约束

- `PRIMARY KEY (customer_id, provider)`
- `CHECK ((provider = 'toki'::text))`
- `CHECK ((status = ANY (ARRAY['missing_secret'::text, 'ready'::text, 'rejected'::text])))`

### hommio_device_session

当前浏览器与该卡的 Shopify 顾客会话。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `token_hash` | `text` | 否 | — | 浏览器 Cookie 随机凭证的摘要，表内查找本次会话 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `sn` | `text` | 否 | — | 磁贴序列号，供登记和反查实体 |
| `shop_domain` | `text` | 否 | — | Shopify 店域名，按品牌和店铺隔离 |
| `shopify_customer_id` | `text` | 否 | — | 已经店铺验证的顾客编号，与品牌 customer_id 分开 |
| `email` | `text` | 是 | — | 此记录关联的邮箱，设备会话中为已验证的 Shopify 顾客邮箱 |
| `expires_at` | `timestamp with time zone` | 否 | — | 该码、授权状态或会话的有效截止时间 |

数据库关系与约束

- `FOREIGN KEY (customer_id, sn) REFERENCES hommio_card(customer_id, sn) ON DELETE CASCADE`
- `PRIMARY KEY (token_hash)`

### hommio_device_oauth

顾客授权过程中的一次性状态。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `state_hash` | `text` | 否 | — | 短时 OAuth state 摘要，用作一次性回调键 |
| `browser_hash` | `text` | 否 | — | 发起登录的浏览器校验值摘要 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `sn` | `text` | 否 | — | 磁贴序列号，供登记和反查实体 |
| `shop_domain` | `text` | 否 | — | Shopify 店域名，按品牌和店铺隔离 |
| `verifier` | `text` | 否 | — | 此次 PKCE 兑换所需的校验值，仅服务端在短期内使用 |
| `expires_at` | `timestamp with time zone` | 否 | — | 该码、授权状态或会话的有效截止时间 |

数据库关系与约束

- `FOREIGN KEY (customer_id, sn) REFERENCES hommio_card(customer_id, sn) ON DELETE CASCADE`
- `PRIMARY KEY (state_hash)`

### magnet_brand_param

沿用的品牌形象及旧磁贴体验参数。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `bigint` | 否 | — | 本表记录标识 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `magnet_sn` | `character varying` | 否 | — | 磁贴序列号，供登记和反查实体 |
| `magnet_id` | `integer` | 否 | — | 实体磁贴编号，指 magnet.id |
| `brand_logo` | `text` | 是 | — | 品牌形象图或显示名 |
| `brand_name` | `character varying` | 是 | — | 品牌形象图或显示名 |
| `primary_color` | `character varying` | 是 | — | 品牌主色或辅色 |
| `secondary_color` | `character varying` | 是 | — | 品牌主色或辅色 |
| `store_website` | `character varying` | 是 | — | ASIN Plus: Amazon product (PDP) URL used as primary CTA |
| `website` | `text` | 是 | — | ASIN Plus: Amazon storefront / brand store URL |
| `sample` | `smallint` | 是 | `'0'::smallint` | 1：是，0：否 |
| `status` | `smallint` | 是 | `'1'::smallint` | 1:online，2:sample,3:live，4:checking |
| `customer_id` | `bigint` | 是 | — | Hommio 品牌客户编号，关联 customer.id |
| `pilot_kpi` | `text` | 是 | — | Success metrics; multi-select joined with "; " |
| `pilot_segment` | `text` | 是 | — | Target customer segment for pilot |
| `pilot_duration_days` | `integer` | 是 | — | Pilot window in days (e.g. 30, 45, 60, 90) |
| `pilot_confirmed_at` | `timestamp with time zone` | 是 | — | When pilot plan was generated in /pilot-plan/meet |
| `pilot_login_email` | `text` | 是 | — | Dashboard login email issued during /pilot-plan/prep Create & bind |
| `pilot_initial_password` | `text` | 是 | — | Initial dashboard password issued during prep (ops handoff; plaintext) |
| `experience` | `text` | 否 | `'dtc'::text` | Consumer experience for this magnet: dtc \| asin_plus \| investor (investor deck; channel chosen by ?experience=) |
| `product_name` | `text` | 是 | — | ASIN Plus consumer product display name |
| `product_image_url` | `text` | 是 | — | ASIN Plus consumer product image URL |
| `asin_survey_campaign_id` | `uuid` | 是 | — | ASIN Plus: open asin_survey_campaign shown on /p/{sn} consumer (optional) |
| `discount_benefit` | `text` | 是 | — | ASIN Plus consumer benefit copy, e.g. Save 10% |
| `discount_claim_code` | `text` | 是 | — | Amazon group claim / promo code shown on ASIN Plus landing |
| `discount_ends_at` | `timestamp with time zone` | 是 | — | Optional expiry for brand-param discount display |
| `discount_asin` | `text` | 是 | — | Optional ASIN for eligibility; if null, consumer uses product URL ASIN when present |
| `notion_identity_id` | `text` | 是 | — | Notion Client or Company page UUID used as provision identity |
| `notion_identity_source` | `text` | 是 | — | client \| company — which Notion DB notion_identity_id points to |
| `amazon_asin_url` | `text` | 是 | — | Amazon product PDP URL (ASIN); maps to store_website when experience=asin_plus |
| `amazon_frontstore` | `text` | 是 | — | Amazon Brand Store / seller storefront URL; maps to website when experience=asin_plus |
| `brand_wordmark_url` | `text` | 是 | — | Processed hero/wordmark artwork for DTC Rewards Home (offers-wordmark). Distinct from brand_logo. |

数据库关系与约束

- `FOREIGN KEY (asin_survey_campaign_id) REFERENCES asin_survey_campaign(id) ON DELETE SET NULL`
- `CHECK ((experience = ANY (ARRAY['dtc'::text, 'asin_plus'::text, 'investor'::text])))`
- `CHECK (((notion_identity_source IS NULL) OR (notion_identity_source = ANY (ARRAY['client'::text, 'company'::text]))))`
- `PRIMARY KEY (id)`

### hommio_event

磁贴行为事实。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `sn` | `text` | 是 | — | 哪张卡。没有卡的事件可以空 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |
| `name` | `text` | 否 | — | 事件名。指标按这个名字取行 |
| `occurred_at` | `timestamp with time zone` | 否 | — | 发生时间 |
| `properties` | `jsonb` | 否 | `'{}'::jsonb` | 事件附带数据 |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (id)`

### hommio_attribution_report

来源系统按品牌渠道和期间导入的归因报表。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |
| `source` | `text` | 否 | — | `shopify` 或 `amazon_attribution`。Shopify 只能配 DTC，Amazon Attribution 只能配 Amazon |
| `period_start` | `date` | 否 | — | 周期开始，含当天 |
| `period_end` | `date` | 否 | — | 周期结束，含当天。不能早于开始 |
| `currency` | `text` | 否 | — | 币种 |
| `attributed_revenue` | `numeric(14,2)` | 否 | — | 这一周期归因到 Hommio 的金额。不为负 |
| `attributed_orders` | `integer` | 是 | — | 同一周期的订单数。可以空。不为负 |
| `imported_at` | `timestamp with time zone` | 否 | `now()` | 这次写入的时间 |
| `sample` | `boolean` | 否 | `false` | 是否演示归因行；商用统计应明确排除 |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `UNIQUE (customer_id, channel, source, period_start, period_end)`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `CHECK (((attributed_orders IS NULL) OR (attributed_orders >= 0)))`
- `CHECK ((period_end >= period_start))`
- `PRIMARY KEY (id)`
- `CHECK ((attributed_revenue >= (0)::numeric))`
- `CHECK ((((source = 'shopify'::text) AND (channel = 'dtc'::text)) OR ((source = 'amazon_attribution'::text) AND (channel = 'amazon'::text))))`
- `CHECK ((source = ANY (ARRAY['shopify'::text, 'amazon_attribution'::text])))`

### hommio_metric_def

指标定义及适用渠道；界面仍含内置目录。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `key` | `text` | 否 | — | 主键 |
| `label` | `text` | 否 | — | 给人看的名称 |
| `board` | `text` | 否 | — | 分组：`overview`、`conversion`、`quikr`、`utility`、`belonging`、`rewards`、`business` |
| `channels` | `text[]` | 否 | — | `dtc`、`amazon` 或两边 |
| `basis` | `text` | 否 | `'event'::text` | `event`、`estimate` 或 `report`。`20261201240000` 加上。默认 `event` |

数据库关系与约束

- `CHECK ((basis = ANY (ARRAY['event'::text, 'estimate'::text, 'report'::text])))`
- `PRIMARY KEY (key)`

### hommio_dashboard_layout

已建的品牌渠道指标排序表；当前看板布局另存在浏览器。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | 品牌 |
| `channel` | `text` | 否 | — | `dtc` 或 `amazon` |
| `metric_key` | `text` | 否 | — | 指向 `hommio_metric_def.key` |
| `position` | `integer` | 否 | — | 从小到大排列 |

数据库关系与约束

- `CHECK ((channel = ANY (ARRAY['dtc'::text, 'amazon'::text])))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `FOREIGN KEY (metric_key) REFERENCES hommio_metric_def(key)`
- `PRIMARY KEY (customer_id, channel, metric_key)`

### customer_packages

旧后台套餐与功能权限。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 主键 UUID |
| `customer_id` | `bigint` | 否 | — | 关联商户 ID（customer.id） |
| `package_id` | `uuid` | 否 | — | 关联套餐 ID（packages.id） |
| `starts_at` | `timestamp with time zone` | 否 | `now()` | 套餐生效开始时间 |
| `ends_at` | `timestamp with time zone` | 是 | — | 套餐失效时间；NULL 表示长期有效 |
| `is_active` | `boolean` | 否 | `true` | 是否为当前生效订阅 |
| `notes` | `text` | 是 | — | 备注（如升降级来源、试用说明等） |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 记录创建时间 |
| `updated_at` | `timestamp with time zone` | 否 | `now()` | 记录最后更新时间 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE CASCADE`
- `CHECK (((ends_at IS NULL) OR (ends_at > starts_at)))`
- `FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE RESTRICT`
- `PRIMARY KEY (id)`
- `CREATE UNIQUE INDEX idx_customer_packages_one_active ON public.customer_packages USING btree (customer_id) WHERE (is_active = true)`

### klaviyo_segment

旧后台缓存的 Klaviyo 分群。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | 所属品牌/租户（外键 → customer.id） |
| `segment_id` | `text` | 否 | — | 分群 ID（品牌内唯一） |
| `name` | `text` | 是 | — | 分群名称 |
| `definition` | `jsonb` | 是 | — | 分群条件定义（attributes.definition） |
| `is_active` | `boolean` | 是 | — | 是否启用 |
| `is_processing` | `boolean` | 是 | — | 是否正在重算成员 |
| `is_starred` | `boolean` | 是 | — | 是否被收藏/置顶 |
| `klaviyo_created_at` | `timestamp with time zone` | 是 | — | 分群创建时间（attributes.created） |
| `klaviyo_updated_at` | `timestamp with time zone` | 是 | — | 分群更新时间（attributes.updated） |
| `synced_at` | `timestamp with time zone` | 是 | `now()` | 本地同步时间 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (customer_id, segment_id)`

### fc_segment_coupon_config

旧 Segment Coupons 的分群发券配置。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `config_id` | `uuid` | 否 | `gen_random_uuid()` | 配置主键 |
| `customer_id` | `bigint` | 否 | — | 品牌/租户（外键 → customer.id） |
| `segment_id` | `text` | 否 | — | 目标分群（与 customer_id 组合外键 → klaviyo_segment） |
| `discount_type` | `text` | 否 | `'percentage'::text` | 券类型：percentage / fixed_amount / free_shipping |
| `min_discount_ratio` | `numeric` | 是 | — | 最小折扣比例（0–1，如 0.05 = 5%） |
| `max_discount_ratio` | `numeric` | 是 | — | 最大折扣比例（0–1，如 0.30 = 30%） |
| `default_discount_ratio` | `numeric` | 是 | — | 默认/建议比例（可空，须落在 min~max 内） |
| `currency_code` | `text` | 是 | — | 固定金额券的币种（discount_type=fixed_amount 时用） |
| `priority` | `integer` | 是 | `0` | 多分群命中时优先级（数值大者优先） |
| `is_active` | `boolean` | 是 | `true` | 是否启用 |
| `notes` | `text` | 是 | — | 备注/配置说明 |
| `created_at` | `timestamp with time zone` | 是 | `now()` | 记录创建时间 |
| `updated_at` | `timestamp with time zone` | 是 | `now()` | 记录更新时间 |
| `is_default` | `boolean` | 否 | `false` | 是否为此来源的默认分组配置 |

数据库关系与约束

- `CHECK (((min_discount_ratio IS NULL) OR (max_discount_ratio IS NULL) OR (min_discount_ratio <= max_discount_ratio)))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `UNIQUE (customer_id, segment_id, discount_type)`
- `FOREIGN KEY (customer_id, segment_id) REFERENCES klaviyo_segment(customer_id, segment_id)`
- `CHECK (((max_discount_ratio IS NULL) OR ((max_discount_ratio >= (0)::numeric) AND (max_discount_ratio <= (1)::numeric))))`
- `CHECK (((min_discount_ratio IS NULL) OR ((min_discount_ratio >= (0)::numeric) AND (min_discount_ratio <= (1)::numeric))))`
- `PRIMARY KEY (config_id)`
- `CREATE UNIQUE INDEX fc_segment_coupon_config_one_default_per_customer_type ON public.fc_segment_coupon_config USING btree (customer_id, discount_type) WHERE (is_default = true)`

### fc_coupon_campaign_segments

旧 FC 发券活动与 Klaviyo 人群关联。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 本表记录标识 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `campaign_id` | `uuid` | 否 | — | 此处的 FC 发券活动编号，关联 fc_coupon_campaign.campaign_id |
| `klaviyo_segment_id` | `text` | 否 | — | Klaviyo 人群编号或名称，以字段名为准 |
| `klaviyo_segment_name` | `text` | 是 | — | Klaviyo 人群编号或名称，以字段名为准 |
| `priority` | `integer` | 否 | `0` | 匹配或显示的优先顺序 |
| `status` | `text` | 否 | `'active'::text` | 记录在所属业务中的状态，合法取值见本表约束或来源系统 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `success_mode` | `text` | 否 | `'record_only'::text` | 发券后的分群处理模式 |
| `success_segment_id` | `text` | 是 | — | 后续分群的目标编号或名称 |
| `success_segment_name` | `text` | 是 | — | 后续分群的目标编号或名称 |

数据库关系与约束

- `FOREIGN KEY (customer_id, campaign_id) REFERENCES fc_coupon_campaign(customer_id, campaign_id) ON DELETE CASCADE`
- `UNIQUE (customer_id, campaign_id, klaviyo_segment_id)`
- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `FOREIGN KEY (customer_id, klaviyo_segment_id) REFERENCES klaviyo_segment(customer_id, segment_id)`
- `PRIMARY KEY (id)`
- `CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))`
- `CHECK ((((success_mode = 'existing_segment'::text) AND (success_segment_id IS NOT NULL)) OR ((success_mode <> 'existing_segment'::text) AND (success_segment_id IS NULL))))`
- `CHECK ((success_mode = ANY (ARRAY['auto_fc'::text, 'existing_segment'::text, 'record_only'::text])))`

### customer_coupon_settings

旧 FC 折扣模式，非新版积分门槛。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `default_mode` | `text` | 否 | `'realtime_single'::text` | 旧券发放的默认模式或可用模式配置 |
| `modes` | `jsonb` | 否 | `'{"automatic": {"enabled": false}, "bulk_unique": {"enabled": false}, "realtime_single": {"enabled": true}}'::jsonb` | 旧券发放的默认模式或可用模式配置 |
| `created_at` | `timestamp with time zone` | 是 | `now()` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 是 | `now()` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `PRIMARY KEY (customer_id)`

### fc_user_identity

旧 FC 持有人身份；不作为新磁贴的浏览器登录依据。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `fc_user_id` | `text` | 否 | — | FC 自有用户主键（按品牌隔离） |
| `shopify_customer_id` | `text` | 是 | — | Shopify 顾客 ID |
| `klaviyo_profile_id` | `text` | 是 | — | 对应 Klaviyo Profile（选填，同品牌内唯一） |
| `email` | `text` | 是 | — | 邮箱，跨系统对齐用 |
| `created_at` | `timestamp with time zone` | 是 | `now()` | 记录创建时间 |
| `updated_at` | `timestamp with time zone` | 是 | `now()` | 记录更新时间 |
| `customer_id` | `bigint` | 是 | — | 所属品牌/租户（外键 → customer.id） |
| `magnet_id` | `bigint` | 是 | — | 磁贴 ID（外键 → magnet.id） |
| `shop_domain` | `text` | 是 | — | Shopify 店域名，按品牌和店铺隔离 |
| `customer_access_token` | `text` | 是 | — | 旧身份链路的顾客访问或刷新凭证，禁止暴露给前端 |
| `refresh_token` | `text` | 是 | — | 旧身份链路的顾客访问或刷新凭证，禁止暴露给前端 |
| `token_expires_at` | `timestamp with time zone` | 是 | — | 旧身份或外部授权的凭证过期时间 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id)`
- `FOREIGN KEY (magnet_id) REFERENCES magnet(id)`
- `PRIMARY KEY (fc_user_id)`
- `CREATE UNIQUE INDEX idx_fc_user_identity_magnet_id ON public.fc_user_identity USING btree (magnet_id) WHERE (magnet_id IS NOT NULL)`

### shopify_products

旧采集商品表；不作为新版渠道商品目录。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 本表记录标识 |
| `name` | `text` | 否 | — | 商品名称 |
| `price` | `text` | 是 | — | 商品价格 |
| `image_url` | `text` | 是 | — | 商品图片 URL |
| `brand_name` | `text` | 是 | — | 关联品牌名称 |
| `created_at` | `timestamp with time zone` | 否 | `timezone('utc'::text, now())` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 否 | `timezone('utc'::text, now())` | 分别记录创建时间、最近更新时间 |
| `shopify_product_id` | `text` | 是 | — | Shopify 商品 ID |
| `shopify_variant_id` | `text` | 是 | — | Shopify 变体 ID |
| `shopify_product_url` | `text` | 是 | — | Shopify 店铺前台商品访问地址 |

数据库关系与约束

- `PRIMARY KEY (id)`

### payment

品牌采购单付款或退款记录。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `bigint` | 否 | `nextval('payment_id_seq'::regclass)` | 本表记录标识 |
| `order_id` | `bigint` | 是 | — | 品牌采购订单编号 |
| `payment_no` | `character varying(64)` | 否 | — | 支付单号或支付渠道交易流水号 |
| `transaction_no` | `character varying(128)` | 是 | — | 支付单号或支付渠道交易流水号 |
| `payment_method` | `character varying(32)` | 否 | — | 支付方式或支付时间 |
| `amount` | `numeric(10,2)` | 否 | — | 本笔付款金额 |
| `currency` | `character varying(8)` | 是 | `'CNY'::character varying` | 金额所用币种 |
| `status` | `smallint` | 是 | `0` | 记录在所属业务中的状态，合法取值见本表约束或来源系统 |
| `channel` | `character varying(32)` | 是 | — | 付款渠道；与卡片 DTC/Amazon 业务渠道分别解释 |
| `payment_time` | `timestamp with time zone` | 是 | — | 支付方式或支付时间 |
| `refund_time` | `timestamp with time zone` | 是 | — | 退款时间或金额 |
| `refund_amount` | `numeric(10,2)` | 是 | `0` | 退款时间或金额 |
| `failure_reason` | `text` | 是 | — | 支付失败原因 |
| `callback_data` | `jsonb` | 是 | — | 服务端支付回通知数据 |
| `expire_time` | `timestamp with time zone` | 是 | — | 支付单到期时间 |
| `created_at` | `timestamp with time zone` | 是 | `CURRENT_TIMESTAMP` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 是 | `CURRENT_TIMESTAMP` | 分别记录创建时间、最近更新时间 |
| `shop_order_id` | `bigint` | 是 | — | 原生产系统关联的商店订单或明细编号 |

数据库关系与约束

- `CHECK ((num_nonnulls(order_id, shop_order_id) = 1))`
- `FOREIGN KEY (order_id) REFERENCES "order"(id) ON DELETE CASCADE`
- `UNIQUE (payment_no)`
- `PRIMARY KEY (id)`
- `FOREIGN KEY (shop_order_id) REFERENCES shop_order(id)`

### finance_handoff

采购单财务交接记录，仅用于有权限的订单详情。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 本表记录标识 |
| `token` | `text` | 否 | — | Opaque URL secret used in ?finance= query param |
| `order_id` | `bigint` | 否 | — | 品牌采购订单编号 |
| `magnet_sn` | `text` | 否 | — | 磁贴序列号，供登记和反查实体 |
| `to_email` | `text` | 否 | — | 财务交接收件人的邮箱或姓名 |
| `to_name` | `text` | 是 | — | 财务交接收件人的邮箱或姓名 |
| `cc_email` | `text` | 是 | — | 财务交接抄送地址或留言，仅授权用户可见 |
| `message` | `text` | 是 | — | 财务交接抄送地址或留言，仅授权用户可见 |
| `status` | `text` | 否 | `'sent'::text` | 记录在所属业务中的状态，合法取值见本表约束或来源系统 |
| `stripe_checkout_session_id` | `text` | 是 | — | 支付服务的结账会话编号 |
| `expires_at` | `timestamp with time zone` | 否 | — | 该码、授权状态或会话的有效截止时间 |
| `viewed_at` | `timestamp with time zone` | 是 | — | 财务交接被查看的时间 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `CHECK ((length(TRIM(BOTH FROM magnet_sn)) > 0))`
- `FOREIGN KEY (order_id) REFERENCES "order"(id) ON DELETE CASCADE`
- `PRIMARY KEY (id)`
- `CHECK ((status = ANY (ARRAY['sent'::text, 'viewed'::text, 'payment_pending'::text, 'paid'::text, 'expired'::text, 'revoked'::text, 'preview'::text])))`
- `CHECK ((POSITION(('@'::text) IN (to_email)) > 1))`
- `UNIQUE (token)`

### fc_order_fulfillment_event

订单履约时间线记录。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `bigint` | 否 | — | 本表记录标识 |
| `order_id` | `bigint` | 否 | — | 品牌采购订单编号 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `event_type` | `text` | 否 | — | 履约事件类型 |
| `title` | `text` | 否 | — | 本记录的显示名称 |
| `description` | `text` | 是 | — | 履约事件的说明 |
| `actor_type` | `text` | 是 | — | 记录该事件的执行方类型 |
| `occurred_at` | `timestamp with time zone` | 否 | — | 发生时间 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `CHECK (((actor_type IS NULL) OR (actor_type = ANY (ARRAY['brand'::text, 'fc'::text, 'system'::text]))))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE CASCADE`
- `FOREIGN KEY (order_id, customer_id) REFERENCES fc_order_fulfillment(order_id, customer_id) ON DELETE CASCADE`
- `PRIMARY KEY (id)`
- `CHECK ((length(TRIM(BOTH FROM title)) > 0))`
- `CHECK ((length(TRIM(BOTH FROM event_type)) > 0))`

### shipping_address

采购订单收货地址。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `bigint` | 否 | `nextval('shipping_address_id_seq'::regclass)` | 本表记录标识 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `first_name` | `character varying(100)` | 否 | — | 收件人名或姓 |
| `last_name` | `character varying(100)` | 否 | — | 收件人名或姓 |
| `phone` | `character varying(50)` | 否 | — | 联系电话 |
| `street` | `text` | 否 | — | 街道地址（包含门牌号、楼层等） |
| `city` | `character varying(100)` | 否 | — | 城市名称 |
| `state` | `character varying(100)` | 否 | — | 州/省/地区 |
| `zipcode` | `character varying(20)` | 否 | — | 邮政编码 |
| `country` | `character varying(2)` | 否 | — | ISO 3166-1 alpha-2 国家代码 |
| `formatted_address` | `text` | 否 | — | Google 返回的完整格式化地址 |
| `place_id` | `character varying(255)` | 是 | — | Google Place ID |
| `is_validated` | `boolean` | 否 | `false` | 是否已通过 Google Address Validation API 验证 |
| `validation_metadata` | `jsonb` | 是 | — | Google Address Validation API 返回的完整验证数据 |
| `is_default` | `boolean` | 否 | `false` | 是否为默认收货地址 |
| `created_at` | `timestamp with time zone` | 否 | `CURRENT_TIMESTAMP` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 否 | `CURRENT_TIMESTAMP` | 分别记录创建时间、最近更新时间 |
| `address_line_2` | `character varying(255)` | 是 | — | 地址第二行（可选），用于公寓号、套房号、公司名称等 |
| `email` | `character varying(255)` | 是 | — | 邮箱地址（可选），用于订单确认和发货通知 |

数据库关系与约束

- `FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE CASCADE`
- `PRIMARY KEY (id)`

### magnet_pricing_plan

采购历史定价方案。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `bigint` | 否 | — | 本表记录标识 |
| `code` | `text` | 否 | — | Stable identifier, e.g. fixed_100 / custom |
| `name` | `text` | 否 | — | 本记录的显示名称 |
| `plan_type` | `text` | 否 | — | fixed or custom |
| `fixed_quantity` | `integer` | 是 | — | For fixed plan only; null for custom |
| `min_quantity` | `integer` | 否 | — | Minimum allowed quantity (custom uses 400; fixed uses its fixed quantity) |
| `quantity_step` | `integer` | 否 | `100` | Quantity step (e.g. 100) |
| `sort_order` | `integer` | 否 | `0` | 定价方案排序或启用状态 |
| `is_active` | `boolean` | 否 | `true` | 定价方案排序或启用状态 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `industry_solution_id` | `bigint` | 是 | — | 所属行业方案 |

数据库关系与约束

- `CHECK (((fixed_quantity IS NULL) OR (fixed_quantity > 0)))`
- `UNIQUE (industry_solution_id, code)`
- `FOREIGN KEY (industry_solution_id) REFERENCES industry_solution(id)`
- `CHECK ((min_quantity > 0))`
- `PRIMARY KEY (id)`
- `CHECK ((plan_type = ANY (ARRAY['fixed'::text, 'custom'::text])))`
- `CHECK ((quantity_step > 0))`

### reorder_discount

旧 Amazon 优惠或促销记录，保留原运营用途。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 本表记录标识 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `selling_account_id` | `uuid` | 否 | — | 本优惠关联的卖家账号或来源导入批次 |
| `source_import_id` | `uuid` | 是 | — | 本优惠关联的卖家账号或来源导入批次 |
| `discount_kind` | `text` | 否 | — | 优惠的业务类型或 Amazon 来源标识 |
| `title` | `text` | 否 | — | 本记录的显示名称 |
| `amazon_reference` | `text` | 是 | — | 优惠的业务类型或 Amazon 来源标识 |
| `marketplace_code` | `text` | 否 | — | Amazon 站点代号、站点编号或域名 |
| `eligible_asins` | `text[]` | 否 | — | 来源优惠所覆盖的 ASIN 集合 |
| `benefit_kind` | `text` | 否 | — | 优惠方式、面值、币种或展示说明 |
| `benefit_value` | `numeric` | 是 | — | 优惠方式、面值、币种或展示说明 |
| `benefit_currency` | `text` | 是 | — | 优惠方式、面值、币种或展示说明 |
| `benefit_summary` | `text` | 否 | — | 优惠方式、面值、币种或展示说明 |
| `start_at` | `timestamp with time zone` | 否 | — | 来源优惠生效、结束时间 |
| `end_at` | `timestamp with time zone` | 否 | — | 来源优惠生效、结束时间 |
| `status` | `text` | 否 | `'draft'::text` | 记录在所属业务中的状态，合法取值见本表约束或来源系统 |
| `amazon_confirmed` | `boolean` | 否 | `false` | 是否经 Amazon 来源确认 |
| `coupon_type` | `text` | 是 | — | 券类型、预算或每位顾客是否限领一次 |
| `coupon_budget` | `numeric` | 是 | — | 券类型、预算或每位顾客是否限领一次 |
| `coupon_one_per_customer` | `boolean` | 是 | — | 券类型、预算或每位顾客是否限领一次 |
| `targeted_segment` | `text` | 是 | — | 来源活动的人群限制或叠加配置 |
| `stacking_configuration` | `text` | 是 | — | 来源活动的人群限制或叠加配置 |
| `promotion_type` | `text` | 是 | — | 促销类型、参与门槛或适用对象 |
| `qualifying_condition` | `jsonb` | 是 | — | 促销类型、参与门槛或适用对象 |
| `applies_to` | `text` | 是 | — | 促销类型、参与门槛或适用对象 |
| `claim_code_mode` | `text` | 否 | `'none'::text` | 券码模式或共享码 |
| `group_claim_code` | `text` | 是 | — | 券码模式或共享码 |
| `code_low_threshold` | `integer` | 否 | `20` | 码池库存预警线 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `is_visible_on_fc` | `boolean` | 否 | `false` | 旧 Reorder 是否在其卡面展示；不能开启新版 Amazon 钱包 |

数据库关系与约束

- `FOREIGN KEY (selling_account_id, customer_id) REFERENCES reorder_selling_account(id, customer_id)`
- `CHECK ((cardinality(eligible_asins) > 0))`
- `CHECK ((benefit_kind = ANY (ARRAY['percentage_off'::text, 'money_off'::text, 'free_shipping'::text, 'other'::text])))`
- `CHECK ((claim_code_mode = ANY (ARRAY['none'::text, 'group'::text, 'single_use'::text])))`
- `CHECK (((coupon_type IS NULL) OR (coupon_type = ANY (ARRAY['standard'::text, 'reorder'::text, 'subscribe_and_save'::text]))))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE CASCADE`
- `CHECK ((end_at > start_at))`
- `CHECK ((((claim_code_mode = 'group'::text) AND (char_length(btrim(COALESCE(group_claim_code, ''::text))) > 0)) OR ((claim_code_mode <> 'group'::text) AND (group_claim_code IS NULL))))`
- `UNIQUE (id, customer_id)`
- `UNIQUE (id, customer_id, selling_account_id)`
- `FOREIGN KEY (source_import_id, customer_id) REFERENCES reorder_discount_import(id, customer_id)`
- `CHECK ((discount_kind = ANY (ARRAY['amazon_coupon'::text, 'amazon_promotion'::text])))`
- `CHECK ((((discount_kind = 'amazon_coupon'::text) AND (promotion_type IS NULL) AND (claim_code_mode = 'none'::text) AND (group_claim_code IS NULL)) OR ((discount_kind = 'amazon_promotion'::text) AND (coupon_type IS NULL) AND (coupon_budget IS NULL) AND (coupon_one_per_customer IS NULL) AND (targeted_segment IS NULL) AND (stacking_configuration IS NULL))))`
- `CHECK ((code_low_threshold >= 0))`
- `PRIMARY KEY (id)`
- `CHECK ((status = ANY (ARRAY['draft'::text, 'scheduled'::text, 'active'::text, 'paused'::text, 'ended'::text, 'invalid'::text])))`
- `CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 200)))`

### reorder_discount_product

旧 Amazon 优惠关联卖家及商品版本。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `discount_id` | `uuid` | 否 | — | Reorder 优惠主记录编号 |
| `product_version_id` | `uuid` | 否 | — | 关联的旧商品版本或是否是重点商品 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `selling_account_id` | `uuid` | 否 | — | 本优惠关联的卖家账号或来源导入批次 |
| `asin` | `text` | 否 | — | Amazon 商品目录标识，归属商品或优惠适用范围 |
| `is_featured` | `boolean` | 否 | `false` | 关联的旧商品版本或是否是重点商品 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `CHECK ((asin ~ '^[A-Z0-9]{10}$'::text))`
- `FOREIGN KEY (discount_id, customer_id, selling_account_id) REFERENCES reorder_discount(id, customer_id, selling_account_id) ON DELETE CASCADE`
- `PRIMARY KEY (discount_id, product_version_id)`
- `FOREIGN KEY (product_version_id, customer_id, selling_account_id, asin) REFERENCES reorder_product_version(id, customer_id, selling_account_id, asin)`
- `CREATE UNIQUE INDEX reorder_one_featured_discount_per_product_idx ON public.reorder_discount_product USING btree (customer_id, product_version_id) WHERE is_featured`

### reorder_discount_import

Seller Central 优惠导入记录。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 本表记录标识 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `import_kind` | `text` | 否 | — | 导入类型或来源文件名 |
| `selling_account_id` | `uuid` | 否 | — | 本优惠关联的卖家账号或来源导入批次 |
| `source_file_name` | `text` | 否 | — | 导入类型或来源文件名 |
| `source_file_sha256` | `text` | 否 | — | 导入原件摘要或旧模块留存的原文件编码，限服务端 |
| `source_file_base64` | `text` | 是 | — | 导入原件摘要或旧模块留存的原文件编码，限服务端 |
| `template_version` | `text` | 是 | — | 导入模板版本或未匹配的文件列名 |
| `unmapped_columns` | `text[]` | 否 | `'{}'::text[]` | 导入模板版本或未匹配的文件列名 |
| `total_rows` | `integer` | 否 | `0` | 导入的总行数、接收、重复或拒绝的行数 |
| `accepted_rows` | `integer` | 否 | `0` | 导入的总行数、接收、重复或拒绝的行数 |
| `duplicate_rows` | `integer` | 否 | `0` | 导入的总行数、接收、重复或拒绝的行数 |
| `rejected_rows` | `integer` | 否 | `0` | 导入的总行数、接收、重复或拒绝的行数 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `FOREIGN KEY (selling_account_id, customer_id) REFERENCES reorder_selling_account(id, customer_id)`
- `CHECK (((total_rows >= 0) AND (accepted_rows >= 0) AND (duplicate_rows >= 0) AND (rejected_rows >= 0) AND (((accepted_rows + duplicate_rows) + rejected_rows) <= total_rows)))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE CASCADE`
- `UNIQUE (id, customer_id)`
- `CHECK ((import_kind = ANY (ARRAY['amazon_coupon'::text, 'single_use_claim_codes'::text])))`
- `PRIMARY KEY (id)`

### reorder_claim_code

旧 Amazon 促销的码池。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 本表记录标识 |
| `discount_id` | `uuid` | 否 | — | Reorder 优惠主记录编号 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `code` | `text` | 否 | — | 发给持卡人的优惠码或核销时匹配的码 |
| `assigned_fc_id` | `text` | 是 | — | Amazon 旧系统分配到的 FC 编号，勿作为新卡强制 ASIN 关系 |
| `assigned_at` | `timestamp with time zone` | 是 | — | 实际分配券码的时间 |
| `displayed_at` | `timestamp with time zone` | 是 | — | 优惠码显示或复制的时间 |
| `copied_at` | `timestamp with time zone` | 是 | — | 优惠码显示或复制的时间 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |

数据库关系与约束

- `CHECK ((((assigned_fc_id IS NULL) AND (assigned_at IS NULL)) OR ((assigned_fc_id IS NOT NULL) AND (assigned_at IS NOT NULL))))`
- `FOREIGN KEY (discount_id, customer_id) REFERENCES reorder_discount(id, customer_id) ON DELETE CASCADE`
- `UNIQUE (discount_id, assigned_fc_id)`
- `UNIQUE (discount_id, code)`
- `PRIMARY KEY (id)`
- `CHECK ((code ~ '^[A-Z0-9_-]{4,64}$'::text))`

### reorder_product_version

旧 Amazon 卖家目录商品版本，可作为来源映射。

| 字段 | 数据类型 | 可空 | 数据库默认值 | 业务含义 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | `gen_random_uuid()` | 本表记录标识 |
| `product_key` | `uuid` | 否 | `gen_random_uuid()` | 旧渠道商品的稳定键或历史版本号 |
| `version_number` | `integer` | 否 | `1` | 旧渠道商品的稳定键或历史版本号 |
| `customer_id` | `bigint` | 否 | — | Hommio 品牌客户编号，关联 customer.id |
| `selling_account_id` | `uuid` | 否 | — | 本优惠关联的卖家账号或来源导入批次 |
| `product_name` | `text` | 否 | — | 来源商品名称 |
| `variant_size` | `text` | 是 | — | Brand-confirmed Variant / Size |
| `image_url` | `text` | 是 | — | 展示图片链接 |
| `asin` | `text` | 否 | — | Amazon 商品目录标识，归属商品或优惠适用范围 |
| `amazon_seller_pdp_url` | `text` | 否 | — | 卖家商品详情链接或官方归因链接 |
| `attribution_url` | `text` | 否 | — | 卖家商品详情链接或官方归因链接 |
| `seller_offer_available` | `boolean` | 否 | `false` | 指定卖家的报价是否可用或该版本是否当前 |
| `status` | `text` | 否 | `'draft'::text` | 记录在所属业务中的状态，合法取值见本表约束或来源系统 |
| `is_current` | `boolean` | 否 | `true` | 指定卖家的报价是否可用或该版本是否当前 |
| `created_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `updated_at` | `timestamp with time zone` | 否 | `now()` | 分别记录创建时间、最近更新时间 |
| `sku` | `text` | 是 | — | Amazon listing Seller SKU |
| `listing_confirmed` | `boolean` | 否 | `false` | Brand confirmed the listing is correct and active |

数据库关系与约束

- `FOREIGN KEY (selling_account_id, customer_id) REFERENCES reorder_selling_account(id, customer_id)`
- `CHECK ((asin ~ '^[A-Z0-9]{10}$'::text))`
- `FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE CASCADE`
- `UNIQUE (customer_id, product_key, version_number)`
- `UNIQUE (id, customer_id, selling_account_id, asin)`
- `UNIQUE (id, customer_id)`
- `CHECK (((char_length(btrim(product_name)) >= 1) AND (char_length(btrim(product_name)) <= 200)))`
- `CHECK ((version_number > 0))`
- `PRIMARY KEY (id)`
- `CHECK ((status = ANY (ARRAY['draft'::text, 'ready'::text, 'active'::text, 'retired'::text])))`
- `CREATE UNIQUE INDEX reorder_product_one_current_version_idx ON public.reorder_product_version USING btree (customer_id, product_key) WHERE is_current`

多态归属（例如 owner_id）及 JSON 内的 productId 无法仅通过外键清单理解；校验和读取路径见菜单合同。外键的级联行为以每张表下的约束为准。

## 本地迁移补充 · 正式 Shopping List 菜谱发布

以下字段来自 `20261202230000_hommio_recipe_publication.sql`，仍待共享库应用。

- `hommio_recipe.image_url` 为可空封面地址。
- `hommio_recipe_channel` 有 `customer_id bigint`、`channel text`、`recipe_id uuid`、`enabled boolean`。前三项为主键，`enabled` 默认 true。
- `hommio_recipe_ingredient` 有 `id uuid`、`recipe_id uuid`、`name text`、`amount text`、`aliases text[]`、`position integer`。用量与别名可留空，其余为该菜谱的必填食材关系和顺序。
- `hommio_recipe_product_pairing` 有 `customer_id bigint`、`channel text`、`recipe_id uuid`、`ingredient_id uuid`、`product_id uuid`、`hint text`。前三项关联发布记录，食材必须在该菜谱内，商品必须属于同一品牌渠道。
