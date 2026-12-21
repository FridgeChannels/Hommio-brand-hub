-- Isolated pilot. All processing runs off the shopping request path.
begin;
create or replace function hi.list_business_digest(c hi.subject) returns bytea language sql stable set search_path='' as $$
 select extensions.digest(coalesce(jsonb_agg(jsonb_build_object('id',id,'revision',revision,'open',not purchased,
 'digest',encode(extensions.digest(label,'sha256'),'hex')) order by id),'[]')::text,'sha256')
 from public.hommio_list_item where customer_id=c.customer_id and sn=c.sn
$$;
create or replace function hi.list_analysis_permission(c hi.subject) returns hi.permission language sql stable set search_path='' as $$
 select p from (select p from hi.permission p where (p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose)=
 (c.customer_id,c.channel,c.scope_id,c.id,'analysis') and p.effective_at<=statement_timestamp() and p.available_at<=statement_timestamp()
 order by p.revision desc limit 1) v where (p).state='allow' and (p).revoked_at is null and (p).expires_at>statement_timestamp()
 and hi.policy_grants_source((p).policy_version,(p).source_bases,'local-list-analysis-v1') and c.kind='card' and c.revoked_at is null and c.started_at<=statement_timestamp()
 and (c.expires_at is null or c.expires_at>statement_timestamp())
 and exists(select from hi.scope sc join hi.route r using(customer_id,channel,scope_id) where
 (sc.customer_id,sc.channel,sc.scope_id,r.sn,r.slot)=(c.customer_id,c.channel,c.scope_id,c.sn,'shopping.manual') and sc.state='active'
 and sc.scope_kind='store' and r.starts_at<=statement_timestamp() and (r.ends_at is null or r.ends_at>statement_timestamp()))
 and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(c.customer_id,c.channel,c.scope_id,'analysis')
 and t.cut_at<=statement_timestamp() and t.target_digest=extensions.digest(c.id::text,'sha256'))
$$;
create or replace function hi.valid_list_feature(f hi.feature,p hi.permission) returns boolean language sql stable set search_path='' as $$
 select exists(select from hi.continuous_source_permission(f.customer_id,f.channel,f.scope_id,f.subject_id,'analysis',f.permission_id,f.available_at,'local-list-analysis-v1') active where active.id=p.id)
 and f.purpose='analysis' and f.revoked_at is null and f.expires_at>statement_timestamp()
 and exists(select from hi.run rr join hi.job publication on (publication.customer_id,publication.channel,publication.scope_id,publication.id)=
 (rr.customer_id,rr.channel,rr.scope_id,rr.job_id) join hi.job cut on (cut.customer_id,cut.channel,cut.scope_id,cut.receipt_id,cut.job_type,cut.status)=
 (publication.customer_id,publication.channel,publication.scope_id,publication.receipt_id,'list_checkpoint','done')
 where (rr.customer_id,rr.channel,rr.scope_id,rr.id)=(f.customer_id,f.channel,f.scope_id,f.run_id) and rr.finished_at is not null
 and cut.watermark->>'state'='complete' and cut.epoch=f.epoch and exists(select from hi.receipt cr where (cr.customer_id,cr.channel,cr.scope_id,cr.id,cr.primary_subject,cr.actor_epoch)=
 (f.customer_id,f.channel,f.scope_id,cut.receipt_id,f.subject_id,f.epoch) and cr.permission_id::text=cut.watermark->>'permission')
 and (select count(*) from hi.lineage l where (l.customer_id,l.channel,l.scope_id,l.feature_id)=(f.customer_id,f.channel,f.scope_id,f.id))
 =1+(cut.watermark->>'items')::int+coalesce((rr.usage_count->>'changes')::int,0)
 and exists(select from hi.lineage l join hi.evidence e on (e.customer_id,e.channel,e.scope_id,e.id)=(l.customer_id,l.channel,l.scope_id,l.evidence_id)
 where (l.customer_id,l.channel,l.scope_id,l.feature_id,l.slot,e.receipt_id)=(f.customer_id,f.channel,f.scope_id,f.id,'list_cut',cut.receipt_id)))
 and not exists(select from hi.lineage l join hi.evidence e on (e.customer_id,e.channel,e.scope_id,e.id)=(l.customer_id,l.channel,l.scope_id,l.evidence_id)
 join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(e.customer_id,e.channel,e.scope_id,e.receipt_id)
 where (l.customer_id,l.channel,l.scope_id,l.feature_id)=(f.customer_id,f.channel,f.scope_id,f.id)
 and (e.revoked_at is not null or e.valid_until<=statement_timestamp() or r.expires_at<=statement_timestamp()
 or (l.slot='list_item_state' and not exists(select from hi.list_proof proof where (proof.customer_id,proof.channel,proof.scope_id,proof.evidence_id,proof.receipt_id)=
 (e.customer_id,e.channel,e.scope_id,e.id,r.id))) or e.subject_id is distinct from f.subject_id or r.primary_subject is distinct from f.subject_id or r.actor_epoch<>f.epoch or r.environment<>'demo'
 or not exists(select from hi.receipt_use u join hi.permission original on (original.customer_id,original.channel,original.scope_id,original.id,original.revision)=
 (u.customer_id,u.channel,u.scope_id,u.permission_id,u.permission_revision)
 where (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id,u.purpose,u.permission_id)=
 (f.customer_id,f.channel,f.scope_id,r.id,f.subject_id,'analysis',e.permission_id)
 and exists(select from hi.continuous_source_permission(f.customer_id,f.channel,f.scope_id,f.subject_id,'analysis',original.id,r.occurred_at,'local-list-analysis-v1') active where active.id=p.id))
 or exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(f.customer_id,f.channel,f.scope_id,'analysis')
 and t.cut_at<=statement_timestamp() and t.target_digest=extensions.digest(r.id::text,'sha256'))))
