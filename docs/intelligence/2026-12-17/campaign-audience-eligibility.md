# H02-S · 小陈能否在 For You 看到这个 Campaign

**2026-12-17，设计定案。** 品牌把「香草新品」发布到 HOMMIO。以下讨论品牌选择“沿用来源 Campaign 的当前受众”时，怎样判断小陈能不能看到该活动。假设小陈的同店 Shopify 会话已经唯一关联到该品牌 Klaviyo 账号里的 Profile。第一次使用 HOMMIO 也可以判断，无需先为他建立长期偏好。

## 小陈的判定表

VIP 是本例唯一的纳入条件，或是本例唯一的排除条件。读“排除 VIP”一列时，假设小陈已经通过另一项纳入条件。素材、用途、排期和品牌发布均有效。

|本次对小陈和 VIP 的证据|怎样入库|仅纳入 VIP|排除 VIP|
|---|---|---|---|
|来源对这个人、这个群明确给出仍有效的非成员声明，且此来源能力已验证|封存批次，成员观察写 `explicit_nonmember / no` 并关联可复核的来源凭据|跳过活动|通过这一项排除检查，可参与展示排序|
|同步没有列出小陈，无法证明覆盖了他|保存实际查询范围和批次结果。已知本次要核小陈与 VIP 时，记或投影 `unresolved / unknown`；无个人目标的扫描只记批次|这次无法确认纳入，跳过|这次无法确认他在排除群之外，跳过|
|读取到第 2 页后中断，小陈没出现在已核实页面|批次封存为 `partial`，保存已成功页数与续读位置，完整水位不动。本次对小陈仍为 `unknown`|跳过|跳过|
|额外的确定情形：同人同群的完整核验返回空，范围、时点和完整性都有证明|写 `absent_in_scope / no`，保存本次空结果的证明；以后能区分是哪种证据给出了 no|跳过|可参与展示排序|
|分页后来中断，但已核实的一页**确实列出了小陈**|可以只对这一对写 `listed / yes`，批次仍是 partial。需有完整有效行、可追溯页证据、有效群版本和时间；已读页没有可靠凭据时仍按未知处理|可参与展示排序|跳过|

小陈看到的是其他已合格的活动，或原有品牌默认内容。后台保留本次跳过原因。未知期间的刷新不会凭空增加一次退群、活动曝光、点击或发券。

## 当前工程和来源证据

- 品牌主仓 main@24c98b6，消费者主仓 main@52c07af，本轮核对含工作区现状。现有服务通过唯一匹配的个人档案读其所属 Segment IDs，遍历所有页后才保存个人短期缓存。匹配不到人、身份有歧义或半途失败会返回 null；查到唯一的人且关系集合为空可以返回空数组。受众服务只在取得数组时传入 klaviyo_segment。消费者首页渲染服务器已经选好的 Banner。已有的品牌本地 Campaign 和这条旧缓存路径继续沿用原合同。[档案及分页](../../../src/klaviyo/segments-api.ts) · [保存缓存](../../../src/api/card-klaviyo.ts) · [现有受众参数](../../../src/api/card-audience.ts) · [消费者首页](../../../../HommioUserExperience/src/features/for-you/CardHome.tsx)
- 北京时间 14:36，只读核对目标库 fridgechannel 的品牌 826。登记 revision 为 2026-04-15，scopes 为 profiles:read、segments:read、accounts:read，目录同步状态 ready，公共成员缓存表存在，hi 尚未安装。复核查询如下。只读取配置和对象是否存在；没有查询个人名单。本机连通的其他 Klaviyo 工具及交接包 K-SQL 的可见关系，均不能证明这个品牌连接已经获得活动读取权。[交接包 K-SQL 对象映射](../2026-12-16/cdp/ksql-map.csv)

```sql
select clock_timestamp() as checked_at, k.customer_id, k.api_revision, k.scopes,
       k.segment_sync_status, to_regnamespace('hi') is not null as hi_installed,
       to_regclass('public.hommio_klaviyo_member_cache') is not null as cache_present
from public.customer_klaviyo_config k where k.customer_id=826;
```

