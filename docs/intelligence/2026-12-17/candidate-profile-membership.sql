-- H02-F/I/S 第二批。评审文件，不属于 migrations。仅依赖首批且尚未开放读写的 hi。
-- 旧 core 中的 segment 和 membership 由本文件设计取代，禁止与旧稿叠加安装。
begin;

alter table hi.question_map add unique(customer_id,channel,scope_id,id,survey_id,question_id,question_rev,option_key,definition_id,subject_kind);
alter table hi.evidence add unique(customer_id,channel,scope_id,id,map_id,definition_id);
alter table hi.evidence add check(origin_kind<>'survey' or (map_id is not null and kind='declared'));
alter table hi.evidence add check(origin_kind<>'external_property' or kind='external');
alter table hi.external_identity add unique(customer_id,channel,scope_id,id,provider,account_ref,person_id);
alter table hi.external_identity add unique(customer_id,channel,scope_id,id,provider,account_ref);
alter table hi.sync_batch add unique(customer_id,channel,scope_id,id,platform,account_ref,coverage);

-- 原答卷可随原题级联删除。冻结已验证的源键、映射和摘要，无级联指针。
create table hi.survey_proof (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  evidence_id uuid not null,
  receipt_id uuid not null,
  receipt_use_id uuid not null,
  permission_id uuid not null,
  purpose text not null,
  subject_id uuid not null,
  subject_kind text not null,
  origin_kind text not null default 'survey' check(origin_kind='survey'),
  map_id uuid not null,
  definition_id uuid not null,
  response_id uuid not null,
  submission_id uuid not null,
  survey_id uuid not null,
  question_id uuid not null,
  question_rev bigint not null,
  option_key text not null,
  source_digest bytea not null check(octet_length(source_digest)=32),
  primary key(customer_id,channel,scope_id,evidence_id),
  foreign key(customer_id,channel,scope_id,evidence_id,receipt_id,subject_id,permission_id,purpose,origin_kind)
    references hi.evidence(customer_id,channel,scope_id,id,receipt_id,subject_id,permission_id,purpose,origin_kind),
  foreign key(customer_id,channel,scope_id,evidence_id,map_id,definition_id)
    references hi.evidence(customer_id,channel,scope_id,id,map_id,definition_id),
  foreign key(customer_id,channel,scope_id,map_id,survey_id,question_id,question_rev,option_key,definition_id,subject_kind)
    references hi.question_map(customer_id,channel,scope_id,id,survey_id,question_id,question_rev,option_key,definition_id,subject_kind),
  foreign key(customer_id,channel,scope_id,subject_id,subject_kind)
    references hi.subject(customer_id,channel,scope_id,id,kind),
  foreign key(customer_id,channel,scope_id,receipt_use_id,receipt_id,subject_id,purpose,permission_id)
    references hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,source_subject_id,purpose,permission_id)
);
create index survey_proof_source on hi.survey_proof(customer_id,channel,scope_id,submission_id,response_id);
create index survey_proof_map on hi.survey_proof(customer_id,channel,scope_id,map_id);

create table hi.external_proof (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  evidence_id uuid not null,
  origin_kind text not null default 'external_property' check(origin_kind='external_property'),
  receipt_id uuid not null,
  receipt_use_id uuid not null,
  subject_id uuid not null,
  permission_id uuid not null,
  purpose text not null,
  identity_id uuid not null,
  batch_id uuid not null,
  platform text not null,
  account_ref text not null,
  field_key text not null,
  source_revision text not null,
  field_state text not null check(field_state in ('value','explicit_clear')),
  source_digest bytea not null check(octet_length(source_digest)=32),
  primary key(customer_id,channel,scope_id,evidence_id),
  foreign key(customer_id,channel,scope_id,evidence_id,receipt_id,subject_id,permission_id,purpose,origin_kind)
    references hi.evidence(customer_id,channel,scope_id,id,receipt_id,subject_id,permission_id,purpose,origin_kind),
  foreign key(customer_id,channel,scope_id,receipt_use_id,receipt_id,subject_id,purpose,permission_id)
    references hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,source_subject_id,purpose,permission_id),
  foreign key(customer_id,channel,scope_id,identity_id,platform,account_ref,subject_id)
    references hi.external_identity(customer_id,channel,scope_id,id,provider,account_ref,person_id),
  foreign key(customer_id,channel,scope_id,batch_id,platform,account_ref)
    references hi.sync_batch(customer_id,channel,scope_id,id,platform,account_ref)
);
create index external_proof_field on hi.external_proof(customer_id,channel,scope_id,identity_id,field_key,source_revision);
create index external_proof_batch on hi.external_proof(customer_id,channel,scope_id,batch_id);

