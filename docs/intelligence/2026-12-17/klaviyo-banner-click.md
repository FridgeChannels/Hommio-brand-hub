# H02-S · 小陈点了「香草新品」，怎样证明 Klaviyo 收到了这一笔

**2026-12-17，Phase 0 设计。** 三条证据各回答一个问题。HOMMIO 点击事实证明“小陈选中了这张 Banner 的目的地”；Klaviyo POST 返回的 202 证明“该请求已受理”；在同一品牌账号、小陈的 Profile 下读回匹配的远端事件，才能证明“已在档案中查到”。品牌停用回传或 Klaviyo 离线时，前两端的正常本站导航不等待外部请求。

## 一次点击写哪些表

|时点|动作与写入|小陈或品牌得到什么|
|---|---|---|
|小陈打开 For You|沿用已批准的 hi.content_publication、hi.object_revision 及当前成员/归档检查。服务器提供绑定会话、展示范围、发布 ID/版本、位置、目的地和有效期的可验证引用。hi.opportunity 或 P1 的选择记录可关联这次返回。单独观察到实际可见才记 banner_impression|返回或曝光本身都不会产生点击。|
|小陈点主图或“查看新品”|一次真实手势生成 action UUID；键盘激活同样处理，图片和按钮同次冒泡只用一个键。卡端只提交动作键和本站展示引用。服务端从当前真实会话解析店、渠道、卡/人和市场，核发布版本、仍可用的目的地、归档、期限与换人情况。接受的直接选择沿用字典 banner_destination_click；失效旧按钮可留带原因的尝试，不成为可回传点击。预览、机器人预取链接、轮播切页、请求重试、商品栏点击和后续 outbound_jump 各有自己的语义|这笔事实只说明选中了目的地。曝光缺凭据可为空；落地页加载、购买、下单等需独立事实。|
|本站持久化|同一事务用 hi.receipt 以 (租户、店、环境、来源种类、稳定动作键、固定原始修订) 收件一次；相同键/摘要返回同一收据，参数矛盾留冲突。hi.receipt_use 逐用途引用 hi.permission。hi.fact 每收据一条，写 event_name、动作/收据键、有效性、发生及接收时间、位置、本站原生对象版本、必要的展示依据。点击与发布的候选绑定为同域 publication_id 加展示范围：从服务端查验并固定，可随事实属性留证；现有 hi.fact 没有专门的发布 FK，P1 接入前须补同域约束或在受控事务中验证、拒绝不匹配的写入。市场关联回该来源店。若该手势已有公共业务行，使用 hi.receipt.business_event 关联 public.hommio_event，既有触发器不再重放一次。两次真实手势即使同秒仍是两条|事务确认才显示“本站已记录”。失败时不虚报记录成功；允许正常服务的导航可继续，同动作补收使用原键。没有本人归属时，仅按获准的卡/会话粒度保存。|
|可回传时入队|以真实点击收据、有效个人绑定/hi.external_identity、外发用途、目的字段版本及品牌开关计算资格。与收据一同提交本地待处理任务，或由持久扫描补齐已提交但未建任务的收据；用业务唯一键保证二者汇合到同一 hi.delivery。后台异步发送，分别记尝试、202 回执、回读证据|本地已记录、未授权、待发送是三种可区分状态。未绑定、同卡换人或共享动作证据不足时，不会发到猜出来的 Profile。|

**当前实际差额。** 品牌主仓 main@39ccbaa、消费者 main@52c07af，核对含本地修改。CardHome 的商品 Banner 和下方商品栏都可能产生只带 product_id 的 recommendation_click；活动型 Banner 在该回调没有 productId 时不产生这条记录。StoreLink 的外跳还可能产生 outbound_jump。recordCardEvent 每次调用创建新 UUID，previewTransport 会跳过。普通卡端 events 分支按白名单对 public.hommio_event 按 id 去重，部分卡另有既有处理分支。现状缺少此次点击的确切发布版本、手势跨回调复用和可靠的本人外发证明。历史通用点击不能批量回填为某一张 Banner 的点击。现有事件和奖励逻辑回归验收时单独计数。[消费者点击回调](../../../../HommioUserExperience/src/features/for-you/CardHome.tsx) · [客户端报点](../../../../HommioUserExperience/src/app/card-api.ts) · [链接行为](../../../../HommioUserExperience/src/features/store/StoreLink.tsx) · [服务端入口](../../../src/api/consumer-cards.ts) · [既定事件 43 与用途](../2026-12-16/cdp/event-use.csv) · [基础候选 SQL](candidate-foundation.sql)

