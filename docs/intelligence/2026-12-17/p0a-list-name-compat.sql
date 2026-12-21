\set ON_ERROR_STOP on
begin;
do $$ declare batch_id_to_test uuid:=gen_random_uuid(); v jsonb; c uuid; n bigint;
begin
 perform hi.list_checkpoint(9017,'DEMO-P0A-QA',batch_id_to_test,'prepare');
 v:=hi.list_checkpoint(9017,'DEMO-P0A-QA',batch_id_to_test,'reserve');
 c:=(v->>'checkpoint')::uuid;
 if c is null or v ? 'label_keys_v1' then raise exception 'reserve failed/private keys exposed';end if;
 -- Represents an older worker that reserved its complete list before the key was introduced.
 update hi.job set watermark=watermark-'label_keys_v1' where customer_id=9017 and id=batch_id_to_test;
 v:=hi.list_checkpoint(9017,'DEMO-P0A-QA',batch_id_to_test,'fill');
 if v->>'state' is distinct from 'complete' then raise exception 'old reserve failed to finish';end if;
 select count(*) into n from hi.list_delta where customer_id=9017 and checkpoint_id=c and after_label_key_v1 is null;
 if n=0 or n<>(v->>'items')::int then raise exception 'unproven keys reconstructed';end if;
end $$;
rollback;

begin;
do $$ declare batch_id_to_test uuid:=gen_random_uuid(); v jsonb; cut uuid; item uuid; oldkey bytea;
begin
 perform hi.list_checkpoint(9017,'DEMO-P0A-QA',batch_id_to_test,'prepare');
 v:=hi.list_checkpoint(9017,'DEMO-P0A-QA',batch_id_to_test,'reserve');cut:=(v->>'checkpoint')::uuid;
 select id,extensions.digest(hi.list_label_key(label),'sha256') into strict item,oldkey from public.hommio_list_item
 where customer_id=9017 and sn='DEMO-P0A-QA' order by id limit 1;
 update public.hommio_list_item set label='Rollback newer name' where customer_id=9017 and id=item;
 v:=hi.list_checkpoint(9017,'DEMO-P0A-QA',batch_id_to_test,'fill');
 if v->>'state' is distinct from 'complete' or v ? 'label_keys_v1' or not exists(select from hi.list_delta
 where customer_id=9017 and checkpoint_id=cut and item_id=item and after_label_key_v1=oldkey) then raise exception 'baseline read a newer name';end if;
end $$;
rollback;