-- 当前取值是有版本的业务选择，同时保留不同来源的候选。此切片只发布主体级属性。
alter table hi.evidence add column subject_wide boolean generated always as (object_id is null) stored;
alter table hi.feature add column subject_wide boolean generated always as (object_id is null) stored;
alter table hi.evidence add unique(customer_id,channel,scope_id,id,subject_id,definition_id,purpose,subject_wide);
alter table hi.feature add unique(customer_id,channel,scope_id,id,subject_id,definition_id,purpose,subject_wide);
create table hi.profile_selection (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  subject_id uuid not null,
  definition_id uuid not null,
  purpose text not null,
  permission_id uuid not null,
  subject_wide boolean not null default true check(subject_wide),
  revision bigint not null check(revision>0),
  policy_revision text not null,
  source_key text not null,
  state text not null check(state in ('selected','cleared','conflict','withdrawn')),
  evidence_id uuid,
  feature_id uuid,
  reason_code text not null,
  effective_at timestamptz not null,
  available_at timestamptz not null,
  valid_until timestamptz,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,subject_id,definition_id,purpose,revision),
  unique(customer_id,channel,scope_id,subject_id,definition_id,purpose,source_key),
  foreign key(customer_id,channel,scope_id,permission_id,subject_id,purpose)
    references hi.permission(customer_id,channel,scope_id,id,subject_id,purpose),
  foreign key(customer_id,channel,scope_id,definition_id)
    references hi.definition(customer_id,channel,scope_id,id),
  foreign key(customer_id,channel,scope_id,evidence_id,subject_id,definition_id,purpose,subject_wide)
    references hi.evidence(customer_id,channel,scope_id,id,subject_id,definition_id,purpose,subject_wide),
  foreign key(customer_id,channel,scope_id,feature_id,subject_id,definition_id,purpose,subject_wide)
    references hi.feature(customer_id,channel,scope_id,id,subject_id,definition_id,purpose,subject_wide),
  check((state='selected' and num_nonnulls(evidence_id,feature_id)=1)
     or (state='cleared' and evidence_id is not null and feature_id is null)
     or (state in ('conflict','withdrawn') and num_nonnulls(evidence_id,feature_id)=0)),
  check(valid_until is null or valid_until>effective_at)
);
create index profile_selection_asof on hi.profile_selection(customer_id,channel,scope_id,subject_id,purpose,definition_id,effective_at desc,revision desc);
create index profile_selection_permission on hi.profile_selection(customer_id,channel,scope_id,permission_id);
create index profile_selection_evidence on hi.profile_selection(customer_id,channel,scope_id,evidence_id);
create index profile_selection_feature on hi.profile_selection(customer_id,channel,scope_id,feature_id);

-- 保留实际比较过的候选来源，便于解释不同来源冲突或改变采用策略。
alter table hi.profile_selection add unique(customer_id,channel,scope_id,id,subject_id,definition_id,purpose);
create table hi.profile_selection_input (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  selection_id uuid not null,
  ordinal integer not null check(ordinal>=0),
  subject_id uuid not null,
  definition_id uuid not null,
  purpose text not null,
  subject_wide boolean not null default true check(subject_wide),
  evidence_id uuid,
  feature_id uuid,
  primary key(customer_id,channel,scope_id,selection_id,ordinal),
  unique nulls not distinct(customer_id,channel,scope_id,selection_id,evidence_id,feature_id),
  foreign key(customer_id,channel,scope_id,selection_id,subject_id,definition_id,purpose)
    references hi.profile_selection(customer_id,channel,scope_id,id,subject_id,definition_id,purpose),
  foreign key(customer_id,channel,scope_id,evidence_id,subject_id,definition_id,purpose,subject_wide)
    references hi.evidence(customer_id,channel,scope_id,id,subject_id,definition_id,purpose,subject_wide),
  foreign key(customer_id,channel,scope_id,feature_id,subject_id,definition_id,purpose,subject_wide)
    references hi.feature(customer_id,channel,scope_id,id,subject_id,definition_id,purpose,subject_wide),
  check(num_nonnulls(evidence_id,feature_id)=1)
);
create index profile_input_by_evidence on hi.profile_selection_input(customer_id,channel,scope_id,evidence_id) where evidence_id is not null;
create index profile_input_by_feature on hi.profile_selection_input(customer_id,channel,scope_id,feature_id) where feature_id is not null;

