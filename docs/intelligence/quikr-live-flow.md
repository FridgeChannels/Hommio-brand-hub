# Quikr 从说话到显示结果

## 2026-12-22 · 当前代码流程与技术

本节按本机 Brand Hub `3a80860`、消费者 `66d69af` 及当前工作区源码核对普通登记卡的 Quikr，包含 2026-12-22 尚未部署的 F10 具体动作优先级修复。以下为本机流程，包含可选模型调用。未核实这些版本与每家线上店的实际部署一致性。历史线上发布与实测记录保留在下文。

### 1. 输入和语音识别

```mermaid
flowchart TD
  A["打开 Quikr<br/>React、TypeScript、React Router"] --> B["GET 卡接口 /quikr?view=menu<br/>SN、渠道、快捷项"]
  B --> C{"输入方式"}
  C -->|"键盘或按钮"| H["提交文字及可选明确动作"]
  C -->|"语音"| D{"原音留档获准？<br/>GET /quikr?view=original"}
  D -->|否| E["Web Speech API<br/>SpeechRecognition / webkitSpeechRecognition，en-US"]
  D -->|是| F["getUserMedia + MediaRecorder + Web Audio<br/>录音、音量检测、浏览器识别并行"]
  F --> G["POST /quikr?view=voice<br/>Supabase 私有 Storage 确认原音"]
  G --> I["取可用最终转写<br/>普通路径浏览器识别，本机工程卡 Whisper base"]
  E --> J{"有最终文字？"}
  I --> J
  J -->|否| K["结束、重试或提示打字"]
  J -->|是| H
  H --> L{"英文判断<br/>isEnglishRequest"}
  L -->|未通过| M["提示使用英文"]
  L -->|通过| N["进入 submitTurn<br/>去空格，最多 500 字符"]
  H -.按用途获准的异步收件.-> Q["原话、会话、轮次<br/>Intelligence 见第 4 节"]
```

普通语音只有最终识别才执行，临时字幕与中断均有独立处置。原件留档的本机 ASR 使用 Python、FFmpeg、PyTorch 和 OpenAI Whisper `base`，由工程卡配置限制。另有 Brand Hub 未携归档轮次的 OpenRouter `openai/whisper-large-v3` 转写接口；当前普通消费者语音入口使用 Web Speech API。当前回答以视觉显示，语音模式在仍可继续时自动监听下一轮。

### 2. 消费者端主路由

```mermaid
flowchart TD
  A["submitTurn"] --> B["恢复上下文<br/>来源页、近期问题、选择编号、前次商品<br/>React state / sessionStorage"]
  B --> AA{"文字、最终语音或重试？"}
  AA -->|是| AB["POST 卡接口 /quikr?view=actions<br/>同品牌渠道有效关键词和精确标题<br/>确定性匹配，无模型"]
  AB -->|命中| AC["显示具体品牌动作<br/>等待用户选择，记录搜索 ID"]
  AC --> Y
  AB -->|未命中| C
  AA -->|明确按钮或预览| C
  C{"DTC 且涉及券或会员？<br/>正则、意图页、快捷项"}
  C -->|是| D["读实时会员、券包、商品券<br/>useLiveRewards / 卡业务 API"]
  D -->|已有回复或读取失败| Z["显示结果、说明或重试"]
  D -->|继续| E
  C -->|否| E{"本地能确定的请求？<br/>产品编号、命名、浏览、推荐规则"}
  E -->|明确快捷或预览| F["fallback / 明确选项"]
  E -->|编号、指定商品、推荐| G["navigation / recommendProducts / guide"]
  E -->|其他| H{"understandRequest<br/>正则、英文与隐私门槛、快速读取规则"}
  H -->|直接处理| I["本地意图或澄清"]
  H -->|需要分类| J["POST /api/consumer/quikr/intent<br/>Node.js + OpenRouter<br/>openai/gpt-oss-20b"]
  J --> K["严格 JSON Schema<br/>page、term、mode；前端白名单核验"]
  J -->|不可用或无有效结果| I
  F --> R
  G --> R
  I --> R
  K --> R{"按分类补读券包？"}
  R -->|会员答复| Z
  R -->|其他| S["执行商品处理、页面计划或已知结果选择<br/>shopperAnswer / useAnswerPlan / 本地规则"]
  S --> T{"按已有结果和意图类型分支"}
  T -->|功能简介、商品券、评论、食谱或前次选择| Z
  T -->|商品答复或导航计划| Z
  T -->|none / clarify| Z
  T -->|service| U["shortcutAnswer<br/>GET 卡接口 /quikr<br/>返回固定服务标签及 URL"]
  T -->|fallback 命中固定快捷| U
  T -->|fallback 多个快捷| Z
  T -->|其余请求| W["POST 卡接口 /quikr<br/>品牌指南检索，见第 3 节"]
  U --> Z
  W --> Z
  Z --> Y["React 卡片 / 文字 / 链接<br/>修正受众依赖，保存可恢复会话"]
  Y --> X["用户选择或符合条件的明确导航<br/>内部页面、外站链接、跳转与到达记录"]
  Y -->|语音仍开启| V["自动继续监听"]
```

