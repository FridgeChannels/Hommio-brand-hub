-- H02-S 评审稿。P1 可选增量，依赖 foundation 及 profile-membership。未安装。
-- 首个操作是向已验证的同店档案记录一次本站 Banner 点击。
begin;

create table hi.destination_mapping (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  scope_kind text not null default 'store' check(scope_kind='store'),
  id uuid not null default gen_random_uuid(),
  platform text not null check(platform='klaviyo'),
  account_ref text not null check(btrim(account_ref)<>''),
  operation text not null check(operation='banner_click'),
  purpose text not null check(purpose='external_write'),
  revision bigint not null check(revision>0),
  api_revision text not null,
  metric_name text not null check(btrim(metric_name)<>''),
  expected_metric_id text,
  field_allowlist jsonb not null check(jsonb_typeof(field_allowlist)='array' and jsonb_array_length(field_allowlist)>0),
  backfill boolean not null,
  approved_by uuid not null,
  approved_at timestamptz not null,
  valid_from timestamptz not null,
  valid_to timestamptz,
  stopped_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,platform,account_ref,operation,revision),
  unique(customer_id,channel,scope_id,id,platform,account_ref,operation,purpose),
  foreign key(customer_id,channel,scope_id,scope_kind)
    references hi.scope(customer_id,channel,scope_id,scope_kind),
  check(valid_from>=approved_at and (valid_to is null or valid_to>valid_from))
);

alter table hi.receipt_attribution add unique(customer_id,channel,scope_id,id,receipt_id,source_subject_id,person_id);
alter table hi.content_publication add unique(customer_id,channel,source_scope_id,scope_id,id);

create table hi.delivery (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  platform text not null,
  account_ref text not null,
  operation text not null,
  purpose text not null,
  mapping_id uuid not null,
  receipt_id uuid not null,
  source_use_id uuid not null,
  source_subject_id uuid not null,
  person_id uuid not null,
  attribution_id uuid,
  person_permission_id uuid not null,
  person_permission_revision bigint not null,
  identity_id uuid not null,
  display_scope_id uuid not null,
  publication_id uuid not null,
  external_key uuid not null default gen_random_uuid(),
  occurred_at timestamptz not null,
  payload_locator text,
  payload_digest bytea not null check(octet_length(payload_digest)=32),
  payload_purged_at timestamptz,
  created_at timestamptz not null,
  next_try_at timestamptz,
  next_verify_at timestamptz,
  lease_generation bigint not null default 0 check(lease_generation>=0),
  lease_until timestamptz,
  stopped_at timestamptz,
  stop_reason text,
  accepted_at timestamptz,
  accepted_attempt bigint,
  verified_at timestamptz,
  verified_attempt bigint,
  remote_event_id text,
  verify_state text not null default 'pending'
    check(verify_state in ('pending','unavailable','incomplete','unseen','match','conflict','expired')),
  last_verify_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,platform,account_ref,receipt_id,operation),
  unique(customer_id,channel,scope_id,platform,account_ref,external_key),
  unique(customer_id,channel,scope_id,id,platform,account_ref),
  foreign key(customer_id,channel,scope_id,mapping_id,platform,account_ref,operation,purpose)
    references hi.destination_mapping(customer_id,channel,scope_id,id,platform,account_ref,operation,purpose),
  foreign key(customer_id,channel,scope_id,source_use_id,receipt_id,source_subject_id,purpose)
    references hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,source_subject_id,purpose),
  foreign key(customer_id,channel,scope_id,attribution_id,receipt_id,source_subject_id,person_id)
    references hi.receipt_attribution(customer_id,channel,scope_id,id,receipt_id,source_subject_id,person_id),
  foreign key(customer_id,channel,scope_id,person_permission_id,person_id,purpose,person_permission_revision)
    references hi.permission(customer_id,channel,scope_id,id,subject_id,purpose,revision),
  foreign key(customer_id,channel,scope_id,identity_id,platform,account_ref,person_id)
    references hi.external_identity(customer_id,channel,scope_id,id,provider,account_ref,person_id),
  foreign key(customer_id,channel,scope_id,display_scope_id,publication_id)
    references hi.content_publication(customer_id,channel,source_scope_id,scope_id,id),
  check((source_subject_id=person_id)=(attribution_id is null)),
  check((payload_purged_at is null)=(payload_locator is not null)),
  check(payload_purged_at is null or next_try_at is null),
  check((stopped_at is null)=(stop_reason is null)),
  check((accepted_at is null)=(accepted_attempt is null)),
  check((verified_at is null)=(verified_attempt is null)),
  check((verified_at is null)=(remote_event_id is null)),
  check(verified_at is null or verify_state in ('match','conflict')),
  check(verify_state<>'match' or verified_at is not null),
  check(next_try_at is null or (stopped_at is null and accepted_at is null and verified_at is null and verify_state<>'conflict'))
);

