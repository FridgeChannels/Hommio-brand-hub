# Community Discovery 采集方交接

## 品牌怎样操作

运营人员打开 **Resources → Community → Discovery**，选择平台并输入关键词、标签和账号。**Save settings** 保存当前品牌 DTC 的规则，重新打开时从库里回显。**Next** 在需要采集时保存当前输入并排队，完成后进入 **Content Library**。已有适用结果时，点 Next 直接进入。结果旁的 **Run again** 可用同一规则再次采集。内容入库后，可以在内容库按平台查看、打开详情与原始链接，**Consumer Preview** 和已登记的 DTC 磁贴读取同一批可见帖。平台勾选是品牌允许此次任务搜索的平台范围，平台访问授权由采集方单独核实。Hommio 根据书面授权开启 Community，邮件本身无需上传。

## 指定采集 AI 的任务

把本页交给指定的采集 AI 开发者。它需要实现一个常驻进程，接入已获准的公开内容来源。生产中由该进程保管平台凭证和交接密钥，模型只接收任务规则与允许访问的工具。采集进程可在无任务时每 15 秒重试，有活跃任务时在租期内完成回传。平台未授权、工具不可用或无法完成全任务时报告失败，真实搜完没有合格内容时提交空数组。可先用 QA 品牌完成合同测试再接平台连接。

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
