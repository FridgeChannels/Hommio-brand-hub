alter table public.hommio_community_post
  add column author_display_name text check (length(author_display_name) <= 160),
  add column author_avatar_url text check (
    author_avatar_url is null or (
      length(author_avatar_url) <= 2048 and author_avatar_url ~ (
        case source
          when 'instagram' then '^https://([A-Za-z0-9-]+[.])*(cdninstagram[.]com|fbcdn[.]net)/'
          when 'tiktok' then '^https://([A-Za-z0-9-]+[.])*(tiktokcdn[.]com|tiktokcdn-us[.]com|tiktokv[.]com|ibyteimg[.]com)/'
          when 'youtube' then '^https://yt3[.](ggpht[.]com|googleusercontent[.]com)/'
          when 'x' then '^https://pbs[.]twimg[.]com/profile_images/'
          when 'facebook' then '^https://([A-Za-z0-9-]+[.])*fbcdn[.]net/'
          when 'reddit' then '^https://([A-Za-z0-9-]+[.])*(redd[.]it|redditstatic[.]com|redditmedia[.]com)/'
          else 'a^'
        end
      ) and author_avatar_url !~ '[[:space:][:cntrl:]]'
    )
  );

alter table public.hommio_community_discovery_run add column scheduled_on date;
create unique index hommio_community_discovery_day_idx
  on public.hommio_community_discovery_run (customer_id, channel, scheduled_on)
  where scheduled_on is not null;

-- Historical results retain their run. Brand-triggered work retires at the cutover.
update public.hommio_community_discovery_run
set status = 'superseded', finished_at = now(), lease_token = null, lease_until = null
where status in ('queued','running');

-- The pre-Discovery feed also accepts linked posts that have no publication timestamp.
-- A Discovery post must always use the publication state of its own workflow.
create or replace view public.hommio_visible_community_post with (security_invoker = true) as
  select p.id, p.customer_id, p.channel, p.title, p.body, p.author, p.source, p.source_url, p.image_url,
         p.posted_at, p.rating,
         case when cardinality(p.topics) > 0 then p.topics else coalesce(item.tags, '{}'::text[]) end as topics,
         item.id as product_id, item.title as product_title, item.url as product_url,
         item.image_url as product_image, item.price as product_price, p.author_display_name, p.author_avatar_url
  from public.hommio_community_post p
  join public.hommio_community_setting s on (s.customer_id,s.channel) = (p.customer_id,p.channel) and s.enabled
  left join public.hommio_product item on (item.id,item.customer_id,item.channel) = (p.product_id,p.customer_id,p.channel)
  where nullif(btrim(p.body),'') is not null
    and coalesce(p.source_url,'') not like 'https://sample.hommio/%'
    and (p.kind <> 'review' or p.rating in (4,5))
    and (
      (p.channel = 'dtc' and p.discovery_run_id is null
          and p.source in ('instagram','x','product_review') and item.id is not null)
      or (p.channel = 'dtc' and p.source in ('instagram','tiktok','youtube','x','facebook','reddit')
          and p.kind = 'post' and p.discovery_run_id is not null and p.published_at is not null
          and (p.product_id is null or item.id is not null))
      or (p.channel = 'amazon' and p.source = 'amazon_review' and p.kind = 'review' and item.id is not null)
    );

create or replace function public.hommio_save_community_discovery(
  p_customer bigint, p_revision integer, p_criteria jsonb, p_start boolean, p_prompt_version integer
) returns jsonb language plpgsql set search_path = '' as $$
declare
  setting public.hommio_community_setting%rowtype;
begin
  if p_start is distinct from false then return jsonb_build_object('error', 'settings_only'); end if;
  select * into setting from public.hommio_community_setting
    where customer_id = p_customer and channel = 'dtc' and enabled for update;
  if not found then return jsonb_build_object('error', 'authorization'); end if;
  if setting.discovery_revision is distinct from p_revision then
    return jsonb_build_object('error', 'revision');
  end if;

  if setting.discovery_criteria is distinct from p_criteria then
    update public.hommio_community_setting
      set discovery_criteria = p_criteria, discovery_revision = discovery_revision + 1
      where customer_id = p_customer and channel = 'dtc' returning * into setting;
    update public.hommio_community_discovery_run
      set status = 'superseded', finished_at = now(), lease_token = null, lease_until = null
      where customer_id = p_customer and channel = 'dtc' and status in ('queued','running');
  end if;

  return jsonb_build_object('criteria', setting.discovery_criteria, 'revision', setting.discovery_revision);
