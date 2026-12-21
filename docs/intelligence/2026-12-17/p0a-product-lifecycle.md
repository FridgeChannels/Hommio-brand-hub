# H05 · 商品删除、同号重建与店铺隔离

## 原业务读回

在隔离库为工程品牌新增一件商品后，登录品牌目录和登记卡的商品详情均可读。实际硬删除、再使用相同的 Shopify 商品号和本地 UUID 重建，读数如下。操作结束时已清理这件试验商品。原有香草和可可商品仍可从两端读回。

|状态|品牌目录匹配行|消费者商品详情|画像历史|
|---|---:|---|---|
|首次登记 Lifecycle first|1|200，原名称|对象 A，修订 1|
|删除|0|404|A 保留原始 UUID 和已观察修订，记录脱离时间|
|同号重建 Lifecycle second|1|200，新名称|对象 B，修订 1；A 继续退出当前读取|

数据库回归另用原 service_role 实际硬删除，未增加它对 hi.object 的直接写权限。原始故障是 23503。[双端逐步结果](p0a-product-lifetime-result.json) · [角色及同号测试](p0a-product-delete-check.sql) · [原约束对照](p0a-product-delete-before.sql)

## 物理设计与恢复

- hi.object.product_id 保留观察时的商品行身份。live_product_id 在对象仍关联原商品时以品牌、渠道、来源店和商品 UUID 校验复合外键。业务硬删除仅对 live_product_id 执行 SET NULL，数据库触发器同时记 product_detached_at 和 withdrawn_at，关闭当前审批。已经脱离的对象保持不可变。商品归档可以恢复同一对象，硬删除后重建生成新对象。唯一约束继续防止一个范围内同时存在两个使用同一来源号的活动对象。[对象升级](candidate-product-lifecycle.sql)
- hi.variant 复用同一商品对象的有效关联。删除商品时有效键随对象解除，历史规格号、带前导零的 SKU 和选项保留。同一外部规格号可在新一代商品上重新登记，历史行拒绝改写。[规格升级](candidate-variant-lifecycle.sql) · [规格生命周期测试](p0a-variant-lifetime-check.sql)
- hi.active_catalog_object 在读取时复核来源商品的当前状态、店铺、适用范围及商家目录字段摘要。原商品已下架、已删除或更名尚未处理时不返回旧对象。可售还需要独立市场报价与库存依据。[当前读取规则](p0a-active-catalog.sql) · [失效与恢复检查](p0a-active-catalog-check.sql)
- 本机用实际 pg_dump / pg_restore 将 public.hommio_product 和七张 hi 表恢复到空数据库，比较每张表的行数及全行摘要，再运行六组数据库回归。恢复包包括已脱离的旧对象及两条非空规格；包外上游只重建被引用的键及演示店配置。该证据限于商品模块，全应用恢复按 H09 单列。[恢复结果](p0a-product-restore-result.json) · [复现脚本](p0a-product-restore.py)

**安装与退回条件。** 在原基础结构之后，同一发布批次按顺序装入 candidate-product-lifecycle.sql、candidate-variant-lifecycle.sql、p0a-product-object.sql、p0a-active-catalog.sql、p0a-variant-source.sql。正式安装前还须测私有表回填与索引耗时、写锁、批量删除和热点影响。可先停用新增计算和读回服务。库内一旦有已脱离记录或同号历史版本，重新安装旧外键／旧唯一键会失败。保留兼容结构及历史，恢复到已验证可读这些历史的代码版本。业务数据库和导出文件均按各自时间点维护。

## 两家店使用同一商品号

同一份还原库中，先保留现行三列唯一键，第二家店登记同号商品实际被拒绝。在回滚事务中改用品牌、渠道、来源店、外部号四列键后，两家店均可写入，画像对象不同，错误店读取被拒绝。删除店 A 后店 B 的标题和对象仍有效。新键下照旧使用三列 ON CONFLICT 的 SQL 实际报 42P10。该试验没有切换日常试卡库的商品唯一键，也没有测试两个真实 Shopify 连接。

正式切换还涉及代码和实际数据库。隔离库识别到 27 个函数直接引用原商品表；其中 hommio_apply_shopify_catalog_rows 和 hommio_save_amazon_catalog 仍含三列写入。品牌商品仓储的 upsertProductRows 也指定三列。品牌目录使用外部号，消费者详情使用本地 UUID。需要逐个迁移来源选择、读取、写入与回滚合同后，再放行应用级同号两店。[还原库双店演练](p0a-product-store-rehearsal.sql) · [直接数据库调用清单](p0a-product-db-callers.json)

## 工程卡规格数据

本机显式演示来源提供香草和可可的规格选项及 SKU 00017、00019，各保留独立的提供方修订和对象修订。相同版本同值重投复用记录；过时版本、同版不同值、错店、换父商品均分开处理。下架再启用可保留同一未删除规格。两条规格的报价行数均为 0。这次试验没有读取 Shopify，人工属性审核和真实库存均待验。[入库对账](p0a-variant-result.json) · [演示来源](p0a-variant-demo-fixture.sql) · [受限处理函数](p0a-variant-source.sql)

**并发提交实证。** 两个真实数据库连接均实际观察到另一连接等待行锁。画像先提交，随后删除，剩 1 个历史对象、0 个活动对象；删除先提交，画像处理返回 unavailable，活动与历史对象均为 0。[两种提交次序](p0a-product-race-result.json)