## 什么条件下允许出站

1. **动作有效。** 本站 live 环境、第一方产生、已提交且有效的 banner_destination_click；发布版本、实际位置和对象可核。归档后才点的旧按钮不能出站。归档前已合法发生的事实保留；排队期间仍须检查此品牌的外发开关、用途和映射。品牌有权单独停传某活动。
2. **能证明这个人。** 点击当时同店有效会话绑定到小陈，目的 Klaviyo 账号里有唯一且可核的 Profile ID。发送时再次验证对应关系、身份历史及目的账号。解绑/合并/换人造成归属不明即暂停。不把后来绑定的人自动认领为过去手势的操作者。单纯成为来源 Campaign 的受众不构成个人外发依据。
3. **用途和权限齐备。** 品牌已批准该账号、该事件、字段白名单、是否触发自动化及有效期；此次原始动作及当前发送分别满足外发用途；hi.connection / hi.capability 已核 events:write 并且连接未撤销。events:read 独立用于查证，缺少它不会凭空变成发送失败。若点击关联的 receipt_use 为卡/会话主体，需另核获准本人归属与个人外发依据，不能把卡的许可复制给人。最近一次品牌 826 配置只登记 accounts:read、profiles:read、segments:read；这笔点击在该证据下只能留在 HOMMIO。[目标库配置回执](banner-publication-catalog.json)
4. **冻结请求。** 写入待发送的唯一键、目的账号/Profile、指标、API revision、原发生时间、事件引用与获准字段摘要；为同一逻辑投递保存可按字节恢复的受保护请求或不可变版本引用。发送前/每次重试再判用途、连接及目的映射。只接受本站入口产生的收据。GET 读回的 HOMMIO 标记仅用于核验/去回流，不产生新的本站点击、奖励或外发任务。

## Klaviyo 接口与最小报文

在品牌服务端以该店 OAuth 凭据调用 **POST https://a.klaviyo.com/api/events**。请求头为 Authorization: Bearer〈该店授权〉、revision: 2026-04-15、Content-Type 和 Accept 均为 application/vnd.api+json。以下为合成样例，Profile ID、发布引用和时间均为示意。本站事件类型映射为品牌固定的自定义指标 **HOMMIO Banner Clicked**。本切片首期建议采用**仅记录模式**，显式传 backfill=true，使该事件被记录且不触发 Klaviyo flows；业务时间仍取小陈实际点击时间。品牌将来批准实时营销触发须另启映射，并验证副作用，不能用模式切换重播同一次点击。[Create Event 字段、权限与去重](https://developers.klaviyo.com/en/v2026-04-15/reference/create_event)

```json
{
  "data": {
    "type": "event",
    "attributes": {
      "metric": { "data": { "type": "metric", "attributes": { "name": "HOMMIO Banner Clicked" } } },
      "profile": { "data": { "type": "profile", "id": "01KC00000000000000000000AB", "attributes": {} } },
      "time": "2026-12-17T07:02:03Z",
      "unique_id": "792636b1-f152-48a2-a4a2-bc3ef53abfa9",
      "backfill": true,
      "properties": {
        "hommio_event_ref": "792636b1-f152-48a2-a4a2-bc3ef53abfa9",
        "hommio_publication_ref": "c3ee2a83-d51f-4df7-92fa-048fef3726ae",
        "hommio_placement": "for_you_banner",
        "hommio_origin": "hommio"
      }
    }
  }
}
```

- profile.data.id 来自同店已核实映射。该 API 也能创建或更新档案，本映射仅传已存在的 ID 与空 attributes，不传邮箱、电话或画像属性，也不需要 profiles:write。首次真实接入还须验证该账号接受此 ID-only 形态。
- time 固定为原点击 UTC 时间，回读按来源支持的秒精度对比。unique_id 是这笔投递一次生成并持久保存的随机 UUID；hommio_event_ref 重复存同一值，供事件属性读回匹配。远端 data.id、attributes.uuid 和这个自定义引用分别保存，不预设三者相等。
- 公开给目的品牌的 publication_ref 固定指向此次「香草新品」发布版本，placement 为入口，origin 用来识别回流。品牌后台可用发布引用读回活动名称。SN、原始清单、Quikr 原话、排除名单、会话凭据、购买金额均不在这次点击的字段白名单中。

