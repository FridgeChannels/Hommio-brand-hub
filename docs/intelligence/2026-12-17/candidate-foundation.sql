-- Phase 0 已确认架构的首批物理合并稿。仅文档评审；不属于 migrations。
-- 空 hi 命名空间，且 public 公共键已按 physical-release.md 逐项就绪时才有安装语义。
-- 不执行旧 core / A1 / A2 整份文件。所有新表默认封闭，业务授权另行验证。
begin;
create schema hi;
revoke all on schema hi from public, anon, authenticated, service_role;

create table hi.scope (
  customer_id bigint not null references public.customer(id),
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null default gen_random_uuid(),
  provider text not null,
  account_ref text not null,
  store_ref text not null,
  scope_kind text not null check (scope_kind in ('store','market_catalog')),
  market text,
  catalog_ref text,
  state text not null check(state in ('active','paused','revoked')),
  epoch bigint not null default 1,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  primary key(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,scope_kind),
  unique(customer_id,channel,scope_id,scope_kind,provider,store_ref),
  check(epoch>0),
  check(btrim(store_ref)<>'' and btrim(account_ref)<>''),
  check ((scope_kind='store' and market is null and catalog_ref is null)
      or (scope_kind='market_catalog' and market is not null and btrim(market)<>''
          and catalog_ref is not null and btrim(catalog_ref)<>''))
);

-- store_ref 是来源已核验的稳定店标识；凭据轮换不改变这两个键。
create unique index scope_store_key on hi.scope(customer_id,channel,provider,store_ref)
  where scope_kind='store';
create unique index scope_market_key on hi.scope(customer_id,channel,provider,store_ref,market,catalog_ref)
  where scope_kind='market_catalog';

create table hi.market_route (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  store_kind text not null default 'store' check(store_kind='store'),
  market_scope_id uuid not null,
  market_kind text not null default 'market_catalog' check(market_kind='market_catalog'),
  provider text not null,
  store_ref text not null,
  revision bigint not null check(revision>0),
  valid_from timestamptz not null,
  valid_to timestamptz,
  available_at timestamptz not null,
  primary key (customer_id,channel,scope_id,id),
  unique (customer_id,channel,scope_id,id,market_scope_id),
  unique (customer_id,channel,market_scope_id,revision),
  foreign key (customer_id,channel,scope_id,store_kind,provider,store_ref) references hi.scope(customer_id,channel,scope_id,scope_kind,provider,store_ref),
  foreign key (customer_id,channel,market_scope_id,market_kind,provider,store_ref)
    references hi.scope(customer_id,channel,scope_id,scope_kind,provider,store_ref),
  check(valid_to is null or valid_to>valid_from)
);

create index market_route_lookup on hi.market_route(customer_id,channel,market_scope_id,valid_from desc,available_at desc);

create table hi.control (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  placement text not null,
  feature text not null,
  mode text not null check(mode in ('off','observe','preview','live')),
  revision bigint not null,
  limits jsonb not null,
  approved_by uuid not null,
  effective_at timestamptz not null,
  end_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,placement,feature,revision)
);

create table hi.actor_grant (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  principal uuid not null,
  permission text not null,
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  granted_by uuid not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,principal,permission,issued_at),
  check(expires_at>issued_at)
);

create table hi.audit (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  actor uuid not null,
  operation text not null,
  resource_class text not null,
  target_digest bytea not null,
  at_time timestamptz not null default now(),
  request_id uuid not null,
  reason text not null,
  policy_version text not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,request_id,operation,target_digest)
);

create table hi.tombstone (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  target_digest bytea not null,
  purpose text not null,
  epoch bigint not null,
  cut_at timestamptz not null,
  hold_until timestamptz not null,
  reason text not null,
  request_ref uuid not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,target_digest,purpose,epoch)
);

create table hi.connection (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  platform text not null,
  account_ref text not null,
  secret_locator text not null,
  generation bigint not null,
  api_revision text not null,
  grants_list text[] not null,
  valid_from timestamptz not null,
  expires_at timestamptz,
  revoked_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,platform,account_ref,generation),
  check(generation>0)
);

create table hi.capability (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  connection_id uuid not null,
  capability text not null,
  status text not null check(status in ('ready','empty','unknown','expired','revoked','error','partial')),
  observed_at timestamptz not null,
  data_as_of timestamptz,
  valid_until timestamptz not null,
  reason text,
  next_try timestamptz,
  request_scope text[] not null,
  revision bigint not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,connection_id) references hi.connection(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,connection_id,capability,observed_at),
  check(valid_until>observed_at)
);

create table hi.route (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  sn text not null,
  slot text not null,
  version bigint not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,sn) references public.hommio_card(customer_id,sn),
  unique(customer_id,channel,scope_id,sn,slot,version),
  check(ends_at is null or ends_at>starts_at),
  unique(customer_id,channel,scope_id,id,sn)
);

create table hi.subject (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  kind text not null check(kind in ('card','session','visitor','person')),
  sn text,
  opaque_ref bytea not null,
  key_version integer not null,
  epoch bigint not null default 1,
  started_at timestamptz not null,
  expires_at timestamptz,
  revoked_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,kind,key_version,opaque_ref),
  unique(customer_id,channel,scope_id,id,kind),
  unique(customer_id,channel,scope_id,id,sn),
  foreign key(customer_id,sn) references public.hommio_card(customer_id,sn),
  check(kind<>'session' or expires_at is not null),
  check((kind in ('card','session'))=(sn is not null)),
  unique(customer_id,sn,id),
  home_kind text not null default 'store' check(home_kind='store'),
  foreign key (customer_id,channel,scope_id,home_kind) references hi.scope(customer_id,channel,scope_id,scope_kind)
);

create unique index one_active_card on hi.subject(customer_id,channel,scope_id,sn)
  where kind='card' and revoked_at is null;
create index subject_by_card on hi.subject(customer_id,channel,scope_id,sn,kind);

create table hi.binding (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  session_id uuid not null,
  person_id uuid not null,
  connection_id uuid not null,
  session_kind text not null default 'session' check(session_kind='session'),
  person_kind text not null default 'person' check(person_kind='person'),
  verified_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,session_id,session_kind) references hi.subject(customer_id,channel,scope_id,id,kind),
  foreign key(customer_id,channel,scope_id,person_id,person_kind) references hi.subject(customer_id,channel,scope_id,id,kind),
  foreign key(customer_id,channel,scope_id,connection_id) references hi.connection(customer_id,channel,scope_id,id),
  check(expires_at>verified_at),
  unique(customer_id,channel,scope_id,session_id,verified_at),
  revision bigint not null check(revision>0),
  proof_ref uuid not null,
  available_at timestamptz not null,
  replaces_id uuid,
  unique(customer_id,channel,scope_id,id,person_id),
  unique(customer_id,channel,scope_id,id,session_id),
  foreign key(customer_id,channel,scope_id,replaces_id,session_id) references hi.binding(customer_id,channel,scope_id,id,session_id),
  check(replaces_id is null or replaces_id<>id)
);

create index binding_person_history on hi.binding(customer_id,channel,scope_id,person_id,available_at desc);

create table hi.permission (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  subject_id uuid not null,
  purpose text not null,
  policy_version text not null,
  basis_ref uuid not null,
  revision bigint not null,
  effective_at timestamptz not null,
  available_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  reason text,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,subject_id) references hi.subject(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,subject_id,purpose,revision),
  unique(customer_id,channel,scope_id,id,subject_id),
  check(expires_at>effective_at),
  state text not null check(state in ('allow','deny','withdrawn')),
  supersedes uuid,
  history_from timestamptz,
  history_until timestamptz,
  unique(customer_id,channel,scope_id,id,subject_id,purpose),
  unique(customer_id,channel,scope_id,id,subject_id,purpose,revision),
  foreign key(customer_id,channel,scope_id,supersedes,subject_id,purpose)
    references hi.permission(customer_id,channel,scope_id,id,subject_id,purpose),
  check(revision>0 and (supersedes is null or supersedes<>id)),
  check(history_until is null or (history_from is not null and history_until>history_from))
);

