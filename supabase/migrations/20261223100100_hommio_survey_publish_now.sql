-- A saved draft may have no start. Assign the database time only on explicit
-- immediate publication, under the existing revision lock and validation.
do $patch$
declare
  definition text := pg_get_functiondef('public.hommio_change_survey(bigint,text,text,uuid,integer,jsonb)'::regprocedure);
  original text := 'update public.hommio_survey set lifecycle_state=desired where id=new_id returning * into chosen;';
begin
  if strpos(definition,original)=0 then
    raise exception 'Unexpected survey lifecycle. Check installed survey migrations.';
  end if;
  execute replace(definition,original,$q$
    update public.hommio_survey set lifecycle_state=desired,
      starts_at=case when p_action='publish' and phase='draft' and starts_at is null
        and p_data->'startImmediately'='true'::jsonb then checked_at else starts_at end
    where id=new_id returning * into chosen;$q$);
end $patch$;
