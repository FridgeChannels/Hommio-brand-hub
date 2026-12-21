# Quikr 文字会话、当下需求与品牌读回

2026-12-19，P0-A H06b/H06-H/H07/H09。消费者 5173、品牌 4180、隔离 Supabase。两台设备由同机两个独立的浏览器上下文模拟，试卡未绑定 Shopify。

|实际操作|品牌看到什么|
|---|---|
|A 明确说想再买这款香草燕麦|A 的会话显示 Wants to buy again|
|B 用同一卡询问如何准备这款商品|B 显示 Needs usage guidance，A 仍为再购|
|A 取消再购，B 表示问题已解决|两个会话先后显示 Request closed，各自原意图退出|
|A 再问有没有香草口味，然后离开|这轮显示 Current need unknown；退出后显示 Conversation ended|
|另一组测试中 A 离开并重开，B 继续|A 原两轮、B 的一轮和 A 重开的一轮分别归入三段会话|

[五轮两端读回](p0a-quikr-needs-browser.json) · [五笔来源与解释 ID](p0a-quikr-needs-audit.json) · [离开并重开](p0a-quikr-session-browser.json) · [四笔独立对账](p0a-quikr-session-audit.json)。

## 数据怎样走

1. 正式文字提交沿用 turn ID。已配置 quikr.turn 且有分析依据的店，为页面签发随机临时凭证，页面只在内存中使用。服务端按当前卡及账号上下文计算查找摘要。hi.subject 中的 session 绑定店、卡、归属时段和最长 24 小时的期限。页面离开时请求提前结束，异常断开依期限退出。
2. 一次操作一份 hi.receipt。primary_subject 为共享卡，session_id 为实际表达发生的会话。hi.receipt_use 分项指向许可版本。允许留档时写 hi.utterance_source；仅允许分析时保留接收摘要与受限的结构化信号。旧的仅留档收件不补认分析授权。
3. hi.job 暂存结构化信号和版本引用，本机任务每 5 秒复核许可、主体、路由、时效及停用记录，再写 hi.run 和 hi.interpretation，完成后清除临时信号。解释保存意图、原因、会话、识别到的商品对象及版本、输入摘要、可见时间和有效期限。interpretation.subject_id 与 receipt_use 一致，追溯来源卡；业务单位由 receipt.session_id 确定。品牌按会话展示。
4. 限定规则识别英文明确表达和同店已审核商品的精确名称。明确指代 it 时可以识别需求，商品仍未知。同名、否定、条件句和未覆盖措辞不产生已确认购买意向。规则与版本登记在 hi.definition，消费者原有搜索及回复独立执行。本轮无需调用外部模型，也没有训练集。
5. 品牌在 Analytics → Card evidence → Quikr conversations 可读最近最多 50 段获准会话的轮数及当前状态。新问题待处理时停止展示上一问题的意图。普通退出使当下需求结束，延迟运行的任务仍能在有效分析许可下保存历史。分析停用后取消发布。品牌响应不包含原话或浏览器凭证。

## 验收与范围

- 先复现缺少会话／品牌读回，再复现停止会话后仍可采集、分析队列故障一并回滚原件、正常退出导致后台丢失历史。修复后队列离线仍可保存原件，精确重投只补记当时信号不可用，避免用后来目录编造历史。[9 项 SQL 回归](p0a-quikr-session-regression.json)
- 两仓类型检查通过。品牌仓 6 个相关测试文件共 47 项通过。未登录访问品牌读回返回 HTTP 401。五种桌面设置下，打开页面看到实际再购字段 161–266 ms，提交查卡后显示 46–61 ms。[测量](p0a-quikr-needs-paint.json)
- 业务表 public、hi 备份恢复后逐笔比较五份解释、会话及运行版本。在私有临时库用新卡复跑停止、重投和队列故障。Auth 只恢复结构与标识，新增提交使用临时测试密钥。实际定时任务在原隔离实例经正常页面验证。[恢复结果](p0a-quikr-session-restore.json)
- 当前实证限于已启用店铺、共享卡、英文明确文字。语音转写与文字轮次统一、更多语言／别名、多任务上下文、全面换绑和规模负载待验。P0-B 可使用获准的历史解释做规则输入；动态成员进退另验。

隔离安装先准备现有来源许可与留档基础，然后加载[原件函数](p0a-quikr-original.sql)、[解释与任务](p0a-quikr-intent.sql)、[会话收件](p0a-quikr-session.sql)、[品牌读回](p0a-quikr-session-read.sql)及[本机调度](p0a-quikr-intent-schedule.sql)。停用专项时先关闭采集路由及解释任务，保留原始收件、许可和历史。生产迁移及部署仍待单独签核。
