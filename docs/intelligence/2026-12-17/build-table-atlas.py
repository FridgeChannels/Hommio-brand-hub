"""Render the joint H01/H02 register as a self-contained table explorer."""
import csv
import html
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / '2026-12-16'


def load(path, key):
    with path.open(encoding='utf-8-sig', newline='') as f:
        return {r[key]:r for r in csv.DictReader(f)}


def table_sql(paths):
    blocks = {}
    for path in paths:
        sql = re.sub(r'--[^\n]*', '', path.read_text())
        for stmt in map(str.strip,sql.split(';')):
            m = re.match(r'(create|alter) table ((?:hi|public)\.\w+)\b', stmt, re.I)
            idx = re.match(r'create (?:unique )?index (?:concurrently )?\w+\s+on ((?:hi|public)\.\w+)\b', stmt, re.I)
            if m or idx:
                name = (m[2] if m else idx[1]).lower()
                blocks.setdefault(name,[]).append((path.name,stmt+';'))
    return blocks


# Contract-only records. Types below are proposals pending stage-specific physical integration.
contracts = {
'channel_consent': 'K、id uuid、identity_id uuid、channel_type text、subscription_state text、source_revision text、effective_at/available_at/expires_at timestamptz、source_batch_id uuid；区分营销渠道订阅与站内用途许可。同账号、身份、渠道、来源版本幂等。',
'inference_input': 'K、result_evidence_id uuid、slot text、ordinal int、input_evidence_id 或 feature_id uuid、purpose text；每个实际推断输入一行。与 profile_selection_input 的采用候选、interpretation_input 的本轮输入分别核对，首次多输入推断前定约束。',
'profile_current':'读取参数为 K、subject_id、definition_id、purpose、业务/知识截止和当前读权限。返回采用值、来源、状态、有效区间与证据；选取结果源自 profile_selection 及其输入。参见 profile-member-read.sql。',
'member_current':'读取参数为 K、subject_id、group_id、purpose、双截止及当前读权限。返回当前可用资格、最后一次确认和新鲜度/覆盖；从 membership、member_change 及批次读取。参见 profile-member-read.sql。',
'order_revision':'K、id uuid、来源账号及订单/行标识 text、revision text、currency text、数量与金额 numeric、支付/取消/退款状态、effective_at/available_at timestamptz、source_batch_id uuid；同一来源交易修订去重，按窗口回算净额并保留无法匹配的交易。',
'brand_model_version':'customer_id bigint、id uuid、model_key text、version int、task_code/version、输入/输出合同与制品 digest bytea、artifact_ref text、runtime_version、state、创建/启用/退役时间。PK(customer_id,id)，模型名及版本在品牌内唯一。',
'brand_model_scope':'customer_id bigint、brand_model_version_id uuid、channel text、scope_id uuid、role text、local_dataset_id uuid 可空；复合主键含模型、域与 train/evaluate/serve 角色；同品牌域外键控制训练/评估/服务范围。',
'example_input':'K、example_id uuid、slot text、ordinal int，类型化引用实际 feature/evidence/receipt 等输入；组合主键按样本/槽位/序号，输入只选一种。保留可用时间、用途及可反查证据，防止未来数据进入训练。'}
base = table_sql([HERE/'candidate-foundation.sql',HERE/'candidate-profile-membership.sql'])
outbound = table_sql([HERE/'candidate-delivery.sql'])
pred = table_sql([HERE/'candidate-prediction.sql'])
arch = table_sql([OLD/'candidate-core.sql',OLD/'candidate-later.sql',OLD/'candidate-saved.sql'])
post = table_sql([HERE/'candidate-public-keys.sql',HERE/'candidate-product-scope-post.sql'])
inventory = load(HERE/'physical-impact.csv','对象')
impact = load(HERE/'exit-object-matrix.csv','对象')
phase = load(HERE/'commercial-scope.csv','对象')
public = load(OLD/'tables.csv','对象')
traces = load(OLD/'cdp/object-trace.csv','public 对象')
entries = []
for name, info in inventory.items():
    short = name.split('.')[1]
    evidence = impact[name]
    p = phase.get(name,{})
    fields = {}
    refs = []
    if info['证据分类']=='实库审计对象':
        row = public[short]
        group = row['领域']
        purpose = row['职责']
        maturity = '实库审计'
        trace = traces.get(short,{})
        fields = {k:v for k,v in row.items() if k in ('字段·类型·非空·默认值前150字','约束含外键','索引','触发器','视图来源','依赖视图','源码字面量·文件:行','本地定义版本:行','策略') and v}
        for k in ('库内读 FROM/JOIN','库内写·词法','两仓经已命中 RPC 调用'):
            if trace.get(k): fields[k]=trace[k]
        refs = ['public.'+v for v in re.findall(r'REFERENCES (?:public\.)?"?(\w+)"?\(',row['约束含外键'],re.I)]
        if name in post: fields['拟议修改（未在生产执行）']='\n'.join(s for _,s in post[name])
    else:
        group = evidence['职责']
        purpose = p['最小实现与首日证据']
        if name in base: blocks, maturity = base[name]+outbound.get(name,[]), '两批基础候选'
        elif name in outbound: blocks, maturity = outbound[name], 'P1 投递增量'
        elif name in pred: blocks, maturity = pred[name], 'P2 修订 SQL 草稿'
        elif name in arch: blocks, maturity = arch[name], ('分区示例' if short=='fact_202701' else '历史 SQL 草稿')
        else:
            blocks=[]
            maturity = '受控读取' if short in ('profile_current','member_current') else '字段合同'
            fields[maturity]=contracts[short]
        if blocks:
            for fname,statement in blocks:
                label='DDL · '+fname
                fields[label]=fields.get(label,'')+statement+'\n'
                refs.extend(re.findall(r'\breferences\s+((?:public|hi)\.\w+)',statement,re.I))
        fields['首次业务使用与验收']=p['建议首个业务时点']+'\n'+p['验收或恢复条件']
    fields['读写调用或拟定服务']=evidence['调用定位或拟定受控读写服务']
    fields['权限现状或边界']=evidence['实库表级权限或设计状态']
    fields['装入及恢复']=evidence['历史装入边界']+'\n'+evidence['停用与恢复验收']
    fields['来源与验证边界']=info['字段/键/调用证据']+'\n'+evidence['证据边界']
    entries.append(dict(name=name,group=group,purpose=purpose,stage=p.get('建议首个业务时点','原业务'),status=maturity,action=info['整体处置'],impact=info['影响范围'],refs=sorted(set(refs)),fields=fields))
assert len(entries)==len(impact)==253 and all(e['fields'] for e in entries)
template=(HERE/'table-atlas.template.html').read_text()
(HERE/'table-atlas.html').write_text(template.replace('__OBJECTS_JSON__',json.dumps(entries,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')))
print('Rendered',len(entries),'objects')
