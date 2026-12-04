-- Codex uses the public API key and an independent high-entropy queue credential.
-- Only the hash is persisted. The implementation schema is not exposed by PostgREST.
create schema hommio_discovery_worker_private;
revoke all on schema hommio_discovery_worker_private from public, anon, authenticated;
grant usage on schema hommio_discovery_worker_private to anon;

create table hommio_discovery_worker_private.credential (
  name text primary key,
  token_digest bytea not null unique check (octet_length(token_digest) = 32)
);
alter table hommio_discovery_worker_private.credential enable row level security;
revoke all on hommio_discovery_worker_private.credential from public, anon, authenticated;

create function hommio_discovery_worker_private.require_secret(p_secret text)
returns void language plpgsql stable set search_path = '' as $$
begin
  if p_secret is null or p_secret !~ '^[0-9a-f]{64}$' or not exists (
    select 1 from hommio_discovery_worker_private.credential
    where token_digest = sha256(convert_to(p_secret, 'UTF8'))
  ) then
    raise insufficient_privilege using message = 'Invalid Community Discovery worker credential';
  end if;
end $$;

create function hommio_discovery_worker_private.claim(p_secret text, p_target_run uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare claim jsonb;
begin
  perform hommio_discovery_worker_private.require_secret(p_secret);
  if p_target_run is null then
    return public.hommio_claim_community_discovery();
  end if;

  -- Exact-run testing must never claim another brand's next job.
  update public.hommio_community_discovery_run r
  set status = 'failed', finished_at = now(), lease_token = null, lease_until = null
  where r.id = p_target_run and r.status = 'running' and r.lease_until <= now() and r.attempts >= 3;

  with eligible as (
    select r.id from public.hommio_community_discovery_run r
    join public.hommio_community_setting s on (s.customer_id,s.channel) = (r.customer_id,r.channel)
      and s.enabled and s.discovery_revision = r.criteria_revision
    where r.id = p_target_run
      and (r.status = 'queued' or (r.status = 'running' and r.lease_until <= now() and r.attempts < 3))
    for update of r skip locked
  )
  update public.hommio_community_discovery_run r
  set status = 'running', attempts = attempts + 1, lease_token = gen_random_uuid(), lease_until = now() + interval '15 minutes'
  from eligible where r.id = eligible.id
  returning jsonb_build_object('id',r.id,'customerId',r.customer_id,'channel',r.channel,
    'revision',r.criteria_revision,'criteria',r.criteria,'promptVersion',r.prompt_version,
    'lease',r.lease_token,'leaseUntil',r.lease_until) into claim;
  return claim;
end $$;

create function hommio_discovery_worker_private.finish(p_secret text, p_run uuid, p_lease uuid, p_posts jsonb, p_failed boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform hommio_discovery_worker_private.require_secret(p_secret);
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
  return public.hommio_finish_community_discovery(p_run,p_lease,p_posts,p_failed);
end $$;

-- Invoker facades expose only the two credential-checked operations to the public API.
create function public.hommio_worker_claim_community_discovery(p_secret text, p_target_run uuid default null)
returns jsonb language sql set search_path = '' as $$
  select hommio_discovery_worker_private.claim(p_secret,p_target_run);
$$;

create function public.hommio_worker_finish_community_discovery(
  p_secret text, p_run uuid, p_lease uuid, p_posts jsonb, p_failed boolean
)
returns jsonb language sql set search_path = '' as $$
  select hommio_discovery_worker_private.finish(p_secret,p_run,p_lease,p_posts,p_failed);
$$;

revoke all on function hommio_discovery_worker_private.require_secret(text),
  hommio_discovery_worker_private.claim(text,uuid),
  hommio_discovery_worker_private.finish(text,uuid,uuid,jsonb,boolean),
  public.hommio_worker_claim_community_discovery(text,uuid),
  public.hommio_worker_finish_community_discovery(text,uuid,uuid,jsonb,boolean)
  from public, anon, authenticated, service_role;

grant execute on function hommio_discovery_worker_private.claim(text,uuid),
  hommio_discovery_worker_private.finish(text,uuid,uuid,jsonb,boolean),
  public.hommio_worker_claim_community_discovery(text,uuid),
  public.hommio_worker_finish_community_discovery(text,uuid,uuid,jsonb,boolean)
  to anon;
