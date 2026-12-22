# Brand Hub 的 Microsoft 365 发信配置

邀请和密码找回共用 `HOMMIO Brand Hub <noreply@hommio.ai>`。本服务使用 Microsoft Graph 的应用身份在后台发信，不读取收件箱，不使用邮箱密码、SMTP AUTH 或交互式用户登录。GoDaddy 的邮箱显示名与应用授权分别管理。

## 1. 在 Microsoft Entra 注册应用

使用 hommio.ai 所在 Microsoft 365 租户的管理员账号进入 [Entra 管理中心](https://entra.microsoft.com/)。在“应用注册 → 新注册”新建专用的 `HOMMIO Brand Hub Mail`，仅选择当前组织目录，重定向 URI 留空。保存以下信息。

| 位置 | 需要的值 | 用途 |
|---|---|---|
| 应用注册 → 概述 | Directory (tenant) ID | 服务端租户 ID |
| 应用注册 → 概述 | Application (client) ID | 服务端客户端 ID 和 Exchange 注册 |
| 企业应用程序 → 同名应用 → 概述 | Object ID | Exchange 服务主体，对应企业应用对象 |
| 应用注册 → 证书和密码 → 客户端密码 → 新客户端密码 | Value | 服务端密钥，仅创建时显示一次 |

应用注册页也有一个 Object ID，Exchange 命令要用**企业应用程序**下的那个。仅在安全的密钥存储中保存 Value，记录到期时间并提前轮换。不要将其粘贴到聊天、文档或 Git。当前实现支持客户端密钥。微软建议生产环境优先采用证书，切换到证书需要另行适配凭据获取。[注册应用](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app) · [管理客户端凭据](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials)

## 2. 在 Exchange Online 只授权一个发件邮箱

让具备 Exchange 应用授权管理权限的管理员执行。GoDaddy 代管账号如缺少相应入口，请使用所在租户的 Microsoft 365 管理员身份，或请 GoDaddy 协助开通管理权限。发件邮箱自身不需要管理员身份。

采用 [Exchange Online Application RBAC](https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac)。**不要在 Entra 再授予全租户 Microsoft Graph 的 Mail.Send 应用权限**，两处权限叠加会扩大范围。也无需授予 Mail.Read、Mail.ReadWrite 或目录读取权限。先检查专用应用的已有授权。

安装 [Exchange Online PowerShell 模块](https://learn.microsoft.com/en-us/powershell/exchange/connect-to-exchange-online-powershell?view=exchange-ps) 后，将示例中的占位值替换为本租户信息。以下创建命令只在首次配置时使用。若应用、范围或分配已存在，先核对原配置。

```powershell
$ErrorActionPreference = 'Stop'
Connect-ExchangeOnline -UserPrincipalName '<管理员登录名>'
$appId = '<Application (client) ID>'
$spId = '<企业应用程序的 Object ID>'
$sender = 'noreply@hommio.ai'
$scope = 'HOMMIO-Brand-Hub-Noreply'
$mailbox = Get-EXOMailbox -Identity $sender -Properties ExternalDirectoryObjectId,UserPrincipalName,PrimarySmtpAddress
if (!$mailbox.ExternalDirectoryObjectId -or $mailbox.UserPrincipalName -ne $sender -or $mailbox.PrimarySmtpAddress -ne $sender) {
    throw 'Check the primary address and sign-in name before continuing.'
}
$filter = "ExternalDirectoryObjectId -eq '$($mailbox.ExternalDirectoryObjectId)'"
$matchesFound = @(Get-Recipient -Filter $filter)
if ($matchesFound.Count -ne 1 -or $matchesFound[0].PrimarySmtpAddress -ne $sender) {
    throw 'Scope must match only noreply@hommio.ai.'
}
New-ServicePrincipal -AppId $appId -ObjectId $spId -DisplayName 'HOMMIO Brand Hub Mail'
New-ManagementScope -Name $scope -RecipientRestrictionFilter $filter
New-ManagementRoleAssignment -Name 'HOMMIO-Brand-Hub-Send' -App $spId -Role 'Application Mail.Send' -CustomResourceScope $scope
Test-ServicePrincipalAuthorization -Identity $spId -Resource $sender
Test-ServicePrincipalAuthorization -Identity $spId -Resource '<同租户另一个真实邮箱>'
Disconnect-ExchangeOnline -Confirm:$false
```

核对 Application Mail.Send 的 InScope。发件邮箱应为 True，另一个邮箱为 False 或无匹配授权。此命令只校验 Exchange RBAC，仍需在 Entra 单独核对无全租户应用授权。授权传播可能需要时间。[筛选字段](https://learn.microsoft.com/en-us/powershell/exchange/recipientfilter-properties?view=exchange-ps#externaldirectoryobjectid)

## 3. 配置 Brand Hub 服务端

在部署环境注入以下变量。示例中的值仅为占位符。无需在微软登记邮件链接的回调地址。

```dotenv
HOMMIO_GRAPH_TENANT_ID=<目录 GUID>
HOMMIO_GRAPH_CLIENT_ID=<应用 GUID>
HOMMIO_GRAPH_CLIENT_SECRET=<客户端密码 Value>
HOMMIO_AUTH_ORIGIN=https://<实际品牌后台域名>
```

HOMMIO_AUTH_ORIGIN 只填源地址，无路径和末尾斜线。本机测试用 http://127.0.0.1:4180，链接只能在运行服务的电脑上打开。正式环境必须用收件人能访问的 HTTPS 域名。配置后重启 Brand Hub 服务，令牌仅缓存在服务端进程。客户端密码不是 Secret ID，也不是邮箱密码。[应用身份令牌流程](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-client-creds-grant-flow)

## 4. 验收

Graph 适配本身没有新迁移。启用完整邀请流程还要确认目标库已有 20261221152000 和 20261222011745 两个版本，后一版会将直接添加切换为等待接受。先备好邮件配置和对应应用版本，避免发信未就绪时停用原入口。

用获授权的测试收件人分别走 Account 邀请、重发、接受、忘记密码和重新登录。核实实际收到的地址、显示名和链接目标，检查旧邀请及已消费的找回链接失效。邮件使用 HTML，关闭保存到发件箱。Graph 的 HTTP 202 仅表示已受理，实际到达须由收件箱或 Exchange 邮件跟踪确认。[Graph sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0)

排查时仅记录状态和时间。401 检查租户、客户端 ID 和密钥有效期。403 检查发件邮箱、应用角色和生效范围。429 表示限流，服务端对短暂限流按 Retry-After 等待后再试一次。网络超时后先确认邮件跟踪，避免重复投递。不要在工单中附带令牌、完整邮件链接或密码。
