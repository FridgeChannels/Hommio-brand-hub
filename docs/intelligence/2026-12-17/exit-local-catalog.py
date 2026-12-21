"""Compare local ACL/RLS and object presence with the two saved target catalog captures."""
import csv
import importlib.util
import json
import re
from collections import Counter
from pathlib import Path

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('lab',here/'local-list-setup.py')
lab=importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
db=json.loads((here/'exit-local-http-installed.json').read_text())['db']
assert re.fullmatch(r'h02t_exit_[0-9a-f]{10}',db)
lab.require_local(db)
local=lab.query(db,"""select json_build_object('object',c.relname,'kind',c.relkind,'rls',c.relrowsecurity,'force',c.relforcerowsecurity,
 'policies',(select count(*) from pg_policy where polrelid=c.oid),
 'acl',(select string_agg(r||':'||coalesce((select string_agg(l,''
 order by i) from (values(1,'SELECT','r'),(2,'INSERT','i'),(3,'UPDATE','u'),(4,'DELETE','d')) as p(i,priv,l)
 where has_table_privilege(r,c.oid,priv)),''),',' order by r) from (values('anon'),('authenticated'),('service_role')) a(r)),
 'triggers',(select coalesce(json_agg(tgname order by tgname),'[]') from pg_trigger where tgrelid=c.oid and not tgisinternal))
 from pg_class c where relnamespace='public'::regnamespace and relkind in ('r','p','v','m')""")
actual={r['object']:r for r in map(json.loads,local.splitlines())}
old={r['n']:r for r in map(json.loads,(here.parent/'2026-12-16/catalog.jsonl').read_text().splitlines())}
target=json.loads((here/'exit-role-catalog.json').read_text())['objects']
counts=Counter()
with (here/'exit-local-target-diff.csv').open('w') as f:
    writer=csv.writer(f)
    writer.writerow(['对象','对比','有差异的项目','目标表级角色','本机表级角色','目标策略数','本机策略数','已审计但本机无同名触发器'])
    for obj in target:
        name=obj['object']; observed=actual.get(name);missing=[];diff=[]
        if not observed:status='本地未重建'
        else:
            missing=sorted({x.split('→')[0] for x in old[name]['triggers']}-set(observed['triggers']))
            for k,expected in [('kind',obj['relkind']),('rls',obj['rls']),('force',obj['force_rls']),
                               ('policies',obj['policy_count']),('acl',obj['table_privileges'])]:
                if observed[k]!=expected:diff.append(k)
            if missing:diff.append('trigger')
            status='发现差异' if diff else '所比目录项一致'
        counts[status]+=1
        writer.writerow([name,status,','.join(diff),obj['table_privileges'],observed['acl'] if observed else '',obj['policy_count'],observed['policies'] if observed else '',','.join(missing)])
print(dict(counts))
# Verify signatures after compiling function wrappers, historical ALTERs and the local PT409 patch.
routines = list(map(json.loads,(here.parent/'2026-12-16/functions.jsonl').read_text().splitlines()))
rows = lab.query(db,"""select p.oid::regprocedure,p.proname,md5(p.prosrc),p.prosecdef,p.provolatile,
  has_function_privilege('anon',p.oid,'execute'),has_function_privilege('authenticated',p.oid,'execute')
  from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f'""")
found = {parts[0]:parts for parts in map(lambda line:line.split('|'),rows.splitlines())}
summary=Counter()
with (here/'exit-local-rpc-evidence.csv').open('w') as out:
    writer=csv.writer(out)
    writer.writerow(['签名','原函数正文MD5','本地正文MD5','正文状态','definer/volatility及两客户端EXECUTE与快照一致'])
    for routine in routines:
        value=found.get(routine['sig'])
        if value:
            status='相同' if value[2]==routine['hash'] else ('本机PT409修订' if routine['n'] in ('hommio_edit_list','hommio_edit_kitchen_batch') else '差异')
            same = [value[3]=='t',value[4],value[5]=='t',value[6]=='t']==[routine['definer'],routine['vol'],routine['anon_exec'],routine['auth_exec']]
        else:status='未找到';same=False
        writer.writerow([routine['sig'],routine['hash'],value[2] if value else '',status,same]);summary[status]+=1
print('functions',dict(summary))
