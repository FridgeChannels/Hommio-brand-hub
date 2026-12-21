begin;
create or replace function hi.refresh_first_store_groups(k bigint,sc uuid)
returns integer language plpgsql set search_path='' as $$
declare g record; count_done integer:=0;
begin
 if not hi.p0a_store_on(k,sc,'live') then return 0; end if;
 for g in select distinct on(v.group_id) v.group_id,v.version from hi.card_group_version v
   where (v.customer_id,v.channel,v.scope_id)=(k,'dtc',sc) order by v.group_id,v.version desc loop
   begin
     perform public.hommio_first_store_groups(k,sc,'refresh',g.group_id,g.version,null,null);
     count_done:=count_done+1;
   exception when serialization_failure then null; -- Concurrent rule edit. Next pass uses its new version.
   end;
 end loop;
 return count_done;
end $$;
revoke all on function hi.refresh_first_store_groups(bigint,uuid) from public,anon,authenticated,service_role;
commit;
