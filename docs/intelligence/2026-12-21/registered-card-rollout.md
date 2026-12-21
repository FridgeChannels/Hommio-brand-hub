# H06b · 普通登记卡统一服务与 Hommio 全店明细

2026-12-21 · P0-A · 设计已确认，开发完成，专项测试通过，正式环境已部署。以下时刻为北京时间。按用户确认，取代 12 月 20 日首卡七天试验及 12 月 21 日 13:30 仅统一前端的范围。原试验记录保留。

## 消费者会看到什么

普通入口 /p/{SN} 及其子页使用同一版页面和卡服务。登记卡可用 Quikr 找商品、优惠或服务。SN 用于查登记、所属品牌、渠道、清单和会话，不能证明是哪个人。登录、可领取的权益和品牌配置仍可使内容不同。浏览器麦克风识别、授权原件存储、向模型请求意图是三项不同能力。

| 链路 | 规则与线上证据 |
| --- | --- |
| 旧故障 | 同一个不计模型费的 POST 在 B01 成功，B03 两张都是 403。旧后端不识别 observation，返回 404；原件查询误返回菜单。 |
| 普通页面与卡 API | 13:44:44 更新 TapNext。静态页面沿用消费者 8ca0a32。普通卡全部走同一登记卡服务，保留 Shopify 回调、Banner 媒体、模拟和其他站点原路由。三张卡首页、菜单及权限检查成功。 |
| 意图 | 专用服务检查本站来源和 /p/{SN}/quikr，向可信本机卡服务查菜单，核对原卡和渠道。注册检查失败不会调用模型。所有卡合计每分钟 30 个有效请求，满额 429。原 403 卡 4D544 实际分类 HTTP 200，status=classified，page=wallet。直接在地址栏打开意图 URL 是 GET，预期 405。 |
| 普通行为 | 13:49:39 生效。Hommio，工作区 826，DTC，店铺 bmyvk3-td.myshopify.com，第 2 版店铺规则。3,000 张登记卡符合条件，核对时 3 张已有行为主体，2,997 张首次使用时建立，不会预造访问。未来新增登记卡遵循同一规则。其他品牌的明细权限不变。 |
| 采集与原件 | 三张普通卡 observation 200 且 enabled=true，原件与服务端录音查询均为 false。行为包含结构化结果，无新增原话、音频、个人识别、营销或外部回传许可。模拟访问不进入正式模型，未登记卡的普通查询 404。 |

## 实卡事件

浏览器打开普通卡，提交两条合成英文问题，未进行购买或领取。8 个不同事件 ID、3 次访问，均有浏览器和访问标识。通过 hi.p0a_readable_action 和 public.hommio_first_profile 按卡核对 8/8，未通过品牌登录页面逐项检查。每条 expires_at 与 occurred_at 相差 365 天。

| 时间 | 卡尾号 | 动作或结果 | 事件 ID |
| --- | --- | --- | --- |
| 13:50:07 | 4D544 | 打开 Quikr | 07f0afea-8991-413b-8eaa-70046e1f1f97 |
| 13:50:11 | 4D544 | 提交找券需求 | ba4cf7cf-61b7-4560-925d-78aa250736d6 |
| 13:50:13 | 4D544 | wallet，显示两张可解锁的券 | 86493e59-3117-4870-9847-c9eb66b59a7e |
| 13:50:21 | 989F6 | 打开 Quikr | 51ceba3f-8a7e-4cbe-8fdc-a847f9521729 |
| 13:50:22 | F97F5 | 打开 Quikr | ca39962f-0682-43a0-b74f-ef9fc725a452 |
| 13:50:31 | F97F5 | 提交待买物品管理需求 | e6e9053a-4e42-4e8c-a5f7-bb72d9e1cb5a |
| 13:50:32 | F97F5 | directory，出现可选页面，清单排第二 | 98d172ae-05b1-472d-9242-00adb14ec38d |
| 13:50:46 | F97F5 | 手动选择后到达 Shopping List | ac434e16-5842-4661-9d1a-cc5d63fda550 |

第二问未直接命中购物清单。浏览器看到了操作和目标页面，以上明细中只有目标页打开记录，不能据此推断所有点击都已独立采集。未逐一打开 3,000 张卡，也未做全店并发容量测试。

## 维护与回退

- 消费者仓库 server/quikr-intent-service.mjs、server/quikr-pilot.mjs。生产服务 hommio-quikr-intent-registered 监听本机 18372，QUIKR_CARD_API_ORIGIN 指向本机 18472，与正式卡 API 一致。更新卡服务须同步该值。旧单卡服务已停止并禁用自启。发布包摘要前缀 3338254c5bbf，复用已有凭据，浏览器无密钥。站点没有卡号匹配器。部署模板见 deploy/caddy/registered-cards.caddy。
- Supabase 20261221054905 registered_store_action_enrollment_and_expiry。仅更新收件函数、新增内部登记、过期清理函数和部分索引。按店激活脚本 supabase/intelligence/first-store/registered-store-actions.sql 在回滚演练后执行一次。首卡主体不变，既有 285 条记录保持原期限。新行为单条滚动 365 天，品牌立即受截止时间约束，每 15 分钟清理过期事实明细，保留关联收件凭证和用途审计记录。每日 02:15 UTC 检查当月和次月分区。权限检查确认 anon、authenticated 无执行权，只有服务端角色能通过收件 RPC 调用。两项计划已启用，正式年度到期尚未自然发生。
- 回退时只追加本店 registered_card / p0a 的新一版 off，保留既有事实及审计；关停会一并阻止现有画像的普通明细读取。若需回退接口，先启动旧服务并核验上游，比较 /etc/caddy/Caddyfile.before-registered-cards-1797831877628630756，仅恢复受影响的 TapNext 规则并重新验证，避免覆盖后续发布。恢复旧分流会复现 B03 问题。
- 复测命令为消费者仓库 node --test checks/quikr-*.test.mjs（104/104），品牌仓库 node tests/intelligence/registered-card-services.mjs https://tapnext.hommio.ai <登记卡一> <登记卡二>。本地隔离事务依次加载 supabase/intelligence/p0a-v1/observations.sql、tests/intelligence/store-actions.sql、tests/intelligence/store-actions-expiry.sql 后 rollback，验证同 ID 重试、拒绝、撤销、短时过期、幂等清理、关闭和跨环境隔离。使用实际 Caddy 解析模板，生产验证通过。未重跑完整录音上传套件。
