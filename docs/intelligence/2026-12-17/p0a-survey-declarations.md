# 从勾选 Vanilla 到品牌可读的卡级声明

2026-12-18，本机 5173 普通 DTC 积分问卷、4180 登录品牌后台、隔离 Supabase。两个工程场景使用独立登记卡。测试映射及审核人均为工程演示。可在登录演示品牌后打开[卡的审核答卷](http://127.0.0.1:4180/brand/analytics/card-evidence?sn=DEMO-P0A-DECLARED&view=survey)。

|工程卡与事件|动作及来源|品牌读回|
|---|---|---|
|DEMO-P0A-SURVEY · e03394aa-9ee2-4b52-90f5-a1359bbea91c|此前提交 Vanilla 并得 4 分，有原始题版。核对时该卡的 Intelligence 主体、收据和题目映射均为 0。|原问卷页可计提交；审核答卷显示未知。后续批准同题映射也未倒推个人或卡级分析依据。|
|DEMO-P0A-DECLARED · f84a49e6-9cde-4511-a32b-01ba13bdd881|提交之前设好唯一店铺路由、卡主体及演示服务／分析用途。实际点选 Vanilla 获 4 分，提交磁贴数 3→4。重复操作仍只产生一个完成事件、一份来源收据、两项用途、一个结构化答案。|在题版映射获得审核且后台任务完成后，按卡读到问卷声明。无绑定个人；没有消费者个人数量或长期口味判断。|

## 一份答卷的五个读取时点

|品牌按哪个时点查|页面实读|依据|
|---|---|---|
|刚作答|未知|答案已存在，当时没有已发布的审核声明|
|首次发布|vanilla|该题版的 Vanilla 选项已有审核映射|
|旧映射撤回|未知|新版本尚未发布|
|更正发布|vanilla_flavor|后台定时任务确认同一答卷，新证据 corrects 指向旧证据|
|当前|vanilla_flavor|两次处理保留相同的作答时间、原始答卷 ID 和选项；不同的结果可用时间|

[原始提交与品牌卡数](p0a-survey-declared-result.json) · [两代证据与五次登录页面读回](p0a-survey-history-result.json) · [浏览器复验](p0a-survey-history-browser.cjs)

## 表、用途与更新

1. 原服务写 public.hommio_survey_response、public.hommio_event 及积分，hi.survey_form_version、hi.survey_submission_form 确定作答时的题版。
2. 私有题版关联新增时，用品牌、渠道、卡、动作时点匹配唯一的 survey.submit 路由。hi.receipt 保存一次动作，hi.receipt_use 按当时的用途依据分行。hi.survey_answer_source 冻结封闭题选项、答卷与题目键、题版及摘要。原答卷的自由文本继续保存在旧业务表。缺少唯一归属或服务用途时保持原提交流程。 [来源实现](p0a-survey-source.sql)
3. hi.question_map 将特定店铺、题版摘要、题修订号、题 ID、原选项和卡属性定义关联。审核修订保留原行和原值，记录审核及撤回操作者；同一有效映射只允许一行。撤回和替换共用一个时间边界，使用已过期的映射 ID 会收到冲突。旧唯一约束会阻止同题同选项的第二次审核，已在隔离库替换为对当前版本的唯一约束。改动仅在 hi。 [发布实现](p0a-survey-declaration.sql) · [修订处理](p0a-survey-map-review.sql)
4. 本机定时任务每 10 秒处理最多 50 项。hi.job、hi.run 保存处理记录，hi.evidence 存卡级声明，hi.survey_proof 连接原始来源、分析用途和映射；重跑新增 0 条。首个发布为手动独立调用，更正由实际定时任务发布。本次更正从撤回到新结果可用约 0.99 秒，不代表普遍延迟。 [任务](p0a-survey-schedule.sql)
5. 品牌进入 Analytics → Card evidence → Survey answers。读取服务按登录品牌、DTC 渠道、当前卡主体、用途、观察时间、可用时间及有效期过滤。无对应品牌卡返回 404，登出返回 401。通过 API 或带 asOf 的页内链接查指定时刻。每次最多展示最近 50 条声明。 [读回 SQL](p0a-survey-declaration-read-model.sql)

## 实测及未覆盖范围

- 撤回分析许可后，当前和历史读回均显示未知；仅有服务许可时，仍能正常答题、得到受限服务来源，分析输入为 0。重放和过期的审核更正均已测试。 [回滚回归](p0a-survey-purpose-regression.sql)
- 五种桌面配置的非空页面冷开 185–385 ms，按卡切换 80–130 ms，窗口内没有横向溢出。品牌类型检查和 16 项问卷及受众定向回归通过。 [耗时](p0a-survey-declaration-paint.json)
- 空库恢复了题版、提交关联、结构化来源、映射、证据、证明共 6 表，19 个外键有效，全部行字段摘要一致，两个版本的声明可从原答卷键复核。恢复只重放了表外所需的父键，触发器的运行依赖与定时任务需要完整环境单独验收。 [恢复证据](p0a-survey-declaration-restore.json)
- 本轮实际消费者正向路径覆盖单选，P0-B 可据此设计“在该题版选择了香草且声明仍有效的卡”。成员发布仍待 P0-B。多选、评分、自由输入的独立语义审查、会员／活动问卷、正式审批入口、授权续期、数据删除和大店运行成本仍待验。新版本来源表、函数及定时任务均未部署生产；全量重扫和跨店负载须在生产放行前评估。
