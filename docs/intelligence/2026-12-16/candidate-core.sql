-- H02 物理设计草案，非发布脚本。不得直接执行。需先拆分并建立离线验收基线。

-- ========= S1 =========
-- 前置角色由 DBA 配置，均为 NOLOGIN NOBYPASSRLS 组，表所有者独立，应用无成员切换权。
create schema hi;
revoke all on schema hi from public,anon,authenticated,service_role;
alter default privileges in schema hi revoke all on tables from public,anon,authenticated,service_role;
-- 用私有 schema 的专用建表角色执行。函数的 PUBLIC 默认权限还要在该专用角色的全局默认权限中撤销。
-- 每个将来创建的函数均在同一事务显式 REVOKE EXECUTE 后按签名授予。
grant usage on schema hi to hi_admin,hi_identity,hi_ingest,hi_queue,hi_catalog,hi_publish,hi_audit,hi_reader;

-- 稳定业务来源，渠道主范围也用显式记录
create table hi.scope (
  customer_id bigint not null references public.customer(id),
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null default gen_random_uuid(),
  provider text not null,
  account_ref text not null,
  store_ref text not null,
  market text not null,
  catalog_ref text not null,
  state text not null check(state in ('active','paused','revoked')),
  epoch bigint not null default 1,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  primary key(customer_id,channel,scope_id),
  unique(customer_id,channel,provider,account_ref,store_ref,market,catalog_ref),
  check(epoch>0),
  check(btrim(store_ref)<>'' and btrim(account_ref)<>'' and btrim(market)<>'' and btrim(catalog_ref)<>'')
);
create index scope_q0 on hi.scope(customer_id,channel,scope_id,state);
alter table hi.scope enable row level security;
alter table hi.scope force row level security;
revoke all on hi.scope from public,anon,authenticated,service_role;
create policy scoped on hi.scope for all to hi_admin,hi_identity,hi_ingest,hi_catalog,hi_publish,hi_queue,hi_reader using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.scope to hi_admin;
grant select on hi.scope to hi_identity,hi_ingest,hi_catalog,hi_publish,hi_queue,hi_reader;