- 该 revision 的按人关系端点列出成员关系。反向的按群关系端点支持用 profile_id 精确过滤，具备点查候选路径。两者的官方读取范围均为 profiles:read、segments:read。对一个已知人和一个群，点查返回空集合，仍是“有界查询内缺席”。须在对应连接验证过滤确实生效、空页是合法终页、时间可证明后，才可启用 confirmed_scope。当前 HOMMIO 生产读取路径没有逐人逐群的显式否定字段。群定义里的否定条件、404、空档案、未收到邮件均不能造一条 explicit_nonmember。[按人读 Segment IDs](https://developers.klaviyo.com/en/v2026-04-15/reference/get_segment_ids_for_profile) · [按群精确查 Profile ID](https://developers.klaviyo.com/en/v2026-04-15/reference/get_profile_ids_for_segment)
- 来源 Campaign 的受众在 audiences.included 和 audiences.excluded，读取 Campaign 需要 campaigns:read。若引用 List，成员读取还要核 lists:read。当前连接尚不能凭上述三项权限导入这个 Campaign 的纳入/排除配置。品牌在 Brand Hub 自行配置分群活动是现有的另一条可用路径。官方站内个性化指南中的已识别访客查询和服务端快照支持这种产品方向；渠道发送抑制、Smart Sending、是否真的收过某封邮件各有独立依据。[来源活动字段与权限](https://developers.klaviyo.com/en/v2026-04-15/reference/get_campaign) · [多组受众规则](https://help.klaviyo.com/hc/en-us/articles/115005227808) · [站内个性化指南](https://developers.klaviyo.com/en/docs/guide_to_integrating_an_onsite_personalization_platform)

## 入库与更新合同

|物理对象|本轮确定的写入和读取责任|
|---|---|
|hi.sync_batch|每次同步尝试按品牌、渠道、店铺、来源账号、stream、filter_digest 和 generation 取得独立批次。记录 mode、from_watermark、pages、cursor_ref、开始和结束时间。首个有效页之前失败为 failed，已有可核页但未正常结束为 partial，运行中为 running。以完整终页结束才可设 complete；仅当相同范围的连续覆盖也已证明，才能发布新的完整对账水位。一次单人点查不能推进全群覆盖水位。|
|hi.membership_batch|一批只封存一个查询方向和范围。按人查群用 person + target_identity_id，按群查人用 group + target_group_id，区分 Segment/List。精确过滤到小陈时，还须在 filter_digest 与不可变查询凭据中绑定目标 Profile。封存 coverage、consistency、absence_proven、source_as_of、validation_ref。partial/failed 一律 absence_proven=false。分页终止本身不足以证明整个分页期间是同一时点的全量快照。|
|hi.external_identity、hi.group_ref、hi.segment、hi.permission|已验证的个人映射、来源群长期键、群定义版本、该用途的依据必须同域且在有效期内。群改名沿用远端键，规则切换或上游正在计算时重新核验。找不到小陈本人或身份歧义，只记技术范围与缺口，不创造消费者或他的非成员记录。共享卡上换人，同一 SN 不继承上一位的成员身份。|
|hi.membership|每批、群、主体和用途至多一条。存 result、basis、batch_id、群版本、身份及许可、effective_at、observed_at、available_at、expires_at。依据详见判定表。同批重放按唯一键和不可变凭据复核；同键相反证据隔离对账，不以最后写入者覆盖。按群扫描只物化有证据的人或确需核验的已知配对，不给全品牌每一个没出现的人写 unknown 或 no。|
|hi.member_change|首次确认是 baseline。上一条与本条均确定、规则相同且变化可比时，yes→no 才能计一次 exit。未知时保留覆盖缺口；若需记录既有状态转未知，使用 uncertain。规则改版用 reclassified，晚到更正引用被取代修订；均不计自然退群。确切退出时间未知时只报告观察时间或区间。|
|hi.external_campaign_version、hi.external_campaign_audience_version、hi.campaign_group_ref|保留来源活动和完整受众版本，以及每一项纳入/排除的角色、序号、远端键和类型。读取时保留原数组的每个位置；每项只取该时点最新且唯一适用的解析修订。缺本地映射的排除项也保留在计算里，避免连接表时把它丢掉。品牌发布的站内动作另核本站版本、店铺、入口、素材、权益和有效期。|

**证明如何保存。** 复用 membership_batch.validation_ref 引用受控、不可变、可校验的批次凭据清单。清单绑定查询版本、来源账号、查询方向、过滤条件摘要、Profile/群键或可核对的范围、响应时点及页摘要。显式声明或单页肯定证据必须能从该批次按个人/群键定位到具体证据。点查证明只覆盖查的那一对；存 `absent_in_scope` 还要能核出目标属于证明范围。源端有效时点与本地收到响应的时间分列；没有契约依据时不能拿本机当前时间填写 source_as_of 或补造退出时点。批次凭据的存储、访问、留存与恢复随写入器一并验收；未能持久化可复核凭据的连接只开放相应的低覆盖读法。候选 SQL 的字段 CHECK 已限制 basis/result 组合，证据归属、范围内可比性、凭据可读性和清理期限由受控写入器复核。缺证明就降为未知。无需新增四张状态表或把全量响应复制到个人档案。[现有物理设计](candidate-profile-membership.sql)

**失败和补查。** 成功页计数、游标和必要的页证据在同一个可恢复检查点确认后才推进；不可持续保存页面时，从头重读。限流按 Retry-After 调度。已封存的半批保留，恢复使用同一过滤范围的新 generation；只有来源支持安全续读且能验证前页与新页连续一致时才可承接旧游标。不能确认一致性时重新基线或做单人点查。后台用严格相同的范围、代次和已发布前序水位串行推进；不让迟到旧任务覆盖较新结论。

**时效。** 若小陈昨天确认在 VIP，今天针对他的核验中断，新的相关缺口要进入当前读取。可按批次范围在读取时投影 unknown，品牌的“最后一次确认”可保留昨天的 yes 和时间。For You 只消费当前值。其他品牌、其他群和不覆盖小陈的增量作业不抹掉他的有效观察；后续同范围、可靠且仍有效的点查可单独恢复他的资格。页面只读本地已发布结果，过期或未知时展示其他合格内容，后台排队复核。旧个人缓存的五分钟时效不自动成为所有 Campaign 证据的有效期。[读取、历史与更正规则](profile-membership.md)

## For You 的服务判断

1. 确定当前请求的品牌、渠道、店铺、个人、来源账号和用途。核实活动受众的完整版本、是否仍可用以及本站发布条件。未获 campaigns:read、来源归档、映射失效或没有经过批准的本站素材时，跳过对应的外部活动。
2. 解析 current 引用时取当前适用的群规则版本，pinned 只取已批准的指定版本；冻结源活动和受众版本。受控适配器按此范围选取观察与相关缺口，再调用 member_current。在观察上保留真实群版本，不得将旧成员缓存重新标记为新版本。对每个来源引用取得同人、同账号、同群类型和适用规则版本的当前 yes / no / unknown。未解析、过期、权限缺失或本次相关缺口投影为 unknown。纳入列表至少一项 yes，排除列表每项都必须是 no。任何排除项为 yes 均跳过。其他纳入项未知不妨碍已确认的纳入；任何排除项未知都不能放行。
3. 来源明确给出的空排除列表表示无排除。缺少 excluded 字段、缺失受众版本、空纳入列表都不能解释为“所有人可见”。同一群同时纳入与排除时，已在群的人被排除。若品牌需要通用活动，走显式发布的本地通用受众。
4. 通过后进入原有 For You 排序、频控与入口限制。只返回合格且已发布的本地动作；未知或被排除的候选不产生本站曝光。实际可见才记曝光；转入另一个已合格 Campaign 或通用内容也应记其自己的来源。品牌侧可查看原因和证据时间，消费者首屏无需等待外部翻页。

## 验收标准与证据

|验收项|签收条件|
|---|---|
|A. 三类证据能区分|在同一测试人/群分别输入明确否定、普通缺席、分页中断。观察到判定表对应的 basis、result 和批次状态。另跑通过范围校验的点查空结果和已读页命中两项对照。404、401/403、限流、筛错人/群、群重算、未绑定均不得生成当前 no。|
|B. 重新同步不制造退出|截断第二页、重复第一页、游标失效、较晚旧任务、换账号或改查询过滤。冻结完整水位和会员观察后对比，须做到无错误水位推进、无伪退群、无重复自然变化。重跑成功后可追溯从未知恢复的批号。查不到身份和广域未命中均不批量生成个人记录。|
|C. 首页判定可重放|同一已发布活动，先以 VIP 单独纳入，再让其排除 VIP 且另一纳入项已命中，按表逐格核对。补两纳入两排除全部 81 种组合，以及缺失排除键、缺失关联、空数组、同群双重角色、同卡换人、跨账号/店铺、过期、最后确认仍为 no 等反例；被跳过的该活动曝光数为 0。|
|D. 商业可用性|H03b 用品牌授权的已知正、负样本核验同一 API revision 的单对过滤和正常分页；稳定快照或确认范围的时点证据不足就关闭缺席转 no。H02-T 验真实角色、幂等与断点恢复；P1-OPS/C01 验获准的真实 Campaign、站内发布/撤回、真卡首页字段与真实曝光。断开外部服务时仍正常展示其他内容。新读路径首开、页内切换分别实测非空业务字段 ≤1 秒。|

**本轮验证。** 两段候选 SELECT 在内存 PostgreSQL 引擎的只读事务运行，覆盖 22 个观察分类、10 个小陈入库结论到首页资格的组合、81 个多群组合及 33 个边界。既有 Klaviyo 分页/目录两组测试 11 项通过，来源和数据库调用使用测试替身；既有属性与成员读回 57 项离线检查通过。真实来源能否提供显式非成员声明、单对空结果的时点证明、真实入库与上线展示留待上表验证。[候选 SELECT](campaign-audience-read.sql) · [可复现离线检查](check-campaign-audience.mjs) · [项目 Roadmap](../ROADMAP.md)
