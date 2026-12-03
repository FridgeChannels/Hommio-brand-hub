# 10 · Form guidelines

原生 label 包裹字段或以 for 关联，选项组用 fieldset/legend 或已有语义。字段顺序遵循任务，长表单分组，提示在控件旁保留。必需字段用 required 和可见说明。Placeholder 举例，计数或后缀使用 aria-describedby。复合搜索、前后缀和清除按钮保持实际 label。已存值和草稿用相同组件，默认保留输入，失焦检查轻量字段约束，提交按既有服务校验。可定位的错误给 aria-invalid 和关联消息，跨字段错误进表单 alert。保存由同一触发器发起，期间禁用并通告，失败保留可编辑值。Email/number/URL/password 使用实际 input type、现有 autocomplete 和对应移动键盘。

原生单选下拉使用统一的 16px 箭头图标。图标框与内侧边线相隔 12px，文字区至图标框至少留 8px。紧凑版本只调整控件高度、垂直内边距或起始侧内边距。高对比度模式采用系统箭头。键盘、标签、选中值及展开行为由原生 select 提供。
