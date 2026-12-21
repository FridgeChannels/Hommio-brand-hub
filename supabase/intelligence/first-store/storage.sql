-- Paired with p0a-v1/originals.sql. This step provisions no retailer permission or enrollment.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('hommio-quikr-originals','hommio-quikr-originals',false,1048576,array['audio/webm','audio/mp4','audio/ogg'])
on conflict(id) do nothing;
do $$begin
 if not exists(select from storage.buckets where id='hommio-quikr-originals' and not public
 and file_size_limit=1048576 and allowed_mime_types @> array['audio/webm','audio/mp4','audio/ogg']
 and allowed_mime_types <@ array['audio/webm','audio/mp4','audio/ogg']) then
 raise exception 'Existing original bucket needs independent configuration review';end if;
end $$;