$$;
create or replace function hi.refresh_list_count(k bigint,sc uuid,subject uuid) returns jsonb language plpgsql set search_path='' as $$
declare
 c hi.subject; p hi.permission; base hi.feature; cur hi.feature; j hi.job; def hi.definition; input_def uuid; r jsonb;
 head bigint; start_at bigint; cp uuid; changed int; n_open int; observed timestamptz; expiry timestamptz; fingerprint bytea;
 jid uuid; rid uuid; fid uuid; receipt_ids uuid[]; now_at timestamptz:=clock_timestamp();
begin
 select * into c from hi.subject where (customer_id,channel,scope_id,id,kind)=(k,'dtc',sc,refresh_list_count.subject,'card');
 p:=hi.list_analysis_permission(c);
 if p.id is null then return '{"state":"unavailable"}'; end if;
 if not pg_try_advisory_xact_lock(hashtextextended(c.id::text,2711)) then return '{"state":"busy"}'; end if;
 select * into j from hi.job where (customer_id,channel,scope_id,job_type,status)=(k,'dtc',sc,'list_checkpoint','done')
 and epoch=c.epoch and watermark->>'card'=c.id::text and watermark->>'state'='complete' and exists(select from hi.receipt rc where (rc.customer_id,rc.channel,rc.scope_id,rc.id,rc.primary_subject,rc.actor_epoch)=
 (k,'dtc',sc,hi.job.receipt_id,c.id,c.epoch) and rc.permission_id::text=hi.job.watermark->>'permission'
 and exists(select from hi.continuous_source_permission(k,'dtc',sc,c.id,'analysis',rc.permission_id,rc.occurred_at,'local-list-analysis-v1') active where active.id=p.id))
 order by (watermark->>'through')::bigint desc,created_at desc limit 1;
 if j.id is null then return '{"state":"needs_checkpoint"}'; end if;
 head:=hi.list_sequence_head(c); start_at:=(j.watermark->>'through')::bigint; cp:=j.receipt_id;
 r:=hi.publish_list_checkpoint_count(k,sc,j.id);
 if r->>'state' is distinct from 'published' then return r; end if;
 select * into strict base from hi.feature where (customer_id,channel,scope_id,id)=(k,'dtc',sc,(r->>'feature')::uuid);
 select * into strict def from hi.definition where (customer_id,channel,scope_id,id)=(k,'dtc',sc,base.definition_id) and retired_at is null;
 select input_def_id into strict input_def from hi.definition_input where (customer_id,channel,scope_id,output_def_id,slot)=(k,'dtc',sc,def.id,'list_item_state');
 -- A reserved but unfinished baseline is a gap. Only real changes with valid analysis use enter this span.
 with changes as materialized (
 select d.*,u.recorded_at,r.expires_at from hi.list_delta d join hi.receipt r on
 (r.customer_id,r.channel,r.scope_id,r.id,r.primary_subject,r.actor_epoch,r.environment)=(k,'dtc',sc,d.receipt_id,c.id,c.epoch,'demo')
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.id,u.receipt_id,u.permission_id,u.purpose)=
 (k,'dtc',sc,d.receipt_use_id,r.id,d.permission_id,'analysis')
 join hi.permission grant_row on (grant_row.customer_id,grant_row.channel,grant_row.scope_id,grant_row.id,grant_row.revision)=
 (k,'dtc',sc,d.permission_id,u.permission_revision)
 where (d.customer_id,d.channel,d.scope_id,d.card_subject,u.source_subject_id)=(k,'dtc',sc,c.id,c.id)
 and exists(select from hi.continuous_source_permission(k,'dtc',sc,c.id,'analysis',d.permission_id,r.occurred_at,'local-list-analysis-v1') active where active.id=p.id)
 and d.card_sequence>start_at and d.card_sequence<=head and d.operation_id is not null and r.expires_at>now_at
 and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,'dtc',sc,'analysis')
 and t.cut_at<=now_at and t.target_digest=extensions.digest(r.id::text,'sha256'))
 ), latest as (
 select distinct on(item_id) * from (
 select d.item_id,d.row_revision,d.after_open,d.after_digest,d.card_sequence from hi.list_delta d where
 (d.customer_id,d.channel,d.scope_id,d.checkpoint_id)=(k,'dtc',sc,cp)
 union all select item_id,row_revision,after_open,after_digest,card_sequence from changes) s order by item_id,card_sequence desc
 )
 select (select count(*) from changes),(select array_agg(receipt_id order by card_sequence) from changes),
 greatest(base.as_of,(select max(recorded_at) from changes)),least(base.expires_at,(select min(expires_at) from changes)),
 count(*) filter(where after_open),extensions.digest(coalesce(jsonb_agg(jsonb_build_object('id',item_id,'revision',row_revision,'open',after_open,
 'digest',encode(after_digest,'hex')) order by item_id) filter(where after_open is not null),'[]')::text,'sha256')
 into changed,receipt_ids,observed,expiry,n_open,fingerprint from latest;
 if changed<>head-start_at or fingerprint is distinct from hi.list_business_digest(c) then return '{"state":"incomplete"}'; end if;
 select * into cur from hi.feature where (customer_id,channel,scope_id,subject_id,definition_id,purpose)=(k,'dtc',sc,c.id,def.id,'analysis') and is_current;
 if cur.id is not null and cur.watermark>head then return '{"state":"newer_version"}'; end if;
 if cur.id is not null and cur.watermark=head then
  if not hi.valid_list_feature(cur,p) then return '{"state":"incomplete"}'; end if;
  return jsonb_build_object('state','published','feature',cur.id,'watermark',head); end if;
 if cur.id is not null then update hi.feature set is_current=false where (customer_id,channel,scope_id,id)=(k,'dtc',sc,cur.id); end if;
 if changed=0 then
  if not hi.valid_list_feature(base,p) then return '{"state":"incomplete"}'; end if;
  update hi.feature set is_current=true where (customer_id,channel,scope_id,id)=(k,'dtc',sc,base.id);
  return jsonb_build_object('state','published','feature',base.id,'watermark',head); end if;
 insert into hi.job(customer_id,channel,scope_id,receipt_id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,attempts,expires_at)
 values(k,'dtc',sc,cp,'list_live_count',c.id::text,'1',head,c.epoch,0,'queued',1,expiry) returning id into jid;
 insert into hi.run(customer_id,channel,scope_id,job_id,attempt,processor,version,as_of,started_at,usage_count,input_manifest_digest,config_digest)
 values(k,'dtc',sc,jid,1,'list_live_count','1',observed,now_at,jsonb_build_object('changes',changed,'basis',base.id),fingerprint,def.rule_hash) returning id into rid;
 insert into hi.feature(customer_id,channel,scope_id,subject_id,definition_id,permission_id,run_id,window_start,as_of,available_at,watermark,epoch,expires_at,
 coverage,reason,value_num,is_current,purpose,revision) values(k,'dtc',sc,c.id,def.id,p.id,rid,base.as_of,observed,clock_timestamp(),head,c.epoch,expiry,
 'known','verified_list_changes',n_open,true,'analysis',1) returning id into fid;
 insert into hi.evidence(customer_id,channel,scope_id,receipt_id,subject_id,definition_id,permission_id,run_id,kind,observed_at,available_at,valid_until,
 source_rev,value_json,reason,purpose,origin_kind,processor_spec_digest,input_digest)
 select k,'dtc',sc,r.id,c.id,input_def,d.permission_id,rid,'fact',u.recorded_at,clock_timestamp(),least(r.expires_at,p.expires_at),d.row_revision,
 jsonb_build_object('open',d.after_open,'item_id',d.item_id,'action',d.action),'committed_list_change','analysis','list',def.rule_hash,r.digest
 from hi.list_delta d join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(k,'dtc',sc,d.receipt_id)
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.id)=(k,'dtc',sc,d.receipt_use_id)
 where (d.customer_id,d.channel,d.scope_id,d.card_subject)=(k,'dtc',sc,c.id) and d.receipt_id=any(receipt_ids) on conflict do nothing;
 insert into hi.list_proof(customer_id,channel,scope_id,evidence_id,receipt_id,subject_id,permission_id,purpose)
 select k,'dtc',sc,e.id,e.receipt_id,c.id,e.permission_id,'analysis' from hi.evidence e where
 (e.customer_id,e.channel,e.scope_id,e.run_id,e.origin_kind)=(k,'dtc',sc,rid,'list');
 insert into hi.lineage(customer_id,channel,scope_id,feature_id,subject_id,purpose,output_def_id,slot,input_def_id,evidence_id)
 select k,'dtc',sc,fid,c.id,'analysis',def.id,slot,input_def_id,evidence_id from hi.lineage l where
 (l.customer_id,l.channel,l.scope_id,l.feature_id)=(k,'dtc',sc,base.id)
 union all select k,'dtc',sc,fid,c.id,'analysis',def.id,'list_item_state',input_def,e.id from hi.evidence e join hi.list_proof lp on
 (lp.customer_id,lp.channel,lp.scope_id,lp.evidence_id)=(k,'dtc',sc,e.id)
 where (e.customer_id,e.channel,e.scope_id,e.subject_id,e.definition_id,e.processor_spec_digest,e.reason)=
 (k,'dtc',sc,c.id,input_def,def.rule_hash,'committed_list_change') and e.receipt_id=any(receipt_ids);
 if (select count(*) from hi.lineage l where (l.customer_id,l.channel,l.scope_id,l.feature_id)=(k,'dtc',sc,fid))
 <>1+(j.watermark->>'items')::int+changed then raise exception 'Incomplete feature provenance'; end if;
 r:=jsonb_build_object('state','published','feature',fid,'watermark',head,'checkpoint',cp,'sourceDigest',encode(fingerprint,'hex'));
 update hi.job set status='done',watermark=r where (customer_id,channel,scope_id,id)=(k,'dtc',sc,jid);
 update hi.run set finished_at=clock_timestamp(),watermark=r,output_digest=extensions.digest(r::text,'sha256') where (customer_id,channel,scope_id,id)=(k,'dtc',sc,rid);
 select * into strict cur from hi.feature where (customer_id,channel,scope_id,id)=(k,'dtc',sc,fid);
 if not hi.valid_list_feature(cur,p) then raise exception 'Unusable feature evidence'; end if;
 return jsonb_build_object('state','published','feature',fid,'watermark',head);
