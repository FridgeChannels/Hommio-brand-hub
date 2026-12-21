-- Ended banners use the existing draft and publish paths. Keep the deployed
-- eligibility checks and function grants, including the open-ended survey fix.
do $migration$
declare
  routine regprocedure := 'public.hommio_change_campaign_config(bigint,text,text,uuid,integer,jsonb)'::regprocedure;
  definition text := pg_catalog.pg_get_functiondef(routine);
  guard constant text := $guard$if prior.status='ended' then raise exception 'Ended campaigns are read-only.' using errcode='55000'; end if;$guard$;
  replacement constant text := $guard$if prior.status='ended' then
      -- Only an explicit edit can save a draft or enter the validated publish branch.
      if p_action not in ('draft','publish') or (p_data->'editEnded') is distinct from 'true'::jsonb then
        raise exception 'Ended campaigns are read-only.' using errcode='55000';
      end if;
    end if;
    p_data:=p_data-'editEnded';$guard$;
begin
  if strpos(definition,replacement)>0 then return; end if;
  if strpos(definition,guard)=0 or strpos(definition,'ends<=greatest(starts,checked_at)')=0
      or strpos(definition,$check$prior.status not in ('published','paused')$check$)=0 then
    raise exception 'Unexpected ended campaign guard in %', routine;
  end if;
  execute replace(definition,guard,replacement);
end $migration$;