create unique index delivery_remote_event on hi.delivery(customer_id,channel,scope_id,platform,account_ref,remote_event_id)
  where remote_event_id is not null;
create index delivery_send_due on hi.delivery(next_try_at,customer_id,channel,scope_id) where next_try_at is not null;
create index delivery_verify_due on hi.delivery(next_verify_at,customer_id,channel,scope_id) where next_verify_at is not null;

create table hi.delivery_attempt (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  delivery_id uuid not null,
  attempt_no bigint not null check(attempt_no>0),
  kind text not null check(kind in ('send','verify')),
  platform text not null,
  account_ref text not null,
  connection_id uuid not null,
  lease_generation bigint not null check(lease_generation>0),
  started_at timestamptz not null,
  finished_at timestamptz,
  request_digest bytea not null check(octet_length(request_digest)=32),
  http_status integer check(http_status between 100 and 599),
  response_at timestamptz,
  request_ref text,
  transport_error text,
  retry_after timestamptz,
  coverage text check(coverage in ('partial','complete','unknown')),
  read_from timestamptz,
  read_until timestamptz,
  remote_event_id text,
  evidence_ref text,
  primary key(customer_id,channel,scope_id,delivery_id,attempt_no),
  foreign key(customer_id,channel,scope_id,delivery_id,platform,account_ref)
    references hi.delivery(customer_id,channel,scope_id,id,platform,account_ref),
  foreign key(customer_id,channel,scope_id,connection_id,platform,account_ref)
    references hi.connection(customer_id,channel,scope_id,id,platform,account_ref),
  check(finished_at is null or finished_at>=started_at),
  check((http_status is null)=(response_at is null)),
  check((kind='verify')=(read_from is not null) and (kind='verify')=(read_until is not null)),
  check(read_until>read_from),
  check(coverage is null or kind='verify'),
  check(remote_event_id is null or (kind='verify' and http_status is not distinct from 200 and coverage is not distinct from 'complete' and evidence_ref is not null))
);

alter table hi.delivery add foreign key(customer_id,channel,scope_id,id,accepted_attempt)
  references hi.delivery_attempt(customer_id,channel,scope_id,delivery_id,attempt_no);
alter table hi.delivery add foreign key(customer_id,channel,scope_id,id,verified_attempt)
  references hi.delivery_attempt(customer_id,channel,scope_id,delivery_id,attempt_no);

alter table hi.destination_mapping enable row level security;
alter table hi.destination_mapping force row level security;
revoke all on hi.destination_mapping from public, anon, authenticated, service_role;
alter table hi.delivery enable row level security;
alter table hi.delivery force row level security;
revoke all on hi.delivery from public, anon, authenticated, service_role;
alter table hi.delivery_attempt enable row level security;
alter table hi.delivery_attempt force row level security;
revoke all on hi.delivery_attempt from public, anon, authenticated, service_role;
commit;
