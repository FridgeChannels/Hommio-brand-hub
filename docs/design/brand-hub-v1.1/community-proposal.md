# Brand Hub Community
## UX/UI Design Proposal

**Role:** Senior Product Designer
**Product:** Hommio Brand Hub
**Module:** Community
**Design Scope:** Discovery / Content Library / Consumer Preview / Analytics

---

# 01. 用户痛点分析

## 1.1 用户是谁？

主要用户是品牌的 Marketing Manager、Brand Manager 和 Social Media Manager。

他们希望将社交媒体上与品牌有关的内容展示在 Hommio 消费者端，但不希望为此承担额外的内容运营工作。

## 1.2 核心痛点

| 用户痛点 | 用户真正需要的解决方案 |
|---|---|
| 社交平台太多 | 一次选择多个平台 |
| 不知道搜索什么 | 通过关键词、Hashtag、账号告诉 AI 搜索目标 |
| 搜索结果太杂乱 | AI 自动筛选、去重和整理 |
| 不知道内容对应哪个商品 | AI 自动匹配商品，明确展示 Related Product |
| 不想逐条审核复杂信息 | 只需要 Select 或 Hide |
| 不知道消费者最终看到什么 | 直接预览 Consumer Experience |
| 不知道内容有没有带来价值 | 查看曝光和商品点击数据 |

## 1.3 最重要的设计原则

我建议将整个模块的操作压缩为三个动作：

1. **Tell AI**：告诉 AI 去哪里找、找什么。
2. **Select**：选择想展示的内容。
3. **Preview**：查看最终展示效果。

不要让品牌承担 AI 本来就应该完成的工作。

---

# 02. 关键交互流程（User Flow）

## 2.1 Complete User Journey

```text
          Community
               |
               v
           Discovery
               |
       +-------+-------+
       |               |
  Select Platforms  Search Criteria
       |               |
       +-------+-------+
               |
               v
        Start Discovery
               |
               v
          AI Processing
               |
               v
        Content Library
               |
       +-------+-------+
       |               |
     Select          Don't Show
       |               |
       v               v
   Selected          Hidden
       |
       v
   Consumer Preview
       |
       v
    Analytics
```

## 2.2 Step-by-Step Interaction

### Step 1 — Select Platforms

品牌选择希望 AI 搜索的平台。

- Instagram
- TikTok
- YouTube
- X
- Facebook
- Reddit

支持多选。

点击后立即显示选中状态。

### Step 2 — Search Criteria

品牌输入搜索内容：

- Keywords
- Hashtags
- Accounts

Keywords 可以包含品牌名称、商品名称、普通关键词以及指定 URL。

输入完成后点击 Start Discovery。

### Step 3 — AI Discovery

系统自动执行搜索、内容提取、去重、分类和商品匹配。

用户看到清晰的处理反馈：

- Searching content...
- Analyzing relevance...
- Matching products...
- Organizing results...

完成后显示发现的内容数量，并进入 Content Library。

### Step 4 — Content Selection

品牌直接查看 AI 整理好的内容。

每张内容卡片只有两个主要操作：

- Select
- 不展示

点击 Select 后立即更新为 Selected。

点击不展示后，该内容立即从当前列表消失，并进入 Hidden。

不需要确认弹窗。可以通过短暂的 Undo 提示防止误操作。

### Step 5 — Consumer Preview

品牌打开 Consumer Preview，直接查看最终的 Comments 页面效果。

无需重新配置内容，也不需要再次发布一次。

---

# 03. UI 布局建议（Wireframe Description）

## 3.1 Global Design System

### Visual Direction

建议采用：

**Minimal SaaS + Apple-inspired UI + Flat Design**

整体特点：

- 大面积白色背景。
- 暖灰色作为辅助背景。
- 简洁的字体层级。
- 不使用明显的分隔线。
- 不使用厚重阴影。
- 不使用发光边缘。
- 卡片保持平面感。
- 使用留白建立视觉层级。

### Color System

| Element | Color | Usage |
|---|---|---|
| Main Background | #F8F7FA | 页面背景 |
| Surface | #FFFFFF | 内容卡片 |
| Primary | #6741A5 | 主要按钮、选中状态 |
| Accent | #C2A8F0 | 柔和强调背景 |
| Text Primary | #202024 | 标题、正文 |
| Text Secondary | #77727F | 辅助信息 |
| Success | #27865B | 成功状态 |
| Error | #C74747 | 错误状态 |

注意：浅紫色适合用作背景和装饰，不适合直接作为白底上的小字号文字颜色。

### Typography