create index permission_asof on hi.permission(customer_id,channel,scope_id,subject_id,purpose,effective_at desc,available_at desc);

create table hi.receipt (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  source_kind text not null,
  source_key text not null,
  source_revision bigint not null,
  business_event uuid,
  occurred_at timestamptz not null,
  received_at timestamptz not null default clock_timestamp(),
  schema_version integer not null,
  environment text not null check(environment in ('live','demo','preview','test','legacy')),
  digest bytea not null,
  primary_subject uuid,
  session_id uuid,
  session_kind text not null default 'session' check(session_kind='session'),
  actor_epoch bigint not null,
  purpose text not null,
  permission_id uuid,
  expires_at timestamptz not null,
  supersedes uuid,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,environment,source_kind,source_key,source_revision),
  unique(customer_id,channel,scope_id,id,received_at),
  foreign key(customer_id,channel,scope_id,primary_subject) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,session_id,session_kind) references hi.subject(customer_id,channel,scope_id,id,kind),
  foreign key(customer_id,channel,scope_id,supersedes) references hi.receipt(customer_id,channel,scope_id,id),
  check(permission_id is null or primary_subject is not null),
  check(schema_version>0),
  foreign key(business_event,customer_id,channel) references public.hommio_event(id,customer_id,channel),
  check(source_revision>=0 and expires_at>received_at),
  context_scope_id uuid,
  market_route_id uuid,
  producer_kind text not null,
  origin_action_ref text,
  origin_system text not null,
  origin_chain_hash bytea,
  home_kind text not null default 'store' check(home_kind='store'),
  foreign key(customer_id,channel,scope_id,home_kind) references hi.scope(customer_id,channel,scope_id,scope_kind),
  check ((context_scope_id is null)=(market_route_id is null)),
  foreign key(customer_id,channel,scope_id,market_route_id,context_scope_id)
    references hi.market_route(customer_id,channel,scope_id,id,market_scope_id),
  foreign key(customer_id,channel,scope_id,permission_id,primary_subject,purpose)
    references hi.permission(customer_id,channel,scope_id,id,subject_id,purpose),
  unique(customer_id,channel,scope_id,id,primary_subject),
  unique(customer_id,channel,scope_id,id,primary_subject,source_kind),
  unique(customer_id,channel,scope_id,id,session_id),
  check(environment<>'live' or primary_subject is null or permission_id is not null),
  check(source_kind not in ('list_change','list_manual_submit','list_baseline','list_checkpoint') or primary_subject is not null),
  check(environment='live' or business_event is null)
);

create unique index one_business_event on hi.receipt(business_event) where business_event is not null;
create index receipt_by_subject on hi.receipt(customer_id,channel,scope_id,primary_subject,occurred_at desc);

create table hi.receipt_use (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  receipt_id uuid not null,
  source_subject_id uuid not null,
  purpose text not null,
  permission_id uuid not null,
  permission_revision bigint not null,
  recorded_at timestamptz not null,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,id,receipt_id,source_subject_id,purpose),
  unique(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id),
  unique(customer_id,channel,scope_id,id,receipt_id,source_subject_id,purpose,permission_id),
  unique(customer_id,channel,scope_id,id,receipt_id,purpose),
  foreign key(customer_id,channel,scope_id,receipt_id,source_subject_id) references hi.receipt(customer_id,channel,scope_id,id,primary_subject),
  foreign key(customer_id,channel,scope_id,permission_id,source_subject_id,purpose,permission_revision)
    references hi.permission(customer_id,channel,scope_id,id,subject_id,purpose,revision)
);

-- 确保正式、有主体的首次收件及其初始用途在同一事务提交；技术收件无主体时不作个人使用。
alter table hi.receipt add foreign key(customer_id,channel,scope_id,id,primary_subject,purpose,permission_id)
  references hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id)
  deferrable initially deferred;

create index use_by_permission on hi.receipt_use(customer_id,channel,scope_id,permission_id,receipt_id);

create table hi.receipt_attribution (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  receipt_id uuid not null,
  source_subject_id uuid not null,
  person_id uuid not null,
  binding_id uuid not null,
  proof_receipt_id uuid not null,
  proof_kind text not null check(proof_kind in ('person_confirmation','verified_continuity')),
  revision bigint not null check(revision>0),
  state text not null check(state in ('accepted','withdrawn','disputed')),
  available_at timestamptz not null,
  ended_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,receipt_id,revision),
  foreign key(customer_id,channel,scope_id,receipt_id,source_subject_id) references hi.receipt(customer_id,channel,scope_id,id,primary_subject),
  foreign key(customer_id,channel,scope_id,binding_id,person_id) references hi.binding(customer_id,channel,scope_id,id,person_id),
  foreign key(customer_id,channel,scope_id,proof_receipt_id) references hi.receipt(customer_id,channel,scope_id,id),
  check(ended_at is null or ended_at>=available_at)
);

create unique index one_active_claim on hi.receipt_attribution(customer_id,channel,scope_id,receipt_id)
  where state='accepted' and ended_at is null;
create index attribution_person on hi.receipt_attribution(customer_id,channel,scope_id,person_id,available_at desc);

create table hi.concept (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  namespace text not null,
  code text not null,
  revision bigint not null,
  parent_id uuid,
  language text not null,
  label text not null,
  aliases text[] not null,
  valid_from timestamptz not null,
  retired_at timestamptz,
  replaced_by uuid,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,namespace,code,revision,language),
  foreign key(customer_id,channel,scope_id,parent_id) references hi.concept(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,replaced_by) references hi.concept(customer_id,channel,scope_id,id)
);

create table hi.object (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  kind text not null check(kind in ('product','variant','category','recipe','post','service','campaign','coupon','guide')),
  origin_ref text not null,
  product_id uuid,
  parent_id uuid,
  concept_id uuid,
  revision bigint not null,
  source_digest bytea not null,
  approved_at timestamptz,
  valid_until timestamptz,
  withdrawn_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,kind,origin_ref),
  unique(customer_id,channel,scope_id,id,kind),
  foreign key(customer_id,channel,scope_id,parent_id) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,concept_id) references hi.concept(customer_id,channel,scope_id,id),
  foreign key(product_id,customer_id,channel,product_store_id) references public.hommio_product(id,customer_id,channel,source_scope_id),
  check((kind in ('product','variant'))=(product_id is not null)),
  check((kind='category')=(concept_id is not null)),
  check(kind<>'variant' or parent_id is not null),
  unique(customer_id,channel,scope_id,id,product_id),
  foreign key(customer_id,channel,scope_id,parent_id,product_id) references hi.object(customer_id,channel,scope_id,id,product_id),
  product_store_id uuid,
  product_store_kind text not null default 'store' check(product_store_kind='store'),
  foreign key(customer_id,channel,product_store_id,product_store_kind)
    references hi.scope(customer_id,channel,scope_id,scope_kind),
  product_route_id uuid,
  check((product_store_id is null)=(product_id is null)),
  check((product_route_id is not null)=(product_id is not null and scope_id<>product_store_id)),
  foreign key(customer_id,channel,product_store_id,product_route_id,scope_id)
    references hi.market_route(customer_id,channel,scope_id,id,market_scope_id)
);