## 重试与并发

**两层幂等。** 本站按一次真实手势收件；出站按“本品牌/来源店 + 目的平台账号 + 首次点击收据 + 操作类型”唯一。凭据代次、工作进程、重试次数、映射升级及是否已获取远端收据均不参与生成新的业务键。已有 delivery 的账号、Profile、指标、事件时间、unique_id 和请求摘要不可变。Klaviyo 对相同 Profile、相同指标、相同 unique_id 只记录最先处理的事件；仅用时间去重会吞掉同秒的第二次真实点击。无法证明仍是同一 Profile/指标时不改键改人重试。[Create Event 的 unique_id 语义](https://developers.klaviyo.com/en/v2026-04-15/reference/create_event)

|投递结果|后台下一步|
|---|---|
|worker 领取任务|事务内以唯一键取得一条任务、租约及尝试号，再做外部 I/O。出站前记录“已开始尝试”；租约包含代次，回写用代次条件，迟到结果只能追加事实。撤销和停用拦截尚未发送的任务，已在途的请求转待对账。|
|超时、断连、5xx 或请求发出后进程崩溃|保留“结果未知”。有查证能力可先回读；未核实且仍获准时，租约结束按有限指数退避及抖动重发**同一份请求**。429 遵守 Retry-After；超预算进入人工核对，不换 ID。远端可能已经记入，所以不能把超时显示成“未发送”。|
|明确返回 HTTP 202|持久化 accepted_at、attempt_no、HTTP 状态与可得请求关联号。停止 POST，进入独立 GET 对账；延迟、查不到或没有读权限均不触发重新 POST。|
|明确格式/授权错误|不可重试的字段错误记拒绝；401/403 暂停相应连接能力并核实，纠正前零发送。若更早一次超时，同笔的后来拒绝不能抹去早先可能已入档的状态。|
|失联期间记录了，后来查到|保存独立 verified_at 与远端事件 ID。品牌可看到“档案已查到，未取得 202 回执”。迟到的 202、超时或空读不倒退已核验记录。两条不同远端事件 ID 对应同一引用，交人工核对，不计两次成功。|

## 怎样证明在“小陈的档案”里

1. 凭**同一目的账号**和获准的 events:read，后台调用 **GET /api/events**。按 profile_id 等于预期的小陈、datetime 为围绕原发生时刻的有界窗口分页，按 links.next 走到终页；窗口不按重试/受理时刻计算。例（编码前）：`and(equals(profile_id,"01KC00000000000000000000AB"),greater-or-equal(datetime,2026-12-17T07:02:00Z),less-than(datetime,2026-12-17T07:03:00Z))`。固定 revision 对 metric_id 过滤有自定义指标限制；核验使用个人和时间缩小范围，在返回的 relationships.metric.data.id 上核实，不依赖按任意自定义属性或 unique_id 的远端等值过滤。[Get Events 支持的过滤与返回关系](https://developers.klaviyo.com/en/v2026-04-15/reference/get_events)
2. 品牌映射保存已核实的该账号指标 ID 与指标名/来源集成；首事件之前可能还没有远端指标 ID。可在获准后从返回的关联/指标目录解析，单独读目录需 metrics:read。未能证明对应指标时保持待核，不因同名即通过。[Get Metrics](https://developers.klaviyo.com/en/v2026-04-15/reference/get_metrics)
3. 在可信账号响应里要求**同一 Profile ID、指标 ID、hommio_event_ref、发布引用、入口、本站来源、原发生时间**都相符，并取得远端 event data.id。本设计初期要求完成本次有界分页、相同远端 ID 跨页去重，恰好一条一致记录再记 verified_at。找到同引用但关键字段不一致或多个远端 ID 则记冲突，保存最少可复核凭据。迟迟读不到保留最后查证时间、范围、次数和原因；超出核验窗口显示“未能核验”。写入查证证据不回流为新点击。
4. Brand Hub 按点击列出**本站发生时间、外部受理时间、档案查证时间、状态/原因**；详情给授权运营显示目标账号、脱敏档案引用、发布版本、最近尝试和已核远端事件 ID。202 与查证分列计数，每列每条逻辑投递至多一次。可用状态含“本站已记录·未获准回传”“已排队”“发送结果未知”“已受理·待查证”“已受理·无查证权限”“档案已查到”“被拒绝”“证据冲突”。HTTP 202 可能没有事件 ID，不能用请求关联号冒充远端事件 ID；GET 匹配也不证明小陈收到任何 Klaviyo 邮件。[Klaviyo 响应状态语义](https://developers.klaviyo.com/en/docs/rate_limits_and_error_handling)

## 物理差额、验收责任与回退

历史候选 hi.delivery 已有 connection_id、permission_id、external_key、payload_digest、status、receipt_ref。原唯一键含 connection_id，重授权后可能为同一次点击再建任务；单个 status 和 receipt_ref 不能同时证明受理与查证。本轮定下表的物理合同，保留历史候选原文；尚未合入已核对的 55 张基表，也未安装任何 DDL。[历史投递候选](../2026-12-16/candidate-later.sql)

|对象|P1 实施前需落实的字段/约束|
|---|---|
|hi.destination_mapping（候选）|按品牌、店、平台账号、动作和版本定义映射；固定指标名/预期远端指标 ID、用途、字段白名单、API revision、backfill 模式、批准人和有效区间。更换账号须显式启用，历史投递不转投新账号。|
|hi.delivery（候选补强）|同域 receipt_id UUID、source_use_id UUID、person_id 与 external_identity_id UUID、mapping_version、platform/account_ref、external_key UUID、冻结请求引用与 SHA-256、lease_generation/lease_until/next_try_at。对稳定目的域与收据/操作建唯一键，对该目的域与 external_key 也唯一。connection_id 留作本次凭据证据，不是业务幂等的命名空间。accepted_at、verified_at、remote_event_id、last_verify_at、verify_state 分列；对目的域内已核 remote_event_id 防止被两笔点击认领。关联市场用原同店路由；真实角色按品牌店和用途限制访问。|
|投递尝试及查证凭据（delivery 的追加历史）|同域 delivery_id、attempt_no、操作 send/verify、起止、请求摘要、当次连接、租约代次、HTTP 状态、可得请求号、错误类、读取覆盖与证据摘要/受控引用。成功查证另绑账号、档案、指标与远端 event ID；敏感负载采用受控留存。使用既有审计若能保留该粒度即可，否则补从表。摘要自身不能恢复重试请求。|

|验收场景|通过条件|
|---|---|
|C01 / P0-A 采集|实卡主图、CTA、键盘、同秒两次故意操作、冒泡、重复提交、轮播、下方商品栏、预览、同卡换人和归档旧按钮逐一核对。一次可归属的有效选择恰好一条事实，另两个真动作保留为两条；无订单或虚构曝光。|
|H02-T 可靠性|隔离环境在本地提交与入队间、请求已到远端与回执落地间分别中断；双 worker 抢同一任务、过期租约、同账号重授权、Profile 合并或账号换店。核本地收据、业务唯一键、每次相同请求字节及外部去重键，旧目的和新目的都不能多发。|
|P1-SYNC / C04 真实源受理与查证（另行授权）|先验无写权限、停用、无用途时实际 POST 数为 0；获准后用同店受控身份/专用指标验证 ID-only 报文、202 空响应和 backfill 模式不触发 flows。模拟丢弃一次 202 后同键重试，目标档案最终查到一条；同秒另一次手势查到另一条。无 events:read、空页、断页、错人/账号/指标/发布、同键多条和受理前无响应但读回成功分别验 UI 两列证据。|
|关停与清理|停开关不影响本站正常导航和本地获准采集；停止新投递和无权读取，在途结果留未知/待核。保留受控审计；历史事件的外部清理依目的系统的实际能力另定，不把停传标成“已在 Klaviyo 删除”。|

**本轮限定证据。** 在主仓运行 `node docs/intelligence/2026-12-17/check-click-delivery.mjs`，53 项候选发送/查证/展示状态判定通过。合成目的端模拟丢回执后重试留 1 条，同秒第二次真实手势后共 2 条。固定版本官方说明及本地源码已核对；本轮没有对商户发送 POST 或读取个人档案。离线检查只用合成输入，执行候选 SELECT 和内存模拟的首次处理去重，不能代替真正的 Klaviyo 回执、并发或真实页面验收。[候选状态判定](click-delivery-read.sql) · [离线验收程序](check-click-delivery.mjs) · [项目 Roadmap](../ROADMAP.md)

**12 月 17 日接续。** P1 三表已整合为[独立候选 SQL](candidate-delivery.sql)，租约、停传、清理与两类证据见[投递事务验收单](delivery-lifecycle.md)。原文记录的是整合前状态。
