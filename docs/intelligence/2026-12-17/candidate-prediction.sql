-- H02 审阅用字段稿，未执行。P2 的逐人评分及其输入关系。
-- 整合时以本段替换 12-16 candidate-later.sql 中的 prediction 定义。
-- 依赖已修订的 K 范围键、permission_subject_use、原件/转写表。
-- 本片段不安装样本设施，不包含数据、发布函数或授予服务访问的策略。
CREATE TABLE hi.prediction (
  customer_id bigint NOT NULL,
  channel text NOT NULL,
  scope_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL,
  object_id uuid,
  definition_id uuid NOT NULL,
  purpose text NOT NULL,
  permission_id uuid NOT NULL,
  model_id uuid,
  run_id uuid NOT NULL,
  as_of timestamptz NOT NULL,
  horizon interval NOT NULL CHECK (horizon > interval '0'),
  available_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  state text NOT NULL CHECK (state IN ('known', 'unknown')),
  score numeric(9,8) CHECK (score BETWEEN 0 AND 1),
  reason_codes text[] NOT NULL,
  processor_spec_digest bytea NOT NULL,
  input_digest bytea NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  adopted_from timestamptz,
  adopted_until timestamptz,
  adoption_policy_rev bigint,
  revoked_at timestamptz,
  PRIMARY KEY (customer_id, channel, scope_id, id),
  FOREIGN KEY (customer_id, channel, scope_id, permission_id, subject_id, purpose)
    REFERENCES hi.permission (customer_id, channel, scope_id, id, subject_id, purpose),
  FOREIGN KEY (customer_id, channel, scope_id, definition_id)
    REFERENCES hi.definition (customer_id, channel, scope_id, id),
  FOREIGN KEY (customer_id, channel, scope_id, object_id)
    REFERENCES hi.object (customer_id, channel, scope_id, id),
  FOREIGN KEY (customer_id, channel, scope_id, model_id)
    REFERENCES hi.model (customer_id, channel, scope_id, id),
  FOREIGN KEY (customer_id, channel, scope_id, run_id)
    REFERENCES hi.run (customer_id, channel, scope_id, id),
  UNIQUE NULLS NOT DISTINCT (customer_id, channel, scope_id, subject_id, object_id,
    definition_id, purpose, as_of, horizon, input_digest, processor_spec_digest, revision),
  CHECK ((state = 'known') = (score IS NOT NULL)),
  CHECK (state <> 'unknown' OR cardinality(reason_codes) > 0),
  CHECK (available_at >= as_of AND expires_at > as_of),
  CHECK ((adopted_from IS NULL) = (adoption_policy_rev IS NULL)),
  CHECK (adopted_from IS NULL OR (adopted_from >= available_at AND adopted_from < expires_at)),
  CHECK (adopted_until IS NULL OR (adopted_from IS NOT NULL AND adopted_until > adopted_from))
);
CREATE INDEX prediction_subject_read ON hi.prediction
  (customer_id, channel, scope_id, subject_id, definition_id, purpose, as_of DESC);

CREATE TABLE hi.prediction_input (
  customer_id bigint NOT NULL,
  channel text NOT NULL,
  scope_id uuid NOT NULL,
  prediction_id uuid NOT NULL,
  slot text NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  input_available_at timestamptz NOT NULL,
  feature_id uuid,
  evidence_id uuid,
  receipt_id uuid,
  source_id uuid,
  transcript_id uuid,
  PRIMARY KEY (customer_id, channel, scope_id, prediction_id, slot, ordinal),
  FOREIGN KEY (customer_id, channel, scope_id, prediction_id)
    REFERENCES hi.prediction (customer_id, channel, scope_id, id),
  FOREIGN KEY (customer_id, channel, scope_id, feature_id)
    REFERENCES hi.feature (customer_id, channel, scope_id, id),
  FOREIGN KEY (customer_id, channel, scope_id, evidence_id)
    REFERENCES hi.evidence (customer_id, channel, scope_id, id),
  FOREIGN KEY (customer_id, channel, scope_id, receipt_id)
    REFERENCES hi.receipt (customer_id, channel, scope_id, id),
  FOREIGN KEY (customer_id, channel, scope_id, source_id)
    REFERENCES hi.utterance_source (customer_id, channel, scope_id, id),
  FOREIGN KEY (customer_id, channel, scope_id, transcript_id)
    REFERENCES hi.utterance_transcript (customer_id, channel, scope_id, id),
  CHECK (num_nonnulls(feature_id, evidence_id, receipt_id, source_id, transcript_id) = 1)
);

ALTER TABLE hi.prediction ENABLE ROW LEVEL SECURITY;
ALTER TABLE hi.prediction FORCE ROW LEVEL SECURITY;
ALTER TABLE hi.prediction_input ENABLE ROW LEVEL SECURITY;
ALTER TABLE hi.prediction_input FORCE ROW LEVEL SECURITY;
REVOKE ALL ON hi.prediction, hi.prediction_input FROM PUBLIC, anon, authenticated, service_role;
-- 发布边界见 foundation-physical.md。整合时补反向索引、授权策略及采用区间排重。
-- 受控写入在同一事务核对实际来源/时点、主体或有效身份绑定、许可、模型适用范围；
-- 一起发布评分和输入关联。未知状态允许无输入。评分 API 只读已采用且有效的版本。
