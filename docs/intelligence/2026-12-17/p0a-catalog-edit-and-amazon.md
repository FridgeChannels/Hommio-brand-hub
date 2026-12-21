# H05 · 商品编辑与 Amazon 保存

## 品牌打开商品详情后保存

目录在本机试点使用仅后端可读的视图 hommio_dtc_catalog_editor，返回店内外部号、商品行 UUID、该行当前 PostgreSQL 版本以及当时的店铺绑定版本。页面把读到的上下文保存在当次打开的抽屉上。提交时，服务端校验登录品牌、配置写权限及原绑定，再按行 UUID、外部商品号和版本编辑。在同一事务中刷新精选列表。行版本只用来判定短时编辑冲突，商品长期身份和修订历史仍由 hi.object、hi.object_revision 承担。

|本地实际操作|结果|
|---|---|
|两个真实品牌页面分别打开同一件商品，再先后保存|第一笔 HTTP 200，第二笔 HTTP 409。提示后取消编辑，品牌目录重新取到 Vanilla revised。品牌查询和独立数据库读取一致，精选表引用该商品 UUID。初版返回目录仍显示旧标题，复现后修正了冲突分支的目录缓存。|
|在恢复库去掉旧三列唯一约束，给两店设置相同外部商品号|编辑 A 仅更新 A。切换到 B 后 A 的旧抽屉被拒，B 保留原名。删除并用原 UUID 和原外部号重建，旧抽屉也被拒。|
|让精选发布失败|同一事务恢复商品原名及原行版本。匿名及普通登录角色都没有直接读取编辑视图的权限。|
|品牌目录显示第一个有名称的商品|1280×800 的独立临时品牌首次 128 ms，从券页点击切回 62 ms。再一次分别为 191 ms 和 72 ms。单商品隔离样本，规模门槛另验。|

[数据库候选](candidate-shopify-catalog-edit.sql) · [恢复库断言](p0a-shopify-edit-check.sql) · [数据库结果](p0a-shopify-edit-result.json) · [本机登录 UI 证据](p0a-shopify-edit-browser-result.json)

## Amazon 商品来自哪个店、哪个市场

原库的卖家账号按品牌、市场代码、卖家 ID 唯一。相同卖家可以对应多个市场账号。此次采用卖家 ID 作为 Amazon 店铺的 store_ref，通过锁定的授权账号核对卖家、市场 ID、市场代码、域名和状态。marketplace ID、seller ID、ASIN 继续构成原商品外部号，各市场分别保留商品与归档状态。品牌有已登记的 Amazon 店铺后，新增卖家须先有核实的店铺范围。尚无任何 Amazon 店范围的旧品牌可以沿用原存储。已有商品同时匹配原账号、市场、卖家、ASIN 和完整外部号时才自动归店；其他歧义进入来源核对。

|本地实际操作|结果|
|---|---|
|旧写入函数遇到替换后的唯一约束|旧三列 ON CONFLICT 找不到对应约束。候选改为品牌、渠道、店铺范围及外部商品号四列，保留原 RPC 合同与服务角色权限。|
|A 卖家在美国、加拿大，B 卖家在美国出售同一 ASIN|保留三个商品记录、两个店铺。A 的美国市场返回完整空快照，仅其美国商品归档，另外两行保持 active。|
|旧时间戳、缺失快照或未能核实归属的同号旧行|拒收；原商品与最后成功的同步时间均保留。独立旧品牌在三列与四列键并存时仍能保存。|
|本机实际 PostgREST 写入、登录品牌的 4180 目录读回|合成非空快照返回 count=1、archived=0，品牌读得 QA Amazon Vanilla、US、active。完整空快照返回 count=0、archived=1，品牌读得 archived。未请求 Amazon 网络接口。|

[Amazon 候选](candidate-amazon-catalog-stores.sql) · [三种来源及旧品牌断言](p0a-amazon-stores-check.sql) · [恢复库记录](p0a-amazon-stores-result.json) · [HTTP 与品牌读回](p0a-amazon-stores-http-result.json)

## 运行状态

两项均完成本地设计、实现和以上范围的验收，已安装到试卡隔离库。还原脚本使用本机真实卖家账号结构、约束及触发器；Shopify 灌入合成目录，Amazon 灌入合成快照。品牌和商品样例在浏览器验收后清理。应用相关 32 项测试通过，类型检查通过。生产未部署。

复现还原库全组可运行 `python3 docs/intelligence/2026-12-17/p0a-product-restore.py --shopify-stores --candidate --manual-import --edit --amazon --amazon-candidate`。浏览器复现使用 `node docs/intelligence/2026-12-17/p0a-shopify-edit-browser.cjs --amazon`，仅适用于本机已配置的试卡环境。

原三列约束仍在试卡服务库中。生产放行要继续核对消费者端按商品 UUID 读详情、购物车及行为采集时的店铺范围，以及集合、精选与活动的其他调用。在全库读写和回退通过之前，保留旧约束。商品供给事实、可复核属性、消费者画像、P0-B 动态分群和阶段级验收仍按主 Roadmap 推进。
