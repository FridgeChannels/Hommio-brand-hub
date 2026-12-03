# 06 · Motion

| Token | 时间 | 用途 |
|---|---:|---|
| motion-fast | 120ms | 轻量按下与瞬时反馈 |
| motion-normal | 180ms | hover、选中、边线、toast 进入 |
| motion-slow | 240ms | 移动侧栏与抽屉进入 |
| motion-spinner | 700ms | 原地旋转，旁边保留 loading 文案 |
| ease-out | cubic-bezier(.2,.65,.35,1) | 表面和浮层减速 |

Hover 改变颜色与边线，按下加内边线。页面切换立即呈现结构和数据状态。Modal 轻淡入，Drawer 小幅位移，滚动限于浮层内容。Reduced motion 下转场、位移和旋转停用，文字状态继续可读。
