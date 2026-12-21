# Phase 0 · 本机登记卡试用

**在这台 Mac 上打开 [测试卡首页](http://127.0.0.1:5173/p/SHARED-LOCAL) 或 [购物清单](http://127.0.0.1:5173/p/SHARED-LOCAL/shopping)。** 卡号为 `SHARED-LOCAL`，归属本地测试品牌 1 的 DTC 渠道。消费者可直接以访客身份操作。验收结束时，清单里保留原有的 Note paper，以及这次实际添加再改名得到的 Cold Brew。

## 品牌怎样看结果

在[本地品牌登录页](http://127.0.0.1:4180/login)使用[本机专用测试账号文件](/private/tmp/hommio-hi-pg17.ZlBOiyin/stack-runtime/manual-card/test-brand-login.json)里的邮箱和密码登录。账号仅属于本地 Auth，文件只允许当前 Mac 用户读取。打开 [Banner 受众页](http://127.0.0.1:4180/brand/magnets/campaigns/new?step=audience)，点击 **Add Filter**，选择购物清单兴趣，再勾选 **List item · cold brew**。页面的 **Matched magnets** 显示当前有该待购物品的卡数。查看过程中无需发布 Banner。

你可以在消费者清单里把 Cold Brew 勾为已购，再回到品牌受众页查看人数是否由 1 变为 0。取消已购后可再看到 1。清单保存后可以立即重新打开核对。品牌受众人数来自快照，原有作业每 15 秒检查一次，对最近 30 分钟有读取请求、且快照已超过 2 分钟的范围轮流刷新。重开受众页并重新选中该条件即可读取新快照。

## 浏览器请求与入库证据

|实际动作|浏览器提交 ID|隔离数据库读回|
|---|---|---|
|打开卡首页|`40a551a6-26e5-44d5-ad6a-074812267cfd`|`public.hommio_event.id` 与请求完全相同。事件为 open_card，SN 为 SHARED-LOCAL，品牌 1，渠道 dtc，HTTP 200。|
|新增 Vanilla trial|`2796ae29-d684-449b-a603-45bbcdca7e60`|`public.hommio_list_operation.operation_id` 与批次提交号一致，数据库生成的子操作 ID 为 `7d5b6821-36d4-43e5-be45-7bd08af4bbe8`。清单条目修订为 1，HTTP 200。|
|把同一条改成 Cold Brew|`d84dd664-8df9-4822-ac8c-ffbb6b95be4e`|子操作 ID 为 `296d1fa2-3147-4966-9e6f-e56993b582d6`。前后条目 ID 同为 `47afe2fd-2cdb-40de-b344-9550b6d06f75`；`public.hommio_list_item` 保存 Cold Brew、purchased=false、revision=2，HTTP 200。|
|品牌登录后读回|快照 3 → 5|原有刷新函数生成两个观察时点的受众快照，实际受众页读到 0 → 1 张卡。该读数按卡汇总，无法在现有品牌页面逐条反查事件 ID。|

操作对账使用消费者实际提交的事件号、批次号、条目号。子操作号由 PostgreSQL 生成，通过同一卡、同条目、动作及事务时间对应，两个子操作分别核验了标签。验收还通过消费者接口再次读到同条目。浏览器验证经过 5173 的实际代理和 4180 的正式应用处理器，品牌登录由本地 GoTrue 验证。[逐笔记录](manual-card-result.json) · [浏览器与 SQL 核对程序](manual-card-check.mjs)

本机定时作业随后自然生成快照 6。新登录的品牌浏览器读到该快照的命中卡数仍为 1；验收浏览器关闭后，两个端口均以 HTTP 200 读回 Cold Brew 的同一个条目 ID 与修订 2。[定时刷新与保留环境复核](manual-card-retained.json)

## 保留的环境与范围

- 消费者 Vite 监听 127.0.0.1:5173，代理到 Brand Hub 127.0.0.1:4180。两个主仓的开发服务均通过 npm run dev 启动，使用只允许本机回环出站网络的进程配置。Brand Hub 跳过日常托管环境配置文件。独立 Supabase 项目为 h02t-handson，位于 Colima h02t，网关 127.0.0.1:58531，数据库 127.0.0.1:58532。
- 本机试卡使用当前隔离结构和合成业务数据。原有表记录开卡、清单批次、子操作和受众快照。本次 `hi.list_delta` 为 0，新的 Intelligence 采集待 P0-A 接入。Phase 0 的旧库权限与结构等效签核仍单独跟踪。
- 首次检查开卡时，浏览器工具等待后台 keepalive 请求的响应正文未结束，但测试库已收到事件。最终使用浏览器的 HTTP 状态和实际事件 ID 直接核对数据库。品牌页面两次测量之间使用新的本地登录会话，保留已提交的清单。当前环境供本机浏览器使用，重启电脑后的自动拉起未验。
- 品牌后台日志另有 Banner AI 队列不可用的提示，本轮使用的清单与受众页均已通过读回。生成 AI 素材未纳入试卡验收。

## 负责人试卡后的首次对账

12 月 17 日北京时间 18:59:30.978 至 19:04:30.212，以验收结束为起点，只读查询本机 h02t-handson 中 SHARED-LOCAL 的记录。两条开卡、16 条 Quikr 查询、两个清单批次和一次社区收藏共对应 21 项已持久化动作。两个批次各有一个子操作。Quikr 15 次返回无候选，1 次命中商品入口；这段时间没有结果打开事件。清单中的 Cold Brew 从修订 2 变为 3 并标为已购；新增「风味」处于待购。社区已保存 Vanilla notes。19:05:14 自动生成的品牌快照 9 显示冷萃命中卡数为 0。[逐条事件与操作 ID](handson-1904-readback.json)

网关同一时段有 16 次事件插入返回 201，以及 2 个开卡 RPC、2 个清单写入 RPC 和 1 个收藏 RPC 成功。钱包、食谱、社区等接口也有读取，刷新和预取都会触发读取。Quikr 的业务事件保存查询文本、匹配状态和候选 ID，未提供输入方式、原音或完整回答的回放依据。hi.receipt 与 hi.fact 中该品牌本时段均为 0，卡的 hi.list_delta 也为 0。此对账只能证明上述落库动作，不足以枚举所有页面点击。
