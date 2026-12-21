-- Bounded QA read. Re-evaluates only three known item IDs whose exact spelling was observed.
-- Other spellings may match after normalization; the older raw digest cannot establish that.
with card as (
 select s.* from hi.subject s join hi.scope sc using(customer_id,channel,scope_id)
 where s.customer_id=9017 and s.channel='dtc' and s.kind='card' and s.sn='DEMO-P0A-QA'
 and sc.store_ref='hommio-p0a-demo.myshopify.com'
), outputs as (
 select f.*,c.sn from card c join hi.feature f on (f.customer_id,f.channel,f.scope_id,f.subject_id,f.epoch)=(c.customer_id,c.channel,c.scope_id,c.id,c.epoch)
 join hi.definition def on (def.customer_id,def.channel,def.scope_id,def.id)=(f.customer_id,f.channel,f.scope_id,f.definition_id)
 where (def.namespace,def.code,def.version)=('shopping','open_item_count',1) and f.watermark between 90 and 96
 and hi.valid_list_feature(f,hi.list_analysis_permission((select s from hi.subject s where s.id=c.id and s.customer_id=c.customer_id and s.scope_id=c.scope_id and s.channel=c.channel)))
), cutoffs as (
 select 'publish-'||watermark as step,available_at as cutoff from outputs
 union all select 'review-'||revision,greatest(available_at,verified_at) from hi.list_product_label
 where customer_id=9017 and value_text='vanilla oat bites single pack'
 and object_id='564bbbf4-7a39-4d8a-b39a-190f64c1bdb9'
), frames as (
 select t.*,f.customer_id,f.channel,f.scope_id,f.id as feature,f.watermark from cutoffs t
 cross join lateral (select * from outputs where available_at<=t.cutoff and as_of<=t.cutoff order by available_at desc,watermark desc limit 1) f
), replay as (
 select fr.*,review.revision,review.review_state,
 case when review.review_state='approved' and (review.expires_at is null or review.expires_at>fr.cutoff) and catalog.id is not null
 then (select count(*) from (
 select distinct on (d.item_id) d.item_id,d.after_open,d.after_digest from hi.lineage l
 join hi.evidence e on (e.customer_id,e.channel,e.scope_id,e.id)=(l.customer_id,l.channel,l.scope_id,l.evidence_id)
 join hi.list_delta d on (d.customer_id,d.channel,d.scope_id,d.receipt_id)=(e.customer_id,e.channel,e.scope_id,e.receipt_id)
 where (l.customer_id,l.channel,l.scope_id,l.feature_id)=(fr.customer_id,fr.channel,fr.scope_id,fr.feature)
 and d.item_id in ('7d2ba122-00db-470b-b768-279634722581','014cf043-11d9-42e0-a546-46d5a411a3c8','c78728c5-1fd7-4529-8815-4540efb4ab6d')
 order by d.item_id,d.card_sequence desc) items where after_open and after_digest=extensions.digest(review.raw_value,'sha256')) end as matched_open
 from frames fr left join lateral (select r.* from hi.list_label_reviews_at(fr.customer_id,fr.channel,fr.scope_id,fr.cutoff) r
 join hi.definition def on (def.customer_id,def.channel,def.scope_id,def.id)=(r.customer_id,r.channel,r.scope_id,r.definition_id)
 where def.code='product_name' and r.object_id='564bbbf4-7a39-4d8a-b39a-190f64c1bdb9' and r.value_text='vanilla oat bites single pack') review on true
 left join lateral (select r.object_id as id,r.revision,r.withdrawn_at from hi.object_revision r
 where (r.customer_id,r.channel,r.scope_id,r.object_id)=(fr.customer_id,fr.channel,fr.scope_id,review.object_id)
 and r.available_at<=fr.cutoff order by r.available_at desc,r.revision desc limit 1) catalog
 on catalog.revision=review.object_revision and catalog.withdrawn_at is null
)
select jsonb_pretty(jsonb_agg(jsonb_build_object('step',step,'knownAt',cutoff,'publishedWatermark',watermark,
 'reviewRevision',revision,'reviewState',review_state,'matchedOpenInTrial',matched_open) order by cutoff)) from replay;