end $$;
create or replace function public.hommio_list_evidence(p_customer bigint,p_channel text,p_subject uuid,p_as_of timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 c hi.subject; p hi.permission; f hi.feature; expected_digest bytea; stamp record;
 out_json jsonb:=jsonb_build_object('mode','shadow','unit','card','metric','open_item_count','source','shopping_list',
 'effectiveAction','keep_existing','coverage','unknown','result',null,'observedAt',null,'availableAt',null,'expiresAt',null,'ruleVersion',1);
begin
 select s.* into c from hi.subject s join hi.scope sc using(customer_id,channel,scope_id) where
 (s.customer_id,s.channel,s.id,s.kind,sc.scope_kind,sc.state)=(p_customer,p_channel,p_subject,'card','store','active')
 and p_channel='dtc' and exists(select from hi.route r where (r.customer_id,r.channel,r.scope_id,r.sn,r.slot)=(s.customer_id,s.channel,s.scope_id,s.sn,'shopping.manual')
 and r.starts_at<=statement_timestamp() and (r.ends_at is null or r.ends_at>statement_timestamp()));
 if c.id is null then return null; end if;
 p:=hi.list_analysis_permission(c);
 if p.id is null then return out_json||'{"reason":"unavailable"}'; end if;
 if p_as_of>statement_timestamp() then return out_json||'{"reason":"future_time"}'; end if;
 select v.* into f from hi.feature v join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.id)=(v.customer_id,v.channel,v.scope_id,v.definition_id)
 where (v.customer_id,v.channel,v.scope_id,v.subject_id,v.epoch,v.purpose)=(p_customer,p_channel,c.scope_id,c.id,c.epoch,'analysis')
 and (d.domain,d.namespace,d.code,d.version)=('feature','shopping','open_item_count',1) and d.retired_at is null
 and v.available_at<=coalesce(p_as_of,statement_timestamp()) and v.as_of<=coalesce(p_as_of,statement_timestamp()) and (p_as_of is not null or v.is_current)
 order by v.as_of desc,v.watermark desc,v.available_at desc limit 1;
 if f.id is null then return out_json||'{"reason":"no_published_value"}'; end if;
 if not hi.valid_list_feature(f,p) then return out_json||'{"reason":"evidence_unavailable"}'; end if;
 if p_as_of is null then
  if f.watermark<>hi.list_sequence_head(c) then return out_json||'{"reason":"updates_pending"}'; end if;
  select rr.watermark->>'sourceDigest' as source_digest,rc.digest as checkpoint_digest into stamp from hi.run rr join hi.job j
  on (j.customer_id,j.channel,j.scope_id,j.id)=(rr.customer_id,rr.channel,rr.scope_id,rr.job_id)
  join hi.receipt rc on (rc.customer_id,rc.channel,rc.scope_id,rc.id)=(j.customer_id,j.channel,j.scope_id,j.receipt_id)
  where (rr.customer_id,rr.channel,rr.scope_id,rr.id)=(p_customer,p_channel,c.scope_id,f.run_id);
  expected_digest:=coalesce(decode(stamp.source_digest,'hex'),stamp.checkpoint_digest);
  if expected_digest is distinct from hi.list_business_digest(c) then return out_json||'{"reason":"source_changed"}'; end if;
 end if;
 return out_json||jsonb_build_object('coverage',f.coverage,'reason',case when p_as_of is null then 'verified_current' else 'last_published_as_of' end,
  'result',f.value_num,'observedAt',f.as_of,'availableAt',f.available_at,'expiresAt',f.expires_at,'watermark',f.watermark);
