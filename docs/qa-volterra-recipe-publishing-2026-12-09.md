# VOLTERRA 食谱发布 QA · 2026-12-09

在 Brand Hub 4180 的 VOLTERRA DTC 工作区，根据 `VOLTERRA_Sparkling_Recipes.txt` 新建、保存、预览并发布四道食谱。发布后刷新后台列表，四行均为 `Published`。从 Settings → Preview 的消费者手机框进入 Shopping List → Recipes，四道均出现在目录中。

| 食谱 | 时间／份数 | 食材／步骤 | 目录商品 |
| --- | --- | --- | --- |
| [Sunrise Citrus Spritz](http://127.0.0.1:4180/brand/resources/recipes/60af2c45-f5b9-4f98-a43b-169247ba5f43/edit) | 5 分钟／1 份 | 7／4 | Orange Equinox · VT-010 |
| [Raspberry Basil Cooler](http://127.0.0.1:4180/brand/resources/recipes/2f5dcc78-129c-4a56-a4c0-9a8236c375ee/edit) | 7 分钟／1 份 | 7／5 | Raspberry Drift · VT-009 |
| [Tropical Ginger Fizz](http://127.0.0.1:4180/brand/resources/recipes/c984655a-d1b2-478e-a79a-d291423aea2d/edit) | 5 分钟／1 份 | 7／5 | Pineapple Meridian · VT-008 |
| [Grape Blueberry Lime Sparkler](http://127.0.0.1:4180/brand/resources/recipes/7da9ba59-2a77-4f1d-9e64-b63124e271de/edit) | 5 分钟／1 份 | 8／5 | Grape Nebula · VT-007 |

4 张主图和 29 张食材图均在后台保存并重新读回，成品图为 1200 × 900。四张单罐图是根据目录包装照制作的示意图，保留 `CONCEPT` 标记。四个商品仍带目录标签 `CONCEPT – NOT FOR SALE`。每道食谱第一项关联了对应商品，1 份配方内用量为 1 罐。原始描述分别为 305、293、286 和 296 个字符，按表单上限压缩为 240、244、225 和 221 个字符。

## 已复现的问题

| 编号 | 入口与复现 | 实际结果 | 建议验收标准 |
| --- | --- | --- | --- |
| VR-01 | Create Recipe → Description → Save Draft。将 Sunrise 附件原文折为单段后填入，共 305 字符。 | 填写前没有可见的 250 字符上限或计数。通过自动化填入全文时，保存只提示 `Check description`。四道描述原文均超限。复现此前 QA-04。 | 字段旁显示实时字数及上限。超限反馈指出具体字段和超出字数，并把焦点带回字段。用人工键入和粘贴分别验证。 |
| VR-02 | 四道草稿保留配方食材名，等待配图。 | `Fresh Lime Juice` 在四道中均显示 `No matching image. A placeholder is shown.`。`Lime`、`Fresh Pineapple`、`Ice Cubes` 及本次若干糖浆、香草也出现同样提示。逐行上传后均可读回。对应此前 QA-06。 | 提示提供明确的上传入口。可复用已上传的同一食材图，图库匹配常用名称与别名。 |
| VR-03 | Sunrise 行菜单 → Preview → Add ingredients to list → Add 7 items to list。 | 只读预览打开了可操作的选择弹窗。提交被拦截后显示 `Could not save your shopping list. Your selection is ready to retry.`，界面仍允许重试。 | 在只读预览里的按钮或说明中提前标明试用范围，或使用独立模拟清单。后端继续保护真实购物清单。 |
| VR-04 | 在后台保存 Sunrise 的 `Preparation Note`，再从默认消费者购物清单的 Recipes 目录打开它。 | 后台保留 Orange 的 `Thinly sliced for garnish.`，消费者食材行只显示名称和用量，未显示这条准备备注。单道食谱预览也一样。 | 有准备备注时在对应食材下显示，例如 `Thinly sliced for garnish.`。 |
| VR-05 | 打开 Sunrise 消费者详情，查看 Orange 与 Fresh Orange Juice 的用量。 | 显示 `2 Slice` 和 `60 Ml`。 | 按数量正确显示 `2 slices`，缩写统一为 `60 ml`。保留自定义单位。 |
| VR-06 | 保存步骤时将标题和正文分两行，再打开消费者详情。 | `Prepare the Citrus` 与下一句连成一段。DOM 保存了换行，消费者段落使用普通空白折叠。 | 保留标题与正文之间可见的分隔。编辑器可说明步骤描述在消费者侧的展示方式。 |

## 配置限制与待复核

- 当前表单通过食材行关联商品，未提供独立的 `Product Role` 和 `Product Usage` 控件。本次把主商品放在第一项，并用 1 罐和 1 份表达用量。若需要把「必需主食材」单独展示或用于筛选，需要支持显式角色字段。
- 单道预览的消费者 `Add ingredients` 弹窗中，滚到成品图后尝试点 `Close`，一次点击被外层预览卡标题拦截。已通过侧栏离开。待在 1259 × 886 桌面视口手动复核弹窗边缘的可达性。
- 四道草稿同时打开消费者预览时，标题约 3.09 秒可见。随后单独从列表进入 Sunrise 已发布食谱，标题 888 ms 可见。两次测量均含浏览器控制时间。
- 本轮新增 19 个步骤并验证顺序、数量及保存后读回，未复现此前 QA-07 的首次新增步骤等待超时。四道草稿都可通过 Settings → Preview 打开，未复现此前 QA-05 的 `Recipe unavailable`。
- 一次批量文件选择在浏览器操作中断，拆小批后继续完成。最终四条食谱的图片均保存成功，编辑器未出现图片上传错误提示。
