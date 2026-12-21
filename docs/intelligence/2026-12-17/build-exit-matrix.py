"""Build the Phase 0 access and recovery review from the two dated inventories."""
import csv
import json
import re
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
AUDIT = HERE.parent / "2026-12-16"
OUT = HERE / "exit-object-matrix.csv"


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


# Each row names the service operating the proposed interface. No SQL GRANT is implied.
groups = [
    ("scope market_route route control actor_grant", "品牌配置与登记", "配置受理服务；身份及读取网关按范围使用", "仅由经核店标、授权操作者与真实登记建立", "停用新路由，旧卡继续原路径；比对作用域、代次及所用登记"),
    ("subject binding external_identity permission channel_consent tombstone", "身份与用途", "核验/控制服务；用途校验网关", "自获准时点存依据；共享卡、登录前及历史个人归属须分别证明", "停签发、失效关联；重放撤销后旧代次不得恢复"),
    ("connection capability", "连接能力", "凭据管理与能力核验；同步服务只取获准操作", "从已核安装和权限观察开始；引用秘钥库", "停相应能力，轮换同账号不得复活撤销，不跨账号回填"),
    ("audit", "审计", "可信业务服务追加；独立审计读者", "不伪造旧审计", "按策略保留最少审计，普通角色禁止改写历史"),
    ("receipt receipt_use receipt_attribution fact fact_202701 opportunity", "收件及行为", "采集/归属服务；获准聚合或事实读服务", "首个稳定动作键和真实来源时间起；权威旧行仅可标明旧来源与覆盖", "停捕获与投影；按动作键核数，零重复事实，不合并多次真实手势"),
    ("utterance_source utterance_transcript", "原话原音", "原件接收与转写服务；有独立调阅权者", "按字节或逐字取证；转写与原件分存，缺失登记缺口", "用受控副本按摘要核验可读，按许可/期限处置，无原件不标已恢复"),
    ("list_delta list_proof", "清单差额与依据", "清单提交/核对服务；受权统计读者", "同卡稳定切点、当前清单和已提交操作；缺窗口不用零填补", "停增量，用最近完整检查点与真实操作重建；核同卡双端和原业务"),
    ("concept object object_revision variant attribute offer", "商品内容与供给", "目录/内容审核服务；本站服务和检索", "已核店铺目录及人工映射，规格/市场分别核实", "恢复上版审核值与可售证据，缺货及未知分别读回"),
    ("job run", "异步作业", "调度与受限执行器；审计读取执行证据", "从已提交来源水位启动，不合成人工完成记录", "停领取、失效租约；以相同键恢复，迟到 worker 不发布"),
    ("definition definition_input question_map", "定义及历史版本", "规则审核服务；画像、分群及处理器按版读", "导入审核版本，依赖与题号在适用范围内解析", "恢复已批准版本，旧结果继续指向计算时版本；循环拒绝"),
    ("interpretation interpretation_input interpretation_proof answer_basis", "问答与语义", "语义解析/答复记账；当轮服务、限权分析", "只引用本轮实际原件和获准上下文，保留当时窗口", "关闭解析后原服务可用，重跑固定输入，迟到解释不触发过时答复"),
    ("evidence feature lineage survey_proof external_proof inference_input profile_current profile_selection profile_selection_input", "画像与特征", "证据处理/属性裁决；档案服务经过用途检查", "按来源可用时间、归属、口径和真实输入生成；无依据返回未知", "沿引用找受影响字段，停止提供，重建并核对时点；保留历史裁决"),
    ("sync_batch external_campaign_version external_campaign_audience_version external_message_version group_ref campaign_group_ref", "外部同步与素材", "获准同步器；审核及资格服务", "按连接代次、范围和快照覆盖建立，不把未返回字段当清空", "停推进水位，按同范围重续或重新全扫；归档和更新分别留证"),
    ("segment membership membership_batch member_change member_current rule relation edge", "人群与关系", "规则/成员处理服务；有资格的业务读者", "明确关系依据，完整覆盖才可证明缺席；本地规则用当时真实输入", "按群版、有效/获知时间重放，保留最近事实；断页与退出分列"),
    ("content_publication", "站内发布", "品牌发布事务；For You 资格服务", "只导入实际批准版本；来源活动本身不构成发布", "停显或回用仍具资格的批准版；并发归档后不得重新出现"),
    ("model document embedding retrieval hit need_vector", "语义检索", "目录/模型任务；获准检索服务", "按实际模型、用途、对象及版本建索引；个人输入单验", "关闭检索或换回已验版本，可重建输入派生物；原件按策略保全"),
    ("evaluation strategy assignment decision candidate outcome order_revision", "推荐与商业效果", "策略与效果服务；品牌限域报表", "实际候选、展示/服务及权威结果独立，订单退款按修订", "停策略、恢复已有体验，订单修订和分母对账；历史决策不重发"),
    ("destination_mapping delivery delivery_attempt", "获准回传", "映射审批、发送及查证服务；品牌读最小回执", "获准后按首笔来源键入队；缺外发依据的历史不补发", "停领取，保留已发送及未知；用同键核验，远端清除需独立证据"),
    ("dataset example prediction brand_model_version brand_model_scope prediction_input example_input", "未来训练与预测", "品牌范围的训练/预测任务；授权产品读者", "有真实样本、观察窗和训练用途后才冻结；首期零训练", "停用模型及分数服务，按版本和授权追踪样本，不臆造标签"),
]


