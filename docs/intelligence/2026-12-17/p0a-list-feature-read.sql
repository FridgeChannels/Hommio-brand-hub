begin read only;
select jsonb_pretty(to_jsonb(v)) from (
 select f.id feature,f.subject_id card,f.as_of,f.available_at,f.value_num,f.watermark,f.coverage,f.is_current,d.code,f.run_id,
 (select count(*) from hi.lineage l where l.customer_id=f.customer_id and l.scope_id=f.scope_id and l.feature_id=f.id) input_evidence,
 (select count(*) from hi.list_proof p join hi.evidence e on (p.customer_id,p.channel,p.scope_id,p.evidence_id)=(e.customer_id,e.channel,e.scope_id,e.id)
  where e.customer_id=f.customer_id and e.scope_id=f.scope_id and e.run_id=f.run_id) item_proofs,
 (select count(*) from hi.lineage l where l.customer_id=f.customer_id and l.scope_id=f.scope_id and l.feature_id=f.id and l.slot='list_cut') checkpoint_proofs
 from hi.feature f join hi.definition d on (f.customer_id,f.channel,f.scope_id,f.definition_id)=(d.customer_id,d.channel,d.scope_id,d.id)
 where f.customer_id=9017 and f.channel='dtc' and f.id='065f2b26-1892-4c07-9d59-291ba873960c'
) v;
rollback;