历史问题记录：`skip next delivery` 的冲突位于 `T → U`。意图服务将跳过周期配送归入 `subscription`；返回的 `service: subscription` 在消费者端先执行固定服务，具体品牌动作所在的 `T → W` 未被调用。2026-12-21 提交 `ee61c945` 引入该优先级。12 月 4 日品牌关键词优先的实卡验收为原行为。2026-12-22 本机修复将具体动作规则前置至 `AB`，命中直接到 `AC`，未命中才继续通用意图分类。

#### 商品及页面分支使用的技术

| 功能节点 | 实现与数据来源 |
| --- | --- |
| 明确导航、指代与编号 | `navigation.ts`、`answerPlan.ts`；TypeScript 正则和会话上下文，React Router |
| 可见商品 | 卡首页 API，DTC 可选目录接口 `operation: catalog`；本卡 SN、品牌、渠道与外链权限约束 |
| 商品查找及排序 | `catalogMatch.ts`、`shopperAnswer.ts`；名称、分词、词项加权、同义词、口味、规格和排除条件；已有问卷信号可调整排序 |
| 名称模糊匹配 | `operation: match_titles`；OpenRouter `gpt-oss-20b` 返回公开候选索引，客户端复核 |
| 商品描述回答 | 已发布商品详情与 DTC 店铺详情；本地字段提取，必要时 `operation: evidence` 由同模型选取证据索引 |
| 候选组合与展示 | 规则不能直接确定时，可用 `operation: compose`；发送最多 60 个公开候选，验证索引与字段，本地填入真实商品名、价格、规格及链接 |
| 页面和业务动作 | `useAnswerPlan` 及卡业务 API，处理购物清单、食谱、社区、活动、问卷、奖励、会员、商品详情等实际对象 |
| 模型接口控制 | `quikr-intent.mjs`、`quikr-openrouter.mjs`；Node.js、OpenRouter HTTPS、temperature 0、严格 JSON Schema；意图前端请求 7.5 秒，提供商总预算 6.5 秒，可用本地分支回退 |

### 3. Brand Hub 指南匹配

```mermaid
flowchart TD
  A["POST /api/consumer/cards/:sn/quikr<br/>Node.js / TypeScript"] --> B["按 SN 读取品牌、渠道及受众"]
  B --> C["并行读取 PostgreSQL / Supabase<br/>hommio_quikr_guide RPC、固定快捷、活动、券"]
  C --> D["生成 Markdown 目录及候选<br/>商品、券、Campaign、link、shortcut"]
  D --> E["当前卡可见性、有效性和地址过滤<br/>DTC UTM / Amazon Attribution"]
  E --> F{"私密输入或不支持的条件？<br/>正则"}
  F -->|命中| N["提示品牌站验证或无匹配"]
  F -->|通过| G["规则 1：标签、营养与数值<br/>明确字段、单位、比较符"]
  G -->|有结果或确定答复| Z
  G -->|继续| H["规则 2：自定义动作关键词<br/>phraseKey 精确匹配 link:ID"]
  H -->|命中| Z
  H -->|继续| I["规则 3：标题全等、数值保护、目录字段<br/>标准化、正则、结构化字段"]
  I -->|命中或澄清| Z
  I -->|继续| J["规则 4：固定服务、目录词项和活动<br/>词汇白名单、正则、词项匹配"]
  J -->|有结果| Z
  J -->|通用无匹配| K{"模型可用、候选存在<br/>输入符合模型门槛？"}
  K -->|否| N
  K -->|是| L["OpenRouter / gpt-oss-20b<br/>只分类 search、subscription、tracking、support、none"]
  L -->|search| M["保留原请求词项<br/>重跑产品 / Campaign 规则"]
  L -->|服务意图| O["查找对应 shortcut:ID<br/>只从当前候选取已配置链接"]
  L -->|拒答、失败或无有效输出| N
  M --> Z
  O --> Z
  N --> Z["返回 result / results / explanation<br/>服务端无自动跳转"]
  Z --> P["quikr_search 事件<br/>DTC result_ids / searchId，返回消费者端"]
```