create table hi.object_revision (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  object_id uuid not null,
  revision bigint not null check(revision>0),
  source_digest bytea not null,
  published_fields jsonb not null check(jsonb_typeof(published_fields)='object'),
  available_at timestamptz not null,
  withdrawn_at timestamptz,
  primary key(customer_id,channel,scope_id,object_id,revision),
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  check(withdrawn_at is null or withdrawn_at>=available_at)
);

create table hi.variant (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  object_id uuid not null,
  kind text not null default 'variant' check(kind='variant'),
  variant_ref text not null,
  sku text,
  options_map jsonb not null,
  revision bigint not null,
  changed_at timestamptz not null,
  product_id uuid not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,object_id,kind) references hi.object(customer_id,channel,scope_id,id,kind),
  unique(customer_id,channel,scope_id,variant_ref),
  unique(customer_id,channel,scope_id,object_id),
  foreign key(customer_id,channel,scope_id,object_id,product_id) references hi.object(customer_id,channel,scope_id,id,product_id)
);

create table hi.definition (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  domain text not null check(domain in ('attribute','feature','event','label','metric','interpretation','prediction','property','dimension')),
  namespace text not null,
  code text not null,
  version integer not null,
  subject_kind text not null,
  data_type text not null,
  allowed_uses text[] not null,
  operators text[] not null,
  rule_hash bytea not null,
  schema_spec jsonb not null,
  window_length interval,
  ttl interval,
  valid_from timestamptz not null,
  retired_at timestamptz,
  previous_id uuid,
  description text not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,domain,namespace,code,version),
  foreign key(customer_id,channel,scope_id,previous_id) references hi.definition(customer_id,channel,scope_id,id),
  check(version>0)
);

create table hi.attribute (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  object_id uuid not null,
  definition_id uuid not null,
  source_kind text not null,
  source_ref text not null,
  revision bigint not null,
  observed_at timestamptz not null,
  available_at timestamptz not null,
  raw_value text,
  raw_unit text,
  unit text,
  value_num numeric(24,8),
  value_bool boolean,
  value_text text,
  value_codes text[],
  value_at timestamptz,
  review_state text not null check(review_state in ('pending','approved','rejected','conflict','superseded')),
  locked boolean not null default false,
  reviewer uuid,
  verified_at timestamptz,
  expires_at timestamptz,
  processor text not null,
  confidence numeric(6,5) check(confidence between 0 and 1),
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,definition_id) references hi.definition(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,object_id,definition_id,source_kind,source_ref,revision),
  check(num_nonnulls(value_num,value_bool,value_text,value_codes,value_at)=1),
  check(not locked or (reviewer is not null and verified_at is not null)),
  check(review_state<>'approved' or verified_at is not null),
  object_revision bigint not null,
  foreign key(customer_id,channel,scope_id,object_id,object_revision)
    references hi.object_revision(customer_id,channel,scope_id,object_id,revision),
  unique(customer_id,channel,scope_id,id,object_id,object_revision)
);

create table hi.offer (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  object_id uuid not null,
  currency text not null check(currency ~ '^[A-Z]{3}$'),
  amount numeric(20,6) check(amount>=0),
  availability text not null,
  observed_at timestamptz not null,
  expires_at timestamptz not null,
  revision bigint not null,
  destination_ref uuid,
  source_ref text not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,object_id,revision),
  check(expires_at>observed_at),
  object_revision bigint not null,
  foreign key(customer_id,channel,scope_id,object_id,object_revision)
    references hi.object_revision(customer_id,channel,scope_id,object_id,revision),
  unique(customer_id,channel,scope_id,id,object_id,object_revision),
  market_kind text not null default 'market_catalog' check(market_kind='market_catalog'),
  foreign key(customer_id,channel,scope_id,market_kind) references hi.scope(customer_id,channel,scope_id,scope_kind)
);

create table hi.list_delta (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  receipt_id uuid not null,
  sn text not null,
  operation_id uuid,
  batch_id uuid,
  item_id uuid not null,
  row_revision integer not null,
  card_sequence bigint not null,
  action text not null,
  before_object uuid,
  after_object uuid,
  before_open boolean,
  after_open boolean,
  recipe_ref uuid,
  quantity numeric(20,6),
  unit text,
  undo_of uuid,
  child_ordinal integer not null check(child_ordinal>=0),
  before_digest bytea,
  after_digest bytea,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,receipt_id),
  unique(customer_id,channel,scope_id,sn,operation_id,item_id),
  unique(customer_id,channel,scope_id,sn,card_sequence),
  foreign key(customer_id,channel,scope_id,before_object) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,after_object) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,sn,operation_id) references public.hommio_list_operation(customer_id,sn,operation_id) deferrable initially deferred,
  unique(customer_id,channel,scope_id,sn,batch_id,child_ordinal),
  check(batch_id is not null or child_ordinal=0),
  card_subject uuid not null,
  card_kind text not null default 'card' check(card_kind='card'),
  route_id uuid not null,
  receipt_kind text not null check(receipt_kind in ('list_change','list_manual_submit','list_baseline')),
  purpose text not null default 'analysis' check(purpose='analysis'),
  permission_id uuid not null,
  receipt_use_id uuid not null,
  checkpoint_id uuid,
  checkpoint_kind text not null default 'list_checkpoint' check(checkpoint_kind='list_checkpoint'),
  checkpoint_use_id uuid,
  foreign key(customer_id,channel,scope_id,route_id,sn) references hi.route(customer_id,channel,scope_id,id,sn),
  foreign key(customer_id,channel,scope_id,card_subject,sn) references hi.subject(customer_id,channel,scope_id,id,sn),
  foreign key(customer_id,channel,scope_id,card_subject,card_kind) references hi.subject(customer_id,channel,scope_id,id,kind),
  foreign key(customer_id,channel,scope_id,receipt_id,card_subject,receipt_kind)
    references hi.receipt(customer_id,channel,scope_id,id,primary_subject,source_kind),
  foreign key(customer_id,channel,scope_id,receipt_use_id,receipt_id,card_subject,purpose,permission_id)
    references hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,source_subject_id,purpose,permission_id),
  foreign key(customer_id,channel,scope_id,checkpoint_id,card_subject,checkpoint_kind)
    references hi.receipt(customer_id,channel,scope_id,id,primary_subject,source_kind),
  foreign key(customer_id,channel,scope_id,checkpoint_use_id,checkpoint_id,card_subject,purpose)
    references hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,source_subject_id,purpose),
  foreign key(customer_id,sn,batch_id) references public.hommio_list_operation(customer_id,sn,operation_id)
    deferrable initially deferred,
  unique(customer_id,channel,scope_id,id,sn),
  foreign key(customer_id,channel,scope_id,undo_of,sn) references hi.list_delta(customer_id,channel,scope_id,id,sn),
  unique(customer_id,channel,scope_id,receipt_id,card_subject,permission_id),
  check(row_revision>0 and card_sequence>0),
  check(undo_of is null or undo_of<>id),
  check(batch_id is null or batch_id<>operation_id),
  check((checkpoint_id is null)=(checkpoint_use_id is null)),
  check((receipt_kind in ('list_change','list_manual_submit') and operation_id is not null and checkpoint_id is null
         and action<>'baseline' and (receipt_kind<>'list_manual_submit' or action in ('add','edit')))
     or (receipt_kind='list_baseline' and checkpoint_id is not null and operation_id is null and batch_id is null
         and action='baseline' and child_ordinal=0 and undo_of is null and before_object is null
         and before_open is null and before_digest is null and after_open is not null and after_digest is not null))
);

create unique index delta_baseline_once on hi.list_delta(customer_id,channel,scope_id,checkpoint_id,item_id)
  where receipt_kind='list_baseline';
