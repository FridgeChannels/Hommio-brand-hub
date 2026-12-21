# 首店商品画像与跨平台身份交付记录

2026-12-21 UTC · P0-A H05、H03b，P0-B B-EXT 和 P1-OPS。本次没有发送营销信息、建立订单、改写普通客户档案或追加测试授权。两次实卡曝光和点击沿用[原始回执](2026-12-17/first-store-banner-qa-2026-12-20.md)，不重复计数。

## 品牌现在能看到什么

登录 Hommio 的 Brand Hub 后打开[蓝莓商品](https://brandhub.hommio.ai/brand/analytics/profiles?store=55f57e1d-4bee-4b5e-9666-b2f53b98aa55&kind=product&ref=121976c5-afcd-4646-a390-8f849e217bfe)。实读 Volterra Sparkling Blueberry Horizon、VOLTERRA、Sparkling Beverage Concept、VT-003、9 Pack、12 fl oz、目录修订 1。店铺标签含 not-for-sale 和 pending-verification。不能据此宣称有库存、可购买或已有人工核实的口味。

本店 Shopify 返回的 10 件 active 商品逐件核对了 Product GID 和 SKU，每件有一个规格。修复前目录 10 行，来源范围为空，画像 0。修复后生产品牌读函数 hommio_first_profile 返回 10 份、10 个标题和 10 个规格。审核属性 0，市场报价 0。只对经本店目录核准的商品做了一次回填。没有把其他店的同号商品推入本店。

| 数据用途 | 来源与落点 | 使用者 |
| --- | --- | --- |
| 原始目录 | Shopify → public.hommio_product。保留 external_id、shopify_source_fields、展示字段、tags、sku、quikr_details | 品牌商品管理、For You、Quikr 和 Banner 文案使用目录字段，见 hommio-brand.repo.ts、for-you-data.ts、card-records.repo.ts、campaign-banner.service.ts |
| 基础画像 | hi.scope 固定店铺，hi.object 关联商品与规格，hi.object_revision.published_fields 存版本，hi.variant 存规格 ID、SKU、选项，hi.catalog_profile_cursor 防止旧快照覆盖 | 品牌 /api/admin/intelligence/profile → hommio_first_profile → hommio_product_profile。沿用已授权 DTC 工作区，保留直达入口 |
| 审核与供应 | hi.attribute、hi.offer 分开。只有匹配当前版本且在有效期内的市场报价才参与展示 | 品牌详情。缺失展示未知，不能从目录价格推断市场报价 |
| 语义检索 | 生产 pgvector 0.8.0 已装，检出的向量列是 public.base_qa.question_embedding | 当前没有商品向量、向量索引或基于商品向量的线上排序。未来 P1 以店铺、对象修订、文本版本、模型版本为边界异步生成，召回前后校验可售性 |

日更先完整拉取、再提交目录，成功才分 25 件更新画像。预览不写，失败批次留到下一轮，不影响消费者请求。仅接纳已确认的店铺范围。范围缺失需先完成来源核定。网页进程使用定制入口，因此独立运行目录进程，每 5 分钟检查纽约业务日，和旧进程共享一小时租约。新进程失联超过 12 分钟时，旧进程可继续更新目录，该次画像可能延后。生产心跳已核对 03:44:06、03:49:05。真实跨日刷新、真实多店切换和库存接入仍待验。

## 真实 DTC 身份路径

1. 品牌分别安装并授权 Shopify 与 Klaviyo。绑定决定可以读哪个店的哪类数据。[Shopify 应用授权](https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens)与[消费者登录](https://shopify.dev/docs/api/customer/latest)分开。
2. 消费者登录后，服务器验证本店 Customer GID。无登录仍有卡级服务，卡本身不证明当前使用人。
3. 只有品牌可信系统核实同店 GID 和同账号 Profile ID 的对应关系后，才可导入。品牌已有 CRM、数据仓库或双方已验证的专用标识都可作为上游。不能用姓名、邮箱、电话、地址、联系信息摘要、相似行为、同一张卡或未经核验的 external_id 猜测。[Klaviyo 集成 FAQ](https://developers.klaviyo.com/en/docs/custom_integration_faqs)和[Shopify 同步范围](https://help.klaviyo.com/hc/en-us/articles/360030919351)不能证明本店已经有共享 ID。
4. 可信后端调用 hommio_import_klaviyo_pairs(p_customer,p_shop,p_account,p_rows)，每批 1–100 项。每项仅含 gid、profile、proof、authority、until。proof 和 authority 是分别可追到身份验证及用途批准记录的 UUID，until 是带时区的绝对时间。返回本批受理条数，重复同一批次不会增加人数。整批事务，拒绝冲突、旧连接、已撤回及旧授权延长。过期后同一已核验身份必须使用全新授权依据才能追加版本。禁止把 service_role 暴露给品牌浏览器，禁止用随机 UUID 替代实际依据。RPC 校验范围和冲突，无法代替外部证据核实。
5. 登录后根据本店有效会话、当前连接和最新用途授权查询。目录须在 16 分钟内，成员缓存至多 5 分钟。排除优先，未知回默认，不阻塞卡。原手工验证入口仍要求有效登录。
6. 本店两名 QA 用户没有可直接用的外部 ID 或专用 Shopify 字段。临时标签已清理，两份短期授权没有延长。生产 HOMMIO 应用与操作员使用的 Shopify 插件权限独立。没有新增客户读写范围。普通用户的可信 ID 数据源仍需接通，未批量导入真实用户。

## 已发布活动复核

独立进程 node dist/klaviyo/banner-worker.js 每轮后等 60 秒，最多 25 项。仅查询当前连接的已发布活动。成功约 5–6 分钟复查，超过 15 分钟的确认无效。按店、账号、来源和 Banner 修订比对，名称、试卡限制和内部受众结构不参与来源内容比较。核对邮件消息、变体、模板、标题、正文、按钮、链接及纳入排除集合的序列。未导入的邮件原图与品牌另配的主图不在比对范围。

首次确认前、核验失败或超时，定向展示回默认；连接恢复且内容一致后可恢复。确认归档或变更时锁住该修订，旧响应不能恢复。不会改写原稿、统计、既有营销计划或向消费者发信。品牌应暂停旧 Banner 并重新核准，只有新修订且来源一致才可恢复。若源内容已实质改变，同活动重复导入仍复用原记录，尚无差异重审替换界面。状态记录在 hi.banner_check，品牌原发布状态与实际投放资格分开。批次时延和断网可能短时降低覆盖率。

## 验收与交接

- npm test -- tests/dashboard/shopify-daily-catalog.test.ts tests/dashboard/shopify-catalog.test.ts --testTimeout=30000 共 18 项通过。npm test -- tests/dashboard/klaviyo-{source-check,banner-source,general}.test.ts --testTimeout=30000 共 7 项通过。npm run typecheck 和 tsc 编译通过。
- tests/hommio/product-profile-refresh.sql、catalog-worker.sql、klaviyo-pair-import.sql、klaviyo-source-check.sql 均在隔离事务读写后回滚。覆盖失效、跨店、乱序、撤权、超时、重复申请、旧任务接管、归档、素材和受众变化。没有在生产修改活动来模拟这些失败。
- 品牌详情浏览器测试覆盖 4 个宽度，线上登录后打开真实商品已读到名称、规格及未知供给。未取得首次及切换绘制时间，1 秒标准不签核。Analytics 快捷入口沿用原设置。
- 生产 A 先经只读逐字段比对，03:48:01 UTC 后台写入修订 4 confirmed，资格函数返回 true。B 仍暂停。此记录证明来源可用，不新增消费者曝光。避免把轮询误作送达。
- 发布时保留原镜像和 Caddy 配置备份。回退先保留来源核验进程，单独回切 Web，核对 /ready、试卡和原页面。停核验会导致超时后默认展示。停止新目录进程后旧进程按租约接管。不要删除历史或撤销业务表外键来回滚。
