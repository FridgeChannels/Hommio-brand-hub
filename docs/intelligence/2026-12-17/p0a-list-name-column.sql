-- Install before updating the two local writers and the checkpoint function.
begin;
create or replace function hi.list_label_key(label text) returns text language sql immutable strict set search_path='' as $$
 select lower(btrim(regexp_replace(label,'[[:space:]]+',' ','g')));
$$;
revoke all on function hi.list_label_key(text) from public,anon,authenticated,service_role;
alter table hi.list_delta add column if not exists after_label_key_v1 bytea
 check(after_label_key_v1 is null or (after_digest is not null and octet_length(after_label_key_v1)=32));
comment on column hi.list_delta.after_label_key_v1 is 'Version 1 normalized label SHA-256 for the committed post-action state; null when unavailable. Tenant-scoped analysis evidence only.';
commit;
