# Phase 0 本地退出验收

**12 月 17 日结论**　同号多店、同卡换人和重新绑定已通过本地测试。八类原业务已在旧结构、安装候选后和恢复后各跑一遍。阶段仍待签核。最直接的缺口在旧结构的还原，166 项原对象中有 6 项的有效权限目录或触发器与目标快照仍有差异，另有 4 个外键引用本地缺少定义的 3 张旧表。[阶段主线](../ROADMAP.md) · [原始目录差异](exit-local-target-diff.csv) · [缺失定义清单](exit-local-legacy-result.json)

## 同号、换人和重新绑定

|小陈的操作|本机实际结果|证据|
|---|---|---|
|店 A 和店 B 各有一个号码相同的消费者|两个作用域中的同号各自解析到本店的人。已有消费者服务按当前店核对设备会话。在同一品牌的现有单店配置中从 A 切到 B，旧会话成为访客，B 店同号可以独立登录。|[数据库断言](exit-local-db-result.json) · [正式 HTTP 路径](exit-local-http-installed.json)|
|同卡两台设备登录不同账号，第一台再换人|第一台由账号 11 换到 33，先前设备会话失效。第二台继续是账号 22。卡级购物清单仍可共享。|[安装后的身份与购物回归](exit-local-http-installed.json)|
|第一台退出后重新绑定|退出期间读回访客；重新绑定后只读回这台设备的新身份。候选绑定表保留三次有效历史，共卡的既有事实没有被自动认领为个人历史。|[绑定历史](exit-local-db-result.json) · [旧结构与恢复后同一组断言](exit-local-upgrade-result.json)|

旧目录有一个会改变使用结果的行为。把品牌的 Shopify 配置从 A 换成 B 会归档 A 的商品。即使配置随后切回 A，该商品仍返回 404，需重新同步。本次把正常的商品读取与换店后的归档分开验收。旧商品表也会拒绝第二店插入同一个 external_id，原 upsert 仍按品牌、渠道和外部号匹配。可以签署的是身份隔离和单店更换行为，多店并行写商品仍须关闭。[换店与原商品价格实证](exit-local-http-installed.json) · [旧唯一键验证](exit-local-db-result.json)

## 原业务对照

每个状态使用同一个旧业务初态、全新测试数据库、同一份工作区程序和相同操作。HTTP 请求经过现有消费者和 Brand Hub 处理器、PostgREST 与 PostgreSQL。两个账号的 Cookie 独立。浏览器使用 Chromium；Shopify 身份供应方与转写模型在本机按测试输入应答。[三态结果](exit-local-upgrade-result.json) · [旧结构](exit-local-http-before.json) · [加装后](exit-local-http-installed.json) · [恢复后](exit-local-http-restored.json)

|原路径|非空业务结果或拒绝结果|
|---|---|
|账号|绑定、独立会话、换人、解绑与重绑，以及同号跨店核对均通过。|
|购物清单|同一张登记卡上的 Note paper 对登录及访客会话都可见。上轮真实页面已验五步修改、有限 409、刷新受众及品牌读回。[操作与受众对照](local-list-readback.md)|
|Quikr|Local FAQ 可见。普通问题生成一次搜索。合成 Ogg 经过正式录音入口，转写供应方不可用时返回 503，随后输入文字可以搜索。单独转写和转写失败均未增加搜索计数。|
|社区|已发布帖子两端可见；收藏/取消后，另一会话读到相同的卡级状态。|
|商城|商品价格 12.50。核对店铺目的地址、规格参数 52 和 Campaign 归因标记。没有发起支付。|
|券、积分、问卷|余额 17。无效答卷被拒，同一提交两次只留下 1 份 Vanilla 答案与 1 笔 4 分奖励；同卡重复领取只有 1 笔 FC 券分配。|
|For You 和品牌活动|卡片返回品牌与同一个 Banner；比较三次业务返回。现有群组与发布逻辑另有仓库测试。新 Klaviyo 个性化展示留在 P1 验收。|
|统计与归因|同卡 2 次打开计 1 张卡，其他渠道与样例排除。合成导入报表更正后品牌读数从 USD 30.00 变为 USD 22.00。这验证已导入金额的更正，真实 Shopify 退款同步另在集成阶段验收。|

本轮每个状态 27 项功能与界面检查通过，共 81 次。19 项可比业务输出一致。品牌后台收入字段 USD 22.00 的首次绘制／导航切换，旧结构为 211／79 ms，加装后为 219／94 ms，恢复后为 199／80 ms。早期用 Playwright 等待元素后再读时钟，得到 1327／167 ms；复核改为浏览器逐帧记录业务值可见的时间，避免把测试程序收到通知的等待算入绘制。消费者清单、社区、钱包和 Quikr 在三个状态各自有首次及切换记录。数字只覆盖所列字段、环境和样本。[完整逐项耗时](exit-local-http-installed.json)

## 权限、历史和恢复

