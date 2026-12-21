# H02-T · 同卡跨设备修改与品牌后台读回

**本地结果**　原来超过 4 秒的清单业务冲突，修复后由正式消费者接口返回 HTTP 409。两份互相隔离的移动浏览器会话改同一张已登记的合成 DTC 卡，品牌登录后在 Banner 受众页选择冷萃，最终看到 **Matched magnets = 1**。本次核实了现有清单与品牌运营的数据链。新 Intelligence 采集、真实手机、托管 Auth 和生产部署各自保留为待验。[逐请求与逐步读数](local-list-browser-result.json) · [品牌页面截图](local-list-brand.png)

## 冲突为何超时，如何修复

逐项和批次购物函数都在持卡锁后检查提交号、请求内容及版本。此前二者以 PostgreSQL 的序列化失败类别报告确定的业务冲突。此前失败实测记录了重复处理和超时。重做同一个过期修改无法使它符合已提交的新版本。本轮保留原失败证据，只在装有修复的函数上做 HTTP 验收。[原始失败记录](local-rest-result.json) · [PostgreSQL 错误类别](https://www.postgresql.org/docs/17/errcodes-appendix.html)

两项本机函数现在用 PT409 报告明确的购物冲突。PostgREST 14.5 将其返回为 409，消费者 API 保留原有的刷新提示以及旧库兼容。锁、操作号、整批事务、条目修订和同号同内容重放的业务逻辑沿用原实现。先测试消费者 handler 对 PT409 的翻译，修改前实际为 503，修改后返回 409。相关 5 项单测通过，类型检查通过。SQL 保存在候选目录并设有本机运行检查。[本机 SQL](local-list-conflict.sql) · [消费者处理器](../../../src/api/consumer-cards.ts) · [定向回归](../../../tests/consumer/card-shopping.test.ts) · [PostgREST 自定义 HTTP 状态](https://docs.postgrest.org/en/v14/references/errors.html#raise-errors-with-http-status-codes)

## 一张卡的实际结果

两份 Chromium 移动浏览器会话使用独立的存储、Cookie 和页面，分别使用 Pixel 7 和 iPhone 13 设备配置。通过当前消费者仓源码构建的清单页面进行新增、改名、勾选、删除和取消勾选。卡上预置一条 Note paper，品牌在 DTC 已启用一道含 Cold Brew 食材的菜谱。所有操作都通过正式消费者 handler、专用 PostgREST 和 PostgreSQL 17.6。品牌 readback 通过正式验签、客户归属查询、受众 API 和页面完成。测试签发者只存在于本机。两个设备会话均为访客。

|设备操作|数据库中该卡冷萃待购条数|刷新快照前品牌预估命中卡数|刷新后品牌预估命中卡数|累计成功批次／子操作|
|---|---:|---:|---:|---:|
|起点，只有 Note paper|0|待生成|0|0／0|
|A 新增 Cold Brew|1|0|1|1／1|
|B 将 Note paper 改为 Cold Brew，两个条目 ID 均保留|2|1|1|2／2|
|A 把自己新增的那条勾为已购|1|1|1|3／3|
|B 删除另一条待购冷萃|0|1|0|4／4|
|A 取消已购，B 重新读回原条目，修订为 3|1|0|1|5／5|

在 A 首次保存后，B 从仍打开的旧清单提交，得到 409 和刷新提示，页面随后读回 A 的冷萃。B 只在读到最新状态后进行下一笔改名。成功批次及逐项重放都返回 200；旧版本、原号改内容均返回 409，操作流水维持 5 父 + 5 子。最后的正式消费者读回为同一个 ID、Cold Brew、purchased=false、revision=3。HTTP 耗时记录为本机应用收到请求到产生响应的耗时，独立于页面绘制时间。[原始回执与修订](local-list-browser-result.json)

## 品牌实际可以读什么

- **当前待购事项**可由现有清单读出条目 ID、名称、勾选和修订，表为 `public.hommio_list_item`。提交流水在 `public.hommio_list_operation`；`public.hommio_dimension_value` 的 shopping_ingredient 将同名待购项合为一个值。表中待购条数来自逐行核对，品牌现有 Banner 页显示的业务字段为命中磁贴数。
- **受众选择与卡数**分别有独立依据。测试品牌的冷萃之所以列为可选项，是因为它出现在已启用食谱中，基线为零也可选。未列入品牌目录的自由输入 Note paper 能在消费者清单使用，本次未出现在运营筛选选项里。实时受众目录返回该选项的 `cards`，在相同的两条冷萃同时待购时仍为 1。
- **页面显示的是快照**。正式读取链由 `hommio_bulk_audience_cards` 按卡归集，经 `hommio_refresh_banner_audience_snapshot` 写入 `hommio_banner_audience_snapshot` 和 `hommio_banner_audience_set`；页面读取可选项并从预估接口取 `unique`、`snapshotId`、`lastUpdated`。每步先读取旧快照，再在本机直接运行现有刷新函数、重新读取。由此验证可见性边界；定时任务的自然刷新延迟未测。无品牌会话的读取为 401，另一品牌及同品牌 Amazon 渠道均读不到本次 DTC 冷萃选项。
- **Intelligence 仍有明确边界**。本次 `hi.list_delta` 为 0。受众的 1 表示一张匹配的卡；待购两条也可来自同一家庭。个人身份、付款、订单、两件商品或长期偏好均需另有事实。消费者手填原件与获准的变化采集、按卡待购条数及来源水位的 Intelligence 页面仍归 P0-A。

## 本地运行与覆盖范围

[准备隔离数据库](local-list-setup.py)保留既有实测库，在同一私有 PostgreSQL 实例中为会话创建合成夹具。[启动验收](local-list-run.py)为每次测试单独建库、仅开放本机 Unix socket，并在退出时关闭专用 API。[浏览器验收](local-list-browser.mjs)限制业务请求只能抵达本机测试连接，使用测试签名、当前源码及仓库中的读写函数。PostgREST 验收前核两项函数都已应用本次修正。消费者主站与品牌服务端口均未切换。本轮没有连接生产或第三方，没有向真实消费者发送内容。

在本机原生 H02-T 数据目录仍存在的前提下，从品牌仓执行：

```sh
python3 -B docs/intelligence/2026-12-17/local-list-setup.py
(cd ../HommioUserExperience && ./node_modules/.bin/vite build --outDir /private/tmp/hommio-hi-pg17.ZlBOiyin/consumer-ui)
python3 -B docs/intelligence/2026-12-17/local-list-run.py
./node_modules/.bin/vitest run tests/consumer/card-shopping.test.ts
npm run typecheck
```

本次修复与业务读回已完成本地验收。实体卡 NFC 扫描、两部实体手机、Safari 原生客户端、正式身份签发、生产奖励触发器和托管调度仍待各自环境验证。没有依此宣称 Phase 0 整体退出。

## 开卡事件的本机读回

2026-12-17 在两个已核对 data_directory 且仅监听 Unix socket 的数据库中，用只读事务查询本轮测试卡。浏览器验收使用的模板库为 `h02t_share_35c4f7fe99`，验收后的库为 `h02t_share_6b4bc11264`。对 `public.hommio_event` 以 `sn = 'SHARED-LOCAL' AND name = 'open_card'` 筛选，前后总行数为 0 和 5，独立事件 ID 数也是 0 和 5。两个库的 `hi.list_delta` 均为 0。5 条对应页面打开事件，不能用来统计物理 NFC 碰触次数。

消费者卡片组件读到卡后上报开卡，预览跳过上报；请求失败不会阻止卡页继续使用。日常前端 5173 和后台 4180 在本次检查时均在监听，后台默认配置指向托管 Supabase。专用验收使用独立 PostgREST 并在结束时关闭。日常入口当前未取得指向演练库的端到端证据。本次只读复查已有结果。