| Level | Size | Weight |
|---|---:|---|
| Page Title | 26px | Semibold |
| Section Title | 18px | Semibold |
| Body | 14px | Regular |
| Metadata | 12px | Medium |
| Button | 14px | Medium |

### Components

| Component | Specification |
|---|---|
| Button | 40–44px height |
| Input | 44px height |
| Card Radius | 12px |
| Button Radius | 8px |
| Card Background | White |
| Shadow | None or extremely subtle |
| Spacing | 8px base system |

---

## 3.2 Page 01 — Discovery

### A. 页面布局

建议使用单列布局，内容最大宽度约 900px。

不需要复杂的多栏配置。

**顶部：Page Header**

标题：

Community Discovery

副标题：

Discover relevant social content for your brand with AI.

**中间：Select Platforms**

六个平台采用 3 列 × 2 行布局。

每个平台展示：

- Platform Icon
- Platform Name
- Selected Indicator

选中状态：

- 浅紫色背景。
- 紫色边框。
- 右上角出现 Check Icon。

未选中状态：

- 白色背景。
- 中性灰色边框。

**中间：Search Criteria**

采用三个独立输入区域：

1. Keywords
2. Hashtags
3. Accounts

每个输入框支持通过 Enter 添加多个 Tag。

例如：

Keywords:

`Mosh` `Protein Bar` `Healthy Snacks`

Hashtags:

`#MoshProtein` `#ProteinSnack`

Accounts:

`@mosh`

输入区域下方使用一行灰色辅助文字解释用途。

**底部：Start Discovery**

使用紫色主按钮：

Start Discovery →

按钮放在配置区域底部右侧。

只有选择至少一个平台并填写至少一项搜索条件后，按钮才可点击。

### B. Discovery Loading State

点击按钮后：

- 按钮进入 Loading。
- 页面显示 AI 正在处理。
- 显示当前处理阶段。
- 已完成的阶段显示 Check Icon。

完成后显示：

**Your content is ready.**

Successfully discovered 32 relevant posts.

按钮：

View Content Library →

### C. Empty / Error State

如果没有搜索结果：

**No relevant content found.**

说明 AI 暂时没有找到符合条件的内容，可以修改关键词后重新搜索。

如果部分平台无法返回结果，保留其他平台的成功结果，并清晰提示异常平台，不让整个任务失败。

---

## 3.3 Page 02 — Content Library

这是整个 Community 模块最重要的页面。

设计重点不是展示多少数据，而是让品牌快速识别：

1. 这是什么内容？
2. 来自哪里？
3. 它对应哪个商品？
4. 我要不要展示？

### A. Header

标题：

Content Library

副标题：

Your AI-curated collection of brand-related social content.

### B. Content Tabs

页面顶部：

- All Content
- Selected
- Hidden

显示各 Tab 对应数量。

例如：

All Content 32

Selected 18

Hidden 14

不增加额外筛选器、搜索栏和排序菜单。

### C. Content Grid

建议使用三列 Grid Layout。

桌面端：

- 每行 3 张卡片。
- 图片区域使用 3:4 比例。
- 卡片之间保持 20–24px 间距。

移动端：

- 每行 1 张卡片。

### D. Content Card Structure

每张卡片分成四个视觉区域。

**区域 1：Content Media**

展示原始帖子图片或视频缩略图。

图片左上角展示平台 Icon。

图片右上角可展示视频播放标识。

**区域 2：Creator Information**

展示：

- Creator Name
- Published Date
- Caption Preview

Caption 最多展示 2–3 行，超出部分省略。

**区域 3：Related Product**

这是卡片中最重要的信息之一。

建议采用独立的商品关联区域：

Related Product

[Product Thumbnail] Mosh Protein Bar

视觉上使用浅紫色背景或浅灰背景突出，但不做凸起卡片。

如果一条内容匹配多个商品，展示主要商品及 +N 标记。

如果没有匹配商品，显示：

No product matched

不要让品牌为了匹配商品而进入额外配置流程。

**区域 4：Actions**

底部提供两个操作：

[ Select ]     [ 不展示 ]

Select 使用紫色强调样式。

不展示使用中性文字按钮。

选中后：

- 按钮变为 Selected。
- 出现 Check Icon。
- 更新 Selected 数量。
- 内容保留在 All Content 中，并进入 Selected Tab。

点击不展示后：

- 卡片立即从当前列表移除。
- Hidden 数量增加。
- 显示短暂提示：Content hidden。
- 提供 Undo 操作。

不展示不需要二次确认。

### E. Content Detail Drawer

点击卡片打开右侧 Drawer。

建议分为三个部分：

**Original Content**

