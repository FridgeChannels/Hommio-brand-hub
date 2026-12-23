-- Unavailable segment/tier selections are editable draft data. Preserve the batch
-- check here. Estimates and publication still require hommio_sn_validate_scope.
create or replace function public.hommio_sn_check_draft_scope() returns trigger language plpgsql set search_path='' as $$
begin
  perform public.hommio_validate_batch_scope(new.customer_id,new.channel,new.draft_payload->'audienceGroups',true);
  return new;
end $$;

-- Imported banners must retain the source's targeting restrictions. Do not offer
-- a detached copy that could accidentally broaden the audience.
create or replace function public.hommio_campaign_v11_list(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(item||jsonb_build_object('sourceRestricted',exists(
    select from public.hommio_klaviyo_banner_source s
    where (s.customer_id,s.channel,s.campaign_id)=(p_customer,p_channel,(item->>'id')::uuid)
  )) order by ord),'[]'::jsonb)
  from jsonb_array_elements(public.hommio_campaign_v11_rows(p_customer,p_channel,null)) with ordinality r(item,ord)
$$;
revoke all on function public.hommio_campaign_v11_list(bigint,text) from public,anon,authenticated;
grant execute on function public.hommio_campaign_v11_list(bigint,text) to service_role;