-- 凭据引用代次，明文仅在原密钥服务
create table hi.connection (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
create index connection_q0 on hi.connection(customer_id,channel,scope_id,platform,revoked_at);
alter table hi.connection enable row level security;
alter table hi.connection force row level security;
revoke all on hi.connection from public,anon,authenticated,service_role;
create policy scoped on hi.connection for all to hi_admin using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.connection to hi_admin;

-- 来源分能力连续探测，最近有效代次由服务核验
create table hi.capability (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
create index capability_q0 on hi.capability(customer_id,channel,scope_id,capability,observed_at desc);
alter table hi.capability enable row level security;
alter table hi.capability force row level security;
revoke all on hi.capability from public,anon,authenticated,service_role;
create policy scoped on hi.capability for all to hi_admin,hi_publish,hi_catalog,hi_identity,hi_reader using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.capability to hi_admin;
grant select on hi.capability to hi_publish,hi_catalog,hi_identity,hi_reader;

-- 登记卡与当前市场目录路由，变更留历史
create table hi.route (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  check(ends_at is null or ends_at>starts_at)
);
create index route_q0 on hi.route(customer_id,channel,scope_id,sn,slot,ends_at);
alter table hi.route enable row level security;
alter table hi.route force row level security;
revoke all on hi.route from public,anon,authenticated,service_role;
create policy scoped on hi.route for all to hi_admin,hi_identity,hi_ingest,hi_catalog,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.route to hi_admin;
grant select on hi.route to hi_identity,hi_ingest,hi_catalog,hi_publish;

-- 按来源和入口控制能力、预算与版本
create table hi.control (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
create index control_q0 on hi.control(customer_id,channel,scope_id,placement,feature,effective_at desc);
alter table hi.control enable row level security;
alter table hi.control force row level security;
revoke all on hi.control from public,anon,authenticated,service_role;
create policy scoped on hi.control for all to hi_admin,hi_identity,hi_ingest,hi_catalog,hi_publish,hi_queue,hi_reader using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.control to hi_admin;
grant select on hi.control to hi_identity,hi_ingest,hi_catalog,hi_publish,hi_queue,hi_reader;

-- 运营成员或作业主体授权，按动作拆分
create table hi.actor_grant (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
create index actor_grant_q0 on hi.actor_grant(customer_id,channel,scope_id,principal,permission,expires_at);
alter table hi.actor_grant enable row level security;
alter table hi.actor_grant force row level security;
revoke all on hi.actor_grant from public,anon,authenticated,service_role;
create policy scoped on hi.actor_grant for all to hi_admin using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.actor_grant to hi_admin;

-- 卡、会话、访客、个人各自独立，外部标识仅保留分域 HMAC
create table hi.subject (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,kind,key_version,opaque_ref),
  unique(customer_id,channel,scope_id,id,kind),
  unique(customer_id,channel,scope_id,id,sn),
  foreign key(customer_id,sn) references public.hommio_card(customer_id,sn),
  check(kind<>'session' or expires_at is not null),
  check((kind in ('card','session'))=(sn is not null)),
  unique(customer_id,sn,id)
);
create index subject_q0 on hi.subject(customer_id,channel,scope_id,sn,kind,expires_at);
alter table hi.subject enable row level security;
alter table hi.subject force row level security;
revoke all on hi.subject from public,anon,authenticated,service_role;
create policy scoped on hi.subject for all to hi_identity,hi_ingest,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.subject to hi_identity;
grant select on hi.subject to hi_ingest,hi_publish;

-- 会话与已验证个人关联，解绑保留区间
create table hi.binding (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  unique(customer_id,channel,scope_id,session_id,verified_at)
);
create index binding_q0 on hi.binding(customer_id,channel,scope_id,person_id,expires_at);
alter table hi.binding enable row level security;
alter table hi.binding force row level security;
revoke all on hi.binding from public,anon,authenticated,service_role;
create policy scoped on hi.binding for all to hi_identity,hi_ingest,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.binding to hi_identity;
grant select on hi.binding to hi_ingest,hi_publish;

-- 主体用途与授权依据，回溯时保留实际获知时间
create table hi.permission (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  check(expires_at>effective_at)
);
create index permission_q0 on hi.permission(customer_id,channel,scope_id,subject_id,purpose,expires_at);
alter table hi.permission enable row level security;
alter table hi.permission force row level security;
revoke all on hi.permission from public,anon,authenticated,service_role;
create policy scoped on hi.permission for all to hi_identity,hi_publish,hi_ingest using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.permission to hi_identity;
grant select on hi.permission to hi_publish,hi_ingest;

-- 删除和撤权屏障，仅存去标识引用，无主体级联
create table hi.tombstone (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
create index tombstone_q0 on hi.tombstone(customer_id,channel,scope_id,hold_until);
alter table hi.tombstone enable row level security;
alter table hi.tombstone force row level security;
revoke all on hi.tombstone from public,anon,authenticated,service_role;
create policy scoped on hi.tombstone for all to hi_identity,hi_ingest,hi_publish,hi_queue using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.tombstone to hi_identity;
grant select on hi.tombstone to hi_ingest,hi_publish,hi_queue;

-- 授权、导出、人工复核和回退审计
create table hi.audit (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
create index audit_q0 on hi.audit(customer_id,channel,scope_id,at_time desc);
alter table hi.audit enable row level security;
alter table hi.audit force row level security;
revoke all on hi.audit from public,anon,authenticated,service_role;
create policy scoped on hi.audit for all to hi_audit,hi_admin,hi_identity,hi_ingest,hi_queue,hi_catalog,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant insert on hi.audit to hi_audit;
grant insert on hi.audit to hi_admin,hi_identity,hi_ingest,hi_queue,hi_catalog,hi_publish;

create unique index one_live_route on hi.route(customer_id,channel,sn,slot) where ends_at is null;
create unique index one_active_card on hi.subject(customer_id,channel,scope_id,sn) where kind='card' and revoked_at is null;
create unique index one_binding on hi.binding(customer_id,channel,scope_id,session_id) where revoked_at is null;
alter table public.hommio_device_session add column intelligence_session_id uuid;
alter table public.hommio_device_session add constraint hi_device_subject foreign key(customer_id,sn,intelligence_session_id) references hi.subject(customer_id,sn,id) not valid;
create unique index concurrently hi_device_ref on public.hommio_device_session(customer_id,sn,intelligence_session_id) where intelligence_session_id is not null;

-- ========= S2 =========
-- 兼容阶段保留原唯一键，分段单独运行并检查索引有效性。CONCURRENTLY 不放在事务块内。
alter table public.hommio_product add column source_scope_id uuid;
alter table public.hommio_product add constraint hi_product_scope foreign key(customer_id,channel,source_scope_id) references hi.scope(customer_id,channel,scope_id) not valid;
create unique index concurrently hi_product_owner on public.hommio_product(id,customer_id,channel,source_scope_id);
create unique index concurrently hi_product_external on public.hommio_product(customer_id,channel,source_scope_id,external_id);

-- 行业标准的范围投影与品牌私有概念
create table hi.concept (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
create index concept_q0 on hi.concept(customer_id,channel,scope_id,language,label);
alter table hi.concept enable row level security;
alter table hi.concept force row level security;
revoke all on hi.concept from public,anon,authenticated,service_role;
create policy scoped on hi.concept for all to hi_catalog,hi_ingest,hi_publish,hi_reader using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.concept to hi_catalog;
grant select on hi.concept to hi_ingest,hi_publish,hi_reader;

-- 类型化对象登记，内容以发布版本快照为准
create table hi.object (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  foreign key(product_id,customer_id,channel,scope_id) references public.hommio_product(id,customer_id,channel,source_scope_id),
  check((kind in ('product','variant'))=(product_id is not null)),
  check((kind='category')=(concept_id is not null)),
  check(kind<>'variant' or parent_id is not null),
  unique(customer_id,channel,scope_id,id,product_id),
  foreign key(customer_id,channel,scope_id,parent_id,product_id) references hi.object(customer_id,channel,scope_id,id,product_id)
);
create index object_q0 on hi.object(customer_id,channel,scope_id,product_id);
create index object_q1 on hi.object(customer_id,channel,scope_id,kind,withdrawn_at,valid_until);
alter table hi.object enable row level security;
alter table hi.object force row level security;
revoke all on hi.object from public,anon,authenticated,service_role;
create policy scoped on hi.object for all to hi_catalog,hi_ingest,hi_publish,hi_reader using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.object to hi_catalog;
grant select on hi.object to hi_ingest,hi_publish,hi_reader;

-- 规格在来源内唯一，不以可变 SKU 作主键
create table hi.variant (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
create index variant_q0 on hi.variant(customer_id,channel,scope_id,sku);
alter table hi.variant enable row level security;
alter table hi.variant force row level security;
revoke all on hi.variant from public,anon,authenticated,service_role;
create policy scoped on hi.variant for all to hi_catalog,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.variant to hi_catalog;
grant select on hi.variant to hi_publish;

-- 市场规格价格和可售历史
create table hi.offer (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,object_id,revision),
  check(expires_at>observed_at)
);
create index offer_q0 on hi.offer(customer_id,channel,scope_id,object_id,observed_at desc);
alter table hi.offer enable row level security;
alter table hi.offer force row level security;
revoke all on hi.offer from public,anon,authenticated,service_role;
create policy scoped on hi.offer for all to hi_catalog,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.offer to hi_catalog;
grant select on hi.offer to hi_publish;

-- 商品属性、消费者维度、事件及标签合同
create table hi.definition (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  domain text not null check(domain in ('attribute','feature','event','label','metric')),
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
create index definition_q0 on hi.definition(customer_id,channel,scope_id,domain,code,retired_at);
alter table hi.definition enable row level security;
alter table hi.definition force row level security;
revoke all on hi.definition from public,anon,authenticated,service_role;
create policy scoped on hi.definition for all to hi_catalog,hi_ingest,hi_publish,hi_reader using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.definition to hi_catalog;
grant select on hi.definition to hi_ingest,hi_publish,hi_reader;

-- 每个商品或规格的候选与已选证据分离
create table hi.attribute (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  check(review_state<>'approved' or verified_at is not null)
);
create index attribute_q0 on hi.attribute(customer_id,channel,scope_id,review_state,available_at);
create index attribute_q1 on hi.attribute(customer_id,channel,scope_id,definition_id,value_num);
alter table hi.attribute enable row level security;
alter table hi.attribute force row level security;
revoke all on hi.attribute from public,anon,authenticated,service_role;
create policy scoped on hi.attribute for all to hi_catalog,hi_publish,hi_reader using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.attribute to hi_catalog;
grant select on hi.attribute to hi_publish,hi_reader;

-- 商品搭配、替代、内容适配与分类映射，方向有别
create table hi.edge (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  left_id uuid not null,
  right_id uuid not null,
  relation text not null,
  source_ref text not null,
  revision bigint not null,
  verified_at timestamptz,
  valid_until timestamptz,
  revoked_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,left_id) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,right_id) references hi.object(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,left_id,right_id,relation,source_ref,revision),
  check(left_id<>right_id)
);
create index edge_q0 on hi.edge(customer_id,channel,scope_id,right_id,relation);
alter table hi.edge enable row level security;
alter table hi.edge force row level security;
revoke all on hi.edge from public,anon,authenticated,service_role;
create policy scoped on hi.edge for all to hi_catalog,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.edge to hi_catalog;
grant select on hi.edge to hi_publish;

-- 题卷、选项、用途和版本快照，删除原题不级联
create table hi.question_map (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
create index question_map_q0 on hi.question_map(customer_id,channel,scope_id,question_id,question_rev);
alter table hi.question_map enable row level security;
alter table hi.question_map force row level security;
revoke all on hi.question_map from public,anon,authenticated,service_role;
create policy scoped on hi.question_map for all to hi_catalog,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.question_map to hi_catalog;
grant select on hi.question_map to hi_publish;

-- 继承品牌选定外部分群，不复制全部营销行为
create table hi.segment (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  connection_id uuid not null,
  external_id text not null,
  source_type text not null,
  definition_version bigint not null,
  definition_hash bytea,
  summary jsonb,
  definition_state text not null,
  read_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,connection_id) references hi.connection(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,connection_id,source_type,external_id,definition_version)
);
create index segment_q0 on hi.segment(customer_id,channel,scope_id,external_id,read_at desc);
alter table hi.segment enable row level security;
alter table hi.segment force row level security;
revoke all on hi.segment from public,anon,authenticated,service_role;
create policy scoped on hi.segment for all to hi_catalog,hi_publish,hi_reader using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.segment to hi_catalog;
grant select on hi.segment to hi_publish,hi_reader;

-- 只记录有许可的已验证结果，缓存继续独立核验
create table hi.membership (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  segment_id uuid not null,
  subject_id uuid not null,
  subject_kind text not null default 'person' check(subject_kind='person'),
  permission_id uuid not null,
  checked_at timestamptz not null,
  available_at timestamptz not null,
  result boolean,
  reason text not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,segment_id) references hi.segment(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,subject_id,subject_kind) references hi.subject(customer_id,channel,scope_id,id,kind),
  foreign key(customer_id,channel,scope_id,permission_id,subject_id) references hi.permission(customer_id,channel,scope_id,id,subject_id),
  unique(customer_id,channel,scope_id,segment_id,subject_id,checked_at),
  check(expires_at>checked_at)
);
create index membership_q0 on hi.membership(customer_id,channel,scope_id,subject_id,expires_at);
alter table hi.membership enable row level security;
alter table hi.membership force row level security;
revoke all on hi.membership from public,anon,authenticated,service_role;
create policy scoped on hi.membership for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.membership to hi_publish;

create unique index one_verified_value on hi.attribute(customer_id,channel,scope_id,object_id,definition_id) where review_state='approved';
create unique index one_product on hi.object(customer_id,channel,scope_id,product_id) where kind='product';

-- ========= S3 =========
-- 避免只用事件 UUID 验证归属，先评估索引写放大。
create unique index concurrently hi_event_owner on public.hommio_event(id,customer_id,channel);

-- 跨月幂等登记，事件、回执或成功子变化的唯一入口
create table hi.receipt (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,source_kind,source_key,source_revision),
  unique(customer_id,channel,scope_id,id,received_at),
  foreign key(customer_id,channel,scope_id,primary_subject) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,session_id,session_kind) references hi.subject(customer_id,channel,scope_id,id,kind),
  foreign key(customer_id,channel,scope_id,permission_id,primary_subject) references hi.permission(customer_id,channel,scope_id,id,subject_id),
  foreign key(customer_id,channel,scope_id,supersedes) references hi.receipt(customer_id,channel,scope_id,id),
  check(permission_id is null or primary_subject is not null),
  check(schema_version>0),
  foreign key(business_event,customer_id,channel) references public.hommio_event(id,customer_id,channel),
  check(source_revision>=0 and expires_at>received_at)
);
create index receipt_q0 on hi.receipt(customer_id,channel,scope_id,received_at);
create index receipt_q1 on hi.receipt(customer_id,channel,scope_id,primary_subject,occurred_at desc);
alter table hi.receipt enable row level security;
alter table hi.receipt force row level security;
revoke all on hi.receipt from public,anon,authenticated,service_role;
create policy scoped on hi.receipt for all to hi_ingest,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.receipt to hi_ingest;
grant select on hi.receipt to hi_publish;

-- 清单同事务有效变化，保留删除和改名两端
create table hi.list_delta (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  receipt_id uuid not null,
  sn text not null,
  operation_id uuid not null,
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
  foreign key(customer_id,channel,scope_id,receipt_id) references hi.receipt(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,receipt_id),
  unique(customer_id,channel,scope_id,sn,operation_id,item_id),
  unique(customer_id,channel,scope_id,sn,card_sequence),
  foreign key(customer_id,channel,scope_id,before_object) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,after_object) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,undo_of) references hi.list_delta(customer_id,channel,scope_id,id),
  foreign key(customer_id,sn,operation_id) references public.hommio_list_operation(customer_id,sn,operation_id) deferrable initially deferred,
  unique(customer_id,channel,scope_id,sn,batch_id,child_ordinal),
  check(batch_id is not null or child_ordinal=0)
);
create index list_delta_q0 on hi.list_delta(customer_id,channel,scope_id,sn,item_id,card_sequence desc);
alter table hi.list_delta enable row level security;
alter table hi.list_delta force row level security;
revoke all on hi.list_delta from public,anon,authenticated,service_role;
create policy scoped on hi.list_delta for all to hi_ingest,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.list_delta to hi_ingest;
grant select on hi.list_delta to hi_publish;

