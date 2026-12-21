begin;
do $$
declare r jsonb; s uuid; v uuid:=gen_random_uuid(); rule jsonb:='{"include":[{"metric":"pending","min":1}],"exclude":[]}';
begin
 select scope_id into strict s from hi.scope where customer_id=9017 and channel='dtc' and scope_id='81196562-ac21-40b1-a328-ab0d48025405';
 r:=public.hommio_card_groups(9017,s,'save',v,0,'Pending items',rule);
 if (r->>'version')::int is distinct from 1 then raise exception 'Version missing: %',r; end if;
 r:=public.hommio_card_groups(9017,s,'refresh',v,1,null,null);
 if not (r ?& array['included','excluded','unknown','changes','comparison']) then raise exception 'Missing denominators: %',r; end if;
 r:=public.hommio_card_groups(9017,s,'refresh',v,1,null,null);
 if (r->>'changes')::int<>0 then raise exception 'Repeat produced membership changes'; end if;
 r:=public.hommio_card_groups(9017,s,'preview',v,1,null,null);
 if jsonb_typeof(r->'members') is distinct from 'array' or not exists(select from jsonb_array_elements(r->'members') x where jsonb_array_length(x->'conditions')>0) then raise exception 'Missing member explanations';end if;
 r:=public.hommio_card_groups(9017,s,'history',v,1,null,null);
 if jsonb_typeof(r) is distinct from 'array' or jsonb_array_length(r)=0 then raise exception 'Missing change history';end if;
 if public.hommio_card_groups(9018,s,'list',null,null,null,null) is not null then raise exception 'Wrong brand'; end if;
 begin perform public.hommio_card_groups(9017,s,'save',v,0,'Conflict',rule); raise exception 'Expected conflict'; exception when serialization_failure then null; end;
 raise notice 'Saved v1, recomputed, replayed and checked brand isolation.';
end $$;
rollback;
