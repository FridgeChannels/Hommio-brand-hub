-- Only hommio_card_context can admit a boxless card (registered preview_channel).
-- Keep physical-card import checks and audience counts unchanged. Preview household
-- facts are empty; hommio_sn_facts merges only the verified session for this SN.
create or replace function public.hommio_member_home(p_sn text,p_tier text)
returns jsonb language sql stable set search_path='' as $$
 select public.hommio_for_you_scene(c.customer_id,c.channel,c.brand,c.sn,c.box_id,p_tier,
   case when exists(select from public.hommio_campaign k
     where (k.customer_id,k.channel)=(c.customer_id,c.channel) and k.status='published'
       and k.sn_groups is not null and now() between k.starts_at and k.ends_at)
     and (c.box_id is null or exists(select from public.hommio_sn_registered r
       where (r.customer_id,r.channel,r.sn)=(c.customer_id,c.channel,c.sn)))
     then public.hommio_sn_facts(c.customer_id,c.channel,c.sn) end,now(),null)
 from public.hommio_card_context(p_sn) c
$$;
