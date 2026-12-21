# 消费者端商品上下文分支兼容性复核

2026-12-20。核对 GitHub 的 `codex/quikr-product-context` 为 `2347ff084419fcabc25f45577e417de33f90642a`。消费者主仓 HEAD 为 `52c07af`，共同祖先为 `9067371`。从共同祖先起各有 4 个独有提交。Git 获取操作只更新远端跟踪引用；主仓继续使用 main，改动留在原工作区。

## 冲突数量

相对于共同祖先，分支有 200 个变化文件（111 增、86 改、3 删）。本地提交与当前工作合计涉及 44 个文件。本地相对 HEAD 有 25 个已跟踪文件的修改、8 个未跟踪文件，暂存区没有修改。8 个新文件在分支上均无同名碰撞，其中包括卡行为采集、Quikr 轮次采集和购物车。

|三方比较的本地一侧|双方都有变化的路径|能自动文本合并|需人工处理|
|---|---:|---:|---:|
|仅本地已提交 main|8|2|6 个文件、6 个文本冲突块|
|当前实际工作区，含上述提交与未提交成果|28|11|17 个文件，含 48 个文本冲突块和 1 个修改／删除冲突|

方法为按共同祖先、当前文件、分支文件逐路径使用 Git 默认三方文本比较，同时检查新增、删除、重命名和未跟踪路径。表中两次比较不可相加。自动合并只说明 Git 能拼接该文件的文本，跨文件调用和业务行为仍需验收。

|需要人工处理的文件|文本冲突块或类型|
|---|---:|
| `README.md` | 3 |
| `src/app/CardLayout.tsx` | 2 |
| `src/app/for-you-preview.tsx` | 1 |
| `src/app/router.tsx` | 1 |
| `src/features/for-you/CardHome.tsx` | 1 |
| `src/features/member/CardAccount.tsx` | 3 |
| `src/features/member/EarnSurveyPage.tsx` | 2 |
| `src/features/quikr/CardQuikr.tsx` | 18 |
| `src/features/quikr/VoiceControls.tsx` | 1 |
| `src/features/quikr/VoiceRecording.tsx` | 本地修改，分支删除 |
| `src/features/quikr/quikr.css` | 1 |
| `src/features/quikr/useVoiceInput.ts` | 6 |
| `src/features/shopping/CardShopping.tsx` | 2 |
| `src/features/shopping/ShoppingList.tsx` | 2 |
| `src/features/shopping/VideoRecipe.tsx` | 1 |
| `src/features/store/StorePage.tsx` | 3 |
| `src/features/store/shopify-product-frame.js` | 1 |

其余 11 个重叠文件可自动文本合并：`src/features/community/CardCommunity.tsx`、`src/features/coupons/CouponTicket.tsx`、`src/features/for-you/RecommendationSurface.tsx`、`src/features/shopping/card-kitchen.ts`、`src/features/shopping/list.ts`、`src/features/store/ShopifyProduct.tsx`、`src/features/store/shopify-product.css`、`src/features/store/store.css`、`tests/card-presentation.spec.ts`、`tests/card-quikr.spec.ts`、`tests/card-store.spec.ts`。

## 功能与取舍

|功能|已找到的依据|整合方式与验收|
|---|---|---|
|商品上下文、找券、返回对话|分支 rewardData.ts 对登记卡读取 /records?view=quikr，productOffers.ts 按商品 ID、整单范围、有效期、数量及金额筛券。当前品牌仓已实现该接口。|保留分支商品上下文与筛选，关联本地 turn ID、实际分支及点击。验收同款适用、另一款不适用、条件未知、从券页返回同轮，以及换绑定后个人内容清理。|
|语音与原件|分支使用英文浏览器识别，删除 VoiceRecording.tsx，服务端中间件明确拦截登记卡原语音路径。本地获准留档的卡通过该路径保存录音。分支也要求先检验英文再保存轮次。|这两套默认行为不可原样并存。建议普通卡沿用英文策略；登记且有留档依据的卡，原件单走品牌的留档路径，英文判断仅决定是否启动分析与回答。此方案意味着要明确修改分支“未验证音频不上传”的适用范围。若该规则覆盖所有登记卡，就无法同时保证原音全量留档。明确无授权、非英文、识别失败、关闭页面及重试时各自的结果。|
|购物清单、食谱|分支引入按食谱分组和 kitchenWriter；本地提交有操作 ID、版本校验、冲突回读、批量及手输原件路径。|保留分组界面，接同一个清单提交服务。两设备改同项，品牌只看到成功写入；重试不重复计数。|
|商品、购物车、券和问卷|分支有商品后续动作及领取后导航，本地有购物车、购买入口、领取和提交成功事件。|保留业务成功回调和原跳转，在实际结果处记一次事件。去结账与付款继续分开。|
|入口与环境|分支使用可切换的登记卡与独立展示路由；本地 main 引入了真实消费者须使用登记卡的规则。分支 Vite 配置回退查找 ../HommioBrandHub/，本机实际仓名为 Hommio-brand-hub；分支商品目录读取器仅接受托管 Supabase HTTPS 地址。|正式卡保留登记校验，预览与正式事件隔离。本机通过 4180 的隔离数据完成验收，显式处理目录服务接入；分支的 Vite 开发／预览中间件在正式部署的承载位置需另验。|

## 本次实证与边界

直接载入 2347ff0 的商品券模块，在内存中运行该提交的三项匹配测试，三项通过。当前品牌仓 card-first-read 对专用券接口的定向测试一项通过。直接调用该分支的语音中间件，登记卡 GET 能力返回 200 与 enabled=false，POST 返回 410，未发送音频或调用模型。以上分别验证两端合同及语音冲突，未执行合并后的整套浏览器验收。

建议整合顺序为登记路由与隔离服务、商品与券上下文、Quikr 轮次与原件边界、清单购物车及其余入口，最后用同一张登记卡走跨页与双设备回归。上次“两个 main 无冲突”的结论只适用于 main；分支已有专用券读取实现。此次未切分支、未改业务文件、未执行迁移或提交。