自定义动作来自 `hommio_quikr_link` 的 `shortcut IS NULL` 行、`keywords[]`、标题和 URL。预设显示在 Brand Hub 配置页，实际可搜索须有当前品牌渠道的有效链接。`searchGuide` 中，`skip next delivery` 与 `Skip the next delivery` 的预设关键词按 `phraseKey` 规则匹配，无需模型。模型在无规则命中时分类，服务类输出只能取通用固定快捷。

前置动作请求 `?view=actions` 仅读取同品牌渠道自定义链接，排除不合规的 URL 和受保护输入，应用同一关键词标准化规则及精确标题，无商品目录、通用服务或模型调用。未命中不写搜索事件；命中沿现有搜索 ID 和后续点击验证接口归因。

### 4. Intelligence 独立采集与解释

```mermaid
flowchart TD
  A["同一轮输入、最终转写及前台处理结果<br/>turn UUID"] --> B{"获准的留档或分析用途？"}
  B -->|留档| C["原件 / 会话 RPC<br/>hi.receipt、hi.receipt_use、hi.utterance_source<br/>私有 Storage 原音"]
  B -->|分析| D["独立需求解释任务 hi.job<br/>按授权的文本或确认转写"]
  C -->|有分析用途| D
  D --> E["PostgreSQL PL/pgSQL<br/>hi.quikr_explicit_need_v2<br/>版本化正则、明确短语、商品标题核验"]
  E --> F["hi.run / hi.interpretation<br/>resolved、unknown、ambiguous、retracted"]
  A --> G["/observation 和 quikr_search / quikr_open<br/>实际处理、结果、点击与到达证据"]
  F --> H["Brand Hub 卡画像及需求证据"]
  G --> H
```

该分支不阻塞消费者回答。后台解释使用已限定的 PostgreSQL 规则，能判断明确再购、指导、指定找券和香草可用性等信号，其余保留未知。此解释与前台模型选择可以分别核对。模拟入口由独立访次控制；品牌预览走预览会话与品牌指南，profile preview 无模型密钥，component preview 依配置调用共用指南模型。两者的行为记录与正式消费者采集按各自合同处理。

排查证据为源码调用顺序、`ee61c945` 前后对照，以及本机受控样本。修复前 `subscription` 分类进入 service 通用入口，`guide` 分类进入品牌指南。品牌动作在候选中时匹配 Skip the next delivery 且模型调用为零；缺失动作时，模拟 subscription 模型输出可返回 Manage subscription。12 月 22 日本机修复后，九项订阅及自定义动作预查、负例、同词多候选与结果点击归因已通过后端专项。消费者 TypeScript 与现有 Quikr Node 检查通过，合并消费者端 886e0a8 后，本机 Chrome 的四项受控用例通过，覆盖九项订阅、自定义动作、未命中回退及语音取消。生产未发布。未变更采集权限。

关键源码路径：消费者 `src/features/quikr/CardQuikr.tsx`、`interpret.ts`、`useVoiceInput.ts`、`shopperAnswer.ts`、`server/quikr-intent.mjs`、`server/quikr-openrouter.mjs`；品牌后台 `src/api/consumer-cards.ts`、`card-quikr-shortcuts.ts`、`src/hommio/quikr-guide.ts`、`quikr-interpret.ts`、`supabase/intelligence/first-store/quikr.sql`。

---

## 以下为此前线上发布与实测记录

> **当前正式版本 · 2026-12-21 13:49:39 北京时间**
> 普通卡统一使用消费者前端 8ca0a32 和同一登记卡 API。本站 Quikr 模型按登记验证，Hommio DTC 新行为明细全店启用。旧版首卡限定仅作为发布历史。详见[实卡验收和数据期限](2026-12-21/registered-card-rollout.md)。

2026-12-21 · P0-A H06b · 消费者 main `80642da` · 按本次上线后的实际入口整理。除标为实测的部分，其余为代码路径。模型能调用、某次真的调用过、某条分析成功入库，需要分别取证。