-- 同事务 outbox 加独立处理租约，一目标一任务
create table hi.job (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
create index job_q0 on hi.job(customer_id,channel,scope_id,status,priority,next_at);
create index job_q1 on hi.job(customer_id,channel,scope_id,lease_until);
alter table hi.job enable row level security;
alter table hi.job force row level security;
revoke all on hi.job from public,anon,authenticated,service_role;
create policy scoped on hi.job for all to hi_queue,hi_publish,hi_ingest,hi_catalog,hi_identity using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.job to hi_queue;
grant select on hi.job to hi_publish;
grant insert on hi.job to hi_ingest,hi_catalog,hi_identity;

-- 每次执行截止、水位、输入输出与费用
create table hi.run (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  unique(customer_id,channel,scope_id,job_id,attempt)
);
create index run_q0 on hi.run(customer_id,channel,scope_id,started_at);
alter table hi.run enable row level security;
alter table hi.run force row level security;
revoke all on hi.run from public,anon,authenticated,service_role;
create policy scoped on hi.run for all to hi_queue,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.run to hi_queue;
grant select on hi.run to hi_publish;

-- 不可变事实、声明、推断和更正，以可知时间重放
create table hi.evidence (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  foreign key(customer_id,channel,scope_id,permission_id,subject_id) references hi.permission(customer_id,channel,scope_id,id,subject_id),
  foreign key(customer_id,channel,scope_id,run_id) references hi.run(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,corrects) references hi.evidence(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,map_id) references hi.question_map(customer_id,channel,scope_id,id),
  unique nulls not distinct(customer_id,channel,scope_id,receipt_id,subject_id,object_id,definition_id,source_rev)
);
create index evidence_q0 on hi.evidence(customer_id,channel,scope_id,subject_id,definition_id,available_at desc);
create index evidence_q1 on hi.evidence(customer_id,channel,scope_id,object_id,observed_at);
alter table hi.evidence enable row level security;
alter table hi.evidence force row level security;
revoke all on hi.evidence from public,anon,authenticated,service_role;
create policy scoped on hi.evidence for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.evidence to hi_publish;

-- 时点特征，布尔三态用 coverage 区分
create table hi.feature (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  foreign key(customer_id,channel,scope_id,permission_id,subject_id) references hi.permission(customer_id,channel,scope_id,id,subject_id),
  foreign key(customer_id,channel,scope_id,run_id) references hi.run(customer_id,channel,scope_id,id),
  unique nulls not distinct(customer_id,channel,scope_id,subject_id,definition_id,object_id,as_of,watermark),
  check(window_start<=as_of and as_of<=available_at),
  check(num_nonnulls(value_num,value_bool,value_at,value_text,value_codes)=case when coverage='unknown' then 0 else 1 end),
  unique(customer_id,channel,scope_id,id,subject_id)
);
create index feature_q0 on hi.feature(customer_id,channel,scope_id,definition_id,as_of);
create index feature_q1 on hi.feature(customer_id,channel,scope_id,subject_id,as_of desc);
create index feature_q2 on hi.feature(customer_id,channel,scope_id,expires_at);
alter table hi.feature enable row level security;
alter table hi.feature force row level security;
revoke all on hi.feature from public,anon,authenticated,service_role;
create policy scoped on hi.feature for all to hi_publish,hi_reader using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.feature to hi_publish;
grant select on hi.feature to hi_reader;

-- 特征与支持证据多对多，反向用于撤销定位
create table hi.lineage (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  feature_id uuid not null,
  evidence_id uuid not null,
  weight numeric(12,6),
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,feature_id) references hi.feature(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,evidence_id) references hi.evidence(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,feature_id,evidence_id)
);
create index lineage_q0 on hi.lineage(customer_id,channel,scope_id,evidence_id);
alter table hi.lineage enable row level security;
alter table hi.lineage force row level security;
revoke all on hi.lineage from public,anon,authenticated,service_role;
create policy scoped on hi.lineage for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.lineage to hi_publish;

