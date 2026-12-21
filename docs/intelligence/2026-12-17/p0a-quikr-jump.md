# Quikr 搜索后究竟打开了什么

2026-12-18，在本机 5173 的 DEMO-P0A-QA 登记卡与 4180 的演示品牌 9017 核验。归属单位是品牌、DTC 渠道、卡。两次输入和三次打开均为工程操作，不能据此推算真实消费者人数或长期偏好。

|消费者操作|public.hommio_event 中的事实|品牌如何解释|
|---|---|---|
|输入 Any discounts today?|quikr_search，89831053-19a9-444c-aacd-d58c6cf04050，返回 shortcut:coupons|一次有已保存候选的搜索|
|从回答打开券包|quikr_open，126844ac-591e-4a42-84bc-ff6acefc4414，entry=search_result，search_id 指向上行|一次有直接跳转的搜索|
|从快捷菜单打开同一券包|quikr_open，a15e309a-a779-4d9c-9555-3a5a8b9712e7，entry=shortcut，无 search_id|独立服务入口|
|搜索 Browse catalog|quikr_search，389db594-8d4a-446b-ab35-bfb4d2bf04d9，返回 shortcut:products|第二次搜索|
|从展开的目录打开 Vanilla Oat Bites|quikr_open，d7eb5601-1a94-46e1-9ce2-3e442edf103e，entry=expanded_catalog，parent_search_id 指向上一行，candidate_id 为所点商品|查目录后打开具体商品。父搜索只返回目录|

两次搜索中只有一次直接跳转。整月累计多轮本地验收后，品牌 Analytics、兼容月报与独立 SQL 的同口径结果均为 3/6，50%。数据库另查到 3 次独立快捷打开、1 次有父搜索的目录打开和 1 次入口未分类的旧打开。点击重投不增加事件，提交未返回候选或冲突的入口返回 400。没有可追踪搜索时分母未知。场景结果仅支持卡级候选分群，个人归属、画像授权、动态成员发布另验。

原消费者页面遗失了服务端返回的 searchId，搜索结果虽能打开，两者之间没有依据。服务端现核对品牌、渠道、卡及返回候选；报告再按时间检查并按搜索 ID 去重。分母含返回空数组的搜索，缺候选记录的旧搜索保留在搜索量。已标注样例、演示或预览的事件按口径排除；缺少环境标签的旧业务记录不能用于证明正式来源。后台品牌指标不提供消费者提问原文。

本机品牌五种桌面设置中，冷开真实比例与分数 151–413 ms，切换 79–96 ms。两仓类型检查通过。品牌统计与 Quikr 定向测试 27/27；普通消费者界面回归 4/4。开启本机原件留档时还会读取留档能力，旧菜单专测在该模式下 3/4；同一 5173 的普通模式验证只先读菜单。未改动原件探测或原回归断言。大店性能、旧记录的正式来源及生产部署均待验证。

[五条业务事件](p0a-quikr-jump-result.json) · [消费者与品牌验收脚本](p0a-quikr-jump-browser.cjs) · [独立对账 SQL](p0a-quikr-jump-audit.sql) · [对账结果](p0a-quikr-jump-audit.json) · [桌面耗时](p0a-quikr-jump-paint.json)
