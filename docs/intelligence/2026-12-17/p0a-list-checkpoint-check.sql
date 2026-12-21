begin;
set local statement_timeout='5s';
do $$
declare n int; c hi.subject; b uuid:=gen_random_uuid(); x jsonb; v jsonb; first_id uuid;
begin
 select s.* into strict c from hi.subject s where customer_id=9017 and sn='DEMO-P0A-QA' and kind='card' and revoked_at is null;
 select count(*) into n from public.hommio_list_item where customer_id=c.customer_id and sn=c.sn;
 x:=hi.list_checkpoint(9017,c.sn,b,'prepare');
 if x->>'state' is distinct from 'prepared' then raise exception 'checkpoint not prepared'; end if;
 -- A committed version change between preparation and the cut requires a fresh manifest.
 select id into strict first_id from public.hommio_list_item where customer_id=c.customer_id and sn=c.sn order by id limit 1;
 update public.hommio_list_item set revision=revision+1 where id=first_id;
 if hi.list_checkpoint(9017,c.sn,b,'reserve')->>'state' is distinct from 'changed' then raise exception 'stale manifest accepted'; end if;
 perform hi.list_checkpoint(9017,c.sn,b,'prepare');
 x:=hi.list_checkpoint(9017,c.sn,b,'reserve');
 if x->>'state' is distinct from 'reserved' or (x->>'items')::int<>n or (x->>'through')::bigint-(x->>'cut')::bigint<>n then raise exception 'invalid reservation: %',x; end if;
 if hi.list_sequence_head(c)<(x->>'through')::bigint then raise exception 'concurrent capture can enter reserved interval'; end if;
 -- A later edit must not change the already frozen baseline.
 update public.hommio_list_item set revision=revision+5 where id=first_id;
 v:=hi.list_checkpoint(9017,c.sn,b,'fill');
 if v->>'state' is distinct from 'complete' or hi.list_checkpoint(9017,c.sn,b,'fill') is distinct from v then raise exception 'completion replay failed'; end if;
 if not exists(select from hi.list_delta d join public.hommio_list_item i on i.id=d.item_id where d.checkpoint_id=(v->>'checkpoint')::uuid and i.id=first_id and i.revision=d.row_revision+5)
 or (select count(*) from hi.list_delta where checkpoint_id=(v->>'checkpoint')::uuid)<>n then raise exception 'lost frozen baseline'; end if;
 raise notice 'PASS changed manifest, staged range, future sequence fence, exact cut state, complete idempotence';
end $$;
rollback;

begin;
do $$
declare s text:='DEMO-P0A-QA'; b uuid:=gen_random_uuid(); x jsonb; p uuid; actor text;
begin
 foreach actor in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(actor,'hi.list_checkpoint(bigint,text,uuid,text)','execute') then raise exception 'worker exposed'; end if;
 end loop;
 if hi.list_checkpoint(9017,'DEMO-P0A-TRY',b,'prepare')->>'state'<>'unavailable'
 or hi.list_checkpoint(9018,s,b,'prepare')->>'state'<>'unavailable' then raise exception 'scope leaked'; end if;
 perform hi.list_checkpoint(9017,s,b,'prepare');
 x:=hi.list_checkpoint(9017,s,b,'reserve'); p:=(x->>'permission')::uuid;
 update hi.permission set revoked_at=clock_timestamp() where customer_id=9017 and id=p;
 if hi.list_checkpoint(9017,s,b,'fill')->>'state'<>'unavailable' or exists(select from hi.list_delta where checkpoint_id=(x->>'checkpoint')::uuid)
 then raise exception 'revoked checkpoint filled'; end if;
 raise notice 'PASS other brand, non-enrolled card, worker grants, withdrawal before fill';
end $$;
rollback;

-- Only the QA fixture in this rolled-back transaction. Empty is an observed complete state.
begin;
delete from public.hommio_list_item where customer_id=9017 and sn='DEMO-P0A-QA';
do $$
declare b uuid:=gen_random_uuid(); x jsonb;
begin
 perform hi.list_checkpoint(9017,'DEMO-P0A-QA',b,'prepare');
 perform hi.list_checkpoint(9017,'DEMO-P0A-QA',b,'reserve');
 x:=hi.list_checkpoint(9017,'DEMO-P0A-QA',b,'fill');
 if x->>'state' is distinct from 'complete' or x->>'items' is distinct from '0' or x->>'cut'<>x->>'through'
 or exists(select from hi.list_delta where checkpoint_id=(x->>'checkpoint')::uuid) then raise exception 'empty manifest miscounted'; end if;
 raise notice 'PASS empty complete checkpoint, no invented actions';
end $$;
rollback;
