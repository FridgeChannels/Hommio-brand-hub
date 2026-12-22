# tapnext Quikr 预览底栏热修 · 2026-12-22

正式 Brand Hub 已让 Preview 打开当前品牌和渠道的默认测试卡。发布时，tapnext 的消费者构建仍在弹窗里显示底部主导航。本目录保存当时上线的两个静态资源和入口差异。消费者端提交 `66d69af` 包含对应的布局实现。

## 发布与回退

此次发布在 `/var/lib/hommio-nav-1221-horp-dxyj/normal` 的 `assets/` 下新增本目录的 JS 和 CSS，再原子替换根目录的 `index.html`。入口差异保存在 [index.patch](index.patch)。JS 在嵌入窗口中检查实卡 Quikr 路径及 `embed=brand-preview` 参数；CSS 据此隐藏底部主导航并移除占位。

| 实际入口文件 | SHA-256 |
| --- | --- |
| 发布前 | `2e689e0484e638c23c081970ffdc7c93fab7e3e484792ff6fbf2318c3e5b174d` |
| 发布后 | `a66b1455d111affc3c994a00f8808091cdeff32b956c719051e10eee89c6a7cd` |

当线上入口仍匹配发布后摘要时，可用服务器备份 `/srv/hommio-releases/tapnext-quikr-embed-nav-1222/index.before.html` 恢复原入口。归档时从正式 HTTPS 读取了两个资源并核对内容摘要，入口差异取自该备份和线上 HTML。

## Chrome 验收

在正式 Brand Hub 来源的 iframe 打开 VOLTERRA Sparkling 的 DTC 默认卡，再独立打开同一卡号。发布前，弹窗预期有 0 个主导航，实际为 1。发布后，弹窗中主导航为 0；Tap to speak 和 Ask Quikr 均可见，点击 All features 成功展开功能列表。独立卡页仍显示 5 个主导航链接。本次验证聚焦底栏和控件可达性。
