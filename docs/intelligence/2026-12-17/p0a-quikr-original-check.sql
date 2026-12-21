-- Local isolated engineering card with synthetic archive permission only.
begin;
do $$
declare
  t uuid:=gen_random_uuid(); a jsonb; b jsonb; source hi.utterance_source;
  words text:=E'  Vanilla?\n香草  '; keytext text; n bigint;
begin
  a:=public.hommio_quikr_original(9017,'dtc','DEMO-P0A-QA',t,'text',words,null,null,null,false);
  if a->>'state' is distinct from 'ready' then raise exception 'original text missing'; end if;
  b:=public.hommio_quikr_original(9017,'dtc','DEMO-P0A-QA',t,'text',words,null,null,null,false);
  if a is distinct from b then raise exception 'receipt changed on retry'; end if;
  select * into strict source from hi.utterance_source where id=(a->>'sourceId')::uuid;
  select decrypted_secret into strict keytext from vault.decrypted_secrets where name=source.key_version;
  if extensions.pgp_sym_decrypt(source.text_ciphertext,keytext)<>words or source.digest<>extensions.digest(convert_to(words,'UTF8'),'sha256')
    or source.expires_at<>source.captured_at+interval '12 months' then raise exception 'original or lifetime changed'; end if;
  select count(*) into n from hi.receipt_use where receipt_id=source.receipt_id;
  if n<>1 then raise exception 'unexpected purposes'; end if;
  b:=public.hommio_quikr_original(9017,'dtc','DEMO-P0A-QA',t,'text','other',null,null,null,false);
  if b->>'state' is distinct from 'conflict' then raise exception 'changed content accepted'; end if;
  b:=public.hommio_quikr_original(1,'dtc','DEMO-P0A-QA',t,'text',words,null,null,null,false);
  if b->>'state' is distinct from 'unavailable' then raise exception 'wrong tenant accepted'; end if;
  b:=public.hommio_quikr_original(9017,'dtc','DEMO-P0A-QA',gen_random_uuid(),'audio',null,repeat('ab',32),100,'audio/webm',false);
  if b->>'state' is distinct from 'pending' then raise exception 'missing pending audio'; end if;
  if exists(select from hi.utterance_source where id=(b->>'sourceId')::uuid and verified_at is not null) then raise exception 'unverified audio ready'; end if;
  update hi.permission set revoked_at=now() where id=(select permission_id from hi.receipt where id=source.receipt_id);
  b:=public.hommio_quikr_original(9017,'dtc','DEMO-P0A-QA',t,'text',words,null,null,null,false);
  if b->>'state' is distinct from 'unavailable' then raise exception 'revoked evidence still accepted'; end if;
  if has_table_privilege('authenticated','hi.utterance_source','select') or has_table_privilege('anon','hi.utterance_source','select') then
    raise exception 'client may read raw originals'; end if;
  if has_function_privilege('authenticated','public.hommio_quikr_original(bigint,text,text,uuid,text,text,text,integer,text,boolean)','execute') then raise exception 'unexpected client role'; end if;
  raise notice 'PASS original bytes; one receipt and use; stable retry; conflict; tenant; pending audio; revocation; client roles';
end $$;
rollback;
