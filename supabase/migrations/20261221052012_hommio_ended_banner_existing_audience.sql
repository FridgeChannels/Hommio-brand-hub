-- Preserve an already published group's own name when explicitly editing
-- an ended banner. New IDs, renamed groups and other banners still conflict.
do $migration$
declare
  routine regprocedure := 'public.hommio_validate_banner_audience_names(bigint,text,uuid,jsonb)'::regprocedure;
  definition text := pg_catalog.pg_get_functiondef(routine);
  original constant text := $old$and c.status in ('published','paused');$old$;
  updated constant text := $new$and (c.status in ('published','paused')
      or (c.status='ended' and p_data->'editEnded'='true'::jsonb));$new$;
begin
  if strpos(definition,updated)>0 then return; end if;
  if strpos(definition,original)=0 then raise exception 'Unexpected prior audience lookup in %',routine; end if;
  execute replace(definition,original,updated);
end $migration$;
