# 02 · Color system

| 用途 | Token | 默认值 |
|---|---|---|
| 主操作、悬停、按下、禁用底 | primary / primary-hover / primary-active / primary-disabled | #9c432d / #7b3424 / #60271c / #e8e4dc |
| 次级操作、品牌强调 | secondary / accent | #494942 / #9c432d |
| 基底、面板、次级面板、浮层 | background / surface / surface-secondary / surface-elevated | #fff / #fff / #f5f3ef / #fff |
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

Community、Belonging 和其他后台区域共用 primary、selected 和 focus。Belonging 的浅色面板由选中底和白色表面混合。系统提供的品牌样例以及无配色的消费者预览使用 primary 和 selected-background。照片、第三方 Logo 和已保存的品牌色按各自来源展示。文字与色块配对在浏览器检查，普通文字目标 4.5:1，控件边线及焦点 3:1。Badge 同时展示状态文本，表格和折线提供可读标签。

五组状态语义与 Badge 使用方式见[状态标签](08-component-states.md#状态标签)。
