-- H02 物理设计草案，非发布脚本。不得直接执行。需先拆分并建立离线验收基线。

-- ========= B =========
-- 仅在 R1 修补和验收后。
create unique index concurrently hi_template_owner on public.hommio_saved_audience(id,customer_id,channel);

-- 复用已保存受众的不可变规则版本
create table hi.rule (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  template_id uuid,
  rule_key uuid not null,
  version integer not null,
  expression jsonb not null,
  definition_hash bytea not null,
  unit text not null,
  approved_at timestamptz,
  disabled_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  unique(customer_id,channel,scope_id,rule_key,version),
  foreign key(template_id,customer_id,channel) references public.hommio_saved_audience(id,customer_id,channel)
);
create index rule_q0 on hi.rule(customer_id,channel,scope_id,template_id);
alter table hi.rule enable row level security;
alter table hi.rule force row level security;
revoke all on hi.rule from public,anon,authenticated,service_role;
create policy scoped on hi.rule for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.rule to hi_publish;

-- 每个主体按定义版本三态判断，空为未知
create table hi.evaluation (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  rule_id uuid not null,
  subject_id uuid not null,
  session_id uuid,
  as_of timestamptz not null,
  result boolean,
  conditions jsonb not null,
  reasons text[] not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  run_id uuid not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,rule_id) references hi.rule(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,subject_id) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,session_id) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,run_id) references hi.run(customer_id,channel,scope_id,id),
  unique nulls not distinct(customer_id,channel,scope_id,rule_id,subject_id,session_id,as_of)
);
create index evaluation_q0 on hi.evaluation(customer_id,channel,scope_id,subject_id,expires_at);
alter table hi.evaluation enable row level security;
alter table hi.evaluation force row level security;
revoke all on hi.evaluation from public,anon,authenticated,service_role;
create policy scoped on hi.evaluation for all to hi_publish,hi_reader using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.evaluation to hi_publish;
grant select on hi.evaluation to hi_reader;



-- ========= P1 =========

-- 审批后的入口、排序与外部内容映射版本
create table hi.strategy (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  strategy_ref uuid not null,
  version integer not null,
  placement text not null,
  rule_id uuid,
  config jsonb not null,
  external_revision text,
  campaign_object uuid,
  approved_by uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  revoked_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,rule_id) references hi.rule(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,campaign_object) references hi.object(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,strategy_ref,version),
  check(ends_at>starts_at)
);
create index strategy_q0 on hi.strategy(customer_id,channel,scope_id,placement,starts_at);
alter table hi.strategy enable row level security;
alter table hi.strategy force row level security;
revoke all on hi.strategy from public,anon,authenticated,service_role;
create policy scoped on hi.strategy for all to hi_publish,hi_reader using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.strategy to hi_publish;
grant select on hi.strategy to hi_reader;

-- 按稳定实验主体分组，保留未曝光对照
create table hi.assignment (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  experiment_id uuid not null,
  subject_id uuid not null,
  strategy_id uuid not null,
  arm text not null,
  assigned_at timestamptz not null,
  probability numeric(9,8) not null check(probability>0 and probability<=1),
  follow_until timestamptz not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,subject_id) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,strategy_id) references hi.strategy(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,experiment_id,subject_id),
  unique(customer_id,channel,scope_id,id,strategy_id)
);
create index assignment_q0 on hi.assignment(customer_id,channel,scope_id,experiment_id,arm);
alter table hi.assignment enable row level security;
alter table hi.assignment force row level security;
revoke all on hi.assignment from public,anon,authenticated,service_role;
create policy scoped on hi.assignment for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.assignment to hi_publish;