create index delta_card_latest on hi.list_delta(customer_id,channel,scope_id,card_subject,item_id,card_sequence desc);
create index delta_by_use on hi.list_delta(customer_id,channel,scope_id,receipt_use_id);
create index delta_by_checkpoint_use on hi.list_delta(customer_id,channel,scope_id,checkpoint_use_id) where checkpoint_use_id is not null;

create table hi.job (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  receipt_id uuid,
  job_type text not null,
  dedupe_key text not null,
  processor_version text not null,
  input_rev bigint not null,
  epoch bigint not null,
  priority smallint not null,
  status text not null check(status in ('queued','running','retry','done','dead','cancelled')),
  next_at timestamptz not null default now(),
  attempts integer not null default 0,
  lease_id uuid,
  lease_until timestamptz,
  watermark jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_error text,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,receipt_id) references hi.receipt(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,job_type,dedupe_key,processor_version,input_rev),
  check(attempts>=0),
  check(status<>'running' or (lease_id is not null and lease_until is not null))
);

create index job_due on hi.job(next_at, priority desc) where status in ('queued','retry');

create table hi.run (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  job_id uuid not null,
  attempt integer not null,
  processor text not null,
  version text not null,
  as_of timestamptz not null,
  started_at timestamptz not null,
  finished_at timestamptz,
  usage_count jsonb not null,
  cost_usd numeric(20,8),
  error_code text,
  output_digest bytea,
  watermark jsonb,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,job_id) references hi.job(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,job_id,attempt),
  input_manifest_digest bytea,
  config_digest bytea
);

create table hi.utterance_source (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  receipt_id uuid not null,
  archive_use_id uuid not null,
  archive_purpose text not null default 'archive' check(archive_purpose='archive'),
  slot text not null,
  kind text not null check(kind in ('text','audio')),
  state text not null check(state in ('pending','ready','failed','deleted')),
  captured_at timestamptz not null,
  expires_at timestamptz not null,
  policy_version text not null,
  key_version text not null,
  byte_count bigint check(byte_count>=0),
  digest bytea,
  verified_at timestamptz,
  text_ciphertext bytea,
  object_key text,
  object_version text,
  mime_type text,
  duration_ms integer check(duration_ms>=0),
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,id,kind),
  unique(customer_id,channel,scope_id,id,receipt_id),
  unique(customer_id,channel,scope_id,receipt_id,slot,kind),
  foreign key(customer_id,channel,scope_id,archive_use_id,receipt_id,archive_purpose) references hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,purpose),
  check(expires_at>captured_at),
  check((kind='audio' and text_ciphertext is null) or
        (kind='text' and num_nonnulls(object_key,object_version,mime_type,duration_ms)=0)),
  check(state<>'ready' or
     (byte_count is not null and digest is not null and octet_length(digest)=32 and verified_at is not null
      and ((kind='text' and text_ciphertext is not null)
        or (kind='audio' and num_nonnulls(object_key,object_version,mime_type)=3 and byte_count>0)))),
  check(state<>'deleted' or num_nonnulls(text_ciphertext,object_key,object_version)=0)
);

create unique index audio_version_once on hi.utterance_source(customer_id,channel,scope_id,object_key,object_version)
  where object_version is not null;
create index source_expiry on hi.utterance_source(expires_at) where state<>'deleted';

create table hi.utterance_transcript (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  source_id uuid not null,
  receipt_id uuid not null,
  processing_use_id uuid not null,
  processing_purpose text not null,
  source_kind text not null default 'audio' check(source_kind='audio'),
  run_id uuid not null,
  revision bigint not null check(revision>0),
  language text,
  transcript_ciphertext bytea not null,
  available_at timestamptz not null,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,id,receipt_id),
  unique(customer_id,channel,scope_id,source_id,revision),
  unique(customer_id,channel,scope_id,source_id,run_id),
  foreign key(customer_id,channel,scope_id,source_id,source_kind) references hi.utterance_source(customer_id,channel,scope_id,id,kind),
  foreign key(customer_id,channel,scope_id,source_id,receipt_id)
    references hi.utterance_source(customer_id,channel,scope_id,id,receipt_id),
  foreign key(customer_id,channel,scope_id,processing_use_id,receipt_id,processing_purpose)
    references hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,purpose),
  foreign key(customer_id,channel,scope_id,run_id) references hi.run(customer_id,channel,scope_id,id)
);

alter table hi.utterance_source
  add column parent_transcript_id uuid,
  add check(parent_transcript_id is null or kind='text'),
  add foreign key(customer_id,channel,scope_id,parent_transcript_id)
    references hi.utterance_transcript(customer_id,channel,scope_id,id);

create table hi.interpretation (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  receipt_id uuid not null,
  subject_id uuid not null,
  subject_epoch bigint not null check(subject_epoch>0),
  receipt_use_id uuid not null,
  purpose text not null,
  definition_id uuid not null,
  run_id uuid not null,
  revision bigint not null check(revision>0),
  state text not null check(state in ('resolved','ambiguous','unknown','retracted')),
  payload jsonb not null check(jsonb_typeof(payload)='object'),
  input_digest bytea not null,
  processor_spec_digest bytea not null,
  effective_at timestamptz not null,
  available_at timestamptz not null,
  valid_until timestamptz not null,
  supersedes_id uuid,
  confidence numeric(6,5) check(confidence between 0 and 1),
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,receipt_id,definition_id,purpose,revision),
  unique(customer_id,channel,scope_id,receipt_id,definition_id,purpose,input_digest,processor_spec_digest),
  unique(customer_id,channel,scope_id,id,receipt_id,receipt_use_id,subject_id,purpose),
  unique(customer_id,channel,scope_id,id,purpose),
  unique(customer_id,channel,scope_id,id,receipt_id,definition_id,purpose),
  unique(customer_id,channel,scope_id,id,receipt_id),
  foreign key(customer_id,channel,scope_id,receipt_use_id,receipt_id,subject_id,purpose)
    references hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,source_subject_id,purpose),
  foreign key(customer_id,channel,scope_id,definition_id) references hi.definition(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,run_id) references hi.run(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,supersedes_id,receipt_id,definition_id,purpose)
    references hi.interpretation(customer_id,channel,scope_id,id,receipt_id,definition_id,purpose),
  check(supersedes_id is null or supersedes_id<>id),
  check(valid_until>effective_at)
);

create unique index interpretation_successor on hi.interpretation(customer_id,channel,scope_id,supersedes_id)
  where supersedes_id is not null;

create table hi.question_map (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  survey_id uuid not null,
  question_id uuid not null,
  question_rev bigint not null,
  option_key text not null,
  value_code text not null,
  definition_id uuid not null,
  subject_kind text not null,
  ttl interval not null,
  snapshot_hash bytea not null,
  approved_at timestamptz not null,
  withdrawn_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,definition_id) references hi.definition(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,survey_id,question_id,question_rev,option_key,definition_id),
  check(ttl>interval '0')
);

create table hi.evidence (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  receipt_id uuid not null,
  subject_id uuid not null,
  object_id uuid,
  definition_id uuid not null,
  permission_id uuid not null,
  run_id uuid not null,
  kind text not null check(kind in ('fact','declared','external','inferred','retraction')),
  observed_at timestamptz not null,
  available_at timestamptz not null,
  valid_until timestamptz not null,
  revoked_at timestamptz,
  corrects uuid,
  map_id uuid,
  source_rev bigint not null,
  value_json jsonb not null,
  reason text not null,
  confidence numeric(6,5) check(confidence between 0 and 1),
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,receipt_id) references hi.receipt(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,subject_id) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,definition_id) references hi.definition(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,run_id) references hi.run(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,corrects) references hi.evidence(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,map_id) references hi.question_map(customer_id,channel,scope_id,id),
  unique nulls not distinct(customer_id,channel,scope_id,receipt_id,subject_id,object_id,definition_id,purpose,origin_kind,source_rev,processor_spec_digest,input_digest),
  purpose text not null,
  origin_kind text not null,
  processor_spec_digest bytea not null,
  input_digest bytea not null,
  foreign key(customer_id,channel,scope_id,permission_id,subject_id,purpose)
    references hi.permission(customer_id,channel,scope_id,id,subject_id,purpose),
  unique(customer_id,channel,scope_id,id,subject_id,definition_id,purpose),
  unique(customer_id,channel,scope_id,id,receipt_id,subject_id,permission_id,purpose,origin_kind)
);