end $$;
revoke all on function hi.list_analysis_permission(hi.subject),hi.valid_list_feature(hi.feature,hi.permission),hi.list_business_digest(hi.subject),
 hi.refresh_list_count(bigint,uuid,uuid),public.hommio_list_evidence(bigint,text,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.hommio_list_evidence(bigint,text,uuid,timestamptz) to service_role;
create or replace function public.hommio_list_evidence_by_sn(p_customer bigint,p_channel text,p_sn text,p_as_of timestamptz default null)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when count(*)=1 then public.hommio_list_evidence(p_customer,p_channel,(array_agg(c.id))[1],p_as_of) end
 from hi.subject c join hi.scope sc using(customer_id,channel,scope_id)
 where (c.customer_id,c.channel,c.sn,c.kind)=(p_customer,p_channel,p_sn,'card') and c.revoked_at is null and c.started_at<=statement_timestamp()
 and (c.expires_at is null or c.expires_at>statement_timestamp()) and sc.state='active' and exists(select from hi.route r where
 (r.customer_id,r.channel,r.scope_id,r.slot,r.sn)=(p_customer,p_channel,c.scope_id,'shopping.manual',p_sn) and r.starts_at<=statement_timestamp()
 and (r.ends_at is null or r.ends_at>statement_timestamp()))
$$;
revoke all on function public.hommio_list_evidence_by_sn(bigint,text,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.hommio_list_evidence_by_sn(bigint,text,text,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