-- 关联原观察机会与策略，不复写展示
create table hi.decision (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  receipt_id uuid not null,
  strategy_id uuid not null,
  assignment_id uuid,
  evaluation_id uuid,
  decided_at timestamptz not null,
  expires_at timestamptz not null,
  fallback text,
  opportunity_key uuid not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,receipt_id) references hi.receipt(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,strategy_id) references hi.strategy(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,assignment_id,strategy_id) references hi.assignment(customer_id,channel,scope_id,id,strategy_id),
  foreign key(customer_id,channel,scope_id,evaluation_id) references hi.evaluation(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,receipt_id),
  unique(customer_id,channel,scope_id,opportunity_key)
);
create index decision_q0 on hi.decision(customer_id,channel,scope_id,strategy_id,decided_at);
alter table hi.decision enable row level security;
alter table hi.decision force row level security;
revoke all on hi.decision from public,anon,authenticated,service_role;
create policy scoped on hi.decision for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.decision to hi_publish;

-- 选择与排除分开存，未选无展示位
create table hi.candidate (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  decision_id uuid not null,
  object_id uuid not null,
  position integer,
  selected boolean not null,
  reason text not null,
  score numeric(16,8),
  source_revision bigint not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,decision_id) references hi.decision(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,decision_id,object_id),
  unique(customer_id,channel,scope_id,decision_id,position),
  check(selected=(position is not null))
);
create index candidate_q0 on hi.candidate(customer_id,channel,scope_id,object_id);
alter table hi.candidate enable row level security;
alter table hi.candidate force row level security;
revoke all on hi.candidate from public,anon,authenticated,service_role;
create policy scoped on hi.candidate for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.candidate to hi_publish;

-- 核验支付、取消、部分退款、服务结果与回执版本
create table hi.outcome (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  receipt_id uuid not null,
  source_tx text not null,
  line_ref text not null,
  adjustment_ref text not null,
  revision bigint not null,
  kind text not null,
  subject_id uuid,
  object_id uuid,
  decision_id uuid,
  verified_at timestamptz not null,
  available_at timestamptz not null,
  quantity numeric(20,6),
  net_delta numeric(20,6),
  currency text,
  observed_until timestamptz,
  proof_digest bytea not null,
  occurred_at timestamptz not null,
  gross_delta numeric(20,6),
  discount_delta numeric(20,6),
  variable_cost numeric(20,6),
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,receipt_id) references hi.receipt(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,subject_id) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,decision_id) references hi.decision(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,source_tx,line_ref,kind,adjustment_ref,revision),
  check((net_delta is null)=(currency is null))
);
create index outcome_q0 on hi.outcome(customer_id,channel,scope_id,subject_id,verified_at);
create index outcome_q1 on hi.outcome(customer_id,channel,scope_id,decision_id);
alter table hi.outcome enable row level security;
alter table hi.outcome force row level security;
revoke all on hi.outcome from public,anon,authenticated,service_role;
create policy scoped on hi.outcome for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.outcome to hi_publish;

-- 外部写回需独立授权、外发幂等与回流标记
create table hi.delivery (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  job_id uuid not null,
  permission_id uuid not null,
  connection_id uuid not null,
  external_key text not null,
  payload_digest bytea not null,
  receipt_ref text,
  status text not null,
  sent_at timestamptz,
  cleared_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,job_id) references hi.job(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,permission_id) references hi.permission(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,connection_id) references hi.connection(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,connection_id,external_key)
);
create index delivery_q0 on hi.delivery(customer_id,channel,scope_id,status,sent_at);
alter table hi.delivery enable row level security;
alter table hi.delivery force row level security;
revoke all on hi.delivery from public,anon,authenticated,service_role;
create policy scoped on hi.delivery for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.delivery to hi_publish;