def diagrams(public, specs, rows):
    def graph(names, edges):
        labels = {label: f"g{i}" for i,label in enumerate(sorted(set(names)))}
        lines = ["```mermaid", "flowchart LR"]
        for label, identifier in labels.items():
            lines.append(f'  {identifier}["{label}"]')
        for (a,b), count in sorted(edges.items()):
            if a!=b:
                lines.append(f"  {labels[a]} -->|{count}| {labels[b]}")
        return "\n".join(lines+["```"])

    existing = Counter()
    for raw in (AUDIT/"catalog.jsonl").read_text().splitlines():
        obj = json.loads(raw)
        if obj["n"] not in public:
            continue
        for clause in obj["constraints"]:
            for target in re.findall(r'REFERENCES (?:public\.)?"?(\w+)"?\(', clause):
                if target in public:
                    existing[public[obj["n"]]["领域"],public[target]["领域"]] += 1
    planned = Counter()
    names = set()
    for filename in ("candidate-foundation.sql","candidate-profile-membership.sql","candidate-delivery.sql","candidate-product-scope-post.sql"):
        sql = re.sub(r"--[^\n]*", "", (HERE/filename).read_text())
        for stmt in sql.split(";"):
            table = re.match(r"\s*(?:create|alter) table (hi|public)\.(\w+)",stmt)
            if not table:
                continue
            domain = specs[table[2]][0] if table[1]=="hi" else "现有公共系统"
            names.add(domain)
            for schema, parent in re.findall(r"\breferences (hi|public)\.(\w+)",stmt):
                other = specs[parent][0] if schema=="hi" else "现有公共系统"
                names.add(other)
                planned[domain,other] += 1
    physical_tables = set()
    for filename in ("candidate-foundation.sql","candidate-profile-membership.sql","candidate-delivery.sql"):
        physical_tables.update(re.findall(r"^create table (hi\.\w+)",(HERE/filename).read_text(),re.M))
    disposition = Counter()
    for row in rows:
        layer = "现有公共系统" if row[2]=="目标目录实测" else "设计对象"
        if layer=="现有公共系统":
            category = public[row[0].split(".")[1]]["处置"]
        else:
            category = "现有缺件" if row[0].startswith("public.") else ("已列物理候选" if row[1] in names and row[0] in physical_tables else "其他设计或派生对象")
        disposition[layer,category] += 1
    outline = ["# Phase 0 三图", "与逐对象角色和恢复矩阵使用同一批清单。箭头由持有外键的模块指向被引用模块，数字是外键声明数。为可读性隐藏模块内自环。当前图使用 12 月 16 日字段审计的外键；12 月 17 日复查了对象与权限。目标图覆盖两批基表、可选 P1 投递及公共商品后置约束。", "## 现有公共系统",graph([r["领域"] for r in public.values()],existing), "## 目标物理依赖",graph(names,planned),"## 逐项处置",graph(set(x for pair in disposition for x in pair), disposition), "处置图按对象计数。一项属于一个处置。剩余后续设计名称、分区示例及读取合同列在[逐对象矩阵](exit-object-matrix.csv)。"]
    (HERE/"exit-diagrams.md").write_text("\n\n".join(outline)+"\n")


