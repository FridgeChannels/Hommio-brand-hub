-- After klaviyo-banner-pilot.sql, same transaction. A new source must not inherit that pilot card.
do $$
declare payload jsonb; rev integer; src jsonb; saved jsonb; g jsonb; facts jsonb:='{"klaviyo_segment":["routine"],"_available_klaviyo_segment":["cozy","routine"]}';
begin
 select source_snapshot-'sn'-'requiredGroup'||'{"campaignId":"general","name":"General"}'::jsonb into strict src
 from public.hommio_klaviyo_banner_source where customer_id=1 and source_campaign_id='activityB';
 saved:=public.hommio_import_klaviyo_banner(1,src);
 if (public.hommio_import_klaviyo_banner(1,src)->>'id') is distinct from saved->>'id' then raise exception 'Duplicate';end if;
 select draft_payload->'audienceGroups'->0 into strict g from public.hommio_campaign where id=(saved->>'id')::uuid;
 perform set_config('hommio.audience_context','{"owner":1,"sn":"SHARED-LOCAL"}',true);
 if g ? 'pilotSn' or public.hommio_sn_group_match(facts,g,null) is not true then raise exception 'General audience unavailable';end if;
 if public.hommio_sn_group_match(jsonb_set(facts,'{klaviyo_segment}','["routine","cozy"]'),g,null) then raise exception 'Exclusion';end if;
 if public.hommio_sn_group_match(jsonb_set(facts,'{_available_klaviyo_segment}','["routine"]'),g,null)
   then raise exception 'Unknown exclusion treated as false';end if;
 if public.hommio_sn_group_match('{}',g,null) then raise exception 'Unknown qualified';end if;
 perform set_config('hommio.audience_context','{"owner":2,"sn":"SHARED-LOCAL"}',true);
 if public.hommio_sn_group_match(facts,g,null) then raise exception 'Cross brand admission';end if;
 perform set_config('hommio.audience_context','{"owner":1,"sn":"SHARED-LOCAL"}',true);
 select draft_payload,revision into strict payload,rev from public.hommio_campaign where id=(saved->>'id')::uuid;
 payload:=jsonb_set(payload,'{banner,imageUrl}','"https://shop.example/qa.png"');
 set constraints hommio_imported_banner_audience deferred;
 perform public.hommio_change_sn_campaign(1,'dtc','publish',(saved->>'id')::uuid,rev,payload);
 set constraints hommio_imported_banner_audience immediate;
 if not exists(select from public.hommio_klaviyo_banner_results(1,'demo') where banner_id=(saved->>'id')::uuid and impressions=0 and clicks=0)
   then raise exception 'Missing or inflated general version';end if;
 update public.customer_klaviyo_config set segment_account_id='other' where customer_id=1;
 if public.hommio_sn_group_match(facts,g,null) then raise exception 'Other account accepted';end if;
end $$;