|Phase 0 项|验收对象|实际结果|
|---|---|---|
|H02a / H02-T|空基础、带存量、半安装|空基础安装与事务回退沿用首轮证据；这次补了真实失败的并发索引、异型列、等价键、三列旧 FK、缺月分区、限域修复后再安装。失效索引留在目录时不会判为可用。[首轮](local-drill-result.json) · [16 项部分安装与租约检查](exit-local-partial-result.json)|
|H02b / H02-T|角色和用途控制|原生及官方栈中，三个应用角色都没有 60 个私有关系的直接读写权限。通过本机 GoTrue 签发的两份会话和只对合成范围有效的临时测试入口，未获权消费者、错店及无关主体均被拒。授权操作者只生成 1 次用途修订、主体代次递增、审计和截止标记；撤销操作者授权后，同一旧请求也被拒绝。测试入口已删除。产品里的控制服务留在相应开发阶段。[角色与 Storage](exit-local-stack-result.json) · [实际许可事务](exit-local-control-result.json)|
|H02-F / H02-I|属性及成员历史|在同一个业务截止日，早期知识能读回 vanilla / yes；迟到更正到达后读回 coffee / no。之后断页返回 unknown，保留上次确认的 no。当前用途撤回后，历史查询也不返回该人的值。查询使用候选读取 SQL 和真实证据、选择及成员表。[7 项时点查询](exit-local-history-result.json)|
|H02-I / H02-T|跨月、环境及停用|两个品牌各自混用 live、demo、preview、test、legacy 并重复收件；每种环境各保留一条。12 月发生、1 月收到的事实进 1 月分区，只有各自合格的 live 事实可计。停用或加删除标记只影响目标品牌。[8 项重放检查](exit-local-replay-result.json)|
|H02-S|来源归档与受众发布|三条 PostgreSQL 连接核实锁等待。发布先提交，公共修订、映射及审计各 1，随后归档立即阻断下一次资格读取；归档先提交，发布被拒，三者均 0。中断的分页及已回滚水位保留上次完整位置。这是本机数据库验收。[12 项并发与断点记录](exit-local-sync-result.json)|
|H02-G / H02-T|数据库备份还原|往独立空库恢复，逐个核对 258 个本地关系，包括 197 个公共表、视图与序列，60 个私有表及分区，以及 1 个 Auth 依赖关系。结构、角色、序列和行摘要一致；实际角色拒绝和已退役会话再次核对。253 项设计矩阵中有 225 项对应到本轮同名物理关系，其他 28 项保留其原设计或缺件状态。[数据库恢复](exit-local-recovery-result.json) · [逐对象证据](exit-local-object-evidence.csv)|
|H02b / H02-I|原话和原音|数据库备份能解密测试原话并验证摘要。恢复时引入备份之后生效的截止标记可再次清理原件，缺文件或字节不一致会被拒。私有 Supabase Storage 中，普通重新上传会生成新版本号。同步备份对象元数据和文件卷，恢复到独立数据库、独立卷及第二个 Storage 服务，原库已删除对象后，恢复端仍保留原对象 ID、版本和字节。演练使用合成音频。[普通 API 恢复的版本变化](exit-local-stack-result.json) · [保原版本恢复](exit-local-storage-restore-result.json)|

源 SQL 依据及重建过程可从[原业务目录重建程序](exit-local-legacy.py)、[升级和三态复测](exit-local-upgrade.py)、[备份与角色复验](exit-local-recovery.py)跟到各项结果。专用原生实例是 PostgreSQL 17.6 / PostgREST 14.5。官方本机栈是 PostgreSQL 17.11 / PostgREST 16.4，两套结果分别记录。本次与现有代码相关的 10 个 Vitest 文件共 77 项通过。补跑 6 个仓库 PGlite 文件、10 个用例通过，包括发布保留、答卷题型、奖励、券、人群及购物推荐。[版本与服务](exit-local-stack-result.json) · [原单测报告](exit-unit-repeat.json)

218 个原函数均已在本机按完整签名找到，216 个正文摘要与目标快照相同，另 2 个为已授权的本地 PT409 修订。218 个函数的安全执行模式、波动性和两个客户端角色的 EXECUTE 标记均与快照一致。[逐函数摘要及权限](exit-local-rpc-evidence.csv)

## 退出前需要的原始结构

对 166 项已审计原业务对象逐一比对，160 项在此次所比的对象类型、RLS 标记、策略数、表级权限与触发器名称方面吻合。另 6 项涉及以下差异。逐表恢复成功只证明恢复前后的本机内容一致；与原系统等效仍须补齐以下来源。[目录差异](exit-local-target-diff.csv) · [按定义列出的缺口](exit-local-legacy-result.json)

