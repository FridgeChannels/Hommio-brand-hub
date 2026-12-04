# Community Discovery 采集方交接

## 品牌怎样操作

运营人员打开 **Resources → Community → Discovery**，选择平台并输入关键词、标签和账号。**Save settings** 保存当前品牌 DTC 的规则，重新打开时从库里回显。**Next** 在需要采集时保存当前输入并排队，完成后进入 **Content Library**。已有适用结果时，点 Next 直接进入。结果旁的 **Run again** 可用同一规则再次采集。内容入库后，可以在内容库按平台查看、打开详情与原始链接，**Consumer Preview** 和已登记的 DTC 磁贴读取同一批可见帖。平台勾选是品牌允许此次任务搜索的平台范围，平台访问授权由采集方单独核实。Hommio 根据书面授权开启 Community，邮件本身无需上传。

## Codex 定时采集

在 Codex 的定时任务中管理 **Hommio Community Discovery**。任务每 15 分钟最多领取一条。队列为空时结束本轮，跳过搜索。暂停期间品牌仍能提交待办，恢复后继续领取。Codex 直接访问共享 Supabase Data API，无需启用 Brand Hub 4180 或另外部署服务器定时任务。

Codex 从 macOS 钥匙串读取 Supabase 公开项目密钥和独立队列令牌。队列令牌只可用于 `hommio_worker_claim_community_discovery` 和 `hommio_worker_finish_community_discovery`，数据库仅保存令牌摘要。定时任务调用 Codex 自己的搜索能力，无需 Grok、OpenAI API 密钥或 Supabase 服务角色密钥。

### 直连和 QA 边界

领取通常只传 `p_secret`，单次验收可加 `p_target_run`，只领取对应待办。回传传 `p_secret`、`p_run`、`p_lease`、`p_failed` 和 `p_posts`。失败须提交空数组。成功结果使用规范化原帖的 `platform`、`source`、`source_url`、`title`、`body`、`author`、`posted_at` 和 `topics` 字段。直接回传不附图片或商品，以原帖链接展示。数据库复用当前任务租约、规则版本、品牌渠道隔离和去重。两个公开 RPC 都要求专用令牌，令牌不授予业务表的读写权限。

QA 读取测试品牌已经保存的规则，使用当次快照。缺少可访问来源时按现有失败规则记录，禁止为了让验收出现新增帖子临时开启原规则之外的平台。

## 独立的采集自动化

**Start Discovery** 只在 `hommio_community_discovery_run` 保存任务和规则快照，然后立即返回。独立程序通过下节的受保护接口领取和回传。Hommio 不启动采集进程。启用、暂停及恢复由运行该程序的外部调度器控制。

- **调度器模式**。每次调用 `npm run discovery:worker -- --once`，最多领取一个任务。队列为空时直接退出，不调用搜索。需要外部定时器或任务调度平台触发。
- **常驻模式**。在独立进程运行 `npm run discovery:worker -- --watch`，启动时及每轮结束后约 15 秒检查一次。停止进程后完成已领取的任务，不再领新任务。进程意外终止后由现有数据库租约恢复。暂停期间 Start Discovery 可以继续入队。
- **独立部署**。构建后可把 `dist/workers/community-discovery.js` 和它引用的 `dist/hommio/community-discovery.js` 按相对路径放到独立执行环境，在 Node.js 25 或更高版本运行 `node dist/workers/community-discovery.js --once` 或 `--watch`。程序不需要运行在 Brand Hub 主机。

在自动化执行环境的密钥管理设置 `HOMMIO_COMMUNITY_HUB_URL`（Brand Hub 的 HTTPS 根地址）、`HOMMIO_COMMUNITY_WORKER_TOKEN` 和 `OPENAI_API_KEY`。Brand Hub 仅需配置同一条 worker token 来验证交接请求。自动化无需 Supabase 服务密钥。启动搜索前可选用 `HOMMIO_COMMUNITY_SEARCH_MODEL` 指定支持网页搜索和结构化输出的推理模型，默认 `gpt-5-mini`。

