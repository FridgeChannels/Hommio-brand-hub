-- Use the existing brand catalog and a complete, unique product-name match.
create function public.hommio_dtc_discovery_product(p_customer bigint, p_title text, p_body text)
returns uuid language sql stable set search_path = '' as $$
  with post_text as (
    select
      ' ' || btrim(regexp_replace(lower(coalesce(p_title, '')), '[^[:alnum:]]+', ' ', 'g')) || ' ' as title,
      ' ' || btrim(regexp_replace(lower(coalesce(p_body, '')), '[^[:alnum:]]+', ' ', 'g')) || ' ' as body
  ), matches as (
    select item.id
    from public.hommio_product item
    cross join post_text post
    cross join lateral (
      select btrim(regexp_replace(lower(item.title), '[^[:alnum:]]+', ' ', 'g')) as name
    ) normalized
    where item.customer_id = p_customer and item.channel = 'dtc'
      and item.status is distinct from 'draft' and item.status is distinct from 'archived'
      and normalized.name <> ''
      and (strpos(post.title, ' ' || normalized.name || ' ') > 0
        or strpos(post.body, ' ' || normalized.name || ' ') > 0)
    limit 2
  )
  select case when count(*) = 1 then (array_agg(id))[1] end from matches;
$$;

revoke all on function public.hommio_dtc_discovery_product(bigint,text,text) from public, anon, authenticated, service_role;
grant execute on function public.hommio_dtc_discovery_product(bigint,text,text) to service_role;

create or replace function public.hommio_finish_community_discovery(p_run uuid, p_lease uuid, p_posts jsonb, p_failed boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare
  setting public.hommio_community_setting%rowtype;
  run public.hommio_community_discovery_run%rowtype;
  inserted integer;
begin
  -- Settings and runs are locked in the same order as the edit operation.
  select s.* into setting from public.hommio_community_setting s
    join public.hommio_community_discovery_run r on (r.customer_id,r.channel) = (s.customer_id,s.channel)
    where r.id = p_run for update of s;
  select * into run from public.hommio_community_discovery_run where id = p_run for update;
  if not found or run.status <> 'running' or run.lease_token is distinct from p_lease or run.lease_until <= now() then
    return jsonb_build_object('error', 'lease');
  end if;

  if not setting.enabled or setting.discovery_revision <> run.criteria_revision then
    update public.hommio_community_discovery_run set status = 'superseded', finished_at = now(), lease_token = null, lease_until = null
      where id = p_run;
    return jsonb_build_object('status','superseded');
  end if;
  if p_failed then
    update public.hommio_community_discovery_run set status = 'failed', finished_at = now(), lease_token = null, lease_until = null
      where id = p_run;
    return jsonb_build_object('status','failed');
  end if;

  with matched as (
    select distinct on (p.source_url) p.*, coalesce(item.id, case
      when run.scheduled_on is not null and p.product_id is null
      then public.hommio_dtc_discovery_product(run.customer_id, p.title, p.body)
    end) as matched_product
    from jsonb_array_elements(p_posts) with ordinality as candidates(p, position)
    cross join lateral jsonb_to_record(candidates.p) as p(platform text, source text, source_url text, title text, body text,
      author text, image_url text, posted_at timestamptz, topics text[], product_id uuid,
      author_display_name text, author_avatar_url text)
    left join public.hommio_product item on (item.id, item.customer_id, item.channel) = (p.product_id, run.customer_id, run.channel)
    where (run.criteria->'platforms') ? p.platform and lower(p.platform) = p.source
      and p.source_url like 'https://%' and nullif(btrim(p.body),'') is not null
      and (
        jsonb_array_length(run.criteria->'accounts') = 0 or exists (
          select from jsonb_array_elements_text(run.criteria->'accounts') as a(handle) where lower(a.handle) = lower(p.author)
        )
      )
      and (
        jsonb_array_length(run.criteria->'keywords') + jsonb_array_length(run.criteria->'hashtags') = 0
        or exists (
          select from jsonb_array_elements_text(run.criteria->'keywords') as k(term)
          where strpos(lower(concat_ws(' ',p.title,p.body,p.source_url)),lower(k.term)) > 0
        )
        or exists (
          select from jsonb_array_elements_text(run.criteria->'hashtags') as h(tag), unnest(p.topics) as t(topic)
          where lower(h.tag) = '#' || lower(t.topic)
        )
      )
    order by p.source_url, (p.author_display_name is not null) desc, (p.author_avatar_url is not null) desc, candidates.position
  ), enriched as (
    update public.hommio_community_post existing
    set author_display_name = coalesce(existing.author_display_name, nullif(btrim(p.author_display_name), '')),
        author_avatar_url = coalesce(existing.author_avatar_url, p.author_avatar_url),
        product_id = coalesce(existing.product_id, case when run.scheduled_on is not null then p.matched_product end)
    from matched p
    where (existing.customer_id, existing.channel, existing.source_url) = (run.customer_id, run.channel, p.source_url)
      and existing.source = p.source and lower(existing.author) = lower(p.author)
      and ((existing.author_display_name is null and nullif(btrim(p.author_display_name), '') is not null)
           or (existing.author_avatar_url is null and p.author_avatar_url is not null)
           or (run.scheduled_on is not null and existing.product_id is null and p.matched_product is not null))
  )
  insert into public.hommio_community_post
    (customer_id, channel, discovery_run_id, origin, kind, source, source_url, title, body, author, image_url, posted_at,
     published_at, topics, product_id, author_display_name, author_avatar_url)
  select run.customer_id, run.channel, run.id, 'unofficial', 'post', p.source, p.source_url, p.title, p.body, p.author,
    p.image_url, p.posted_at, now(), p.topics, p.matched_product, nullif(btrim(p.author_display_name), ''), p.author_avatar_url
  from matched p
  on conflict (customer_id,channel,source_url) where source_url is not null do nothing;
  get diagnostics inserted = row_count;
  update public.hommio_community_discovery_run
    set status = 'completed', inserted_count = inserted, finished_at = now(), lease_token = null, lease_until = null
    where id = p_run;
  return jsonb_build_object('status','completed','insertedCount',inserted);
end $$;

notify pgrst, 'reload schema';