|缺口|涉及对象|对结论的影响|
|---|---|---|
|6 条 RLS 策略正文|legal_document、magnet_brand_param、magnet_pricing_plan、shopify_products|快照有名称及数量，缺少对应的角色与 USING / WITH CHECK 正文。无法签署旧角色对行的实际可见性或可写性。|
|4 个触发器的原定义|fc_order_shipment、shipping_address、shopify_products|涉及运单更新时间、默认地址唯一性、地址及商品更新时间，需以原触发条件、时机和函数体验证。|
|4 个外键所引用的 3 张旧表|event_log 引用 campaign；payment 引用 shop_order；user_action_log、user_chat_log 引用 public.user|需用可靠的源表和键定义在隔离库恢复真实约束，保留原动作及依赖。|

所需输入为已有的 schema-only 文件或路径。收到后先核验定义，再仅在本机重建缺件，复测受影响路径、角色及备份还原，按结果签署阶段退出。P0-A 采集、P1 真回传、P2 训练和生产部署按原 Roadmap 执行。

## Hommio 根目录的本地结构导出

[HOMMIO-Phase0-LOCAL-schema-only.sql](../../../../HOMMIO-Phase0-LOCAL-schema-only.sql) 来自隔离的 PostgreSQL 17.6。它保留当前演练库的 public、hi、本地 Auth 依赖、策略、函数、授权与扩展声明，含两个已说明的清单 PT409 修正。还原需要演练所用的角色和已安装的扩展。根目录原有的 HOMMIO-Phase0-Schema.html 是工程关系图，交接 ZIP 包含设计资料和检查 SQL。这两份材料均未包含完整的目标库 DDL。

直接用该 SQL 在另一空库单事务恢复成功。public、hi、auth 的 260 项表、分区、序列与视图在清点范围内一致，逐一查询 232 张普通表和分区表，恢复后共 0 行。导出排除了一个废弃的空测试占位表。文件 1,218,427 字节，SHA-256 为 `a954b29809fea90872cc4343dd6bce0c7a2ea8ad870effe8cb514c7804067730`。重复验收读取已保存的同一文件，继续在新空库验证。[恢复程序](exit-local-export.py) · [逐项结果](exit-local-export-result.json)

|历史来源及对象|本次隔离库观察|签核边界|
|---|---|---|
|FridgeChannelStudio 的 legal_document 和 magnet_pricing_plan 迁移|同一条合成法律文档在补策略前匿名读回 0 条，补入后匿名读回 1 条，authenticated 读回 0 条。报价方案在两个角色下均读回 1 条。恢复后结果相同。|历史报价策略写明 authenticated；之前保存的目标表目录显示报价表 RLS 关闭，表级授权决定本机有效读取。保留目标开关。两条策略正文还需与可信的目标结构核对。|
|FridgeChannelStudio 的两个 shipping_address 触发器|同一客户连续保存两个默认地址，补入前留有两个，补入后及恢复后均只保留一个。另一客户的默认地址保留；修改地址能更新时间。|历史迁移中的名称和处理函数与已审计目录相符。当前目标库的触发时机、启停状态和函数正文须有对应版本的证据。|
|fc-platform 的 campaign 表、FridgeChannelStudio 的历史 user 表，及 HOMMIO 已审计的三个子表外键|有日志引用时删除活动或聊天所属用户均被外键拒绝。删除仅有操作日志的用户后，日志保留，user_id 置空。安装后及空库恢复后均通过。|旧 user 表定义直接运行会与现有 customer 的 user_pkey 同名。只在演练库给用户主键换了名称，并为历史默认值补了序列。子表使用目标目录记录的删除动作。两个父表的现行字段、序列、权限和其他依赖仍待源版本核实。|

每个历史片段的本机来源路径与文件摘要在[隔离补充 DDL](exit-local-legacy-supplement.sql)中。历史文件只供核对，未对原项目执行或写入。前文的 81 次业务回归使用上一轮结构；本轮补充后复测的是受影响的角色读取、地址写入、外键动作与结构文件恢复。

**仍缺的定义。** magnet_brand_param 的两条策略、shopify_products 的两条策略、fc_order_shipment 和 shopify_products 各一个触发器，以及 payment 引用的 shop_order 父表结构。找到的 shop_order 历史脚本只增补生产批次字段，无法重建父表。当前导出因此缺少 payment_shop_order_id_fkey。[逐名缺件及恢复检查](exit-local-export-result.json)

**下一轮需要的最小输入。** 一份来自对应版本原系统的结构快照，或其中的限定目录结果。[只读目录查询](exit-legacy-source-read.sql)列出 6 条策略、4 个触发器、3 张父表及 4 条子外键，共 17 项。该查询仅在本机恢复库实测，明确返回缺件。收到可信输入后核对已找到的历史定义、补齐余项，再在本机重验角色和约束、原业务三态与恢复，最后签署 H02-T。

**12 月 18 日更新。** 已直接从生产 fridgechannel 的 PostgreSQL 系统目录取得 6 项策略、4 项触发器及其函数、3 项父表和 4 项外键定义。隔离库 h02t-handson 同清单有 9 项可见，8 项缺失，含 shop_order 及 payment 对它的外键。对象存在未视为权限及行为等效。按当前生产定义重验后再签核。[只读快照](production-catalog-20261218.json)
