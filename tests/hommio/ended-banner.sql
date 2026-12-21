-- Use the test workspace's existing uploaded image. No changes persist.
begin;
do $test$
declare
  brand bigint := 826;
  asset text;
  campaign uuid;
  rev integer;
  payload jsonb;
  result jsonb;
begin
  select image_url into strict asset from public.hommio_campaign_banner_asset
    where customer_id=brand and channel='dtc' limit 1;
  payload:=jsonb_build_object('creationKey',gen_random_uuid(),'name','Ended Banner QA',
    'startsAt',now()-interval '1 day','endsAt',now()+interval '1 day','priority',3,
    'audienceMode','all','audience','[]'::jsonb,'banner',jsonb_build_object(
      'imageUrl',asset,'alt','QA','destinationType','activity','url','https://example.org/'));
  result:=public.hommio_change_campaign(brand,'dtc','publish',null,null,payload);
  campaign:=(result->>'id')::uuid;
  result:=public.hommio_change_campaign(brand,'dtc','end',campaign,(result->>'revision')::integer,'{}');
  rev:=(result->>'revision')::integer;
  payload:=payload||jsonb_build_object('name','Edited QA');
  begin
    perform public.hommio_change_campaign(brand,'dtc','draft',campaign,rev,payload);
    raise exception 'Implicit draft allowed';
  exception when sqlstate '55000' then null; end;
  payload:=payload||jsonb_build_object('editEnded',true);
  result:=public.hommio_change_campaign(brand,'dtc','draft',campaign,rev,payload);
  if not exists(select from public.hommio_campaign where id=campaign and status='ended'
      and name='Ended Banner QA' and draft_payload->>'name'='Edited QA' and not (draft_payload ? 'editEnded') and revision>rev)
    then raise exception 'Draft changed published data or missing'; end if;
  begin
    perform public.hommio_change_campaign(brand,'dtc','publish',campaign,rev,payload);
    raise exception 'Stale revision accepted';
  exception when sqlstate '55000' then null; end;
  rev:=(result->>'revision')::integer;
  begin
    perform public.hommio_change_campaign(brand,'dtc','resume',campaign,rev,'{}');
    raise exception 'Ended banner resumed';
  exception when sqlstate '55000' then null; end;
  begin
    perform public.hommio_change_campaign(brand,'dtc','publish',campaign,rev,payload||jsonb_build_object('endsAt',now()-interval '1 hour'));
    raise exception 'Expired publish accepted';
  exception when sqlstate '22023' then null; end;
  perform public.hommio_change_campaign(brand,'dtc','publish',campaign,rev,payload);
  if not exists(select from public.hommio_campaign where id=campaign and status='published'
      and name='Edited QA' and draft_payload is null) then raise exception 'Republish failed'; end if;
end $test$;
rollback;