-- 主体与对象的待购、兴趣、核实购买各自留证
create table hi.relation (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  subject_id uuid not null,
  object_id uuid not null,
  kind text not null,
  evidence_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  revoked_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,subject_id) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,evidence_id) references hi.evidence(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,subject_id,object_id,kind,evidence_id)
);
create index relation_q0 on hi.relation(customer_id,channel,scope_id,object_id,kind,ends_at);
alter table hi.relation enable row level security;
alter table hi.relation force row level security;
revoke all on hi.relation from public,anon,authenticated,service_role;
create policy scoped on hi.relation for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.relation to hi_publish;

-- 原策略候选集、展示机会与对照版本，P0 仅记录
create table hi.opportunity (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,decision_id,placement,position),
  unique(customer_id,channel,scope_id,decision_id,placement,object_id,position),
  check(position>0 and expires_at>issued_at),
  check((experiment_id is null)=(arm is null)),
  check(environment in ('live','demo','test','preview'))
);
create index opportunity_q0 on hi.opportunity(customer_id,channel,scope_id,session_id,issued_at);
alter table hi.opportunity enable row level security;
alter table hi.opportunity force row level security;
revoke all on hi.opportunity from public,anon,authenticated,service_role;
create policy scoped on hi.opportunity for all to hi_ingest,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.opportunity to hi_ingest;
grant select on hi.opportunity to hi_publish;

