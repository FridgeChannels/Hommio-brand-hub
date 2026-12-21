begin;
do $$
declare j hi.job; out_json jsonb; f hi.feature; n int;
begin
 select * into strict j from hi.job where customer_id=9017 and channel='dtc' and job_type='list_checkpoint'
 and status='done' and watermark->>'sn'='DEMO-P0A-QA' order by created_at desc limit 1;
 out_json:=hi.publish_list_checkpoint_count(9017,j.scope_id,j.id);
 if out_json->>'state' is distinct from 'published' or hi.publish_list_checkpoint_count(9017,j.scope_id,j.id) is distinct from out_json then raise exception 'unstable publication'; end if;
 select * into strict f from hi.feature where customer_id=9017 and id=(out_json->>'feature')::uuid;
 select count(*) into n from hi.list_delta where checkpoint_id=j.receipt_id and after_open;
 if f.value_num is distinct from n or f.is_current or f.coverage<>'known' or f.subject_id<>(j.watermark->>'card')::uuid
 or f.as_of<>(j.watermark->>'captured_at')::timestamptz or f.watermark<>(j.watermark->>'through')::bigint then raise exception 'invalid historical feature'; end if;
 if (select count(*) from hi.lineage where feature_id=f.id)<>(j.watermark->>'items')::integer+1 then raise exception 'missing input evidence'; end if;
 if hi.publish_list_checkpoint_count(9018,j.scope_id,j.id)->>'state' is distinct from 'unavailable' then raise exception 'brand scope'; end if;
 update hi.permission set revoked_at=clock_timestamp() where customer_id=9017 and id=f.permission_id;
 if hi.publish_list_checkpoint_count(9017,j.scope_id,j.id)->>'state' is distinct from 'unavailable' then raise exception 'revoked replay'; end if;
 raise notice 'PASS evidence and feature counts, stable publication, brand and revoked purpose, historical only';
end $$;
rollback;

begin;
do $$
declare j hi.job; d hi.list_delta; resp jsonb;
begin
 select * into strict j from hi.job where customer_id=9017 and channel='dtc' and job_type='list_checkpoint'
 and status='done' and watermark->>'sn'='DEMO-P0A-QA' and (watermark->>'items')::int>0 order by created_at desc limit 1;
 select * into strict d from hi.list_delta where checkpoint_id=j.receipt_id order by card_sequence limit 1;
 update hi.receipt set expires_at=received_at+interval '1 microsecond' where customer_id=9017 and id=d.receipt_id;
 resp:=hi.publish_list_checkpoint_count(9017,j.scope_id,j.id);
 if resp->>'state' is distinct from 'incomplete' then raise exception 'partial returned a number'; end if;
 raise notice 'PASS expired item makes coverage incomplete';
end $$;
rollback;

begin;
delete from public.hommio_list_item where customer_id=9017 and sn='DEMO-P0A-QA';
do $$
declare b uuid:=gen_random_uuid(); x jsonb; v jsonb; sc uuid;
begin
 perform hi.list_checkpoint(9017,'DEMO-P0A-QA',b,'prepare'); perform hi.list_checkpoint(9017,'DEMO-P0A-QA',b,'reserve');
 x:=hi.list_checkpoint(9017,'DEMO-P0A-QA',b,'fill');
 select scope_id into strict sc from hi.job where id=b and customer_id=9017;
 v:=hi.publish_list_checkpoint_count(9017,sc,b);
 if v->>'open' is distinct from '0' or v->>'state' is distinct from 'published'
 or (select count(*) from hi.lineage where feature_id=(v->>'feature')::uuid)<>1 then raise exception 'missing proof for empty zero'; end if;
 raise notice 'PASS verified zero with independent checkpoint evidence';
end $$;
rollback;