## 一个问题的完整去向

小陈问 “Do you have anything vanilla?”。浏览器负责把发音转成文字，Quikr 负责决定去哪找，商店目录负责证明有哪些商品。一个人的一次提问可以说明他当下在找什么，仅凭这一句无法确定长期偏好。

```mermaid
flowchart TD
  A[打开卡片 Quikr] --> B[读本卡菜单、渠道、授权与会话]
  B --> C{怎么提问}
  C -->|键盘或明确的快捷入口| H
  C -->|麦克风| D{允许存原音吗}
  D -->|否| E[浏览器识别英文]
  D -->|是| F[录音与识别并行，核对存档与转写]
  E --> G{有最终文字吗}
  F --> G
  G -->|否| X[临时字幕不执行，结束或提示可用的替代方式]
  G -->|是| H[提交本轮，检查英文]
  H -->|未通过| Y[提示使用英文，不执行请求]
  H -->|通过| I[结合来源页、本轮文字和近期结果匹配]
  I -->|明确| J[本卡商品、功能、券包或服务]
  I -->|需要帮助且允许| K[意图分类或候选匹配]
  K --> L[核验允许的动作和真实候选]
  L --> J
  I -->|模型不可用或无明确匹配| M[本地规则或品牌指南]
  M --> N[显示商品、入口、澄清或无匹配]
  J --> N
  N --> O[选择后打开目标或按规则直接跳转]
  N -->|语音模式且仍在本页| E2[自动开启下一轮，沿用本次授权]
  E2 --> D
  H -.按授权独立收件.-> P[原件、会话和行为记录]
  N -.处理结果.-> P
  O -.有点击或到达证据才记.-> P
  P -.有分析依据才调度.-> Q[独立的意图分析及版本]
```

## 哪个入口在使用什么

| 核对项 | 普通登记卡 | 模拟入口 |
|---|---|---|
| 页面 | 各批次共用 CardQuikr-BB8knFsF.js | 独立传输与访次 |
| 浏览器语音 | 需要浏览器支持和麦克风许可 | 同样依赖浏览器 |
| 行为记录 | Hommio DTC 全店按登记和用途判断，新增卡首次使用自动适用。单条明细回看 365 天 | 使用提交的设备和模拟时间，保留真实执行时间 |
| 原件 | 另验授权，三张对照卡 view=original 和 view=voice 均为 false | 网关禁用原音和正式会话 |
| 公共意图模型 | 本站普通 Quikr 页面经过登记校验后共用服务，保留合计每分钟 30 次的请求上限 | 公共意图接口被拦截，可用本地规则和模拟品牌指南 |

B01 的五个品牌快捷入口实测为商品、券、订阅、订单跟踪和支持。All features 还可显示其他产品能力。菜单项存在不保证服务网址、账号权限、库存或优惠资格均具备。

## 1. 听见一句话

- 页面先读同卡 `/api/consumer/cards/{SN}/quikr?view=menu`。采集能力、原件许可、语音识别能力各自判断。开启采集不会自动开启原音，也不会令每句都消耗模型额度。
- 普通路径优先使用浏览器 Web Speech API 的 `SpeechRecognition`，兼容 `webkitSpeechRecognition`。美式英文 `en-US`，单次识别，允许临时字幕。浏览器可以使用云端识别，HOMMIO 没有强制离线处理。参见 [MDN SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)。
- 临时英文字幕仅供查看。收到非空且全部标为最终的结果才提交一次。等待收音最多 15 秒，开始后最多听 25 秒，停止说话后最多再等 4 秒取最终文字。第一次空听符合条件时重试一次。取消、只有临时英文字幕、答完后自动续听无输入，安静退出并保留已有回答。权限、网络或真的无法启动仍提示可执行的处理方法。
- 经单独授权的录音路径使用 `getUserMedia`、`MediaRecorder` 和音量检测，停顿约 1.1 秒结束，未检测到说话约 8 秒结束，最长约 20 秒。使用本轮 ID 将录音提交到同站卡片 `?view=voice`。确认存档后先取可用转写，必要时使用浏览器最终文字。缺少最终文字不执行动作。此路径未在本次首卡启用。
- 回复用文字和卡片显示，语音模式会自动重新监听。停止、切到打字、离开或隐藏页面会停止监听。它仍有上下文和自动续听，当前实现尚未强制每次给出结果就结束对话。

## 2. 听懂问题和挑选结果