- 原始图片或视频。
- Creator。
- Platform。
- Published Date。
- Caption。
- Original Post Link。

**AI Analysis**

- Content Category。
- Brand Relevance。
- Product Match。
- Sentiment。
- AI Summary。

**Related Product**

突出展示 AI 匹配的商品：

- Product Image。
- Product Name。
- Product Link。

商品信息应当比普通 AI 分析信息更醒目。

整个详情页面以只读展示为主，不增加复杂编辑功能。

---

## 3.4 Page 03 — Consumer Preview

### A. 页面布局

顶部：

Consumer Preview

副标题：

See how selected social content appears in your Hommio consumer experience.

中间：

使用真实手机比例的预览框。

预览内容直接复用 Hommio Consumer Experience 的 Comments 页面设计。

### B. Consumer Feed

展示：

- 双列内容 Feed。
- 图片和视频。
- 作者信息。
- 原始平台信息。
- 关联商品链接。

品牌在这里不需要重新选择内容。

预览内容直接根据 Content Library 中的 Selected 状态实时更新。

### C. Feedback

如果尚未选择内容：

**No selected content yet.**

Go to Content Library to select content for your customers.

---

## 3.5 Page 04 — Analytics

### A. Overview

顶部使用一行数据卡片：

| Metric | Display |
|---|---|
| Content Collected | 128 |
| Selected Content | 64 |
| Published Content | 64 |
| Impressions | 12.8K |
| Content Clicks | 1.2K |
| Product Clicks | 320 |

以上仅为界面示例数据。

### B. Content Performance

使用内容表现列表：

- Content Thumbnail
- Platform
- Related Product
- Impressions
- Clicks
- CTR
- Product Clicks

### C. Product Performance

展示哪些商品通过社交内容获得了更多关注。

建议使用简单的横向条形图，避免复杂的数据可视化。

---

# 04. 设计理由（Rationale）

## 4.1 Minimize Cognitive Load

Discovery 页面只保留平台选择和搜索条件。

不需要品牌理解复杂的筛选规则。

Content Library 只提供 Select 和不展示两个主要操作。

每个页面都有一个明确的核心任务。

## 4.2 Clear Feedback

所有关键操作都有即时反馈：

| User Action | System Feedback |
|---|---|
| Select Platform | 选中状态立即改变 |
| Add Keyword | 转换为 Tag |
| Start Discovery | 显示 AI 处理进度 |
| Discovery Complete | 显示结果数量 |
| Select Content | 更新 Selected 状态 |
| 不展示 | 卡片立即消失 |
| Undo | 恢复原状态 |
| Open Preview | 展示当前消费者端内容 |

## 4.3 Visual Hierarchy

Content Library 的视觉优先级建议：

1. 内容图片或视频。
2. Related Product。
3. Creator 和 Caption。
4. 发布时间及平台信息。
5. Select / 不展示。

特别是 Related Product，需要明显高于普通 Metadata。

因为 Hommio 的目标不是单纯聚合社交内容，而是建立社交内容与品牌商品之间的联系。

## 4.4 Consistency

四个页面使用统一的：

- 字体层级。
- 圆角。
- 按钮尺寸。
- 紫色强调色。
- 卡片布局。
- 状态反馈。

不为不同页面单独创造视觉体系。

## 4.5 Accessibility

- 正常字号文字与背景对比度至少达到 4.5:1。
- 不仅通过颜色表达选中和隐藏状态，还要使用文字和图标。
- 所有输入框具有清晰 Label。
- 支持键盘 Tab、Enter 和 Space 操作。
- 图片提供适当的替代文本。
- 视频内容提供字幕或文字描述。
- 按钮触控区域建议达到 44×44px。

## 4.6 Micro-interactions

建议只保留两个重点微交互：

**Interaction 01 — Platform Selection**

点击平台卡片时：

- 边框颜色平滑变化。
- 背景轻微变色。
- Check Icon 淡入。

动画约 150ms。

**Interaction 02 — Hide Content**

点击不展示时：

- 卡片轻微淡出并收缩。
- 下方卡片自然补位。
- 出现 Content hidden 的轻量 Toast。
- 提供 Undo。

动画约 180–220ms。

不要使用过多动效，不要让动画影响内容浏览速度。

---

# Final Design Recommendation

整个 Community 的设计应该遵循：

**Simple Input → Intelligent Processing → Visual Selection → Immediate Preview**

品牌只需要做最重要的决定。

AI 负责所有可以自动化的工作。

UI 不应该让品牌感觉自己在管理一个复杂的社交媒体后台，而应该感觉自己在使用一个非常简单的 AI 内容助手。
