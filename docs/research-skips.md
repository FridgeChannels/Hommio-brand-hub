# 今晚不开发项（调研结论）

说明为何以下能力今夜不写代码，以及明日如何接上。规格见 `docs/this-version.md` 可执行性表与 `docs/development-list.md` 闸门项。

## 1. 真实工厂装箱清单

**已查：** `docs/this-version.md` 可执行性表；`supabase/migrations` 与 `src/repositories`（有 `reorder` 批次/发货，无「箱子」实体表）；`magnet_brand_param` / 测试中广泛使用的 `magnet_sn`。

**结论：** 仓库里只有卡级 SN，没有订单→箱子编号→箱内 SN 的权威数据或导入文件。样例装箱不能冒充工厂结果。

**因此今晚不写：** 不导入工厂清单。表关系在 `supabase/migrations/20261130200000_hommio_order_box_card.sql`：订单 → 箱子 → SN。接口仍读样例内存，迁移还没执行到数据库。

**明天怎么接：** 收到一份可校验的装箱清单（字段：订单号、箱子编号、SN 列表）后，补表或导入脚本，把可执行性表第一行改为通过，再写真实数据路径的测试与实现。

## 2. Toki 深度集成

**已查：** [Toki 公开文档](https://www.buildwithtoki.com/docs)（商户侧 API Key + Manage API / Webhook 描述，无第三方 OAuth 流程）；`docs/development-list.md` F09/F10/F13；代码中仅有 Shopify/Klaviyo OAuth，无 Toki 模块。

**结论：** 深度集成需向 Toki 索取 Manage API 能力与密钥；公开文档未提供 Hommio 侧 OAuth、等级徽章图片字段，也无把 Hommio 动作写入 Toki 的对接说明。F10 今晚只需登录 + 跳转会员页。

**因此今晚不写：** 不做徽章渲染、不回传积分/动作到 Toki、不在设置页展示「已连接 Toki」。

**明天怎么接：** 拿到 API Key、确认的 GraphQL 能力与事件方向后，单独立项过 F09/F10 闸门；先测读会员/积分，再定是否写回传。

## 3. 官方社区授权

**已查：** `docs/this-version.md` 官方社区行；全仓 OAuth/密钥配置（`src/api/*oauth*` 仅 Shopify/Klaviyo）；无 Instagram 或同类官方拉取实现。

**结论：** 无品牌官方账号凭证，无法合法、可复现地调平台 API；七字段展示仍可用手工样例验收。

**因此今晚不写：** 不接 Instagram/其他官方抓取、不存长期平台令牌。

**明天怎么接：** 品牌提供账号与开发者应用凭证后，把七字段映射到各平台响应，更新可执行性表后再写同步与刷新逻辑。

## 4. Recharge

**已查：** `docs/development-list.md` F13（Toki、Recharge 均为「未连接」闸门）；全仓无 Recharge SDK、路由或环境变量。

**结论：** 清单只要求设置页能体现「未连接」，没有订阅创建/取消等可证行为，也没有 API 令牌。

**因此今晚不写：** 不做 OAuth、订阅 webhook 或任何假装已连上的 UI。

**明天怎么接：** 拿到 Recharge API 凭证与品牌要证明的订阅用例后，在 F13 下增测试，再实现连接与断开。

## 5. Quikr 的外部模型

**已查：** `docs/this-version.md` Quikr 行；F11 目标（候选仅来自页面库、用户点选才进入）；仓库无 HF/便宜模型密钥、无推理服务配置、无意图→页面的评测集。

**结论：** 不能声称已接 HuggingFace 或外部便宜模型。产品行为由主代理用可替换匹配器实现；本调研只记录模型适配器缺席原因。

**因此今晚不写：** 不实现外部模型适配器、不在文档或代码里写「已接入某模型」。

**明天怎么接：** 准备密钥（或自建端点）、部署环境与标注样本；跑通 F11 三条测试后，把可执行性表 Quikr 行改为通过，再挂接真实匹配器替换占位实现。