# DTC Help Center

[Notion 原稿](https://app.notion.com/p/43d9166fd9fd80838ab4d7e1de11e4de)由运营维护。初版取自 2026-12-22 10:38 UTC，按 Markdown 导出并保留标题、粗体段首、段落和顺序。后台在 `/brand/help-center` 展示，阅读和搜索不依赖 Notion。发布使用经过复核的快照。

## 更新

1. 从 Notion 导出当前单页 Markdown，解压并检查导出内容，尤其是菜单、角色和时区。也可使用 Notion MCP 返回的 content 正文。
2. 从仓库根目录运行 `node scripts/import-help-center.mjs "/path/to/Hommio Dashboard Instruction.md"`。不传入路径会从当前 `source.md` 重新生成。脚本先校验，再保存源文件和 `docs/design/brand-hub-v1.1/help-guide.js`。检查差异，保留既有文章 slug。章节、菜单或顺序有变化时，先核对导入映射。新增块样式需补充解析和阅读测试。
3. 在 4180 开发服务运行时执行 `node --test docs/design/brand-hub-v1.1/help-center.check.cjs` 和 `npm test -- tests/dashboard/help-center.test.ts tests/dashboard/brand-workspace-entry.test.ts`。若原文数量有变化，核完内容再调整快照计数。核对时区提示能否随稿件更新移除。
4. 将快照和生成文件一起纳入正常版本发布。只有生成的正文随界面打包，按需从登录后的 DTC 会话读取。不要把 Notion 访问凭据、后台账号、客户数据写入文档。