-- 群的长期键与其规则版本分开。重连同一账号只增加同步批次。
create table hi.group_ref (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  platform text not null,
  account_ref text not null,
  group_kind text not null check(group_kind in ('segment','list')),
  remote_id text not null,
  first_batch_id uuid not null,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,platform,account_ref,group_kind,remote_id),
  unique(customer_id,channel,scope_id,id,platform,account_ref,group_kind),
  unique(customer_id,channel,scope_id,id,platform,account_ref,group_kind,remote_id),
  foreign key(customer_id,channel,scope_id,first_batch_id,platform,account_ref)
    references hi.sync_batch(customer_id,channel,scope_id,id,platform,account_ref)
);

create table hi.segment (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  group_id uuid not null,
  platform text not null,
  account_ref text not null,
  group_kind text not null,
  revision bigint not null check(revision>0),
  state text not null check(state in ('observed','processing','withdrawn')),
  rule_coverage text not null check(rule_coverage in ('known','partial','unknown')),
  source_rule jsonb,
  source_token text not null,
  source_digest bytea not null check(octet_length(source_digest)=32),
  source_as_of timestamptz,
  available_at timestamptz not null,
  batch_id uuid not null,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,group_id,revision),
  unique(customer_id,channel,scope_id,group_id,source_token,source_digest),
  unique(customer_id,channel,scope_id,id,group_id),
  foreign key(customer_id,channel,scope_id,group_id,platform,account_ref,group_kind)
    references hi.group_ref(customer_id,channel,scope_id,id,platform,account_ref,group_kind),
  foreign key(customer_id,channel,scope_id,batch_id,platform,account_ref)
    references hi.sync_batch(customer_id,channel,scope_id,id,platform,account_ref),
  check(rule_coverage<>'known' or source_rule is not null)
);

-- 来源活动的每项纳入或排除引用。保存解析历史，未解析可保留原证据。
create table hi.campaign_group_ref (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  audience_version_id uuid not null,
  platform text not null,
  account_ref text not null,
  campaign_ref text not null,
  audience_role text not null check(audience_role in ('include','exclude')),
  ordinal integer not null check(ordinal>=0),
  revision bigint not null check(revision>0),
  group_kind text not null check(group_kind in ('segment','list','unsupported')),
  remote_id text,
  resolution text not null check(resolution in ('resolved','unknown','unsupported')),
  group_id uuid,
  version_mode text not null check(version_mode in ('current','pinned','unknown')),
  group_version_id uuid,
  available_at timestamptz not null,
  primary key(customer_id,channel,scope_id,audience_version_id,audience_role,ordinal,revision),
  foreign key(customer_id,channel,scope_id,audience_version_id,platform,account_ref,campaign_ref)
    references hi.external_campaign_audience_version(customer_id,channel,scope_id,id,platform,account_ref,campaign_ref),
  foreign key(customer_id,channel,scope_id,group_id,platform,account_ref,group_kind,remote_id)
    references hi.group_ref(customer_id,channel,scope_id,id,platform,account_ref,group_kind,remote_id),
  foreign key(customer_id,channel,scope_id,group_version_id,group_id)
    references hi.segment(customer_id,channel,scope_id,id,group_id),
  check((resolution='resolved' and group_id is not null and remote_id is not null
           and group_kind in ('segment','list') and version_mode in ('current','pinned')
           and ((version_mode='pinned')=(group_version_id is not null)))
     or (resolution in ('unknown','unsupported') and group_id is null and group_version_id is null))
);
create index campaign_group_reverse on hi.campaign_group_ref(customer_id,channel,scope_id,group_id,audience_version_id)
  where group_id is not null;

