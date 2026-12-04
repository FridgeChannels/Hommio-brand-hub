create function public.hommio_campaign_v11_rows(p_customer bigint,p_channel text,p_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  with campaigns as (
    select k.id,k.name,k.description,k.priority,k.status,k.revision,k.updated_at,k.starts_at,k.ends_at,k.draft_payload,k.sn_groups,k.sn_publish_summary,
      coalesce((select jsonb_agg(
        case r.kind when 'batch' then jsonb_build_object('kind','batch','boxId',r.box_id)
          else jsonb_build_object('kind','dimension','dimensionKey',r.dimension_key,'value',r.value) end
        order by r.kind,r.id)
        from public.hommio_audience_rule r where (r.customer_id,r.owner_type,r.owner_id)=(k.customer_id,'campaign',k.id)), '[]') as audience,
      coalesce((select jsonb_agg(jsonb_build_object('block_type',b.block_type,'payload',b.payload) order by b.sort,b.id)
        from public.hommio_content_block b where (b.customer_id,b.owner_type,b.owner_id)=(k.customer_id,'campaign',k.id)
          and b.block_type in ('hero','banner','survey_coupon_reward')), '[]') as blocks
    from public.hommio_campaign k where (k.customer_id,k.channel)=(p_customer,p_channel) and (p_id is null or k.id=p_id)
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'description',description,'priority',priority,'status',status,
    'revision',revision,'updatedAt',updated_at,'startsAt',starts_at,'endsAt',ends_at,'draft',draft_payload,'audience',audience,
    'blocks',blocks,'audienceGroups',sn_groups,'audienceSummary',sn_publish_summary,'audienceVersion',case when sn_groups is not null then 'sn-v1' end) order by updated_at desc nulls last,starts_at desc,id),'[]'::jsonb)
  from campaigns
$$;

revoke all on function public.hommio_campaign_v11_rows(bigint,text,uuid) from public,anon,authenticated;
grant execute on function public.hommio_campaign_v11_rows(bigint,text,uuid) to service_role;

create or replace function public.hommio_campaign_v11_list(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path='' as $$
  select public.hommio_campaign_v11_rows(p_customer,p_channel,null)
$$;
