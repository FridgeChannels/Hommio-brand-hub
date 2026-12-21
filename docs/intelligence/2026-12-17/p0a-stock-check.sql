-- Parameter is a dedicated engineering card with two real browser submissions.
begin;
select set_config('hommio.stock_card',:'card_sn',true);
create temp view events as
 select r.id receipt,p.response_id,p.evidence_id,p.map_id,p.survey_id,p.definition_id,v.observed_at,v.available_at,v.valid_until,v.value_json,
   e.properties->>'operation_id' operation,e.id event,v.scope_id
 from hi.survey_proof p join hi.evidence v on (v.customer_id,v.channel,v.scope_id,v.id)=(p.customer_id,p.channel,p.scope_id,p.evidence_id)
 join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(p.customer_id,p.channel,p.scope_id,p.receipt_id)
 join public.hommio_event e on (e.customer_id,e.channel,e.id::text,e.name)=(r.customer_id,r.channel,r.source_key,'complete_survey')
 where (e.customer_id,e.channel,e.sn)=(9017,'dtc',current_setting('hommio.stock_card'));
create function pg_temp.stock(t timestamptz default null) returns jsonb language sql stable as $$
 select public.hommio_survey_declarations_by_sn(9017,'dtc',current_setting('hommio.stock_card'),t)->'stock'
$$;
do $$ declare a record; b record;
begin
 select * into strict a from events where value_json='"still_have_stock"';
 select * into strict b from events where value_json='"ready_to_restock"';
 if a.valid_until-a.observed_at<>interval '336 hours' or pg_temp.stock(a.available_at)#>>'{0,state}' is distinct from 'still_have_stock'
 or pg_temp.stock(b.observed_at) is distinct from '[]'::jsonb or pg_temp.stock()#>>'{0,state}' is distinct from 'ready_to_restock' then raise exception 'Time, pending or correction failure';end if;
 if public.hommio_survey_declarations_by_sn(9018,'dtc',current_setting('hommio.stock_card'),null) is not null
 or public.hommio_survey_declarations_by_sn(9017,'amazon',current_setting('hommio.stock_card'),null) is not null
 or has_function_privilege('authenticated','public.hommio_survey_declarations_by_sn(bigint,text,text,timestamptz)','execute') then raise exception 'Scope failure';end if;
 raise notice 'PASS real receipts %, %, historical answer, exact 14-day cap, async publication gap and corrected state',a.event,b.event;
end $$;
savepoint conflicting_map;
do $$ declare original hi.definition; alternate uuid; m hi.question_map;
begin
 select d.* into strict original from events e join hi.definition d on d.id=e.definition_id where e.value_json='"ready_to_restock"';
 insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,ttl,valid_from,description)
 values(original.customer_id,original.channel,original.scope_id,original.domain,original.namespace,original.code,original.version+1,original.subject_kind,original.data_type,original.allowed_uses,original.operators,original.rule_hash,original.schema_spec,original.ttl,statement_timestamp(),original.description) returning id into alternate;
 select x.* into strict m from events e join hi.question_map x on x.id=e.map_id where e.value_json='"ready_to_restock"';
 insert into hi.question_map(customer_id,channel,scope_id,survey_id,question_id,question_rev,option_key,value_code,definition_id,subject_kind,ttl,snapshot_hash,approved_at,reviewed_by)
 values(m.customer_id,m.channel,m.scope_id,m.survey_id,m.question_id,m.question_rev,m.option_key,'still_have_stock',alternate,m.subject_kind,m.ttl,m.snapshot_hash,statement_timestamp(),'local-conflict-test');
end $$;
select hi.publish_survey_declarations(100);
do $$begin if pg_temp.stock() is distinct from '[]'::jsonb then raise exception 'Contradictory stock mappings returned a current value';end if;end $$;
rollback to conflicting_map;
savepoint no_mapping;
update hi.question_map set withdrawn_at=statement_timestamp(),withdrawn_by='local-stock-test' where id=(select map_id from events where value_json='"ready_to_restock"');
do $$ begin if pg_temp.stock() is distinct from '[]'::jsonb then raise exception 'Old declaration resurfaced after mapping withdrawal';end if;end $$;
rollback to no_mapping;
savepoint expired;
update hi.evidence set observed_at=statement_timestamp()-interval '337 hours' where id=(select evidence_id from events where value_json='"ready_to_restock"');
do $$begin if pg_temp.stock() is distinct from '[]'::jsonb then raise exception 'Long grant extended the 14-day stock declaration';end if;end $$;
rollback to expired;
savepoint erased;
insert into hi.tombstone(customer_id,channel,scope_id,target_digest,purpose,epoch,cut_at,hold_until,reason,request_ref)
 select 9017,'dtc',scope_id,extensions.digest(receipt::text,'sha256'),'analysis',1,statement_timestamp(),statement_timestamp()+interval '1 day','local-test',gen_random_uuid() from events where value_json='"ready_to_restock"';
do $$ begin if pg_temp.stock() is distinct from '[]'::jsonb or exists(select from jsonb_array_elements(public.hommio_survey_declarations_by_sn(9017,'dtc',current_setting('hommio.stock_card'),null)->'statements') s where s->>'value'='ready_to_restock') then raise exception 'Erased receipt remained available';end if;end $$;
rollback to erased;
update hi.permission set revoked_at=statement_timestamp() where purpose='analysis' and subject_id in(select id from hi.subject where sn=current_setting('hommio.stock_card') and kind='card');
do $$ begin if pg_temp.stock() is distinct from '[]'::jsonb or pg_temp.stock((select min(available_at) from events)) is distinct from '[]'::jsonb then raise exception 'Revoked subject still readable';end if;
 raise notice 'PASS expired / mapping withdrawn / receipt removed / subject analysis revoked';end $$;
rollback;
