"""Local shadow evaluation using approved shop titles. No external model, customer vectors or serving endpoint."""
import hashlib
import json
import re
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
STORE = '81196562-ac21-40b1-a328-ab0d48025405'
DB = '/private/tmp/hommio-p0a-db'
PROBE = 'vanilla cocoa oat breakfast'
TASKS = {'ready_to_reorder': ('buy again', 'product-title/v1'), 'needs_guidance': ('prepare', 'recipe-title/v1')}


def db(statement, **variables):
    args = [DB, '-v', 'scope='+STORE]
    for key, value in variables.items():
        args.extend(['-v', key+'='+value])
    return subprocess.check_output(args, input=statement.encode()).decode().strip()


def encode(texts):
    return json.loads(subprocess.check_output(['swift', '-module-cache-path', '/private/tmp/hommio-h08-module-cache',
        str(HERE/'p0a-h08-encoder.swift')], input=json.dumps(texts+[PROBE]).encode()))


def fingerprint(model):
    return hashlib.sha256(json.dumps(model['vectors'][-1], separators=(',', ':')).encode()).hexdigest()


def catalog():
    source = json.loads(db("""select jsonb_agg(jsonb_build_object('id',id,'text',clean_text,'hash',encode(content_hash,'hex')) order by id)
      from hi.shadow_document where (customer_id,channel,scope_id,language)=(9017,'dtc',:'scope','en');"""))
    probes = ['vanilla','cocoa','overnight oats','milk','qqzxxyy','香草','oat 香草']
    model = encode([r['text'] for r in source]+probes)
    vectors = model['vectors']
    for row, vector in zip(source, vectors):
        assert vector is not None
        row['vec'] = vector
    assert all(v is None for v in vectors[len(source)+4:-1])
    version = model['os']+'/en/'+str(model['revision'])
    digest = fingerprint(model)
    metadata = dict(version=version, fingerprint=digest, dims=str(model['dimensions']))
    changed = db("""begin;
      insert into hi.model(customer_id,channel,scope_id,provider,model_name,model_version,dimensions,metric,processor_version,probe_digest,state)
      values(9017,'dtc',:'scope','Apple NaturalLanguage','en-word',:'version',:dims,'cosine','ascii-mean-l2/v1',decode(:'fingerprint','hex'),'shadow')
      on conflict do nothing;
      with inserted as (insert into hi.embedding(customer_id,channel,scope_id,document_id,model_id,dimensions,vec,content_hash)
      select d.customer_id,d.channel,d.scope_id,d.id,m.id,m.dimensions,x.vec::text::public.vector,d.content_hash
      from jsonb_to_recordset(:'batch'::jsonb) x(id uuid,hash text,vec jsonb)
      join hi.shadow_document d on d.id=x.id and d.content_hash=decode(x.hash,'hex')
      join hi.model m using(customer_id,channel,scope_id)
      where (d.customer_id,d.channel,d.scope_id,d.language)=(9017,'dtc',:'scope','en')
        and (m.model_name,m.provider,m.model_version,m.processor_version,m.probe_digest,m.state)=
        ('en-word','Apple NaturalLanguage',:'version','ascii-mean-l2/v1',decode(:'fingerprint','hex'),'shadow')
      on conflict do nothing returning 1) select count(*) from inserted; commit;""",
      batch=json.dumps(source), **metadata)
    reports = []
    for query, vector in zip(probes[:4], vectors[len(source):]):
        ranks = db("""with allowed as materialized(select s.* from hi.shadow_embedding s join hi.model m
          on (s.customer_id,s.channel,s.scope_id,s.model_id)=(m.customer_id,m.channel,m.scope_id,m.id)
          where (s.customer_id,s.channel,s.scope_id,s.language)=(9017,'dtc',:'scope','en')
          and (m.model_version,m.processor_version,m.probe_digest)=( :'version','ascii-mean-l2/v1',decode(:'fingerprint','hex'))),
          objects as (select s.object_id,t.clean_text,min(s.vec <=> :'v'::public.vector) distance,
            max(ts_rank(s.terms,q)) filter(where s.terms @@ q) keyword_score
            from allowed s join hi.shadow_title_document t on
            (t.customer_id,t.channel,t.scope_id,t.object_id,t.object_revision,t.language)=(s.customer_id,s.channel,s.scope_id,s.object_id,s.object_revision,s.language),
            plainto_tsquery('simple',:'query') q group by s.object_id,t.clean_text),
          semantic as (select object_id,clean_text,row_number() over(order by distance,object_id) rank from objects),
          lexical as (select object_id,row_number() over(order by keyword_score desc,object_id) rank from objects where keyword_score is not null)
          select jsonb_agg(jsonb_build_object('title',s.clean_text,'exact',s.rank,'keyword',l.rank,'rrf',score)
          order by score desc,s.rank,s.object_id) from semantic s left join lexical l using(object_id)
          cross join lateral (select 1.0/(60+s.rank)+coalesce(1.0/(60+l.rank),0) score) f;""",
          query=query, v=json.dumps(vector), **metadata)
        reports.append({'probe':query, 'rows':json.loads(ranks)})
    assert len(source)==5 and all(len(r['rows'])==4 for r in reports)
    assert reports[1]['rows'][0]['title']=='Cocoa Oat Bites' and reports[2]['rows'][0]['title']=='Vanilla overnight oats'
    assert reports[3]['rows'][0]['title']=='Vanilla overnight oats' and reports[3]['rows'][0]['keyword']==1
    return {'model':version,'dimensions':model['dimensions'],'probeDigest':digest,'inserted':int(changed),
            'semanticInputs':'four reviewed titles and one reviewed recipe step','uncovered':['OOV','Chinese','mixed script'],'probes':reports}


