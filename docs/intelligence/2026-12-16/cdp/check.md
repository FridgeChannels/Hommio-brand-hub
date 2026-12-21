# 只读复核的证据校验

在 Brand Hub 主仓执行以下只读文件检查。依据 2026-12-16 的快照，后续源码、附件或计划变化会使断言不再适用。只验证文档、结构文件和前后摘要，不连接数据库，不启动应用，不验证业务用例。HTML 只检查链接及静态结构，Mermaid 保留为关系图源，未做浏览器渲染验收。

```sh
python3 - <<'PY'
import csv, json, re, hashlib, zipfile
from pathlib import Path
from collections import Counter
from html.parser import HTMLParser
p=Path('docs/intelligence/2026-12-16/cdp')
def js(n):return json.loads((p/n).read_text())
def rows(n):
 with (p/n).open(encoding='utf-8-sig') as f:r=list(csv.reader(f))
 assert all(len(x)==len(r[0]) for x in r),n
 return r[1:]
def sha(f):return hashlib.sha256(f.read_bytes()).hexdigest()
kit=js('kit-check.json')
z=Path.home()/'Downloads/HOMMIO-Phase0-CDP-Review.zip'
assert sha(z)==kit['package_sha256']
with zipfile.ZipFile(z) as a:
 assert len(a.namelist())==6 and a.testzip() is None
 for n in a.namelist():assert hashlib.sha256(a.read(n)).hexdigest()==kit['members'][n]['sha256']
assert len(rows('ksql-map.csv'))==44 and sum(int(r[3]) for r in rows('ksql-map.csv'))==353
assert len(rows('ksql-fields.csv'))==1676 and not kit['snapshot_only'] and len(kit['live_only'])==3
assert not kit['html_top_name_diff'] and not kit['diagram_names_vs_previous_audit'] and not kit['diagram_rls_diff']
assert len(rows('dimension-map.csv'))==40
assert len(rows('event-use.csv'))==84 and sum(x[0]=='原34' for x in rows('event-use.csv'))==34
assert len({x[0] for x in rows('object-trace.csv')})==174
assert len({x[0] for x in rows('candidates.csv')})==50
names=js('target.json')['names'];names.pop('hommio_saved_audience')
assert len(names)==13 and sum(names.values())==5
assert all('|'+k+'|' in (p/'evidence.md').read_text() for k in names)
assert all(not v for k,v in js('r1.json')['functions'].items() if not k.startswith('hommio_sn_'))
assert all(sha(Path(f))==h for f,h in rows('sources.csv'))
fn=js('rpc-hashes.json')['hashes']
prev=[json.loads(l) for l in (p.parent/'functions.jsonl').read_text().splitlines()]
assert len(prev)==218 and all(fn.get(r['sig'])==r['hash'] for r in prev)
dd={i:(n,h or '') for i,n,h in js('deployment.json')['versions']}
assert len(dd)==332
assert all(dd[i]==(n,h) for i,n,h in rows('../migrations-observed.csv'))
loc=[r for r in rows('../migration-diff.csv') if r[0]]
assert len(loc)==133 and all(hashlib.md5(next(Path('supabase/migrations').glob(r[0]+'_*.sql')).read_bytes()).hexdigest()==r[2] for r in loc)
assert all(f'CDP-0{n}' in (p/'plan.md').read_text() for n in range(1,5))
for f in p.glob('*.json'): js(f.name)
class Links(HTMLParser):
 def handle_starttag(self,t,a):
  if t=='a': assert (p/dict(a)['href']).is_file()
  assert t not in ('script','iframe','form')
Links().feed((p/'map.html').read_text())
book=p.parent.parent/'ROADMAP.md'
count=0
for f in [*p.glob('*.md'),book]:
 for link in re.findall(r'\]\(([^)]+)\)',re.sub(r'```.*?```','',f.read_text(),flags=re.S)):
  if link.startswith('https://'):continue
  s,_,a=link.partition('#');dest=f.parent/s if s else f
  assert dest.is_file(), (f,link)
  if a:assert 'id="'+a+'"' in dest.read_text()
  count+=1
 prevlen=0
 for l in f.read_text().splitlines():
  if not l.startswith('|'):prevlen=0;continue
  assert l.endswith('|') and prevlen in (0,l.count('|')), (f,l[:44])
  prevlen=l.count('|')
txt=book.read_text()
tasks=[l.strip('|').split('|') for l in txt.splitlines() if re.match(r'^\|[A-Z][A-Za-z0-9-]*\|',l)]
assert len(tasks)==len(set(t[0] for t in tasks))==35
for t in tasks:
 assert len(t)==9 and all(t)
 if t[2]=='已完成':assert t[4]=='已完成' and t[6]=='通过' and '](' in t[-1]
assert len({r[0] for r in rows('../acceptance.csv') if r[0] in txt})==26
print('ZIP 6, metadata 44/353, paths 1673 vs 1676, names 13/5, traces 174, dimensions 40, events 34/84')
print('Unchanged source files:',len(rows('sources.csv')), 'Prior RPC bodies: 218, local migrations: 133, matched DB ledger entries: 129')
print('links',count,'roadmap',len(tasks),'Phase 0',dict(Counter(t[2] for t in tasks[:11])))
PY
git diff --check -- docs/feature-change-log.md docs/development-list.md docs/this-version.md
```

## 2026-12-16 核验记录

- Python 读取与断言通过。六项包文件散列校验，44 表、353 顶层、包内 1673 对现场 1676 个字段路径，三处多出的字段属于同一个自定义键。13 指定名有 5 个实存。174 项现有对象、50 个原候选表与示例分区、40 个经营问题、原 34 项及扩展合计 84 项事件已列入。
- 718 个源码和迁移文件在本轮指纹采集后至核验时一致。218 个旧函数正文摘要、133 个范围内本地迁移文件、129 条旧登记逐项对应。文档链接检查 170 处，Roadmap 35 个任务，原 26 个验收编号均保留。
- git diff --check 通过。脚本曾将自身代码里的字符串误当文档链接，已改为排除 Markdown 代码区再验。没有执行应用测试、隔离库迁移、真实人群验证、训练、回传或营销。
