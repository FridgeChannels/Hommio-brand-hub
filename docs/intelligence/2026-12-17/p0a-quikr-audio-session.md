# H06b · Quikr 原音与文字的会话归属

本地 5173、4180 与隔离 Supabase，使用登记工程卡和 Chrome 的合成音源。首先正式提交明确再购，再在同一段对话中点击 Speak 并提交录音。消费者收到录音已保存、可键入问题的提示。品牌查同一张卡读到一段会话、两轮、当前需求未知；品牌 API 标明最近已确认输入为 audio，转写 unavailable。语音没有继承前一轮再购，没有被记为另一个人或一笔订单。[真实操作、原件字节及品牌数据](p0a-quikr-audio-session.json)

|步骤|数据与依据|
|---|---|
|收件|卡仍是事实主体。浏览器仅在本机原件留档模式正式发送录音时携带当前页面的会话凭证，最多等待 250 ms。服务端验证卡账号上下文；仅同店有分析依据的首次收件记录会话及分析用途。会话依据不可用时，已有的独立原音留档仍可运行。|
|写入|一条 `hi.receipt`、`hi.receipt_use` 两项用途、一条 `hi.utterance_source` 和私有 Storage 字节。录音预留为 pending，品牌确认轮数不增加。文件下载校验大小和摘要后，确认具体对象版本，写入一笔 `quikr_voice_submitted`，ID 为原收据 ID。|
|重复、关闭及换设备|同一会话、轮次和字节重投得到原收据；已关联会话的录音不能由另一设备或缺少凭证的重投接管。先前仅留档的录音不因新授权补认会话。关闭的会话不接收新分析，原音按独立用途处理。|
|品牌读回|现有 Card evidence 页面显示真实两轮及当前需求未知。API 额外返回 `lastConfirmedInput` 和 `transcriptionState`，旧事件缺该字段保留空。未确认的录音不会计作已提交。品牌读回不含录音、会话凭证或录音路径。|
|范围|已验证留档开启的录音路径。系统收集到真实编码音频，并核对同一事件和文件版本。声源为工程测试音，未调用外部语音模型。浏览器原生语音识别、经授权的有效转写、问卷与清单自由输入、录音二进制灾难恢复另验。|

先复现数据库没有可关联录音的入口、页面发出录音缺会话，以及 pending 被品牌提前计数。随后修正接口和读取条件，已按原件、会话、换设备、重复提交及旧收据边界运行回归。[事务用例](p0a-quikr-audio-session-check.sql) · [真实浏览器复验](p0a-quikr-audio-session-browser.cjs)

[录音收件](p0a-quikr-audio-session.sql)依赖[原件基础](p0a-quikr-original.sql)与既有文字会话和来源授权函数。[品牌读回](p0a-quikr-session-read.sql)只确认具有对应业务事件的原音。验收只在本机进行；未发布。

## 性能和恢复

首次复验中 5 种窗口有 3 种冷开超过 1 秒；带时间线的复验发现，要到 DOM 就绪后才请求证据。已复用 Brand Hub 的首屏预取，仅对本机开放的、已登录的 DTC 品牌卡证据页和当前卡的 Quikr 查询生效。修正后同一字段“五个窗口均显示两轮”在冷开 592–917 ms、提交查卡后 120–266 ms 内实际可见。每次冷开只有一次本卡证据请求，开始于导航后 36–67 ms。[首次未达标](p0a-quikr-audio-session-paint-first.json) · [修正前时间线](p0a-quikr-audio-session-paint-before-prefetch.json) · [修正后实测](p0a-quikr-audio-session-paint.json)

原件回归确认文本、摘要、时效、角色、撤权、冲突和待确认音频。最新原音的会话 ID、音频摘要、字节数、对象版本、两项用途、确认事件及未转写状态从本机空库恢复后比对相等，重新运行会话回归通过。该恢复演练只恢复结构与元数据。真实浏览器验收已验证了原 Storage 的 9,703 字节，单独恢复 Storage 文件字节仍待验。[恢复范围与结果](p0a-quikr-audio-session-restore.json)

2026-12-19 H09 最终复验：语音 4 项、页面加载 14 项、工作区入口 57 项共 75 项通过。两仓类型检查通过。修复两处工作区识别演示标志时对精简 DOM 的兼容性。 品牌仓运行 `npm test -- --run tests/consumer/quikr-voice.test.ts tests/dashboard/page-loading.test.ts tests/dashboard/brand-workspace-entry.test.ts` 与 `npm run typecheck`，消费者仓运行 `./node_modules/.bin/tsc --noEmit`。