def main():
    public = {r["对象"]: r for r in read_csv(AUDIT / "tables.csv")}
    snapshot = json.loads((HERE / "exit-role-catalog.json").read_text())
    catalog = {r["object"]: r for r in snapshot["objects"]}
    assert public.keys() == catalog.keys()
    specs = {}
    for names, *spec in groups:
        for name in names.split():
            assert name not in specs, name
            specs[name] = spec
    design = {r["对象"]: r for r in read_csv(HERE / "commercial-scope.csv")}
    rows = []
    for r in read_csv(HERE / "physical-impact.csv"):
        obj = r["对象"]
        name = obj.split(".")[1]
        if r["证据分类"] == "实库审计对象":
            item, role = public[name], catalog[name]
            access = f"{role['owner']} / {role['table_privileges']} / RLS={role['rls']} / FORCE={role['force_rls']} / policies={role['policy_count']}"
            source = item["源码字面量·文件:行"] or item["函数词法命中·详见rpc.csv"] or "直接调用未定位，沿引用与视图复核"
            backfill = "保持原业务写入。" + item["可复用部分与限制"]
            restore = "原路径复测：" + item["影响面"] + "；比较行键、变更数、返回及角色可见性"
            if name in ("hommio_product","hommio_event","hommio_campaign"):
                restore += "；公共组合键先停新引用再评估撤回；保留原业务行"
            evidence = "exit-role-catalog.json / ../2026-12-16/tables.csv"
            row = (obj,item["职责"],"目标目录实测",access,source,backfill,restore,evidence,"表权限已取证；行级和恢复实测待 H02-T")
        elif obj == "public.hommio_saved_audience":
            row = (obj,"R1 保存的受众模板","缺件","目标目录无表","品牌受众管理，独立 R1","不从估算或内存样例补历史","保留已有编辑发布，隔离验保存重开及无权者拒绝","exit-baseline.json / ../2026-12-16/cdp/r1.json","R1 独立验证")
        else:
            domain,actor,backfill,restore = specs[name]
            row = (obj,domain,design[obj]["建议首个业务时点"],"目标库无 hi；角色为拟定分工",actor,backfill,restore,design[obj]["字段依据"],design[obj]["验收或恢复条件"]+"；真实执行待对应阶段")
        rows.append(row)
    assert {r[0] for r in rows if r[0].startswith("hi.")} == {"hi."+n for n in specs}
    assert len(rows) == len(set(r[0] for r in rows)) == len(public)+len(design)
    with OUT.open("w",encoding="utf-8-sig",newline="") as out:
        writer = csv.writer(out)
        writer.writerow(["对象","职责","状态或首用阶段","实库表级权限或设计状态","调用定位或拟定受控读写服务","历史装入边界","停用与恢复验收","证据索引","证据边界"])
        writer.writerows(rows)
    diagrams(public, specs, rows)
    print(f"{len(rows)} objects: {len(public)} current, {len(design)} proposed or deferred")


if __name__ == "__main__":
    main()
