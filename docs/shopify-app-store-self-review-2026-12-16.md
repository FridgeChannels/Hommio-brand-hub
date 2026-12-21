# Hommio Brand Hub · Shopify 送审前自检

2026-12-16 · **建议先更新送审材料，再用开发店验证一次卸载重装。** 本次只核查，未改线上内容或提交审核。

## 自检结果

| 判断 | 数量 |
| --- | ---: |
| ✅ 预计通过 | 29 项 |
| ❌ 预计不通过 | 1 项 |
| ⚠️ 需要复核 | 1 项 |
| ⏭️ 跳过 | 10 组 |

按 Shopify AI Toolkit 的 `/shopify-app-store-review` 流程检查 31 条通用要求，并补查送审表单、线上页面和开发店实测记录。以上为本次判断，尤其是 1.1.4 纳入了实际表单证据。[Shopify 的 AI 自检](https://shopify.dev/docs/apps/launch/app-store-review/pass-app-review#run-an-ai-self-review-against-your-codebase)只覆盖部分可从代码检查的要求。Shopify 仍会独立审核应用、上架内容及其他要求。

## 先处理上次退回的问题

审核反馈 157968 提到安装后看到其他店的商品。[英文送审草稿](https://apps.shopify.com/services/partner-app-submissions/6fe8a9c1e5949704a8000fabc85b2d6e/en) 的测试账号及说明仍引导审核员登录预先绑定的演示工作区。该工作区现已撤销连接，实查为 0 件。沿用旧说明，审核员可能看不到自己刚添加的商品。

1. 在 **App testing information** 中移除旧演示账号和预绑定说明。新店从 Shopify 进入时无需另行提供 Hommio 登录凭据。将 [Reviewer test sequence](shopify-app-store-review.md#reviewer-test-sequence) 的英文步骤填入测试说明，保留首次 **Create workspace**、再次访问 **Open workspace**，并请审核员核对自己的域名、商品和改价结果。
2. [原演示视频](https://brandhub.hommio.ai/app-review/demo.mp4) 可访问，录制时间早于本次修复。本次未逐帧复核内容。若仍展示旧演示登录流程，送审前替换为新店安装、确认域名、同步和改价的录屏。

## ⚠️ 2.3.4 · 卸载重装后立即进行 OAuth 授权

**待确认的环节**　已验证首次安装和从 Shopify 再次打开。尚未在开发店真正卸载后重装。已有店铺会先收到 Shopify 授权回调，再在工作区确认后交换授权码并更新凭据。需要验证这段流程在原授权失效后仍能立即完成认证。

**代码证据**　[src/api/shopify-public-install.ts](../src/api/shopify-public-install.ts) 第 217–229、348–374 行处理已有绑定、校验店铺编号并替换凭据。首次同步仅在无原记录或原记录非 active 时触发。[送审配置](../shopify.app.hommio-review.toml) 中未见卸载事件订阅。若卸载后旧记录仍为 active，重装可能跳过首次同步。此项为待验证风险，尚未观察到重装失败。

**复验方法**　在专用开发店记录当前工作区、域名和商品价格，卸载后修改该商品，再从 Shopify 重装。确认首先进入 Shopify 授权流程，随后回到同一工作区，无需登录其他品牌账号。检查新价格能否同步、工作区是否重复、另一家店的数据是否保持原样。单独记录自动同步与手动刷新结果。

## ❌ 1.1.4 · 应用和上架信息应符合实际行为

**发现的差异**　送审草稿的 Introduction、App details 和第二条 Feature 仍强调只导入商家选中的商品。[线上隐私页](https://brandhub.hommio.ai/privacy) 也只说明保存选中的项目。实际首次连接即自动保存非草稿商品，之后定期刷新。商家可以手动更新选中商品，并选择导入哪些折扣。商家需要在安装前知道哪些数据会被保存。

**代码和实店证据**　[首次连接](../src/api/shopify-public-install.ts) 第 370–373 行启动同步，[商品保存](../src/api/admin-products.ts) 第 26–60 行过滤草稿并保存，[生产定时同步](../src/services/shopify-catalog-sync.service.ts) 负责后续刷新。新开发店 18 件商品中有 1 件草稿，首次连接即显示 17 件。仓库中 [Listing copy](shopify-app-store-review.md#listing-copy) 与 [隐私页源文件](shopify-review-assets/privacy.html) 第 23、27、31、34 行也需同步调整。

### 建议英文文案（尚未发布）

**App introduction**

Sync your store’s products with Hommio Brand Hub and import selected discounts.

**App details**

Connect your Shopify store to its own Hommio workspace. Brand Hub automatically syncs non-draft products when you first connect and refreshes the catalog periodically. You can also refresh selected products manually and choose which discount campaigns to import.

**Feature 2**

Automatically sync non-draft products and refresh selected items.

**Privacy policy · Data we store**

When you connect your store, we automatically save non-draft products in your Brand Hub workspace and refresh the catalog periodically. We save the discount campaigns you select for import.

**Privacy policy · Retention**

We keep connected-store information, synced product data and imported discounts for as long as needed to provide the integration and meet applicable obligations.

保留原有字段列表、只读权限、隐私请求和备份说明。将开头及用途段落中的商品处理描述同步改为 “sync products and import selected discounts”。

## 验证记录与边界

- 新开发店 Hommio Catalog QA 1216 使用送审应用，工作区 829。Cedar Mug 从 $16.12 改为 $18.16，手动同步后强刷及从 Shopify 再次打开均显示新价。原店 826 使用独立测试应用，10 件均与该店匹配。两个目录共 27 个商品编号，交集和来源域名错误均为 0。已撤销的 827 显示 0 件。该对照验证了现有两店的隔离，尚未覆盖两家新店同时使用同一个公开应用的组合。
- 公开应用仅请求 `read_products` 和 `read_discounts`。当前表单选用 Free，未发现针对该应用的收费逻辑。计费判断以实际免费为前提。如另有站外收费，需按 [Shopify 计费要求](https://shopify.dev/docs/apps/launch/billing) 重新核对。
- 线上 HTTPS 登录页、隐私页返回 200。未签名的安装请求和缺少安装凭据的确认请求返回 401。前次桌面实测侧栏进入商品页约 924 毫秒，直接打开 2.5 秒时仍未读到价格，未达到项目 1 秒目标。此项单独记录。
- 在项目根目录通过 Shopify CLI 读取当日自检要求。以下测试共 15 个文件、137 项通过，类型检查及差异格式检查通过。

```sh
shopify doc fetch --url https://shopify.dev/docs/apps/launch/app-store-review/app-store-ai-self-review-requirements --json
npm test -- tests/shopify tests/dashboard/admin-products-catalog.test.ts tests/dashboard/shopify-catalog.test.ts tests/dashboard/dtc-clean-workspace.test.ts tests/dashboard/shopify-daily-catalog.test.ts tests/dashboard/integration-status.test.ts
npm run typecheck
git diff --check
```

## ⏭️ 跳过的专项

| 组别 | 原因 |
| --- | --- |
| 5.1 Online store | 未发现主题应用扩展 |
| 5.2 Payment | 无支付扩展或支付网关写入权限 |
| 5.3 Payment facilitator | 按需检查，本次未指定 |
| 5.4 Purchase option | 无订阅或代扣授权相关权限 |
| 5.5 Product sourcing | 按需检查，本次未指定 |
| 5.6 Checkout customization | 无结账界面扩展 |
| 5.7 Sales channel | 未发现销售渠道配置 |
| 5.8 Post purchase | 未发现购后扩展 |
| 5.9 Mobile app builders | 按需检查，本次未指定 |
| 5.10 Donation | 按需检查，本次未指定 |

## Shopify 官方资料

[App Store 审核要求](https://shopify.dev/docs/apps/launch/shopify-app-store/app-store-requirements) · [应用最佳实践](https://shopify.dev/docs/apps/launch/shopify-app-store/best-practices) · [应用计费](https://shopify.dev/docs/apps/launch/billing) · [提交审核](https://shopify.dev/docs/apps/launch/app-store-review/submit-app-for-review)
