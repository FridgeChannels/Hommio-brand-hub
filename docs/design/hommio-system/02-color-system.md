# 02 · Color system

| 用途 | Token | 默认值 |
|---|---|---|
| 主操作底色、悬停、按下、文字 | cta / cta-hover / cta-active / on-cta | #9c432d / #7b3424 / #60271c / #fff |
| 次级操作、品牌强调及交互文字 | secondary / primary / primary-hover / primary-active | #494942 / #9c432d / #7b3424 / #60271c |
| 主操作禁用底 | primary-disabled | #e8e4dc |
| 基底、面板、次级面板、浮层 | background / surface / surface-secondary / surface-elevated | #fff / #fff / #f5f3ef / #fff |
| 表格列头 | table-header-background | #f1f1f1 |
| 控件边线、分隔线 | border / border-subtle | #8c887a / #e3e2da |
| 正文、次级、辅助、禁用 | text-primary / text-secondary / text-tertiary / text-disabled | #282822 / #494942 / #626358 / #58584d |
| 成功 | success / success-background | #31634b / #e9f2e9 |
| 警告 | warning / warning-background | #785417 / #faf0d9 |
| 错误 | error / error-background | #a32820 / #fbece8 |
| 信息 | info / info-background | #395760 / #e9f0f2 |
| 状态标签中性 | text-tertiary / surface-secondary | #626358 / #f5f3ef |
| 交互默认、悬停、按下 | interactive-default / interactive-hover / interactive-active | surface / surface-secondary / #eae6dd |
| 键盘焦点、禁用 | interactive-focus / interactive-disabled | primary-hover / primary-disabled |
| 选中 | selected-background / selected-border | #f4e7df / primary |
| 样例标记 | sample-text / sample-background / sample-border | primary-hover / selected-background / selected-border |
| 反白文字与图标 | on-primary / on-dark | #fff / #fff |

正式 Brand Hub 从当前品牌已保存的 Primary color 和 Secondary color 派生共享令牌。主操作底色使用品牌主色，按钮文字选择满足对比度的黑色或白色。链接、焦点与强调线使用可读的主色调，辅助表面和选中态使用由副色派生的浅色。主页面、侧栏和顶栏使用白色底。成功、警告、错误和信息使用语义色。系统品牌样例与无配色的消费者预览读取 default-primary 和 default-selected-background。文字与色块配对在浏览器检查，普通文字目标 4.5:1，控件边线及焦点 3:1。Badge 同时展示状态文本，表格和折线提供可读标签。

五组状态语义与 Badge 使用方式见[状态标签](08-component-states.md#状态标签)。