create table hi.feature (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  subject_id uuid not null,
  definition_id uuid not null,
  object_id uuid,
  permission_id uuid not null,
  run_id uuid not null,
  window_start timestamptz not null,
  as_of timestamptz not null,
  available_at timestamptz not null,
  watermark bigint not null,
  epoch bigint not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  coverage text not null check(coverage in ('known','unknown','partial')),
  reason text not null,
  value_num numeric(24,8),
  value_bool boolean,
  value_at timestamptz,
  value_text text,
  value_codes text[],
  is_current boolean not null default false,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,subject_id) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,definition_id) references hi.definition(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,run_id) references hi.run(customer_id,channel,scope_id,id),
  unique nulls not distinct(customer_id,channel,scope_id,subject_id,definition_id,object_id,purpose,as_of,watermark,revision),
  check(window_start<=as_of and as_of<=available_at),
  check(num_nonnulls(value_num,value_bool,value_at,value_text,value_codes)=case when coverage='unknown' then 0 else 1 end),
  unique(customer_id,channel,scope_id,id,subject_id),
  purpose text not null,
  revision bigint not null check(revision>0),
  foreign key(customer_id,channel,scope_id,permission_id,subject_id,purpose)
    references hi.permission(customer_id,channel,scope_id,id,subject_id,purpose),
  unique(customer_id,channel,scope_id,id,subject_id,definition_id,purpose)
);

create unique index one_current_feature on hi.feature(customer_id,channel,scope_id,subject_id,definition_id,object_id,purpose)
  nulls not distinct where is_current;
create index evidence_by_subject on hi.evidence(customer_id,channel,scope_id,subject_id,definition_id,purpose,available_at desc);

create table hi.definition_input (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  output_def_id uuid not null,
  slot text not null,
  input_def_id uuid not null,
  input_kind text not null,
  required boolean not null,
  primary key(customer_id,channel,scope_id,output_def_id,slot,input_def_id,input_kind),
  foreign key(customer_id,channel,scope_id,output_def_id) references hi.definition(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,input_def_id) references hi.definition(customer_id,channel,scope_id,id)
);

create table hi.lineage (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  feature_id uuid not null,
  subject_id uuid not null,
  purpose text not null,
  output_def_id uuid not null,
  slot text not null,
  input_def_id uuid not null,
  input_kind text not null default 'evidence' check(input_kind='evidence'),
  evidence_id uuid not null,
  weight numeric(12,6),
  primary key(customer_id,channel,scope_id,feature_id,slot,evidence_id),
  foreign key(customer_id,channel,scope_id,output_def_id,slot,input_def_id,input_kind)
    references hi.definition_input(customer_id,channel,scope_id,output_def_id,slot,input_def_id,input_kind),
  foreign key(customer_id,channel,scope_id,feature_id,subject_id,output_def_id,purpose) references hi.feature(customer_id,channel,scope_id,id,subject_id,definition_id,purpose),
  foreign key(customer_id,channel,scope_id,evidence_id,subject_id,input_def_id,purpose) references hi.evidence(customer_id,channel,scope_id,id,subject_id,definition_id,purpose)
);

create index lineage_by_evidence on hi.lineage(customer_id,channel,scope_id,evidence_id,feature_id);

create table hi.list_proof (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  evidence_id uuid not null,
  receipt_id uuid not null,
  subject_id uuid not null,
  permission_id uuid not null,
  purpose text not null,
  origin_kind text not null default 'list' check(origin_kind='list'),
  primary key(customer_id,channel,scope_id,evidence_id),
  foreign key(customer_id,channel,scope_id,evidence_id,receipt_id,subject_id,permission_id,purpose,origin_kind)
    references hi.evidence(customer_id,channel,scope_id,id,receipt_id,subject_id,permission_id,purpose,origin_kind),
  foreign key(customer_id,channel,scope_id,receipt_id,subject_id,permission_id) references hi.list_delta(customer_id,channel,scope_id,receipt_id,card_subject,permission_id)
);

create table hi.interpretation_proof (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  evidence_id uuid not null,
  receipt_id uuid not null,
  subject_id uuid not null,
  permission_id uuid not null,
  purpose text not null,
  origin_kind text not null default 'interpretation' check(origin_kind='interpretation'),
  primary key(customer_id,channel,scope_id,evidence_id),
  foreign key(customer_id,channel,scope_id,evidence_id,receipt_id,subject_id,permission_id,purpose,origin_kind)
    references hi.evidence(customer_id,channel,scope_id,id,receipt_id,subject_id,permission_id,purpose,origin_kind),
  interpretation_id uuid not null,
  foreign key(customer_id,channel,scope_id,interpretation_id,receipt_id,receipt_use_id,subject_id,purpose)
    references hi.interpretation(customer_id,channel,scope_id,id,receipt_id,receipt_use_id,subject_id,purpose),
  foreign key(customer_id,channel,scope_id,receipt_use_id,receipt_id,subject_id,purpose,permission_id)
    references hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,source_subject_id,purpose,permission_id),
  receipt_use_id uuid not null
);

create table hi.interpretation_input (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  interpretation_id uuid not null,
  slot text not null,
  ordinal integer not null check(ordinal>=0),
  input_receipt_id uuid,
  material_receipt_id uuid,
  material_use_id uuid,
  purpose text not null,
  input_evidence_id uuid,
  input_feature_id uuid,
  source_id uuid,
  transcript_id uuid,
  primary key(customer_id,channel,scope_id,interpretation_id,slot,ordinal),
  foreign key(customer_id,channel,scope_id,input_receipt_id) references hi.receipt(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,input_evidence_id) references hi.evidence(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,input_feature_id) references hi.feature(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,source_id) references hi.utterance_source(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,transcript_id) references hi.utterance_transcript(customer_id,channel,scope_id,id),
  check((num_nonnulls(input_receipt_id,source_id,transcript_id)=1)=(material_use_id is not null)),
  check((material_receipt_id is null)=(material_use_id is null)),
  check(input_receipt_id is null or input_receipt_id=material_receipt_id),
  foreign key(customer_id,channel,scope_id,interpretation_id,purpose)
    references hi.interpretation(customer_id,channel,scope_id,id,purpose),
  foreign key(customer_id,channel,scope_id,source_id,material_receipt_id)
    references hi.utterance_source(customer_id,channel,scope_id,id,receipt_id),
  foreign key(customer_id,channel,scope_id,transcript_id,material_receipt_id)
    references hi.utterance_transcript(customer_id,channel,scope_id,id,receipt_id),
  foreign key(customer_id,channel,scope_id,material_use_id,material_receipt_id,purpose)
    references hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,purpose),
  check(num_nonnulls(input_receipt_id,input_evidence_id,input_feature_id,source_id,transcript_id)=1)
);

create index interpretation_by_input_receipt_id on hi.interpretation_input(customer_id,channel,scope_id,input_receipt_id) where input_receipt_id is not null;

create index interpretation_by_input_evidence_id on hi.interpretation_input(customer_id,channel,scope_id,input_evidence_id) where input_evidence_id is not null;

create index interpretation_by_input_feature_id on hi.interpretation_input(customer_id,channel,scope_id,input_feature_id) where input_feature_id is not null;

