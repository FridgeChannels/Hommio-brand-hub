# Quikr 香草口味 · 可复核证据

[返回问答流程](quikr-vanilla.md) · [目标库元数据和 SELECT](quikr-catalog.json)

2026-12-17，Brand Hub main 24c98b6 及 UX main 52c07af，使用当前工作区。涉及消费者手机的交互与服务器部署没有做端到端验收。库目录检查只读取关系、列、触发器及函数依赖，不含小陈或任何实际消费者的提问、品牌商品和会员数据。

## 已有单元测试

在 Brand Hub 主仓运行 `npm test -- tests/consumer/quikr-guide.test.ts`，23/23 通过。原测试见 [quikr-guide.test.ts](../../../tests/consumer/quikr-guide.test.ts)。

## 现有代码的六个离线对照

使用 [shopifyDetails](../../../src/repositories/shopify-details.ts)、[renderGuide](../../../src/hommio/quikr-guide.ts) 和 [matchQuikrGuide](../../../src/hommio/quikr-interpret.ts)。模拟返回的翻译写死为 vanilla flavor，真实模型的可用性和质量未验证。本次六项断言全部复现当前行为。第 1 和第 4 项揭示质量缺口，不可用作新设计的验收标准。第 6 项只有可可口味资料。

```sh
node --import tsx --input-type=module <<'JS'
import { renderGuide } from './src/hommio/quikr-guide.ts'
import { matchQuikrGuide } from './src/hommio/quikr-interpret.ts'
import { shopifyDetails } from './src/repositories/shopify-details.ts'
import assert from 'node:assert/strict'
const make=(id,details)=>({id:'product:'+id,source:'product',title:'Demo '+id,details,url:''})
const a=make('A',shopifyDetails({options:[{name:'Flavor',values:['Vanilla','Mint']}],variants:{nodes:[]}}))
const b=make('B',['Serving suggestion: serve with vanilla ice cream.'])
const c=make('C',['Flavor: Cocoa'])
const qs=['有没有香草口味？','Do you have vanilla flavor?']
const mock=async()=>Response.json({choices:[{message:{content:JSON.stringify({intent:'search',query:'vanilla flavor'})}}]})
for(const [label,q,all,allowed,useMock,expected] of [
 ['中文，英文规格，禁用模型',qs[0],[a],[a],false,[]],
 ['英文，英文规格，禁用模型',qs[1],[a],[a],false,['product:A']],
 ['中文，固定模拟翻译',qs[0],[a],[a],true,['product:A']],
 ['英文，只有搭配建议',qs[1],[b],[b],false,['product:B']],
 ['中文，固定模拟翻译，香草商品不可见',qs[0],[a,c],[c],true,[]],
 ['中文，固定模拟翻译，无规格',qs[0],[c],[c],true,[]]
]){
const result=await matchQuikrGuide(renderGuide('dtc',all),allowed,q,useMock?'fake':'',mock)
console.log(JSON.stringify({label,found:result.found,items:result.results.map(x=>[x.id,x.evidence]),auto:result.autoNavigate}))
assert.deepEqual(result.results.map(x=>x.id),expected)
assert.equal(result.autoNavigate,false)
}
JS
```

## 本地输出

```jsonl
{"label":"中文，英文规格，禁用模型","found":false,"items":[],"auto":false}
{"label":"英文，英文规格，禁用模型","found":true,"items":[["product:A","Flavor: Vanilla, Mint"]],"auto":false}
{"label":"中文，固定模拟翻译","found":true,"items":[["product:A","Flavor: Vanilla, Mint"]],"auto":false}
{"label":"英文，只有搭配建议","found":true,"items":[["product:B","Serving suggestion: serve with vanilla ice cream."]],"auto":false}
{"label":"中文，固定模拟翻译，香草商品不可见","found":false,"items":[],"auto":false}
{"label":"中文，固定模拟翻译，无规格","found":false,"items":[],"auto":false}
```

## 后续验收应改变哪些结果

- 有可靠中英映射和可见香草规格时，第 1 项无需等待翻译模型也能确认口味。
- 第 4 项可作为搭配说明返回，不能作为香草口味商品。正确找到关键词与正确证明口味分别验证。
- 第 5 项不得泄漏不可见商品。第 6 项不能据此断定全品牌无货。
- 应再独立测结果显示、回传搜索编号、换人、重复提交、权限撤回、目录过期、旧版兼容以及分析中断时的服务可用性。以上均待实施及验收。
