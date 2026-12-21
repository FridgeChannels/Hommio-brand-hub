begin;
do $$
declare
 card constant text:='DEMO-P0A-QA'; h text:=encode(extensions.gen_random_bytes(32),'hex');
 other text:=encode(extensions.gen_random_bytes(32),'hex');
 item uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); it2 uuid:=gen_random_uuid();
 old jsonb; req jsonb; v jsonb; result jsonb; next_b uuid; n int;
begin
 perform public.hommio_manual_list_submit(9017,card,h,'open',null,null,null);
 perform public.hommio_manual_list_submit(9017,card,other,'open',null,null,null);
 select coalesce(jsonb_object_agg(id,revision),'{}') into old from public.hommio_list_item where customer_id=9017 and sn=card;
 req:=jsonb_build_object('expected',old,'changes',jsonb_build_array(jsonb_build_object('action','add','id',item,'label','Fixture oats','kitchen','{"manual":"","sources":[]}'::jsonb),
 jsonb_build_object('action','add','id',it2,'label','Fixture beans','kitchen','{"manual":"","sources":[]}'::jsonb)));
 v:=public.hommio_manual_list_submit(9017,card,h,'batch',b,null,req);
 if v->>'state' is distinct from 'applied' or v->>'captured' is distinct from 'true' then raise exception 'batch capture failed: %',v; end if;
 if public.hommio_manual_list_submit(9017,card,h,'batch',b,null,req) is distinct from v then raise exception 'retry changed result'; end if;
 if public.hommio_manual_list_submit(9017,card,other,'batch_status',b,null,null)->>'state' is distinct from 'unavailable' then raise exception 'leaked receipt'; end if;
 if public.hommio_manual_list_submit(9017,card,h,'batch',b,null,jsonb_set(req,'{changes,0,label}','"changed"'))->>'state' is distinct from 'key_conflict' then raise exception 'reused key'; end if;
 if public.hommio_manual_list_submit(9017,card,h,'batch',gen_random_uuid(),null,req)->>'state' is distinct from 'conflict' then raise exception 'stale expected accepted'; end if;
 select count(*) into n from hi.list_delta d join public.hommio_list_operation c on (c.customer_id,c.sn,c.operation_id)=(d.customer_id,d.sn,d.operation_id)
 where d.batch_id=b and d.child_ordinal in (0,1) and d.before_open is null and d.after_open and c.request->>0=d.item_id::text;
 if n<>2 then raise exception 'missing true children'; end if;
 select count(*) into n from hi.fact f join hi.list_delta d on (d.customer_id,d.channel,d.scope_id,d.receipt_id)=(f.customer_id,f.channel,f.scope_id,f.receipt_id)
 where d.batch_id=b and f.action_id=d.operation_id and f.parent_receipt=(v->>'receipt')::uuid and f.event_name='list_item_changed'
 and f.properties=jsonb_build_object('action',d.action,'item_id',d.item_id,'revision',d.row_revision,'before_open',d.before_open,'after_open',d.after_open,'ordinal',d.child_ordinal);
 if n<>2 then raise exception 'expected two child facts, got %',n; end if;
 select coalesce(jsonb_object_agg(id,revision),'{}') into old from public.hommio_list_item where customer_id=9017 and sn=card;
 -- One invalid child must leave the other intact.
 req:=jsonb_build_object('expected',old,'changes',jsonb_build_array(jsonb_build_object('action','remove','revision',1,'id',item),
 jsonb_build_object('action','remove','revision',8,'id',it2)));
 next_b:=gen_random_uuid();
 result:=public.hommio_manual_list_submit(9017,card,h,'batch',next_b,null,req);
 if result->>'state' is distinct from 'conflict' or not exists(select from public.hommio_list_item where id=item) or exists(select from hi.list_delta where batch_id=next_b) then raise exception 'partial batch'; end if;
 update hi.permission set revoked_at=now() where customer_id=9017 and policy_version='local-list-analysis-v1';
 next_b:=gen_random_uuid();
 v:=public.hommio_manual_list_submit(9017,card,h,'batch',next_b,null,jsonb_set(req,'{changes,1,revision}','1'));
 if v->>'state' is distinct from 'applied' or v->>'captured' is distinct from 'false'
 or exists(select from hi.list_delta where batch_id=next_b) or exists(select from public.hommio_list_item where id in (item,it2))
 then raise exception 'analysis blocked business or persisted changes without permission'; end if;
 raise notice 'PASS two actual children, stable retry, other session, changed request, stale version, atomic conflict, analysis denied';
end $$;
rollback;