create index interpretation_by_source_id on hi.interpretation_input(customer_id,channel,scope_id,source_id) where source_id is not null;

create index interpretation_by_transcript_id on hi.interpretation_input(customer_id,channel,scope_id,transcript_id) where transcript_id is not null;

create table hi.opportunity (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  decision_id uuid not null,
  object_id uuid not null,
  object_revision bigint not null,
  position integer not null,
  placement text not null,
  policy_version text not null,
  eligible boolean not null,
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  context_digest bytea not null,
  session_id uuid not null,
  environment text not null,
  context_version bigint not null,
  experiment_id uuid,
  arm text,
  source_rank integer,
  exclusion_codes text[],
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,session_id) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,object_scope_id,object_id,object_revision) references hi.object_revision(customer_id,channel,scope_id,object_id,revision),
  unique(customer_id,channel,scope_id,decision_id,placement,position),
  check(position>0 and expires_at>issued_at),
  check((experiment_id is null)=(arm is null)),
  check(environment in ('live','demo','test','preview')),
  object_scope_id uuid not null,
  market_route_id uuid,
  check((market_route_id is not null)=(object_scope_id<>scope_id)),
  foreign key(customer_id,channel,scope_id,market_route_id,object_scope_id) references hi.market_route(customer_id,channel,scope_id,id,market_scope_id),
  unique(customer_id,channel,scope_id,id,decision_id,placement,object_scope_id,object_id,object_revision,position)
);

create table hi.fact (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  receipt_id uuid not null,
  received_at timestamptz not null,
  event_name text not null,
  definition_id uuid not null,
  action_id uuid,
  parent_receipt uuid,
  turn_id uuid,
  search_id uuid,
  impression_id uuid,
  object_id uuid,
  placement text,
  position integer,
  page_id uuid,
  source_code text not null,
  properties jsonb not null,
  validity text not null check(validity in ('eligible','unknown','rejected')),
  reason text,
  primary key(customer_id,channel,scope_id,id,received_at),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,receipt_id,received_at) references hi.receipt(customer_id,channel,scope_id,id,received_at),
  unique(customer_id,channel,scope_id,receipt_id,received_at),
  foreign key(customer_id,channel,scope_id,definition_id) references hi.definition(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,parent_receipt) references hi.receipt(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,search_id) references hi.receipt(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,object_scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  check(jsonb_typeof(properties)='object'),
  decision_key uuid,
  opportunity_id uuid,
  object_scope_id uuid,
  object_revision bigint,
  market_route_id uuid,
  action_kind text,
  used_at timestamptz,
  response_to uuid,
  used_interpretation_id uuid,
  foreign key(customer_id,channel,scope_id,response_to) references hi.receipt(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,used_interpretation_id,response_to)
    references hi.interpretation(customer_id,channel,scope_id,id,receipt_id),
  check(used_interpretation_id is null or (response_to is not null and used_at is not null)),
  check((object_scope_id is null)=(object_id is null)),
  check((market_route_id is not null)=(object_scope_id is not null and object_scope_id<>scope_id)),
  foreign key(customer_id,channel,scope_id,market_route_id,object_scope_id)
    references hi.market_route(customer_id,channel,scope_id,id,market_scope_id),
  foreign key(customer_id,channel,object_scope_id,object_id,object_revision)
    references hi.object_revision(customer_id,channel,scope_id,object_id,revision),
  check(impression_id is null or opportunity_id is not null),
  check(opportunity_id is null or num_nonnulls(decision_key,placement,object_scope_id,object_id,object_revision,position)=6),
  foreign key(customer_id,channel,scope_id,opportunity_id,decision_key,placement,object_scope_id,object_id,object_revision,position)
    references hi.opportunity(customer_id,channel,scope_id,id,decision_id,placement,object_scope_id,object_id,object_revision,position)
) partition by range(received_at);

create index fact_by_turn on hi.fact(customer_id,channel,scope_id,turn_id,received_at) where turn_id is not null;
create index fact_by_response on hi.fact(customer_id,channel,scope_id,response_to) where response_to is not null;
create index fact_received_brin on hi.fact using brin(received_at);
-- 按获准启动日期预建连续 UTC 月分区。此稿不建任意日期的分区，不写任何事实。

create table hi.answer_basis (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  response_receipt_id uuid not null,
  claim_key text not null,
  ordinal integer not null check(ordinal>=0),
  basis_kind text not null check(basis_kind in ('catalog','attribute','offer','service','faq','publication','order')),
  object_scope_id uuid,
  market_route_id uuid,
  object_id uuid,
  object_revision bigint,
  attribute_id uuid,
  offer_id uuid,
  order_receipt_id uuid,
  order_use_id uuid,
  order_purpose text not null default 'serve' check(order_purpose='serve'),
  observed_at timestamptz not null,
  source_digest bytea not null,
  primary key(customer_id,channel,scope_id,response_receipt_id,claim_key,ordinal),
  foreign key(customer_id,channel,scope_id,response_receipt_id) references hi.receipt(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,object_scope_id,object_id,object_revision)
    references hi.object_revision(customer_id,channel,scope_id,object_id,revision),
  foreign key(customer_id,channel,scope_id,market_route_id,object_scope_id) references hi.market_route(customer_id,channel,scope_id,id,market_scope_id),
  check((market_route_id is not null)=(object_scope_id is not null and object_scope_id<>scope_id)),
  foreign key(customer_id,channel,object_scope_id,attribute_id,object_id,object_revision)
    references hi.attribute(customer_id,channel,scope_id,id,object_id,object_revision),
  foreign key(customer_id,channel,object_scope_id,offer_id,object_id,object_revision)
    references hi.offer(customer_id,channel,scope_id,id,object_id,object_revision),
  foreign key(customer_id,channel,scope_id,order_use_id,order_receipt_id,order_purpose) references hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,purpose),
  check((basis_kind='order' and num_nonnulls(object_scope_id,object_id,object_revision)=0
         and order_receipt_id is not null and order_use_id is not null)
    or (basis_kind<>'order' and num_nonnulls(object_scope_id,object_id,object_revision)=3
         and order_receipt_id is null and order_use_id is null)),
  check((basis_kind='attribute')=(attribute_id is not null)),
  check((basis_kind='offer')=(offer_id is not null))
);

create index answer_by_revision on hi.answer_basis(customer_id,channel,object_scope_id,object_id,object_revision) where object_id is not null;

-- 同店连接换代不改变上游记录的业务身份；每次读取仍能定位真实连接和批次。
alter table hi.connection add unique(customer_id,channel,scope_id,id,platform,account_ref);

create table hi.external_identity (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  person_id uuid not null,
  person_kind text not null default 'person' check(person_kind='person'),
  connection_id uuid not null,
  provider text not null,
  account_ref text not null,
  id_namespace text not null,
  key_version integer not null check(key_version>0),
  key_digest bytea not null,
  remote_ref_locator text,
  proof_ref uuid not null,
  verified_at timestamptz not null,
  available_at timestamptz not null,
  valid_from timestamptz not null,
  valid_to timestamptz,
  revoked_at timestamptz,
  revision bigint not null check(revision>0),
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,provider,account_ref,id_namespace,key_version,key_digest,revision),
  foreign key(customer_id,channel,scope_id,person_id,person_kind) references hi.subject(customer_id,channel,scope_id,id,kind),
  foreign key(customer_id,channel,scope_id,connection_id,provider,account_ref) references hi.connection(customer_id,channel,scope_id,id,platform,account_ref),
  check(valid_to is null or valid_to>valid_from)
);

create unique index external_identity_open on hi.external_identity
  (customer_id,channel,scope_id,provider,account_ref,id_namespace,key_version,key_digest)
  where valid_to is null and revoked_at is null;
