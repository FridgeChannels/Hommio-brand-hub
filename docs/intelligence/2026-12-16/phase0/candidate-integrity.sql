-- H02 review addendum. NOT A MIGRATION. Do not run against existing data.
-- Incorporate into CREATE TABLE definitions before the FIRST isolated installation.
-- A1: retain source_scope and time checks in the service. Add the following hard constraints.
alter table hi.permission add constraint permission_subject_use
  unique (customer_id,channel,scope_id,id,subject_id,purpose);
alter table hi.receipt
  add constraint receipt_permission_use foreign key (customer_id,channel,scope_id,permission_id,primary_subject,purpose)
    references hi.permission(customer_id,channel,scope_id,id,subject_id,purpose),
  add constraint list_use check (source_kind not in ('list_change','list_baseline','list_checkpoint') or
    (primary_subject is not null and permission_id is not null and purpose='analysis')),
  add constraint receipt_list_owner unique (customer_id,channel,scope_id,id,primary_subject,permission_id,source_kind);
alter table hi.route add constraint route_card unique (customer_id,channel,scope_id,id,sn);
alter table hi.list_delta
  add column card_subject uuid not null,
  add column card_kind text not null default 'card' check (card_kind='card'),
  add column permission_id uuid not null,
  add column receipt_kind text not null default 'list_change' check (receipt_kind in ('list_change','list_baseline')),
  add column route_id uuid not null,
  add constraint delta_route foreign key (customer_id,channel,scope_id,route_id,sn)
    references hi.route(customer_id,channel,scope_id,id,sn),
  add constraint delta_receipt_owner foreign key (customer_id,channel,scope_id,receipt_id,card_subject,permission_id,receipt_kind)
    references hi.receipt(customer_id,channel,scope_id,id,primary_subject,permission_id,source_kind),
  add constraint delta_same_card foreign key (customer_id,channel,scope_id,card_subject,sn)
    references hi.subject(customer_id,channel,scope_id,id,sn),
  add constraint delta_card_only foreign key (customer_id,channel,scope_id,card_subject,card_kind)
    references hi.subject(customer_id,channel,scope_id,id,kind),
  add constraint delta_parent foreign key (customer_id,sn,batch_id)
    references public.hommio_list_operation(customer_id,sn,operation_id) deferrable initially deferred,
  add constraint delta_distinct_parent check (batch_id is null or batch_id<>operation_id),
  alter column operation_id drop not null,
  add column checkpoint_id uuid,
  add column checkpoint_kind text not null default 'list_checkpoint' check (checkpoint_kind='list_checkpoint'),
  add constraint delta_snapshot_owner foreign key (customer_id,channel,scope_id,checkpoint_id,card_subject,permission_id,checkpoint_kind)
    references hi.receipt(customer_id,channel,scope_id,id,primary_subject,permission_id,source_kind),
  add constraint delta_origin check (
    (receipt_kind='list_change' and checkpoint_id is null and operation_id is not null and action<>'baseline')
    or (receipt_kind='list_baseline' and checkpoint_id is not null and operation_id is null and batch_id is null and action='baseline'
        and child_ordinal=0 and undo_of is null and before_object is null and before_open is null
        and before_digest is null and after_open is not null and after_digest is not null)
  ),
  add constraint delta_seq check (card_sequence>0 and row_revision>0),
  add constraint delta_undo_target unique (customer_id,channel,scope_id,id,sn),
  add constraint delta_undo_card foreign key (customer_id,channel,scope_id,undo_of,sn)
    references hi.list_delta(customer_id,channel,scope_id,id,sn),
  add constraint delta_undo_other check (undo_of is null or id<>undo_of);
create unique index delta_baseline_once on hi.list_delta(customer_id,channel,scope_id,checkpoint_id,item_id)
  where receipt_kind='list_baseline';
create index delta_parent_ops on hi.list_delta(customer_id,sn,batch_id) where batch_id is not null;
create index delta_child_ops on hi.list_delta(customer_id,sn,operation_id);
create index delta_card_latest on hi.list_delta(customer_id,channel,scope_id,card_subject,item_id,card_sequence desc);

-- A2 only: first slice supports only list change or baseline evidence, single definition and subject per lineage.
-- Before enabling other evidence sources, design separate validated proof paths; do not bypass this FK.
alter table hi.list_delta add constraint delta_proof
  unique (customer_id,channel,scope_id,receipt_id,card_subject,permission_id);
alter table hi.evidence
  add constraint evidence_list_only foreign key (customer_id,channel,scope_id,receipt_id,subject_id,permission_id)
    references hi.list_delta(customer_id,channel,scope_id,receipt_id,card_subject,permission_id),
  add constraint evidence_lineage unique (customer_id,channel,scope_id,id,subject_id,permission_id,definition_id);
alter table hi.feature add constraint feature_lineage
  unique (customer_id,channel,scope_id,id,subject_id,permission_id,definition_id);
alter table hi.lineage
  add column subject_id uuid not null,
  add column permission_id uuid not null,
  add column definition_id uuid not null,
  add constraint lineage_feature foreign key (customer_id,channel,scope_id,feature_id,subject_id,permission_id,definition_id)
    references hi.feature(customer_id,channel,scope_id,id,subject_id,permission_id,definition_id),
  add constraint lineage_evidence foreign key (customer_id,channel,scope_id,evidence_id,subject_id,permission_id,definition_id)
    references hi.evidence(customer_id,channel,scope_id,id,subject_id,permission_id,definition_id);
create index lineage_revocation on hi.lineage(customer_id,channel,scope_id,permission_id,feature_id);
-- Enforce at least one valid supporting row for each known feature in the publish transaction.
-- Do not expose a row until the proof, epoch, freshness and route checks succeed.