-- 按接收月分区，一收件仅一事实，其他字段按字典校验
create table hi.fact (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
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
  decision_id uuid,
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
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  check(jsonb_typeof(properties)='object'),
  foreign key(customer_id,channel,scope_id,decision_id,placement,object_id,position) references hi.opportunity(customer_id,channel,scope_id,decision_id,placement,object_id,position),
  check(decision_id is null or num_nonnulls(placement,object_id,position)=3)
) partition by range(received_at);
create index fact_q0 on hi.fact(customer_id,channel,scope_id,event_name,received_at);
create index fact_q1 on hi.fact(customer_id,channel,scope_id,action_id);
create index fact_q2 on hi.fact(customer_id,channel,scope_id,impression_id);
create index fact_q3 on hi.fact(customer_id,channel,scope_id,search_id);
alter table hi.fact enable row level security;
alter table hi.fact force row level security;
revoke all on hi.fact from public,anon,authenticated,service_role;
create policy scoped on hi.fact for all to hi_ingest,hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.fact to hi_ingest;
grant select on hi.fact to hi_publish;

create unique index one_business_event on hi.receipt(business_event) where business_event is not null;
create unique index one_current_feature on hi.feature(customer_id,channel,scope_id,subject_id,definition_id,object_id) nulls not distinct where is_current;
create unique index once_visible on hi.receipt(customer_id,channel,scope_id,source_key) where source_kind='impression';
create index fact_time_brin on hi.fact using brin(received_at);
-- 示例边界。按投运时间生成连续 UTC 月分区，提前建未来两月，禁止直接对子表授权。
create table hi.fact_202701 partition of hi.fact for values from ('2027-01-01 00:00+00') to ('2027-02-01 00:00+00');
alter table hi.fact_202701 enable row level security;
alter table hi.fact_202701 force row level security;
revoke all on hi.fact_202701 from public,anon,authenticated,service_role;


