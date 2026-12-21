# RM-01 · 长期进度入口文档验收

**2026-12-16 · Brand Hub 主仓 · 仅验收项目文档。** [返回 Roadmap](../ROADMAP.md)

原先按日期保存评估材料，未建立跨阶段的固定入口。首次在主仓运行 Python 存在性与结构检查，首条断言返回 `AssertionError: 缺少长期入口 docs/intelligence/ROADMAP.md`。随后新增入口，在项目标准、会话交接、开发清单、本版范围、功能记录和评估总览六处建立指向该入口的链接。

下列检查可从 Brand Hub 主仓复跑。动态文档后续会变化，以本页首版登记日期区分证据。链接和结构检查不能判断证据的业务真实性。任务交付仍需审阅实际结果。

```sh
python3 - <<'PY'
from pathlib import Path
from collections import Counter
import csv, re
root = Path('docs/intelligence')
book = root/'ROADMAP.md'
old = root/'2026-12-16'
text = book.read_text()
links = lambda x: re.findall(r'\]\(([^)]+)\)', x)
for dest in links(text):
    if dest.startswith(('https://', 'http://')):
        continue
    file, _, name = dest.partition('#')
    to = book.parent/file if file else book
    assert to.is_file(), dest
    if name:
        assert f'id="{name}"' in to.read_text(), dest
for src in ['AGENTS.md', 'docs/session-handoff.md', 'docs/development-list.md',
            'docs/this-version.md', 'docs/feature-change-log.md', old/'README.md']:
    p = Path(src)
    assert any((p.parent/x.partition('#')[0]).resolve() == book.resolve()
               for x in links(p.read_text()) if 'ROADMAP.md' in x), p
tasks = []
for line in text.splitlines():
    if not re.match(r'^\|[A-Z][A-Za-z0-9-]*\|', line):
        continue
    cells = [v.strip() for v in line.strip('|').split('|')]
    assert len(cells) == 9 and all(cells), line
    assert cells[2] in ['已完成','进行中','未开始','阻塞','待验证'], line
    if cells[2] == '已完成':
        assert cells[4] == '已完成' and cells[6] == '通过' and links(cells[8]), line
        assert cells[5] in ['已完成','不适用'] and cells[7] in ['已部署','不适用'], line
    tasks.append(cells)
ids = [row[0] for row in tasks]
assert len(ids) == len(set(ids))
cases = {row['编号'] for row in csv.DictReader((old/'acceptance.csv').open(encoding='utf-8-sig'))}
present = set(re.findall(r'\b[A-E]\d\d\b', ' '.join(' '.join(a[3:]) for a in tasks)))
assert not cases - present, cases - present
print(len(tasks), dict(Counter(t[2] for t in tasks)), len(cases), len(links(text)))
PY
git diff --check -- AGENTS.md docs/session-handoff.md docs/development-list.md docs/this-version.md docs/feature-change-log.md
```

## 2026-12-16 首版结果

|检查|结果|
|---|---|
|入口与追溯|6 个入口均指向同一文件，首版 Roadmap 的 60 个链接及页内锚点可定位|
|固定主线|另用 Python 对照五个阶段全称、P1 商业交付目标和八个栏目原顺序，均一致。五阶段任务分别为 10、10、4、6、4 项|
|任务与状态|34 个唯一编号，所有行九列齐全。已完成 2、进行中 3、待验证 1、阻塞 1、未开始 27。Phase 0 的 10 项中未开始 3 项|
|实际证据|仅 RM-01 文档与 H01 限定审计标记已完成。按既有存档核对，62 项只读预检结论一致，合成查询原反例 15 项、修订及独立查询 67 项符合。没有任何业务开发或生产部署完成标记|
|验收编号|[历史验收登记](acceptance.csv)中 26 个编号全部映射，原表各行仍为待执行。H01、H02a/b、H03a/b、H04、H05、H06a/b、H07、H08、H09、R1 均可定位|
|工作区保护|将 3 份追加文档按原始长度核对，另 3 份仅扣除本轮新插入段落后比 SHA-256，原内容全部保留。原计划和原验收表整文件摘要不变。上述复跑命令退出码均为 0，新增 Markdown 另核对行尾空白和换行|

检查仅针对文档及存档。未运行应用测试、访问真实业务页面、执行数据库迁移、触发外部同步、提交 Git 或发布。未将合成检查、已存在的其他业务成果和第三方送审记录算作 Intelligence 的实现或上线。
