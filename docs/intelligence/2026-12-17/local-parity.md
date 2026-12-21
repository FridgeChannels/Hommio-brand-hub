# H02-T 本机隔离环境与 Supabase 一致性

**当前验收状态（12 月 17 日后续）**　同号多店、换人重绑、原业务三态、角色与恢复均已在本机实测。完整等效签核等待旧系统结构导出。以下早期记录保留其当时的验证范围。[本轮结果与剩余差额](exit-local-acceptance.md)

**2026-12-17 结果：数据库范围部分通过，完整 Supabase 等效验收未通过。** PostgreSQL 17.6 与 pgvector 0.8.0 已在本机独立实例运行。两批 55 张基表、P1 出站 3 张表、商品后置外键和两个 UTC 月分区已实际安装。专用实例走仅当前系统用户可访问的 Unix socket。现有线上连接、业务源码、Git 提交与生产表结构均未变动。

**后续 H02-T 验收**　购物冲突已在本机修复，通过逐项、批次及真实品牌页面验证。下表 REST 行保存首次演练的失败证据。[修复与逐步品牌读回](local-list-readback.md)

[40 项数据库实测](local-drill-result.json) · [REST 失败及前置观察](local-rest-result.json) · [逐表设计图谱](table-atlas.html) · [阶段总册](schema-handbook.md)

|核验对象|目标与本机证据|结论|
|---|---|---|
|版本与传输|目标 pg_catalog 只读返回 PostgreSQL 17.6、UTC；本机原生 17.6、UTC。官方 REL 17.6 发布包 SHA-256 经校验，本机独立数据目录与 socket，listen_addresses 为空|SQL 内核版本一致。操作系统、编译参数、locale、网络延迟和托管计算资源不同|
|扩展|本机与目标的 public.vector 0.8.0、extensions.pgcrypto 1.3、extensions.uuid-ossp 1.1、extensions.pg_stat_statements 1.11、pg_catalog.plpgsql 1.0 匹配。实际测了摘要、UUID、精确余弦及 HNSW top-1|本轮向量与函数用例通过。目标另有 pg_cron 1.6.4 与 supabase_vault 0.3.1，尚未在本机验证|
|身份与权限|根据目录为六个角色对齐 super、BYPASSRLS 和 inherit 位。经 authenticator 切换到 anon、authenticated、service_role，三者尝试直读 hi 均得到 42501。60 个私有关系都启用并强制 RLS|证明默认封闭；正式网关按人、店、用途的正向授权与多租户复用连接还需验证。本机 Auth FK 使用最小合成 auth.users；无真实登录/OAuth、托管 JWT 签发或密钥|
|旧结构覆盖|库目录读取了候选所依赖的公共表、FK 递归父表以及清单/旧维度，合计 20 表。重建列、默认值、键、索引、RLS 标志。旧清单函数取自主仓，函数体摘要与本轮线上目录一致|只恢复测试所需的权限与函数；未复制客户行、线上配置、完整触发器、奖励、所有 RPC 和全量 RLS 策略。166 项为审计范围，20 项为本次物理复建范围|
|升级与恢复|空基础执行后回滚，核无 hi，再实际安装。存量库装入旧商品、测试卡及清单项后升级。另建半安装库发现错误类型即停止。保存旧版备份、恢复到新临时库、再升级，同号重放仍为一笔。升级后备份另行恢复，商品与私有范围正确关联|40 项检查涵盖真实 DDL、错误 SQLSTATE、两连接锁超时/解锁、数据库恢复点和再升级。恢复点后的数据仍在原专用库，测试未把旧备份覆盖回原库；持续写入下的线上回退、完整旧业务及负载仍待验|
|消费者意图|合成访客跨月问香草。一个 receipt、一个用途、一个事实按接收时间进入 2027-01 分区、一条有时效的 interpretation。解释可用之前、有效窗口内、到期边界，分别读出 0、1、0。长期属性采用行数为 0|证明字段和时点能表达场景。解释载荷由 fixture 提供；没有运行模型判别正确率。原文/原音全链路、跨次形成长期属性及授权撤回待单验|
|REST 与 RPC|线上只读 OpenAPI 返回 14.5。本机同版 PostgREST 使用专用 socket、自签测试 JWT 和 1 个真实旧函数。匿名/登录访问拒绝、服务身份读回已有行、hi 私有域拒绝、同载荷 RPC 重放成功。变更载荷的冲突请求未在 4 秒内得到预期错误响应，数据库记录重复冲突|**首次 HTTP 验收失败，后续本机修复通过**。已停止测试 API。最后只读确认没有 PostgREST 数据库连接，旧清单流水仍是 2 条。保留失败记录，查清永久业务冲突与可重试事务错误的映射后再复测。线上没有执行该用例，不能据此宣称线上有相同故障|
|整套 Supabase|尝试拉取匹配托管 build 的 Supabase 镜像时，共用 Colima 虚拟机解包报 I/O 错误，随后其 shell 也返回 I/O 错误。未重启或清理正在被其他容器使用的虚拟机，改用独立原生内核及 API|目前只能签署上述实测项。Auth、Storage 原音恢复、Realtime、Edge Functions、网关、定时任务与 Vault，以及真实消费者双设备和页面耗时均待验证。修复或另行提供健康的隔离容器运行时后复测相关服务|

## 本机使用与重放

当前保留的数据库名、socket 路径与运行时间见 [local-drill-result.json](local-drill-result.json)。这是临时运行目录，系统清理临时文件后须重新建立。两个业务仓库的服务配置仍指向原环境。下列命令仅查测试库，库名同时校验专用数据目录和空 TCP 监听配置。

```sh
HI_TEST_ROOT=/private/tmp/hommio-hi-pg17.ZlBOiyin
"$HI_TEST_ROOT/binroot/bin/psql" -X -h "$HI_TEST_ROOT/socket" -p 55471 \
  -U supabase_admin -d h02t_stock_6fe750e70f \
  -c "select current_database(), current_setting('data_directory'), current_setting('listen_addresses');"
```

本机独立数据库可以继续用于字段和事务核对。本机已应用购物冲突修正，重测使用[本轮验收入口](local-list-readback.md)。DB 演练程序每次新建一组本机专用库，不接受远端主机；本次使用保留的 stock 库即可。[演练程序](local-database-drill.py) · [合成意图输入](local-intent-fixture.sql) · [20 表结构来源一](local-reference.json) · [清单维度值结构](local-shopping-reference.json) · [清单维度定义结构](local-dimension-reference.json)

原厂容器受阻后，本机使用校验过的 PostgreSQL 17.6 源码与 pgvector v0.8.0，独立编译可运行服务和扩展。测试 API 使用官方 macOS arm64 v14.5 制品，核对发布 SHA-256。Supabase 自托管栈还包含独立服务；匹配 Postgres 与 PostgREST 版本只能说明已验证的数据库及 API 行为。[PostgreSQL 发布包校验](https://ftp.postgresql.org/pub/source/v17.6/postgresql-17.6.tar.bz2.sha256) · [PostgREST 14.5 制品](https://github.com/PostgREST/postgrest/releases/tag/v14.5) · [Supabase 自托管组件](https://supabase.com/docs/guides/self-hosting/docker)
