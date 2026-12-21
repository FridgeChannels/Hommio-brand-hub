-- Run against a currently open, authorized test turn and its existing private trace.
begin;
select set_config('h08.card',:'card',true),set_config('h08.session',:'session',true),set_config('h08.trace',:'trace',true);
do $$
declare k constant bigint:=9017; sc constant uuid:='81196562-ac21-40b1-a328-ab0d48025405';
 card text:=current_setting('h08.card'); sess uuid:=current_setting('h08.session')::uuid;
 t hi.retrieval; snap jsonb; invalid jsonb; check_id uuid;
begin
 select * into strict t from hi.retrieval where (customer_id,channel,scope_id,id)=(k,'dtc',sc,current_setting('h08.trace')::uuid);
 snap:=hi.shadow_need_snapshot(k,'dtc',sc,card,sess);
 if snap->'need'->>'id' is distinct from t.interpretation_id::text then raise exception 'Current authorization required'; end if;
 if hi.record_shadow_retrieval(k,'dtc',sc,card,sess,'stale',t.model_id,t.rankings,0) is not null then raise exception 'Stale snapshot';end if;
 if hi.record_shadow_retrieval(9018,'dtc',sc,card,sess,snap->>'token',t.model_id,t.rankings,0) is not null then raise exception 'Cross-brand source';end if;
 invalid:=jsonb_set(t.rankings,'{keyword}',jsonb_build_array(gen_random_uuid()));
 begin
  perform hi.record_shadow_retrieval(k,'dtc',sc,card,sess,snap->>'token',t.model_id,invalid,0);
  raise exception 'Foreign candidate accepted';
 exception when raise_exception then if sqlerrm<>'Rank scope mismatch' then raise; end if; end;
 check_id:=hi.record_shadow_retrieval(k,'dtc',sc,card,sess,snap->>'token',t.model_id,t.rankings,0);
 if check_id is distinct from t.id then raise exception 'Duplicate run'; end if;
 update hi.model set state='retired' where scope_id=sc and id=t.model_id;
 if hi.record_shadow_retrieval(k,'dtc',sc,card,sess,snap->>'token',t.model_id,t.rankings,0) is not null then raise exception 'Retired model';end if;
end $$;
rollback;