end $$;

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
    select distinct on (p.source_url) p.*, item.id as matched_product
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
        author_avatar_url = coalesce(existing.author_avatar_url, p.author_avatar_url)
    from matched p
    where (existing.customer_id, existing.channel, existing.source_url) = (run.customer_id, run.channel, p.source_url)
      and existing.source = p.source and lower(existing.author) = lower(p.author)
      and ((existing.author_display_name is null and nullif(btrim(p.author_display_name), '') is not null)
           or (existing.author_avatar_url is null and p.author_avatar_url is not null))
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

create function hommio_discovery_worker_private.validate_posts(p_posts jsonb, p_failed boolean)
returns void language plpgsql set search_path = '' as $$
begin
  if p_failed is null or jsonb_typeof(p_posts) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Invalid Discovery result';
  end if;
  if jsonb_array_length(p_posts) > 50 or (p_failed and jsonb_array_length(p_posts) <> 0) then
    raise invalid_parameter_value using message = 'Invalid Discovery result count';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_posts) as p(platform text, source text, source_url text, title text, body text,
      author text, image_url text, posted_at timestamptz, topics text[], product_id uuid)
    where p.platform not in ('Instagram','TikTok','YouTube','X','Facebook','Reddit')
      or lower(p.platform) is distinct from p.source
      or p.source_url is null or length(p.source_url) > 2048 or p.source_url !~ (
        case p.source
          when 'instagram' then '^https://www[.]instagram[.]com/(p|reel|tv)/[A-Za-z0-9_-]+/$'
          when 'tiktok' then '^https://www[.]tiktok[.]com/@[A-Za-z0-9_.-]+/video/[0-9]+/$'
          when 'youtube' then '^https://www[.]youtube[.]com/watch[?]v=[A-Za-z0-9_-]{11}$'
          when 'x' then '^https://x[.]com/i/web/status/[0-9]+$'
          when 'facebook' then '^https://www[.]facebook[.]com/([A-Za-z0-9_.-]+/posts/[A-Za-z0-9_.-]+/|groups/[A-Za-z0-9_.-]+/posts/[0-9]+/|reel/[0-9]+/|watch/[?]v=[A-Za-z0-9_.-]+|permalink[.]php[?]story_fbid=[A-Za-z0-9_.-]+&id=[0-9]+)$'
          when 'reddit' then '^https://www[.]reddit[.]com/r/[A-Za-z0-9_]+/comments/[A-Za-z0-9_]+/$'
          else 'a^'
        end)
      or length(p.title) > 160
      or p.body is null or length(btrim(p.body)) not between 1 and 2000 or length(p.body) > 2000
      or p.author is null or length(p.author) > 161 or p.author !~ '^@[[:alnum:]_.-]+$'
      or p.posted_at is null or not isfinite(p.posted_at) or p.posted_at > now() + interval '5 minutes'
      or p.topics is null or cardinality(p.topics) > 20
      or exists (select 1 from unnest(p.topics) t where t is null or length(t) > 160 or t !~ '^[[:alnum:]_]+$')
      or p.image_url is not null or p.product_id is not null
  ) then
    raise invalid_parameter_value using message = 'Invalid Community Discovery post';
  end if;
end $$;