1. 文字与最终转写共用搜索入口。新提问、快捷按钮、选择第几个结果、重试会带不同上下文。口述或手输的原件按独立授权处理，英文校验决定能否执行交互。非英文或混合输入只给语言提示，不交给前台意图模型。明确拒绝的语言输入也可能按独立许可存为原件。
2. 读取来源页、近期问题、当前主题、已有商品和编号。先尝试明确的命令、服务入口、商品名、通用推荐和序号选择。会籍和权益问题需要单独读会员或券包结果。检查失败、账号未连接、确实无券是不同结果。
3. 需补充判断时请求 `POST /api/consumer/quikr/intent`。试点通过 OpenRouter 使用 `openai/gpt-oss-20b`。分类最多携带当前 500 字符、话题、前次候选数、经筛选的上一问和最多三条其他近期问题。规则过滤疑似私密内容，不能据此保证识别全部个人信息。模型给出页面、关键词、展示方式等，客户端再验证允许的动作、编号和否定条件。模型不能自行生成购买链接。
4. 这个接口还有其他用途。按标题匹配 `match_titles` 和在候选商品中组织回答 `compose` 都可能消耗模型额度。`catalog` 是补查目录，当前试点进程未见扩展目录配置，基础商品取自本卡。一次请求可能有零次、一次或多次推理。模型拒绝、超时、限流或无可用结果时继续走可用规则，必要时提示未找到或重试。
5. 商品路径核对店铺、卡和渠道，使用实际标题、规格、可用链接、历史选项及可用问卷信号。处理口味、排除项、价格、规格、比较等问题。缺乏属性证据时不凭空推断。明确服务可直达，其他问题按需读同卡 `POST /quikr` 品牌指南，核对可用活动、商品和服务。品牌指南有独立的规则及可选模型分支，不能从公共意图服务的密钥推断它也启用了模型。
6. 页面显示可用入口、清单、解释、澄清、无匹配或失败。商品专属券单独重新检查。可恢复的回答按当前会话保存在浏览器。旧版把纯商品误标为定向结果，受众到期、切换前后台或刷新后可能显示重查。新版保留同卡纯目录，活动、个人权益、混合结果和未完成请求仍需按情况重查，切换身份清空。点击与真正到达分别核验。

## 3. 留下什么证据

| 发生的事 | 系统路径和记录 | 能证明什么 |
|---|---|---|
| 输入和前台返回 | `/observation`，`quikr_input`、`quikr_reply`，带轮次和可用的分支、处理器、意图细节。正式收件按许可使用 `hi.receipt`、`hi.receipt_use`、`hi.fact` | 页面处理了什么。常规事件不含完整原音或完整问答。本机调试的 `quikr_turn_*` 不能当作生产证据 |
| 真实走了品牌指南 | `public.hommio_event` 的 `quikr_search`，检查搜索 ID、结果及敏感字段遮蔽 | 有一条指南搜索。直接命中商品未必产生该事件 |
| 选了指南或关联结果 | `quikr_open`，按可用信息关联候选、搜索 ID 或来源，其他页面另看相应打开事件 | 点了什么。不能单凭点击认定到达、下单或付款 |
| 会话、原件与分析 | `?view=conversation` 管理会话，`?view=original` 校验原件或按会话收件，`?view=voice` 处理授权录音。按许可使用 `hi.utterance_source`、`hi.utterance_transcript`、`hi.job`、`hi.run`、`hi.interpretation` | 必须分开核验会话、留档、转写和分析成功。页面猜测的意图不等于已经完成独立分析 |
| 模拟访问 | 网关按访次校验，`sim_access.timeline` 和 `sim_access.consumer_event` 可按设备、卡、访次、模拟及执行时间核对 | 证明模拟行为。不能据此证明正式模型、原音或真实会员路径 |

## 发布与复验

- 消费者提交 `db2baf6` 和 `80642da`。两套各 63 个静态文件逐一比对。公网两套入口及关键文件共 9 项比对通过。原有服务及可回退版本保留。本次未改数据库、模型服务、原音许可或其他品牌默认站。
- 2026-12-21 北京时间约 13:10，内置浏览器在正式 B01 输入 “what do you have product?”。显示 Cherry Eclipse、Blueberry Horizon、Citrus Orbit、Mango Solstice 四个商品链接，刷新后四个仍可见，无重查提示。该次为发布测试，应从真实消费者研究样本剔除。未点击商品、付款或提交语音。
- 本次未核实单轮使用的模型、账单、写入记录或独立分析结果。Chrome 受控回调验证语音中断处置，不能代替真人麦克风验收。后续应按轮次分别核对识别结束原因、是否取得最终文本、前台处理分支、独立解释、首次可操作结果、用户选择及实际到达。缺少证据时标未知。