-- ========= S4 =========

-- 不可变模型空间、提示词/构建版本与评测
create table hi.model (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  provider text not null,
  model_name text not null,
  model_version text not null,
  task text not null,
  dimensions integer,
  metric text,
  document_version text not null,
  query_version text not null,
  artifact_digest bytea not null,
  evaluation jsonb not null,
  state text not null,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  revoked_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,task,artifact_digest),
  unique(customer_id,channel,scope_id,id,dimensions,metric),
  check(task<>'embedding' or (dimensions is not null and dimensions>0 and metric is not null)),
  check(state in ('candidate','shadow','active','retired','blocked'))
);
create index model_q0 on hi.model(customer_id,channel,scope_id,task,state);
alter table hi.model enable row level security;
alter table hi.model force row level security;
revoke all on hi.model from public,anon,authenticated,service_role;
create policy scoped on hi.model for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.model to hi_publish;

-- 私有商品、规格、内容、分类分段
create table hi.document (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  object_id uuid not null,
  object_revision bigint not null,
  chunk integer not null,
  language text not null,
  builder text not null,
  content_hash bytea not null,
  clean_text text not null,
  terms tsvector generated always as (to_tsvector('pg_catalog.simple'::regconfig,clean_text)) stored,
  published_at timestamptz,
  expires_at timestamptz,
  withdrawn_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,object_id,object_revision,chunk,language,builder),
  check(chunk>=0)
);
create index document_q0 on hi.document(customer_id,channel,scope_id,language,published_at);
create index document_q1 on hi.document(customer_id,channel,scope_id,content_hash);
alter table hi.document enable row level security;
alter table hi.document force row level security;
revoke all on hi.document from public,anon,authenticated,service_role;
create policy scoped on hi.document for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.document to hi_publish;