-- 每一行是一次已封存的单人或单群查询范围，只绑定终态批次。
create table hi.membership_batch (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  batch_id uuid not null,
  platform text not null,
  account_ref text not null,
  group_kind text not null,
  axis text not null check(axis in ('person','group')),
  target_id uuid not null,
  target_identity_id uuid,
  target_group_id uuid,
  coverage text not null check(coverage in ('complete','partial','failed')),
  consistency text not null check(consistency in ('unproven','stable_snapshot','confirmed_scope')),
  validation_ref text,
  source_as_of timestamptz,
  sealed_at timestamptz not null,
  absence_proven boolean not null,
  primary key(customer_id,channel,scope_id,batch_id),
  unique(customer_id,channel,scope_id,batch_id,platform,account_ref,group_kind,axis,target_id,absence_proven,coverage),
  foreign key(customer_id,channel,scope_id,batch_id,platform,account_ref,coverage)
    references hi.sync_batch(customer_id,channel,scope_id,id,platform,account_ref,coverage),
  foreign key(customer_id,channel,scope_id,target_identity_id,platform,account_ref)
    references hi.external_identity(customer_id,channel,scope_id,id,provider,account_ref),
  foreign key(customer_id,channel,scope_id,target_group_id,platform,account_ref,group_kind)
    references hi.group_ref(customer_id,channel,scope_id,id,platform,account_ref,group_kind),
  check(group_kind in ('segment','list')),
  check((axis='person' and target_identity_id is not null and target_id=target_identity_id and target_group_id is null)
     or (axis='group' and target_group_id is not null and target_id=target_group_id and target_identity_id is null)),
  check(not absence_proven or (coverage='complete' and consistency<>'unproven'
        and source_as_of is not null and validation_ref is not null))
);
create index membership_batch_lookup on hi.membership_batch(customer_id,channel,scope_id,platform,account_ref,group_kind,axis,target_id,sealed_at desc);

create table hi.membership (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  batch_id uuid not null,
  platform text not null,
  account_ref text not null,
  group_kind text not null,
  axis text not null,
  target_id uuid not null,
  absence_proven boolean not null,
  coverage text not null,
  identity_id uuid not null,
  subject_id uuid not null,
  group_id uuid not null,
  group_version_id uuid not null,
  purpose text not null,
  permission_id uuid not null,
  basis text not null check(basis in ('listed','explicit_nonmember','absent_in_scope','unresolved')),
  result text not null check(result in ('yes','no','unknown')),
  effective_at timestamptz not null,
  observed_at timestamptz not null,
  available_at timestamptz not null,
  expires_at timestamptz not null,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,batch_id,group_id,subject_id,purpose),
  unique(customer_id,channel,scope_id,id,subject_id,group_id,purpose,result,group_version_id),
  foreign key(customer_id,channel,scope_id,batch_id,platform,account_ref,group_kind,axis,target_id,absence_proven,coverage)
    references hi.membership_batch(customer_id,channel,scope_id,batch_id,platform,account_ref,group_kind,axis,target_id,absence_proven,coverage),
  foreign key(customer_id,channel,scope_id,identity_id,platform,account_ref,subject_id)
    references hi.external_identity(customer_id,channel,scope_id,id,provider,account_ref,person_id),
  foreign key(customer_id,channel,scope_id,group_id,platform,account_ref,group_kind)
    references hi.group_ref(customer_id,channel,scope_id,id,platform,account_ref,group_kind),
  foreign key(customer_id,channel,scope_id,group_version_id,group_id)
    references hi.segment(customer_id,channel,scope_id,id,group_id),
  foreign key(customer_id,channel,scope_id,permission_id,subject_id,purpose)
    references hi.permission(customer_id,channel,scope_id,id,subject_id,purpose),
  check((axis='person' and target_id=identity_id) or (axis='group' and target_id=group_id)),
  check(coverage<>'failed' or basis='unresolved'),
  check((basis='listed' and result='yes') or (basis='explicit_nonmember' and result='no')
     or (basis='absent_in_scope' and absence_proven and result='no') or (basis='unresolved' and result='unknown')),
  check(expires_at>effective_at and available_at>=observed_at)
);
create index membership_by_person on hi.membership(customer_id,channel,scope_id,subject_id,purpose,group_id,effective_at desc,available_at desc);
create index membership_by_group on hi.membership(customer_id,channel,scope_id,group_id,purpose,effective_at desc,subject_id);
create index membership_by_identity on hi.membership(customer_id,channel,scope_id,identity_id,group_id);
create index membership_by_permission on hi.membership(customer_id,channel,scope_id,permission_id);

