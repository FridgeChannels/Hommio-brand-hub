-- Simulate legacy identical audience names on a temporary ended banner.
begin;
do $test$
declare
  brand bigint:=826;
  campaign uuid;
  rev integer;
  groups jsonb;
  payload jsonb;
begin
  select c.sn_groups into strict groups from public.hommio_campaign c
    where c.customer_id=brand and c.channel='dtc' and c.status='published'
      and c.ends_at<now() and jsonb_array_length(c.sn_groups)=1
      and c.sn_groups#>>'{0,id}' is not null limit 1;
  insert into public.hommio_campaign (customer_id,channel,name,starts_at,ends_at,priority,status,sn_groups)
    values (brand,'dtc','Ended audience QA',now()-interval '1 day',now()+interval '1 day',3,'ended',groups)
    returning id,revision into campaign,rev;
  payload:=jsonb_build_object('editEnded',true,'name','Edited QA','audienceMode','groups',
      'audienceVersion','sn-v1','audienceGroups',groups,'priority',3);
  begin
    perform public.hommio_change_sn_campaign(brand,'dtc','draft',campaign,rev,
        jsonb_set(payload,'{audienceGroups,0,id}',to_jsonb(gen_random_uuid())));
    raise exception 'Another group reused a taken name';
  exception when unique_violation then null; end;
  perform public.hommio_change_sn_campaign(brand,'dtc','draft',campaign,rev,payload);
  if not exists(select from public.hommio_campaign where id=campaign and status='ended'
     and draft_payload->'audienceGroups'=groups) then raise exception 'Original group was lost'; end if;
end $test$;
rollback;