-- 1536 维余弦候选，每次查询绑定同一模型
create table hi.embedding (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  document_id uuid not null,
  model_id uuid not null,
  dimensions integer not null default 1536 check(dimensions=1536),
  metric text not null default 'cosine' check(metric='cosine'),
  vec public.vector(1536) not null,
  run_id uuid not null,
  verified_at timestamptz,
  retired_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,document_id) references hi.document(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,model_id,dimensions,metric) references hi.model(customer_id,channel,scope_id,id,dimensions,metric),
  unique(customer_id,channel,scope_id,document_id,model_id),
  foreign key(customer_id,channel,scope_id,run_id) references hi.run(customer_id,channel,scope_id,id),
  check(public.vector_norm(vec)>0)
);
create index embedding_q0 on hi.embedding(customer_id,channel,scope_id,model_id,retired_at);
alter table hi.embedding enable row level security;
alter table hi.embedding force row level security;
revoke all on hi.embedding from public,anon,authenticated,service_role;
create policy scoped on hi.embedding for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.embedding to hi_publish;

-- 影子对照，不含原问答、录音或个体向量
create table hi.retrieval (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  receipt_id uuid not null,
  model_id uuid not null,
  run_id uuid not null,
  strategy text not null,
  snapshot_hash bytea not null,
  requested_k integer not null,
  eligible_count bigint not null,
  latency_ms integer not null,
  fallback text,
  valid_until timestamptz not null,
  cost_usd numeric(18,8),
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,receipt_id) references hi.receipt(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,model_id) references hi.model(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,run_id) references hi.run(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,receipt_id,model_id,strategy,snapshot_hash),
  check(requested_k>0)
);
create index retrieval_q0 on hi.retrieval(customer_id,channel,scope_id,strategy,valid_until);
alter table hi.retrieval enable row level security;
alter table hi.retrieval force row level security;
revoke all on hi.retrieval from public,anon,authenticated,service_role;
create policy scoped on hi.retrieval for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.retrieval to hi_publish;

-- 按版本与路线保留对照候选、拒绝理由和排名
create table hi.hit (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  retrieval_id uuid not null,
  object_id uuid not null,
  document_id uuid,
  position integer not null,
  score double precision,
  eligible boolean not null,
  reason text not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,retrieval_id) references hi.retrieval(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,document_id) references hi.document(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,retrieval_id,position),
  unique(customer_id,channel,scope_id,retrieval_id,object_id)
);
create index hit_q0 on hi.hit(customer_id,channel,scope_id,object_id);
alter table hi.hit enable row level security;
alter table hi.hit force row level security;
revoke all on hi.hit from public,anon,authenticated,service_role;
create policy scoped on hi.hit for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.hit to hi_publish;

create index document_search on hi.document using gin(terms);
-- HNSW 仅就同模型的独立子集压测后建立，禁止全模型混建。