create index external_identity_person on hi.external_identity(customer_id,channel,scope_id,person_id,available_at desc);

create table hi.sync_batch (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  connection_id uuid not null,
  platform text not null,
  account_ref text not null,
  stream text not null,
  mode text not null check(mode in ('baseline','incremental','reconcile')),
  filter_digest bytea not null,
  started_at timestamptz not null,
  finished_at timestamptz,
  coverage text not null check(coverage in ('running','partial','complete','failed')),
  cursor_ref text,
  from_watermark jsonb,
  to_watermark jsonb,
  pages integer not null default 0 check(pages>=0),
  generation bigint not null check(generation>0),
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,connection_id,stream,filter_digest,generation),
  unique(customer_id,channel,scope_id,id,platform,account_ref),
  foreign key(customer_id,channel,scope_id,connection_id,platform,account_ref) references hi.connection(customer_id,channel,scope_id,id,platform,account_ref),
  home_kind text not null default 'store' check(home_kind='store'),
  foreign key(customer_id,channel,scope_id,home_kind) references hi.scope(customer_id,channel,scope_id,scope_kind),
  check((coverage='running')=(finished_at is null)),
  check(finished_at is null or finished_at>=started_at),
  check(from_watermark is null or (jsonb_typeof(from_watermark)='object' and from_watermark<>'{}'::jsonb)),
  check(to_watermark is null or (coverage='complete' and jsonb_typeof(to_watermark)='object' and to_watermark<>'{}'::jsonb))
);
create index sync_last_complete on hi.sync_batch
  (customer_id,channel,scope_id,connection_id,stream,filter_digest,generation desc)
  where coverage='complete' and to_watermark is not null;

create table hi.external_campaign_version (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  platform text not null,
  account_ref text not null,
  campaign_ref text not null,
  revision bigint not null check(revision>0),
  source_token text not null,
  source_digest bytea not null,
  source_name text,
  source_state text not null,
  source_updated_at timestamptz,
  available_at timestamptz not null,
  batch_id uuid not null,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,platform,account_ref,campaign_ref,revision),
  unique(customer_id,channel,scope_id,platform,account_ref,campaign_ref,source_token,source_digest),
  unique(customer_id,channel,scope_id,id,platform,account_ref,campaign_ref),
  foreign key(customer_id,channel,scope_id,batch_id,platform,account_ref) references hi.sync_batch(customer_id,channel,scope_id,id,platform,account_ref)
);

create table hi.external_campaign_audience_version (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  platform text not null,
  account_ref text not null,
  campaign_ref text not null,
  campaign_version_id uuid not null,
  audience_ref text not null,
  group_refs jsonb not null check(jsonb_typeof(group_refs)='array'),
  coverage text not null check(coverage in ('complete','partial','unknown')),
  valid_until timestamptz,
  withdrawn_at timestamptz,
  source_revision text not null,
  source_digest bytea not null,
  available_at timestamptz not null,
  batch_id uuid not null,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,campaign_version_id,audience_ref,source_revision,source_digest),
  unique(customer_id,channel,scope_id,id,platform,account_ref,campaign_ref),
  foreign key(customer_id,channel,scope_id,campaign_version_id,platform,account_ref,campaign_ref)
    references hi.external_campaign_version(customer_id,channel,scope_id,id,platform,account_ref,campaign_ref),
  foreign key(customer_id,channel,scope_id,batch_id,platform,account_ref) references hi.sync_batch(customer_id,channel,scope_id,id,platform,account_ref)
);

create table hi.external_message_version (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  platform text not null,
  account_ref text not null,
  campaign_ref text not null,
  campaign_version_id uuid not null,
  message_ref text not null,
  variant_key text not null,
  language_key text not null,
  transport text not null,
  template_ref text,
  safe_content jsonb not null check(jsonb_typeof(safe_content)='object'),
  coverage text not null check(coverage in ('complete','partial','unknown')),
  expires_at timestamptz,
  withdrawn_at timestamptz,
  source_revision text not null,
  source_digest bytea not null,
  available_at timestamptz not null,
  batch_id uuid not null,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,campaign_version_id,message_ref,variant_key,language_key,source_revision,source_digest),
  unique(customer_id,channel,scope_id,id,platform,account_ref,campaign_ref),
  foreign key(customer_id,channel,scope_id,campaign_version_id,platform,account_ref,campaign_ref)
    references hi.external_campaign_version(customer_id,channel,scope_id,id,platform,account_ref,campaign_ref),
  foreign key(customer_id,channel,scope_id,batch_id,platform,account_ref) references hi.sync_batch(customer_id,channel,scope_id,id,platform,account_ref)
);

create unique index one_product_projection on hi.object(customer_id,channel,scope_id,product_id) where kind='product';
create unique index one_verified_attribute on hi.attribute(customer_id,channel,scope_id,object_id,definition_id)
  where review_state='approved';
create index catalog_by_scope on hi.offer(customer_id,channel,scope_id,object_id,observed_at desc);
create index recent_bindings on hi.binding(customer_id,channel,scope_id,session_id,verified_at desc);
create index delta_child_ops on hi.list_delta(customer_id,sn,operation_id);
create index delta_parent_ops on hi.list_delta(customer_id,sn,batch_id) where batch_id is not null;
create index proof_by_use on hi.interpretation(customer_id,channel,scope_id,receipt_use_id);
create index source_by_archive on hi.utterance_source(customer_id,channel,scope_id,archive_use_id);
-- 仅添加私有表的行级安全和默认拒绝。服务角色策略、授权入口与对象存储须独立演练。

alter table hi.scope enable row level security;
alter table hi.scope force row level security;
revoke all on hi.scope from public, anon, authenticated, service_role;

alter table hi.market_route enable row level security;
alter table hi.market_route force row level security;
revoke all on hi.market_route from public, anon, authenticated, service_role;

alter table hi.control enable row level security;
alter table hi.control force row level security;
revoke all on hi.control from public, anon, authenticated, service_role;

alter table hi.actor_grant enable row level security;
alter table hi.actor_grant force row level security;
revoke all on hi.actor_grant from public, anon, authenticated, service_role;

alter table hi.audit enable row level security;
alter table hi.audit force row level security;
revoke all on hi.audit from public, anon, authenticated, service_role;

alter table hi.tombstone enable row level security;
alter table hi.tombstone force row level security;
revoke all on hi.tombstone from public, anon, authenticated, service_role;

alter table hi.connection enable row level security;
alter table hi.connection force row level security;
revoke all on hi.connection from public, anon, authenticated, service_role;

alter table hi.capability enable row level security;
alter table hi.capability force row level security;
revoke all on hi.capability from public, anon, authenticated, service_role;

alter table hi.route enable row level security;
alter table hi.route force row level security;
revoke all on hi.route from public, anon, authenticated, service_role;

alter table hi.subject enable row level security;
alter table hi.subject force row level security;
revoke all on hi.subject from public, anon, authenticated, service_role;

alter table hi.binding enable row level security;
alter table hi.binding force row level security;
revoke all on hi.binding from public, anon, authenticated, service_role;

alter table hi.permission enable row level security;
alter table hi.permission force row level security;
revoke all on hi.permission from public, anon, authenticated, service_role;

alter table hi.receipt enable row level security;
alter table hi.receipt force row level security;
revoke all on hi.receipt from public, anon, authenticated, service_role;

alter table hi.receipt_use enable row level security;
alter table hi.receipt_use force row level security;
revoke all on hi.receipt_use from public, anon, authenticated, service_role;

alter table hi.receipt_attribution enable row level security;
alter table hi.receipt_attribution force row level security;
revoke all on hi.receipt_attribution from public, anon, authenticated, service_role;