create or replace function hommio_discovery_worker_private.finish(p_secret text, p_run uuid, p_lease uuid, p_posts jsonb, p_failed boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform hommio_discovery_worker_private.require_secret(p_secret);
  perform hommio_discovery_worker_private.validate_posts(p_posts, p_failed);
  return public.hommio_finish_community_discovery(p_run,p_lease,p_posts,p_failed);
end $$;

create function hommio_discovery_worker_private.searchable(criteria jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(criteria->'platforms') = 'array'
               and jsonb_typeof(criteria->'keywords') = 'array'
               and jsonb_typeof(criteria->'hashtags') = 'array'
               and jsonb_typeof(criteria->'accounts') = 'array'
    then jsonb_array_length(criteria->'platforms') > 0
      and jsonb_array_length(criteria->'keywords') + jsonb_array_length(criteria->'hashtags')
          + jsonb_array_length(criteria->'accounts') > 0
    else false end;
$$;

create function public.hommio_worker_daily_community_settings(
  p_after_customer bigint default 0, p_target_customer bigint default null
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  business_day date := (now() at time zone 'Asia/Shanghai')::date;
begin
  return coalesce((select jsonb_agg(jsonb_build_object('customerId', s.customer_id,
      'revision', s.discovery_revision, 'criteria', s.discovery_criteria) order by s.customer_id)
    from (
      select customer_id, discovery_revision, discovery_criteria from public.hommio_community_setting s
      where s.channel = 'dtc' and s.enabled and s.customer_id > p_after_customer
        and (p_target_customer is null or s.customer_id = p_target_customer)
        and hommio_discovery_worker_private.searchable(s.discovery_criteria)
        and not exists (select 1 from public.hommio_community_discovery_run r
          where (r.customer_id, r.channel, r.scheduled_on) = (s.customer_id, s.channel, business_day)
            and r.status = 'completed')
      order by s.customer_id limit 50
    ) s), '[]'::jsonb);
end $$;

create function public.hommio_worker_finish_daily_community(
  p_customer bigint, p_revision integer, p_posts jsonb, p_failed boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  business_day date := (now() at time zone 'Asia/Shanghai')::date;
  setting public.hommio_community_setting%rowtype;
  run public.hommio_community_discovery_run%rowtype;
begin
  -- The settings lock serializes reports for the brand with both saves and other reports.
  select * into setting from public.hommio_community_setting
    where customer_id = p_customer and channel = 'dtc' and enabled for update;
  if not found then return jsonb_build_object('error', 'authorization'); end if;
  if setting.discovery_revision is distinct from p_revision then return jsonb_build_object('error', 'revision'); end if;
  if not hommio_discovery_worker_private.searchable(setting.discovery_criteria) then
    return jsonb_build_object('error', 'criteria');
  end if;

  insert into public.hommio_community_discovery_run as r
    (customer_id, criteria, criteria_revision, prompt_version, scheduled_on, status, attempts, lease_token, lease_until)
  values (p_customer, setting.discovery_criteria, p_revision, 2, business_day, 'running', 1,
          gen_random_uuid(), now() + interval '15 minutes')
  on conflict (customer_id, channel, scheduled_on) where scheduled_on is not null
    do update set criteria = excluded.criteria, criteria_revision = excluded.criteria_revision,
      status = excluded.status, attempts = r.attempts + 1, finished_at = null,
      lease_token = excluded.lease_token, lease_until = excluded.lease_until
    where r.status = 'failed'
  returning * into run;
  if not found then return jsonb_build_object('status', 'already_completed'); end if;
  perform hommio_discovery_worker_private.validate_posts(p_posts, p_failed);
  return public.hommio_finish_community_discovery(run.id, run.lease_token, p_posts, p_failed);
exception when check_violation then
  raise invalid_parameter_value using message = 'Invalid Community Discovery author profile';
end $$;

-- Only already-authorized server and database management connections can run the daily workflow.
revoke all on function hommio_discovery_worker_private.searchable(jsonb),
  hommio_discovery_worker_private.validate_posts(jsonb,boolean),
  public.hommio_worker_daily_community_settings(bigint,bigint),
  public.hommio_worker_finish_daily_community(bigint,integer,jsonb,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.hommio_worker_daily_community_settings(bigint,bigint),
  public.hommio_worker_finish_daily_community(bigint,integer,jsonb,boolean) to service_role;

notify pgrst, 'reload schema';
