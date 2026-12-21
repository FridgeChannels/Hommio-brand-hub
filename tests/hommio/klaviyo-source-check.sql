-- General fixture is published, account is reconnected by klaviyo-verified-link.sql.
do $$
declare
 src record; job record; g jsonb; facts jsonb:='{"klaviyo_segment":["routine"],"_available_klaviyo_segment":["cozy","routine"]}';
begin
 select * into strict src from public.hommio_klaviyo_banner_source where customer_id=1 and source_campaign_id='general';
 g:=src.source_snapshot->'requiredGroup';
 perform set_config('hommio.audience_context','{"owner":1,"sn":"SHARED-LOCAL"}',true);
 if has_function_privilege('authenticated','public.hommio_check_banner_sources()','execute') then raise exception 'public'; end if;
 select * into strict job from public.hommio_check_banner_sources() where banner=src.campaign_id;
 if public.hommio_sn_group_match(facts,g,null) then raise exception 'unchecked';end if;
 if not public.hommio_record_banner_check(job.banner,job.rev,job.started,src.source_snapshot-'requiredGroup'-'sn',false)
  then raise exception 'save';end if;
 -- The read is a separate SQL statement, as it is in a consumer request.
 if not public.hommio_sn_group_match(facts,g,null) then raise exception 'valid';end if;
 if public.hommio_record_banner_check(job.banner,job.rev,job.started,null,true) then raise exception 'old response';end if;
 update hi.banner_check set checked_at=now()-interval '16 minutes' where banner=job.banner;
 if public.hommio_sn_group_match(facts,g,null) then raise exception 'stale';end if;
 if not public.hommio_record_banner_check(job.banner,job.rev,clock_timestamp(),src.source_snapshot||'{"excluded":[]}',false)
  then raise exception 'save audience change';end if;
 if public.hommio_sn_group_match(facts,g,null) then raise exception 'audience change';end if;
 if public.hommio_record_banner_check(job.banner,job.rev,clock_timestamp(),src.source_snapshot,false) then raise exception 'reactivation';end if;
 delete from hi.banner_check where banner=job.banner;
 perform public.hommio_record_banner_check(job.banner,job.rev,clock_timestamp(),src.source_snapshot||'{"title":"New promotion"}',false);
 if public.hommio_sn_group_match(facts,g,null) then raise exception 'creative';end if;
 delete from hi.banner_check where banner=job.banner;
 perform public.hommio_record_banner_check(job.banner,job.rev,clock_timestamp(),null,false);
 if public.hommio_sn_group_match(facts,g,null) then raise exception 'unknown';end if;
 perform public.hommio_record_banner_check(job.banner,job.rev,clock_timestamp(),src.source_snapshot,false);
 if not public.hommio_sn_group_match(facts,g,null) then raise exception 'recovered';end if;
 if not public.hommio_record_banner_check(job.banner,job.rev,clock_timestamp(),null,true)
  then raise exception 'save archived';end if;
 if public.hommio_sn_group_match(facts,g,null) then raise exception 'archived';end if;
 if public.hommio_record_banner_check(job.banner,job.rev+1,clock_timestamp(),src.source_snapshot,false) then raise exception 'obsolete';end if;
end $$;