def scoped_state(card, session):
    return json.loads(db("""select hi.shadow_need_snapshot(9017,'dtc',:'scope',:'card',:'session');""",card=card,session=session))


def demand(card,session):
    if not re.fullmatch(r'DEMO-P0A-PURPOSE-Q[A-Z0-9]+',card):
        raise ValueError('Engineering card required')
    started=time.monotonic()
    state=scoped_state(card,session)
    need=state['need']
    if not need:
        return {'status':'no_current_authorized_need'}
    if len(state['docs'])>64:
        return {'status':'catalog_requires_indexed_worker'}
    task,_=TASKS[need['task']]
    model=encode([task+' '+need['entity']])
    query=model['vectors'][0]
    if not query:
        return {'status':'unsupported_input'}
    version=model['os']+'/en/'+str(model['revision'])
    approved=[d for d in state['docs'] or [] if d['fingerprint']==fingerprint(model) and d['model_version']==version]
    def similarity(doc):
        vector=json.loads(doc['vec'])
        if len(query)!=len(vector):
            raise ValueError("Incompatible model dimensions")
        return sum(a*b for a,b in zip(query,vector))
    def best_objects(score):
        best={}
        for part in approved:
            obj=part['object_id']
            if obj not in best or score(part)>score(best[obj]): best[obj]=part
        return sorted(best.values(),key=lambda d:(-score(d),d['object_id']))
    order=best_objects(similarity)
    if not order:
        return {'status':'no_compatible_catalog'}
    if len({d['model'] for d in order})!=1:
        raise ValueError('Ambiguous model selection')
    terms=set(re.findall(r'[a-z]+',need['entity'].lower()))
    def coverage(doc):
        return len(terms.intersection(re.findall(r'[a-z]+',doc['clean_text'].lower())))
    keyword=[d for d in best_objects(coverage) if coverage(d)]
    def ids(rows): return [d['object_id'] for d in rows]
    exact_ids,lexical_ids=ids(order),ids(keyword)
    combined={obj:1/(61+rank) for rank,obj in enumerate(exact_ids)}
    for rank,obj in enumerate(lexical_ids): combined[obj]+=1/(61+rank)
    hybrid=sorted(exact_ids,key=lambda obj:(-combined[obj],exact_ids.index(obj)))
    ranks={'exact':exact_ids,'keyword':lexical_ids,'hybrid':hybrid}
    trace=db("""select hi.record_shadow_retrieval(9017,'dtc',:'scope',:'card',:'session',
      :'token',:'model',:'ranks',:'elapsed');""",card=card,session=session,token=state['token'],
      model=order[0]['model'],ranks=json.dumps(ranks),elapsed=str(round(1000*(time.monotonic()-started),2)))
    if not trace:
        return {'status':'source_changed'}
    return {'status':'shadow_catalog_match','interpretation':need['id'],'trace':trace,'task':need['task'],
            'titles':[d['title'] for d in order], 'applicableContent':[d['title'] for d in order if d['applicable']], 'purchaseEligibility':'unverified','consumerResultChanged':False}


def drain():
    # A separate local job may process a bounded batch. Consumer requests never wait for it.
    rows=json.loads(db("""select coalesce(jsonb_agg(to_jsonb(pending)),'[]') from (
      select c.sn,r.session_id from hi.interpretation i
      join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(i.customer_id,i.channel,i.scope_id,i.receipt_id)
      join hi.subject c on (c.customer_id,c.channel,c.scope_id,c.id)=(r.customer_id,r.channel,r.scope_id,r.primary_subject)
      join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.id)=(r.customer_id,r.channel,r.scope_id,r.session_id)
      where (r.customer_id,r.channel,r.scope_id,r.environment,r.source_kind)=(9017,'dtc',:'scope','demo','quikr_original')
      and c.sn ~ '^DEMO-P0A-PURPOSE-Q[A-Z0-9]+$' and i.state='resolved'
      and s.expires_at>statement_timestamp() and i.valid_until>statement_timestamp()
      and i.available_at<=statement_timestamp() and s.revoked_at is null
      and not exists(select from hi.receipt newer where
        (newer.customer_id,newer.channel,newer.scope_id,newer.session_id,newer.source_kind,newer.environment)=
        (r.customer_id,r.channel,r.scope_id,r.session_id,r.source_kind,r.environment) and
        (newer.occurred_at,newer.received_at,newer.id)>(r.occurred_at,r.received_at,r.id))
      and not exists(select from hi.retrieval done where (done.customer_id,done.channel,done.scope_id,done.interpretation_id,done.strategy_version)=
        (i.customer_id,i.channel,i.scope_id,i.id,'fragment-rrf/v1'))
      order by i.available_at desc limit 16) pending;"""))
    return [demand(row['sn'],row['session_id']) for row in rows]


if __name__=='__main__':
    if sys.argv[1:]==['catalog']: report=catalog()
    elif sys.argv[1:]==['--drain']: report=drain()
    else: report=demand(*sys.argv[1:])
    print(json.dumps(report,ensure_ascii=False,indent=2))
