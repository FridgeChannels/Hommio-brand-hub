-- Preserve the installed card eligibility and wallet scope checks.
do $migration$
declare
  definition text := pg_get_functiondef('public.hommio_toki_card_action(text,text,text,text,jsonb)'::regprocedure);
  previous text := 'h.subject=subject)';
begin
  if strpos(definition,previous)=0 then raise exception 'Expected recipe history check is missing'; end if;
  definition := replace(definition,previous,'lower(h.subject)=lower(p_data->>''recipeId''))');
  definition := replace(definition,'subject:=p_data->>''recipeId''','subject:=lower(p_data->>''recipeId'')');
  definition := replace(definition,'receipt.subject=p_data->>''recipeId''','lower(receipt.subject)=lower(p_data->>''recipeId'')');
  execute definition;
end $migration$;

-- Two open tickets for the same recipe meet again under the existing member lock.
-- Accept mixed-case IDs from awards saved by earlier versions.
do $migration$
declare
  definition text := pg_get_functiondef('public.hommio_toki_reserve(bigint,text,text,uuid,text)'::regprocedure);
  previous text := 'and subject=p_subject and (p_key in';
begin
  if strpos(definition,previous)=0 then raise exception 'Expected reservation check is missing'; end if;
  definition := replace(definition,previous,
    'and (subject=p_subject or (p_key=''complete_recipe'' and lower(subject)=lower(p_subject))) and (p_key in');
  execute replace(definition,'p_key in (''complete_recipe'',''monthly_nfc_goal'') and h.subject=p_subject',
    '(p_key=''complete_recipe'' and lower(h.subject)=lower(p_subject)) or (p_key=''monthly_nfc_goal'' and h.subject=p_subject)');
end $migration$;

-- Preserve the attempt on an early completion and report only a settled ledger award.
do $migration$
declare
  definition text := pg_get_functiondef('public.hommio_record_recipe_read(text,uuid,uuid)'::regprocedure);
  original_timing text := $old$if started is null or clock_timestamp()<started+interval '5 seconds'
    or clock_timestamp()>started+interval '15 minutes' then return null; end if;$old$;
  original_finish text := $old$jsonb_build_object('recipe_id',p_recipe));
  return jsonb_build_object('completed',true);$old$;
begin
  if strpos(definition,original_timing)=0 or strpos(definition,original_finish)=0 then
    raise exception 'Expected native recipe settlement is missing';
  end if;
  definition := replace(definition,original_timing,$new$if started is null or clock_timestamp()>started+interval '15 minutes' then return null; end if;
  if clock_timestamp()<started+interval '5 seconds' then
    return jsonb_build_object('retryAfterMs',greatest(1,ceil(extract(epoch from (started+interval '5 seconds'-clock_timestamp()))*1000)));
  end if;$new$);
  execute replace(definition,original_finish,$new$jsonb_build_object('recipe_id',p_recipe)) returning id into attempt;
  return jsonb_build_object('completed',true) || coalesce((
    select jsonb_build_object('reward',jsonb_build_object('state','credited','points',l.points))
    from public.hommio_point_ledger l where l.customer_id=owner_id and l.sn=p_sn
      and l.action_key='complete_recipe' and l.operation_id=attempt and l.points>0
  ),'{}'::jsonb);$new$);
end $migration$;