-- P1 单独批准才持久化的主题需求表示
create table hi.need_vector (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  subject_id uuid not null,
  permission_id uuid not null,
  feature_id uuid not null,
  model_id uuid not null,
  dimensions integer not null check(dimensions=1536),
  metric text not null check(metric='cosine'),
  topic_id uuid not null,
  as_of timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  vec public.vector(1536) not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,subject_id) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,permission_id,subject_id) references hi.permission(customer_id,channel,scope_id,id,subject_id),
  foreign key(customer_id,channel,scope_id,feature_id,subject_id) references hi.feature(customer_id,channel,scope_id,id,subject_id),
  foreign key(customer_id,channel,scope_id,topic_id) references hi.concept(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,model_id,dimensions,metric) references hi.model(customer_id,channel,scope_id,id,dimensions,metric),
  unique(customer_id,channel,scope_id,subject_id,topic_id,model_id,as_of)
);
create index need_vector_q0 on hi.need_vector(customer_id,channel,scope_id,subject_id,expires_at);
alter table hi.need_vector enable row level security;
alter table hi.need_vector force row level security;
revoke all on hi.need_vector from public,anon,authenticated,service_role;
create policy scoped on hi.need_vector for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.need_vector to hi_publish;



-- ========= P2 =========

-- 每品牌、任务、用途单独登记训练快照
create table hi.dataset (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  task text not null,
  version text not null,
  label_id uuid not null,
  features_version text not null,
  split_spec jsonb not null,
  cutoff timestamptz not null,
  horizon interval not null,
  manifest_digest bytea not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,label_id) references hi.definition(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,task,version),
  check(horizon>interval '0')
);
create index dataset_q0 on hi.dataset(customer_id,channel,scope_id,expires_at);
alter table hi.dataset enable row level security;
alter table hi.dataset force row level security;
revoke all on hi.dataset from public,anon,authenticated,service_role;
create policy scoped on hi.dataset for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert,update on hi.dataset to hi_publish;

-- 时点样本与观察完整性，未知不能作负例
create table hi.example (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  dataset_id uuid not null,
  subject_id uuid not null,
  permission_id uuid not null,
  as_of timestamptz not null,
  known_until timestamptz not null,
  label boolean,
  outcome_id uuid,
  split text not null check(split in ('train','validation','test')),
  feature_digest bytea not null,
  censored boolean not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,dataset_id) references hi.dataset(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,subject_id) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,permission_id,subject_id) references hi.permission(customer_id,channel,scope_id,id,subject_id),
  foreign key(customer_id,channel,scope_id,outcome_id) references hi.outcome(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,dataset_id,subject_id,as_of),
  check(not censored or label is null)
);
create index example_q0 on hi.example(customer_id,channel,scope_id,subject_id);
alter table hi.example enable row level security;
alter table hi.example force row level security;
revoke all on hi.example from public,anon,authenticated,service_role;
create policy scoped on hi.example for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.example to hi_publish;

-- 复购、相似群与意图各自评分，不能当会员资格
create table hi.prediction (
  customer_id bigint not null,
  channel text not null check(channel in ('dtc','amazon')),
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  model_id uuid not null,
  dataset_id uuid not null,
  subject_id uuid not null,
  object_id uuid,
  run_id uuid not null,
  as_of timestamptz not null,
  horizon interval not null,
  score numeric(9,8) not null check(score between 0 and 1),
  evaluated_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  reason_codes text[] not null,
  primary key(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id),
  foreign key(customer_id,channel,scope_id,model_id) references hi.model(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,dataset_id) references hi.dataset(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,subject_id) references hi.subject(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,object_id) references hi.object(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,run_id) references hi.run(customer_id,channel,scope_id,id),
  unique nulls not distinct(customer_id,channel,scope_id,model_id,dataset_id,subject_id,object_id,as_of,horizon)
);
create index prediction_q0 on hi.prediction(customer_id,channel,scope_id,subject_id,expires_at);
alter table hi.prediction enable row level security;
alter table hi.prediction force row level security;
revoke all on hi.prediction from public,anon,authenticated,service_role;
create policy scoped on hi.prediction for all to hi_publish using (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid) with check (customer_id=nullif(current_setting('hi.brand',true),'')::bigint and channel=current_setting('hi.channel',true) and scope_id=nullif(current_setting('hi.scope',true),'')::uuid);
grant select,insert on hi.prediction to hi_publish;