程序依据每条任务的规则快照和领取时提供的提示词，按所选平台搜索，每个平台最多 8 条。只回传搜索工具实际打开且能核验作者、发布时间和内容的规范化原帖 URL。所有选中平台完成后才提交，平台访问受限则报告失败。真实搜索完成、没有合格内容时，提交空数组。需要额外许可的平台可用经授权的独立采集进程走同一接口。上线先核实 QA 品牌一条真实原帖从领取到内容库及登记卡的全程。

## 服务接口

三个动作都通过 `POST /api/internal/community/discovery`，使用 HTTPS、`Content-Type: application/json` 和 `Authorization: Bearer <HOMMIO_COMMUNITY_WORKER_TOKEN>`。在交接服务和 Hommio 后端分别配置同一条独立密钥。Brand Hub 的登录用户和消费者不会收到这条密钥、规则快照或提示词。

1. **领取**，提交 `{"action":"claim"}`。返回 `{"job":null}` 或包含 `id`、`customerId`、`channel`、`revision`、`criteria`、`promptVersion`、`prompt`、`lease`、`leaseUntil` 的任务。任务渠道目前固定为 `dtc`。把 `prompt` 用作采集指令，把 `criteria` 放在单独的 JSON 输入里。平台访问权限和商品映射须依据任务的 `customerId`、`channel` 由可信进程提供。
2. **提交**，原样带回领取的 `id`、`lease` 并提交结果。每次最多 50 条，正文最长 2,000 字符。标题、图片、关联商品均可为空。示例仅用于说明字段。

   ```json
   {
     "action": "complete",
     "id": "<领取的任务 ID>",
     "lease": "<领取的租约>",
     "posts": [{
       "platform": "YouTube",
       "url": "https://www.youtube.com/watch?v=ABCDEFGHIJK",
       "title": "A morning snack routine",
       "body": "A short factual excerpt from the original post.",
       "author": "@creator",
       "postedAt": "2026-12-02T08:00:00Z",
       "hashtags": ["#MorningRoutine"],
       "imageUrl": null,
       "productId": null
     }]
   }
   ```

3. **报告失败**，提交 `{"action":"fail","id":"<领取的任务 ID>","lease":"<领取的租约>"}`。品牌可从 Discovery 再次启动。租约为 15 分钟，过期后可领取原任务，最多领取三次。过期、被替代或已结束的凭证返回 409，停止对旧租约写入。400 表示请求或内容格式无效；修正后可在租约内回传。503 时短暂退避重试。回传成功返回状态及实际新增条数，重复原文不会再次新增。

验收时核对原始帖子真实可访问、平台和实际条件匹配、同一来源不同追踪参数被去重、回传后品牌与登记卡读取一致。Amazon 和其他品牌不得出现本次 DTC 的结果。多个账号按名单任一账号匹配。关键词或标签至少命中一项，同时填写账号时还要匹配作者。无可靠商品匹配时返回 `productId: null`，帖子仍可显示。

## 提示词维护和运营边界

版本 1 存在 [community-discovery.ts](../src/hommio/community-discovery.ts)。每次启动新采集时保存不可变的规则快照和提示词版本。如果修改采集指令，新增版本并保持旧模板可读，部署后只让新任务使用新版本。涉及回传格式或匹配口径时同步更新这里和合同测试。采集过程应保留每个平台的查找与拒绝原因、原始来源及任务 ID 供排障，敏感日志仅留在采集服务。

上线时先安装 Community 迁移并验证角色与访问权限，再部署 Brand Hub 和消费者端。配置独立采集进程及实际平台授权后，用 QA 品牌的真实磁贴验收。Brand Hub 负责品牌配置、同步状态及内容展示。指定采集进程负责调用授权平台、核实真实内容与回传。