代码核对范围包括消费者仓库 `src/features/quikr/` 下的 `useVoiceInput.ts`、`VoiceRecording.tsx`、`useQuikrArchive.ts`、`CardQuikr.tsx`、`interpret.ts`、`shopperAnswer.ts`、`local-turn.ts` 和 `server/quikr-*.mjs`，品牌后台 `src/api/consumer-cards.ts`、`src/api/quikr-original.ts`、`src/api/intelligence-pilot.ts` 和线上模拟网关。意图服务入口脚本与消费者 main 的文件摘要不同，已按在运行的试点复核关键分支。本次只更新页面。

## 消费者能看到哪些提示

2026-12-21 北京时间 13:16:52，消费者 main `8ca0a32` 替代前一版页面。普通首卡的新文件为 `CardQuikr-BB8knFsF.js`，模拟版为 `CardQuikr-B2kcQM5z.js`。其他普通页面仍按原有范围发布。

**截图中的警告**来自开页时的留档资格检查，和当时问的商品或订阅无关。请求超时 4 秒、网络失败、非成功状态或响应无法解析都可以触发旧文案。旧状态会跨多轮常驻。服务明确返回 `enabled=false` 本身不会触发警告。截图和稍后的成功读取无法反推当时的具体失败原因。

| 场景 | 新行为 | 验证 |
|---|---|---|
| 资格检查未成功 | 不开启原音留档，保留普通语音与打字，不显示内部检查信息 | Chrome 模拟 503 和无效响应，提问仍返回订阅入口 |
| 原件提交未确认 | 保留原有同轮重试，结果继续展示，不把后台保存失败放进对话 | Chrome 两次请求失败，保留答复和录音告知 |
| 录音设备出现异常或网络服务失败 | 只提供重试和打字选项，不渲染原始异常，用户拒绝麦克风时提供权限指引 | Chrome 模拟设备、权限和网络失败。真实麦克风待验 |
| 实际录音、数据有时效限制、操作未成功 | 保留录音用途说明，继续核验定向内容，真实业务失败须说明可做什么 | 商品、券和受众的专项回归通过 |

**其他入口排查**是代码检查，尚未在生产逐项触发，未修改其行为。

- 账户和社区使用 `useCardData`，在 CardAccount 和 CardCommunity 可直接展示请求错误。卡入口 CardLayout 已有统一的加载失败提示。
- EarnSurveyPage、CampaignDelivery、TokiRedemptions 和部分优惠券游戏组件读取错误原文。业务上要区分需要登录、未提交、未确认到账，避免同一笔重复兑换。未发起第三方请求。
- ShoppingList 的编辑错误路径会读取异常消息，存在正常的并发冲突提醒，不能整段隐藏。另有四处提到浏览器存储的固定文案。ShoppingList 仅非登记卡分支使用，Survey 和 Member 属于独立体验路径，RecipeSheet 未找到现行调用点。不能将这四处算成线上首卡已经复现的故障。
- Quikr 保留品牌服务未配置、没有匹配商品、无法核验优惠、首次未听到语音、英文输入要求等与当前任务有关的提示。后续排查只记录必要的失败类型和时间，不用原话或音频充当诊断信息。

### 发布历史 · 已由 13:49:39 版本取代

> **当前正式版本 · 2026-12-21 13:30:45 北京时间**
> 所有普通卡 `/p/{SN}` 及子页面共用消费者 main `8ca0a32`。已撤销按 SN 选择页面及媒体的规则。下文有关首卡单独更新、其他普通卡旧版的描述仅为发布历史。模拟入口仍隔离访次和外部操作。后台权限与前端版本分开管理。
>
> 现场验证包括 B01 和两张 B03 的主页、Quikr 及菜单。三张卡都使用 `main-LMgyLGou.js` 和 `CardQuikr-BB8knFsF.js`。B01 和 B03-003E 在浏览器直达及站内切换均看到相同首页控件。实测 B03 普通后台未提供新版行为收件能力，原件查询返回菜单而非许可。不要据此推断其分析、录音或付费模型已启用。
