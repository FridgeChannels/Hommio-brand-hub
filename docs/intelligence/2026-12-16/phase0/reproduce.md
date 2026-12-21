# 只读复现与证据说明

本次工具为主仓现有 Node v25.2.1、@electric-sql/pglite 0.6.1 和 Python 3。命令从 Hommio-brand-hub 主仓运行，无须启动服务。不要把下面的测试文件作为迁移。只在已审阅文件与[文件指纹](SHA256SUMS)一致时复现。从主仓核对可使用 `(cd docs/intelligence/2026-12-16/phase0 && LC_ALL=C LC_CTYPE=C LANG=C shasum -a 256 -c SHA256SUMS)`。

## 一　重放六组 SELECT

以下只对新的 PGlite 内存实例发出 WITH 查询。原候选保留预期失败。脚本对比失败编号并在任一异常时退出。输出对应 [replay-results.json](replay-results.json)。仅检查查询和建模假设，不是应用测试。没有 /api/hommio、网络请求、真实令牌或业务写入。

```sh
node <<'NODE'
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { PGlite } = require('@electric-sql/pglite')
const dir = 'docs/intelligence/2026-12-16/phase0'
async function verify() {
  const db = new PGlite('memory://')
  await db.waitReady
  try {
    const spec = [
      ['original-check',11,['03','04','05','06','07','08','09','10']],
      ['tightened-check',11,[]], ['list-replay',26,[]], ['baseline-check',12,[]],
      ['saved-read',18,['B11','B12','B13','B3','B4','B6','B7']],
      ['saved-guard',18,[]]
    ]
    for (const [name,n,expectedRed] of spec) {
      const sql = fs.readFileSync(dir+'/'+name+'.sql','utf8')
      const clean = sql.replace(/^--.*$/mg,'').trim()
      assert.match(clean,/^with\s/i)
      assert.doesNotMatch(clean,/\b(create|alter|drop|insert|delete|update|merge|truncate|grant|revoke|copy|call|do)\b/i)
      const {rows} = await db.query(sql)
      assert.equal(rows.length,n)
      const failures = rows.filter(x=>x.ok!==true).map(x=>x.test.split(' ')[0])
      assert.deepEqual(failures.sort(),expectedRed.sort())
      console.log(JSON.stringify({name,failures,rows}))
    }
  } finally { await db.close() }
}
verify().catch(e=>{console.error(e.message);process.exitCode=1})
NODE
```

- original-check 与 tightened-check 模拟 A1 的 list_change 分支。所有样本在同一个来源，未变化的键默认存在。两者都不证明真实外键生效。baseline-check 使用增补草案的 delta_origin 布尔表达式，检查点本身的真实性和外键需另验。
- list-replay 中 t 是观察顺序，seq 是卡锁分配的原始顺序，op 在批次时是父操作。第 17–18 步验证旧值不能覆盖新状态。第 21–23 步的 NULL 表示不可推断，新授权随后仅观察到一个条目。缺完整检查点不能对外宣称全量。跨月只验证幂等键不含月份，未安装真实分区。真实消费还须比对操作载荷摘要、并发租约和授权。
- saved-read 与 saved-guard 的 B1/B2 分别覆盖合法草稿优先和空条件回退，B3/B4/B6/B7/B11/B12/B13 是原候选漏过的残缺草稿。检查不含真实持久化、配置字典、时效性或旧模板实际编辑。

## 二　只解析候选增补

仅发协议 Parse 与 Sync，期待 13 个 ParseComplete。没有 Bind、Execute 或落库。语法结果不保证对象存在、外键可装、运行权限或时延达标。

```sh
node <<'JS'
const {PGlite,protocol:{serialize:s}}=require('@electric-sql/pglite'),fs=require('node:fs')
;(async()=>{const db=new PGlite('memory://');await db.waitReady
for (const f of ['phase0/candidate-integrity.sql']) {
let n=0, sql=fs.readFileSync('docs/intelligence/2026-12-16/'+f,'utf8').replace(/^--.*$/mg,'')
for(const text of sql.split(/;(?=(?:(?!\$\$)[\s\S])*(?:\$\$(?:(?!\$\$)[\s\S])*\$\$(?:(?!\$\$)[\s\S])*)*$)/).map(x=>x.trim()).filter(Boolean)){
let raw=await db.execProtocolRaw(Buffer.concat([s.parse({text}),s.sync()]),{syncToFs:false})
let buf=Buffer.from(raw);if(buf[0]!==49)throw Error(text.slice(0,80)+buf.toString('utf8').slice(0,300));else n++}
console.log(f,n,'ParseComplete')}
await db.close()})().catch(e=>{console.error(e.message);process.exitCode=1})
JS
```

## 三　目标库证据

目标由本地主仓静态配置与 Supabase 项目标识核对。通过已连接的 Supabase 工具执行独立 SELECT，未读取密钥或输出卡号、顾客资料、清单原文、受众规则。只读查询文件用于授权环境复查，执行前须核实目标与对象。时间戳不同，结果不是单一事务的一致快照。

|文件|保留的结果|解释|
|---|---|---|
|[原文件首条 pre 查询](../read-only.sql)|[62 行基线](../preflight.json)|本次与存档按顺序比较相同|
|[元数据和聚合](preflight.sql)|[目标结果](observed.json)|含实际签名、ACL、聚合及迁移摘要|
|[函数引用与另 3 版本](dependencies.sql)|[依赖结果](dependencies.json)|扫描限定名称，未执行函数|
|[购物清单名称比对](list-compare.sql)|[计数](list-compare.json)|既有维度一致性，不能验证未来语义准确率|
|[历史组筛选](history-count.sql)|[计数](history-count.json)|按主键与内部组 ID 比较，返回汇总数量，仅历史组|

[配对表](migration-check.csv)按[前次配对](../migration-diff.csv)的库版本取两份目标结果中的摘要。本地 SQL 与库侧 statements 按 LF 合并后的文本均删除 CR，再去掉首尾空格、LF 和制表符，比较 UTF-8 MD5。无正文或未配对分别列出。[函数对照](rpc-check.csv)只比较四个最后显式声明的 $$ 函数体与对应 prosrc。两类摘要都不能证明安全或行为等价。

## 四　工作区和验收范围

主仓用 `git status --short -b`、`git rev-parse HEAD`、`git diff --check -- docs/development-list.md docs/this-version.md docs/feature-change-log.md`。消费者端用 `git -C ../HommioUserExperience status --short -b` 和 `git -C ../HommioUserExperience rev-parse HEAD`。按原长度取三份文档的二进制前缀并比 SHA-256，见[追加前记录](prefixes.json)。新增候选均在 docs 下。未运行应用测试、构建、任何迁移、数据库写测试、性能测试或界面验收。未启动端口、连接外部业务 API、Git 提交或发布。
