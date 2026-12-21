-- Run inside a rolled-back transaction on the full local Supabase stack.
do $check$
begin
 if not exists(select from storage.buckets where id='hommio-quikr-originals' and not public
  and file_size_limit=1048576 and allowed_mime_types @> array['audio/webm','audio/mp4','audio/ogg'])
 then raise exception 'Private pilot audio bucket with content limits missing';end if;
 if has_function_privilege('anon','public.hommio_p0a_original(bigint,text,text,uuid,text,text,text,integer,text,boolean)','execute')
 then raise exception 'Anonymous original submission contract exposed';end if;
end $check$;
