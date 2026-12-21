begin;
create function pg_temp.missing_result_partition() returns trigger language plpgsql as $$
begin
 if current_setting('hommio.fixture_missing_result',true)='yes' then raise check_violation using message='test missing result partition'; end if;
 return new;
end $$;
create trigger p0a_test_missing_partition before insert on hi.fact for each row execute function pg_temp.missing_result_partition();
create function pg_temp.unavailable_job() returns trigger language plpgsql as $$
begin
 if current_setting('hommio.fixture_failed_job',true)='yes' then raise insufficient_privilege using message='fixture queue unavailable'; end if;
 return new;
end $$;
create trigger p0a_test_job before insert on hi.job for each row execute function pg_temp.unavailable_job();
do $$
declare
 brand constant bigint:=9017; card constant text:='DEMO-P0A-QA';
 h text:=encode(extensions.gen_random_bytes(32),'hex'); other text:=encode(extensions.gen_random_bytes(32),'hex');
 op uuid:=gen_random_uuid(); item uuid:=gen_random_uuid(); old uuid;
 snapshot_now jsonb; rawtext text:='  Vanilla test  '; v jsonb; req jsonb; hashes jsonb; stored uuid;
begin
 select coalesce(jsonb_object_agg(id,revision),'{}') into hashes from public.hommio_list_item where customer_id=brand and sn=card;
 req:=jsonb_build_object('expected',hashes,'changes',jsonb_build_array(jsonb_build_object('action','add','id',item,'label',btrim(rawtext),'kitchen','{"manual":"","sources":[]}'::jsonb)),'target',item,'intent','add');
 v:=public.hommio_manual_list_submit(brand,card,h,'open',null,null,null);
 if v->>'state' is distinct from 'enabled' then raise exception 'guest session missing'; end if;
 perform public.hommio_manual_list_submit(brand,card,other,'open',null,null,null);
 v:=public.hommio_manual_list_submit(brand,card,h,'archive',op,rawtext,req);
 if v->>'archive' is distinct from 'ready' then raise exception 'original not ready'; end if;
 stored:=(v->>'receipt')::uuid;
 if not exists(select from hi.utterance_source where receipt_id=stored and digest=extensions.digest(rawtext,'sha256')) then raise exception 'wrong original'; end if;
 v:=public.hommio_manual_list_submit(brand,card,h,'apply',op,rawtext,req);
 if v->>'state' is distinct from 'applied' then raise exception 'apply %',v; end if;
 if not exists(select from hi.list_delta where receipt_id=stored and item_id=item and batch_id=op) then raise exception 'missing actual child'; end if;
 if public.hommio_manual_list_submit(brand,card,h,'apply',op,rawtext,req) is distinct from v then raise exception 'unstable retry'; end if;
 if public.hommio_manual_list_submit(brand,card,other,'apply',op,rawtext,req)->>'state' is distinct from 'unavailable' then raise exception 'other device read receipt'; end if;
 if public.hommio_manual_list_submit(brand,card,h,'apply',op,rawtext||' ',req)->>'state' is distinct from 'key_conflict' then raise exception 'changed bytes'; end if;
 -- A typed rename cannot be used to mark an item purchased.
 select coalesce(jsonb_object_agg(id,revision),'{}') into snapshot_now from public.hommio_list_item where customer_id=brand and sn=card;
 v:=public.hommio_manual_list_submit(brand,card,h,'apply',gen_random_uuid(),rawtext,
   jsonb_build_object('intent','rename','expected',snapshot_now,'target',item,'changes',jsonb_build_array(
    jsonb_build_object('action','edit','id',item,'label',btrim(rawtext),'revision',1,'purchased',true,'kitchen','{"manual":"","sources":[]}'::jsonb))));
 if v->>'state' is distinct from 'unavailable' or (select purchased from public.hommio_list_item where id=item) then raise exception 'manual input changed purchase status'; end if;
 old:=gen_random_uuid();
 perform public.hommio_manual_list_submit(brand,card,h,'archive',old,rawtext,req);
 if public.hommio_manual_list_submit(brand,card,h,'apply',old,rawtext,req)->>'state' is distinct from 'conflict' then raise exception 'stale list'; end if;
 if exists(select from public.hommio_list_operation where operation_id=old) then raise exception 'stale parent'; end if;
 if has_function_privilege('authenticated','public.hommio_manual_list_submit(bigint,text,text,text,uuid,text,jsonb)','execute')
   or has_function_privilege('anon','public.hommio_manual_list_submit(bigint,text,text,text,uuid,text,jsonb)','execute') then raise exception 'client can invoke writer'; end if;
 if not exists(select from hi.job where receipt_id=stored and status='queued') then raise exception 'failed to enqueue authorized work'; end if;
 -- Roll back the optional delta and use together if the queue rejects the job.
 op:=gen_random_uuid();item:=gen_random_uuid();
 select coalesce(jsonb_object_agg(id,revision),'{}') into hashes from public.hommio_list_item where customer_id=brand and sn=card;
 req:=jsonb_set(jsonb_set(jsonb_set(req,'{expected}',hashes),'{target}',to_jsonb(item)),'{changes,0,id}',to_jsonb(item));
 perform set_config('hommio.fixture_failed_job','yes',true);
 v:=public.hommio_manual_list_submit(brand,card,h,'apply',op,rawtext,req);
 if v->>'state' is distinct from 'applied' or v->>'captured' is distinct from 'false' then raise exception 'queue blocked business'; end if;
 stored:=(v->>'receipt')::uuid;
 if exists(select from hi.list_delta where receipt_id=stored) or exists(select from hi.receipt_use where receipt_id=stored and purpose='analysis') then raise exception 'partial capture'; end if;
 v:=public.hommio_manual_list_submit(brand,card,h,'archive',op,rawtext,req);
 if v->>'archive' is distinct from 'ready' or (v->>'receipt')::uuid<>stored then raise exception 'late archive duplicated business'; end if;
 perform set_config('hommio.fixture_failed_job','no',true);
 update hi.permission set revoked_at=now() where customer_id=brand and policy_version in ('local-original-demo-v2','local-list-analysis-v1');
 op:=gen_random_uuid();item:=gen_random_uuid();
 select coalesce(jsonb_object_agg(id,revision),'{}') into hashes from public.hommio_list_item where customer_id=brand and sn=card;
 req:=jsonb_set(jsonb_set(jsonb_set(req,'{expected}',hashes),'{target}',to_jsonb(item)),'{changes,0,id}',to_jsonb(item));
 if public.hommio_manual_list_submit(brand,card,h,'archive',op,rawtext,req)->>'archive' is distinct from 'unavailable' then raise exception 'no archive basis'; end if;
 perform set_config('hommio.fixture_missing_result','yes',true);
 v:=public.hommio_manual_list_submit(brand,card,h,'apply',op,rawtext,req);
 if v->>'state' is distinct from 'applied' or v->>'captured' is distinct from 'false' then raise exception 'business lost or unauthorized capture'; end if;
 if public.hommio_manual_list_submit(brand,card,h,'status',op,null,null) is distinct from v then raise exception 'could not recover authoritative parent'; end if;
 stored:=(v->>'receipt')::uuid;
 if exists(select from hi.utterance_source where receipt_id=stored) or exists(select from hi.job where receipt_id=stored) or exists(select from hi.list_delta where receipt_id=stored)
 then raise exception 'unauthorized downstream material'; end if;
 raise notice 'PASS two sessions, raw bytes, parent/child/delta, identical retry, changed bytes, stale conflict, RPC roles, isolated purposes, job, parent recovery during projection failure';
end $$;
rollback;