alter table hi.concept enable row level security;
alter table hi.concept force row level security;
revoke all on hi.concept from public, anon, authenticated, service_role;

alter table hi.object enable row level security;
alter table hi.object force row level security;
revoke all on hi.object from public, anon, authenticated, service_role;

alter table hi.object_revision enable row level security;
alter table hi.object_revision force row level security;
revoke all on hi.object_revision from public, anon, authenticated, service_role;

alter table hi.variant enable row level security;
alter table hi.variant force row level security;
revoke all on hi.variant from public, anon, authenticated, service_role;

alter table hi.definition enable row level security;
alter table hi.definition force row level security;
revoke all on hi.definition from public, anon, authenticated, service_role;

alter table hi.attribute enable row level security;
alter table hi.attribute force row level security;
revoke all on hi.attribute from public, anon, authenticated, service_role;

alter table hi.offer enable row level security;
alter table hi.offer force row level security;
revoke all on hi.offer from public, anon, authenticated, service_role;

alter table hi.list_delta enable row level security;
alter table hi.list_delta force row level security;
revoke all on hi.list_delta from public, anon, authenticated, service_role;

alter table hi.job enable row level security;
alter table hi.job force row level security;
revoke all on hi.job from public, anon, authenticated, service_role;

alter table hi.run enable row level security;
alter table hi.run force row level security;
revoke all on hi.run from public, anon, authenticated, service_role;

alter table hi.utterance_source enable row level security;
alter table hi.utterance_source force row level security;
revoke all on hi.utterance_source from public, anon, authenticated, service_role;

alter table hi.utterance_transcript enable row level security;
alter table hi.utterance_transcript force row level security;
revoke all on hi.utterance_transcript from public, anon, authenticated, service_role;

alter table hi.interpretation enable row level security;
alter table hi.interpretation force row level security;
revoke all on hi.interpretation from public, anon, authenticated, service_role;

alter table hi.question_map enable row level security;
alter table hi.question_map force row level security;
revoke all on hi.question_map from public, anon, authenticated, service_role;

alter table hi.evidence enable row level security;
alter table hi.evidence force row level security;
revoke all on hi.evidence from public, anon, authenticated, service_role;

alter table hi.feature enable row level security;
alter table hi.feature force row level security;
revoke all on hi.feature from public, anon, authenticated, service_role;

alter table hi.definition_input enable row level security;
alter table hi.definition_input force row level security;
revoke all on hi.definition_input from public, anon, authenticated, service_role;

alter table hi.lineage enable row level security;
alter table hi.lineage force row level security;
revoke all on hi.lineage from public, anon, authenticated, service_role;

alter table hi.list_proof enable row level security;
alter table hi.list_proof force row level security;
revoke all on hi.list_proof from public, anon, authenticated, service_role;

alter table hi.interpretation_proof enable row level security;
alter table hi.interpretation_proof force row level security;
revoke all on hi.interpretation_proof from public, anon, authenticated, service_role;

alter table hi.interpretation_input enable row level security;
alter table hi.interpretation_input force row level security;
revoke all on hi.interpretation_input from public, anon, authenticated, service_role;

alter table hi.opportunity enable row level security;
alter table hi.opportunity force row level security;
revoke all on hi.opportunity from public, anon, authenticated, service_role;

alter table hi.fact enable row level security;
alter table hi.fact force row level security;
revoke all on hi.fact from public, anon, authenticated, service_role;

alter table hi.answer_basis enable row level security;
alter table hi.answer_basis force row level security;
revoke all on hi.answer_basis from public, anon, authenticated, service_role;

alter table hi.external_identity enable row level security;
alter table hi.external_identity force row level security;
revoke all on hi.external_identity from public, anon, authenticated, service_role;

alter table hi.sync_batch enable row level security;
alter table hi.sync_batch force row level security;
revoke all on hi.sync_batch from public, anon, authenticated, service_role;

alter table hi.external_campaign_version enable row level security;
alter table hi.external_campaign_version force row level security;
revoke all on hi.external_campaign_version from public, anon, authenticated, service_role;

alter table hi.external_campaign_audience_version enable row level security;
alter table hi.external_campaign_audience_version force row level security;
revoke all on hi.external_campaign_audience_version from public, anon, authenticated, service_role;

alter table hi.external_message_version enable row level security;
alter table hi.external_message_version force row level security;
revoke all on hi.external_message_version from public, anon, authenticated, service_role;

-- H02-S。NULL 表示未取得可信归档字段；发送状态独立保存。
alter table hi.external_campaign_version add column source_archived boolean;
create index campaign_archived_revision on hi.external_campaign_version
  (customer_id,channel,scope_id,platform,account_ref,campaign_ref,revision)
  where source_archived is true;

-- 仅保存本站已批准的来源关联 Banner。scope_id 为展示范围，source_scope_id 为来源店。
-- id 是本次批准的幂等键；活动可独立存在，卡、个人名单与邮件 HTML 不复制到发布记录。
create table hi.content_publication (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null,
  approval_digest bytea not null check(octet_length(approval_digest)=32),
  source_scope_id uuid not null,
  market_route_id uuid,
  platform text not null,
  account_ref text not null,
  campaign_ref text not null,
  campaign_version_id uuid not null,
  source_audience_version_id uuid not null,
  message_version_id uuid not null,
  local_campaign_id uuid not null,
  local_campaign_revision integer not null check(local_campaign_revision>0),
  object_id uuid not null,
  object_revision bigint not null,
  placement text not null check(placement='for_you_banner'),
  action_key text not null check(btrim(action_key)<>''),
  language_key text not null check(btrim(language_key)<>''),
  audience_mode text not null check(audience_mode='source_campaign'),
  local_restriction_revision integer check(local_restriction_revision between 1 and local_campaign_revision),
  purpose text not null check(btrim(purpose)<>''),
  approved_by uuid not null,
  approved_at timestamptz not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  revoked_at timestamptz,
  revocation_reason text,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,local_campaign_id,placement,action_key,language_key,local_campaign_revision),
  check((market_route_id is not null)=(scope_id<>source_scope_id)),
  check(ends_at>starts_at and ends_at>approved_at),
  check((revoked_at is null)=(revocation_reason is null)),
  check(revoked_at is null or (revoked_at>=approved_at and btrim(revocation_reason)<>'')),
  foreign key(customer_id,channel,source_scope_id,market_route_id,scope_id)
    references hi.market_route(customer_id,channel,scope_id,id,market_scope_id),
  foreign key(customer_id,channel,source_scope_id,campaign_version_id,platform,account_ref,campaign_ref)
    references hi.external_campaign_version(customer_id,channel,scope_id,id,platform,account_ref,campaign_ref),
  foreign key(customer_id,channel,source_scope_id,source_audience_version_id,platform,account_ref,campaign_ref)
    references hi.external_campaign_audience_version(customer_id,channel,scope_id,id,platform,account_ref,campaign_ref),
  foreign key(customer_id,channel,source_scope_id,message_version_id,platform,account_ref,campaign_ref)
    references hi.external_message_version(customer_id,channel,scope_id,id,platform,account_ref,campaign_ref),
  foreign key(local_campaign_id,customer_id,channel) references public.hommio_campaign(id,customer_id,channel),
  foreign key(customer_id,channel,scope_id,object_id,object_revision)
    references hi.object_revision(customer_id,channel,scope_id,object_id,revision)
);

create index publication_by_source on hi.content_publication
  (customer_id,channel,source_scope_id,platform,account_ref,campaign_ref);
create index publication_for_slot on hi.content_publication
  (customer_id,channel,scope_id,placement,language_key,starts_at,ends_at);
alter table hi.content_publication enable row level security;
alter table hi.content_publication force row level security;
revoke all on hi.content_publication from public, anon, authenticated, service_role;

commit;