-- 外部观察的变化历史。内部规则的 evaluation 证明分支留给 P0-B 的规则合同。
create table hi.member_change (
  customer_id bigint not null,
  channel text not null,
  scope_id uuid not null,
  id uuid not null default gen_random_uuid(),
  subject_id uuid not null,
  group_id uuid not null,
  purpose text not null,
  revision bigint not null check(revision>0),
  change_kind text not null check(change_kind in ('baseline','enter','exit','uncertain','reclassified','correction','reconfirmed')),
  supersedes_id uuid,
  supersedes_revision bigint,
  previous_id uuid,
  previous_result text,
  previous_version_id uuid,
  current_id uuid not null,
  current_result text not null,
  current_version_id uuid not null,
  effective_at timestamptz not null,
  available_at timestamptz not null,
  primary key(customer_id,channel,scope_id,id),
  unique(customer_id,channel,scope_id,subject_id,group_id,purpose,revision),
  unique(customer_id,channel,scope_id,id,subject_id,group_id,purpose,revision),
  foreign key(customer_id,channel,scope_id,supersedes_id,subject_id,group_id,purpose,supersedes_revision)
    references hi.member_change(customer_id,channel,scope_id,id,subject_id,group_id,purpose,revision),
  check((supersedes_id is null)=(supersedes_revision is null)),
  check(supersedes_revision is null or supersedes_revision<revision),
  source_key text not null,
  unique(customer_id,channel,scope_id,subject_id,group_id,purpose,source_key),
  foreign key(customer_id,channel,scope_id,previous_id,subject_id,group_id,purpose,previous_result,previous_version_id)
    references hi.membership(customer_id,channel,scope_id,id,subject_id,group_id,purpose,result,group_version_id),
  foreign key(customer_id,channel,scope_id,current_id,subject_id,group_id,purpose,current_result,current_version_id)
    references hi.membership(customer_id,channel,scope_id,id,subject_id,group_id,purpose,result,group_version_id),
  check(num_nonnulls(previous_id,previous_result,previous_version_id) in (0,3)),
  check(previous_id is null or current_id<>previous_id),
  check((previous_id is null and change_kind in ('baseline','correction')) or (previous_id is not null and change_kind<>'baseline')),
  check(change_kind<>'correction' or supersedes_id is not null),
  check(change_kind<>'enter' or (previous_result='no' and current_result='yes' and previous_version_id=current_version_id)),
  check(change_kind<>'exit' or (previous_result='yes' and current_result='no' and previous_version_id=current_version_id)),
  check(change_kind<>'uncertain' or current_result='unknown')
);
create unique index member_change_successor on hi.member_change(customer_id,channel,scope_id,supersedes_id) where supersedes_id is not null;
create index member_change_group on hi.member_change(customer_id,channel,scope_id,group_id,purpose,effective_at desc);

alter table hi.survey_proof enable row level security;
alter table hi.survey_proof force row level security;
revoke all on hi.survey_proof from public, anon, authenticated, service_role;

alter table hi.external_proof enable row level security;
alter table hi.external_proof force row level security;
revoke all on hi.external_proof from public, anon, authenticated, service_role;

alter table hi.profile_selection enable row level security;
alter table hi.profile_selection force row level security;
revoke all on hi.profile_selection from public, anon, authenticated, service_role;

alter table hi.profile_selection_input enable row level security;
alter table hi.profile_selection_input force row level security;
revoke all on hi.profile_selection_input from public, anon, authenticated, service_role;

alter table hi.group_ref enable row level security;
alter table hi.group_ref force row level security;
revoke all on hi.group_ref from public, anon, authenticated, service_role;

alter table hi.segment enable row level security;
alter table hi.segment force row level security;
revoke all on hi.segment from public, anon, authenticated, service_role;

alter table hi.campaign_group_ref enable row level security;
alter table hi.campaign_group_ref force row level security;
revoke all on hi.campaign_group_ref from public, anon, authenticated, service_role;

alter table hi.membership_batch enable row level security;
alter table hi.membership_batch force row level security;
revoke all on hi.membership_batch from public, anon, authenticated, service_role;

alter table hi.membership enable row level security;
alter table hi.membership force row level security;
revoke all on hi.membership from public, anon, authenticated, service_role;

alter table hi.member_change enable row level security;
alter table hi.member_change force row level security;
revoke all on hi.member_change from public, anon, authenticated, service_role;

commit;
