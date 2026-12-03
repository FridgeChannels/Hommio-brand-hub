-- Brand and card access use the tenant-scoped server APIs.
alter table public.hommio_community_setting enable row level security;
alter table public.hommio_community_post enable row level security;
revoke all on public.hommio_community_setting, public.hommio_community_post from public, anon, authenticated;
grant select, insert, update, delete on public.hommio_community_setting, public.hommio_community_post to service_role;

alter table public.hommio_community_setting
  add column discovery_criteria jsonb not null default '{"platforms":[],"keywords":[],"hashtags":[],"accounts":[]}',
  add column discovery_revision integer not null default 0;

create table public.hommio_community_discovery_run (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null,
  channel text not null default 'dtc' check (channel = 'dtc'),
  criteria jsonb not null,
  criteria_revision integer not null,
  prompt_version integer not null,
  status text not null default 'queued' check (status in ('queued','running','completed','failed','superseded')),
  attempts integer not null default 0,
  lease_token uuid,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  inserted_count integer,
  unique (id, customer_id, channel),
  foreign key (customer_id, channel) references public.hommio_community_setting (customer_id, channel)
);
alter table public.hommio_community_discovery_run enable row level security;
revoke all on public.hommio_community_discovery_run from public, anon, authenticated;
grant select, insert, update on public.hommio_community_discovery_run to service_role;
create unique index hommio_community_discovery_active_idx on public.hommio_community_discovery_run (customer_id, channel)
  where status in ('queued','running');
create index hommio_community_discovery_latest_idx on public.hommio_community_discovery_run (customer_id, channel, created_at desc, id desc);
create index hommio_community_discovery_claim_idx on public.hommio_community_discovery_run (created_at, id)
  where status in ('queued','running');

alter table public.hommio_community_post
  add column discovery_run_id uuid,
  add foreign key (discovery_run_id, customer_id, channel) references public.hommio_community_discovery_run (id, customer_id, channel),
  drop constraint hommio_community_post_source_check,
  add constraint hommio_community_post_source_check
    check (source is null or source in ('instagram','tiktok','youtube','x','facebook','reddit','product_review','amazon_review'));

create or replace view public.hommio_visible_community_post with (security_invoker = true) as
  select p.id, p.customer_id, p.channel, p.title, p.body, p.author, p.source, p.source_url, p.image_url,
         p.posted_at, p.rating,
         case when cardinality(p.topics) > 0 then p.topics else coalesce(item.tags, '{}'::text[]) end as topics,
         item.id as product_id, item.title as product_title, item.url as product_url,
         item.image_url as product_image, item.price as product_price
  from public.hommio_community_post p
  join public.hommio_community_setting s on (s.customer_id,s.channel) = (p.customer_id,p.channel) and s.enabled
  left join public.hommio_product item on (item.id,item.customer_id,item.channel) = (p.product_id,p.customer_id,p.channel)
  where nullif(btrim(p.body),'') is not null
    and coalesce(p.source_url,'') not like 'https://sample.hommio/%'
    and (p.kind <> 'review' or p.rating in (4,5))
    and (
      (p.channel = 'dtc' and p.source in ('instagram','x','product_review') and item.id is not null)
      or (p.channel = 'dtc' and p.source in ('instagram','tiktok','youtube','x','facebook','reddit')
          and p.kind = 'post' and p.discovery_run_id is not null and p.published_at is not null
          and (p.product_id is null or item.id is not null))
      or (p.channel = 'amazon' and p.source = 'amazon_review' and p.kind = 'review' and item.id is not null)
    );

create function public.hommio_save_community_discovery(
  p_customer bigint, p_revision integer, p_criteria jsonb, p_start boolean, p_prompt_version integer
) returns jsonb language plpgsql set search_path = '' as $$
declare
  setting public.hommio_community_setting%rowtype;
  run public.hommio_community_discovery_run%rowtype;
begin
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

  if p_start then
    select * into run from public.hommio_community_discovery_run
      where customer_id = p_customer and channel = 'dtc' and status in ('queued','running');
    if not found then
      insert into public.hommio_community_discovery_run (customer_id, criteria, criteria_revision, prompt_version)
        values (p_customer, p_criteria, setting.discovery_revision, p_prompt_version) returning * into run;
    end if;
  else
    select * into run from public.hommio_community_discovery_run
      where customer_id = p_customer and channel = 'dtc' and criteria_revision = setting.discovery_revision
      order by created_at desc, id desc limit 1;
  end if;

  return jsonb_build_object('criteria', setting.discovery_criteria, 'revision', setting.discovery_revision,
    'run', case when run.id is not null then jsonb_build_object('status',run.status,'inserted_count',run.inserted_count) end);
end $$;

create function public.hommio_claim_community_discovery()
returns jsonb language plpgsql set search_path = '' as $$
declare claim jsonb;
begin
  update public.hommio_community_discovery_run r
    set status = 'failed', finished_at = now(), lease_token = null, lease_until = null
    where r.status = 'running' and r.lease_until <= now() and r.attempts >= 3;

  with next_run as (
    select r.id from public.hommio_community_discovery_run r
    join public.hommio_community_setting s on (s.customer_id,s.channel) = (r.customer_id,r.channel)
      and s.enabled and s.discovery_revision = r.criteria_revision
    where r.status = 'queued' or (r.status = 'running' and r.lease_until <= now() and r.attempts < 3)
    order by r.created_at, r.id limit 1 for update of r skip locked
  )
  update public.hommio_community_discovery_run r
    set status = 'running', attempts = attempts + 1, lease_token = gen_random_uuid(), lease_until = now() + interval '15 minutes'
    from next_run where r.id = next_run.id
    returning jsonb_build_object('id',r.id,'customerId',r.customer_id,'channel',r.channel,
      'revision',r.criteria_revision,'criteria',r.criteria,'promptVersion',r.prompt_version,
      'lease',r.lease_token,'leaseUntil',r.lease_until) into claim;
  return claim;
end $$;

create function public.hommio_finish_community_discovery(p_run uuid, p_lease uuid, p_posts jsonb, p_failed boolean)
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

  insert into public.hommio_community_post
    (customer_id, channel, discovery_run_id, origin, kind, source, source_url, title, body, author, image_url, posted_at,
     published_at, topics, product_id)
  select run.customer_id, run.channel, run.id, 'unofficial', 'post', p.source, p.source_url, p.title, p.body, p.author,
         p.image_url, p.posted_at, now(), p.topics, item.id
  from jsonb_to_recordset(p_posts) p(platform text, source text, source_url text, title text, body text, author text,
    image_url text, posted_at timestamptz, topics text[], product_id uuid)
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
  on conflict (customer_id,channel,source_url) where source_url is not null do nothing;
  get diagnostics inserted = row_count;
  update public.hommio_community_discovery_run
    set status = 'completed', inserted_count = inserted, finished_at = now(), lease_token = null, lease_until = null
    where id = p_run;
  return jsonb_build_object('status','completed','insertedCount',inserted);
end $$;

revoke all on function public.hommio_save_community_discovery(bigint,integer,jsonb,boolean,integer),
  public.hommio_claim_community_discovery(), public.hommio_finish_community_discovery(uuid,uuid,jsonb,boolean)
  from public, anon, authenticated;
grant execute on function public.hommio_save_community_discovery(bigint,integer,jsonb,boolean,integer),
  public.hommio_claim_community_discovery(), public.hommio_finish_community_discovery(uuid,uuid,jsonb,boolean)
  to service_role;
