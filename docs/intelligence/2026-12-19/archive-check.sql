begin;
do $$ declare
 sc uuid:='81196562-ac21-40b1-a328-ab0d48025405';test_sn text:='DEMO-P0A-COMMERCE'; t uuid:=gen_random_uuid();
 card_id uuid; old hi.permission; x jsonb;y jsonb; raw_text text:='  Is vanilla available?  '; key_name text:='p0a-quikr-'||sc||'-v1'; secret text;
begin
 select id into strict card_id from hi.subject where (customer_id,channel,scope_id,kind,hi.subject.sn)=(9017,'dtc',sc,'card',test_sn);
 select * into old from hi.permission where (customer_id,channel,scope_id,subject_id,purpose)=(9017,'dtc',sc,card_id,'archive') order by revision desc limit 1;
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,revision,policy_version,basis_ref,state,effective_at,available_at,expires_at,supersedes)
 values(9017,'dtc',sc,card_id,'archive',coalesce(old.revision,0)+1,'p0a-quikr-archive-v1',gen_random_uuid(),'allow',statement_timestamp(),statement_timestamp(),statement_timestamp()+interval '1 day',old.id);
 insert into storage.buckets(id,name,public) values('hommio-quikr-originals','hommio-quikr-originals',false) on conflict do nothing;
 if not exists(select from vault.decrypted_secrets where name=key_name) then perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),key_name);end if;
 select decrypted_secret into strict secret from vault.decrypted_secrets where name=key_name;
 x:=public.hommio_p0a_original(9017,test_sn,'demo',t,'text',raw_text,null,null,null,false);
 if x->>'state' is distinct from 'ready' or (select extensions.pgp_sym_decrypt(text_ciphertext,secret) from hi.utterance_source where id=(x->>'sourceId')::uuid) is distinct from raw_text then raise exception 'Raw text roundtrip failed: %',x;end if;
 if public.hommio_p0a_original(9017,test_sn,'demo',t,'text',raw_text,null,null,null,false)<>x then raise exception 'Retry did not return immutable source';end if;
 if public.hommio_p0a_original(9017,test_sn,'demo',t,'text','changed',null,null,null,false)->>'state' is distinct from 'conflict' then raise exception 'Changed text accepted';end if;
 t:=gen_random_uuid();
 x:=public.hommio_p0a_original(9017,test_sn,'demo',t,'audio',null,repeat('a',64),32,'audio/webm',false);
 if x->>'state' is distinct from 'pending' then raise exception 'Missing pending audio: %',x;end if;
 y:=public.hommio_p0a_original(9017,test_sn,'demo',t,'audio',null,repeat('a',64),32,'audio/webm',true);
 if y->>'state' is distinct from 'unavailable' then raise exception 'Missing audio falsely confirmed';end if;
 if public.hommio_p0a_original(9017,test_sn,'live',null,'capability',null,null,null,null,false)->>'state' is distinct from 'unavailable' then raise exception 'Cross-environment capability';end if;
end $$;
rollback;
